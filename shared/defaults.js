// Default settings, and the migration from older versions. Saved settings are merged over these
// defaults on every load, so a new key always has a value.
(function () {
  // Every setting lives under one `settings` object in chrome.storage.local.
  const SETTINGS_DEFAULTS = {
    // Pause all automation. Manual actions (Fill Credentials, Scout now, Scout again) still work.
    masterPause: false,

    // Login page
    showLoginButton: true,               // the Fill Credentials pill on login pages
    fillOnLoad: false,                   // fill the login form on page load (normal tabs)
    autoClickSignIn: true,               // click Sign In after Fill Credentials (or in a login flow)
    autoFillSecurityAnswers: true,       // fill security answers inside a login flow or a session refresh
    autoClickSecurityContinue: true,     // click Continue inside a login flow or a session refresh

    // Home / session
    stayLoggedIn: false,                 // refresh the home page on a timer (best effort)
    sessionRefreshMinutes: 8,            // allowed range 6–30

    // Schedule page: the locations in rotation (GUIDs, all on by default)
    locations: {
      enabled: [
        "3f6bf614-b0db-ec11-a7b4-001dd80234f6",
        "436bf614-b0db-ec11-a7b4-001dd80234f6",
        "466bf614-b0db-ec11-a7b4-001dd80234f6",
        "486bf614-b0db-ec11-a7b4-001dd80234f6",
        "4a6bf614-b0db-ec11-a7b4-001dd80234f6"
      ]
    },

    // Scouting timing: 5–60 s and 2–30 s.
    check: {
      responseTimeoutSec: 20,
      gapBetweenLocationsSec: 3,
      lastLocation: null                 // GUID of the last location scouted
    },

    // Drop times: during these minutes the extension scouts automatically (personal build).
    // Windows must not overlap. Check intervals: 10–60 s.
    dropTimes: {
      enabled: false,
      checkEverySeconds: 30,
      windows: [
        { start: 26, duration: 2 },
        { start: 56, duration: 2 }
      ]
    },

    // Portal unavailable / PSE0501: how long automatic scouting pauses (hours: 1, 6 or 24)
    pse: {
      pauseHours: 6
    },

    // Session refresh: the small window that signs back in. It opens by itself only after a check timeout,
    // and only when this is on. Never for a login redirect, an expired session, an error page or a human check.
    sessionRefresh: {
      autoRefreshOnTimeout: true,
      timeoutsBeforeRefresh: 2           // 1, 2 or 3 timeouts in a row
    },

    // Appearance: system, light or dark; the on-page panel style.
    appearance: {
      theme: "system",                   // "system" | "light" | "dark"
      panelStyle: "auto"                 // "auto" (glass in light, frosted in dark) | "glass" | "frosted" | "solid"
    },

    // Alerts: only three. Dates found, human check needed and signed out are the alerts; the rest is in the logbook.
    alerts: {
      sound: true,                       // a sound for the alerts
      voice: true,                       // the alert read aloud
      desktop: true                      // a desktop notification for dates found
    },

    // Set when a slot is found, or the portal is unavailable. Automatic scouting stays paused until you resume it.
    pause: {
      paused: false,
      reason: "",
      location: "",
      dates: [],
      at: 0,
      until: 0                           // when a timed pause (portal unavailable) ends, epoch ms
    },

    // Rate-limit back-off (1015): automatic scouting waits until `until`. `level` grows while errors repeat.
    backoff: {
      until: 0,
      level: 0,
      lastAt: 0
    },

    // Waiting room: the extension only watches the queue. It never reloads or skips it.
    waitingRoom: {
      playOnLeave: true,                 // play the chime when you leave the waiting room
      notifyMyTurn: true                 // desktop notification when it's your turn
    },

    // Debugging: logs every scouting step with a timestamp in the schedule page's console.
    debug: {
      timingLog: false
    },

    // The on-page panel: collapsed state and where it sits (side, and height as a fraction of the window).
    schedulePanel: {
      collapsed: false,
      position: { side: "right", topRatio: 0.7 }
    }
  };

  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  // Brings a saved settings object up to the current names. Older versions used other names
  // (releaseWindows, recovery, notify, voice.events, announceIssues, assist, autoSubmit, ...).
  function migrateSettings(saved) {
    if (!isPlainObject(saved)) return saved;
    const out = { ...saved };

    // Older names for the same settings
    if ("releaseWindows" in out) {
      out.dropTimes = { ...(isPlainObject(out.releaseWindows) ? out.releaseWindows : {}), ...(isPlainObject(out.dropTimes) ? out.dropTimes : {}) };
      delete out.releaseWindows;
    }
    if (isPlainObject(out.dropTimes)) {
      delete out.dropTimes.readinessReminder;
      // "Check every" choices are 10–60 s. A saved 90 s moves to 60 s.
      if (![10, 15, 20, 30, 45, 60].includes(out.dropTimes.checkEverySeconds)) {
        out.dropTimes = { ...out.dropTimes, checkEverySeconds: Number(out.dropTimes.checkEverySeconds) > 60 ? 60 : 30 };
      }
    }
    if ("recovery" in out) {
      const old = isPlainObject(out.recovery) ? out.recovery : {};
      const on = old.autoOpenOnTimeout !== undefined ? old.autoOpenOnTimeout : old.autoOpen;
      out.sessionRefresh = {
        ...(isPlainObject(out.sessionRefresh) ? out.sessionRefresh : {}),
        ...(on !== undefined ? { autoRefreshOnTimeout: on === true } : {}),
        ...(old.timeoutsBeforeOpen !== undefined ? { timeoutsBeforeRefresh: old.timeoutsBeforeOpen } : {})
      };
      delete out.recovery;
    }
    if (isPlainObject(out.sessionRefresh) && "autoOpenOnTimeout" in out.sessionRefresh) {
      out.sessionRefresh = { ...out.sessionRefresh, autoRefreshOnTimeout: out.sessionRefresh.autoOpenOnTimeout === true };
      delete out.sessionRefresh.autoOpenOnTimeout;
    }
    if (isPlainObject(out.sessionRefresh) && "timeoutsBeforeOpen" in out.sessionRefresh) {
      out.sessionRefresh = { ...out.sessionRefresh, timeoutsBeforeRefresh: out.sessionRefresh.timeoutsBeforeOpen };
      delete out.sessionRefresh.timeoutsBeforeOpen;
    }

    // Alerts: three switches. The old per-event voice switches and notify switches fold into them.
    const alerts = isPlainObject(out.alerts) ? { ...out.alerts } : {};
    if (typeof alerts.sound === "string") alerts.sound = alerts.sound !== "off";
    if (isPlainObject(out.voice) && isPlainObject(out.voice.events)) {
      if (alerts.voice === undefined) alerts.voice = out.voice.events.datesFound !== false;
    }
    if (isPlainObject(out.notify)) {
      if (alerts.desktop === undefined && out.notify.desktop !== undefined) alerts.desktop = out.notify.desktop === true;
      if (alerts.sound === undefined && out.notify.sound !== undefined) alerts.sound = out.notify.sound === true;
    }
    if (Object.keys(alerts).length) out.alerts = alerts;
    delete out.voice;
    delete out.notify;
    delete out.announceIssues;
    delete out.playLoginChime;
    delete out.refresh;

    // Retired features
    delete out.assist;
    delete out.autoFillCredentials;
    delete out.autoClickSignInRefreshOnly;
    delete out.autoClickSignInRecoveryOnly;
    delete out.autoOpenOnSessionLoss;
    if ("autoSubmit" in out) {
      if (out.autoSubmit === false) {
        if (out.autoClickSignIn === undefined) out.autoClickSignIn = false;
        if (out.autoClickSecurityContinue === undefined) out.autoClickSecurityContinue = false;
      }
      delete out.autoSubmit;
    }

    // The panel position was absolute pixels, then an edge and a bottom offset. It is now a side and a height.
    if (isPlainObject(out.schedulePanel) && isPlainObject(out.schedulePanel.position) && !("side" in out.schedulePanel.position)) {
      out.schedulePanel = { ...out.schedulePanel, position: { side: "right", topRatio: 0.7 } };
    }
    return out;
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
