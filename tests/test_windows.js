// Drop-time maths on epoch milliseconds (G1). Uses a fixed offset (UTC) so results don't depend on the machine.
const path = require("path");
require(path.join(__dirname, "..", "shared", "drop-times.js"));
const W = globalThis.DB_DROP_TIMES; const assert = require("assert");
const UTC = 0;
const at = (h, m, s = 0, ms = 0) => Date.UTC(2026, 11, 1, h, m, s, ms);
const WIN = [{ start: 26, duration: 1 }, { start: 56, duration: 1 }];

// 1. Just before the window: the next start is 21:26:00.000.
let st = W.windowState(at(21, 25, 59, 500), WIN, UTC);
assert.equal(st.inWindow, false);
assert.equal(st.nextStart, at(21, 26));
// 2. Inside the window at 21:26:30: the window ends at 21:27:00.
st = W.windowState(at(21, 26, 30), WIN, UTC);
assert.equal(st.inWindow, true); assert.equal(st.start, at(21, 26)); assert.equal(st.end, at(21, 27));
// 3. At 21:27:00.000 the window is over (end is excluded): the next start is 21:56:00.
st = W.windowState(at(21, 27), WIN, UTC);
assert.equal(st.inWindow, false); assert.equal(st.nextStart, at(21, 56));
// 4. Cross-hour window :59 for 2 minutes, at 22:00:30: inside, ending 22:01:00.
st = W.windowState(at(22, 0, 30), [{ start: 59, duration: 2 }], UTC);
assert.equal(st.inWindow, true); assert.equal(st.start, at(21, 59)); assert.equal(st.end, at(22, 1));
// Next window start and nextWindowStart agree.
assert.equal(W.nextWindowStart(at(21, 27), WIN, UTC), at(21, 56));
assert.equal(W.nextWindowStart(at(21, 26), WIN, UTC), at(21, 26), "a start exactly at the given time counts");

// Timezone offset: a window at :26 local time in India (+05:30) is at :56 UTC.
const IST = 5.5 * 3600000;
const ist = W.windowState(Date.UTC(2026, 11, 1, 15, 56, 10), [{ start: 26, duration: 1 }], IST);
assert.equal(ist.inWindow, true, "15:56 UTC is 21:26 IST");

// Inputs must be numbers. A string or Date gives a clear TypeError, not "getMinutes is not a function".
assert.throws(() => W.windowState(String(at(21, 26)), WIN, UTC), (e) => e instanceof TypeError && /epoch milliseconds/.test(e.message));
assert.throws(() => W.windowState(new Date(at(21, 26)), WIN, UTC), (e) => e instanceof TypeError);
assert.throws(() => W.windowState(at(21, 26), [{ start: 60, duration: 1 }], UTC), RangeError);
assert.throws(() => W.windowState(at(21, 26), [{ start: 5, duration: 11 }], UTC), RangeError);
console.log("window tests passed");
