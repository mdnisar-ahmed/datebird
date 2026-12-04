// Builds a release folder (R6).
//   node scripts/build-dist.js public            -> dist-public/   (login helper only)
//   node scripts/build-dist.js personal          -> dist-personal/ (everything; never upload this one)
//   node scripts/build-dist.js public --out DIR  -> DIR            (used by the tests)
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const { write: writeSidepanel } = require("./sync-sidepanel.js");

// Files every build needs.
const COMMON = [
  "shared/questions.js", "shared/defaults.js", "shared/storage.js", "shared/selectors.js",
  "shared/locations.js", "shared/format.js", "shared/alarm.js", "shared/drop-ui.js",
  "shared/timing.js", "shared/drop-times.js", "content/schedule-panel.js",
  "shared/theme.css", "shared/config.js",
  "content/content.js", "content/content.css",
  "popup/popup.html", "popup/popup.js", "popup/popup.css",
  "assets/logo.svg", "assets/chime.m4a",
  "icons/icon-16.png", "icons/icon-32.png", "icons/icon-48.png", "icons/icon-128.png",
  "onboarding/onboarding.html", "onboarding/onboarding.js", "onboarding/onboarding.css",
  "docs/privacy.html",
  "shared/voice.js", "background/voice-queue.js",
  "offscreen/offscreen.html", "offscreen/offscreen.js",
  "assets/voice/README.md", "assets/voice/clips.json",
  "sidepanel/index.html", "sidepanel/sidepanel.css", "shared/appearance.js", "shared/browser.js",
  "feedback/index.html", "feedback/feedback.css", "feedback/feedback.js", "feedback/feedback-core.js",
  "shared/shadow-css.js"
];
const FONTS = ["assets/fonts"];

// Only the personal build has the automation code.
const AUTOMATION = [
  "shared/scheduler-core.js",
  "content/checker.js", "content/scheduler.js",
  "content/waiting-room.js", "content/page-hook.js", "content/human-check.js"
];

// Firefox (J3): MV3 background scripts instead of a service worker; no side panel, no offscreen
// document, no system voice (chrome.tts), and no page hook (MAIN world). Feature detection in shared/browser.js.
const FIREFOX_SCRIPTS = ["shared/defaults.js", "shared/selectors.js", "shared/storage.js", "shared/drop-times.js",
  "shared/voice.js", "background/voice-queue.js", "background/service-worker.js"];

const TARGETS = {
  firefox: {
    features: { automation: true, automaticLogin: true },
    serviceWorker: "background/service-worker.js",
    permissions: ["storage", "alarms", "notifications"],
    contentJs: null,
    pageHook: false,
    firefox: true
  },
  public: {
    features: { automation: false, automaticLogin: false },
    serviceWorker: "background/service-worker-public.js",
    permissions: ["storage", "offscreen", "tts", "sidePanel"],
    contentJs: ["shared/questions.js", "shared/defaults.js", "shared/features.js", "shared/storage.js",
      "shared/selectors.js", "shared/locations.js", "shared/format.js", "shared/appearance.js", "shared/shadow-css.js",
      "shared/timing.js", "shared/drop-times.js", "content/schedule-panel.js", "content/content.js"],
    pageHook: false
  },
  personal: {
    features: { automation: true, automaticLogin: true },
    serviceWorker: "background/service-worker.js",
    permissions: ["storage", "alarms", "notifications", "offscreen", "tts", "sidePanel"],
    contentJs: null, // taken from the source manifest
    pageHook: true
  }
};

