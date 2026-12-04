// End-to-end tests (G5): the test build of the extension in Chromium, against the local mock portal.
// Run: npm run test:e2e   (builds dist-test/ first)
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");
const { MOCK, GUID } = H;

before(async () => { await H.startServer(); });
after(async () => { await H.stopServer(); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LONG = { timeout: 300000 };

// A release-window setting that is far away, so nothing runs during a test that doesn't need it.
function farWindow(minutesAhead = 30) {
  const m = (new Date().getMinutes() + minutesAhead) % 60;
  return [{ start: m, duration: 1 }];
}

// ---------- A. Login starts only when Fill Credentials is pressed ----------

test("A. login: nothing is filled or clicked on load; the panel starts the login; security and home complete", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.seed(sw, { releaseWindows: { enabled: false, checkEverySeconds: 30, windows: farWindow() } });

    const page = await H.openPage(ctx, "/login.html");
    await H.waitUntil(() => page.$("#db-host"), { message: "the login panel" });
    await sleep(2000);
    assert.equal(await page.inputValue("#signInName"), "", "username not filled on load");
    assert.equal(await page.inputValue("#password"), "", "password not filled on load");
    assert.equal(new URL(page.url()).pathname, "/login.html", "no navigation on load");

    assert.equal(await H.clickPanel(page, ".db-btn", "db-host"), true, "the panel's Fill Credentials button is pressed");
    await page.waitForURL(/\/en-US\/$/, { timeout: 30000 });

    const toast = await H.waitUntil(async () => {
      const text = await page.evaluate(() => {
        const host = document.getElementById("db-host");
        return host && host.shadowRoot ? [...host.shadowRoot.querySelectorAll(".db-toast")].map((t) => t.textContent).join("|") : "";
      });
      return text.includes("Signed in as") ? text : null;
    }, { timeout: 15000, message: "the sign-in confirmation" });
    assert.match(toast, /Signed in as testuser01/);
  } finally {
    await H.close(ctx);
  }
});

// ---------- B. Manual sign-in: the security page waits for the panel ----------

test("B. manual sign-in: the security page fills nothing by itself; Fill Security Answers works", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.seed(sw, { releaseWindows: { enabled: false, checkEverySeconds: 30, windows: farWindow() } });

    const page = await H.openPage(ctx, "/login.html");
    await H.waitUntil(() => page.$("#db-host"));
    await page.fill("#signInName", "testuser01");
    await page.fill("#password", "Test@1234");
    await page.click("#continue");
    await page.waitForURL(/\/security\.html$/, { timeout: 15000 });

    await H.waitUntil(() => page.$("#db-host"), { message: "the security panel" });
    await sleep(3000);
    assert.equal(await page.inputValue("#kba2_response"), "", "answers not filled by themselves");
    assert.equal(await page.inputValue("#kba3_response"), "", "answers not filled by themselves");
    assert.equal(new URL(page.url()).pathname, "/security.html", "no automatic Continue");

    const title = await page.evaluate(() => document.getElementById("db-host").shadowRoot.querySelector(".db-title").textContent);
    assert.equal(title, "Fill Security Answers");
    assert.equal(await page.evaluate(() => { document.getElementById("db-host").shadowRoot.querySelector(".db-btn").click(); return true; }), true);
    await page.waitForURL(/\/en-US\/$/, { timeout: 30000 });
  } finally {
    await H.close(ctx);
  }
});

// ---------- C. Release Window Checks off: no automatic checks ----------

test("C. release windows off: zero portal slot requests in 60 seconds", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 500, slots: "HYD:2027-03-05" });
    await H.seed(sw, { locations: { enabled: [GUID.HYD] }, releaseWindows: { enabled: false, checkEverySeconds: 30, windows: farWindow(0) } });
    await H.openSchedule(ctx);
    await sleep(60000);
    const { calls } = await H.slotCalls();
    assert.equal(calls.length, 0, "no slot requests with release windows off");
  } finally {
    await H.close(ctx);
  }
});

// ---------- D. Changing settings starts nothing ----------

