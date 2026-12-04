// Floating schedule panel (Phase 4) with the Scout now controls (Phase 5).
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
  let shadowCss = null;      // the on-page stylesheet text, loaded once (see shared/shadow-css.js)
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
    // Right-edge drawer (J1): vertically centred on the right edge, out of the way of the portal's controls.
    host.style.cssText = "position: fixed; right: 0; top: 50%; transform: translateY(-50%); z-index: 2147483646;";
    window.DB_APPEARANCE.applyAppearance(host, settings.appearance && settings.appearance.theme);
    root = host.attachShadow({ mode: "open" });

    // The stylesheet is adopted (a constructed sheet), so the portal's CSS can't override the glass.
    window.DB_SHADOW.adoptShadowCss(root, shadowCss);
    window.DB_APPEARANCE.applyPanelStyle(host, settings && settings.appearance && settings.appearance.panelStyle, settings && settings.appearance && settings.appearance.theme);

    const wrap = el("div", "db-panel-wrap");

    // Card 1: locations, profile, date range and clock
    const card = el("div", "db-card db-glass");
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
    // ⋯ menu: portal error details
    els.more = el("button", "db-icon-btn", "⋯");
    els.more.type = "button";
    els.more.title = "More";
    els.more.setAttribute("aria-label", "More options");
    header.append(title, els.more, els.collapse);
    els.menu = el("div", "db-menu db-glass");
    els.menu.hidden = true;
    // K4: the portal error details, with a copy for support
    els.pseItem = el("button", "db-menu-item", "Portal error details");
    els.pseItem.type = "button";
    els.menu.appendChild(els.pseItem);
    els.pseBox = el("div", "db-pse db-glass");
    els.pseBox.hidden = true;
    els.pseText = el("div", "db-pse-text", "");
    els.pseCopy = el("button", "db-pse-copy", "Copy details for support");
    els.pseCopy.type = "button";
    els.pseBox.append(els.pseText, els.pseCopy);
    els.banner = el("div", "db-banner db-glass");
    els.banner.hidden = true;
    const bannerText = el("span", "db-banner-text", "PSE0501 happened 3 times in 24 hours. Consider a 48-hour break, and contact support: support-india@usvisascheduling.com");
    const bannerClose = el("button", "db-toast-close", "✕");
    bannerClose.type = "button";
    bannerClose.setAttribute("aria-label", "Dismiss");
    bannerClose.addEventListener("click", () => { els.banner.hidden = true; });
    els.banner.append(bannerText, bannerClose);
    // Drag starts from the card (header and body) and the tab; controls are excluded in startDrag.
    els.handle = el("div", "db-sheet-handle");
    els.handle.setAttribute("aria-label", "Drag to resize");
    els.handle.addEventListener("pointerdown", startSheetDrag);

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
    card.append(els.handle, header, els.menu, els.pseBox, els.banner, els.body);

    // Card 2: check buttons and status
    const actions = el("div", "db-card db-glass db-actions");
    const buttons = el("div", "db-buttons");
    // "Scout now" with its timeline: the main label, the second line, and a bar along the bottom edge.
    els.check = el("button", "db-check", "");
    els.check.type = "button";
    els.checkMain = el("span", "db-check-main", "Scout now");
    els.checkSub = el("span", "db-check-sub", "");
    els.checkBar = el("span", "db-check-bar db-bar-wait");
    els.checkBarFill = el("span", "db-check-bar-fill");
    els.checkBar.appendChild(els.checkBarFill);
    els.check.append(els.checkMain, els.checkSub, els.checkBar);
    els.recheck = el("button", "db-recheck", "Scout again");
    els.recheck.type = "button";
    els.recheck.title = "Scout again";
    buttons.append(els.check, els.recheck);
    // Timeout box (Part H): shown when a check times out. Automatic checks stop until Retry or a refresh.
    els.timeoutBox = el("div", "db-timeout");
    els.timeoutBox.hidden = true;
    els.timeoutBox.append(
      el("strong", "", "Portal not responding (timeout)"),
      el("div", "db-timeout-text", "Session may have expired. Refresh it, then check again.")
    );
    const timeoutButtons = el("div", "db-timeout-buttons");
    els.openRec = el("button", "db-timeout-open", "Refresh session");
    els.openRec.type = "button";
    els.retry = el("button", "db-timeout-retry", "Retry");
    els.retry.type = "button";
    timeoutButtons.append(els.openRec, els.retry);
    els.timeoutBox.append(timeoutButtons);
    els.refresh = el("button", "db-refresh", "Refresh session");
    els.refresh.type = "button";
    els.refresh.hidden = true;
    els.goto = el("button", "db-goto", "Go to Submit");
    els.goto.type = "button";
    els.goto.hidden = true;
    els.dismiss = el("button", "db-dismiss", "Stop alarm");
    els.dismiss.type = "button";
    els.dismiss.hidden = true;
    els.resume = el("button", "db-resume", "Resume checks");
    els.resume.type = "button";
    els.resume.hidden = true;
    const last = window.DB_LAST_STATUS || { text: "Ready", kind: "info" };
    els.status = el("div", "db-status " + (last.kind || "info"), last.text);
    actions.append(buttons, els.timeoutBox, els.status, els.goto, els.refresh, els.dismiss, els.resume);

    wrap.append(card, actions);
    card.addEventListener("pointerdown", startDrag);
    actions.addEventListener("pointerdown", startDrag);
    root.appendChild(wrap);
    els.wrap = wrap;
    els.card = card;
    els.actions = actions;

    // Collapsed pill (R5): logo, countdown ring to the next window, and the time.
    const SVG = "http://www.w3.org/2000/svg";
    els.pill = el("div", "db-collapsed db-glass db-hidden");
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
    // Toasts (K2): one line each. Action toasts stay until dismissed; Info toasts hide after 3 s.
    els.toasts = el("div", "db-toasts");
    root.appendChild(els.toasts);

    els.collapse.addEventListener("click", toggleCollapsed);
    els.more.addEventListener("click", () => { els.menu.hidden = !els.menu.hidden; });
    els.pseItem.addEventListener("click", () => {
      els.menu.hidden = true;
      els.pseBox.hidden = !els.pseBox.hidden;
      renderPseDetails();
    });
    els.pseCopy.addEventListener("click", copyPseDetails);
    els.check.addEventListener("click", () => {
      if (pseNow() && !window.confirm("Portal error PSE0501 is active. Check anyway?")) return;
      window.DB_SCHEDULER && window.DB_SCHEDULER.checkNow("next");
    });
    els.recheck.addEventListener("click", () => window.DB_SCHEDULER && window.DB_SCHEDULER.checkNow("last"));
    els.dismiss.addEventListener("click", () => window.DB_CHECKER && window.DB_CHECKER.dismissAlert());
    els.goto.addEventListener("click", () => window.DB_CHECKER && window.DB_CHECKER.focusSubmit());
    els.openRec.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "db:refresh-session" }).catch(() => {});
    });
    els.retry.addEventListener("click", () => window.DB_SCHEDULER && window.DB_SCHEDULER.checkNow("last"));
    els.refresh.addEventListener("click", () => chrome.runtime.sendMessage({ type: "db:refresh-session" }).catch(() => {}));
    els.resume.addEventListener("click", resumeChecks);

    document.body.appendChild(host);
    // Tell the service worker this tab is a schedule tab, so a lost session can be detected here.
    chrome.runtime.sendMessage({ type: "db:schedule-page" }).catch(() => {});
    applyPosition();
    applyCollapsed();
    renderAlertButtons();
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
    renderTimeline();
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

  // Scout now, Scout again and Retry stay disabled while a check or a session refresh is running.
  let refreshOn = false;
  function setBusy(value) {
    busy = value;
    applyDisabled();
  }

  function applyDisabled() {
    const off = busy || refreshOn;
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
    applyPosition(); // the size changed, so the panel is kept on screen again (K1)
  }

  async function toggleCollapsed() {
    await S.saveSettings({ schedulePanel: { collapsed: !settings.schedulePanel.collapsed } });
    settings = await S.getSettings();
    applyCollapsed();
  }

  // ---------- Position (1.0): free to move, docked to the nearest side, kept fully on screen ----------
  // Saved as { side: 'left' | 'right', topRatio: 0..1 } (top as a fraction of the window height).
  // The host sits at the top-left corner and moves with translate3d, so a drag never changes top or left.
  const EDGE_MARGIN = 8;               // never closer than this to the window edge
  const DEFAULT_POS = { side: "right", topRatio: 0.7 };
  const EXPANDED_W = 340;              // the drawer's width
  const DOCK_MS = 200;                 // the ease when the panel docks to a side
  let pos = { x: 0, y: 0 };            // current translate, in px
  let placedSide = "right";

  function savedPosition() {
    const p = settings && settings.schedulePanel && settings.schedulePanel.position;
    if (!p || (p.side !== "left" && p.side !== "right") || typeof p.topRatio !== "number") return { ...DEFAULT_POS };
    return { side: p.side, topRatio: Math.min(1, Math.max(0, p.topRatio)) };
  }

  // The panel's size as it is now (the tab when collapsed, the drawer when open).
  // The width comes from the design (the tab or the drawer), not from a measurement: a host that is
  // measured mid-layout can briefly be full width. The height is measured, with a sensible fallback.
  const TAB_W = 56;
  function currentSize() {
    const r = host.getBoundingClientRect();
    const collapsed = !!(settings && settings.schedulePanel && settings.schedulePanel.collapsed);
    return { w: collapsed ? TAB_W : EXPANDED_W, h: r.height || (collapsed ? TAB_W : 420) };
  }

  function clampNum(v, lo, hi) {
    return Math.min(Math.max(v, lo), Math.max(lo, hi));
  }

  // Moves the host. animate: ease for DOCK_MS (used when the panel docks), otherwise instant.
  function move(x, y, animate) {
    if (!host) return;
    host.style.transition = animate ? `transform ${DOCK_MS}ms ease` : "";
    if (animate) setTimeout(() => { if (host) host.style.transition = ""; }, DOCK_MS + 30);
    pos = { x, y };
    host.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }

  // The x that keeps the panel on the given side, with its whole width on screen.
  function dockX(sideName, size) {
    return sideName === "left" ? EDGE_MARGIN : window.innerWidth - size.w - EDGE_MARGIN;
  }

  // Puts the panel where it was saved, clamped for its current size. Used on load, resize, expand and collapse.
  function placeFromSaved(animate) {
    if (!host) return;
    const saved = savedPosition();
    placedSide = saved.side;
    const size = currentSize();
    const y = clampNum(saved.topRatio * window.innerHeight, EDGE_MARGIN, window.innerHeight - size.h - EDGE_MARGIN);
    host.style.left = "0px";
    host.style.top = "0px";
    host.style.right = "auto";
    host.style.bottom = "auto";
    host.style.width = "";
    move(dockX(placedSide, size), y, animate);
  }

  function applyPosition() {
    if (!host || !settings) return;
    applySheet(); // narrow screens: the bottom sheet (J3); otherwise it clears the sheet
    if (!isNarrow() || (settings.schedulePanel && settings.schedulePanel.collapsed)) placeFromSaved(false);
  }

  // Drag (1.0): from the header, the body or the tab, on both axes. Controls don't start a drag.
  let drag = null;
  const NO_DRAG = "button, input, select, textarea, a, .db-chip, .db-menu, .db-pse, .db-banner, .db-sheet-handle";

  function startDrag(event) {
    if (event.button !== undefined && event.button !== 0) return;
    if (event.target.closest(NO_DRAG)) return;
    if (isNarrow() && !(settings && settings.schedulePanel && settings.schedulePanel.collapsed)) return; // a sheet moves by its handle
    drag = { id: event.pointerId, sx: event.clientX, sy: event.clientY, ox: pos.x, oy: pos.y, moved: false, node: event.currentTarget };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch (err) { /* ok */ }
    window.addEventListener("pointermove", dragMove);
    window.addEventListener("pointerup", dragEnd);
    window.addEventListener("pointercancel", dragCancel);
    window.addEventListener("blur", dragCancel);
    event.currentTarget.addEventListener("lostpointercapture", dragEnd);
  }

  function dragMove(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.sx;
    const dy = event.clientY - drag.sy;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) <= 4) return; // under 4 px is a click
    drag.moved = true;
    const size = currentSize();
    move(clampNum(drag.ox + dx, EDGE_MARGIN, window.innerWidth - size.w - EDGE_MARGIN),
         clampNum(drag.oy + dy, EDGE_MARGIN, window.innerHeight - size.h - EDGE_MARGIN), false);
  }

  function cleanupDrag() {
    const d = drag;
    drag = null;
    window.removeEventListener("pointermove", dragMove);
    window.removeEventListener("pointerup", dragEnd);
    window.removeEventListener("pointercancel", dragCancel);
    window.removeEventListener("blur", dragCancel);
    if (d && d.node) d.node.removeEventListener("lostpointercapture", dragEnd);
  }

  function dragCancel() {
    const moved = drag && drag.moved;
    cleanupDrag();
    if (moved) placeFromSaved(true);
  }

  async function dragEnd(event) {
    if (!drag || (event && event.pointerId !== undefined && event.pointerId !== drag.id)) return;
    const moved = drag.moved;
    cleanupDrag();
    if (!moved) return;
    justDragged = true; // the click that follows the release is not a click on the tab
    const size = currentSize();
    const side = pos.x + size.w / 2 < window.innerWidth / 2 ? "left" : "right";
    const topRatio = clampNum(pos.y / window.innerHeight, 0, 1);
    placedSide = side;
    move(dockX(side, size), pos.y, true);
    await S.saveSettings({ schedulePanel: { position: { side, topRatio } } });
    settings = await S.getSettings();
  }

  // Keep the panel on screen when the window changes size.
  function onWindowResize() {
    applyPosition();
  }

  // ---------- Bottom sheet on narrow screens (J3) ----------
  // Under 600 px wide the expanded panel is a bottom sheet: full width, a drag handle, and three heights
  // (peek 64 px, half, full). Its position respects the phone's safe area (CSS env()).
  const SHEET_NARROW_PX = 600;
  const SHEET_PEEK = 64;
  let sheetHeight = null; // px, chosen by the handle

  function isNarrow() {
    return window.innerWidth < SHEET_NARROW_PX;
  }

  function sheetSnaps() {
    return [SHEET_PEEK, Math.round(window.innerHeight * 0.5), Math.round(window.innerHeight * 0.92)];
  }

  function applySheet() {
    if (!host || !els.wrap) return;
    const narrow = isNarrow() && !(settings && settings.schedulePanel && settings.schedulePanel.collapsed);
    host.style.left = "0px";
    host.style.right = "0px";
    host.style.top = "auto";
    host.style.bottom = "0px";
    host.style.transform = "none";
    host.style.width = narrow ? "100%" : "";
    els.wrap.classList.toggle("db-sheet", narrow);
    if (narrow) {
      if (sheetHeight === null) sheetHeight = sheetSnaps()[2]; // open at full height, so Scout now is in view
      sheetHeight = Math.min(Math.max(sheetHeight, SHEET_PEEK), sheetSnaps()[2]);
      els.wrap.style.height = sheetHeight + "px";
      els.wrap.style.maxHeight = sheetSnaps()[2] + "px";
    } else {
      els.wrap.style.height = "";
      els.wrap.style.maxHeight = "";
      sheetHeight = null;
    }
  }

  // Drag the handle: the sheet follows the finger, then snaps to the nearest height.
  let sheetDrag = null;
  function startSheetDrag(event) {
    sheetDrag = { y: event.clientY, h: sheetHeight || sheetSnaps()[1] };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch (err) { /* ok */ }
    window.addEventListener("pointermove", moveSheetDrag);
    window.addEventListener("pointerup", endSheetDrag, { once: true });
  }
  function moveSheetDrag(event) {
    if (!sheetDrag) return;
    const next = sheetDrag.h + (sheetDrag.y - event.clientY);
    sheetHeight = Math.min(Math.max(next, SHEET_PEEK), sheetSnaps()[2]);
    els.wrap.style.height = sheetHeight + "px";
  }
  function endSheetDrag() {
    window.removeEventListener("pointermove", moveSheetDrag);
    if (!sheetDrag) return;
    sheetDrag = null;
    const snaps = sheetSnaps();
    sheetHeight = snaps.reduce((best, s) => (Math.abs(s - sheetHeight) < Math.abs(best - sheetHeight) ? s : best), snaps[0]);
    els.wrap.style.height = sheetHeight + "px";
  }

  // ---------- PSE0501 (K4) ----------
  function pseNow() {
    const p = settings && settings.pause;
    return !!(p && p.paused && p.reason === "pse0501" && (p.until || 0) > Date.now());
  }

  function pseDetailsText() {
    const p = (settings && settings.pause) || {};
    const local = new Date().toLocaleString();
    const utc = new Date().toISOString();
    const until = p.until ? new Date(p.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    const active = pseNow();
    const lines = [
      "Portal error PSE0501. Calendar blocked for this account.",
      active ? `Automatic checks paused until ${until}. Contact support if it keeps happening.` : "No portal error right now.",
      "Code: PSE0501",
      `Location: ${p.location || "unknown"}`,
      `Local time: ${local}`,
      `UTC time: ${utc}`
    ];
    return lines.join("\n");
  }

  function renderPseDetails() {
    if (!els.pseText) return;
    els.pseText.textContent = pseDetailsText();
  }

  async function copyPseDetails() {
    const text = pseDetailsText();
    try {
      await navigator.clipboard.writeText(text);
      els.pseCopy.textContent = "Copied";
    } catch (err) {
      els.pseCopy.textContent = "Copy failed. Select the text above.";
    }
    setTimeout(() => { els.pseCopy.textContent = "Copy details for support"; }, 2000);
  }

  // ---------- One status line (K3) ----------
  // The only status line on the panel: "Idle · next window 21:56", "Checking HYD…",
  // "Paused until 05:35 (1015)", "Dates found in HYD!".
  function hm(ms) {
    return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }


  // ---------- Toasts (K2, K3) ----------
  // At most two toasts are visible. An older one is folded into "+N", which opens Logbook (the popup).
  // Action toasts stay until dismissed and carry one button; Info toasts hide after 3 s.
  const TOAST_MAX_VISIBLE = 2;
  const TOAST_GROUP_MS = 2 * 60 * 1000;
  const TOAST_INFO_MS = 3000;
  const TOAST_FADE_MS = 150;
  const visibleToasts = [];   // { node, key, count, label, at }
  let folded = 0;             // toasts folded into "+N"
  let moreChip = null;

  // The one button an Action toast offers, by alert.
  const TOAST_ACTIONS = {
    datesFound: ["Go to tab", () => window.focus()],
    signedOut: ["Sign in", () => chrome.runtime.sendMessage({ type: "db:refresh-session" }).catch(() => {})]
  };

  function fadeOut(entry) {
    entry.node.classList.add("db-toast-out");
    setTimeout(() => entry.node.remove(), TOAST_FADE_MS);
    const i = visibleToasts.indexOf(entry);
    if (i >= 0) visibleToasts.splice(i, 1);
  }

  function renderMore() {
    if (!els.toasts) return;
    if (!folded) {
      if (moreChip) moreChip.remove();
      moreChip = null;
      return;
    }
    if (!moreChip) {
      moreChip = el("button", "db-toast-more");
      moreChip.type = "button";
      moreChip.title = "Open Logbook";
      moreChip.addEventListener("click", () => chrome.runtime.sendMessage({ type: "db:open-popup" }).catch(() => {}));
      els.toasts.appendChild(moreChip);
    }
    moreChip.textContent = "+" + folded;
  }

  function showToast(msg) {
    if (!els.toasts) return;
    const key = msg.id + "|" + msg.text;
    const now = Date.now();
    const existing = visibleToasts.find((t) => t.key === key && now - t.at < TOAST_GROUP_MS);
    if (existing) {
      existing.count += 1;
      existing.at = now;
      existing.label.textContent = msg.text + " ×" + existing.count;
      return;
    }
    // Two already on screen: the oldest folds into "+N".
    while (visibleToasts.length >= TOAST_MAX_VISIBLE) {
      fadeOut(visibleToasts[0]);
      folded += 1;
    }
    // dates found: a green dot; the others need you: an amber warning
    const level = msg.id === "datesFound" ? "found" : "needed";
    const icon = { found: "●", needed: "⚠" }[level];
    const node = el("div", "db-toast db-glass db-toast-" + level);
    node.setAttribute("role", msg.sticky ? "alert" : "status");
    const iconEl = el("span", "db-toast-icon", icon);
    const label = el("span", "db-toast-text", msg.text);
    node.append(iconEl, label);
    const entry = { node, id: msg.id, key, count: 1, label, at: now };
    const remove = () => {
      fadeOut(entry);
      if (!visibleToasts.length) folded = 0;
      renderMore();
    };
    if (msg.sticky) {
      const action = TOAST_ACTIONS[msg.id];
      if (action && msg.button) {
        const btn = el("button", "db-toast-action", action[0]);
        btn.type = "button";
        btn.addEventListener("click", () => { action[1](); remove(); });
        node.appendChild(btn);
      }
      const close = el("button", "db-toast-close", "✕");
      close.type = "button";
      close.setAttribute("aria-label", "Dismiss");
      close.addEventListener("click", remove);
      node.appendChild(close);
    } else {
      setTimeout(remove, TOAST_INFO_MS);
    }
    els.toasts.insertBefore(node, moreChip);
    visibleToasts.push(entry);
    renderMore();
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
      shadowCss = await window.DB_SHADOW.loadShadowCss();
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

  // ---------- Scheduler state (one line, plus the window countdown) ----------

  function clockTime(ms) {
    return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  // The latest scheduler detail, so the window countdown can update every second.
  let schedDetail = null;

  function renderSched(d) {
    schedDetail = d;
    renderTimeline();
  }

  // ---------- The timeline inside "Scout now" (1.0) ----------
  // Waiting: "Next drop :56 · in 12:34", the bar fills over the last 30 minutes before the drop.
  // Drop live: "Drop live · ends :57 · next HYD", the bar empties as the drop runs out.
  // Checking: "Scouting HYD…", a shimmer on the bar. Paused: amber, with when it resumes.
  const TIMELINE_LEAD_S = 1800;

  function minute(ms) {
    return String(new Date(ms).getMinutes()).padStart(2, "0");
  }

  function mmss(seconds) {
    const t = Math.max(0, Math.round(seconds));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  }

  function dropWindowNow(now) {
    const rw = settings && settings.dropTimes;
    if (!rw || !rw.windows || !rw.windows.length || !window.DB_DROP_TIMES || !window.DB_TIMING) return null;
    return window.DB_DROP_TIMES.windowState(now, rw.windows, window.DB_TIMING.tzOffsetAt(now));
  }

  function renderTimeline() {
    if (!els.check || !els.checkMain) return;
    const now = Date.now();
    const d = schedDetail || {};
    const state = d.state;
    const ws = dropWindowNow(now);
    const automatic = !!(window.DB_FEATURES && window.DB_FEATURES.automation);
    let main = "Scout now", sub = "", bar = "wait", frac = 0;
    let ringFrac = 0, ringLabel = "";

    if (window.DB_HUMAN_CHECK) {
      sub = "Human check needed";
      bar = "paused"; frac = 1;
    } else if (state === "CHECKING") {
      main = `Scouting ${d.current || ""}…`;
      sub = "Keep this tab open";
      bar = "checking"; frac = 1;
    } else if (state === "PAUSED_RATE_LIMIT") {
      sub = `Paused · resumes ${hm((settings && settings.backoff && settings.backoff.until) || now)}`;
      bar = "paused"; frac = 1;
    } else if (state === "PAUSED_PORTAL_ERROR") {
      sub = `Paused · resumes ${hm((settings && settings.pause && settings.pause.until) || now)}`;
      bar = "paused"; frac = 1;
    } else if (state === "PAUSED_HUMAN_CHECK") {
      sub = "Human check needed";
      bar = "paused"; frac = 1;
    } else if (state === "PAUSED_FOUND") {
      sub = `Dates found in ${(settings && settings.pause && settings.pause.location) || "your location"}`;
      bar = "paused"; frac = 1;
    } else if (state === "PAUSED_TIMEOUT") {
      sub = "Paused · no response";
      bar = "paused"; frac = 1;
    } else if (state === "PAUSED_PORTAL") {
      sub = "Paused · portal unavailable";
      bar = "paused"; frac = 1;
    } else if (state === "PAUSED_USER") {
      sub = "Paused · automation is off";
    } else if (state === "NOT_OWNER") {
      sub = "Another tab is scouting";
    } else if (ws && ws.inWindow) {
      const total = Math.max(1, (ws.end - ws.start) / 1000);
      frac = Math.max(0, Math.min(1, (ws.end - now) / 1000 / total));
      bar = "live";
      sub = `Drop live · ends :${minute(ws.end)} · next ${d.next || "location"}`;
      ringFrac = 1; ringLabel = "Live";
    } else if (ws) {
      const left = (ws.nextStart - now) / 1000;
      frac = left < TIMELINE_LEAD_S ? Math.max(0, Math.min(1, 1 - left / TIMELINE_LEAD_S)) : 0;
      bar = "wait";
      sub = `Next drop :${minute(ws.nextStart)} · in ${mmss(left)}`;
      ringFrac = Math.max(0, 1 - left / 3600); ringLabel = mmss(left);
    } else {
      sub = "Drop times are off";
    }
    if (!automatic) {
      // The public build can't scout: the line is a reminder of when to press, and the button does nothing.
      main = "Drop times";
    }

    els.checkMain.textContent = main;
    els.checkSub.textContent = sub;
    els.checkBar.className = "db-check-bar db-bar-" + bar;
    els.checkBarFill.style.transform = `scaleX(${frac})`;
    els.check.disabled = !!(state === "CHECKING" || !automatic);
    els.check.setAttribute("aria-label", `${main}. ${sub}`);
    if (ringLabel) setRing(ringFrac, ringLabel);
  }

  function setRing(fraction, label) {
    if (els.ringFill) els.ringFill.setAttribute("stroke-dashoffset", String(RING_LEN * (1 - fraction)));
    if (els.pillText) els.pillText.textContent = label;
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
    els.refresh.hidden = !["portalDown", "session"].includes(reason);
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
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === "db:toast") showToast(msg);
      // The human check is over: its toast goes.
      if (msg && msg.type === "db:toast-clear") {
        for (const t of visibleToasts.filter((x) => x.id === msg.id)) { fadeOut(t); }
        renderMore();
      }
      return false;
    });
    window.addEventListener("db:status", (e) => setStatus(e.detail.text, e.detail.kind));
    window.addEventListener("db:banner", (e) => {
      if (e.detail && e.detail.kind === "pse0501" && els.banner) els.banner.hidden = false;
    });
    window.addEventListener("db:busy", (e) => setBusy(e.detail.busy));
    window.addEventListener("db:sched", (e) => renderSched(e.detail));
    window.addEventListener("db:timeout", (e) => {
      if (els.timeoutBox) els.timeoutBox.hidden = !e.detail.active;
    });
    window.addEventListener("db:refresh", (e) => {
      refreshOn = !!e.detail.running;
      applyDisabled();
    });
    window.addEventListener("db:alert", (e) => {
      alertActive = !!e.detail.active;
      renderAlertButtons();
    });
    window.addEventListener("db:checked", (e) => {
      els.badge.textContent = "📅 " + e.detail.inRange;
      });

    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== "local") return;
      if (changes.profiles || changes.activeProfileId) await refreshProfile();
      if (changes.settings && host) {
        settings = await S.getSettings();
        window.DB_APPEARANCE.applyAppearance(host, settings.appearance && settings.appearance.theme);
        window.DB_APPEARANCE.applyPanelStyle(host, settings.appearance && settings.appearance.panelStyle, settings.appearance && settings.appearance.theme);
        renderChips();
        applyCollapsed();
        renderAlertButtons();
      }
    });

    window.addEventListener("resize", onWindowResize);
    setInterval(tickClock, 1000);
    tickClock();
    new MutationObserver(scheduleUpdate).observe(document.documentElement, { childList: true, subtree: true });
    refreshProfile();
    update().catch((err) => console.error(LOG, "Schedule panel start failed:", err));
  }

  start();
})();
