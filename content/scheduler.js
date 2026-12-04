// Check scheduler, browser wiring. The scheduling logic is in shared/scheduler-core.js, which is
// tested with a fake clock (tests/scheduler.test.js). This file connects it to the real browser.
// It is the ONLY code that starts a check. Only the owner tab (chosen by the service worker) runs it.
(function () {
  if (window.DB_SCHEDULER) return;

  const LOG = "[Datebird]";
  const S = window.DB_STORAGE;
  const C = window.DB_CHECKER;
  const POLL_MS = 1000;

  const core = window.DB_SCHEDULER_CORE.createScheduler({
    now: () => Date.now(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (handle) => window.clearTimeout(handle),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    random: () => Math.random(),
    claim: () => new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "db:claim-scheduler" }, (res) => {
          resolve(!chrome.runtime.lastError && !!(res && res.owner));
        });
      } catch (err) {
        resolve(false);
      }
    }),
    // Announcements (I2): the service worker plays them. The line depends on the event and the setting.
    announce: (event, params) => {
      try {
        chrome.runtime.sendMessage({ type: "db:voice", event, params: params || {} }).catch(() => {});
      } catch (err) { /* the page is closing */ }
    },
    // A Cloudflare-style check is showing on this page (human-check.js): checks stop until it is gone.
    humanCheck: () => !!window.DB_HUMAN_CHECK,
    requestRecovery: (auto) => {
      try { chrome.runtime.sendMessage({ type: "db:open-recovery", auto: !!auto }); } catch (err) { /* closing */ }
    },
    notifyHidden: () => {
      try { chrome.runtime.sendMessage({ type: "db:window-hidden" }); } catch (err) { /* closing */ }
    },
    isHidden: () => document.hidden,
    emit: (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail })),
    log: (...args) => console.log(...args),
    storage: S,
    checker: C,
    locations: window.DB_LOCATIONS,
    format: window.DB_FORMAT,
    windows: window.DB_WINDOWS,
    timing: window.DB_TIMING
  });

  // Settings changes arrive from the browser. Release-window changes re-plan, and nothing starts a check.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.settings) return;
    core.onSettingsChanged(changes.settings.oldValue || {}, changes.settings.newValue || {});
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return false;
    if (msg.type === "db:prepare-window") core.onPrepareWindow();
    if (msg.type === "db:session-refreshed") core.onSessionRefreshed();
    if (msg.type === "db:recovery-state") {
      core.setRecoveryRunning(!!msg.running);
      if (msg.text) C.status(msg.text, msg.kind || "info");
      window.dispatchEvent(new CustomEvent("db:recovery", { detail: { running: !!msg.running } }));
    }
    return false;
  });

  // Give up ownership when the page closes, so another schedule tab can take over.
  window.addEventListener("pagehide", () => {
    try { chrome.runtime.sendMessage({ type: "db:release-scheduler" }); } catch (err) { /* closing */ }
  });

  document.addEventListener("visibilitychange", () => core.refresh());

  // Every second while the panel is up, so the countdown in the panel stays current.
  setInterval(() => {
    if (window.DB_SCHEDULER_UI) core.refresh();
  }, POLL_MS);

  // Right after a recovery reload, tell the user the session was refreshed.
  try {
    chrome.runtime.sendMessage({ type: "db:check-refreshed" }, (res) => {
      if (!chrome.runtime.lastError && res && res.refreshed) core.onSessionRefreshed();
    });
  } catch (err) { /* the page is closing */ }

  window.DB_SCHEDULER = {
    start: core.start,
    checkNow: core.checkNow,
    planNext: core.planNext,
    state: core.state
  };
})();
