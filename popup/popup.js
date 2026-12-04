// Popup logic: profile list, add/edit form with validation, settings.
// Uses DB_STORAGE (shared/storage.js) and DB_QUESTIONS (shared/questions.js).
(function () {
  const LOG = "[Datebird]";
  const S = window.DB_STORAGE;
  const Q = window.DB_QUESTIONS;
  const OTHER = "__other__";

  const $ = (id) => document.getElementById(id);
  const els = {
    listView: $("listView"),
    formView: $("formView"),
    profileList: $("profileList"),
    emptyState: $("emptyState"),
    addBtn: $("addBtn"),
    autoSubmit: $("autoSubmit"),
    form: $("profileForm"),
    formTitle: $("formTitle"),
    profileId: $("profileId"),
    applicantName: $("applicantName"),
    username: $("username"),
    password: $("password"),
    startDate: $("startDate"),
    endDate: $("endDate"),
    deleteBtn: $("deleteBtn"),
    confirmDelete: $("confirmDelete"),
    confirmYes: $("confirmYes"),
    confirmNo: $("confirmNo"),
    cancelBtn: $("cancelBtn"),
    backBtn: $("backBtn"),
    formError: $("formError")
  };

  let editingId = null;

  // ---------- Helpers ----------

  function formatDate(iso, withYear) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    const opts = { month: "short", day: "numeric" };
    if (withYear) opts.year = "numeric";
    return date.toLocaleDateString("en-US", opts);
  }

  // "Nov 17 → Dec 31, 2027"; returns "" when no range is set.
  function formatRange(range) {
    if (!range || (!range.start && !range.end)) return "";
    if (range.start && range.end) {
      return `${formatDate(range.start, false)} → ${formatDate(range.end, true)}`;
    }
    return range.start ? `${formatDate(range.start, true)} →` : `→ ${formatDate(range.end, true)}`;
  }

  function displayName(p) {
    return p.applicantName ? `${p.applicantName} (${p.username})` : p.username;
  }

  // Which part of the list screen is open: the profiles view, or the settings sections.
  let profilesOpen = false;

  function showView(name) {
    els.listView.classList.toggle("hidden", name !== "list");
    els.formView.classList.toggle("hidden", name !== "form");
    // The settings sections belong to the list screen, so hide them while editing.
    $("helpView").classList.toggle("hidden", name !== "list" || profilesOpen);
    $("profilesView").classList.toggle("hidden", name !== "list" || !profilesOpen);
  }

  function setError(key, message) {
    const node = document.querySelector(`[data-error="${key}"]`);
    if (node) node.textContent = message || "";
  }

  function clearErrors() {
    document.querySelectorAll("[data-error]").forEach((n) => (n.textContent = ""));
    document.querySelectorAll(".invalid").forEach((n) => n.classList.remove("invalid"));
    els.formError.classList.add("hidden");
    els.formError.textContent = "";
  }

  function markInvalid(id) {
    const node = $(id);
    if (node) node.classList.add("invalid");
  }

  // ---------- List screen ----------

  async function renderList() {
    const [profiles, activeId] = await Promise.all([S.getProfiles(), S.getActiveProfileId()]);
    els.profileList.textContent = "";
    els.emptyState.classList.toggle("hidden", profiles.length > 0);

    for (const p of profiles) {
      const li = document.createElement("li");
      li.className = "profile-row";
      const avatar = document.createElement("div");
      avatar.className = "db-avatar";
      avatar.textContent = initialsOf(p);
      li.appendChild(avatar);

      const info = document.createElement("div");
      info.className = "profile-info";

      const name = document.createElement("div");
      name.className = "profile-name";
      name.textContent = displayName(p);
      name.title = displayName(p);
      info.appendChild(name);

      const range = formatRange(p.dateRange);
      if (range) {
        const r = document.createElement("div");
        r.className = "profile-range";
        r.textContent = range;
        info.appendChild(r);
      }

      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "link profile-edit";
      edit.textContent = "Edit";
      edit.addEventListener("click", () => openForm(p.id));
      info.appendChild(edit);

      const actions = document.createElement("div");
      actions.className = "profile-actions";
      if (p.id === activeId) {
        const pill = document.createElement("span");
        pill.className = "pill-active";
        pill.textContent = "Active Profile";
        actions.appendChild(pill);
      } else {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn-outline btn-small";
        btn.textContent = "Set Active";
        btn.addEventListener("click", async () => {
          await S.setActiveProfile(p.id);
          console.log(LOG, "Active profile set:", p.username);
          renderList();
        });
        actions.appendChild(btn);
      }

      li.appendChild(info);
      li.appendChild(actions);
      els.profileList.appendChild(li);
    }
    renderFooterProfiles();
  }

  // ---------- Question selects ----------

  function populateQuestionSelect(select) {
    select.textContent = "";
    const placeholder = new Option("Select question", "");
    select.appendChild(placeholder);
    Q.SECURITY_QUESTIONS.forEach((q) => select.appendChild(new Option(q, q)));
    select.appendChild(new Option("Other (type question text)", OTHER));
  }

  function syncCustomInput(i) {
    const select = $("q" + i);
    const custom = $("q" + i + "Custom");
    custom.classList.toggle("hidden", select.value !== OTHER);
  }

  function setQuestion(i, question, answer) {
    const select = $("q" + i);
    const custom = $("q" + i + "Custom");
    const answerInput = $("a" + i);
    populateQuestionSelect(select);
    custom.value = "";
    if (question) {
      const known = Q.SECURITY_QUESTIONS.includes(question);
      if (known) {
        select.value = question;
      } else {
        select.value = OTHER;
        custom.value = question;
      }
    } else {
      select.value = "";
    }
    answerInput.value = answer || "";
    syncCustomInput(i);
  }

  // ---------- Form screen ----------

  async function openForm(id) {
    editingId = id || null;
    clearErrors();
    els.confirmDelete.classList.add("hidden");

    let p = null;
    if (editingId) {
      const profiles = await S.getProfiles();
      p = profiles.find((x) => x.id === editingId) || null;
      if (!p) {
        editingId = null;
      }
    }

    els.formTitle.textContent = p ? "Edit Profile" : "Add Profile";
    els.deleteBtn.classList.toggle("hidden", !p);
    els.profileId.value = p ? p.id : "";
    els.applicantName.value = p ? p.applicantName || "" : "";
    els.username.value = p ? p.username || "" : "";
    els.password.value = p ? p.password || "" : "";
    els.password.type = "password";
    els.startDate.value = p && p.dateRange ? p.dateRange.start || "" : "";
    els.endDate.value = p && p.dateRange ? p.dateRange.end || "" : "";

    const saved = (p && p.securityQuestions) || [];
    for (let i = 1; i <= 3; i++) {
      const entry = saved[i - 1] || {};
      setQuestion(i, entry.question || "", entry.answer || "");
    }
    // Reset visibility of every answer field to hidden text.
    document.querySelectorAll(".input-wrap input").forEach((input) => (input.type = "password"));
    document.querySelectorAll(".toggle").forEach((t) => (t.textContent = "Show"));

    showView("form");
  }

  function readQuestionEntry(i, seen, errors) {
    const select = $("q" + i);
    const custom = $("q" + i + "Custom");
    const answerInput = $("a" + i);
    const question = (select.value === OTHER ? custom.value : select.value).trim();
    const answer = answerInput.value.trim();

    if (answer && !question) {
      errors[`q${i}`] = select.value === OTHER
        ? "Type the question text, or pick one from the list."
        : "Select a question for this answer.";
      markInvalid("q" + i);
      if (select.value === OTHER) markInvalid("q" + i + "Custom");
      return null;
    }
    if (question && !answer) {
      errors[`q${i}`] = "Enter the answer for this question.";
      markInvalid("a" + i);
      return null;
    }
    if (!question) return null;

    const key = Q.normalizeText(question);
    if (seen.has(key)) {
      errors[`q${i}`] = "This question is already used in another slot.";
      markInvalid("q" + i);
      if (select.value === OTHER) markInvalid("q" + i + "Custom");
      return null;
    }
    seen.add(key);
    return { question, answer };
  }

  function validate() {
    const errors = {};
    const username = els.username.value.trim();
    if (!username) {
      errors.username = "Username is required.";
      markInvalid("username");
    }

    const seen = new Set();
    const securityQuestions = [];
    for (let i = 1; i <= 3; i++) {
      const entry = readQuestionEntry(i, seen, errors);
      if (entry) securityQuestions.push(entry);
    }

    const start = els.startDate.value;
    const end = els.endDate.value;
    if (start && end && end < start) {
      errors.dates = "End must be on or after Start.";
      markInvalid("startDate");
      markInvalid("endDate");
    }

    Object.entries(errors).forEach(([k, v]) => setError(k, v));
    if (Object.keys(errors).length) {
      console.warn(LOG, "Validation failed:", Object.keys(errors).join(", "));
      return null;
    }

    return {
      username,
      applicantName: els.applicantName.value.trim(),
      password: els.password.value,
      securityQuestions,
      dateRange: start || end ? { start: start || "", end: end || "" } : null
    };
  }

  async function onSave(event) {
    event.preventDefault();
    clearErrors();
    const data = validate();
    if (!data) return;

    try {
      const input = { ...data };
      if (editingId) input.id = editingId;
      const saved = await S.saveProfile(input);
      console.log(LOG, "Profile saved:", saved.username);
      editingId = null;
      showView("list");
      renderList();
    } catch (err) {
      console.error(LOG, "Save failed:", err);
      els.formError.textContent = "Could not save the profile. Please try again.";
      els.formError.classList.remove("hidden");
    }
  }

  async function onConfirmDelete() {
    if (!editingId) return;
    await S.deleteProfile(editingId);
    console.log(LOG, "Profile deleted:", editingId);
    editingId = null;
    showView("list");
    renderList();
  }

  // ---------- Wiring ----------

  function wireEvents() {
    els.addBtn.addEventListener("click", () => openForm(null));
    els.cancelBtn.addEventListener("click", () => { editingId = null; showView("list"); renderList(); });
    els.backBtn.addEventListener("click", () => { editingId = null; showView("list"); renderList(); });
    els.form.addEventListener("submit", onSave);

    els.deleteBtn.addEventListener("click", () => els.confirmDelete.classList.remove("hidden"));
    els.confirmNo.addEventListener("click", () => els.confirmDelete.classList.add("hidden"));
    els.confirmYes.addEventListener("click", onConfirmDelete);

    for (let i = 1; i <= 3; i++) {
      $("q" + i).addEventListener("change", () => syncCustomInput(i));
    }

    // Show / Hide toggles for password-type fields.
    document.querySelectorAll(".toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = $(btn.dataset.toggle);
        const showing = input.type === "text";
        input.type = showing ? "password" : "text";
        btn.textContent = showing ? "Show" : "Hide";
      });
    });

    wireTabs();
    wireSettings();
    $("addWindowBtn").addEventListener("click", addReleaseWindow);
    wireFooter();
    $("testNotifyBtn").addEventListener("click", testNotification);
    $("histLoc").addEventListener("change", renderHistory);
    $("histResult").addEventListener("change", renderHistory);
    $("exportCsvBtn").addEventListener("click", exportHistoryCsv);
    $("clearHistBtn").addEventListener("click", onClearHistory);
    $("resumeBtn").addEventListener("click", resumeFromPopup);
    document.querySelector('[data-setting="notify.volume"]').addEventListener("input", setVolumeLabel);
    wireVoiceTests();
  }

  // ---------- Voice (I2): ▶ Test buttons and the volume label ----------

  // Sample details for each event, so the test line reads like a real one.
  const VOICE_SAMPLES = {
    datesFound: { loc: "HYD", date: "2027-03-05" },
    noDates: { loc: "HYD" },
    timeout: { open: true }
  };

  function setVoiceVolumeLabel() {
    const slider = document.querySelector('[data-setting="voice.volume"]');
    const label = $("voiceVolumeLabel");
    if (slider && label) label.textContent = slider.value + "%";
  }

  function wireVoiceTests() {
    document.querySelector('[data-setting="voice.volume"]')?.addEventListener("input", setVoiceVolumeLabel);
    document.querySelectorAll("[data-voice-test]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const style = document.querySelector('[data-setting="voice.style"]').value;
        const volume = Number(document.querySelector('[data-setting="voice.volume"]').value);
        btn.disabled = true;
        try {
          await chrome.runtime.sendMessage({
            type: "db:voice-test", event: btn.dataset.voiceTest,
            params: VOICE_SAMPLES[btn.dataset.voiceTest] || {}, style, volume
          });
        } catch (err) {
          console.warn(LOG, "Voice test failed:", err);
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  // ---------- Settings checkboxes ----------

  // Each checkbox has data-setting="<key>". Saving is immediate.
  // A sub-option with data-depends-on is disabled while its parent is off.
  function wireSettings() {
    document.querySelectorAll("[data-setting]").forEach((input) => {
      input.addEventListener("change", async () => {
        const key = input.dataset.setting;
        let value;
        if (input.type === "number" || input.type === "range") {
          // Number inputs are clamped to their min and max, then shown with the saved value.
          value = clampNumber(input.value, Number(input.min), Number(input.max), input.dataset.fallback);
          input.value = value;
        } else if (input.tagName === "SELECT") {
          value = Number(input.value);
        } else {
          value = input.checked;
        }
        queueSave(nestedPatch(key, value));
        console.log(LOG, `${key} =`, value);
        updateDependencies();
      });
    });
  }

  function clampNumber(raw, min, max, fallback) {
    let n = Math.round(Number(raw));
    if (!Number.isFinite(n)) n = Number(fallback);
    return Math.min(max, Math.max(min, n));
  }

  // Popup settings writes are debounced by 500 ms: edits within that time are saved together.
  // Saving is a settings change for the scheduler, which only re-plans. It never starts a check.
  let pendingPatch = null;
  let saveTimer = null;

  function flushSettings() {
    clearTimeout(saveTimer);
    saveTimer = null;
    const patch = pendingPatch;
    pendingPatch = null;
    if (patch) return S.saveSettings(patch).catch((err) => console.error(LOG, "Save failed:", err));
    return Promise.resolve();
  }

  function queueSave(patch) {
    pendingPatch = pendingPatch ? window.DB_DEFAULTS.deepMerge(pendingPatch, patch) : patch;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSettings, 500);
  }

  // Do not lose a pending edit if the popup closes within the 500 ms.
  window.addEventListener("pagehide", flushSettings);

  // data-setting may be a dotted path such as "releaseWindows.checkEverySeconds".
  function nestedPatch(path, value) {
    return path.split(".").reverse().reduce((acc, key) => ({ [key]: acc }), value);
  }

  function valueAt(obj, path) {
    return path.split(".").reduce((o, key) => (o ? o[key] : undefined), obj);
  }

  async function applySettings() {
    const settings = await S.getSettings();
    document.querySelectorAll("[data-setting]").forEach((input) => {
      const value = valueAt(settings, input.dataset.setting);
      if (input.type === "number" || input.type === "range" || input.tagName === "SELECT") input.value = String(value);
      else input.checked = !!value;
    });
    updateDependencies();
  }

  function updateDependencies() {
    document.querySelectorAll("[data-depends-on]").forEach((input) => {
      const parent = document.querySelector(`[data-setting="${input.dataset.dependsOn}"]`);
      const enabled = !!(parent && parent.checked);
      input.disabled = !enabled;
      input.closest(".setting-row").classList.toggle("disabled", !enabled);
    });
    const release = document.querySelector('[data-setting="releaseWindows.enabled"]');
    setReleaseDisabled(!(release && release.checked));
    const master = document.querySelector('[data-setting="masterPause"]');
    $("masterBanner").classList.toggle("hidden", !(master && master.checked));
    const pill = $("statusPill");
    if (pill) {
      const paused = !!(master && master.checked);
      pill.textContent = paused ? "Paused" : "Watching";
      pill.classList.toggle("paused", paused);
    }
  }

  // ---------- Release Window Checks (Advanced tab) ----------

  let releaseDraft = [];

  function minuteLabel(n) {
    return ":" + String(n).padStart(2, "0");
  }

  // Start and duration dropdowns for one row, a helper line, and a delete button.
  function renderReleaseRows() {
    const RELEASE = window.DB_RELEASE;
    const box = $("releaseRows");
    box.textContent = "";
    releaseDraft.forEach((w, index) => {
      const row = document.createElement("div");
      row.className = "release-row";

      const controls = document.createElement("div");
      controls.className = "controls";

      const startLabel = document.createElement("label");
      startLabel.textContent = "Start";
      const start = document.createElement("select");
      start.dataset.field = "start";
      for (let m = 0; m < 60; m++) start.appendChild(new Option(minuteLabel(m), String(m)));
      start.value = String(w.start);

      const durLabel = document.createElement("label");
      durLabel.textContent = "Duration";
      const duration = document.createElement("select");
      duration.dataset.field = "duration";
      for (let d = 1; d <= 10; d++) duration.appendChild(new Option(`${d} min`, String(d)));
      duration.value = String(w.duration);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "delete-btn";
      del.title = "Delete this interval";
      // Red outline trash icon (fixed markup, no user content).
      del.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>';
      del.addEventListener("click", () => {
        releaseDraft.splice(index, 1);
        saveReleaseDraft();
      });

      start.addEventListener("change", () => { w.start = Number(start.value); saveReleaseDraft(); });
      duration.addEventListener("change", () => { w.duration = Number(duration.value); saveReleaseDraft(); });

      controls.append(startLabel, start, durLabel, duration, del);

      const helper = document.createElement("div");
      helper.className = "helper";
      helper.textContent = `Runs from ${RELEASE.startLabel(w)} up to ${RELEASE.endLabel(w)}`;

      row.append(controls, helper);
      box.appendChild(row);
    });
  }

  // Overlap or invalid values give an error string. Null means the set is valid.
  function releaseProblem(windows) {
    const RELEASE = window.DB_RELEASE;
    if (windows.some((w) => !RELEASE.isValidWindow(w))) return "Each interval needs a start and a 1–10 minute duration.";
    const pair = RELEASE.findOverlap(windows);
    if (pair) {
      const a = windows[pair[0]];
      const b = windows[pair[1]];
      return `Intervals can't overlap: ${RELEASE.startLabel(a)}–${RELEASE.endLabel(a)} and ${RELEASE.startLabel(b)}–${RELEASE.endLabel(b)}.`;
    }
    return null;
  }

  // Re-render the draft. Save only when valid. An invalid draft is kept on screen with an error.
  async function saveReleaseDraft() {
    renderReleaseRows();
    const problem = releaseProblem(releaseDraft);
    const errorBox = $("releaseError");
    if (problem) {
      errorBox.textContent = problem;
      errorBox.classList.remove("hidden");
      return;
    }
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
    queueSave({ releaseWindows: { windows: releaseDraft.map((w) => ({ start: w.start, duration: w.duration })) } });
  }

  async function addReleaseWindow() {
    const RELEASE = window.DB_RELEASE;
    // Start at the first minute not already covered, so a new row is usually valid.
    const used = new Set(releaseDraft.flatMap((w) => RELEASE.coveredMinutes(w)));
    let start = 0;
    while (start < 60 && used.has(start)) start++;
    releaseDraft.push({ start: start < 60 ? start : 0, duration: 2 });
    saveReleaseDraft();
  }

  function setReleaseDisabled(disabled) {
    const box = $("releaseRows");
    if (!box) return;
    box.classList.toggle("disabled-group", disabled);
    box.querySelectorAll("select, button").forEach((n) => (n.disabled = disabled));
    $("addWindowBtn").disabled = disabled;
    $("addWindowBtn").classList.toggle("disabled-group", disabled);
  }

  async function loadReleaseWindows() {
    const settings = await S.getSettings();
    releaseDraft = settings.releaseWindows.windows.map((w) => ({ start: w.start, duration: w.duration }));
    renderReleaseRows();
    updateDependencies();
  }


  // ---------- Your Slot History tab (Phase 10) ----------

  let historyAll = [];
  let clearArmed = false;

  // Filters apply to the list. Counts are for today, per location, and ignore the result filter.
  async function renderHistory() {
    historyAll = await S.getHistory();

    const locSel = $("histLoc");
    const keepLoc = locSel.value;
    const codes = [...new Set(historyAll.map((h) => h.loc))].sort();
    locSel.textContent = "";
    locSel.appendChild(new Option("All", ""));
    codes.forEach((c) => locSel.appendChild(new Option(c, c)));
    if (codes.includes(keepLoc)) locSel.value = keepLoc;

    const locFilter = locSel.value;
    const resFilter = $("histResult").value;
    const rows = historyAll
      .filter((h) => (!locFilter || h.loc === locFilter) && (!resFilter || h.result === resFilter))
      .slice()
      .reverse();

    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const today = {};
    historyAll.filter((h) => h.t >= midnight.getTime()).forEach((h) => { today[h.loc] = (today[h.loc] || 0) + 1; });
    const counts = $("histCounts");
    counts.textContent = "";
    const keys = Object.keys(today).sort();
    if (!keys.length) counts.textContent = "No checks today.";
    keys.forEach((c) => {
      const chip = document.createElement("span");
      chip.textContent = `${c} today: ${today[c]}`;
      counts.appendChild(chip);
    });

    const list = $("histList");
    list.textContent = "";
    rows.forEach((h) => {
      const li = document.createElement("li");
      const time = document.createElement("span");
      time.textContent = new Date(h.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      const loc = document.createElement("span");
      loc.textContent = h.loc;
      const res = document.createElement("span");
      res.className = "res " + (h.result === "dates" ? "good" : h.result === "none" ? "" : "bad");
      res.textContent = h.result;
      const dates = document.createElement("div");
      dates.className = "dates";
      const found = h.dates && h.dates.length ? h.dates.join(", ") : "";
      dates.textContent = [found, h.inRange ? `${h.inRange} in your range` : ""].filter(Boolean).join(" · ");
      li.append(time, loc, res, dates);
      list.appendChild(li);
    });
    $("histEmpty").classList.toggle("hidden", historyAll.length > 0);
  }

  // Exports the whole history (not only the filtered rows).
  function exportHistoryCsv() {
    const esc = (v) => `"${String(v === undefined || v === null ? "" : v).replace(/"/g, '""')}"`;
    const lines = [["time", "location", "result", "dates", "in_range", "source"].join(",")];
    historyAll.forEach((h) => {
      lines.push([
        new Date(h.t).toISOString(), h.loc, h.result, (h.dates || []).join(" "), h.inRange || 0, h.source || ""
      ].map(esc).join(","));
    });
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `visa-checks-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Two steps: the first click asks for confirmation, the second clears.
  async function onClearHistory() {
    const btn = $("clearHistBtn");
    if (!clearArmed) {
      clearArmed = true;
      btn.textContent = "Confirm clear";
      setTimeout(() => { clearArmed = false; btn.textContent = "Clear history"; }, 4000);
      return;
    }
    clearArmed = false;
    btn.textContent = "Clear history";
    await S.clearHistory();
    console.log(LOG, "History cleared");
    renderHistory();
  }

  // ---------- Get Notified tab (Phase 8) ----------

  function setVolumeLabel() {
    const slider = document.querySelector('[data-setting="notify.volume"]');
    if (slider) $("volumeLabel").textContent = slider.value + "%";
    setVoiceVolumeLabel();
  }

  // Test: a desktop notification (if on) and a short alarm burst (if on). Runs from the click, so sound is allowed.
  async function testNotification() {
    const settings = await S.getSettings();
    const hints = [];
    if (settings.notify.desktop) {
      chrome.runtime.sendMessage({ type: "db:test-notification" }).catch(() => {});
      hints.push("notification sent");
    }
    if (settings.notify.sound) {
      const handle = window.DB_ALARM.start(settings.notify.volume, () => {
        $("testHint").textContent = "The browser blocked the sound. Click once and try again.";
      });
      setTimeout(() => handle.stop(), 3000);
      hints.push("alarm for 3 seconds");
    }
    $("testHint").textContent = hints.length
      ? "Test: " + hints.join(", ") + "."
      : "Turn on a notification or the alarm first.";
  }

  async function renderPause() {
    const settings = await S.getSettings();
    const paused = !!settings.pause.paused;
    $("pauseBox").classList.toggle("hidden", !paused);
    if (paused) {
      const p = settings.pause;
      const dates = p.dates.join(", ");
      const why = {
        found: `Slot found in ${p.location}` + (dates ? ` (${dates}).` : "."),
        sdh: "The portal failed (SDH). Open the recovery window from the schedule page, then check again.",
        session: "The session was lost. Sign in again, then resume checks."
      }[p.reason] || "Automatic checks are paused.";
      $("pauseText").textContent = `${why} Manual checks still work.`;
    }
  }

  async function resumeFromPopup() {
    await S.saveSettings({ pause: { paused: false, reason: "", location: "", dates: [], at: 0 } });
    console.log(LOG, "Automatic checks resumed");
    renderPause();
  }

  // ---------- Schedule Page tab: location chips ----------

  // Same chips as the schedule page panel, from the fixed location list.
  async function renderScheduleChips() {
    const L = window.DB_LOCATIONS;
    const settings = await S.getSettings();
    const enabled = new Set(settings.locations.enabled);
    const box = $("scheduleChips");
    box.textContent = "";
    for (const loc of L.LOCATIONS) {
      const on = enabled.has(loc.id);
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip" + (on ? " on" : "");
      chip.title = "Toggle this location in rotation";
      chip.textContent = `${on ? "✓" : "○"} ${loc.code}`;
      chip.addEventListener("click", () => toggleScheduleLocation(loc.id));
      box.appendChild(chip);
    }
    const names = L.LOCATIONS.filter((l) => enabled.has(l.id)).map((l) => l.code);
    $("scheduleSummary").textContent = names.length
      ? `In rotation: ${names.join(", ")}`
      : "No locations in rotation. Turn at least one on to check.";
  }

  async function toggleScheduleLocation(id) {
    const settings = await S.getSettings();
    const enabled = new Set(settings.locations.enabled);
    if (enabled.has(id)) enabled.delete(id);
    else enabled.add(id);
    // Keep the list in the order of the location table.
    const ordered = window.DB_LOCATIONS.LOCATIONS.map((l) => l.id).filter((x) => enabled.has(x));
    queueSave({ locations: { enabled: ordered } });
    await flushSettings(); // a chip click is a single action: save now so the chip shows its new state
    renderScheduleChips();
  }

  // ---------- Help tabs ----------

  // Show one tab panel at a time. The active tab gets aria-selected and the
  // "active" class (white with a dark border, see popup.css).
  function selectTab(key) {
    document.querySelectorAll(".tab").forEach((tab) => {
      const on = tab.dataset.tab === key;
      tab.classList.toggle("active", on);
      tab.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("hidden", panel.id !== "panel-" + key);
      if (key === "history" && panel.id === "panel-history") renderHistory();
    });
  }

  function wireTabs() {
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => selectTab(tab.dataset.tab));
    });
  }

  // ---------- Profile footer and profiles view (R4) ----------

  function initialsOf(p) {
    const words = String(p.applicantName || p.username || "?").trim().split(/\s+/).filter(Boolean);
    const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
    return letters.toUpperCase();
  }

  // The footer's profile switcher: the active profile is the one used for sign-in and checks.
  async function renderFooterProfiles() {
    const select = $("footerProfile");
    const profiles = await S.getProfiles();
    const active = await S.getActiveProfileId();
    select.textContent = "";
    if (!profiles.length) {
      select.appendChild(new Option("No profiles yet", ""));
      select.disabled = true;
      return;
    }
    select.disabled = false;
    profiles.forEach((p) => select.appendChild(new Option(displayName(p), p.id)));
    select.value = active || profiles[0].id;
  }

  function setProfilesOpen(open) {
    profilesOpen = open;
    $("profilesView").classList.toggle("hidden", !open);
    $("helpView").classList.toggle("hidden", open);
  }

  function wireFooter() {
    $("footerProfile").addEventListener("change", async (e) => {
      await S.setActiveProfile(e.target.value);
      renderList();
    });
    $("manageProfiles").addEventListener("click", () => setProfilesOpen(true));
    $("closeProfiles").addEventListener("click", () => setProfilesOpen(false));
    $("footerAdd").addEventListener("click", () => openForm(null));
    $("openWelcome").addEventListener("click", openWelcome);
    if (window.DB_CONFIG) $("feedbackLink").href = window.DB_CONFIG.feedbackUrl;
    $("openWelcomeBanner").addEventListener("click", openWelcome);
    $("deleteAllBtn")?.addEventListener("click", deleteAllData);
  }

  async function init() {
    for (let i = 1; i <= 3; i++) populateQuestionSelect($("q" + i));
    wireEvents();
    await applySettings();
    await loadReleaseWindows();
    await renderScheduleChips();
    await renderPause();
    setVolumeLabel();
    showView("list");
    await renderList();
    applyBuildFeatures();
    await renderConsent();
  }

  function openWelcome() {
    chrome.tabs.create({ url: chrome.runtime.getURL("onboarding/onboarding.html") });
  }

  // Shows the banner until the welcome page is accepted.
  async function renderConsent() {
    const c = await window.DB_STORAGE.getConsent();
    $("consentBanner").classList.toggle("hidden", c.accepted);
  }

  async function deleteAllData() {
    if (!confirm("Delete all Datebird data? This removes every profile, setting and history entry from this browser. It cannot be undone.")) return;
    await window.DB_STORAGE.deleteAllData();
    location.reload();
  }

  // Public build (R6): remove the automation tabs and their panels from the screen.
  function applyBuildFeatures() {
    const F = window.DB_FEATURES || { automation: false };
    if (F.automation) return;
    // Alerts stays: it holds the voice settings. Everything personal inside it is removed below.
    for (const key of ["history", "waiting", "schedule", "advanced"]) {
      document.querySelector('.db-rail [data-tab="' + key + '"]')?.remove();
      document.getElementById("panel-" + key)?.remove();
    }
    for (const el of document.querySelectorAll("[data-personal]")) el.remove();
    // Automatic sign-in, security answers and home refresh are personal-build features.
    for (const key of ["fillOnLoad", "autoFillSecurityAnswers", "autoClickSecurityContinue", "stayLoggedIn", "sessionRefreshMinutes"]) {
      document.querySelector('[data-setting="' + key + '"]')?.closest(".setting-row")?.remove();
    }
    for (const h of document.querySelectorAll("h3.section-header")) {
      if (h.textContent.trim() === "Home / Session") { h.nextElementSibling?.remove(); h.remove(); }
    }
    document.querySelector(".db-pausebtn")?.remove();
    document.getElementById("statusPill")?.remove();
    // The Login tab is the only one left, so it is selected.
    document.querySelector('.db-rail [data-tab="login"]')?.classList.add("active");
  }

  init().catch((err) => console.error(LOG, "Popup init failed:", err));
})();
