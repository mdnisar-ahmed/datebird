// Feature detection (J3). Each browser exposes a different set of extension APIs. Code asks here
// before using one, so a browser without it still works (with less).
(function () {
  function has(path) {
    try {
      const value = path.split(".").reduce((o, k) => (o ? o[k] : undefined), typeof chrome !== "undefined" ? chrome : undefined);
      return value !== undefined && value !== null;
    } catch (err) {
      return false;
    }
  }
  const api = {
    isFirefox: typeof navigator !== "undefined" && /Firefox\//.test(navigator.userAgent),
    hasSidePanel: has("sidePanel"),       // Chrome: the right-hand side panel
    hasOffscreen: has("offscreen"),       // Chrome: audio plays from an offscreen document
    hasTts: has("tts"),                   // the system voice (chrome.tts)
    hasNotifications: has("notifications"),
    hasAlarms: has("alarms"),
    hasSession: has("storage.session")
  };
  if (typeof window !== "undefined") window.DB_BROWSER = api;
  if (typeof globalThis !== "undefined") globalThis.DB_BROWSER = api;
})();