test("D. changing every setting for 30 seconds starts zero checks", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 300, slots: "HYD:2027-03-05" });
    await H.seed(sw, { locations: { enabled: [GUID.HYD] }, releaseWindows: { enabled: true, checkEverySeconds: 10, windows: farWindow(30) } });
    await H.openSchedule(ctx);
    await sleep(1500);
    await H.patchSettings(sw, { locations: { enabled: [GUID.CHE, GUID.MUM] } });
    await sleep(700);
    await H.patchSettings(sw, { releaseWindows: { checkEverySeconds: 20 } });
    await sleep(700);
    await H.patchSettings(sw, { releaseWindows: { windows: farWindow(40) } });
    await sleep(700);
    await H.patchSettings(sw, { releaseWindows: { enabled: false } });
    await H.patchSettings(sw, { releaseWindows: { enabled: true } });
    await sleep(30000);
    const { calls } = await H.slotCalls();
    assert.equal(calls.length, 0, "no check started by changing settings");
  } finally {
    await H.close(ctx);
  }
});

// ---------- E. CHECK NOW: one location per press, in chip order, one at a time ----------

test("E. three CHECK NOW presses check CHE, HYD, MUM in order; never two at once; each waits for the last", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 1000, slots: "" });
    await H.seed(sw, {
      locations: { enabled: [GUID.CHE, GUID.HYD, GUID.MUM] },
      releaseWindows: { enabled: false, checkEverySeconds: 30, windows: farWindow(0) }
    });
    const page = await H.openSchedule(ctx);

    const chips = await page.evaluate(() => [...document.getElementById("db-schedule-host").shadowRoot.querySelectorAll(".db-chip")].map((c) => c.textContent));
    chips.forEach((c) => assert.match(c, /^[✓○] [A-Z]{3}$/, `chip "${c}" has no parentheses`));

    for (let i = 0; i < 3; i++) {
      await H.waitUntil(async () => !(await H.panelEval(page, (root) => root.querySelector(".db-check").disabled)), { message: "CHECK NOW enabled" });
      assert.equal(await H.clickPanel(page, ".db-check"), true);
      await H.waitUntil(async () => (await H.slotCalls()).calls.filter((c) => c.end).length === i + 1, { timeout: 30000, message: `check ${i + 1} to finish` });
    }
    const { calls, maxInFlight } = await H.slotCalls();
    assert.deepEqual(calls.map((c) => c.code), ["CHE", "HYD", "MUM"], "the chip order");
    assert.equal(maxInFlight, 1, "never more than one check in flight");
    calls.slice(1).forEach((c, i) => assert.ok(c.start >= calls[i].end, "each check starts after the previous response ended"));
  } finally {
    await H.close(ctx);
  }
});

test("E2. three quick CHECK NOW presses start exactly one check", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 1500, slots: "" });
    await H.seed(sw, { locations: { enabled: [GUID.CHE, GUID.HYD] }, releaseWindows: { enabled: false, checkEverySeconds: 30, windows: farWindow(0) } });
    const page = await H.openSchedule(ctx);
    await H.waitUntil(() => H.panelEval(page, (root) => !root.querySelector(".db-check").disabled));
    await page.evaluate(() => {
      const b = document.getElementById("db-schedule-host").shadowRoot.querySelector(".db-check");
      b.click(); b.click(); b.click();
    });
    await sleep(4000);
    const { calls } = await H.slotCalls();
    assert.equal(calls.length, 1, "exactly one check");
  } finally {
    await H.close(ctx);
  }
});

// ---------- F. Window timing: start on time, 14 s apart, none after the end ----------

test("F. release window: first check at the window start (±250 ms), checks ~14 s apart, none after the window ends", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 4000, slots: "" });
    await H.seed(sw, { locations: { enabled: [GUID.HYD] }, releaseWindows: { enabled: false, checkEverySeconds: 10, windows: [] } });
    const page = await H.openSchedule(ctx);

    const { offset, boundary } = H.fiveSecondsBeforeNextMinute();
    await H.setOffset(page, offset);
    await H.patchSettings(sw, { releaseWindows: { enabled: true, checkEverySeconds: 10, windows: [{ start: H.minuteOf(boundary), duration: 1 }] } });

    const realStart = boundary - offset;             // the window start, on the mock's clock
    await H.waitUntil(async () => (await H.slotCalls()).calls.length >= 1, { timeout: 60000, message: "the first window check" });
    await sleep(Math.max(0, realStart + 65000 - Date.now()));
    const { calls } = await H.slotCalls();

    assert.ok(Math.abs(calls[0].start - realStart) <= 250, `first check ${calls[0].start - realStart} ms from the window start`);
    const gaps = calls.slice(1).map((c, i) => c.start - calls[i].start);
    gaps.forEach((g) => assert.ok(g >= 12800 && g <= 15500, `gap ${g} ms is about 14 s (4 s response + 10 s ±10 %)`));
    assert.ok(calls.every((c) => c.start < realStart + 60000), "no check starts at or after the window end");
    assert.ok(calls.length >= 4, `several checks in the window (${calls.length})`);
  } finally {
    await H.close(ctx);
  }
});

