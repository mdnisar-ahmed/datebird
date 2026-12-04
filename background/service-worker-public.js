// Service worker for the PUBLIC build (R6). The login helper only.
// No alarms, no notifications, no scheduler, no session refresh, no session refresh.
// It answers the login helper's messages so the pages never see a missing listener.
importScripts("../shared/defaults.js", "../shared/storage.js", "../shared/voice.js", "voice-queue.js");

// J1: the toolbar icon opens the side panel where it exists (Chrome). Other browsers keep the popup.
if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "db:open-feedback") {
    chrome.tabs.create({ url: chrome.runtime.getURL("feedback/index.html") }).catch(() => {});
    sendResponse({ ok: true });
  } else if (msg && msg.type === "db:whoami") sendResponse({ refresh: false });
  else sendResponse({ ok: true });
  return false;
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("onboarding/onboarding.html") }).catch(() => {});
  }
});
