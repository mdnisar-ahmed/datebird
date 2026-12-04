// Shared helpers for the end-to-end tests: launch Chromium with the test build loaded, reach the
// extension's service worker, change its storage, drive the mock portal, and read the panels.
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { start: startMock, PORT } = require("../mock-portal/server.js");

const ROOT = path.join(__dirname, "..", "..");
const DIST = path.join(ROOT, "dist-test");
const MOCK = `http://localhost:${PORT}`;

const PROFILE = {
  id: "p1",
  applicantName: "Test Applicant",
  username: "testuser01",
  password: "Test@1234",
  securityQuestions: [
    { question: "What was the first company that you worked for?", answer: "Acme" },
    { question: "In what city or town was your first job?", answer: "Pune" }
  ],
  dateRange: { start: "2027-03-01", end: "2027-03-31" },
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z"
};

const GUID = {
  CHE: "3f6bf614-b0db-ec11-a7b4-001dd80234f6",
  HYD: "436bf614-b0db-ec11-a7b4-001dd80234f6",
  KOL: "466bf614-b0db-ec11-a7b4-001dd80234f6",
  MUM: "486bf614-b0db-ec11-a7b4-001dd80234f6",
  DEL: "4a6bf614-b0db-ec11-a7b4-001dd80234f6"
};

let server = null;

async function startServer() {
  if (!server) server = await startMock(PORT);
  return server;
}

async function stopServer() {
  if (server) {
    await new Promise((r) => server.close(r));
    server = null;
  }
}

// A fresh Chromium profile with the test extension loaded (new headless mode supports extensions).
async function launch() {
  if (!fs.existsSync(path.join(DIST, "manifest.json"))) {
    throw new Error("dist-test/ is missing. Run `npm run build:test` first.");
  }
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "db-e2e-"));
  const ctx = await chromium.launchPersistentContext(userDir, {
    channel: "chromium",
    headless: true,
    args: [
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`,
      "--no-first-run",
      "--no-default-browser-check"
    ]
  });
  ctx.__userDir = userDir;
  return ctx;
}

async function close(ctx) {
  await ctx.close();
  fs.rmSync(ctx.__userDir, { recursive: true, force: true });
}

async function serviceWorker(ctx) {
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 15000 });
  return sw;
}

// Replace the whole stored value of one key.
async function setStorage(sw, values) {
  await sw.evaluate((v) => chrome.storage.local.set(v), values);
}

// Merge a partial settings object into the stored settings (like the extension's own saves).
async function patchSettings(sw, patch) {
  await sw.evaluate(async (p) => {
    const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
    const merge = (a, b) => {
      const out = { ...a };
      for (const k of Object.keys(b)) out[k] = isObj(a[k]) && isObj(b[k]) ? merge(a[k], b[k]) : b[k];
      return out;
    };
    const { settings = {} } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: merge(settings, p) });
  }, patch);
}

async function readSettings(sw) {
  return sw.evaluate(async () => (await chrome.storage.local.get("settings")).settings || {});
}

// The default test profile, active, and the given settings.
async function seed(sw, settings = {}) {
  await setStorage(sw, {
    profiles: [PROFILE],
    activeProfileId: PROFILE.id,
    settings,
    consent: { accepted: true, version: 1, at: new Date().toISOString() }
  });
}

// ---- the mock portal's control API ----

async function mockSet(params) {
  const q = new URLSearchParams(params).toString();
  const r = await fetch(`${MOCK}/__mock/set?${q}`);
  return r.json();
}

async function mockReset() {
  await fetch(`${MOCK}/__mock/reset`);
}

async function mockCalls() {
  const r = await fetch(`${MOCK}/__mock/calls`);
  return r.json();
}

// The portal's slot requests (what the extension asked for), in order.
async function slotCalls() {
  const { calls, maxInFlight } = await mockCalls();
  return { calls: calls.filter((c) => c.type === "slots"), maxInFlight, all: calls };
}

// ---- pages ----

async function openPage(ctx, pathname) {
  const page = await ctx.newPage();
  await page.goto(`${MOCK}${pathname}`);
  return page;
}

async function openSchedule(ctx) {
  const page = await openPage(ctx, "/schedule.html");
  await page.waitForSelector("#db-schedule-host", { state: "attached", timeout: 15000 });
  return page;
}

// Run a function inside the schedule panel's shadow DOM, on the page.
function panelEval(page, fn, arg) {
  return page.evaluate(
    ([src, a]) => {
      const root = document.getElementById("db-schedule-host").shadowRoot;
      // eslint-disable-next-line no-new-func
      return new Function("root", "arg", `return (${src})(root, arg);`)(root, a);
    },
    [fn.toString(), arg === undefined ? null : arg]
  );
}

async function panelText(page, selector) {
  return panelEval(page, (root, sel) => {
    const el = root.querySelector(sel);
    return el ? el.textContent : null;
  }, selector);
}

// Click inside a panel's shadow DOM. hostId is the schedule panel by default, or "db-host" (login and security pages).
async function clickPanel(page, selector, hostId = "db-schedule-host") {
  return page.evaluate(([sel, id]) => {
    const el = document.getElementById(id).shadowRoot.querySelector(sel);
    if (!el || el.disabled) return false;
    el.click();
    return true;
  }, [selector, hostId]);
}

// Wait until a condition holds (polled), or throw.
async function waitUntil(fn, { timeout = 15000, every = 100, message = "condition" } = {}) {
  const started = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - started > timeout) throw new Error(`timed out waiting for ${message}`);
    await new Promise((r) => setTimeout(r, every));
  }
}

// The fake-clock offset for the page: the next whole minute, five seconds from now.
// Returns { offset, boundary } in ms. The extension reads the offset from the page's DOM.
function fiveSecondsBeforeNextMinute(realNow = Date.now()) {
  const boundary = Math.ceil((realNow + 6000) / 60000) * 60000;
  const fakeNow = boundary - 5000;
  return { offset: fakeNow - realNow, boundary };
}

async function setOffset(page, offset) {
  await page.evaluate((o) => { document.documentElement.dataset.dbOffset = String(o); }, offset);
}

function minuteOf(ms) {
  return new Date(ms).getMinutes();
}

module.exports = {
  MOCK, GUID, PROFILE,
  startServer, stopServer, launch, close, serviceWorker,
  setStorage, patchSettings, readSettings, seed,
  mockSet, mockReset, mockCalls, slotCalls,
  openPage, openSchedule, panelEval, panelText, clickPanel, waitUntil,
  fiveSecondsBeforeNextMinute, setOffset, minuteOf
};
