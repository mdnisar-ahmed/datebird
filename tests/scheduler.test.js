// Scheduler tests with a fake clock (G4). The real scheduler core runs; time, timers, storage,
// the checker and the portal's response are all fakes, so every test finishes instantly.
// Run: npm test   (or node --test tests/)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const base = path.join(__dirname, "..", "shared");
globalThis.window = globalThis;
require(path.join(base, "defaults.js"));
require(path.join(base, "locations.js"));
require(path.join(base, "format.js"));
require(path.join(base, "windows.js"));
require(path.join(base, "scheduler-core.js"));
const CORE = globalThis.DB_SCHEDULER_CORE;
const DEF = globalThis.DB_DEFAULTS;
const L = globalThis.DB_LOCATIONS;
const F = globalThis.DB_FORMAT;
const W = globalThis.DB_WINDOWS;

// ---------- Fixtures ----------

const GUID = { CHE: "3f6bf614-b0db-ec11-a7b4-001dd80234f6", HYD: "436bf614-b0db-ec11-a7b4-001dd80234f6", MUM: "486bf614-b0db-ec11-a7b4-001dd80234f6" };
const CODE_OF = Object.fromEntries(Object.entries(GUID).map(([k, v]) => [v, k]));
const NAME_OF = { CHE: "CHENNAI VAC", HYD: "HYDERABAD VAC", MUM: "MUMBAI VAC" };
const T0 = Date.UTC(2026, 11, 1, 21, 0, 0); // 21:00:00 UTC; the tests use UTC (timezone offset 0)
const at = (h, m, s = 0) => Date.UTC(2026, 11, 1, h, m, s);
const hourLater = (ms) => ms + 3600000;

const clone = (v) => JSON.parse(JSON.stringify(v));

// Fake clock: timers fire in order as run(untilMs) advances time.
function makeClock(startMs) {
  let t = startMs;
  let seq = 0;
  let timers = [];
  async function flush() {
    for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
  }
  const clock = {
    now: () => t,
    setTimeout(fn, ms) {
      const h = { at: t + Math.max(0, ms), fn, id: ++seq, dead: false };
      timers.push(h);
      return h;
    },
    clearTimeout(h) { if (h) h.dead = true; },
    setInterval() { return 0; },
    sleep(ms) { return new Promise((resolve) => clock.setTimeout(resolve, ms)); },
    async run(untilMs) {
      await flush();
      for (;;) {
        let best = null;
        for (const h of timers) {
          if (!h.dead && h.at <= untilMs && (!best || h.at < best.at || (h.at === best.at && h.id < best.id))) best = h;
        }
        if (!best) break;
        best.dead = true;
        t = Math.max(t, best.at);
        best.fn();
        await flush();
      }
      timers = timers.filter((h) => !h.dead);
      t = Math.max(t, untilMs);
      await flush();
    }
  };
  return clock;
}

// The browser's stored settings, merged over the defaults like the real storage layer.
function makeStorage(initial, onChanged) {
  let settings = DEF.deepMerge(DEF.SETTINGS_DEFAULTS, initial);
  return {
    get: () => clone(settings),
    async getSettings() { return clone(settings); },
    async saveSettings(patch) {
      const old = clone(settings);
      settings = DEF.deepMerge(settings, patch);
      onChanged(old, clone(settings));
    },
    async getActiveProfile() { return null; }
  };
}

// The portal, as the scheduler sees it: a response takes `latency(guid)` ms; `outcome(guid, n)` says what it shows.
function makeChecker(clock, log, opts) {
  const sel = {
    value: "",
    options: [{ value: "", textContent: "Select" }].concat(opts.locations.map((k) => ({ value: GUID[k], textContent: NAME_OF[k] })))
  };
  const stats = { inFlight: 0, maxInFlight: 0, starts: 0, statuses: [] };
  let n = 0;
  return {
    stats,
    select: () => sel,
    async checkOne(guid) {
      n++;
      stats.starts++;
      stats.inFlight++;
      stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
      log.push({ type: "start", code: CODE_OF[guid], at: clock.now() });
      await clock.sleep(opts.latency(guid));
      stats.inFlight--;
      log.push({ type: "end", code: CODE_OF[guid], at: clock.now() });
      return opts.outcome(guid, n);
    },
    async handleOutcome(guid, code, outcome) {
      if (outcome.kind === "timeout") return "timeout";
      if (["rateLimit", "sdh", "sessionExpired"].includes(outcome.kind)) return "portal";
      if (outcome.kind === "dates") return "found";
      return "ok";
    },
    status(text, kind) { stats.statuses.push({ text, kind }); }
  };
}

