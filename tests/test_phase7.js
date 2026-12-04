const base = require("path").join(__dirname, "..", "shared") + "/";
require(base + "release.js");
const R = globalThis.DB_RELEASE; const assert = require("assert");
const W = [{start:26,duration:2},{start:56,duration:2}];
// membership: :26 and :27 on, :28 off, :56 and :57 on
const at = (m) => new Date(2026, 11, 1, 18, m, 30);
assert.equal(R.inReleaseWindow(at(26), W), true);
assert.equal(R.inReleaseWindow(at(27), W), true);
assert.equal(R.inReleaseWindow(at(28), W), false, "end minute excluded");
assert.equal(R.inReleaseWindow(at(57), W), true);
assert.equal(R.inReleaseWindow(at(0), W), false);
// labels
assert.equal(R.startLabel(W[0]), ":26"); assert.equal(R.endLabel(W[0]), ":28");
// wrap around the hour: start 58, 5 min -> 58,59,0,1,2
const wrap = [{start:58,duration:5}];
assert.deepEqual(R.coveredMinutes(wrap[0]), [58,59,0,1,2]);
assert.equal(R.inReleaseWindow(at(1), wrap), true); assert.equal(R.inReleaseWindow(at(3), wrap), false);
assert.equal(R.endLabel(wrap[0]), ":03");
// overlap detection
assert.equal(R.findOverlap(W), null);
assert.deepEqual(R.findOverlap([{start:26,duration:3},{start:28,duration:2}]), [0,1]);
assert.deepEqual(R.findOverlap([{start:58,duration:4},{start:1,duration:1}]), [0,1], "wrap overlap");
assert.equal(R.findOverlap([{start:10,duration:2},{start:12,duration:2}]), null, "adjacent is fine");
// validity
assert.equal(R.isValidWindow({start:59,duration:10}), true);
assert.equal(R.isValidWindow({start:60,duration:2}), false);
assert.equal(R.isValidWindow({start:5,duration:11}), false);
// next window: at :10 with windows at :26 -> about 16 min
const next = R.secondsToNextWindow(at(10), W);
assert.equal(next, 16*60 - 30, "seconds from :10:30 to :26:00");
assert.equal(R.secondsToNextWindow(at(26), W), 0, "inside now");
assert.equal(R.secondsToNextWindow(at(10), []), null);
console.log("phase 7 release window tests passed");
