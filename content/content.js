// Content script for the visa portal and the B2C sign-in host.
// Login starts only when you ask for it (Part F):
// - Sign-in page: nothing is filled or clicked on load. A panel offers "Fill Credentials".
//   Pressing it starts a login flow for this tab, fills the form, and clicks Sign In if enabled.
// - Security-question page: answers fill and Continue clicks only inside a login flow you started,
//   or in the session refresh. Otherwise the panel offers "Fill Security Answers".
// - Session refresh: fills and clicks on load (the only fully automatic login).
// - "Fill automatically when the login page loads" (off) lets a normal tab act without the button.
// Safety: at most one click per page load, never click through a CAPTCHA or an error message,
// and pause automatic sign-in after repeated failed clicks.
(function () {
  if (window.__dbLoaded) return; // guard against double injection
  window.__dbLoaded = true;

  const LOG = "[Datebird]";
  const S = window.DB_STORAGE;
  const Q = window.DB_QUESTIONS;
  const SEL = window.DB_SELECTORS;

  const CLICK_DELAY_MS = 500;      // wait before clicking, so the page registers the values
  const LOOP_LIMIT = 3;            // this many automatic clicks with no security-question page in between -> pause
  const LOOP_WINDOW_MS = 10 * 60 * 1000;
  const LOOP_KEY = "db_login_loop";

  let profiles = [];
  let activeProfile = null;
  let settings = null;      // last settings read
  let host = null;          // shadow host element
  const F = window.DB_FEATURES || { automation: false, automaticLogin: false };
  let panel = null;         // { select, btn, title, sub, hint }
  let toastBox = null;      // toast container in the shadow root
  let busy = false;         // a button press is in progress
  let signing = false;      // "Signing in…" after the button starts a sign-in
  let clicked = false;      // at most one click per page load (auto or manual)
  let autoRanSignIn = false;
  let autoRanKb = false;
  let updateTimer = null;
  let scheduleSeen = false;

  // ---------- Helpers ----------

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Resolve with the first truthy result of fn, or null after the timeout.
  function waitFor(fn, timeout = 10000) {
    return new Promise((resolve) => {
      let obs = null;
      let timer = null;
      const cleanup = () => {
        if (obs) obs.disconnect();
        if (timer) clearTimeout(timer);
      };
      const check = () => {
        const result = fn();
        if (result) {
          cleanup();
          resolve(result);
          return true;
        }
        return false;
      };
      if (check()) return;
      obs = new MutationObserver(check);
      obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
      timer = setTimeout(() => {
        cleanup();
        console.warn(LOG, "Timed out waiting for page elements");
        resolve(null);
      }, timeout);
    });
  }

  // Ask the service worker something. Resolves null if there is no answer.
  function sendToSW(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (res) => resolve(chrome.runtime.lastError ? null : res || null));
      } catch (err) {
        resolve(null);
      }
    });
  }

  // Set an input value through the native setter so framework state updates,
  // then fire the events the page listens for.
  function setNativeValue(el, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    el.focus();
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  // Visible means displayed and at least minSize px. Zero-size or hidden elements don't count.
  function isVisible(el, minSize = 0) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width < minSize || r.height < minSize || r.width === 0 || r.height === 0) return false;
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden";
  }

  // A challenge counts only when a visible CAPTCHA element is at least 20x20 px.
  // The matched element is logged so a false match can be traced to its selector.
  const NON_VISUAL_TAGS = /^(SCRIPT|STYLE|LINK|META|NOSCRIPT|TEMPLATE)$/;
  function findChallenge() {
    return Array.from(document.querySelectorAll(SEL.captcha))
      .find((el) => !NON_VISUAL_TAGS.test(el.tagName) && isVisible(el, 20)) || null;
  }

  function hasChallenge() {
    const el = findChallenge();
    if (el) console.log(LOG, "Challenge element matched:", el.outerHTML.slice(0, 300));
    return !!el;
  }

  // An error counts only when the visible alert text reads like a failed login.
  // A plain notice on the page (for example a browser-support banner) doesn't block the click.
  const LOGIN_ERROR_WORDS = /incorrect|invalid|not match|locked|try again|failed|error/i;
  function hasLoginError() {
    return Array.from(document.querySelectorAll(SEL.loginError))
      .some((el) => isVisible(el) && LOGIN_ERROR_WORDS.test(el.textContent));
  }

  // Highlight a field that has no saved answer. Cleared when filled.
  function markMissing(el) {
    el.dataset.dbMissing = "1";
    el.style.outline = "2px solid #d62f2f";
    el.style.outlineOffset = "2px";
  }

  function clearMissing(el) {
    if (el.dataset.dbMissing) {
      delete el.dataset.dbMissing;
      el.style.outline = "";
      el.style.outlineOffset = "";
    }
  }

  // True when this script was left behind by an extension reload.
  function isStaleError(err) {
    return !!err && /extension was reloaded|Extension context invalidated/i.test(String(err.message || err));
  }

  // ---------- Toasts and the panel (inside the shadow root) ----------

  function toast(message) {
    console.log(LOG, message);
    try {
      ensureHost();
    } catch (err) {
      // Stale page after an extension reload: the panel can't be built, so the log is all we have.
      console.warn(LOG, "Cannot show the on-page message:", err.message);
      return;
    }
    if (host.style.display === "none") host.style.display = "";
    const t = document.createElement("div");
    t.className = "db-toast";
    t.textContent = message;
    toastBox.appendChild(t);
    setTimeout(() => t.remove(), 6000);
  }

  // The login panel: a profile picker (if several profiles), the Fill button, and a hint line.
  let shadowCssText = null; // the on-page stylesheet text (shared/shadow-css.js), loaded once
  let cssReady = false;

  function ensureHost() {
    if (host) return;
    // Get the stylesheet URL before creating anything, so a stale page can't leave a half-built host behind.
    const newHost = document.createElement("div");
    newHost.id = "db-host";
    const shadow = newHost.attachShadow({ mode: "open" });
    window.DB_SHADOW.adoptShadowCss(shadow, shadowCssText);
    window.DB_APPEARANCE.applyPanelStyle(newHost, settings && settings.appearance && settings.appearance.panelStyle, settings && settings.appearance && settings.appearance.theme);

    toastBox = document.createElement("div");
    toastBox.className = "db-toasts";
    shadow.appendChild(toastBox);

    const box = document.createElement("div");
    box.className = "db-login-panel";

    const select = document.createElement("select");
    select.className = "db-profile-select";
    select.hidden = true;
    select.title = "Profile";
    select.addEventListener("change", onProfileChange);

    // The whole pill is the button: [logo] Fill Credentials / Sign in as ni**  (Go)
    const btn = document.createElement("div");
    btn.className = "db-btn db-glass";
    btn.setAttribute("role", "button");
    btn.tabIndex = 0;
    const logo = document.createElement("img");
    logo.className = "db-logo";
    logo.src = chrome.runtime.getURL("assets/logo.svg");
    logo.alt = "";
    const text = document.createElement("span");
    text.className = "db-text";
    const title = document.createElement("span");
    title.className = "db-title";
    const sub = document.createElement("span");
    sub.className = "db-sub";
    text.append(title, sub);
    const go = document.createElement("span");
    go.className = "db-go";
    go.textContent = "Go";
    btn.append(logo, text, go);
    btn.addEventListener("click", onPanelClick);
    btn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPanelClick(); }
    });

    const hint = document.createElement("div");
    hint.className = "db-hint db-glass";
    hint.hidden = true;

    box.append(select, btn, hint);
    shadow.appendChild(box);

    (document.body || document.documentElement).appendChild(newHost);
    host = newHost;
    panel = { select, btn, title, sub, hint };
  }

  function setHint(text) {
    if (!panel) return;
    panel.hint.textContent = text || "";
    panel.hint.hidden = !text;
  }

  // Which of our pages is this (if any)?
  function pageKind() {
    return {
      signIn: !!document.querySelector(SEL.signIn.username),
      kb: !!document.querySelector(SEL.securityQuestions.question) ||
          !!document.querySelector(SEL.securityQuestions.answer)
    };
  }

  function updateUI() {
    if (!cssReady) return; // the stylesheet is still loading: the panel is built once it is
    const kind = pageKind();
    const show = (kind.signIn || kind.kb) && settings && settings.showLoginButton;
    if (!show) {
      if (host) host.style.display = "none";
      return;
    }
    ensureHost();
    host.style.display = "";
    window.DB_APPEARANCE.applyAppearance(host, settings.appearance && settings.appearance.theme);
    window.DB_APPEARANCE.applyPanelStyle(host, settings.appearance && settings.appearance.panelStyle, settings.appearance && settings.appearance.theme);

    if (!signing) panel.title.textContent = kind.signIn ? "Fill Credentials" : "Fill Security Answers";
    panel.btn.disabled = signing;

    if (activeProfile) {
      const line = `Sign in as ${window.DB_FORMAT.maskUsername(activeProfile.username)}`;
      if (panel.sub.textContent !== line) panel.sub.textContent = line;
      setHint("");
    } else {
      panel.sub.textContent = "";
      setHint("Add a profile in the extension popup (toolbar icon).");
    }

    // Profile picker only when there is more than one profile.
    panel.select.hidden = profiles.length < 2;
    if (profiles.length >= 2) {
      const sig = profiles.map((p) => p.id + "|" + (p.applicantName || "") + "|" + p.username).join(";");
      if (panel.select.dataset.sig !== sig) {
        panel.select.textContent = "";
        profiles.forEach((p) => {
          const label = p.applicantName ? `${p.applicantName} (${p.username})` : p.username;
          panel.select.appendChild(new Option(label, p.id));
        });
        panel.select.dataset.sig = sig;
      }
      panel.select.value = activeProfile ? activeProfile.id : "";
    }
  }

  function scheduleUpdate() {
    if (updateTimer) return;
    updateTimer = setTimeout(() => {
      updateTimer = null;
      updateUI();
      runAutomaticWork();
      // Reaching the schedule page also ends a login flow (once per page load).
      if (!scheduleSeen && document.querySelector(SEL.postSelect)) {
        scheduleSeen = true;
        sendToSW({ type: "db:flow-end" });
      }
    }, 250);
  }

  async function refreshActiveProfile() {
    try {
      settings = await S.getSettings();
      profiles = await S.getProfiles();
      activeProfile = await S.getActiveProfile();
    } catch (err) {
      console.error(LOG, "Could not read profiles:", err);
      activeProfile = null;
    }
    updateUI();
  }

  // Choosing another profile in the panel makes it the active profile.
  async function onProfileChange() {
    await S.setActiveProfile(panel.select.value);
  }

  // ---------- Sign-in loop guard (per tab, via sessionStorage) ----------

  function readLoop() {
    try {
      const raw = sessionStorage.getItem(LOOP_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function writeLoop(value) {
    try {
      sessionStorage.setItem(LOOP_KEY, JSON.stringify(value));
    } catch (err) { /* storage blocked: the guard simply doesn't count */ }
  }

  function clearLoop() {
    try {
      sessionStorage.removeItem(LOOP_KEY);
    } catch (err) { /* ignore */ }
  }

  // Number of automatic sign-in clicks in a row that didn't lead to the security
  // questions (0 if the last one is older than the window).
  function failedAutoClicks() {
    const prev = readLoop();
    return prev && Date.now() - prev.ts < LOOP_WINDOW_MS ? prev.count : 0;
  }

  // Record one automatic Sign In click. Only actual clicks count, not page loads.
  function recordAutoClick() {
    writeLoop({ count: failedAutoClicks() + 1, ts: Date.now() });
  }

  // True when this tab is the session refresh the extension opened. The service worker knows that.
  let refreshPromise = null;
  function isRefreshTab() {
    if (!refreshPromise) {
      refreshPromise = sendToSW({ type: "db:whoami" }).then((res) => !!(res && res.refresh));
    }
    return refreshPromise;
  }

  // In the session refresh, reaching the home page after login means refresh is done.
  async function checkRefreshHome() {
    if (!F.automaticLogin) return;
    if (window.top !== window) return;
    if (!SEL.homePath.test(location.pathname)) return;
    if (await isRefreshTab()) {
      // The home page is loaded: wait 2 s, then the window closes itself.
      setTimeout(() => chrome.runtime.sendMessage({ type: "db:refresh-done" }).catch(() => {}), 2000);
    }
  }

  // ---------- Chime (and the panel pulse) ----------

  function pulsePanel() {
    try {
      ensureHost();
    } catch (err) {
      return;
    }
    panel.btn.classList.add("db-pulse");
    setTimeout(() => panel.btn.classList.remove("db-pulse"), 3000);
  }


  // ---------- Filling ----------

  // Fill username and password from the profile. Returns true if the username field exists.
  function fillCredentials(profile) {
    const user = document.querySelector(SEL.signIn.username);
    if (!user) return false;
    setNativeValue(user, profile.username);

    const pass = document.querySelector(SEL.signIn.password);
    if (pass) {
      if (profile.password) {
        setNativeValue(pass, profile.password);
      } else {
        toast("No saved password for this profile. Enter it on the page.");
      }
    }
    return true;
  }

  // Pair each question element with its answer input.
  // Pairs by the number in the id (kbq2… ↔ kba2_response), otherwise by DOM order.
  function pairQuestions() {
    const qEls = Array.from(document.querySelectorAll(SEL.securityQuestions.question));
    const inputs = Array.from(document.querySelectorAll(SEL.securityQuestions.answer));
    const used = new Set();

    return qEls.map((qEl) => {
      const digits = (qEl.id.match(/kbq(\d+)/) || [])[1];
      let input = digits ? document.getElementById(`kba${digits}_response`) : null;
      if (input && used.has(input)) input = null;
      if (!input) {
        input = inputs.find(
          (i) => !used.has(i) && (qEl.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING)
        ) || null;
      }
      if (input) used.add(input);
      const text = (qEl.getAttribute("aria-label") || qEl.textContent || "").replace(/\s+/g, " ").trim();
      return { text, input };
    });
  }

  // Exact normalized match first, then containment for small wording differences.
  function findSavedAnswer(saved, pageText) {
    const key = Q.normalizeText(pageText);
    if (!key) return null;
    const exact = saved.find((s) => Q.normalizeText(s.question) === key);
    if (exact) return exact;
    return saved.find((s) => {
      const sk = Q.normalizeText(s.question);
      return sk.length >= 12 && key.length >= 12 && (sk.includes(key) || key.includes(sk));
    }) || null;
  }

  // Fill security answers by question text. Returns { filled, missing }, or null if no questions appear.
  async function fillSecurityQuestions(profile) {
    const pairs = await waitFor(() => {
      const p = pairQuestions();
      return p.length ? p : null;
    });
    if (!pairs) {
      toast("No security questions found on this page.");
      return null;
    }

    const saved = profile.securityQuestions || [];
    let filled = 0;
    let missing = 0;

    for (const pair of pairs) {
      if (!pair.input) {
        missing++;
        toast(`Could not find the answer box for: ${pair.text}`);
        continue;
      }
      const match = findSavedAnswer(saved, pair.text);
      if (match && match.answer) {
        setNativeValue(pair.input, match.answer);
        clearMissing(pair.input);
        filled++;
      } else {
        missing++;
        markMissing(pair.input);
        toast(`No saved answer for: ${pair.text}`);
      }
    }
    console.log(LOG, `Security questions: ${filled} filled, ${missing} missing`);
    return { filled, missing };
  }

  // ---------- Clicking (the only place that clicks) ----------

  function findSubmit(pageLabel) {
    const cfg = pageLabel === "signIn" ? SEL.signIn : SEL.securityQuestions;
    return document.querySelector(cfg.submit) ||
      document.querySelector(`[aria-label="${cfg.submitAria}"]`);
  }

  // Click Sign In / Continue after the safety checks. Used by the button and the automatic paths.
  // Returns true when it clicked.
  async function clickSubmit(pageLabel) {
    if (clicked) {
      toast("Already clicked on this page. Reload to try again.");
      return false;
    }
    const blocked = () => {
      if (hasChallenge()) {
        toast("Please complete the verification, then click Sign In.");
        return true;
      }
      if (hasLoginError()) {
        toast("The page shows an error. Fix it, then click Sign In.");
        return true;
      }
      return false;
    };
    if (blocked()) return false;

    await sleep(CLICK_DELAY_MS);
    if (blocked()) return false;

    const btn = findSubmit(pageLabel);
    if (!btn) {
      toast("Could not find the Sign In / Continue button.");
      return false;
    }
    clicked = true;
    console.log(LOG, "Clicking", pageLabel);
    btn.click();
    return true;
  }

  // ---------- The panel button (user-started) ----------

  async function onPanelClick() {
    if (busy) return;
    busy = true;
    try {
      const kind = pageKind();
      const consent = await S.getConsent();
      if (!consent.accepted) {
        setHint("Open the Datebird welcome page (footer of the popup) and accept it first.");
        return;
      }
      if (!activeProfile) {
        sendToSW({ type: "db:open-popup" });
        setHint("Add a profile in the extension popup (toolbar icon).");
        return;
      }
      if (kind.signIn) await startLogin();
      else if (kind.kb) await fillSecurityByHand();
    } catch (err) {
      console.error(LOG, "Fill failed:", err && err.stack ? err.stack : err);
      toast(isStaleError(err)
        ? "The extension was reloaded. Refresh this page to continue."
        : "Something went wrong while filling. See the console.");
    } finally {
      busy = false;
    }
  }

  // J6: after the 5th Fill Credentials, one small non-blocking prompt asks for feedback (once; it can be dismissed for good).
  async function countFillForFeedback() {
    try {
      const d = await chrome.storage.local.get(["fillCount", "feedbackAt", "feedbackDismissed"]);
      const n = (d.fillCount || 0) + 1;
      await chrome.storage.local.set({ fillCount: n });
      if (n !== 5 || d.feedbackDismissed || !window.DB_FEEDBACK.shouldAsk(d.feedbackAt, Date.now())) return;
      showFeedbackPrompt();
    } catch (err) { /* storage unavailable: no prompt */ }
  }

  function showFeedbackPrompt() {
    try { ensureHost(); } catch (err) { return; }
    const t = document.createElement("div");
    t.className = "db-toast db-feedback-prompt";
    const text = document.createElement("span");
    text.textContent = "Got 20 seconds? Tell us how Datebird is doing.";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "db-toast-action";
    open.textContent = "Feedback";
    open.addEventListener("click", () => { sendToSW({ type: "db:open-feedback" }); t.remove(); });
    const never = document.createElement("button");
    never.type = "button";
    never.className = "db-toast-close";
    never.textContent = "Don't show again";
    never.addEventListener("click", () => { chrome.storage.local.set({ feedbackDismissed: true }); t.remove(); });
    t.append(text, open, never);
    toastBox.appendChild(t);
  }

  // Pressing Fill Credentials starts a login flow for this tab. The service worker records it.
  async function startLogin() {
    const profile = await S.getActiveProfile();
    if (!profile) return;
    await waitFor(() => document.querySelector(SEL.signIn.username));
    await sendToSW({ type: "db:flow-start", profileId: profile.id });
    fillCredentials(profile);
    countFillForFeedback();

    const cfg = await S.getSettings();
    if (!cfg.autoClickSignIn) {
      setHint("Fields filled. Click Sign In yourself.");
      return;
    }
    signing = true;
    panel.title.textContent = "Signing in…";
    panel.btn.disabled = true;
    const ok = await clickSubmit("signIn");
    if (!ok) {
      signing = false;
      panel.title.textContent = "Fill Credentials";
      panel.btn.disabled = false;
    }
  }

  // Manual on the security page: fill the answers and press Continue.
  async function fillSecurityByHand() {
    const profile = await S.getActiveProfile();
    if (!profile) return;
    const result = await fillSecurityQuestions(profile);
    if (result && result.missing === 0 && result.filled > 0) {
      await clickSubmit("kb");
    }
  }

  // ---------- Automatic work (only inside a login flow, the session refresh, or the fill-on-load option) ----------

  // Runs once per page load for each page type, as the elements appear.
  function runAutomaticWork() {
    if (!F.automaticLogin) return; // public build: nothing is filled or clicked on load
    const kind = pageKind();
    if (kind.signIn && !autoRanSignIn) autoSignIn().catch(reportAutomaticError);
    if (kind.kb && !autoRanKb) autoSecurityQuestions().catch(reportAutomaticError);
  }

  // Errors from automatic steps are logged, never left unhandled.
  function reportAutomaticError(err) {
    if (isStaleError(err)) {
      console.warn(LOG, "Extension was reloaded; refresh this page to resume automatic steps.");
    } else {
      console.error(LOG, "Automatic step failed:", err);
    }
  }

  // The profile a login flow was started with (falls back to the active profile).
  function profileFor(profileId) {
    return profiles.find((p) => p.id === profileId) || activeProfile;
  }

  async function autoSignIn() {
    autoRanSignIn = true;
    await refreshActiveProfile();
    if (!settings) return;
    if (settings.masterPause) {
      console.log(LOG, "All automation is paused: automatic sign-in skipped");
      return;
    }

    const user = await waitFor(() => document.querySelector(SEL.signIn.username));
    if (!user) return;

    const refresh = await isRefreshTab();
    const flow = refresh ? null : await sendToSW({ type: "db:flow-check" });
    const inFlow = !!(flow && flow.active);
    if (!refresh && !inFlow && !settings.fillOnLoad) {
      console.log(LOG, "Login page ready. Press Fill Credentials to sign in.");
      return;
    }

    await waitFor(() => document.querySelector(SEL.signIn.password));
    const profile = inFlow ? profileFor(flow.profileId) : activeProfile;
    if (!profile) {
      console.log(LOG, "No active profile; automatic sign-in skipped");
      return;
    }
    fillCredentials(profile);

    if (!settings.autoClickSignIn) return;
    if (failedAutoClicks() >= LOOP_LIMIT) {
      toast("Auto sign-in paused: check your profile.");
      return;
    }
    if (await clickSubmit("signIn")) recordAutoClick();
  }

  async function autoSecurityQuestions() {
    autoRanKb = true;
    clearLoop(); // reached the security questions, so the sign-in made progress
    await refreshActiveProfile();
    if (!settings || settings.masterPause) return;

    const refresh = await isRefreshTab();
    const flow = refresh ? null : await sendToSW({ type: "db:flow-check" });
    const inFlow = !!(flow && flow.active);
    if (!refresh && !inFlow) {
      console.log(LOG, "Security questions ready. Press Fill Security Answers to continue.");
      return;
    }
    if (!settings.autoFillSecurityAnswers) return;
    if (inFlow && flow.kbSeen > 0) {
      toast("Answer rejected, check your profile.");
      return;
    }
    if (inFlow) await sendToSW({ type: "db:flow-kb" });

    const profile = inFlow ? profileFor(flow.profileId) : activeProfile;
    if (!profile) return;
    const result = await fillSecurityQuestions(profile);
    if (!result) return;
    if (result.missing === 0 && result.filled > 0 && settings.autoClickSecurityContinue) {
      await clickSubmit("kb");
    }
  }

  // Reaching the home page ends a login flow, and confirms the sign-in.
  async function endLoginFlow() {
    if (window.top !== window) return;
    if (!SEL.homePath.test(location.pathname)) return;
    const res = await sendToSW({ type: "db:flow-end" });
    if (res && res.ended) {
      const p = profiles.find((x) => x.id === res.profileId);
      toast(`Signed in as ${p ? p.username : "your profile"}`);
    }
  }

  // ---------- Session refresh (Home / Session section) ----------

  function isEditable(el) {
    return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  }

  // Reload only on the portal home page, in the top frame, when nothing is being typed or filled.
  function maybeRefreshHome() {
    if (!F.automation) return;
    if (window.top !== window) return;
    if (!SEL.homePath.test(location.pathname)) {
      console.log(LOG, "Session refresh skipped: not the home page");
      return;
    }
    const kind = pageKind();
    const idle = !busy && !kind.signIn && !kind.kb && !isEditable(document.activeElement);
    if (!idle) {
      console.log(LOG, "Session refresh skipped: page is busy");
      return;
    }
    console.log(LOG, "Session refresh: reloading the home page");
    location.reload();
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.type === "db:refresh-check") maybeRefreshHome();
    return false;
  });

  // ---------- Startup ----------

  // Re-check when the portal changes its DOM (it renders dynamically).
  const observer = new MutationObserver(scheduleUpdate);

  function start() {
    if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.onChanged) {
      console.warn(LOG, "Extension was reloaded; refresh this page to use it.");
      return;
    }
    // Build the panel only once the stylesheet text is known, so the glass is adopted (not a late <link>).
    window.DB_SHADOW.loadShadowCss().then((text) => { shadowCssText = text; cssReady = true; scheduleUpdate(); });
    refreshActiveProfile().then(endLoginFlow);
    runAutomaticWork();
    checkRefreshHome();
    observer.observe(document.documentElement, { childList: true, subtree: true });

    // Update the panel right away when the profiles, the active profile or the settings change.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.settings || changes[S.KEYS.KEY_PROFILES] || changes[S.KEYS.KEY_ACTIVE]) refreshActiveProfile();
    });
    console.log(LOG, "Content script ready on", location.hostname, "| build: login-by-button");
  }

  start();
})();