function copyFile(rel, outDir) {
  const from = path.join(ROOT, rel);
  const to = path.join(outDir, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function copyDir(rel, outDir) {
  for (const name of fs.readdirSync(path.join(ROOT, rel))) {
    copyFile(path.join(rel, name), outDir);
  }
}

function build(target, outDir) {
  const cfg = TARGETS[target];
  if (!cfg) throw new Error(`unknown target "${target}": use public or personal`);

  writeSidepanel(); // the side panel is generated from the popup page (J1)
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const files = target === "public" ? COMMON : [...COMMON, ...AUTOMATION];
  const skip = cfg.firefox ? new Set(["content/page-hook.js", "sidepanel/index.html", "sidepanel/sidepanel.css", "offscreen/offscreen.html", "offscreen/offscreen.js"]) : new Set();
  for (const f of files) if (!skip.has(f)) copyFile(f, outDir);
  for (const d of FONTS) copyDir(d, outDir);
  if (cfg.firefox) {
    // Firefox has no offscreen document and no side panel: the popup is the screen, audio plays from the background page.
    fs.rmSync(path.join(outDir, "sidepanel"), { recursive: true, force: true });
    fs.rmSync(path.join(outDir, "offscreen"), { recursive: true, force: true });
  }

  // The release service worker goes to the path the manifest names.
  const sw = path.join(ROOT, cfg.serviceWorker);
  fs.mkdirSync(path.join(outDir, "background"), { recursive: true });
  if (cfg.firefox) {
    // Background scripts can't call importScripts: the scripts are listed in the manifest instead.
    const text = fs.readFileSync(sw, "utf8").replace(/importScripts\([\s\S]*?\);\n?/, "");
    if (/importScripts/.test(text)) throw new Error("firefox: importScripts is still in the service worker");
    fs.writeFileSync(path.join(outDir, "background", "service-worker.js"), text);
  } else {
    fs.copyFileSync(sw, path.join(outDir, "background", "service-worker.js"));
  }

  // Feature flags for this build.
  const features = `// Feature flags for the ${target} build (generated by scripts/build-dist.js).\n` +
    "(function () {\n" +
    `  const FEATURES = Object.freeze(${JSON.stringify(cfg.features)});\n` +
    "  if (typeof window !== \"undefined\") window.DB_FEATURES = FEATURES;\n" +
    "  if (typeof globalThis !== \"undefined\") globalThis.DB_FEATURES = FEATURES;\n" +
    "})();\n";
  fs.writeFileSync(path.join(outDir, "shared", "features.js"), features);

  // Manifest: the source manifest, reduced for this build.
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  manifest.permissions = cfg.permissions;
  manifest.background = cfg.firefox
    ? { scripts: FIREFOX_SCRIPTS }
    : { service_worker: "background/service-worker.js" };
  if (cfg.firefox) {
    delete manifest.side_panel;
    manifest.browser_specific_settings = { gecko: { id: "datebird@swift-guy0", strict_min_version: "128.0" } };
  }
  const contentJs = cfg.contentJs || manifest.content_scripts[0].js;
  if (cfg.firefox) manifest.web_accessible_resources = (manifest.web_accessible_resources || []).map((w) => ({ ...w, resources: w.resources.filter((r) => !r.startsWith("sidepanel/")) }));
  manifest.content_scripts = manifest.content_scripts.filter((cs) => cs.world !== "MAIN" || cfg.pageHook);
  manifest.content_scripts[0].js = contentJs;
  // Clips are fetched by the service worker and played by the offscreen document (same extension).
  if (target === "public") {
    manifest.description = "Datebird: quick sign-in helper for the U.S. visa scheduling portal.";
  }
  if (target === "public") {
    manifest.web_accessible_resources = [{
      resources: ["content/content.css", "assets/chime.m4a", "assets/logo.svg", "shared/theme.css",
        "assets/fonts/manrope-latin-400-normal.woff2", "assets/fonts/manrope-latin-600-normal.woff2",
        "assets/fonts/manrope-latin-700-normal.woff2", "assets/fonts/manrope-latin-800-normal.woff2"],
      matches: ["https://www.usvisascheduling.com/*", "https://*.b2clogin.com/*"]
    }];
  }
  fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return outDir;
}

module.exports = { build, TARGETS, AUTOMATION, COMMON };

if (require.main === module) {
  const args = process.argv.slice(2);
  const target = args[0];
  const outIdx = args.indexOf("--out");
  const out = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : path.join(ROOT, `dist-${target}`);
  const dir = build(target, out);
  console.log(`${target} build written to ${dir}`);
}
