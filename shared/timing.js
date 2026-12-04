// Timing rules for automatic checks (G2). Pure functions, so they can be tested in Node.
// Times are epoch milliseconds (numbers). Window maths lives in shared/windows.js.
// Automatic checks run only inside release windows, so there is no Assist-style interval any more.
(function () {
  const JITTER = 0.10;          // ±10 % on every wait between checks
  const RELEASE_FLOOR_SEC = 10; // waits inside a window never go below this

  function W() {
    return (typeof window !== "undefined" ? window : globalThis).DB_WINDOWS;
  }

  // Local timezone offset in ms at a given time (positive east of UTC).
  function tzOffsetAt(nowMs) {
    return -new Date(nowMs).getTimezoneOffset() * 60 * 1000;
  }

  // True when automatic checks are allowed right now: Release Window Checks is on and the time is in a window.
  function inReleaseNow(settings, nowMs) {
    const rw = settings.releaseWindows;
    if (!rw || !rw.enabled || !rw.windows.length) return false;
    return W().windowState(nowMs, rw.windows, tzOffsetAt(nowMs)).inWindow;
  }

  // The gap, in seconds, between the end of one location's response and the next check.
  // Only used inside a release window.
  function intervalSeconds(settings, nowMs) {
    W().assertMs("nowMs", nowMs);
    const rw = settings.releaseWindows;
    return { seconds: Math.max(RELEASE_FLOOR_SEC, rw.checkEverySeconds), inRelease: inReleaseNow(settings, nowMs) };
  }

  // Apply ±10 % jitter. `random` is a number in [0, 1), so the function can be tested.
  function jitteredMs(seconds, random) {
    const ms = seconds * 1000 * (1 + (random * 2 - 1) * JITTER);
    return Math.max(RELEASE_FLOOR_SEC * 1000, Math.round(ms));
  }

  const api = { tzOffsetAt, inReleaseNow, intervalSeconds, jitteredMs, JITTER, RELEASE_FLOOR_SEC };
  if (typeof window !== "undefined") window.DB_TIMING = api;
  if (typeof globalThis !== "undefined") globalThis.DB_TIMING = api;
})();
