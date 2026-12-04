// Scheduler core (G4). The scheduling logic with every browser dependency injected, so it can
// be tested with a fake clock in Node. content/scheduler.js wires it to the real browser.
//
// Rules (G1–G2):
//  - Outside drop times there are NO automatic checks. Checks run only when you press
//    Scout now (the next location in sequence) or Scout again (the last location).
//  - Inside a drop time (Drop times on): the first check fires at the window
//    start. Each later check waits "Check every" (±10 %) after the previous response ends, one
//    location at a time in chip order. No automatic check starts at or after the window end.
//  - A settings change only cancels the pending wait and re-plans. It never starts a check at once.
//  - A 1015 rate limit skips the rest of the current window and the next one.
//  - While a check is running, extra Scout now / Scout again presses are ignored.
//  - Times are epoch milliseconds everywhere. Any error is logged, shown, and the loop goes back to
//    IDLE and re-plans. It never stops for good.
//
// deps (all injected):
//   now() → epoch ms            setTimeout(fn, ms) → handle     clearTimeout(handle)
//   random() → [0,1)            claim() → Promise<boolean>      notifyHidden()
//   isHidden() → boolean        emit(name, detail)              log(...args)
//   storage: { getSettings(), saveSettings(patch), getActiveProfile() }
//   checker: { select(), checkOne(guid, timeoutSec), handleOutcome(guid, code, outcome, range, source), status(text, kind) }
//   locations: { codeFor(guid, label) }
//   format: { formatClock(date), rotateQueue(ids, last) }
//   windows: { windowState(ms, windows, tz), nextWindowStart(ms, windows, tz), assertMs(name, v) }
//   timing: { tzOffsetAt(ms), intervalSeconds(config, ms), jitteredMs(seconds, random) }
(function () {
  const STATE = {
    IDLE: "IDLE",
    CHECKING: "CHECKING",
    WAITING: "WAITING",
    PAUSED_RATE_LIMIT: "PAUSED_RATE_LIMIT",
    PAUSED_FOUND: "PAUSED_FOUND",
    PAUSED_PORTAL: "PAUSED_PORTAL",
    PAUSED_TIMEOUT: "PAUSED_TIMEOUT",
    PAUSED_USER: "PAUSED_USER",
    PAUSED_HUMAN_CHECK: "PAUSED_HUMAN_CHECK",
    PAUSED_PORTAL_ERROR: "PAUSED_PORTAL_ERROR",
    NOT_OWNER: "NOT_OWNER"
  };
  const AUTO_REFRESH_MIN_GAP_MS = 5 * 60 * 1000;  // at most one automatic session refresh per 5 minutes
  const OWNER_RETRY_MS = 5000;
  const POLL_MS = 1000;                 // re-read the reasons while paused or idle
  const WINDOW_START_SLACK_MS = 2000;   // a loop that wakes up to 2 s late still counts as "at the start"

  function createScheduler(deps) {
    const S = deps.storage;
    const C = deps.checker;
    const L = deps.locations;
    const F = deps.format;
    const W = deps.windows;
    const T = deps.timing;
    const LOG = "[Datebird]";

    let state = STATE.IDLE;
    let current = "";          // code of the location being checked
    let next = "";             // code of the next automatic location
    let nextAt = 0;            // time of the next automatic check (epoch ms)
    let owner = false;
    let running = false;       // the automatic loop is alive
    let started = false;
    let cfg = null;            // last settings read
    let lastGuid = null;       // last location checked (manual or automatic)
    let lastEnd = 0;           // epoch ms when the last check's response ended
    let windowStartDone = null; // start (ms) of the window in which an automatic check already ran
    let armed = false;         // the drop-time settings changed since the last automatic check
    let due = null;            // planned time of the next automatic check (epoch ms), or null
    let dueWindow = null;      // the window start that `due` belongs to
    let timeouts = 0;          // consecutive timeouts
    let timedOut = false;      // a check timed out: automatic checks stop until Retry or a refreshed session
    let lastAutoRefreshAt = 0;
    let refreshRunning = false;
    let waitCancel = null;     // cancels the current wait
    let chain = Promise.resolve(); // one check at a time (single flight)
    let manualActive = false;  // a manual check is running or queued
    let checkInFlight = false; // a check (manual or automatic) is between its start and its end

    const now = () => deps.now();

    // ---------- Logging and events ----------

    function timing(message) {
      if (cfg && cfg.debug && cfg.debug.timingLog && deps.log) deps.log(LOG, `[timing ${now()}]`, message);
    }

    // The next manual location: the one after the last checked (what Scout now will check).
    function manualNextCode() {
      const sel = C.select();
      if (!sel || !cfg) return "";
      const order = enabledInOrder(sel, cfg);
      if (!order.length) return "";
      const last = lastGuid || cfg.check.lastLocation;
      const i = order.indexOf(last);
      return codeOf(sel, order[(i + 1) % order.length]);
    }

    // The drop-time situation for the panel. Epoch ms only.
    function windowInfo(at) {
      if (!cfg || !cfg.dropTimes || !cfg.dropTimes.enabled || !cfg.dropTimes.windows.length) return null;
      try {
        const ws = W.windowState(at, cfg.dropTimes.windows, T.tzOffsetAt(at));
        return { inWindow: ws.inWindow, start: ws.start, end: ws.end, nextStart: ws.nextStart };
      } catch (err) {
        return null; // a bad time must not break the event path; the loop reports it
      }
    }

    function emitState() {
      const at = now();
      deps.emit("db:sched", {
        state, current, next, nextAt, owner, hidden: deps.isHidden(),
        manualNext: manualNextCode(),
        windows: windowInfo(at),
        now: at
      });
      // Scout now and Scout again stay disabled while a check is running.
      deps.emit("db:busy", { busy: state === STATE.CHECKING || manualActive });
    }

    function setState(value) {
      if (state !== value) timing(`state ${state} -> ${value}`);
      state = value;
      emitState();
    }

    function status(text, kind) {
      if (C && C.status) C.status(text, kind);
    }

    function errorText(err) {
      return err && err.message ? err.message : String(err);
    }

    // True for the error a page gets when its extension was reloaded or removed.
    function isStale(err) {
      return /Extension context invalidated|extension was reloaded/i.test(errorText(err));
    }

    // "HH:MM:SS" for display only.
    function clock(ms) {
      return F.formatClock(new Date(ms));
    }

    // ---------- Ownership ----------

    async function refreshOwnership() {
      const wasOwner = owner;
      owner = !!(await deps.claim());
      if (owner && !wasOwner) timing("this tab owns the scheduler");
      if (!owner && wasOwner) timing("another schedule tab took over");
      emitState();
      return owner;
    }

    // ---------- Waiting (cancellable, on the injected clock) ----------

    // Resolves true when the time has passed. Resolves false when cancelled early.
    function waitMs(ms) {
      return new Promise((resolve) => {
        const timer = deps.setTimeout(() => {
          waitCancel = null;
          resolve(true);
        }, Math.max(0, ms));
        waitCancel = () => {
          deps.clearTimeout(timer);
          waitCancel = null;
          resolve(false);
        };
      });
    }

    function cancelWait() {
      if (waitCancel) waitCancel();
    }

    // Run fn after everything queued before it. Only one check runs at a time.
    function exclusive(fn) {
      const run = chain.then(fn, fn);
      chain = run.catch(() => {});
      return run;
    }

    // ---------- Choosing locations ----------

    function enabledInOrder(sel, config) {
      return Array.from(sel.options)
        .map((o) => o.value)
        .filter((v) => v && config.locations.enabled.includes(v));
    }

    // "HYDERABAD VAC" → "Hyderabad"
    function prettyName(sel, guid) {
      const option = Array.from(sel.options).find((o) => o.value === guid);
      const raw = option ? option.textContent : "";
      return raw.replace(/\s*VAC$/i, "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).trim() || L.codeFor(guid, raw);
    }

    function codeOf(sel, guid) {
      const option = Array.from(sel.options).find((o) => o.value === guid);
      return L.codeFor(guid, option ? option.textContent : "");
    }

    // Round-robin: the location after the last one checked.
    function pickNext(sel, config) {
      const order = enabledInOrder(sel, config);
      if (!order.length) return null;
      const last = lastGuid || config.check.lastLocation;
      const i = order.indexOf(last);
      return order[(i + 1) % order.length];
    }

    // ---------- Reasons not to check right now ----------

    // A PSE0501 pause holds only until its end time; after that it no longer blocks automatic checks.
    function pseActive(pause, at) {
      return !!(pause && pause.paused && pause.reason === "pse0501" && (pause.until || 0) > at);
    }

    function blockedBy(config, at) {
      if (config.masterPause) return STATE.PAUSED_USER;
      if (pseActive(config.pause, at)) return STATE.PAUSED_PORTAL_ERROR;
      if (config.pause && config.pause.paused && !(config.pause.reason === "pse0501" && !pseActive(config.pause, at))) {
        return config.pause.reason === "found" ? STATE.PAUSED_FOUND : STATE.PAUSED_PORTAL;
      }
      if (config.backoff && config.backoff.until > at) return STATE.PAUSED_RATE_LIMIT;
      if (deps.humanCheck && deps.humanCheck()) return STATE.PAUSED_HUMAN_CHECK; // Cloudflare-style check: never worked around
      if (timedOut) return STATE.PAUSED_TIMEOUT;
      return null;
    }

    // ---------- Planning the next automatic check ----------

    // Returns { at, inWindow, windowStart, end } in epoch ms (or null).
    // `due` is decided once per window and held until a check runs or the settings change.
    function planNext(config, at) {
      const rw = config.dropTimes;
      const tz = T.tzOffsetAt(at);
      const ws = W.windowState(at, rw.windows, tz);

      if (!ws.inWindow) {
        // Outside a window: wait for the next start. A settings change made out here must not
        // delay the first check of the window, so `armed` is cleared.
        armed = false;
        due = null;
        dueWindow = null;
        return { at: ws.nextStart, inWindow: false, windowStart: ws.nextStart, end: ws.nextEnd };
      }

      if (due === null || dueWindow !== ws.start) {
        const every = T.jitteredMs(T.intervalSeconds(config, at).seconds, deps.random());
        if (windowStartDone === ws.start) {
          // This window already had a check: the next one runs an interval after its response.
          due = armed ? Math.max(lastEnd + every, at + every) : lastEnd + every;
        } else if (!armed && at - ws.start <= WINDOW_START_SLACK_MS) {
          due = ws.start;                      // the window just started: the first check is at its start
        } else {
          due = at + every;                    // joined mid-window, or the settings changed: one interval from now
        }
        dueWindow = ws.start;
      }
      return { at: due, inWindow: true, windowStart: ws.start, end: ws.end };
    }

    // ---------- One check ----------

    async function checkLocation(guid, source) {
      const sel = C.select();
      if (!sel) return "portal";
      const config = await S.getSettings();
      cfg = config;
      const code = codeOf(sel, guid);
      const profile = await S.getActiveProfile();
      const range = profile ? profile.dateRange : null;
      const timeoutSec = Math.min(60, Math.max(5, config.check.responseTimeoutSec));

      current = code;
      checkInFlight = true;
      setState(STATE.CHECKING);
      timing(`check start ${code} (${source})`);
      const startedAt = now();
      let outcome;
      try {
        outcome = await C.checkOne(guid, timeoutSec);
      } finally {
        checkInFlight = false;
      }
      timing(`check end ${code}: ${outcome.kind} after ${now() - startedAt} ms`);

      lastGuid = guid;
      await S.saveSettings({ check: { lastLocation: guid } });

      const result = await C.handleOutcome(guid, code, outcome, range, source);
      if (result === "timeout") {
        // No retry: the automatic checks stop here. Retry (Scout now) or a refreshed session starts them again.
        timeouts++;
        timedOut = true;
        const name = prettyName(sel, guid);
        status("Portal not responding (timeout). Session may have expired. Refresh it, then check again.", "warn");
        deps.emit("db:timeout", { active: true, location: code, name, count: timeouts });
        // I3: the session refresh opens by itself only after a timeout, and only when the setting is on.
        const rec = config.sessionRefresh || {};
        const after = Math.max(1, Math.min(3, Number(rec.timeoutsBeforeRefresh) || 1));
        const willOpen = !!(rec.autoRefreshOnTimeout && deps.requestRefresh && timeouts >= after &&
          now() - lastAutoRefreshAt >= AUTO_REFRESH_MIN_GAP_MS);
        if (willOpen) {
          lastAutoRefreshAt = now();
          deps.requestRefresh(true);
        }
      } else {
        timeouts = 0;
        timedOut = false;
        deps.emit("db:timeout", { active: false });
      }
      if (outcome.kind === "rateLimit") await applyRateLimit();
      return result;
    }

    // 1015: skip the rest of this window and the next one. Automatic checks resume at the start of
    // the window after that. Outside a window, the next window and the one after it are skipped.
    async function applyRateLimit() {
      const at = now();
      const config = await S.getSettings();
      const windows = config.dropTimes.windows;
      const tz = T.tzOffsetAt(at);
      const ws = W.windowState(at, windows, tz);
      const first = W.nextWindowStart(at + 1, windows, tz);
      const second = first === null ? null : W.nextWindowStart(first + 1, windows, tz);
      const until = ws.inWindow ? second : first;
      if (until === null) return;
      await S.saveSettings({ backoff: { until, level: 0, lastAt: at } });
      status(`Rate limited (1015). Automatic checks resume at ${clock(until)}.`, "error");
    }

    // ---------- The automatic loop ----------

    async function loop() {
      if (running) return;
      running = true;
      timing("automatic loop started");
      try {
        while (owner) {
          try {
            // Use the settings the scheduler already holds: storage change events keep them current,
            // and it avoids a storage round trip before each check.
            const config = cfg || (await S.getSettings());
            cfg = config;
            const rw = config.dropTimes;

            // Drop times off: nothing automatic. Keep polling cheaply, so a switch back on is noticed.
            if (!rw || !rw.enabled || !rw.windows.length) {
              setState(STATE.IDLE);
              await waitMs(POLL_MS);
              continue;
            }

            const sel = C.select();
            if (!sel) {
              setState(STATE.IDLE);
              await waitMs(POLL_MS);
              continue;
            }

            const at = now();
            const blocked = blockedBy(config, at);
            if (blocked) {
              setState(blocked);
              // A rate limit or timeout pause ends at a known time: wait for exactly that moment,
              // so checks resume on time. Other pauses are re-read once a second.
              let wait = POLL_MS;
              if (blocked === STATE.PAUSED_RATE_LIMIT) wait = config.backoff.until - at;
              await waitMs(Math.max(1, wait));
              continue;
            }

            const plan = planNext(config, at);
            if (plan.at === null) {
              setState(STATE.IDLE);
              await waitMs(POLL_MS);
              continue;
            }

            if (plan.at > at) {
              // Wait until the planned time. A settings change cancels this wait, and the loop re-plans.
              const after = pickNext(sel, config);
              next = after ? codeOf(sel, after) : "";
              nextAt = plan.at;
              setState(plan.inWindow ? STATE.WAITING : STATE.IDLE);
              timing(`wait ${Math.round((plan.at - at) / 1000)} s until ${next}${plan.inWindow ? " (in window)" : " (window start)"}`);
              await waitMs(plan.at - at);
              continue;
            }

            // The planned time has come. Never start a check at or after the window end.
            if (plan.end !== null && at >= plan.end) continue;

            const guid = pickNext(sel, config);
            if (!guid) {
              setState(STATE.IDLE);
              await waitMs(POLL_MS);
              continue;
            }

            const windowStart = plan.windowStart;
            await exclusive(() => checkLocation(guid, "auto"));
            if (windowStart !== null) windowStartDone = windowStart;
            lastEnd = now();
            armed = false;
            due = null;   // the next check is planned from this response's end
          } catch (err) {
            // This tab was left behind by an extension reload: nothing can work here, so stop for good.
            if (isStale(err)) {
              owner = false;
              status("The extension was reloaded. Refresh this page to resume checks.", "error");
              if (deps.log) deps.log(LOG, "Scheduler stopped: the extension was reloaded in this tab");
              break;
            }
            // Any other error: log, show it, go idle, and re-plan.
            if (deps.log) deps.log(LOG, "Scheduler error (continuing):", err);
            status("Scheduler error (retrying): " + errorText(err), "error");
            setState(STATE.IDLE);
            await waitMs(POLL_MS);
          }
        }
      } finally {
        running = false;
        if (state !== STATE.NOT_OWNER && state !== STATE.PAUSED_FOUND) setState(STATE.IDLE);
        timing("automatic loop stopped");
      }
    }

    function ensureLoop() {
      if (!owner || running) return;
      loop();
    }

    // ---------- Scout now and Scout again (manual, one location per press) ----------

    // scope "next" (Scout now): the next location in chip order. "last" (Scout again): the last location checked.
    // Presses while a check is running are ignored.
    function checkNow(scope) {
      const sel = C.select();
      if (!sel) return false;
      if (refreshRunning) {
        status("A session refresh is running. Wait for it to finish.", "warn");
        return false;
      }
      if (deps.humanCheck && deps.humanCheck()) {
        status("The portal wants a human check. Complete it in the portal, then press Scout now.", "warn");
        return false; // nothing is requested while a human check shows
      }
      if (!owner) {
        status("Another schedule tab is running checks. Use that tab.", "warn");
        return false;
      }
      if (state === STATE.CHECKING || manualActive || checkInFlight) return false; // ignored while checking
      if (cfg && cfg.backoff && cfg.backoff.until > now()) {
        status(`Rate limited: this check runs anyway. Automatic checks resume at ${clock(cfg.backoff.until)}.`, "warn");
      }
      cancelWait();
      manualActive = true;
      emitState();
      exclusive(async () => {
        try {
          await runManualCheck(sel, scope);
        } catch (err) {
          if (deps.log) deps.log(LOG, "Manual check error:", err);
          if (isStale(err)) {
            owner = false;
            status("The extension was reloaded. Refresh this page to resume checks.", "error");
          } else {
            status("Check stopped: " + errorText(err), "error");
          }
        } finally {
          manualActive = false;
          lastEnd = now(); // the next automatic check waits one interval after this
          due = null;
          if (!running) setState(STATE.IDLE);
          else emitState();
        }
      });
      return true;
    }

    async function runManualCheck(sel, scope) {
      const config = await S.getSettings();
      cfg = config;
      const order = enabledInOrder(sel, config);
      if (!order.length) {
        status("No locations enabled. Turn some on in the Schedule Page tab.", "warn");
        return;
      }
      let guid;
      if (scope === "last") {
        const last = lastGuid || config.check.lastLocation;
        guid = last && order.includes(last) ? last : order[0];
      } else {
        guid = pickNext(sel, config);
      }
      await checkLocation(guid, "manual");
    }

    // ---------- Events from the browser (wired by content/scheduler.js) ----------

    // The service worker warns 20 s before a window. Re-plan; the planned time itself is unchanged.
    function onPrepareWindow() {
      if (!owner) return;
      cancelWait();
      if (deps.isHidden()) deps.notifyHidden();
    }

    // Only changes to the drop-time settings arm the planner. Other settings only cancel the wait
    // so the loop re-reads them. None of them starts a check.
    function onSettingsChanged(before, after) {
      const windowsChanged = JSON.stringify(before.dropTimes) !== JSON.stringify(after.dropTimes);
      if (windowsChanged) {
        armed = true;
        due = null;
      }
      cfg = null; // the stored value has no defaults filled in: re-read the merged settings on the next step
      cancelWait();
      ensureLoop();
    }

    async function start() {
      if (started || !C.select()) return;
      started = true;
      cfg = await S.getSettings();
      await refreshOwnership();
      if (!owner) {
        setState(STATE.NOT_OWNER);
        deps.setInterval(async () => {
          if (await refreshOwnership()) ensureLoop();
        }, OWNER_RETRY_MS);
        return;
      }
      ensureLoop();
    }

    // The session refresh is open (true) or finished (false). Checks wait while it is open.
    function setRefreshRunning(on) {
      refreshRunning = !!on;
      emitState();
    }

    // The session was refreshed: automatic checks may start again (inside a window only).
    function onSessionRefreshed() {
      timedOut = false;
      timeouts = 0;
      deps.emit("db:timeout", { active: false });
      status("Session refreshed ✓ Press Scout now", "success");
      cancelWait();
      ensureLoop();
    }

    function planNextPublic(config, at) {
      return planNext(config, at);
    }

    return {
      start,
      checkNow,
      onPrepareWindow,
      onSettingsChanged,
      setRefreshRunning,
      onSessionRefreshed,
      refresh: emitState,
      planNext: planNextPublic,
      ensureLoop,
      state: () => ({ state, current, next, nextAt, owner, due, armed, windowStartDone }),
      dropOwnership: () => { owner = false; }
    };
  }

  const api = { createScheduler, STATE };
  if (typeof window !== "undefined") window.DB_SCHEDULER_CORE = api;
  if (typeof globalThis !== "undefined") globalThis.DB_SCHEDULER_CORE = api;
})();
