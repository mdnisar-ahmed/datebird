// Timing rules for automatic checks (G2): the release-window interval, ±10 % jitter, floors,
// and the migration that removes the retired Assist setting.
const path = require("path");
const base = path.join(__dirname, "..", "shared");
require(path.join(base, "windows.js"));
require(path.join(base, "timing.js"));
require(path.join(base, "defaults.js"));
const T = globalThis.DB_TIMING; const D = globalThis.DB_DEFAULTS; const assert = require("assert");

const W = [{ start: 26, duration: 1 }];
const inside = new Date(2026, 11, 1, 18, 26, 30).getTime();
const outside = new Date(2026, 11, 1, 18, 10, 0).getTime();
const cfg = { releaseWindows: { enabled: true, checkEverySeconds: 30, windows: W } };

// Inside a window: the release value, flagged as in-window.
assert.deepEqual(T.intervalSeconds(cfg, inside), { seconds: 30, inRelease: true });
// Outside a window: no automatic checks.
assert.equal(T.inReleaseNow(cfg, outside), false);
assert.equal(T.intervalSeconds(cfg, outside).inRelease, false);
// Release turned off: never automatic.
assert.equal(T.inReleaseNow({ releaseWindows: { ...cfg.releaseWindows, enabled: false } }, inside), false);
// Floor: never below 10 s.
assert.equal(T.intervalSeconds({ releaseWindows: { ...cfg.releaseWindows, checkEverySeconds: 5 } }, inside).seconds, 10);

// Jitter: ±10 % around the base, never below the 10 s floor.
assert.equal(T.jitteredMs(30, 0.5), 30000, "no offset at the midpoint");
assert.equal(T.jitteredMs(30, 0), 27000, "lowest value is -10 %");
assert.ok(T.jitteredMs(30, 0.999999) <= 33000, "highest value is +10 %");
assert.equal(T.jitteredMs(10, 0), 10000, "10 s floor holds");
for (let i = 0; i < 1000; i++) {
  const ms = T.jitteredMs(60, Math.random());
  assert.ok(ms >= 54000 && ms <= 66000, "every jittered wait within ±10 %");
}

// Regression: times are numbers. A Date or a string is rejected with a clear error.
assert.throws(() => T.intervalSeconds(cfg, new Date(inside)), (e) => e instanceof TypeError);
assert.throws(() => T.intervalSeconds(cfg, String(inside)), (e) => e instanceof TypeError);

// Migration: a saved Assist setting is removed, so no Assist Check state survives.
const migrated = D.migrateSettings({ assist: { enabled: true, intervalMinutes: 4 }, autoSubmit: false });
assert.equal("assist" in migrated, false);
const old90 = D.migrateSettings({ releaseWindows: { enabled: true, checkEverySeconds: 90, windows: [] } });
assert.equal(old90.releaseWindows.checkEverySeconds, 60, "a saved 90 s moves to 60 s");
// Defaults: release checks every 30 s; no Assist defaults.
assert.equal(D.SETTINGS_DEFAULTS.releaseWindows.checkEverySeconds, 30);
assert.equal("assist" in D.SETTINGS_DEFAULTS, false);

console.log("timing tests passed");
