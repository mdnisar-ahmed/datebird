// Alerts. Pure functions, so they can be tested in Node. Three alerts only:
//   datesFound  Dates found in your range: sound, voice, desktop notification. Stays until dismissed.
//   humanCheck  A human check is needed: sound once, voice. Stays until the check clears.
//   signedOut   You are signed out (a session refresh failed): sound once, voice. Stays until you sign in.
// Everything else goes to the logbook and the button's second line, never to a toast or a sound.
// The service worker plays them: recorded clips when bundled, otherwise the system voice (chrome.tts).
(function () {
  const EVENTS = [
    { id: "datesFound", clip: null, button: "Go to tab",
      text: (p) => `Good news! Dates found in ${locName(p.loc)}. Earliest: ${spokenDate(p.date)}.` },
    { id: "humanCheck", clip: "human-check", button: null,
      text: () => "The portal wants a human check. Please tick the box." },
    { id: "signedOut", clip: "signed-out", button: "Sign in",
      text: () => "You're signed out. Please sign in." }
  ];

  const LOCATIONS = {
    CHE: { name: "Chennai", clip: "loc-chennai" },
    HYD: { name: "Hyderabad", clip: "loc-hyderabad" },
    KOL: { name: "Kolkata", clip: "loc-kolkata" },
    MUM: { name: "Mumbai", clip: "loc-mumbai" },
    DEL: { name: "New Delhi", clip: "loc-new-delhi" }
  };

  // The speech volume is fixed (80 %), so there is no setting for it.
  const SPEECH_VOLUME = 80;

  function locName(code) {
    return (LOCATIONS[code] && LOCATIONS[code].name) || code || "your location";
  }

  const ONES = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth",
    "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth",
    "eighteenth", "nineteenth"];
  const TENS_WORD = ["", "", "twenty", "thirty"];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December"];

  // Day number as words: 5 -> "fifth", 21 -> "twenty first", 30 -> "thirtieth".
  function ordinalDay(n) {
    if (n < 20) return ONES[n];
    const t = Math.floor(n / 10), o = n % 10;
    if (o === 0) return ["", "", "twentieth", "thirtieth"][t];
    return TENS_WORD[t] + " " + ONES[o];
  }

  // "2027-03-05" -> "March fifth". Anything else is returned unchanged.
  function spokenDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return String(iso || "");
    const month = MONTHS[Number(m[2]) - 1];
    if (!month) return String(iso);
    return `${month} ${ordinalDay(Number(m[3]))}`;
  }

  function eventById(id) {
    return EVENTS.find((e) => e.id === id) || null;
  }

  // The line for an event (also the toast text).
  function lineFor(id, params) {
    const ev = eventById(id);
    return ev ? ev.text(params || {}) : "";
  }

  // What to speak, in order. Each step is {clip} (a recorded file name) or {tts} (text for the system voice).
  function segmentsFor(id, params, style, hasClip) {
    if (style === "system") return [{ tts: lineFor(id, params) }];
    const check = typeof hasClip === "function" ? hasClip : () => false;
    const piece = (clip, text) => (clip && check(clip) ? { clip } : { tts: text });
    if (id === "datesFound") {
      const p = params || {};
      const loc = LOCATIONS[p.loc];
      return [
        piece("good-news-dates-found", "Good news! Dates found in"),
        piece(loc ? loc.clip : null, locName(p.loc)),
        piece("earliest", "Earliest:"),
        { tts: spokenDate(p.date) }
      ];
    }
    const ev = eventById(id);
    if (!ev) return [];
    return [piece(ev.clip, lineFor(id, params))];
  }

  // The same alert within this window is grouped on the toast (×N) and does not sound or speak again.
  const DUPLICATE_WINDOW_MS = 2 * 60 * 1000;

  // True when the alert should play now. lastPlayed is {key: time}; it is updated when true.
  function shouldPlay(lastPlayed, key, now) {
    const last = lastPlayed[key];
    if (last !== undefined && now - last < DUPLICATE_WINDOW_MS) return false;
    lastPlayed[key] = now;
    return true;
  }

  function keyFor(id, params) {
    return id + "|" + JSON.stringify(params || {});
  }

  // What one alert does, given the settings { sound, voice, desktop }:
  //  - the sound and the voice follow those switches;
  //  - the desktop notification is for dates found only;
  //  - every alert is a toast that stays until it is dismissed or cleared.
  function alertPlan(eventId, params, alerts) {
    const ev = eventById(eventId);
    if (!ev) return null;
    const a = alerts || {};
    return {
      id: eventId,
      text: lineFor(eventId, params),
      button: ev.button,
      toast: true,
      sticky: true,
      sound: a.sound !== false,
      voice: a.voice !== false,
      desktop: eventId === "datesFound" && a.desktop !== false
    };
  }

  const api = { EVENTS, LOCATIONS, SPEECH_VOLUME, CLIP_NAMES: [], DUPLICATE_WINDOW_MS, eventById, lineFor, segmentsFor,
    spokenDate, shouldPlay, keyFor, alertPlan, ordinalDay };
  // Every recorded clip name (assets/voice/<name>.m4a). The chime is assets/chime.m4a.
  api.CLIP_NAMES = [...EVENTS.map((e) => e.clip).filter(Boolean),
    ...Object.values(LOCATIONS).map((l) => l.clip), "good-news-dates-found", "earliest"];
  if (typeof window !== "undefined") window.DB_VOICE = api;
  if (typeof globalThis !== "undefined") globalThis.DB_VOICE = api;
})();