// ---------- G. 1015 in a window: nothing in the next window, resume in the one after ----------

test("G. a 1015 skips this window and the next; checks resume at the window after", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 1000, slots: "", error: "1015" });
    await H.seed(sw, { locations: { enabled: [GUID.HYD] }, releaseWindows: { enabled: false, checkEverySeconds: 10, windows: [] } });
    const page = await H.openSchedule(ctx);

    const { offset, boundary } = H.fiveSecondsBeforeNextMinute();
    await H.setOffset(page, offset);
    const windows = [0, 1, 2].map((i) => ({ start: H.minuteOf(boundary + i * 60000), duration: 1 }));
    await H.patchSettings(sw, { releaseWindows: { enabled: true, checkEverySeconds: 10, windows } });

    // Wait until the 1015 response has been sent, then let the portal recover before window 3.
    await H.waitUntil(async () => (await H.slotCalls()).calls.some((c) => c.end), { timeout: 60000, message: "the 1015 response" });
    await H.mockSet({ error: "none" });

    const resumeAt = boundary + 120000;                  // the start of window 3, on the fake clock
    // The back-off is saved when the 1015 response arrives, which is a little after the request starts.
    const settings = await H.waitUntil(async () => {
      const s = await H.readSettings(sw);
      return s.backoff && s.backoff.until ? s : null;
    }, { timeout: 15000, message: "the back-off to be saved" });
    assert.equal(settings.backoff.until, resumeAt, "back-off runs to the start of the window after the next");

    await H.waitUntil(async () => (await H.slotCalls()).calls.length >= 2, { timeout: 180000, message: "the check after the back-off" });
    const { calls } = await H.slotCalls();
    const firstAt = calls[0].start;
    const resumedAt = calls[1].start;
    assert.ok(Math.abs(firstAt - (boundary - offset)) <= 250, "the 1015 check was at window 1");
    const inWindow2 = calls.filter((c) => c.start > firstAt + 1000 && c.start < resumedAt - 1);
    assert.equal(inWindow2.length, 0, "no checks in window 2");
    assert.ok(Math.abs(resumedAt - (resumeAt - offset)) <= 250, `resumed at window 3 (${resumedAt - (resumeAt - offset)} ms off)`);
  } finally {
    await H.close(ctx);
  }
});

// ---------- H. Slot in range: selected and highlighted, never submitted ----------

test("H. a slot in the profile's range is highlighted, pauses automation, and Go to Submit only focuses Submit", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 300, slots: "HYD:2027-03-05" });
    await H.seed(sw, { locations: { enabled: [GUID.HYD] }, releaseWindows: { enabled: false, checkEverySeconds: 30, windows: farWindow(0) } });
    const page = await H.openSchedule(ctx);
    await H.waitUntil(() => H.panelEval(page, (root) => !root.querySelector(".db-check").disabled));
    await H.clickPanel(page, ".db-check");

    await H.waitUntil(async () => (await H.slotCalls()).calls.some((c) => c.end), { timeout: 30000, message: "the check" });
    await H.waitUntil(() => H.panelEval(page, (root) => !root.querySelector(".db-goto").hidden), { timeout: 15000, message: "Go to Submit" });

    const outline = await page.evaluate(() => document.querySelector('[data-date="2027-03-05"]').style.outline);
    assert.ok(outline.length > 0, "the date is highlighted");
    assert.equal(await page.evaluate(() => document.querySelector("#times tbody").children.length), 0, "no time was chosen");
    assert.equal((await H.readSettings(sw)).pause.paused, true, "automation paused");

    await H.clickPanel(page, ".db-goto");
    await sleep(500);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.date), "2027-03-05", "the highlighted date is focused (Submit is disabled until a time is chosen)");
    const all = (await H.mockCalls()).calls;
    assert.equal(all.filter((c) => c.type === "submit").length, 0, "Submit was never clicked by the extension");
    assert.equal(all.filter((c) => c.type === "times").length, 0, "no date or time was clicked by the extension");
  } finally {
    await H.close(ctx);
  }
});

