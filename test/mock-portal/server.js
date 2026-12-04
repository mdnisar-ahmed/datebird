// Mock visa portal for end-to-end tests. Local only (localhost). Pages mirror the real markup
// and selectors. A control API sets latency, available slots, errors, and booking outcome,
// and records every request so the tests can check what the extension did.
const http = require("http");
const fs = require("fs");
const path = require("path");

const SITE = path.join(__dirname, "site");
const VENDOR = path.join(__dirname, "vendor");
const PORT = 8787;

// Option values from the real OFC Post dropdown.
const CODE_OF = {
  "3f6bf614-b0db-ec11-a7b4-001dd80234f6": "CHE",
  "436bf614-b0db-ec11-a7b4-001dd80234f6": "HYD",
  "466bf614-b0db-ec11-a7b4-001dd80234f6": "KOL",
  "486bf614-b0db-ec11-a7b4-001dd80234f6": "MUM",
  "4a6bf614-b0db-ec11-a7b4-001dd80234f6": "DEL"
};

const state = { latencyMs: 0, slots: {}, error: "none", booking: "success", session: "valid", challenge: false };
let calls = [];
let inFlight = 0;
let maxInFlight = 0;

function reset() {
  state.latencyMs = 0;
  state.slots = {};
  state.error = "none";
  state.booking = "success";
  state.session = "valid";
  state.challenge = false;
  calls = [];
  inFlight = 0;
  maxInFlight = 0;
}

// "HYD:2027-03-05,2027-03-08;CHE:2027-03-10" → { HYD: [...], CHE: [...] }
function parseSlots(text) {
  const out = {};
  if (!text) return out;
  for (const part of text.split(";")) {
    const [code, dates] = part.split(":");
    if (code) out[code] = dates ? dates.split(",").filter(Boolean) : [];
  }
  return out;
}

function send(res, status, body, type) {
  res.writeHead(status, { "Content-Type": type || "application/json", "Cache-Control": "no-store" });
  if (Buffer.isBuffer(body) || typeof body === "string") return res.end(body);
  res.end(JSON.stringify(body));
}

function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, "not found", "text/plain");
    const ext = path.extname(file);
    const type = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json" }[ext] || "application/octet-stream";
    send(res, 200, data, type);
  });
}

const PAGES = { "/login.html": "login.html", "/security.html": "security.html", "/en-US/": "home.html", "/schedule.html": "schedule.html", "/schedule.js": "schedule.js", "/security-pool.json": "../security-pool.json" };

function handle(req, res) {
  const u = new URL(req.url, `http://localhost:${PORT}`);
  const now = Date.now();

  if (u.pathname === "/favicon.ico") return send(res, 204, "", "image/x-icon");

  // ---- control API ----
  if (u.pathname === "/__mock/set") {
    if (u.searchParams.has("latencyMs")) state.latencyMs = Number(u.searchParams.get("latencyMs"));
    if (u.searchParams.has("slots")) state.slots = parseSlots(u.searchParams.get("slots"));
    if (u.searchParams.has("error")) state.error = u.searchParams.get("error");
    if (u.searchParams.has("booking")) state.booking = u.searchParams.get("booking");
    if (u.searchParams.has("session")) state.session = u.searchParams.get("session");
    if (u.searchParams.has("challenge")) state.challenge = u.searchParams.get("challenge") === "on";
    return send(res, 200, { ok: true, state });
  }
  if (u.pathname === "/__mock/reset") {
    reset();
    return send(res, 200, { ok: true });
  }
  // The human-check overlay on the schedule page polls this. Clicking its checkbox is recorded.
  if (u.pathname === "/__mock/challenge") {
    return send(res, 200, { challenge: state.challenge });
  }
  if (u.pathname === "/__mock/challenge-click") {
    calls.push({ type: "challengeClick", start: now, end: now });
    state.challenge = false;
    return send(res, 200, { ok: true });
  }
  if (u.pathname === "/__mock/calls") {
    return send(res, 200, { calls, maxInFlight });
  }

  // ---- portal API ----
  if (u.pathname === "/api/slots") {
    const code = CODE_OF[u.searchParams.get("post")] || "?";
    const call = { type: "slots", code, start: now, end: null };
    calls.push(call);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    setTimeout(() => {
      inFlight--;
      call.end = Date.now();
      send(res, 200, { code, dates: state.slots[code] || [], error: state.error });
    }, state.latencyMs);
    return;
  }
  if (u.pathname === "/api/times") {
    calls.push({ type: "times", date: u.searchParams.get("date"), start: now, end: now });
    return send(res, 200, [
      { time: "09:00", avail: 22 },
      { time: "09:30", avail: 19 }
    ]);
  }
  if (u.pathname === "/api/submit") {
    calls.push({ type: "submit", start: now, end: now });
    const ok = state.booking === "success";
    return send(res, 200, { ok });
  }

  // ---- pages and vendor files ----
  if (u.pathname.startsWith("/vendor/")) {
    const rel = path.normalize(u.pathname.slice("/vendor/".length));
    if (rel.startsWith("..")) return send(res, 403, "forbidden", "text/plain");
    return serveFile(res, path.join(VENDOR, rel));
  }
  const page = PAGES[u.pathname];
  // An expired session: the schedule and home pages send you to the login page, until the security step has been passed.
  const loggedIn = /(^|; )db_login=1/.test(req.headers.cookie || "");
  if (page && state.session === "expired" && !loggedIn && (u.pathname === "/schedule.html" || u.pathname === "/en-US/")) {
    res.writeHead(302, { Location: "/login.html" });
    return res.end();
  }
  if (page) return serveFile(res, path.join(SITE, page));
  return send(res, 404, "not found", "text/plain");
}

function start(port = PORT) {
  const server = http.createServer(handle);
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

module.exports = { start, PORT, CODE_OF };

// Run directly: node test/mock-portal/server.js
if (require.main === module) {
  start().then(() => console.log(`mock portal on http://localhost:${PORT}`));
}
