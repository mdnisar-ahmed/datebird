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
  assert.deepEqual(m.permissions, ["storage", "offscreen", "tts", "sidePanel"], "login helper, announcements and the side panel");
  assert.equal(m.content_scripts.some((cs) => cs.world === "MAIN"), false, "no page hook");
  assert.equal(m.content_scripts[0].js.includes("content/checker.js"), false);
  assert.equal(m.content_scripts[0].js.includes("content/scheduler.js"), false);
  // The timeline panel is in both builds (a reminder in the public build); the scheduler is not.
  assert.equal(m.content_scripts[0].js.includes("content/scheduler.js"), false);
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
  assert.deepEqual(m.permissions, ["storage", "alarms", "notifications", "offscreen", "tts", "sidePanel"]);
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

test("the side panel page is generated from the popup page and both builds include it", () => {
  const { sidepanelHtml } = require("../scripts/sync-sidepanel.js");
  const onDisk = fs.readFileSync(path.join(ROOT, "sidepanel", "index.html"), "utf8");
  assert.equal(onDisk, sidepanelHtml(), "run node scripts/sync-sidepanel.js after changing the popup");
  for (const dir of [publicDir, personalDir]) {
    assert.equal(fs.existsSync(path.join(dir, "sidepanel", "index.html")), true);
    assert.equal(fs.existsSync(path.join(dir, "shared", "appearance.js")), true);
    assert.equal(manifestOf(dir).side_panel.default_path, "sidepanel/index.html");
  }
});

// ---------- J3: the Firefox build ----------
const firefoxDir = build("firefox", path.join(tmp, "firefox"));

test("firefox build: MV3 background scripts, a gecko id, and no side panel, offscreen document or page hook", () => {
  const m = manifestOf(firefoxDir);
  assert.equal(m.browser_specific_settings.gecko.id, "datebird@swift-guy0");
  assert.ok(Array.isArray(m.background.scripts) && m.background.scripts.length > 0, "background scripts listed");
  assert.equal(m.background.service_worker, undefined, "no service worker in Firefox");
  assert.equal(m.side_panel, undefined);
  assert.equal(m.permissions.includes("offscreen") || m.permissions.includes("sidePanel") || m.permissions.includes("tts"), false);
  assert.equal(m.content_scripts.some((cs) => cs.world === "MAIN"), false, "no MAIN-world page hook");
  assert.equal(fs.existsSync(path.join(firefoxDir, "offscreen")), false);
  assert.equal(fs.existsSync(path.join(firefoxDir, "sidepanel")), false);
  for (const rel of m.background.scripts) {
    assert.equal(fs.existsSync(path.join(firefoxDir, rel)), true, `${rel} is listed and present`);
  }
  const sw = fs.readFileSync(path.join(firefoxDir, "background", "service-worker.js"), "utf8");
  assert.equal(sw.includes("importScripts"), false, "no importScripts in a background script");
});

test("firefox build: feature detection is included and every feature-checked API is guarded", () => {
  assert.equal(fs.existsSync(path.join(firefoxDir, "shared", "browser.js")), true);
  const vq = fs.readFileSync(path.join(firefoxDir, "background", "voice-queue.js"), "utf8");
  assert.match(vq, /if \(!chrome\.offscreen\)/, "audio falls back without offscreen");
  assert.match(vq, /if \(!chrome\.tts\)/, "speech is skipped without tts");
});