// Builds a scheduler with a fake clock and a fake portal. `settings` overrides the stored settings.
async function setup({ start = T0, windows = [{ start: 26, duration: 1 }], every = 10, release = true,
  locations = ["CHE", "HYD", "MUM"], latency = () => 1000, outcome = () => ({ kind: "none", dates: [] }),
  extra = {}, hooks = {} } = {}) {
  const clock = makeClock(start);
  const log = [];
  let core;
  const storage = makeStorage(DEF.deepMerge({
    releaseWindows: { enabled: release, checkEverySeconds: every, windows },
    locations: { enabled: locations.map((k) => GUID[k]) },
    check: { lastLocation: null, responseTimeoutSec: 20 }
  }, extra), (before, after) => core.onSettingsChanged(before, after));
  const checker = makeChecker(clock, log, { locations, latency, outcome });
  const deps = {
    now: () => clock.now(),
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (h) => clock.clearTimeout(h),
    setInterval: () => 0,
    random: () => 0.5,                       // no jitter, so the timings are exact
    claim: async () => true,
    notifyHidden: () => {},
    isHidden: () => false,
    emit: () => {},
    log: () => {},
    storage,
    checker,
    locations: L,
    format: F,
    windows: W,
    timing: {
      tzOffsetAt: () => 0,
      intervalSeconds: (config) => ({ seconds: Math.max(10, config.releaseWindows.checkEverySeconds), inRelease: true }),
      jitteredMs: (seconds) => Math.max(10000, Math.round(seconds * 1000))
    },
    ...hooks
  };
  core = CORE.createScheduler(deps);
  await core.start();
  await clock.run(start);
  return { clock, core, storage, checker, log, stats: checker.stats };
}

const startsOf = (log) => log.filter((e) => e.type === "start");

// ---------- 1–4. Window maths (the cases are also in tests/test_windows.js) ----------

test("1. just before 21:26:00 the next window starts at 21:26:00.000", () => {
  const st = W.windowState(at(21, 25) + 59500, [{ start: 26, duration: 1 }, { start: 56, duration: 1 }], 0);
  assert.equal(st.inWindow, false);
  assert.equal(st.nextStart, at(21, 26));
});

test("2. at 21:26:30 we are inside the window, which ends at 21:27:00", () => {
  const st = W.windowState(at(21, 26) + 30000, [{ start: 26, duration: 1 }, { start: 56, duration: 1 }], 0);
  assert.equal(st.inWindow, true);
  assert.equal(st.end, at(21, 27));
});

test("3. at 21:27:00.000 the window is over and the next start is 21:56:00", () => {
  const st = W.windowState(at(21, 27), [{ start: 26, duration: 1 }, { start: 56, duration: 1 }], 0);
  assert.equal(st.inWindow, false);
  assert.equal(st.nextStart, at(21, 56));
});

test("4. a window at :59 for 2 minutes works across the hour (22:00:30 is inside, ends 22:01)", () => {
  const st = W.windowState(at(22, 0) + 30000, [{ start: 59, duration: 2 }], 0);
  assert.equal(st.inWindow, true);
  assert.equal(st.end, at(22, 1));
});

// ---------- 5. Timing inside a window ----------

test("5. 10 s interval, 4 s responses, a 10-minute window: checks start every 14 s, from the window start, none at or after its end", async () => {
  const { clock, log } = await setup({
    start: at(20, 59, 30),
    windows: [{ start: 0, duration: 10 }],
    every: 10,
    latency: () => 4000
  });
  await clock.run(at(21, 15));
  const starts = startsOf(log).map((e) => (e.at - at(21, 0)) / 1000);
  assert.deepEqual(starts, Array.from({ length: 43 }, (_, i) => i * 14), "starts at 0, 14, 28 … 588 s");
  assert.ok(starts.every((s) => s < 600), "no check starts at or after the 21:10:00 window end");
});

// ---------- 6. One check at a time ----------

