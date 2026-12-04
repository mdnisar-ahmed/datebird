// Check engine. Runs ONE location per call: set it in #post_select, wait for the response,
// read the dates, and handle the outcome. It never starts a check by itself. Only the scheduler
// (content/scheduler.js) calls checkOne, so there is a single owner of check timing.
//
// Status is published as window events, which the schedule panel shows:
//   db:status  { text, kind }     db:alert  { active, location }
(function () {
  if (window.DB_CHECKER) return;

  const LOG = "[Datebird]";
  const SEL = window.DB_SELECTORS;
  const S = window.DB_STORAGE;
  const F = window.DB_FORMAT;
  const L = window.DB_LOCATIONS;

  // Page-hook reports every finished request: { url, status, t }. Listeners get each one.
  const netListeners = new Set();
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.db !== "net") return;
    const msg = { url: event.data.url, status: event.data.status, t: Date.now(), startedAt: event.data.startedAt || 0 };
    netListeners.forEach((fn) => fn(msg));
  });

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function emit(name, detail) {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  }

  function status(text, kind = "info") {
    console.log(LOG, text);
    window.DB_LAST_STATUS = { text, kind }; // the panel may not be built yet: it starts from this
    emit("db:status", { text, kind });
  }

  function select() {
    return document.querySelector(SEL.postSelect);
  }

  function fire(el, type) {
    el.dispatchEvent(new Event(type, { bubbles: true }));
  }

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden";
  }

  // ---------- Page state (selectors, with text fallbacks while they are unset) ----------

  function calendarPresent() {
    if (SEL.calendar) return !!document.querySelector(SEL.calendar);
    return readDates().length > 0;
  }

  function noSlotsPresent() {
    if (SEL.noSlots) return !!document.querySelector(SEL.noSlots);
    return /no (appointments?|slots?|dates?)( are| is)? (currently )?available/i.test(document.body.innerText || "");
  }

  // Which portal error is showing: "rateLimit", "portalDown", "sessionExpired" or null.
  // Announcements go to the service worker, which plays them (I2). Never throws.
  function sayVoice(event, params) {
    try {
      chrome.runtime.sendMessage({ type: "db:voice", event, params: params || {} }).catch(() => {});
    } catch (err) { /* the page is closing */ }
  }

  // Reads the error box text when its selector is set. Otherwise reads the page text, but only
  // when the page is short, because error pages are short and normal pages are not.
  function pageErrorKind() {
    let text = "";
    if (SEL.errorBox) {
      text = Array.from(document.querySelectorAll(SEL.errorBox)).filter(isVisible).map((el) => el.innerText).join(" ");
    } else {
      const body = document.body ? document.body.innerText || "" : "";
      if (body.length < 1500) text = body;
    }
    if (!text) return null;
    const p = SEL.errorPatterns;
    if (p.pse0501 && p.pse0501.test(text)) return "pse0501";
    if (p.rateLimit.test(text)) return "rateLimit";
    if (p.portalDown.test(text)) return "portalDown";
    if (p.sessionExpired.test(text)) return "sessionExpired";
    return null;
  }

  // Dates on the page. Uses the date cells when set, otherwise the calendar text (or the whole page).
  function readDates() {
    const found = new Set();
    if (SEL.dateCell) {
      document.querySelectorAll(SEL.dateCell).forEach((cell) => {
        if (cell.disabled || cell.getAttribute("aria-disabled") === "true") return;
        F.parseDates(cell.getAttribute("data-date") || cell.textContent).forEach((d) => found.add(d));
      });
    } else {
      const area = SEL.calendar ? document.querySelector(SEL.calendar) : null;
      F.parseDates((area || document.body).innerText || "").forEach((d) => found.add(d));
    }
    return [...found].sort();
  }

  // ---------- Waiting for the response ----------

  // Resolves with "calendar", "none", "rateLimit", "portalDown", "sessionExpired" or "timeout".
  // Only things that happened after `changedAt` count, so an old response can't end this wait.
  //  (a) the appointment request (SEL.appointmentRequestPattern) finished after changedAt;
  //  (b) the calendar or the no-slots message changed;
  //  (c) a portal error appeared;
  //  (d) the timeout.
  // While SEL.appointmentRequestPattern is null, every finished request is logged so the
  // right URL can be found and set.
  function waitForResponse(timeoutMs, changedAt) {
    return new Promise((resolve) => {
      let mutated = false;
      let settled = false;
      let debounce = null;
      let obs = null;
      let timer = null;
      let requestDoneTimer = null;

      const finish = (kind) => {
        if (settled) return;
        settled = true;
        if (obs) obs.disconnect();
        clearTimeout(timer);
        clearTimeout(debounce);
        clearTimeout(requestDoneTimer);
        netListeners.delete(onNet);
        resolve(kind);
      };

      // When the appointment request is known, the page must have answered that request (sent after the
      // change) before the calendar or the no-slots message counts. A redraw alone is not an answer.
      let requestSeen = false;
      const check = () => {
        if (SEL.appointmentRequestPattern && !requestSeen) return;
        if (settled || !mutated) return;
        const portalState = pageErrorKind();
        if (portalState) return finish(portalState);
        if (noSlotsPresent()) return finish("none");
        if (calendarPresent()) return finish("calendar");
      };

      const scheduleCheck = (ms) => {
        clearTimeout(debounce);
        debounce = setTimeout(check, ms);
      };

      const onNet = (msg) => {
        // Only a request that was SENT after the location change can answer this check. An older request
        // that finishes late (after its own timeout) must not end this wait.
        if (msg.startedAt < changedAt) return;
        if (!SEL.appointmentRequestPattern) {
          console.log(LOG, "Request after location change (set appointmentRequestPattern to this URL):", msg.url, msg.status);
          return;
        }
        if (!SEL.appointmentRequestPattern.test(msg.url)) return;
        requestSeen = true;
        mutated = true;
        scheduleCheck(400);
        // The request finished but the page shows neither dates nor a message: treat as no dates.
        clearTimeout(requestDoneTimer);
        requestDoneTimer = setTimeout(() => {
          if (!settled) {
            check();
            if (!settled) finish("none");
          }
        }, 1500);
      };

      obs = new MutationObserver(() => {
        if (changedAt && Date.now() < changedAt) return;
        if (SEL.appointmentRequestPattern && !requestSeen) return; // a redraw alone is not an answer
        mutated = true;
        scheduleCheck(250);
      });
      obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      netListeners.add(onNet);
      timer = setTimeout(() => finish("timeout"), timeoutMs);
    });
  }

  // Set one location: clear it first if it is already selected (so the portal reloads),
  // then set the GUID and fire the events. Also run the page's jQuery trigger if it has one.
  // Returns the time of the change, used to ignore older responses.
  async function setLocation(guid) {
    const sel = select();
    if (sel.value === guid) {
      sel.value = "";
      fire(sel, "change");
      await sleep(50); // a short pause, so the portal sees the clear before the set
    }
    const changedAt = Date.now();
    sel.value = guid;
    fire(sel, "input");
    fire(sel, "change");
    window.postMessage({ db: "trigger-change", selector: SEL.postSelect }, "*");
    return changedAt;
  }

  // Check one location. Returns { kind, dates }, where kind is "dates", "none", "timeout",
  // "rateLimit", "portalDown" or "sessionExpired".
  async function checkOne(guid, timeoutSec) {
    const changedAt = await setLocation(guid);
    const result = await waitForResponse(timeoutSec * 1000, changedAt);
    if (result === "calendar" || result === "none") {
      const dates = result === "calendar" ? readDates() : [];
      return { kind: dates.length ? "dates" : "none", dates };
    }
    return { kind: result, dates: [] };
  }

  // ---------- History (Phase 10) ----------

  const RESULT_LABELS = {
    pse0501: "error:PSE0501",
    dates: "dates",
    none: "none",
    timeout: "timeout",
    rateLimit: "error:1015",
    portalDown: "error:PORTAL_DOWN",
    sessionExpired: "error:session"
  };

  // One entry per location checked. A failed write only logs, so it never stops a check.
  async function recordHistory(code, guid, outcome, inRangeCount, source) {
    try {
      await S.addHistory({
        t: Date.now(),
        loc: code,
        guid,
        result: RESULT_LABELS[outcome.kind] || outcome.kind,
        dates: outcome.dates,
        inRange: inRangeCount,
        source
      });
    } catch (err) {
      console.warn(LOG, "Could not save history:", err);
    }
  }

  // ---------- Portal states (Phase 9) ----------

  async function handlePortalState(kind, code) {
    if (kind === "rateLimit") {
      // The scheduler sets the resume time and shows it (it skips this window and the next).
      status(`${code}: rate limited (1015).`, "error");
    } else if (kind === "portalDown") {
      status("Portal unavailable. Refresh the session, then scout again.", "warn");
      await S.saveSettings({ pause: { paused: true, reason: "portalDown", location: code, dates: [], at: Date.now() } });
    } else if (kind === "pse0501") {
      // K4: stop, pause automatic checks for the chosen time, and say so once. No session refresh, no retry.
      const settings = await S.getSettings();
      const until = Date.now() + Number(settings.pse.pauseHours || 6) * 3600 * 1000;
      await S.saveSettings({ pause: { paused: true, reason: "pse0501", location: code, dates: [], at: Date.now(), until } });
      const clock = new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      status(`Portal error PSE0501. Automatic checks paused until ${clock}.`, "error");
      const day = Date.now() - 24 * 3600 * 1000;
      const history = await S.getHistory();
      const count = history.filter((h) => h.result === "error:PSE0501" && h.t >= day).length;
      if (count >= 3) emit("db:banner", { kind: "pse0501" });
    } else if (kind === "sessionExpired") {
      status("Session expired. Automatic checks paused until you sign in again.", "warn");
      chrome.runtime.sendMessage({ type: "db:session-lost" }).catch(() => {});
    }
  }

  // Handle one finished check: history, status text, and the found-slot response.
  // Returns "found", "portal", "timeout" or "ok". The scheduler decides what to do next.
  async function handleOutcome(guid, code, outcome, range, source) {
    const inRange = outcome.dates.filter((d) => F.inRange(d, range));
    await recordHistory(code, guid, outcome, inRange.length, source);
    emit("db:checked", { time: Date.now(), inRange: inRange.length, location: code });

    if (["rateLimit", "portalDown", "sessionExpired", "pse0501"].includes(outcome.kind)) {
      await handlePortalState(outcome.kind, code);
      return "portal";
    }
    if (outcome.kind === "timeout") {
      status(`${code}: no response (timed out)`, "warn");
      return "timeout";
    }
    if (outcome.kind === "none") status(`${code}: no dates in range`, "info");
    else if (!inRange.length) status(`${code}: no dates in range (${outcome.dates.length} outside your range)`, "info");
    else status(`${code}: ${inRange.length} dates in range!`, "success");

    if (source === "manual" && (outcome.kind === "none" || outcome.kind === "dates")) {
    }
    if (inRange.length) {
      await onFound(guid, code, inRange);
      return "found";
    }
    return "ok";
  }

  // ---------- Found slot (Phase 8) ----------

  let alarm = null;        // the running sound, or null
  let titleTimer = null;   // the flashing title timer, or null
  let originalTitle = null;

  // Find an element showing this date, so it can be highlighted. Date cells are used when
  // their selector is set. Otherwise the smallest element whose text contains the date.
  function findDateElement(date) {
    if (SEL.dateCell) {
      return Array.from(document.querySelectorAll(SEL.dateCell))
        .find((c) => F.parseDates(c.getAttribute("data-date") || c.textContent).includes(date)) || null;
    }
    const root = (SEL.calendar && document.querySelector(SEL.calendar)) || document.body;
    return Array.from(root.querySelectorAll("*")).find((el) => {
      const text = el.textContent || "";
      return text.length > 0 && text.length < 60 && F.parseDates(text).includes(date);
    }) || null;
  }

  let highlighted = null; // the element showing the found date

  function highlightDate(date) {
    const el = findDateElement(date);
    if (!el) {
      status(`Slot on ${date} found, but it could not be located on the page to highlight.`, "warn");
      return;
    }
    highlighted = el;
    el.style.outline = "3px solid #2f9e6b";
    el.style.outlineOffset = "2px";
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function startAlarm(volume) {
    if (alarm) return;
    alarm = window.DB_ALARM.start(volume, () => {
      status("The browser blocked the alarm sound. Click the page to hear it.", "warn");
    });
  }

  function stopAlarm() {
    if (alarm) alarm.stop();
    alarm = null;
  }

  function startTitleFlash(code) {
    if (titleTimer) return;
    originalTitle = document.title;
    let on = false;
    titleTimer = setInterval(() => {
      on = !on;
      document.title = on ? `📅 SLOT FOUND – ${code}` : originalTitle;
    }, 1000);
  }

  function stopTitleFlash() {
    if (!titleTimer) return;
    clearInterval(titleTimer);
    titleTimer = null;
    if (originalTitle !== null) document.title = originalTitle;
  }

  // Pause automation, highlight the date, notify, and start the alarm and flash.
  async function onFound(guid, code, dates) {
    sayVoice("datesFound", { loc: code, date: dates.slice().sort()[0] });
    await S.saveSettings({ pause: { paused: true, reason: "found", location: code, dates, at: Date.now() } });
    console.log(LOG, `Slot found in ${code}: ${dates.join(", ")}. Automatic checks paused.`);

    highlightDate(dates[0]);
    // The sound, the voice and the desktop notification come from the service worker.
    emit("db:alert", { active: true, location: code });
  }

  // Stop the sound and the flash. The pause stays until the user resumes checks.
  function dismissAlert() {
    stopAlarm();
    stopTitleFlash();
    emit("db:alert", { active: false });
    status("Alarm dismissed. Automatic checks stay paused until you resume them.", "info");
  }

  // "Go to Submit": moves the cursor, never clicks. Submit is focused when it is enabled.
  // Until you have chosen a date and time, it is disabled: then the highlighted date is focused instead.
  function focusSubmit() {
    const btn = SEL.submitButton ? document.querySelector(SEL.submitButton) : null;
    if (btn && !btn.disabled) {
      btn.scrollIntoView({ block: "center", behavior: "smooth" });
      btn.focus();
      status("Submit is focused. Review the booking, then press Submit yourself.", "success");
      return;
    }
    if (highlighted && highlighted.isConnected) {
      highlighted.scrollIntoView({ block: "center", behavior: "smooth" });
      highlighted.focus();
      status("Pick the highlighted date and a time, then press Submit yourself.", "info");
      return;
    }
    status("Submit is disabled until you choose a date and time.", "warn");
  }

  window.DB_CHECKER = { checkOne, handleOutcome, readDates, dismissAlert, focusSubmit, select, status };
})();
