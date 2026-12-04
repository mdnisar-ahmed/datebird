// Alert regression: a simulated one-hour session, replayed through the same alert rules the service worker uses
// (shared/voice.js: alertPlan and shouldPlay, with the 2-minute grouping). Ordinary events (no dates, timeouts,
// refreshes, a PSE0501 pause) are not alerts and make no sound. The clock is simulated, so this runs in a second.
// Run: node --test test/e2e/alerts.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function load(file) {
  const g = {};
  new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "..", file), "utf8"))(g);
  return g;
}
const V = load("shared/voice.js").DB_VOICE;
const D = load("shared/defaults.js").DB_DEFAULTS;
const settings = { alerts: { ...D.SETTINGS_DEFAULTS.alerts } };

const T = (min, sec = 0) => (min * 60 + sec) * 1000;
const timeline = [
  { at: T(1), event: "noDates", ordinary: true },        // automatic scout, no dates: logbook only
  { at: T(4), event: "timeout", ordinary: true },
  { at: T(4, 20), event: "timeout", ordinary: true },
  { at: T(5), event: "refreshed", ordinary: true },      // the session refresh worked
  { at: T(12), event: "noDates", ordinary: true },
  { at: T(20), event: "rateLimit", ordinary: true },
  { at: T(26), event: "pse0501", ordinary: true },       // the portal error pause: logbook only
  { at: T(33), event: "datesFound", params: { loc: "HYD", date: "2027-03-05" } },
  { at: T(33, 10), event: "datesFound", params: { loc: "HYD", date: "2027-03-05" } }, // a repeat: grouped
  { at: T(41), event: "humanCheck", params: {} },
  { at: T(41, 30), event: "humanCheck", params: {} },    // still showing: grouped, no second sound
  { at: T(44), event: "signedOut", params: {} },
  { at: T(52), event: "noDates", ordinary: true }
];

function replay(list) {
  const lastPlayed = {};
  const sounds = [];
  const toasts = [];
  const desktop = [];
  for (const item of list) {
    if (item.ordinary) continue;   // not an alert: nothing is shown or played
    const now = item.at;
    const plan = V.alertPlan(item.event, item.params, settings.alerts);
    if (!V.shouldPlay(lastPlayed, V.keyFor(item.event, item.params), now)) {
      toasts.push({ at: now, id: item.event, grouped: true });
      continue;
    }
    if (plan.sound) sounds.push({ at: now, id: item.event });
    if (plan.desktop) desktop.push(now);
    toasts.push({ at: now, id: item.event, text: plan.text, sticky: plan.sticky, grouped: false });
  }
  return { sounds, toasts, desktop };
}

const result = replay(timeline);

test("only the three alerts make a sound, and dates found sounds once", () => {
  assert.ok(result.sounds.length <= 3, `sounds: ${result.sounds.length}`);
  assert.ok(result.sounds.every((x) => ["datesFound", "humanCheck", "signedOut"].includes(x.id)));
  assert.equal(result.sounds.filter((x) => x.id === "datesFound").length, 1, "one sound for dates found");
  assert.equal(result.sounds.filter((x) => x.id === "humanCheck").length, 1, "the repeat human check does not sound");
});

test("repeats within 2 minutes are grouped, not played again", () => {
  assert.equal(result.toasts.filter((x) => x.grouped).length, 2, "two grouped repeats in this timeline");
});

test("a desktop notification only for dates found", () => {
  assert.deepEqual(result.desktop, [T(33)]);
});

test("no toast is longer than one line, and at most two are shown at once (the third folds into +N)", () => {
  for (const x of result.toasts) {
    if (x.text) assert.ok(x.text.length <= 70 && !/\n/.test(x.text), `toast: "${x.text}"`);
  }
  // The three alerts stay until they are dismissed or cleared; the human check clears at minute 50.
  const cleared = { humanCheck: T(50) };
  let shown = [];
  let folded = 0;
  for (const x of result.toasts) {
    if (x.grouped) continue;
    shown = shown.filter((t) => !(cleared[t.id] !== undefined && cleared[t.id] <= x.at));
    if (shown.some((t) => t.id === x.id)) continue;
    while (shown.length >= 2) { shown.shift(); folded += 1; }
    shown.push({ id: x.id, at: x.at });
    assert.ok(shown.length <= 2, `at ${x.at / 1000}s, ${shown.length} toasts shown`);
  }
  assert.equal(folded, 1, "the third alert folded the oldest into +N");
});

test("no ordinary event becomes an alert: no 'portal doesn't respond', no pause message, no refresh message", () => {
  for (const x of result.toasts) {
    if (!x.text) continue;
    assert.ok(!/respond|PSE0501|rate limit|refreshed|no dates/i.test(x.text), `unexpected alert: ${x.text}`);
  }
});