test("6. 25 s responses with a 10 s interval: never more than one check in flight, and each wait starts after the response", async () => {
  const { clock, log, stats } = await setup({
    start: at(20, 59, 30),
    windows: [{ start: 0, duration: 10 }],
    every: 10,
    latency: () => 25000
  });
  await clock.run(at(21, 10));
  assert.equal(stats.maxInFlight, 1, "never two checks in flight");
  const ends = log.filter((e) => e.type === "end").map((e) => e.at);
  const starts = startsOf(log).map((e) => e.at);
  starts.slice(1).forEach((s, i) => assert.equal(s - ends[i], 10000, "the wait is measured from the response's end"));
});

// ---------- 7. The location sequence continues across windows ----------

test("7. the location sequence CHE → HYD → MUM continues across two windows", async () => {
  const { clock, log } = await setup({
    start: at(20, 59, 30),
    windows: [{ start: 0, duration: 4 }, { start: 30, duration: 4 }],
    every: 10,
    latency: () => 1000
  });
  await clock.run(at(21, 40));
  const codes = startsOf(log).map((e) => e.code);
  assert.ok(codes.length >= 6, "several checks ran in both windows");
  const order = ["CHE", "HYD", "MUM"];
  codes.forEach((c, i) => {
    if (i > 0) assert.equal(c, order[(order.indexOf(codes[i - 1]) + 1) % 3], `after ${codes[i - 1]} comes the next location`);
  });
  const inSecond = startsOf(log).filter((e) => e.at >= at(21, 30));
  assert.ok(inSecond.length > 0, "the second window also checked");
});

// ---------- 8. Settings changes while idle start nothing ----------

test("8. changing the window, the interval and the chips while idle starts zero checks", async () => {
  const { clock, storage, log } = await setup({ start: at(20, 40), windows: [{ start: 26, duration: 1 }] });
  await storage.saveSettings({ releaseWindows: { checkEverySeconds: 15 } });
  await storage.saveSettings({ locations: { enabled: [GUID.HYD] } });
  await storage.saveSettings({ releaseWindows: { windows: [{ start: 30, duration: 2 }] } });
  await clock.run(at(20, 55));
  assert.equal(startsOf(log).length, 0, "no check while outside every window");
});

// ---------- 9. Rate limit skips this window and the next one ----------

test("9. a 1015 in window 1 means zero checks in window 2, and checks resume in window 3", async () => {
  const { clock, log, storage } = await setup({
    start: at(20, 59, 30),
    windows: [{ start: 26, duration: 1 }, { start: 56, duration: 1 }],
    every: 10,
    latency: () => 1000,
    outcome: (guid, n) => (n === 1 ? { kind: "rateLimit", dates: [] } : { kind: "none", dates: [] })
  });
  await clock.run(hourLater(at(21, 0)) + 40 * 60000); // to 21:40 plus a window
  const starts = startsOf(log).map((e) => e.at);
  assert.equal(starts[0], at(21, 26), "the first check is at the 21:26 window start");
  assert.equal(starts.filter((s) => s > at(21, 26) && s < at(21, 56) + 60000).length, 0, "nothing in the rest of window 1 or in window 2");
  // The back-off ends at the start of the window after the next one: 22:26.
  assert.equal(storage.get().backoff.until, at(22, 26));
  await clock.run(at(22, 27));
  const resumed = startsOf(log).map((e) => e.at).filter((s) => s >= at(22, 26));
  assert.ok(resumed.length >= 1 && resumed[0] === at(22, 26), "checks resume at 22:26 (window 3)");
});

// ---------- 10. Release Window Checks off: no automatic checks ----------

test("10. Release Window Checks off: zero automatic checks over two hours", async () => {
  const { clock, log } = await setup({
    start: at(20, 0),
    windows: [{ start: 26, duration: 10 }, { start: 56, duration: 10 }],
    release: false
  });
  await clock.run(at(22, 0));
  assert.equal(startsOf(log).length, 0);
});

// ---------- 11. CHECK NOW: presses while checking are ignored; one check at a time ----------

