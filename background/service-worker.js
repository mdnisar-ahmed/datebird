// Service worker. Responsibilities:
//  - the session-refresh timer (chrome.alarms; it only messages a tab, it never checks slots);
//  - which schedule tab owns the check scheduler (one owner, so checks never run twice);
//  - notifications, session loss and recovery, and the rate-limit back-off state.
// It does NOT start slot checks. The check scheduler (content/scheduler.js) does, in one tab.
importScripts("../shared/defaults.js", "../shared/selectors.js", "../shared/storage.js", "../shared/windows.js",
  "../shared/voice.js", "voice-queue.js");

(function () {
  const LOG = "[Datebird]";
  const S = self.DB_STORAGE;
  const D = self.DB_DEFAULTS;
  const ALARM = "db-session-refresh";
  const PORTAL_URLS = ["https://www.usvisascheduling.com/*"];
  const JITTER_MS = 60 * 1000;

  function clampMinutes(raw) {
    const range = { min: 6, max: 30 };
    const n = Math.round(Number(raw));
    const value = Number.isFinite(n) ? n : D.SETTINGS_DEFAULTS.sessionRefreshMinutes;
    return Math.min(range.max, Math.max(range.min, value));
  }

  // Random offset between -60 s and +60 s.
  function jitterMs() {
    return Math.round((Math.random() * 2 - 1) * JITTER_MS);
  }

  // ---------- Session refresh timer ----------

  // Replace the single refresh alarm. Each cycle is a one-shot alarm with new jitter.
  async function scheduleSessionRefresh() {
    const settings = await S.getSettings();
    await chrome.alarms.clear(ALARM);
    if (settings.masterPause) {
      console.log(LOG, "All automation is paused: session refresh is off");
      return;
    }
    if (!settings.stayLoggedIn) {
      console.log(LOG, "Session refresh is off");
      return;
    }
    if (settings.backoff.until > Date.now()) {
      await chrome.alarms.create(ALARM, { when: settings.backoff.until });
      console.log(LOG, "Rate-limit back-off: session refresh waits until it ends");
      return;
    }
    const minutes = clampMinutes(settings.sessionRefreshMinutes);
    const when = Date.now() + minutes * 60 * 1000 + jitterMs();
    await chrome.alarms.create(ALARM, { when });
    console.log(LOG, `Session refresh scheduled in about ${minutes} min`);
  }

  // Ask every open portal tab to check whether it may refresh. Only the top frame of a home page acts.
  async function askPortalTabs(type) {
    const tabs = await chrome.tabs.query({ url: PORTAL_URLS });
    for (const tab of tabs) {
      chrome.tabs.sendMessage(tab.id, { type }).catch(() => {
        // The tab has no content script (for example, it was loaded before the extension). Skip it.
      });
    }
  }

  async function scheduleAll() {
    await scheduleSessionRefresh();
    await scheduleWindowPrep();
  }

  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === RECOVERY_CHECK_ALARM) {
      // The recovery window has been open for 3 minutes without finishing: say so, and leave it open.
      const s = await getSession();
      if (s.recovery) {
        await broadcastToSchedule({ type: "db:recovery-state", running: true, text: "Recovery didn't finish: check the recovery window", kind: "warn" });
      }
      return;
    }
    if (alarm.name === PREP_ALARM) {
      await onWindowPrep();
      return;
    }
    if (alarm.name !== ALARM) return;
    // Master switch: an alarm that fires while paused does nothing and is not rescheduled.
    if ((await S.getSettings()).masterPause) return;
    try {
      await askPortalTabs("db:refresh-check");
    } catch (err) {
      console.error(LOG, "Session refresh check failed:", err);
    } finally {
      await scheduleSessionRefresh(); // always schedule the next cycle
    }
  });

  // Rebuild the session timer when its settings change.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.settings) return;
    const before = changes.settings.oldValue || {};
    const after = changes.settings.newValue || {};
    const sessionChanged = before.stayLoggedIn !== after.stayLoggedIn ||
      before.sessionRefreshMinutes !== after.sessionRefreshMinutes;
    const backoffChanged = JSON.stringify(before.backoff) !== JSON.stringify(after.backoff);
    if (sessionChanged || backoffChanged || before.masterPause !== after.masterPause) scheduleSessionRefresh();
    const windowsChanged = JSON.stringify(before.releaseWindows) !== JSON.stringify(after.releaseWindows);
    if (windowsChanged || before.masterPause !== after.masterPause) scheduleWindowPrep();
  });

  // ---------- Login flow record (Part F) ----------

  const FLOW_KEY = "dbLoginFlow";
  const FLOW_MS = 3 * 60 * 1000; // a login flow lasts three minutes

  async function getFlow() {
    const data = await chrome.storage.session.get(FLOW_KEY);
    return data[FLOW_KEY] || null;
  }

  async function setFlow(flow) {
    if (flow) await chrome.storage.session.set({ [FLOW_KEY]: flow });
    else await chrome.storage.session.remove(FLOW_KEY);
  }

  // ---------- Scheduler ownership (one schedule tab runs the checks) ----------

  // A tab asks to be the owner. The first tab wins; the owner keeps it until it closes or releases it.
  async function claimScheduler(tabId) {
    const s = await getSession();
    if (s.schedulerTab && s.schedulerTab !== tabId) {
      try {
        await chrome.tabs.get(s.schedulerTab); // the owner still exists?
        return false;
      } catch (err) { /* the owner tab is gone: take over */ }
    }
    await setSession({ schedulerTab: tabId });
    return true;
  }

  async function releaseScheduler(tabId) {
    const s = await getSession();
    if (s.schedulerTab === tabId) await setSession({ schedulerTab: null });
  }

  // ---------- Notifications (Phase 8, Phase 11) ----------

  const FOUND_PREFIX = "dbFound:";

  // Desktop notification for a found slot. Its id carries the tab id, so a click can focus that tab.
  async function notifyFound(msg, tabId) {
    const settings = await S.getSettings();
    if (!settings.notify.desktop) return;
    const dates = (msg.dates || []).join(", ");
    chrome.notifications.create(FOUND_PREFIX + (tabId || 0), {
      type: "basic",
      iconUrl: "icons/icon-128.png",
      title: `Slot found in ${msg.location}`,
      message: dates ? `Dates in your range: ${dates}` : "A slot is available.",
      priority: 2,
      requireInteraction: true
    });
  }

  // Clicking a found-slot notification focuses the schedule tab that found it.
  chrome.notifications.onClicked.addListener(async (id) => {
    if (!id.startsWith(FOUND_PREFIX)) return;
    chrome.notifications.clear(id);
    const tabId = Number(id.slice(FOUND_PREFIX.length));
    if (!tabId) return;
    try {
      const tab = await chrome.tabs.get(tabId);
      await chrome.tabs.update(tabId, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    } catch (err) {
      console.warn(LOG, "Could not focus the schedule tab:", err);
    }
  });

  // ---------- Recovery, session loss and rate limits (Phase 9) ----------

  const PORTAL_HOME = "https://www.usvisascheduling.com/en-US/";
  const SESSION_KEY = "dbSession";
  const SELECTORS_LOGIN_HOST = self.DB_SELECTORS.loginHostPattern;

  // Per-browser-session state: schedule tabs, the scheduler owner, the recovery window, and resume flag.
  async function getSession() {
    const data = await chrome.storage.session.get(SESSION_KEY);
    return Object.assign(
      { recovery: null, scheduleTabs: [], scheduleUrls: {}, resumeAutomation: false, schedulerTab: null },
      data[SESSION_KEY] || {}
    );
  }

  async function setSession(patch) {
    const current = await getSession();
    await chrome.storage.session.set({ [SESSION_KEY]: Object.assign({}, current, patch) });
  }

  const RECOVERY_CHECK_ALARM = "db-recovery-check";
  const RECOVERY_STALL_MS = 3 * 60 * 1000;
  const AUTO_RECOVERY_GAP_MS = 5 * 60 * 1000;

  async function broadcastToSchedule(message) {
    const s = await getSession();
    for (const id of s.scheduleTabs || []) chrome.tabs.sendMessage(id, message).catch(() => {});
  }

  // One recovery window at a time. Requests queue up, so two quick clicks can't open two windows.
  let recoveryQueue = Promise.resolve();
  function openRecoveryWindow() {
    const run = () => openRecoveryWindowOnce();
    recoveryQueue = recoveryQueue.then(run, run);
    return recoveryQueue;
  }

  // If the window is open, focus it instead of opening another.
  async function openRecoveryWindowOnce() {
    const s = await getSession();
    if (s.recovery) {
      try {
        await chrome.windows.update(s.recovery.windowId, { focused: true });
        return;
      } catch (err) { /* it was closed; open a new one */ }
    }
    const win = await chrome.windows.create({ type: "popup", width: 500, height: 700, url: PORTAL_HOME });
    await setSession({ recovery: { windowId: win.id, tabId: win.tabs[0].id } });
    await chrome.alarms.create(RECOVERY_CHECK_ALARM, { when: Date.now() + RECOVERY_STALL_MS });
    await broadcastToSchedule({ type: "db:recovery-state", running: true, text: "Refreshing session…", kind: "info" });
    console.log(LOG, "Recovery window opened");
  }

  // The "Open recovery window" button (auto = false), or an automatic request after a check timeout
  // (auto = true, I3). Automatic requests are only made by the scheduler after a timeout, and only
  // when the setting is on. At most once every 5 minutes.
  async function handleOpenRecovery(auto) {
    if (!auto) return openRecoveryWindow();
    const settings = await S.getSettings();
    if (!settings.recovery.autoOpenOnTimeout || settings.masterPause) return;
    const s = await getSession();
    if (s.lastAutoRecoveryAt && Date.now() - s.lastAutoRecoveryAt < AUTO_RECOVERY_GAP_MS) return;
    await setSession({ lastAutoRecoveryAt: Date.now() });
    return openRecoveryWindow();
  }

  async function closeRecoveryWindow() {
    const s = await getSession();
    if (!s.recovery) return;
    try {
      await chrome.windows.remove(s.recovery.windowId);
    } catch (err) { /* already closed */ }
    await setSession({ recovery: null });
  }

  // A schedule tab moved to the login host: pause automation and say so. The recovery window is
  // never opened by itself for this (I3): the panel shows the Open recovery window button.
  async function onSessionLost() {
    const settings = await S.getSettings();
    if (settings.pause.paused) return;
    await S.saveSettings({ pause: { paused: true, reason: "session", location: "", dates: [], at: Date.now() } });
    await setSession({ resumeAutomation: !!(settings.releaseWindows && settings.releaseWindows.enabled) });
    console.log(LOG, "Session lost: automatic checks paused");
    dbAnnounce("sessionLost", {}).catch(() => {});
  }

  // The recovery tab reached the home page after logging in: close it, reload the schedule tabs,
  // and resume checks if they were running before.
  async function finishRecovery() {
    const s = await getSession();
    const settings = await S.getSettings();
    if (s.resumeAutomation && settings.pause.paused && settings.pause.reason === "session") {
      await S.saveSettings({ pause: { paused: false, reason: "", location: "", dates: [], at: 0 } });
    }
    await closeRecoveryWindow();
    await chrome.alarms.clear(RECOVERY_CHECK_ALARM);
    await broadcastToSchedule({ type: "db:recovery-state", running: false });
    // The tabs reload once; each one is then told the session was refreshed.
    await setSession({ refreshedTabs: s.scheduleTabs || [] });
    for (const id of s.scheduleTabs) {
      try {
        const url = s.scheduleUrls && s.scheduleUrls[id];
        if (url) await chrome.tabs.update(id, { url });
        else await chrome.tabs.reload(id);
      } catch (err) { /* tab was closed */ }
    }
    console.log(LOG, "Recovery finished; schedule tabs reloaded");
  }


  // ---------- Messages from the pages ----------

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return false;
    const tabId = sender.tab && sender.tab.id;

    if (msg.type === "db:window-hidden") {
      chrome.notifications.create("dbHidden", {
        type: "basic",
        iconUrl: "icons/icon-128.png",
        title: "Keep the schedule tab visible",
        message: "Keep the schedule tab visible for release-window checks.",
        priority: 2
      });
      return false;
    }
    if (msg.type === "db:found") {
      notifyFound(msg, tabId);
      return false;
    }
    if (msg.type === "db:my-turn") {
      chrome.notifications.create("dbTurn", {
        type: "basic",
        iconUrl: "icons/icon-128.png",
        title: "It's your turn",
        message: "You have left the visa portal waiting room.",
        priority: 2,
        requireInteraction: true
      });
      return false;
    }
    if (msg.type === "db:test-notification") {
      chrome.notifications.create("dbTest", {
        type: "basic",
        iconUrl: "icons/icon-128.png",
        title: "Datebird",
        message: "Test notification. Notifications are working.",
        priority: 1
      });
      sendResponse({ ok: true });
      return false;
    }
    // ---- Login flow (Part F): started by the Fill Credentials button, lasts 3 minutes ----
    if (msg.type === "db:flow-start" && tabId) {
      setFlow({ tabId, profileId: msg.profileId, startedAt: Date.now(), kbSeen: 0 });
      sendResponse({ ok: true });
      return false;
    }
    if (msg.type === "db:flow-check" && tabId) {
      getFlow().then((f) => {
        const live = f && f.tabId === tabId && Date.now() - f.startedAt < FLOW_MS;
        sendResponse(live ? { active: true, profileId: f.profileId, kbSeen: f.kbSeen } : { active: false });
      });
      return true;
    }
    if (msg.type === "db:flow-kb" && tabId) {
      getFlow().then((f) => {
        if (f && f.tabId === tabId) setFlow(Object.assign({}, f, { kbSeen: f.kbSeen + 1 }));
        sendResponse({ ok: true });
      });
      return true;
    }
    if (msg.type === "db:flow-end" && tabId) {
      getFlow().then((f) => {
        if (f && f.tabId === tabId) {
          setFlow(null);
          sendResponse({ ended: true, profileId: f.profileId });
        } else {
          sendResponse({ ended: false });
        }
      });
      return true;
    }
    if (msg.type === "db:open-popup") {
      // Works only where Chrome allows it (a user gesture). If not, the page keeps its hint.
      chrome.action.openPopup().catch(() => {});
      return false;
    }
    // The schedule tab asks on load whether it was reloaded after a recovery. Asking is reliable; a timer is not.
    if (msg.type === "db:check-refreshed" && tabId) {
      getSession().then(async (s) => {
        const pending = s.refreshedTabs || [];
        const refreshed = pending.includes(tabId);
        if (refreshed) await setSession({ refreshedTabs: pending.filter((id) => id !== tabId) });
        sendResponse({ refreshed });
      });
      return true; // async response
    }
    if (msg.type === "db:claim-scheduler" && tabId) {
      claimScheduler(tabId).then((owner) => sendResponse({ owner }));
      return true; // async response
    }
    if (msg.type === "db:release-scheduler" && tabId) {
      releaseScheduler(tabId);
      return false;
    }
    if (msg.type === "db:schedule-page" && tabId) {
      getSession().then((s) => {
        // Remember the schedule URL too: after a session loss the tab sits on the login page.
        const urls = Object.assign({}, s.scheduleUrls || {}, { [tabId]: sender.tab.url });
        setSession({
          scheduleTabs: s.scheduleTabs.includes(tabId) ? s.scheduleTabs : s.scheduleTabs.concat(tabId),
          scheduleUrls: urls
        });
      });
      return false;
    }
    if (msg.type === "db:whoami") {
      getSession().then((s) => sendResponse({ recovery: !!(s.recovery && tabId === s.recovery.tabId) }));
      return true; // async response
    }
    if (msg.type === "db:recovery-done") {
      getSession().then((s) => {
        if (s.recovery && tabId === s.recovery.tabId) finishRecovery();
      });
      return false;
    }
    if (msg.type === "db:open-recovery") {
      handleOpenRecovery(!!msg.auto);
      return false;
    }
    if (msg.type === "db:session-lost") {
      onSessionLost();
      return false;
    }
    return false;
  });

  // Tabs that leave the schedule page for the login host signal a lost session.
  chrome.tabs.onUpdated.addListener((tabId, info) => {
    if (!info.url) return;
    let host = "";
    try { host = new URL(info.url).hostname; } catch (err) { return; }
    if (!SELECTORS_LOGIN_HOST.test(host)) return;
    getSession().then((s) => {
      if (s.scheduleTabs.includes(tabId)) onSessionLost();
    });
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    getSession().then((s) => {
      const patch = { scheduleTabs: s.scheduleTabs.filter((id) => id !== tabId) };
      if (s.recovery && s.recovery.tabId === tabId) patch.recovery = null;
      if (s.schedulerTab === tabId) patch.schedulerTab = null;
      setSession(patch);
    });
    // A closed tab ends its login flow.
    getFlow().then((f) => {
      if (f && f.tabId === tabId) setFlow(null);
    });
  });

  // ---------- Window preparation (G2): wake 20 s before each release window ----------

  const PREP_ALARM = "db-window-prep";
  const PREP_LEAD_MS = 20 * 1000;

  // One alarm for the next window's preparation. Times are epoch ms.
  async function scheduleWindowPrep() {
    await chrome.alarms.clear(PREP_ALARM);
    const s = await S.getSettings();
    const rw = s.releaseWindows;
    if (!rw || !rw.enabled || !rw.windows.length || s.masterPause) return;
    const now = Date.now();
    const tz = -new Date(now).getTimezoneOffset() * 60000;
    const start = self.DB_WINDOWS.nextWindowStart(now + 1, rw.windows, tz);
    if (start === null) return;
    await setSession({ prepStart: start });
    await chrome.alarms.create(PREP_ALARM, { when: Math.max(now + 1000, start - PREP_LEAD_MS) });
    console.log(LOG, `Release window prepared: next start at ${start} (epoch ms)`);
  }

  // 20 s before a window: tell the schedule tabs to re-plan, then prepare the window after.
  async function onWindowPrep() {
    const s = await getSession();
    const settings = await S.getSettings();
    if (!settings.masterPause) {
      for (const id of s.scheduleTabs || []) {
        chrome.tabs.sendMessage(id, { type: "db:prepare-window", windowStart: s.prepStart }).catch(() => {});
      }
    }
    await scheduleWindowPrep();
  }

  chrome.runtime.onInstalled.addListener(() => scheduleAll());
  chrome.runtime.onStartup.addListener(() => scheduleAll());
})();
