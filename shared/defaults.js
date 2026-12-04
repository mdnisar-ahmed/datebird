// Default settings and a deep-merge helper.
// Saved settings are merged over these defaults on every load, so any key
// added in a later version gets its default value automatically.
(function () {
  // Every setting lives under one `settings` object in chrome.storage.local.
  const SETTINGS_DEFAULTS = {
    // Master switch (Phase 12). On: every timer stops, and automatic fill and click, Assist Check,
    // session refresh and auto-opened recovery windows are off. Manual actions still work
    // (Fill Credentials, CHECK NOW, ↺).
    masterPause: false,

    // Login Page tab
    showLoginButton: true,               // the Fill Credentials panel on login pages
    fillOnLoad: false,                   // fill the login form on page load (normal tabs)
    autoClickSignIn: true,               // click Sign In after Fill Credentials (or in a flow)
    autoFillSecurityAnswers: true,       // fill security answers inside a login flow or the recovery window
    autoClickSecurityContinue: true,     // click Continue inside a login flow or the recovery window

    // Home / Session section
    stayLoggedIn: false,                 // refresh the home page on a timer (best effort)
    sessionRefreshMinutes: 8,            // allowed range 6–30

    // Schedule Page tab: GUIDs of the locations in rotation (all on by default)
    locations: {
      enabled: [
        "3f6bf614-b0db-ec11-a7b4-001dd80234f6",
        "436bf614-b0db-ec11-a7b4-001dd80234f6",
        "466bf614-b0db-ec11-a7b4-001dd80234f6",
        "486bf614-b0db-ec11-a7b4-001dd80234f6",
        "4a6bf614-b0db-ec11-a7b4-001dd80234f6"
      ]
    },

    // Check engine (Phase 5). The timeouts are checked in code: 5–60 s and 2–30 s.
    check: {
      responseTimeoutSec: 20,
      gapBetweenLocationsSec: 3,
      lastLocation: null                 // GUID of the last location checked
    },


    // Release Window Checks (Phase 7): during these windows Assist Check runs more often.
    // Windows must not overlap. Allowed check intervals: 30, 45, 60, 90 seconds.
    releaseWindows: {
      enabled: false,
      checkEverySeconds: 30,
      windows: [
        { start: 26, duration: 2 },
        { start: 56, duration: 2 }
      ],
      readinessReminder: true              // personal build: voice and notification one minute before a window
    },

    // Get Notified tab (Phase 8): how a found slot is announced
    notify: {
      desktop: true,       // Chrome desktop notification; clicking it focuses the tab
      sound: true,         // loud repeating alarm until dismissed
      volume: 80,          // 0–100
      flashTitle: true     // flashing tab title
    },

    // Set when a slot is found. Automatic checks (Assist Check, Release Windows) stay paused
    // until the user resumes them. Manual CHECK NOW still works.
    pause: {
      paused: false,
      reason: "",
      location: "",
      dates: [],
      at: 0
    },

    // Recovery window (I3). It opens by itself ONLY after a check timeout, and only when this is on.
    // It never opens for a login redirect, an expired session, an error page, or a human check.
    recovery: {
      autoOpenOnTimeout: true,           // "When a check gets no response, Datebird opens a small window to refresh your session."
      timeoutsBeforeOpen: 1              // 1, 2 or 3 timeouts in a row
    },

    // Announcements (I2). Recorded clips when they are bundled, otherwise the system voice.
    voice: {
      style: "recorded",                 // "recorded" | "system" | "chime"
      volume: 80,                        // 0–100
      events: {
        loginReady: true,
        datesFound: true,
        noDates: false,
        timeout: true,
        signedIn: true,
        sessionLost: true,
        portalError: true,
        humanCheck: true,
        windowSoon: true
      }
    },

    // Rate-limit back-off (Phase 9): after a 1015 error, automatic checks wait until `until`.
    // `level` grows while errors repeat within an hour (15, 30, then 60 minutes).
    backoff: {
      until: 0,
      level: 0,
      lastAt: 0
    },

    // Waiting Room tab (Phase 11). The extension only watches the queue. It never reloads it or skips it.
    waitingRoom: {
      playOnLeave: true,    // play the chime when you leave the waiting room
      notifyMyTurn: true    // desktop notification when it's your turn
    },

    // Debug: when on, the scheduler logs every timing event with a millisecond timestamp
    debug: {
      timingLog: false
    },

    // Floating schedule panel: collapsed state and dragged position
    schedulePanel: {
      collapsed: false,
      position: null                     // { left, top } in pixels, or null for the default corner
    }
  };

  // Older versions had one `autoSubmit` switch. If it was turned off, keep both
  // auto-click settings off so the user's choice still holds.
  function migrateSettings(saved) {
    if (!isPlainObject(saved)) return saved;
    const out = { ...saved };
    // Part F: the old page-load auto-fill and recovery-only switches are retired.
    delete out.autoFillCredentials;
    delete out.autoClickSignInRecoveryOnly;
    // G2: Assist Check is removed. Automatic checks run only inside release windows.
    delete out.assist;
    // Part H: the recovery setting is one shared key, recovery.autoOpen.
    if (isPlainObject(out.recovery) && "autoOpenOnSessionLoss" in out.recovery) {
      const r = { ...out.recovery, autoOpen: out.recovery.autoOpenOnSessionLoss === true || out.recovery.autoOpen === true };
      delete r.autoOpenOnSessionLoss;
      out.recovery = r;
    }
    // G3: the "Check every" choices are 10–60 s. A saved 90 s moves to 60 s.
    if (isPlainObject(out.releaseWindows) && ![10, 15, 20, 30, 45, 60].includes(out.releaseWindows.checkEverySeconds)) {
      out.releaseWindows = { ...out.releaseWindows, checkEverySeconds: out.releaseWindows.checkEverySeconds > 60 ? 60 : 30 };
    }
    // Part B: the Assist interval is stored in seconds (it was minutes).
    if (isPlainObject(out.assist) && "intervalMinutes" in out.assist) {
      const a = { ...out.assist };
      if (a.intervalSeconds === undefined) a.intervalSeconds = Math.round(Number(a.intervalMinutes) * 60) || 600;
      if (a.intervalUnit === undefined) a.intervalUnit = "minutes";
      delete a.intervalMinutes;
      out.assist = a;
    }
    // I2/I3: the login chime became the "login page is ready" announcement, and the recovery
    // switch became "open on timeout". The old announceIssues switch is replaced by the voice events.
    if ("playLoginChime" in out) {
      const v = isPlainObject(out.voice) ? { ...out.voice } : {};
      v.events = { ...(v.events || {}), loginReady: out.playLoginChime === true ? true : (v.events && v.events.loginReady !== undefined ? v.events.loginReady : true) };
      out.voice = v;
      delete out.playLoginChime;
    }
    delete out.announceIssues;
    if (isPlainObject(out.recovery) && "autoOpen" in out.recovery) {
      const r = { ...out.recovery };
      if (r.autoOpenOnTimeout === undefined) r.autoOpenOnTimeout = r.autoOpen === true;
      delete r.autoOpen;
      out.recovery = r;
    }
    if (!("autoSubmit" in out)) return out;
    if (out.autoSubmit === false) {
      if (out.autoClickSignIn === undefined) out.autoClickSignIn = false;
      if (out.autoClickSecurityContinue === undefined) out.autoClickSecurityContinue = false;
    }
    delete out.autoSubmit;
    return out;
  }

  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  // Returns a new object: `over` values win, recursing into nested plain objects.
  // Keys whose value is undefined in `over` keep the base value.
  function deepMerge(base, over) {
    const out = { ...(base || {}) };
    if (!isPlainObject(over)) return out;
    for (const key of Object.keys(over)) {
      const b = out[key];
      const o = over[key];
      if (o === undefined) continue;
      out[key] = isPlainObject(b) && isPlainObject(o) ? deepMerge(b, o) : o;
    }
    return out;
  }

  const api = { SETTINGS_DEFAULTS, deepMerge, migrateSettings };
  if (typeof window !== "undefined") window.DB_DEFAULTS = api;
  if (typeof globalThis !== "undefined") globalThis.DB_DEFAULTS = api;
})();