test("11. three quick CHECK NOW presses start one check; the presses in between are ignored", async () => {
  const { clock, core, log, stats } = await setup({
    start: at(20, 0),
    windows: [{ start: 26, duration: 1 }],
    release: false,
    latency: () => 3000
  });
  core.checkNow("next");
  core.checkNow("next");
  core.checkNow("next");
  await clock.run(at(20, 0) + 10000);
  assert.equal(stats.starts, 1, "exactly one check ran");
  assert.equal(stats.maxInFlight, 1);
  assert.equal(startsOf(log)[0].code, "CHE", "the first press checks the first location");
});

test("11b. each completed press advances one location in the sequence", async () => {
  const { clock, core, log } = await setup({
    start: at(20, 0),
    windows: [{ start: 26, duration: 1 }],
    release: false,
    latency: () => 1000
  });
  core.checkNow("next");
  await clock.run(at(20, 0) + 2000);
  core.checkNow("next");
  await clock.run(at(20, 0) + 4000);
  core.checkNow("next");
  await clock.run(at(20, 0) + 6000);
  assert.deepEqual(startsOf(log).map((e) => e.code), ["CHE", "HYD", "MUM"]);
});

// ---------- 12. Times are numbers; a bad time never stops the loop for good ----------

test("12. a string time is reported as a clear error, and the loop carries on", async () => {
  const clock = makeClock(at(20, 59, 30));
  const log = [];
  let poisoned = false;
  let core;
  const storage = makeStorage({
    releaseWindows: { enabled: true, checkEverySeconds: 10, windows: [{ start: 0, duration: 10 }] },
    locations: { enabled: [GUID.CHE] }
  }, (b, a) => core.onSettingsChanged(b, a));
  const checker = makeChecker(clock, log, { locations: ["CHE"], latency: () => 1000, outcome: () => ({ kind: "none", dates: [] }) });
  core = CORE.createScheduler({
    now: () => {
      // The first time the loop asks for the time after the start, hand it a string.
      if (!poisoned && clock.now() >= at(21, 0)) { poisoned = true; return "21:00:00"; }
      return clock.now();
    },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (h) => clock.clearTimeout(h),
    setInterval: () => 0,
    random: () => 0.5,
    claim: async () => true,
    notifyHidden: () => {}, isHidden: () => false, emit: () => {}, log: () => {},
    storage, checker, locations: L, format: F, windows: W,
    timing: {
      tzOffsetAt: () => 0,
      intervalSeconds: (c) => ({ seconds: c.releaseWindows.checkEverySeconds, inRelease: true }),
      jitteredMs: (s) => s * 1000
    }
  });
  await core.start();
  await clock.run(at(21, 5));
  assert.ok(checker.stats.statuses.some((s) => /Scheduler error \(retrying\)/.test(s.text) && /epoch milliseconds/.test(s.text)),
    "the error is shown with the clear message");
  assert.ok(startsOf(log).length > 0, "the loop kept running and checked after the error");
});

// ---------- 13. A tab left behind by an extension reload stops, with one message ----------

test("13. after an extension reload the scheduler stops for good and says to refresh (no retry loop)", async () => {
  const clock = makeClock(at(20, 0));
  const log = [];
  let core;
  let attempts = 0;
  const storage = makeStorage({
    releaseWindows: { enabled: true, checkEverySeconds: 10, windows: [{ start: 0, duration: 10 }] },
    locations: { enabled: [GUID.CHE] }
  }, (b, a) => core.onSettingsChanged(b, a));
  const checker = makeChecker(clock, log, { locations: ["CHE"], latency: () => 1000, outcome: () => ({ kind: "none", dates: [] }) });
  checker.checkOne = async () => { attempts++; throw new Error("Extension context invalidated."); };
  core = CORE.createScheduler({
    now: () => clock.now(), setTimeout: (fn, ms) => clock.setTimeout(fn, ms), clearTimeout: (h) => clock.clearTimeout(h),
    setInterval: () => 0, random: () => 0.5, claim: async () => true, notifyHidden: () => {}, isHidden: () => false,
    emit: () => {}, log: () => {}, storage, checker, locations: L, format: F, windows: W,
    timing: { tzOffsetAt: () => 0, intervalSeconds: (c) => ({ seconds: 10, inRelease: true }), jitteredMs: (s) => s * 1000 }
  });
  await core.start();
  await clock.run(at(20, 30));
  assert.equal(attempts, 1, "one attempt, then the loop stops");
  assert.ok(checker.stats.statuses.some((s) => /Refresh this page/.test(s.text)), "the page is told to refresh");
  assert.equal(core.state().owner, false);
});

