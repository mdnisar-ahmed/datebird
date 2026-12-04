// Alerts in the service worker. Loaded by the service worker in both builds.
// Each alert is planned by DB_VOICE.alertPlan (toast, sound, voice, desktop notification), then played
// one at a time. A repeat within 2 minutes is grouped on the toast (×N), not played again.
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
        justification: "Plays Datebird alerts even when the portal tab is in the background."
      });
    } catch (err) { /* already open */ }
    return true;
  }

  // Plays one clip. Resolves when it ends, or after 8 seconds if nothing reports back.
  // Browsers without an offscreen document (Firefox) play it from the background page.
  function playClip(name, volume) {
    if (!chrome.offscreen) {
      return new Promise((resolve) => {
        try {
          const audio = new Audio(clipUrl(name));
          audio.volume = Math.max(0, Math.min(1, (Number(volume) || 0) / 100));
          audio.onended = resolve;
          audio.onerror = resolve;
          audio.play().catch(resolve);
        } catch (err) {
          resolve();
        }
      });
    }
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
  // Without chrome.tts (Firefox) the line is skipped.
  function speakText(text, volume) {
    if (!chrome.tts) return Promise.resolve();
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

  // Sends a message to the schedule tabs (the on-page panel shows the toasts).
  async function toScheduleTabs(message) {
    try {
      const data = await chrome.storage.session.get("dbSession");
      const tabs = (data.dbSession && data.dbSession.scheduleTabs) || [];
      for (const id of tabs) chrome.tabs.sendMessage(id, message).catch(() => {});
    } catch (err) { /* no schedule tab */ }
  }

  // A desktop notification (personal build: needs the permission). Only for dates found.
  function notifyFound(text, tabId) {
    if (!chrome.notifications) return;
    chrome.notifications.create("dbFound:" + (tabId || 0), {
      type: "basic",
      iconUrl: "icons/icon-128.png",
      title: "Slot found",
      message: text,
      priority: 2,
      requireInteraction: true
    }, () => { void chrome.runtime.lastError; });
  }

  // Plays one alert. test = the popup's test button: it plays now, whatever the settings say.
  async function announce(eventId, params, options) {
    const opts = options || {};
    const settings = await SV.getSettings();
    const now = Date.now();
    let plan;
    if (opts.test) {
      plan = { id: eventId, text: V.lineFor(eventId, params), button: null, toast: false, sticky: false, sound: true, voice: true, desktop: false };
    } else {
      plan = V.alertPlan(eventId, params, settings.alerts);
      if (!plan) return;
      if (!V.shouldPlay(queue.last, V.keyFor(eventId, params), now)) {
        // The same alert again within 2 minutes: grouped on the toast, not sounded or spoken again.
        toScheduleTabs({ type: "db:toast", id: eventId, text: plan.text, button: plan.button, sticky: true, repeat: true });
        return;
      }
    }
    if (plan.toast && !opts.test) toScheduleTabs({ type: "db:toast", id: eventId, text: plan.text, button: plan.button, sticky: true, repeat: false });
    if (plan.desktop && !opts.test) notifyFound(plan.text, opts.tabId);
    await logPlay({ event: eventId, sound: !!plan.sound, voice: !!plan.voice, toast: !!plan.toast, at: now, test: !!opts.test });

    await checkClips();
    const steps = [];
    if (plan.sound) steps.push({ clip: "chime" });
    if (plan.voice) {
      const hasClip = (n) => queue.clipAvailable.get(n) === true;
      steps.push(...V.segmentsFor(eventId, params, "recorded", hasClip));
    }
    queue.chain = queue.chain.then(async () => {
      for (const seg of steps) {
        if (seg.clip) await playClip(seg.clip, V.SPEECH_VOLUME);
        else if (seg.tts) await speakText(seg.tts, V.SPEECH_VOLUME);
      }
    }).catch(() => {});
    return queue.chain;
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
      announce(msg.event, msg.params, { tabId: sender.tab ? sender.tab.id : undefined }).catch(() => {});
      return false;
    }
    if (msg.type === "db:voice-test") {
      announce(msg.event, msg.params || {}, { test: true }).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    }
    if (msg.type === "db:human-check") {
      // A check page is showing in a portal tab: bring that tab to the front, and say so.
      if (msg.active && sender.tab) {
        chrome.windows.update(sender.tab.windowId, { focused: true }).catch(() => {});
        chrome.tabs.update(sender.tab.id, { active: true }).catch(() => {});
        announce("humanCheck", {}, { tabId: sender.tab.id }).catch(() => {});
      } else if (!msg.active) {
        toScheduleTabs({ type: "db:toast-clear", id: "humanCheck" });
      }
      return false;
    }
    return false;
  });
})();
