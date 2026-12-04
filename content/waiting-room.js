// Waiting room watcher (Phase 11). Watch only: it never reloads, refreshes or skips the queue.
// - While in the queue: a small badge "In waiting room since HH:MM".
// - When the queue is left (it's your turn): the chime (if on) and a desktop notification (if on).
// The start time is kept in sessionStorage, so it survives the page changes inside the queue.
(function () {
  if (window.__dbWaitingLoaded) return;
  window.__dbWaitingLoaded = true;
  if (window.top !== window) return; // only the top frame

  const LOG = "[Datebird]";
  const S = window.DB_STORAGE;
  const SEL = window.DB_SELECTORS;
  const KEY = "db_waiting_since";
  const CHECK_MS = 2000;

  let host = null;
  let label = null;

  function isWaiting() {
    const w = SEL.waitingRoom;
    if (w.urlPattern && w.urlPattern.test(location.href)) return true;
    if (w.selector && document.querySelector(w.selector)) return true;
    return false;
  }

  function readSince() {
    try { return Number(sessionStorage.getItem(KEY)) || 0; } catch (err) { return 0; }
  }

  function writeSince(value) {
    try {
      if (value) sessionStorage.setItem(KEY, String(value));
      else sessionStorage.removeItem(KEY);
    } catch (err) { /* storage blocked: the badge time may reset */ }
  }

  function showBadge(since) {
    if (!host) {
      host = document.createElement("div");
      host.id = "db-waiting-host";
      const shadow = host.attachShadow({ mode: "open" });
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = chrome.runtime.getURL("content/content.css");
      shadow.appendChild(link);
      label = document.createElement("div");
      label.className = "db-waiting";
      shadow.appendChild(label);
      (document.body || document.documentElement).appendChild(host);
    }
    const time = new Date(since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    label.textContent = `In waiting room since ${time}`;
    host.style.display = "";
  }

  function hideBadge() {
    if (host) host.style.display = "none";
  }

  // Keep trying the chime when the browser blocks sound until the next click.
  function playChime() {
    let audio;
    try {
      audio = new Audio(chrome.runtime.getURL("assets/chime.m4a"));
    } catch (err) {
      return;
    }
    audio.play().catch(() => {
      const once = () => audio.play().catch(() => {});
      document.addEventListener("pointerdown", once, { once: true, capture: true });
      document.addEventListener("keydown", once, { once: true, capture: true });
    });
  }

  async function onLeftQueue() {
    const settings = await S.getSettings();
    if (settings.waitingRoom.playOnLeave) playChime();
    if (settings.waitingRoom.notifyMyTurn) {
      chrome.runtime.sendMessage({ type: "db:my-turn" }).catch(() => {});
    }
    console.log(LOG, "Left the waiting room: it's your turn");
  }

  async function check() {
    if (typeof chrome === "undefined" || !chrome.storage) return; // extension reloaded
    const since = readSince();
    if (isWaiting()) {
      const start = since || Date.now();
      if (!since) {
        writeSince(start);
        console.log(LOG, "In the waiting room");
      }
      showBadge(start);
    } else {
      hideBadge();
      if (since) {
        writeSince(0);
        await onLeftQueue();
      }
    }
  }

  check();
  setInterval(check, CHECK_MS); // catches route changes inside single-page apps
})();
