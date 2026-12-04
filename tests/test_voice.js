// I2 and I3: announcements (lines, dates, clips, duplicates), the settings defaults, and the migration.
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

// Event list
assert.equal(V.EVENTS.length, 9, "nine announcements");
const ids = V.EVENTS.map((e) => e.id);
assert.deepEqual(Object.keys(D.SETTINGS_DEFAULTS.voice.events).sort(), [...ids].sort(), "defaults list every event");

// The popup has one row per event, with the matching switch and test button
for (const id of ids) {
  assert.ok(popupHtml.includes(`data-voice-event="${id}"`), `popup row for ${id}`);
  assert.ok(popupHtml.includes(`data-setting="voice.events.${id}"`), `popup switch for ${id}`);
  assert.ok(popupHtml.includes(`data-voice-test="${id}"`), `popup test button for ${id}`);
}

// Spoken dates and lines
assert.equal(V.spokenDate("2027-03-05"), "March fifth");
assert.equal(V.spokenDate("2027-03-21"), "March twenty first");
assert.equal(V.spokenDate("2027-03-30"), "March thirtieth");
assert.equal(V.lineFor("datesFound", { loc: "HYD", date: "2027-03-05" }), "Good news! Dates found in Hyderabad. Earliest: March fifth.");
assert.equal(V.lineFor("noDates", { loc: "KOL" }), "No dates in Kolkata right now.");
assert.equal(V.lineFor("timeout", { open: true }), "The portal didn't respond. Opening the recovery window.");
assert.equal(V.lineFor("timeout", { open: false }), "The portal didn't respond. Press recover to refresh.");
assert.equal(V.lineFor("loginReady", {}), "Datebird here. The login page is ready.");
assert.equal(V.lineFor("windowSoon", {}), "Release window starts in one minute.");

// Recorded style: clips when they exist, otherwise the system voice; chime-only plays the chime
const none = () => false;
const all = () => true;
assert.deepEqual(V.segmentsFor("datesFound", { loc: "HYD", date: "2027-03-05" }, "recorded", none).map((s) => s.tts),
  ["Good news! Dates found in", "Hyderabad", "Earliest:", "March fifth"], "no clips: system voice for each part");
assert.deepEqual(V.segmentsFor("datesFound", { loc: "HYD", date: "2027-03-05" }, "recorded", all),
  [{ clip: "good-news-dates-found" }, { clip: "loc-hyderabad" }, { clip: "earliest" }, { tts: "March fifth" }],
  "clips: the date is always spoken, the rest comes from clips");
assert.deepEqual(V.segmentsFor("loginReady", {}, "chime", none), [{ clip: "chime" }]);
assert.deepEqual(V.segmentsFor("loginReady", {}, "system", all), [{ tts: "Datebird here. The login page is ready." }]);
for (const name of V.CLIP_NAMES) assert.equal(typeof name, "string");

// Duplicate rule: a repeat within 10 seconds is dropped
const last = {};
assert.equal(V.shouldPlay(last, "k", 0), true);
assert.equal(V.shouldPlay(last, "k", 5000), false, "within 10 s: dropped");
assert.equal(V.shouldPlay(last, "k", 11000), true, "after 10 s: plays");
assert.equal(V.shouldPlay(last, "other", 5000), true, "another event is not affected");

// Migration (I2/I3): old switches become the new settings
const m = D.migrateSettings({ recovery: { autoOpen: true }, announceIssues: true, playLoginChime: false });
assert.equal(m.recovery.autoOpenOnTimeout, true);
assert.equal("autoOpen" in m.recovery, false);
assert.equal("announceIssues" in m, false);
assert.equal("playLoginChime" in m, false);
// The old chime was off by default, so a saved "off" is the old default and becomes the new default (on).
assert.equal(m.voice.events.loginReady, true, "an old 'no chime' (the old default) becomes the new default: on");
const m2 = D.migrateSettings({ recovery: { autoOpen: false } });
assert.equal(m2.recovery.autoOpenOnTimeout, false);

// Defaults: the timeout-only rule is the default
assert.equal(D.SETTINGS_DEFAULTS.recovery.timeoutsBeforeOpen, 1);
assert.equal(D.SETTINGS_DEFAULTS.releaseWindows.readinessReminder, true);
console.log("voice tests passed");
