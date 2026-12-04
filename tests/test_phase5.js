const base = require("path").join(__dirname, "..", "shared") + "/";
require(base + "locations.js"); require(base + "format.js");
const F = globalThis.DB_FORMAT, L = globalThis.DB_LOCATIONS; const assert = require("assert");
// date parsing
assert.deepEqual(F.parseDates("Nov 17, 2026 and 2026-12-01 or 11/18/2026"), ["2026-11-17","2026-11-18","2026-12-01"]);
assert.deepEqual(F.parseDates("17 Nov 2026"), ["2026-11-17"]);
assert.deepEqual(F.parseDates("Feb 31, 2027"), [], "invalid day rejected");
assert.deepEqual(F.parseDates("no dates here"), []);
// range
const r = { start: "2026-11-17", end: "2027-12-31" };
assert.equal(F.inRange("2026-11-16", r), false); assert.equal(F.inRange("2026-11-17", r), true);
assert.equal(F.inRange("2028-01-01", r), false); assert.equal(F.inRange("2030-01-01", null), true);
// rotation: starts after the last checked, wraps around
assert.deepEqual(F.rotateQueue(["A","B","C"], "A"), ["B","C","A"]);
assert.deepEqual(F.rotateQueue(["A","B","C"], "C"), ["A","B","C"]);
assert.deepEqual(F.rotateQueue(["A","B","C"], null), ["A","B","C"]);
assert.deepEqual(F.rotateQueue(["A","B"], "Z"), ["A","B"]);
// masking and range text
assert.equal(F.maskUsername("testuser01"), "te**");
assert.equal(F.formatRange({ start: "2026-11-17", end: "2027-12-31" }), "Nov 17 → Dec 31, 2027");
assert.equal(F.formatRange(null), "");
// codes
assert.equal(L.codeFor("4a6bf614-b0db-ec11-a7b4-001dd80234f6", "NEW DELHI VAC"), "DEL");
assert.equal(L.codeFor("3f6bf614-b0db-ec11-a7b4-001dd80234f6", "CHENNAI VAC"), "CHE");
assert.equal(L.codeFor("unknown", "SOME NEW CENTRE VAC"), "CEN");
console.log("phase 5 helper tests passed");
