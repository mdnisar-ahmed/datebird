// Alerts: the three alerts, what each one does with the three settings, the lines, the dates, the grouping,
// and the migration of older settings.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function load(file) {
  const g = {};
  new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", file), "utf8"))(g);
  return g;
}
const V = load("shared/voice.js").DB_VOICE;
const D = load("shared/defaults.js").DB_DEFAULTS;
const popupHtml = fs.readFileSync(path.join(__dirname, "..", "popup", "popup.html"), "utf8");

// Exactly three alerts
assert.deepEqual(V.EVENTS.map((e) => e.id).sort(), ["datesFound", "humanCheck", "signedOut"]);
for (const removed of ["checkResult", "signedIn", "slow", "pse0501", "loginReady", "noDates", "timeout", "portalError", "windowSoon", "sessionLost", "recoveryFailed"]) {
  assert.equal(V.eventById(removed), null, `${removed} is gone`);
}

// Lines and dates
assert.equal(V.spokenDate("2027-03-05"), "March fifth");
assert.equal(V.spokenDate("2027-03-30"), "March thirtieth");
assert.equal(V.lineFor("datesFound", { loc: "HYD", date: "2027-03-05" }), "Good news! Dates found in Hyderabad. Earliest: March fifth.");
assert.equal(V.lineFor("humanCheck", {}), "The portal wants a human check. Please tick the box.");
assert.equal(V.lineFor("signedOut", {}), "You're signed out. Please sign in.");

// Spoken pieces: clips when they exist, otherwise the system voice
const none = () => false;
assert.deepEqual(V.segmentsFor("datesFound", { loc: "HYD", date: "2027-03-05" }, "recorded", none).map((s) => s.tts),
  ["Good news! Dates found in", "Hyderabad", "Earliest:", "March fifth"]);

// What each alert does with the settings
const ON = { sound: true, voice: true, desktop: true };
const OFF = { sound: false, voice: false, desktop: false };
const plan = (id, alerts) => V.alertPlan(id, { loc: "HYD", date: "2027-03-05" }, alerts);

// Dates found: sound, voice, a desktop notification, a toast that stays with "Go to tab"
let p = plan("datesFound", ON);
assert.equal(p.sound, true); assert.equal(p.voice, true); assert.equal(p.desktop, true);
assert.equal(p.sticky, true, "stays until dismissed");
assert.equal(p.button, "Go to tab");
assert.equal(plan("datesFound", { sound: false, voice: true, desktop: true }).sound, false, "Sound off: no sound");
assert.equal(plan("datesFound", { sound: true, voice: false, desktop: true }).voice, false, "Voice off: no voice");
assert.equal(plan("datesFound", { sound: true, voice: true, desktop: false }).desktop, false, "Desktop off: no notification");

// Human check and signed out: sound and voice, no desktop notification, sticky
for (const id of ["humanCheck", "signedOut"]) {
  const q = plan(id, ON);
  assert.equal(q.sound, true); assert.equal(q.voice, true); assert.equal(q.desktop, false, `${id}: no desktop notification`);
  assert.equal(q.sticky, true);
  assert.equal(plan(id, OFF).sound, false);
}
assert.equal(plan("signedOut", ON).button, "Sign in");
assert.equal(plan("humanCheck", ON).button, null, "the human check has no button: it clears by itself");

// Repeats within 2 minutes are grouped, not played again
const last = {};
assert.equal(V.shouldPlay(last, "k", 0), true);
assert.equal(V.shouldPlay(last, "k", 60000), false, "1 minute later: grouped");
assert.equal(V.shouldPlay(last, "k", 121000), true, "after 2 minutes: plays");

// The popup: three switches and one test button
for (const id of ["alerts.sound", "alerts.voice", "alerts.desktop"]) {
  assert.ok(popupHtml.includes(`data-setting="${id}"`), `popup has ${id}`);
}
assert.equal(popupHtml.includes("data-voice-event="), false, "no per-event rows");
assert.equal(popupHtml.includes("readinessReminder"), false, "no readiness reminder");

// Defaults
assert.deepEqual(D.SETTINGS_DEFAULTS.alerts, { sound: true, voice: true, desktop: true });
assert.equal(D.SETTINGS_DEFAULTS.sessionRefresh.timeoutsBeforeRefresh, 2);

// Migration: old settings keep their choices
const m = D.migrateSettings({ recovery: { autoOpen: true }, announceIssues: true, voice: { events: { datesFound: false } }, notify: { desktop: false, sound: true, volume: 50 } });
assert.equal(m.sessionRefresh.autoRefreshOnTimeout, true);
assert.equal(m.alerts.voice, false, "a saved 'no dates found voice' turns Voice off");
assert.equal(m.alerts.desktop, false);
assert.equal(m.alerts.sound, true);
assert.equal("voice" in m, false); assert.equal("notify" in m, false); assert.equal("recovery" in m, false);
const r = D.migrateSettings({ releaseWindows: { enabled: true, checkEverySeconds: 30, windows: [{ start: 1, duration: 1 }] } });
assert.equal(r.dropTimes.enabled, true, "releaseWindows becomes dropTimes");
assert.equal("releaseWindows" in r, false);
console.log("alert tests passed");