// ---------- 14. A timeout stops the automatic checks: no retry until Retry or a refresh ----------

test("14. a timeout stops the automatic checks: no further checks, and the state is PAUSED_TIMEOUT", async () => {
  const { clock, core, log } = await setup({
    start: at(20, 59, 30),
    windows: [{ start: 0, duration: 10 }],
    every: 10,
    latency: () => 1000,
    outcome: (guid, n) => (n === 1 ? { kind: "timeout", dates: [] } : { kind: "none", dates: [] })
  });
  await clock.run(at(21, 5));
  assert.equal(startsOf(log).length, 1, "one attempt, then no retry");
  assert.equal(core.state().state, "PAUSED_TIMEOUT");
});

// ---------- 15–16. Recovery window: after two timeouts, only when the setting is on, at most every 5 minutes ----------

async function timeoutRig(autoOpen, timeoutsBeforeOpen = 1) {
  let opened = 0;
  const rig = await setup({
    start: at(20, 0),
    windows: [{ start: 26, duration: 1 }],
    release: false,
    latency: () => 1000,
    outcome: () => ({ kind: "timeout", dates: [] }),
    extra: { recovery: { autoOpenOnTimeout: autoOpen, timeoutsBeforeOpen } },
    hooks: { requestRecovery: () => { opened++; } }
  });
  return { ...rig, opened: () => opened };
}

test("15. auto-open off (I3): two timeouts open nothing", async () => {
  const { clock, core, opened } = await timeoutRig(false);
  core.checkNow("last");
  await clock.run(at(20, 0) + 3000);
  core.checkNow("last");
  await clock.run(at(20, 0) + 6000);
  assert.equal(opened(), 0);
});

test("16. open after 2 timeouts (I3): opens after the 2nd timeout in a row, then not again within 5 minutes, and again after 5 minutes", async () => {
  const { clock, core, opened } = await timeoutRig(true, 2);
  core.checkNow("last");
  await clock.run(at(20, 0) + 3000);
  assert.equal(opened(), 0, "not after one timeout");
  core.checkNow("last");
  await clock.run(at(20, 0) + 6000);
  assert.equal(opened(), 1, "opens after the second timeout");
  core.checkNow("last");
  await clock.run(at(20, 0) + 9000);
  assert.equal(opened(), 1, "a third timeout within 5 minutes does not open another");
  await clock.run(at(20, 0) + 6 * 60000);
  core.checkNow("last");
  await clock.run(at(20, 0) + 6 * 60000 + 3000);
  assert.equal(opened(), 2, "after 5 minutes, the next timeout may open one again");
});

test("17. open after 1 timeout (the default, I3): the first timeout opens the window", async () => {
  const { clock, core, opened } = await timeoutRig(true, 1);
  core.checkNow("last");
  await clock.run(at(20, 0) + 3000);
  assert.equal(opened(), 1);
});

// ---------- 18. Human check (I3): checks stop, nothing is opened, nothing is worked around ----------

test("18. human check (I3): while it shows, no check runs and no window opens; it resumes only from a new Check Now", async () => {
  let human = false;
  let opened = 0;
  let calls = 0;
  const rig = await setup({
    start: at(20, 0),
    windows: [{ start: 26, duration: 1 }],
    release: true,
    latency: () => 100,
    outcome: () => { calls++; return { kind: "none", dates: [] }; },
    extra: { recovery: { autoOpenOnTimeout: true, timeoutsBeforeOpen: 1 } },
    hooks: { humanCheck: () => human, requestRecovery: () => { opened++; } }
  });
  human = true;
  rig.core.checkNow("last");
  await rig.clock.run(at(20, 0) + 5000);
  assert.equal(calls, 0, "no check while the human check shows");
  assert.equal(opened, 0, "no recovery window opens for a human check");
  human = false;
  await rig.clock.run(at(20, 0) + 10000);
  assert.equal(calls, 0, "clearing it does not start checks by itself outside a release window");
});

// ---------- Fixture sanity: the tests really use the core ----------

test("the core is the scheduler under test", () => {
  assert.equal(typeof CORE.createScheduler, "function");
  assert.equal(CORE.STATE.IDLE, "IDLE");
});
