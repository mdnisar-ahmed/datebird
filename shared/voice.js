// Announcements (I2). Pure functions, so they can be tested in Node.
// The service worker plays them: recorded clips from assets/voice/ when they exist, otherwise the
// system voice (chrome.tts). The chime-only style plays assets/chime.m4a.
(function () {
  // personalOnly events need the schedule checks, so the public build does not have them.
  const EVENTS = [
    { id: "loginReady", label: "Login page is ready", defaultOn: true, personalOnly: false, clip: "login-ready",
      text: () => "Datebird here. The login page is ready." },
    { id: "datesFound", label: "Dates found in your range", defaultOn: true, personalOnly: true,
      text: (p) => `Good news! Dates found in ${locName(p.loc)}. Earliest: ${spokenDate(p.date)}.` },
    { id: "noDates", label: "No dates (manual Check Now)", defaultOn: false, personalOnly: true, clip: "no-dates",
      text: (p) => `No dates in ${locName(p.loc)} right now.` },
    { id: "timeout", label: "Check timed out", defaultOn: true, personalOnly: true, clip: "timeout",
      text: (p) => p.open
        ? "The portal didn't respond. Opening the recovery window."
        : "The portal didn't respond. Press recover to refresh." },
    { id: "signedIn", label: "Session refreshed", defaultOn: true, personalOnly: true, clip: "signed-in-again",
      text: () => "You're signed in again." },
    { id: "sessionLost", label: "Session expired", defaultOn: true, personalOnly: true, clip: "session-expired",
      text: () => "Your session has expired. Press Open recovery window to sign in again." },
    { id: "portalError", label: "Portal error page", defaultOn: true, personalOnly: true, clip: "portal-error",
      text: () => "The portal showed an error. Press Open recovery window to refresh it." },
    { id: "humanCheck", label: "Human check showing", defaultOn: true, personalOnly: true, clip: "human-check",
      text: () => "The portal wants a human check. Please tick the box." },
    { id: "windowSoon", label: "Release window in 1 minute", defaultOn: true, personalOnly: true, clip: "window-1min",
      text: () => "Release window starts in one minute." }
  ];

  const LOCATIONS = {
    CHE: { name: "Chennai", clip: "loc-chennai" },
    HYD: { name: "Hyderabad", clip: "loc-hyderabad" },
    KOL: { name: "Kolkata", clip: "loc-kolkata" },
    MUM: { name: "Mumbai", clip: "loc-mumbai" },
    DEL: { name: "New Delhi", clip: "loc-new-delhi" }
  };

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

  // The spoken line for an event.
  function lineFor(id, params) {
    const ev = eventById(id);
    return ev ? ev.text(params || {}) : "";
  }

  // What to play, in order. Each step is {clip} (a recorded file name) or {tts} (text for the system voice).
  // style: "recorded" (clips when they exist, otherwise the system voice), "system" or "chime".
  // hasClip(name) says whether a clip file exists.
  function segmentsFor(id, params, style, hasClip) {
    if (style === "chime") return [{ clip: "chime" }];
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

  // A repeat of the same announcement within this many milliseconds is dropped.
  const DUPLICATE_WINDOW_MS = 10 * 1000;

  // True when the announcement should play now. lastPlayed is {key: time}; it is updated when true.
  function shouldPlay(lastPlayed, key, now) {
    const last = lastPlayed[key];
    if (last !== undefined && now - last < DUPLICATE_WINDOW_MS) return false;
    lastPlayed[key] = now;
    return true;
  }

  function keyFor(id, params) {
    return id + "|" + JSON.stringify(params || {});
  }

  // Every recorded clip name (assets/voice/<name>.m4a). The chime is assets/chime.m4a.
  const CLIP_NAMES = [
    ...EVENTS.map((e) => e.clip).filter(Boolean),
    ...Object.values(LOCATIONS).map((l) => l.clip),
    "good-news-dates-found", "earliest"
  ];

  const api = { EVENTS, LOCATIONS, CLIP_NAMES, DUPLICATE_WINDOW_MS, eventById, lineFor, segmentsFor, spokenDate,
    shouldPlay, keyFor, ordinalDay };
  if (typeof window !== "undefined") window.DB_VOICE = api;
  if (typeof globalThis !== "undefined") globalThis.DB_VOICE = api;
})();
