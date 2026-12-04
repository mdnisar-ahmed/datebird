// Build tests (R6): the public build has no automation code; the personal build has all of it.
// Run: node --test tests/build.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { build, AUTOMATION } = require("../scripts/build-dist.js");

const ROOT = path.join(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "db-build-"));
const publicDir = build("public", path.join(tmp, "public"));
const personalDir = build("personal", path.join(tmp, "personal"));

function allFiles(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) allFiles(p, out);
    else out.push(p);
  }
  return out;
}

function manifestOf(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
}

function textOf(dir) {
  return allFiles(dir)
    .filter((f) => /\.(js|html|css|json)$/.test(f))
    .map((f) => fs.readFileSync(f, "utf8"))
    .join("\n");
}

test("public build: login helper only, minimal permissions", () => {
  const m = manifestOf(publicDir);
  assert.deepEqual(m.permissions, ["storage", "offscreen", "tts"], "login helper, announcements only");
  assert.equal(m.content_scripts.some((cs) => cs.world === "MAIN"), false, "no page hook");
  assert.equal(m.content_scripts[0].js.includes("content/checker.js"), false);
  assert.equal(m.content_scripts[0].js.includes("content/scheduler.js"), false);
  assert.equal(m.content_scripts[0].js.includes("content/schedule-panel.js"), false);
});

test("public build: no automation files at all", () => {
  for (const rel of AUTOMATION) {
    assert.equal(fs.existsSync(path.join(publicDir, rel)), false, `${rel} must not be in the public build`);
  }
  const sw = fs.readFileSync(path.join(publicDir, "background", "service-worker.js"), "utf8");
  assert.equal(sw.includes("chrome.alarms"), false, "no alarms in the public service worker");
  assert.equal(sw.includes("chrome.notifications"), false, "no notifications in the public service worker");
});

test("public build: no booking-submit or scheduler code paths", () => {
  const text = textOf(publicDir);
  assert.equal(text.includes("submitbtn"), false, "no test-only submit selector");
  assert.equal(text.includes("DB_SCHEDULER"), false, "no scheduler global");
  assert.equal(text.includes("createScheduler"), false, "no scheduler core");
  assert.equal(text.includes("db:claim-scheduler"), false, "no scheduler ownership messages");
});

test("public build: feature flags are all off", () => {
  const flags = fs.readFileSync(path.join(publicDir, "shared", "features.js"), "utf8");
  assert.match(flags, /"automation":false/);
  assert.match(flags, /"automaticLogin":false/);
});

test("personal build: everything, including alarms and the page hook", () => {
  const m = manifestOf(personalDir);
  assert.deepEqual(m.permissions, ["storage", "alarms", "notifications", "offscreen", "tts"]);
  assert.equal(m.content_scripts.some((cs) => cs.world === "MAIN"), true);
  for (const rel of AUTOMATION) {
    assert.equal(fs.existsSync(path.join(personalDir, rel)), true, `${rel} must be in the personal build`);
  }
  const flags = fs.readFileSync(path.join(personalDir, "shared", "features.js"), "utf8");
  assert.match(flags, /"automation":true/);
  assert.match(flags, /"automaticLogin":true/);
});

for (const [name, dir] of [["public", publicDir], ["personal", personalDir]]) {
  test(`${name} build: every file the manifest names exists`, () => {
    const m = manifestOf(dir);
    const names = [
      ...Object.values(m.icons || {}),
      ...Object.values((m.action && m.action.default_icon) || {}),
      m.action && m.action.default_popup,
      m.background && m.background.service_worker,
      ...m.content_scripts.flatMap((cs) => cs.js || []),
      ...(m.web_accessible_resources || []).flatMap((w) => w.resources)
    ].filter(Boolean);
    for (const rel of names) {
      assert.equal(fs.existsSync(path.join(dir, rel)), true, `${rel} is named by the manifest but missing`);
    }
  });
}

test("the source flags stay on for development", () => {
  const src = fs.readFileSync(path.join(ROOT, "shared", "features.js"), "utf8");
  assert.match(src, /automation: true/, "source flags stay on for development");
});
