// Floating schedule panel (Phase 4) with the Check Now controls (Phase 5).
// Shown only on pages that contain the location dropdown (#post_select).
// Everything is inside a Shadow DOM, so the portal's styles can't reach it.
(function () {
  if (window.__dbPanelLoaded) return;
  window.__dbPanelLoaded = true;

  const LOG = "[Datebird]";
  const S = window.DB_STORAGE;
  const SEL = window.DB_SELECTORS;
  const L = window.DB_LOCATIONS;
  const F = window.DB_FORMAT;

  let host = null;
  let root = null;
  let els = {};
  let settings = null;
  let profile = null;
  let busy = false;
  let lastSignature = "";
  let updateTimer = null;

  function select() {
    return document.querySelector(SEL.postSelect);
  }

  // Locations from the page's <option> elements (empty option skipped).
  function pageLocations() {
    const sel = select();
    if (!sel) return [];
    return Array.from(sel.options)
      .filter((o) => o.value)
      .map((o) => {
        const name = o.textContent.trim();
        return { id: o.value, name, code: L.codeFor(o.value, name) };
      });
  }

  // ---------- Build ----------

  function build() {
    if (host) return;
    const cssUrl = chrome.runtime.getURL("content/content.css");
    host = document.createElement("div");
    host.id = "db-schedule-host";
    window.DB_SCHEDULER_UI = true; // the scheduler re-announces its state every second while this panel is up
    host.style.cssText = "position: fixed; right: 20px; bottom: 20px; z-index: 2147483646;";
    root = host.attachShadow({ mode: "open" });

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = cssUrl;
    root.appendChild(link);

    const wrap = el("div", "db-panel-wrap");

    // Card 1: locations, profile, date range and clock
    const card = el("div", "db-card");
    const header = el("div", "db-header");
    const title = el("span", "db-title-text", "Check locations");
    const logo = document.createElement("img");
    logo.className = "db-logo";
    logo.src = chrome.runtime.getURL("assets/logo.svg");
    logo.alt = "";
    title.prepend(logo);
    els.collapse = el("button", "db-icon-btn", "–");
    els.collapse.type = "button";
    els.collapse.title = "Collapse";
    header.append(title, els.collapse);
    header.addEventListener("pointerdown", startDrag);

    els.body = el("div", "db-body");
    els.chips = el("div", "db-chips");
    const hr1 = el("hr", "db-hr");
    const profileRow = el("div", "db-row");
    els.profile = el("span", "db-profile");
    els.badge = el("span", "db-badge", "📅 0");
    els.badge.title = "Dates in your range found by the last check";
    profileRow.append(els.profile, els.badge);
    els.range = el("div", "db-range");
    els.clock = el("div", "db-clock");
    const rangeRow = el("div", "db-row");
    rangeRow.append(els.range, els.clock);
    els.body.append(els.chips, hr1, profileRow, rangeRow);
    card.append(header, els.body);

    // Card 2: check buttons and status
    const actions = el("div", "db-card db-actions");
    const buttons = el("div", "db-buttons");
    els.check = el("button", "db-check", "CHECK NOW");
    els.check.type = "button";
    els.recheck = el("button", "db-icon-btn db-recheck", "↺");
    els.recheck.type = "button";
    els.recheck.title = "Check the same location again";
    buttons.append(els.check, els.recheck);
    // Timeout box (Part H): shown when a check times out. Automatic checks stop until Retry or a refresh.
    els.timeoutBox = el("div", "db-timeout");
    els.timeoutBox.hidden = true;
    els.timeoutBox.append(
      el("strong", "", "Portal not responding (timeout)"),
      el("div", "db-timeout-text", "Session may have expired. Refresh it, then check again.")
    );
    const timeoutButtons = el("div", "db-timeout-buttons");
    els.openRec = el("button", "db-timeout-open", "Open recovery window");
    els.openRec.type = "button";
    els.retry = el("button", "db-timeout-retry", "Retry");
    els.retry.type = "button";
    timeoutButtons.append(els.openRec, els.retry);
    els.timeoutBox.append(timeoutButtons);
    els.recovery = el("button", "db-recovery", "Open recovery window");
    els.recovery.type = "button";
    els.recovery.hidden = true;
    els.goto = el("button", "db-goto", "Go to Submit");
    els.goto.type = "button";
    els.goto.hidden = true;
    els.dismiss = el("button", "db-dismiss", "Stop alarm");
    els.dismiss.type = "button";
    els.dismiss.hidden = true;
    els.resume = el("button", "db-resume", "Resume checks");
    els.resume.type = "button";
    els.resume.hidden = true;
    els.nextLine = el("div", "db-next", "");
    els.windowLine = el("div", "db-window", "");
    els.sched = el("div", "db-sched", "Starting…");
    const last = window.DB_LAST_STATUS || { text: "Ready", kind: "info" };
    els.status = el("div", "db-status " + (last.kind || "info"), last.text);
    els.last = el("div", "db-last", "No checks yet");
    actions.append(buttons, els.timeoutBox, els.nextLine, els.sched, els.windowLine, els.status, els.last, els.goto, els.recovery, els.dismiss, els.resume);

    wrap.append(card, actions);
    root.appendChild(wrap);
    els.wrap = wrap;
    els.card = card;
    els.actions = actions;

    // Collapsed pill (R5): logo, countdown ring to the next window, and the time.
    const SVG = "http://www.w3.org/2000/svg";
    els.pill = el("div", "db-collapsed db-hidden");
    els.pill.setAttribute("role", "button");
    els.pill.tabIndex = 0;
    els.pill.title = "Expand Datebird";
    const ring = document.createElementNS(SVG, "svg");
    ring.setAttribute("class", "db-ring");
    ring.setAttribute("viewBox", "0 0 36 36");
    const track = document.createElementNS(SVG, "circle");
    track.setAttribute("class", "db-ring-track");
    track.setAttribute("cx", "18"); track.setAttribute("cy", "18"); track.setAttribute("r", "15");
    els.ringFill = document.createElementNS(SVG, "circle");
    els.ringFill.setAttribute("class", "db-ring-fill");
    els.ringFill.setAttribute("cx", "18"); els.ringFill.setAttribute("cy", "18"); els.ringFill.setAttribute("r", "15");
    els.ringFill.setAttribute("stroke-dasharray", String(RING_LEN));
    els.ringFill.setAttribute("stroke-dashoffset", String(RING_LEN));
    ring.append(track, els.ringFill);
    const pillLogo = document.createElement("img");
    pillLogo.className = "db-logo";
    pillLogo.src = chrome.runtime.getURL("assets/logo.svg");
    pillLogo.alt = "";
    els.pillText = el("span", "db-pill-text", "Datebird");
    els.pill.append(ring, pillLogo, els.pillText);
    els.pill.addEventListener("pointerdown", startDrag);
    els.pill.addEventListener("click", () => {
      if (justDragged) { justDragged = false; return; }
      toggleCollapsed();
    });
    els.pill.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleCollapsed(); }
    });
    root.appendChild(els.pill);

    els.collapse.addEventListener("click", toggleCollapsed);
    els.check.addEventListener("click", () => window.DB_SCHEDULER && window.DB_SCHEDULER.checkNow("next"));
    els.recheck.addEventListener("click", () => window.DB_SCHEDULER && window.DB_SCHEDULER.checkNow("last"));
    els.dismiss.addEventListener("click", () => window.DB_CHECKER && window.DB_CHECKER.dismissAlert());
    els.goto.addEventListener("click", () => window.DB_CHECKER && window.DB_CHECKER.focusSubmit());
    els.openRec.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "db:open-recovery" }).catch(() => {});
    });
    els.retry.addEventListener("click", () => window.DB_SCHEDULER && window.DB_SCHEDULER.checkNow("last"));
    els.recovery.addEventListener("click", () => chrome.runtime.sendMessage({ type: "db:open-recovery" }).catch(() => {}));
    els.resume.addEventListener("click", resumeChecks);

    document.body.appendChild(host);
    // Tell the service worker this tab is a schedule tab, so a lost session can be detected here.
    chrome.runtime.sendMessage({ type: "db:schedule-page" }).catch(() => {});
    applyPosition();
    applyCollapsed();
    renderAlertButtons();
    renderRecent();
  }

  // The last three checks, newest first (from the saved history).
  async function renderRecent() {
    if (!els.last) return;
    let history = [];
    try { history = await S.getHistory(); } catch (err) { return; }
    const rows = history.slice(-3).reverse();
    els.last.textContent = "";
    if (!rows.length) {
      els.last.textContent = "No checks yet";
      return;
    }
    for (const h of rows) {
      const time = new Date(h.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      els.last.appendChild(el("div", "db-recent-row", `${h.loc} · ${time} · ${h.result}`));
    }
  }

  const RING_LEN = 2 * Math.PI * 15; // circumference of the ring (r = 15)
  let justDragged = false;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---------- Chips (location rotation) ----------

  async function toggleLocation(id) {
    const enabled = new Set(settings.locations.enabled);
    if (enabled.has(id)) enabled.delete(id);
    else enabled.add(id);
    // Keep the page's order, so the rotation follows the dropdown.
    const ordered = pageLocations().map((l) => l.id).filter((x) => enabled.has(x));
    await S.saveSettings({ locations: { enabled: ordered } });
    settings = await S.getSettings();
    renderChips();
  }

  function renderChips() {
    els.chips.textContent = "";
    const enabled = new Set(settings.locations.enabled);
    for (const loc of pageLocations()) {
      const on = enabled.has(loc.id);
      const chip = el("button", "db-chip" + (on ? " on" : ""), `${on ? "✓" : "○"} ${loc.code}`);
      chip.type = "button";
      chip.title = "Toggle this location in rotation";
      chip.addEventListener("click", () => toggleLocation(loc.id));
      els.chips.appendChild(chip);
    }
  }

  // ---------- Profile, range and clock ----------

  function renderProfile() {
    if (!els.profile) return; // the panel is not built yet
    if (!profile) {
      els.profile.textContent = "Profile: none active";
      els.range.textContent = "";
      return;
    }
    els.profile.textContent = `Profile: ${F.maskUsername(profile.username)}`;
    els.range.textContent = F.formatRange(profile.dateRange) || "No date range set";
  }

  function tickClock() {
    if (els.clock) els.clock.textContent = F.formatClock(new Date());
    renderWindowLine();
    checkReadiness();
    // Rate-limit countdown: shown while the back-off runs.
    const b = settings && settings.backoff;
    if (b && b.until > Date.now() && els.status) {
      const left = Math.ceil((b.until - Date.now()) / 1000);
      const at = new Date(b.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setStatus(`Rate limited: resuming at ${at} (${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")})`, "warn");
    }
  }

  // ---------- Status (from the check engine) ----------

  function setStatus(text, kind) {
    if (!els.status) return;
    els.status.textContent = text;
    els.status.className = "db-status " + (kind || "info");
  }

  // CHECK NOW, ↺ and Retry stay disabled while a check or a recovery window is running.
  let recoveryOn = false;
  function setBusy(value) {
    busy = value;
    applyDisabled();
  }

  function applyDisabled() {
    const off = busy || recoveryOn;
    if (els.check) els.check.disabled = off;
    if (els.recheck) els.recheck.disabled = off;
    if (els.retry) els.retry.disabled = off;
  }

  // ---------- Collapse and drag ----------

  function applyCollapsed() {
    const collapsed = !!settings.schedulePanel.collapsed;
    if (els.wrap) els.wrap.classList.toggle("db-hidden", collapsed);
    if (els.pill) els.pill.classList.toggle("db-hidden", !collapsed);
    if (els.collapse) {
      els.collapse.textContent = "–";
      els.collapse.title = "Collapse";
    }
  }

  async function toggleCollapsed() {
    await S.saveSettings({ schedulePanel: { collapsed: !settings.schedulePanel.collapsed } });
    settings = await S.getSettings();
    applyCollapsed();
  }

  function applyPosition() {
    const pos = settings.schedulePanel.position;
    if (!host) return;
    if (pos) {
      host.style.left = pos.left + "px";
      host.style.top = pos.top + "px";
      host.style.right = "auto";
      host.style.bottom = "auto";
    }
  }

  let drag = null;

  function startDrag(event) {
    if (event.target.closest("button")) return; // the collapse button isn't a drag handle
    const rect = host.getBoundingClientRect();
    drag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top, x: event.clientX, y: event.clientY, moved: false };
    window.addEventListener("pointermove", moveDrag);
    window.addEventListener("pointerup", endDrag, { once: true });
  }

  function moveDrag(event) {
    if (!drag) return;
    if (Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) > 4) drag.moved = true;
    const left = Math.max(0, Math.min(window.innerWidth - 60, event.clientX - drag.dx));
    const top = Math.max(0, Math.min(window.innerHeight - 40, event.clientY - drag.dy));
    host.style.left = left + "px";
    host.style.top = top + "px";
    host.style.right = "auto";
    host.style.bottom = "auto";
  }

  async function endDrag() {
    window.removeEventListener("pointermove", moveDrag);
    if (!drag) return;
    justDragged = drag.moved;
    drag = null;
    const rect = host.getBoundingClientRect();
    await S.saveSettings({ schedulePanel: { position: { left: Math.round(rect.left), top: Math.round(rect.top) } } });
    settings = await S.getSettings();
  }

  // ---------- Show or hide on schedule pages ----------

  function signature() {
    return pageLocations().map((l) => l.id).join("|");
  }

  async function update() {
    const present = !!select();
    if (!present) {
      if (host) host.style.display = "none";
      return;
    }
    if (!host) {
      settings = await S.getSettings();
      profile = await S.getActiveProfile();
      build();
      renderProfile();
      if (window.DB_SCHEDULER) window.DB_SCHEDULER.start();
    }
    host.style.display = "";
    const sig = signature();
    if (sig !== lastSignature) {
      lastSignature = sig;
      renderChips();
    }
  }

  function scheduleUpdate() {
    if (updateTimer) return;
    updateTimer = setTimeout(() => {
      updateTimer = null;
      update().catch((err) => console.error(LOG, "Schedule panel update failed:", err));
    }, 300);
  }

  async function refreshProfile() {
    try {
      profile = await S.getActiveProfile();
      renderProfile();
    } catch (err) {
      console.error(LOG, "Could not read profile:", err);
    }
  }

  // ---------- Scheduler state line (Part A) ----------

  function clockTime(ms) {
    return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  // The latest scheduler detail, so the window countdown can update every second.
  let schedDetail = null;

  // e.g. "Waiting · next: MUM at 19:24:40"
  function renderSched(d) {
    if (!els.sched) return;
    schedDetail = d;
    const rateUntil = settings && settings.backoff ? settings.backoff.until : 0;
    const labels = {
      IDLE: "Idle",
      CHECKING: `Checking ${d.current}…`,
      WAITING: `Waiting · next: ${d.next} at ${clockTime(d.nextAt)}`,
      PAUSED_RATE_LIMIT: `Rate limited, automatic checks resume at ${clockTime(rateUntil)}`,
      PAUSED_FOUND: "Paused: slot found",
      PAUSED_PORTAL: "Paused: portal problem",
      PAUSED_TIMEOUT: "Paused: no response from portal",
      PAUSED_USER: "Paused: all automation is off",
      PAUSED_HUMAN_CHECK: "Waiting for you to complete the human check",
      NOT_OWNER: "Another schedule tab is running checks"
    };
    let text = labels[d.state] || d.state;
    if (d.hidden && (d.state === "WAITING" || d.state === "CHECKING")) {
      text += " · Keep this tab visible for accurate timing";
    }
    els.sched.textContent = text;
    // CHECK NOW names the location it is checking; the line under it names the next one.
    els.check.textContent = d.state === "CHECKING" ? `Checking ${d.current}…` : "CHECK NOW";
    els.nextLine.textContent = d.manualNext ? `Next: ${d.manualNext}` : "";
    renderWindowLine();
  }

  // "Next automatic check window: 21:56:00 (in 23:41)" or "Checking (window ends 21:27:00)".
  function renderWindowLine() {
    if (!els.windowLine) return;
    const w = schedDetail && schedDetail.windows;
    if (!w) {
      els.windowLine.textContent = "Automatic checks are off. Press Check Now to check.";
      return;
    }
    if (w.inWindow) {
      els.windowLine.textContent = `Checking (window ends ${clockTime(w.end)})`;
      setRing(1, "Checking");
      return;
    }
    const left = Math.max(0, Math.round((w.nextStart - Date.now()) / 1000));
    const mm = Math.floor(left / 60);
    const ss = String(left % 60).padStart(2, "0");
    els.windowLine.textContent = `Next automatic check window: ${clockTime(w.nextStart)} (in ${mm}:${ss})`;
    // The ring fills as the next window gets closer (one hour is an empty ring).
    setRing(Math.max(0, 1 - left / 3600), `${mm}:${ss}`);
  }

  function setRing(fraction, label) {
    if (els.ringFill) els.ringFill.setAttribute("stroke-dashoffset", String(RING_LEN * (1 - fraction)));
    if (els.pillText) els.pillText.textContent = label;
  }

  // ---------- Readiness reminder (I2, personal build) ----------
  // One minute before a release window: a voice line and a notification. No portal request is made.
  let readinessFor = 0;
  function checkReadiness() {
    const rw = settings && settings.releaseWindows;
    const w = schedDetail && schedDetail.windows;
    if (!rw || !rw.enabled || !rw.readinessReminder || !w || w.inWindow || !w.nextStart) return;
    const left = w.nextStart - Date.now();
    if (left > 0 && left <= 60 * 1000 && readinessFor !== w.nextStart) {
      readinessFor = w.nextStart;
      chrome.runtime.sendMessage({ type: "db:readiness" }).catch(() => {});
    }
  }

  // ---------- Found slot: alarm and pause (Phase 8) ----------

  let alertActive = false;

  // "Stop alarm" shows while the alarm sounds. "Resume checks" shows while automation is paused.
  function renderAlertButtons() {
    if (!els.dismiss) return;
    els.dismiss.hidden = !alertActive;
    els.goto.hidden = !alertActive;
    els.resume.hidden = !(settings && settings.pause && settings.pause.paused);
    const reason = settings && settings.pause ? settings.pause.reason : "";
    els.recovery.hidden = !["sdh", "session"].includes(reason);
  }

  async function resumeChecks() {
    if (alertActive && window.DB_CHECKER) window.DB_CHECKER.dismissAlert();
    await S.saveSettings({ pause: { paused: false, reason: "", location: "", dates: [], at: 0 } });
    settings = await S.getSettings();
    renderAlertButtons();
    setStatus("Automatic checks resumed.", "info");
  }

  // ---------- Startup ----------

  function start() {
    if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.onChanged) {
      console.warn(LOG, "Extension was reloaded; refresh this page to use the schedule panel.");
      return;
    }
    window.addEventListener("db:status", (e) => setStatus(e.detail.text, e.detail.kind));
    window.addEventListener("db:busy", (e) => setBusy(e.detail.busy));
    window.addEventListener("db:sched", (e) => renderSched(e.detail));
    window.addEventListener("db:timeout", (e) => {
      if (els.timeoutBox) els.timeoutBox.hidden = !e.detail.active;
    });
    window.addEventListener("db:recovery", (e) => {
      recoveryOn = !!e.detail.running;
      applyDisabled();
    });
    window.addEventListener("db:alert", (e) => {
      alertActive = !!e.detail.active;
      renderAlertButtons();
    });
    window.addEventListener("db:checked", (e) => {
      els.badge.textContent = "📅 " + e.detail.inRange;
      renderRecent();
    });

    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== "local") return;
      if (changes.profiles || changes.activeProfileId) await refreshProfile();
      if (changes.settings && host) {
        settings = await S.getSettings();
        renderChips();
        applyCollapsed();
        renderAlertButtons();
      }
    });

    setInterval(tickClock, 1000);
    tickClock();
    new MutationObserver(scheduleUpdate).observe(document.documentElement, { childList: true, subtree: true });
    refreshProfile();
    update().catch((err) => console.error(LOG, "Schedule panel start failed:", err));
  }

  start();
})();
