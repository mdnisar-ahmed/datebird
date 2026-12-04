// Pure helpers for dates, masking and rotation. No DOM access, so they can be tested in Node.
(function () {
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  // Returns "YYYY-MM-DD" for a real calendar date, or null.
  function isoDate(y, m, d) {
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return null; // e.g. Feb 31
    return `${y}-${pad(m)}-${pad(d)}`;
  }

  // Find dates in free text. Handles ISO, 11/17/2026, "Nov 17, 2026" and "17 Nov 2026".
  // Returns a sorted, de-duplicated list of "YYYY-MM-DD".
  function parseDates(text) {
    const found = new Set();
    const add = (v) => { if (v) found.add(v); };
    const s = String(text || "");

    for (const m of s.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) add(isoDate(+m[1], +m[2], +m[3]));
    for (const m of s.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) add(isoDate(+m[3], +m[1], +m[2]));
    for (const m of s.matchAll(/\b([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})\b/g)) {
      const mo = MONTHS[m[1].slice(0, 3).toLowerCase()];
      if (mo) add(isoDate(+m[3], mo, +m[2]));
    }
    for (const m of s.matchAll(/\b(\d{1,2}) ([A-Za-z]{3,9})\.? (\d{4})\b/g)) {
      const mo = MONTHS[m[2].slice(0, 3).toLowerCase()];
      if (mo) add(isoDate(+m[3], mo, +m[1]));
    }
    return [...found].sort();
  }

  // True when the date is inside the range. An empty range means every date counts.
  function inRange(iso, range) {
    if (!range || (!range.start && !range.end)) return true;
    if (range.start && iso < range.start) return false;
    if (range.end && iso > range.end) return false;
    return true;
  }

  // Start the queue after lastId, so each enabled location gets a turn.
  function rotateQueue(orderedIds, lastId) {
    const idx = orderedIds.indexOf(lastId);
    if (idx < 0) return orderedIds.slice();
    return orderedIds.slice(idx + 1).concat(orderedIds.slice(0, idx + 1));
  }

  // "ni**": the first two characters, then two stars.
  function maskUsername(name) {
    if (!name) return "";
    return name.slice(0, 2) + "**";
  }

  // "Nov 17" with no year, or "Nov 17, 2026" with one. Works on "YYYY-MM-DD" strings.
  function formatDay(iso, withYear) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    const opts = { month: "short", day: "numeric", timeZone: "UTC" };
    if (withYear) opts.year = "numeric";
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", opts);
  }

  // "Nov 17 → Dec 31, 2027". Returns "" when no range is set.
  function formatRange(range) {
    if (!range || (!range.start && !range.end)) return "";
    if (range.start && range.end) return `${formatDay(range.start, false)} → ${formatDay(range.end, true)}`;
    return range.start ? `${formatDay(range.start, true)} →` : `→ ${formatDay(range.end, true)}`;
  }

  // "18:10:11" in local time.
  function formatClock(date) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  const api = { parseDates, inRange, rotateQueue, maskUsername, formatRange, formatClock };
  if (typeof window !== "undefined") window.DB_FORMAT = api;
  if (typeof globalThis !== "undefined") globalThis.DB_FORMAT = api;
})();