// ---------- I. A slot outside the profile's range is ignored ----------

test("I. a slot outside the profile's date range: nothing is highlighted, nothing is paused, nothing is submitted", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 300, slots: "HYD:2027-04-05" });
    await H.seed(sw, { locations: { enabled: [GUID.HYD] }, releaseWindows: { enabled: false, checkEverySeconds: 30, windows: farWindow(0) } });
    const page = await H.openSchedule(ctx);
    await H.waitUntil(() => H.panelEval(page, (root) => !root.querySelector(".db-check").disabled));
    await H.clickPanel(page, ".db-check");

    await H.waitUntil(async () => (await H.slotCalls()).calls.some((c) => c.end), { timeout: 30000, message: "the check" });
    await H.waitUntil(() => H.panelEval(page, (root) => /outside your range/.test(root.querySelector(".db-status").textContent)), { timeout: 15000 });

    const highlighted = await page.evaluate(() => [...document.querySelectorAll("[data-date]")].filter((a) => a.style.outline).length);
    assert.equal(highlighted, 0, "nothing highlighted");
    assert.notEqual(((await H.readSettings(sw)).pause || {}).paused, true, "not paused");
    const all = (await H.mockCalls()).calls;
    assert.equal(all.filter((c) => c.type === "submit" || c.type === "times").length, 0, "no date clicked, no Submit");
  } finally {
    await H.close(ctx);
  }
});

// ---------- H. Timeout: the recovery window (Part H) ----------

// Opens the schedule page, starts a check that times out (the portal takes 30 s, the timeout is 20 s).
async function timeoutOnSchedule(ctx, sw) {
  await H.mockReset();
  await H.mockSet({ latencyMs: 30000, slots: "", error: "none" });
  await H.seed(sw, { locations: { enabled: [GUID.HYD] }, releaseWindows: { enabled: false, checkEverySeconds: 30, windows: farWindow(0) } });
  const page = await H.openSchedule(ctx);
  await H.waitUntil(() => H.panelEval(page, (root) => !root.querySelector(".db-check").disabled));
  await H.clickPanel(page, ".db-check");
  await H.waitUntil(() => H.panelEval(page, (root) => !root.querySelector(".db-timeout").hidden), { timeout: 60000, message: "the timeout box" });
  return page;
}

test("H1. a timeout shows the amber box with Open recovery window and Retry; nothing retries by itself", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    const page = await timeoutOnSchedule(ctx, sw);
    const box = await H.panelEval(page, (root) => ({
      title: root.querySelector(".db-timeout strong").textContent,
      text: root.querySelector(".db-timeout-text").textContent,
      open: root.querySelector(".db-timeout-open").textContent,
      retry: root.querySelector(".db-timeout-retry").textContent
    }));
    assert.equal(box.title, "Portal not responding (timeout)");
    assert.match(box.text, /Session may have expired/);
    assert.equal(box.open, "Open recovery window");
    assert.equal(box.retry, "Retry");
    await sleep(25000);
    assert.equal((await H.slotCalls()).calls.length, 1, "no automatic retry after the timeout");
  } finally {
    await H.close(ctx);
  }
});

test("H2. Open recovery window: the window reaches home, closes itself, and the schedule tab reloads once with 'Session refreshed'", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    const page = await timeoutOnSchedule(ctx, sw);
    let reloads = 0;
    page.on("framenavigated", (f) => { if (f === page.mainFrame()) reloads++; });
    const before = (await H.slotCalls()).calls.length;
    await H.mockSet({ latencyMs: 0 });
    const popupEvent = ctx.waitForEvent("page", { timeout: 15000 });
    await H.clickPanel(page, ".db-timeout-open", "db-schedule-host");
    const popup = await popupEvent;
    await popup.waitForURL(/\/en-US\/$/, { timeout: 30000 });
    await popup.waitForEvent("close", { timeout: 30000 });
    await H.waitUntil(() => H.panelText(page, ".db-status").then((t) => /Session refreshed/.test(t)), { timeout: 30000, message: "Session refreshed" });
    assert.equal(reloads, 1, "the schedule tab reloaded once");
    assert.equal((await H.slotCalls()).calls.length, before, "no slot requests during or right after recovery");
  } finally {
    await H.close(ctx);
  }
});

