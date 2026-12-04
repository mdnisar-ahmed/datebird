// Timing rules for automatic checks (G2). Pure functions, so they can be tested in Node.
// Times are epoch milliseconds (numbers). Window maths lives in shared/drop-times.js.
// Automatic checks run only inside drop times, so there is no fixed interval any more.
(function () {
  const JITTER = 0.10;          // ±10 % on every wait between checks
  const DROP_FLOOR_SEC = 10; // waits inside a window never go below this

  function W() {
    return (typeof window !== "undefined" ? window : globalThis).DB_DROP_TIMES;
  }

  // Local timezone offset in ms at a given time (positive east of UTC).
  function tzOffsetAt(nowMs) {
    return -new Date(nowMs).getTimezoneOffset() * 60 * 1000;
  }

  // True when automatic checks are allowed right now: Drop times is on and the time is in a window.
  function inDropTime(settings, nowMs) {
    const rw = settings.dropTimes;
    if (!rw || !rw.enabled || !rw.windows.length) return false;
    return W().windowState(nowMs, rw.windows, tzOffsetAt(nowMs)).inWindow;
  }

  // The gap, in seconds, between the end of one location's response and the next check.
  // Only used inside a drop time.
  function intervalSeconds(settings, nowMs) {
    W().assertMs("nowMs", nowMs);
    const rw = settings.dropTimes;
    return { seconds: Math.max(DROP_FLOOR_SEC, rw.checkEverySeconds), inDrop: inDropTime(settings, nowMs) };
  }

  // Apply ±10 % jitter. `random` is a number in [0, 1), so the function can be tested.
  function jitteredMs(seconds, random) {
    const ms = seconds * 1000 * (1 + (random * 2 - 1) * JITTER);
    return Math.max(DROP_FLOOR_SEC * 1000, Math.round(ms));
  }

  const api = { tzOffsetAt, inDropTime, intervalSeconds, jitteredMs, JITTER, DROP_FLOOR_SEC };
  if (typeof window !== "undefined") window.DB_TIMING = api;
  if (typeof globalThis !== "undefined") globalThis.DB_TIMING = api;
})();
