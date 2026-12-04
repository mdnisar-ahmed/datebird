// Service worker for the PUBLIC build (R6). The login helper only.
// No alarms, no notifications, no scheduler, no session refresh, no recovery window.
// It answers the login helper's messages so the pages never see a missing listener.
importScripts("../shared/defaults.js", "../shared/storage.js", "../shared/voice.js", "voice-queue.js");

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "db:whoami") sendResponse({ recovery: false });
  else sendResponse({ ok: true });
  return false;
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("onboarding/onboarding.html") }).catch(() => {});
  }
});