test("H3. session expired: the recovery window signs in by itself (login, security, home) and closes; the schedule tab is not auto-filled", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    const page = await timeoutOnSchedule(ctx, sw);
    await H.mockSet({ latencyMs: 0, session: "expired" });
    const popupEvent = ctx.waitForEvent("page", { timeout: 15000 });
    await H.clickPanel(page, ".db-timeout-open", "db-schedule-host");
    const popup = await popupEvent;
    await popup.waitForEvent("close", { timeout: 90000 });
    await H.waitUntil(() => H.panelText(page, ".db-status").then((t) => /Session refreshed/.test(t)), { timeout: 30000, message: "Session refreshed" });
    assert.equal(new URL(page.url()).pathname, "/schedule.html", "the schedule tab was not sent to login");
    const cookies = await ctx.cookies(MOCK);
    assert.ok(cookies.some((c) => c.name === "db_login"), "the security step was passed inside the recovery window");
  } finally {
    await H.close(ctx);
  }
});

test("H4. two quick presses of Open recovery window open only one window", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    const page = await timeoutOnSchedule(ctx, sw);
    await H.mockSet({ latencyMs: 0 });
    const pagesBefore = ctx.pages().length;
    await page.evaluate(() => {
      const b = document.getElementById("db-schedule-host").shadowRoot.querySelector(".db-timeout-open");
      b.click(); b.click();
    });
    await sleep(1500);
    assert.equal(ctx.pages().length - pagesBefore, 1, "exactly one recovery window");
  } finally {
    await H.close(ctx);
  }
});

test("H5. no slot requests while recovery is in progress, and none right after it outside a release window", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    const page = await timeoutOnSchedule(ctx, sw);
    await H.mockSet({ latencyMs: 0, session: "expired" });
    const before = (await H.slotCalls()).calls.length;
    const popupEvent = ctx.waitForEvent("page", { timeout: 15000 });
    await H.clickPanel(page, ".db-timeout-open", "db-schedule-host");
    const popup = await popupEvent;
    await popup.waitForEvent("close", { timeout: 90000 });
    await sleep(5000);
    assert.equal((await H.slotCalls()).calls.length, before, "no slot requests during or after recovery");
  } finally {
    await H.close(ctx);
  }
});

// ---------- I. Part I: timeout-only recovery, human checks, announcements ----------

async function sessionState(sw) {
  return sw.evaluate(async () => (await chrome.storage.session.get("dbSession")).dbSession || {});
}
async function voiceLog(sw) {
  return sw.evaluate(async () => (await chrome.storage.session.get("voiceLog")).voiceLog || []);
}

test("I-A. recovery opens by itself only after the set number of timeouts (2 here), and never for anything else", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 30000, slots: "", error: "none" });
    await H.seed(sw, {
      locations: { enabled: [GUID.HYD] },
      releaseWindows: { enabled: false, checkEverySeconds: 30, windows: farWindow(0) },
      recovery: { autoOpenOnTimeout: true, timeoutsBeforeOpen: 2 }
    });
    const page = await H.openSchedule(ctx);
    await H.waitUntil(() => H.panelEval(page, (root) => !root.querySelector(".db-check").disabled));
    await H.clickPanel(page, ".db-check");
    await H.waitUntil(() => H.panelEval(page, (root) => !root.querySelector(".db-timeout").hidden), { timeout: 60000, message: "first timeout" });
    await sleep(3000);
    assert.ok(!(await sessionState(sw)).recovery, "one timeout: no window opens by itself");
    await H.clickPanel(page, ".db-timeout-retry");
    await H.waitUntil(async () => { const s = await sessionState(sw); return !!(s.recovery || s.lastAutoRecoveryAt); }, { timeout: 60000, message: "the automatic recovery window after the 2nd timeout" });
    const log = await voiceLog(sw);
    assert.ok(log.some((e) => e.event === "timeout"), "the timeout is announced");
  } finally {
    await H.mockSet({ latencyMs: 0 });
    await H.close(ctx);
  }
});

