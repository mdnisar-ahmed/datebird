// Drop-time maths (G1). Pure functions over epoch milliseconds.
// Rules:
//  - every time is a finite number of epoch milliseconds; anything else throws a TypeError;
//  - no Date objects are created here, so nothing turns into a string on the way through;
//  - the local timezone offset is passed in (tzOffsetMs), which keeps the functions testable.
// A window {start, duration} means local minutes start … start+duration (end excluded),
// in every hour. Windows may cross the hour (start 59, duration 2 = HH:59 to HH+1:01).
(function () {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;

  function assertMs(name, value) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new TypeError(`${name} must be epoch milliseconds (a finite number), got ${typeof value}`);
    }
    return value;
  }

  function assertWindows(windows) {
    if (!Array.isArray(windows)) throw new TypeError("windows must be an array");
    for (const w of windows) {
      if (!w || !Number.isInteger(w.start) || w.start < 0 || w.start > 59) {
        throw new RangeError(`window start must be a whole minute 0–59, got ${w && w.start}`);
      }
      if (!Number.isInteger(w.duration) || w.duration < 1 || w.duration > 10) {
        throw new RangeError(`window duration must be 1–10 minutes, got ${w && w.duration}`);
      }
    }
    return windows;
  }

  // Window instances near `nowMs`: the windows that start in the previous, current and next two hours.
  function instances(nowMs, windows, tzOffsetMs) {
    const local = nowMs + tzOffsetMs;
    const hourLocal = Math.floor(local / HOUR) * HOUR;
    const out = [];
    for (let k = -1; k <= 2; k++) {
      for (const w of windows) {
        const start = hourLocal + k * HOUR + w.start * MINUTE - tzOffsetMs;
        out.push({ start, end: start + w.duration * MINUTE });
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }

  // Describes the window situation at nowMs.
  //   inWindow: true when now is inside a window
  //   start, end: the current window (null when not inside one)
  //   nextStart, nextEnd: the next window that starts strictly after now (null if no windows)
  function windowState(nowMs, windows, tzOffsetMs) {
    assertMs("nowMs", nowMs);
    assertMs("tzOffsetMs", tzOffsetMs);
    assertWindows(windows);
    if (!windows.length) return { inWindow: false, start: null, end: null, nextStart: null, nextEnd: null };

    const all = instances(nowMs, windows, tzOffsetMs);
    const current = all.find((i) => i.start <= nowMs && nowMs < i.end) || null;
    const upcoming = all.find((i) => i.start > nowMs) || null;
    return {
      inWindow: !!current,
      start: current ? current.start : null,
      end: current ? current.end : null,
      nextStart: upcoming ? upcoming.start : null,
      nextEnd: upcoming ? upcoming.end : null
    };
  }

  // The start of the first window that begins at or after `afterMs`.
  function nextWindowStart(afterMs, windows, tzOffsetMs) {
    assertMs("afterMs", afterMs);
    assertWindows(windows);
    if (!windows.length) return null;
    const hit = instances(afterMs, windows, tzOffsetMs).find((i) => i.start >= afterMs);
    return hit ? hit.start : null;
  }

  const api = { MINUTE, HOUR, assertMs, assertWindows, windowState, nextWindowStart };
  if (typeof window !== "undefined") window.DB_DROP_TIMES = api;
  if (typeof globalThis !== "undefined") globalThis.DB_DROP_TIMES = api;
})();
