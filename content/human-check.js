// Human-check detection (I3). When a Cloudflare-style "are you human" page shows in the top frame:
//  - checks stop (the scheduler reads window.DB_HUMAN_CHECK);
//  - the service worker brings this tab to the front and announces it;
//  - the tab title flashes "⚠ Human check needed";
//  - the panel says what to do.
// Datebird never clicks, solves, hides or retries the check. It only watches.
(function () {
  if (window.__dbHumanLoaded) return;
  window.__dbHumanLoaded = true;
  if (window.top !== window) return; // the check is shown in the top frame

  const SEL = window.DB_SELECTORS;
  let active = false;
  let originalTitle = null;
  let titleTimer = null;

  function detect() {
    if (SEL.humanCheck.titleText.test(document.title)) return true;
    if (document.querySelector(SEL.humanCheck.iframe)) return true;
    const text = document.body ? document.body.innerText.slice(0, 4000) : "";
    return SEL.humanCheck.text.test(text);
  }

  function say(text, kind) {
    window.dispatchEvent(new CustomEvent("db:status", { detail: { text, kind } }));
  }

  function flashTitle() {
    if (originalTitle === null) originalTitle = document.title;
    document.title = "⚠ Human check needed";
    titleTimer = setInterval(() => {
      document.title = document.title.startsWith("⚠") ? originalTitle : "⚠ Human check needed";
    }, 1000);
  }

  function stopFlash() {
    if (titleTimer) clearInterval(titleTimer);
    titleTimer = null;
    // Never put a challenge title back: it may have been the title when the flash started.
    if (originalTitle !== null && !SEL.humanCheck.titleText.test(originalTitle)) document.title = originalTitle;
    originalTitle = null;
  }

  function update(on) {
    if (on === active) return;
    active = on;
    window.DB_HUMAN_CHECK = on;
    if (on) {
      try { chrome.runtime.sendMessage({ type: "db:human-check", active: true }).catch(() => {}); } catch (err) { /* closing */ }
      flashTitle();
      say("Waiting for you to complete the human check in this tab. Checks are paused.", "warn");
    } else {
      stopFlash();
      say("Thanks! Press Scout now to continue.", "success");
    }
  }

  setInterval(() => update(detect()), 1000);
  update(detect());
})();