test("I-B. session expired: no recovery window opens by itself; the panel shows the button and the session is announced", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 0, slots: "", error: "session" });
    await H.seed(sw, { locations: { enabled: [GUID.HYD] }, releaseWindows: { enabled: false, checkEverySeconds: 30, windows: farWindow(0) } });
    const page = await H.openSchedule(ctx);
    await H.waitUntil(() => H.panelEval(page, (root) => !root.querySelector(".db-check").disabled));
    await H.clickPanel(page, ".db-check");
    await H.waitUntil(async () => (await H.readSettings(sw)).pause?.reason === "session", { timeout: 30000, message: "session pause" });
    await sleep(5000);
    assert.ok(!(await sessionState(sw)).recovery, "no recovery window opened by itself");
    const shown = await H.panelEval(page, (root) => {
      const b = root.querySelector(".db-recovery");
      return !!b && !b.hidden;
    });
    assert.equal(shown, true, "the panel shows the Open recovery window button");
    assert.ok((await voiceLog(sw)).some((e) => e.event === "sessionLost"), "the session loss is announced");
  } finally {
    await H.mockSet({ error: "none" });
    await H.close(ctx);
  }
});

test("I-C. a human check: nothing is requested while it shows, no window opens, nothing clicks it; clearing it does not start checks outside a window", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.mockSet({ latencyMs: 0, slots: "" });
    await H.seed(sw, {
      locations: { enabled: [GUID.HYD] },
      releaseWindows: { enabled: true, checkEverySeconds: 10, windows: farWindow(0) },
      recovery: { autoOpenOnTimeout: true, timeoutsBeforeOpen: 1 }
    });
    const page = await H.openSchedule(ctx);
    await H.waitUntil(() => H.panelEval(page, (root) => !root.querySelector(".db-check").disabled));
    await H.mockSet({ challenge: "on" });
    await H.waitUntil(() => page.evaluate(() => !!document.getElementById("cf-overlay")), { timeout: 15000, message: "the challenge overlay" });
    await H.waitUntil(() => H.panelText(page, ".db-sched").then((t) => /human check/i.test(t)), { timeout: 15000, message: "the panel says a human check is showing" });
    const before = (await H.slotCalls()).calls.length;
    await H.clickPanel(page, ".db-check");
    await sleep(20000);
    assert.equal((await H.slotCalls()).calls.length, before, "no slot requests while the human check shows");
    assert.ok(!(await sessionState(sw)).recovery, "no recovery window for a human check");
    const clicks = (await H.mockCalls()).calls.filter((c) => c.type === "challengeClick");
    assert.equal(clicks.length, 0, "the extension never clicked the human check");
    assert.ok((await voiceLog(sw)).some((e) => e.event === "humanCheck"), "the human check is announced");

    // The user completes the check (the test plays the user). Automatic checks stay stopped outside a window.
    await H.patchSettings(sw, { releaseWindows: { enabled: false } });
    await page.click("#cf-box");
    await H.waitUntil(() => H.panelText(page, ".db-status").then((t) => /Thanks/.test(t)), { timeout: 15000, message: "Thanks message" });
    const afterClear = (await H.slotCalls()).calls.length;
    await sleep(8000);
    assert.equal((await H.slotCalls()).calls.length, afterClear, "nothing runs by itself after the check clears");
    await H.clickPanel(page, ".db-check");
    await H.waitUntil(async () => (await H.slotCalls()).calls.length === afterClear + 1, { timeout: 20000, message: "one check after Check Now" });
  } finally {
    await H.mockSet({ challenge: "off" });
    await H.close(ctx);
  }
});

test("I-D. voice queue: two 'dates found' announcements within 10 seconds play once; after 10 seconds, the next one plays", LONG, async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.seed(sw, {});
    const extId = sw.url().split("/")[2];
    const ext = await ctx.newPage();
    await ext.goto(`chrome-extension://${extId}/popup/popup.html`);
    const send = () => ext.evaluate(() => chrome.runtime.sendMessage({ type: "db:voice", event: "datesFound", params: { loc: "HYD", date: "2027-03-05" } }));
    await sw.evaluate(() => chrome.storage.session.remove("voiceLog"));
    await send();
    await send();
    await sleep(6000);
    const once = (await voiceLog(sw)).filter((e) => e.event === "datesFound" && !e.test).length;
    assert.equal(once, 1, "the duplicate within 10 seconds is dropped");
    await sleep(6000);
    await send();
    await sleep(2000);
    const later = (await voiceLog(sw)).filter((e) => e.event === "datesFound" && !e.test).length;
    assert.equal(later, 2, "after 10 seconds the next announcement plays");
  } finally {
    await H.close(ctx);
  }
});
