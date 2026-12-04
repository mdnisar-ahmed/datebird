// Release windows (Phase 7): minutes of each hour when checks run more often.
// A window {start, duration} covers the minutes start … start+duration-1 (mod 60).
// "Runs from :26 up to :28" means minutes 26 and 27. The end minute is not included.
// Pure functions, no DOM, so they can be tested in Node.
(function () {
  const MIN_CHECK_SECONDS = 30; // the chrome.alarms minimum, and the slowest allowed floor

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  // Minutes of the hour a window covers, wrapping past :59 (e.g. start 58, duration 5 covers 58, 59, 0, 1, 2).
  function coveredMinutes(w) {
    const out = [];
    for (let i = 0; i < w.duration; i++) out.push((w.start + i) % 60);
    return out;
  }

  function isValidWindow(w) {
    return !!w && Number.isInteger(w.start) && w.start >= 0 && w.start <= 59 &&
      Number.isInteger(w.duration) && w.duration >= 1 && w.duration <= 10;
  }

  // Index pair [i, j] of the first two windows that overlap, or null.
  function findOverlap(windows) {
    for (let i = 0; i < windows.length; i++) {
      const a = new Set(coveredMinutes(windows[i]));
      for (let j = i + 1; j < windows.length; j++) {
        if (coveredMinutes(windows[j]).some((m) => a.has(m))) return [i, j];
      }
    }
    return null;
  }

  // True when the date's minute is covered by any window.
  function inReleaseWindow(date, windows) {
    const m = date.getMinutes();
    return (windows || []).some((w) => coveredMinutes(w).includes(m));
  }

  // Seconds from `date` until the next covered minute starts. 0 if already inside.
  // Null if there are no windows.
  function secondsToNextWindow(date, windows) {
    if (inReleaseWindow(date, windows)) return 0;
    const base = new Date(date);
    base.setSeconds(0, 0);
    for (let k = 1; k <= 60; k++) {
      const t = new Date(base.getTime() + k * 60000);
      if (inReleaseWindow(t, windows)) return Math.max(0, (t.getTime() - date.getTime()) / 1000);
    }
    return null;
  }

  // ":26" and ":28" labels for the helper text.
  function startLabel(w) {
    return ":" + pad(w.start);
  }
  function endLabel(w) {
    return ":" + pad((w.start + w.duration) % 60);
  }

  const api = {
    MIN_CHECK_SECONDS, coveredMinutes, isValidWindow, findOverlap,
    inReleaseWindow, secondsToNextWindow, startLabel, endLabel
  };
  if (typeof window !== "undefined") window.DB_RELEASE = api;
  if (typeof globalThis !== "undefined") globalThis.DB_RELEASE = api;
})();
