// Announcement playback (I2). Loaded by the service worker in both builds.
// Clips play in an offscreen document; the system voice is chrome.tts. One announcement plays at a time,
// and a repeat of the same announcement within 10 seconds is dropped.
(function () {
  const V = self.DB_VOICE;
  const SV = self.DB_STORAGE;
  const LOG_KEY = "voiceLog";

  const queue = { chain: Promise.resolve(), last: {}, pending: new Map(), nextId: 1, clipAvailable: new Map() };

  function clipUrl(name) {
    return name === "chime" ? chrome.runtime.getURL("assets/chime.m4a") : chrome.runtime.getURL("assets/voice/" + name + ".m4a");
  }

  // Checks once per clip name whether its file is bundled. Missing clips fall back to the system voice.
  async function checkClips() {
    await Promise.all(V.CLIP_NAMES.map(async (name) => {
      if (queue.clipAvailable.has(name)) return;
      try {
        const res = await fetch(clipUrl(name), { method: "HEAD" });
        queue.clipAvailable.set(name, res.ok);
      } catch (err) {
        queue.clipAvailable.set(name, false);
      }
    }));
  }

  async function ensureOffscreen() {
    if (!chrome.offscreen) return false;
    try {
      if (chrome.offscreen.hasDocument && (await chrome.offscreen.hasDocument())) return true;
      await chrome.offscreen.createDocument({
        url: "offscreen/offscreen.html",
        reasons: ["AUDIO_PLAYBACK"],
        justification: "Plays Datebird announcements even when the portal tab is in the background."
      });
    } catch (err) { /* already open */ }
    return true;
  }

  // Plays one recorded clip. Resolves when it ends, or after 8 seconds if nothing reports back.
  function playClip(name, volume) {
    return new Promise(async (resolve) => {
      const id = queue.nextId++;
      const timer = setTimeout(() => { queue.pending.delete(id); resolve(); }, 8000);
      queue.pending.set(id, () => { clearTimeout(timer); resolve(); });
      try {
        if (!(await ensureOffscreen())) return resolve();
        chrome.runtime.sendMessage({ type: "db:play-clip", id, url: clipUrl(name), volume }).catch(() => {});
      } catch (err) {
        clearTimeout(timer);
        queue.pending.delete(id);
        resolve();
      }
    });
  }

  // Speaks text with the most natural installed voice for the browser language. Resolves at the end.
  function speakText(text, volume) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 15000);
      const finish = () => { clearTimeout(timer); resolve(); };
      try {
        chrome.tts.getVoices((voices) => {
          const lang = chrome.i18n.getUILanguage ? chrome.i18n.getUILanguage() : "en-US";
          const prefix = String(lang).split("-")[0];
          const same = (voices || []).filter((v) => v.lang && v.lang.startsWith(prefix));
          const natural = same.find((v) => /Google|Natural|Neural/i.test(v.voiceName || "")) || same[0];
          chrome.tts.speak(text, {
            lang,
            voiceName: natural ? natural.voiceName : undefined,
            volume: Math.max(0, Math.min(1, volume / 100)),
            rate: 1,
            onEvent: (ev) => {
              if (["end", "error", "interrupted", "cancelled"].includes(ev.type)) finish();
            }
          }, () => { if (chrome.runtime.lastError) finish(); });
        });
      } catch (err) {
        finish();
      }
    });
  }

  async function logPlay(entry) {
    try {
      const data = await chrome.storage.session.get([LOG_KEY]);
      const log = Array.isArray(data[LOG_KEY]) ? data[LOG_KEY] : [];
      log.push(entry);
      await chrome.storage.session.set({ [LOG_KEY]: log.slice(-50) });
    } catch (err) { /* the log is for tests and debugging only */ }
  }

  // Announces an event. options.test plays it even when the event is off or it repeats (the popup's ▶ button).
  async function announce(eventId, params, options) {
    const opts = options || {};
    const settings = await SV.getSettings();
    const voice = { ...settings.voice, ...(opts.voice || {}) };
    if (!opts.test) {
      if (!voice.events || !voice.events[eventId]) return;
      if (!V.shouldPlay(queue.last, V.keyFor(eventId, params), Date.now())) return;
    }
    await checkClips();
    const segments = V.segmentsFor(eventId, params, voice.style, (n) => queue.clipAvailable.get(n) === true);
    await logPlay({ event: eventId, style: voice.style, at: Date.now(), test: !!opts.test });
    queue.chain = queue.chain.then(async () => {
      for (const seg of segments) {
        if (seg.clip) await playClip(seg.clip, voice.volume);
        else if (seg.tts) await speakText(seg.tts, voice.volume);
      }
    }).catch(() => {});
    return queue.chain;
  }

  // A window one minute away: a desktop notification too (personal build only; needs the permission).
  function notifyWindowSoon() {
    if (!chrome.notifications) return;
    chrome.notifications.create("dbWindow:" + Date.now(), {
      type: "basic",
      iconUrl: "icons/icon-128.png",
      title: "Datebird",
      message: "Release window starts in one minute. Make sure you're signed in and no human check is showing."
    }, () => { void chrome.runtime.lastError; });
  }

  self.dbAnnounce = announce;

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return false;
    if (msg.type === "db:clip-done") {
      const done = queue.pending.get(msg.id);
      if (done) { queue.pending.delete(msg.id); done(); }
      return false;
    }
    if (msg.type === "db:voice") {
      announce(msg.event, msg.params).catch(() => {});
      return false;
    }
    if (msg.type === "db:voice-test") {
      announce(msg.event, msg.params || {}, { test: true, voice: { style: msg.style, volume: msg.volume } })
        .then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    }
    if (msg.type === "db:human-check") {
      // A check page is showing in a portal tab: bring that tab to the front, and say so.
      if (msg.active && sender.tab) {
        chrome.windows.update(sender.tab.windowId, { focused: true }).catch(() => {});
        chrome.tabs.update(sender.tab.id, { active: true }).catch(() => {});
        announce("humanCheck", {}).catch(() => {});
      }
      return false;
    }
    if (msg.type === "db:readiness") {
      announce("windowSoon", {}).catch(() => {});
      notifyWindowSoon();
      return false;
    }
    return false;
  });
})();
