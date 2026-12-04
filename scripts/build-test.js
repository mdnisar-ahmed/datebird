// Builds dist-test/: the extension pointed at the local mock portal (http://localhost:8787).
// Test-only changes, all made on the copy (the production files are not touched):
//  - manifest: matches and host permissions point at localhost only (no portal, no B2C host);
//  - service worker: portal URLs point at localhost;
//  - selectors: the mock's selectors for the calendar, dates, errors, Submit, and the request URL;
//  - scheduler: the clock can be moved for tests, through document.documentElement.dataset.dbOffset.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "dist-test");
const MOCK = "http://localhost:8787";

function rmrf(p) {
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, entry.name);
    const b = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(a, b);
    else fs.copyFileSync(a, b);
  }
}

// Replace text in a copied file, and fail loudly if the text is not there (so the build can't silently drift).
function replaceIn(file, pairs) {
  let text = fs.readFileSync(file, "utf8");
  for (const [from, to] of pairs) {
    const count = text.split(from).length - 1;
    if (count !== 1) throw new Error(`${path.relative(OUT, file)}: expected one "${from}", found ${count}`);
    text = text.replace(from, to);
  }
  fs.writeFileSync(file, text);
}

rmrf(OUT);
for (const dir of ["background", "content", "popup", "shared", "assets", "icons", "offscreen", "sidepanel", "onboarding", "docs", "feedback"]) {
  copyDir(path.join(ROOT, dir), path.join(OUT, dir));
}

// ---- manifest ----
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const onlyLocal = (list) => (list || [])
  .filter((m) => !/b2clogin/.test(m))
  .map((m) => m.replace("https://www.usvisascheduling.com/*", `${MOCK}/*`));
manifest.name = "Datebird BETA (TEST BUILD)";
manifest.host_permissions = onlyLocal(manifest.host_permissions);
for (const cs of manifest.content_scripts) cs.matches = onlyLocal(cs.matches);
for (const w of manifest.web_accessible_resources || []) w.matches = onlyLocal(w.matches);
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));

// ---- service worker: portal URLs ----
replaceIn(path.join(OUT, "background", "service-worker.js"), [
  ['const PORTAL_URLS = ["https://www.usvisascheduling.com/*"];', `const PORTAL_URLS = ["${MOCK}/*"];`],
  ['const PORTAL_HOME = "https://www.usvisascheduling.com/en-US/";', `const PORTAL_HOME = "${MOCK}/en-US/";`]
]);

// ---- selectors: the mock's markup ----
replaceIn(path.join(OUT, "shared", "selectors.js"), [
  ["appointmentRequestPattern: null,", "appointmentRequestPattern: /\\/api\\/slots/,"],
  ["dateCell: null,", 'dateCell: ".ui-datepicker-calendar td a",'],
  ["noSlots: null,", 'noSlots: "#noslots",'],
  ["errorBox: null,", 'errorBox: "#errorBanner",'],
  ["submitButton: null,", 'submitButton: "#submitbtn",'],
  ["timeSlotRadio: null", 'timeSlotRadio: "#times input[name=slot]"']
]);

// ---- scheduler: a test-only clock offset, read from the page's DOM ----
replaceIn(path.join(OUT, "content", "scheduler.js"), [
  ["now: () => Date.now(),", "now: () => Date.now() + Number(document.documentElement.dataset.dbOffset || 0),"]
]);

console.log(`dist-test built at ${OUT}`);
