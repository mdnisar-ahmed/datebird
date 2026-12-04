// Liquid glass on the portal page: the blur is on, the fill is light, and nothing in between blocks the blur.
// The see-through proof: the pixels inside the drawer change when the calendar behind it is hidden.
// Run after npm run build:test: node --test test/e2e/glass.test.js
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");
const { MOCK, GUID } = H;

before(async () => { await H.startServer(); });
after(async () => { await H.stopServer(); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Checks one glass element, inside its shadow root, against the rules.
async function glassReport(page, hostSel, sel) {
  return page.evaluate(([hs, s]) => {
    const host = document.querySelector(hs);
    const el = host.shadowRoot.querySelector(s);
    if (!el) return { missing: true };
    const cs = getComputedStyle(el);
    const alpha = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return 1; const p = m[1].split(",").map((x) => parseFloat(x)); return p.length === 4 ? p[3] : 1; };
    const blockers = [];
    for (let n = el.parentElement; n && n !== host.shadowRoot; n = n.parentElement) {
      const c = getComputedStyle(n);
      if (c.opacity !== "1") blockers.push(`opacity ${c.opacity} on ${n.className || n.tagName}`);
      if (c.filter !== "none") blockers.push(`filter on ${n.className || n.tagName}`);
      if (c.mask !== "none" && c.maskImage !== "none") blockers.push(`mask on ${n.className || n.tagName}`);
      if (c.clipPath !== "none") blockers.push(`clip-path on ${n.className || n.tagName}`);
      if (c.mixBlendMode !== "normal") blockers.push(`mix-blend-mode on ${n.className || n.tagName}`);
      if (c.backdropFilter !== "none") blockers.push(`backdrop-filter on ancestor ${n.className || n.tagName}`);
    }
    return {
      backdrop: cs.backdropFilter || cs.webkitBackdropFilter || "none",
      alpha: alpha(cs.backgroundColor),
      blockers
    };
  }, [hostSel, sel]);
}

for (const theme of ["light", "dark"]) {
  test(`glass ${theme}: the pill, the drawer card and the chips are see-through (blur on, light fill, no blocking ancestor)`, async () => {
    const ctx = await H.launch();
    try {
      const sw = await H.serviceWorker(ctx);
      await H.mockReset();
      await H.seed(sw, { appearance: { theme }, locations: { enabled: [GUID.HYD, GUID.CHE] }, schedulePanel: { collapsed: false, position: { edge: "right", bottom: 24 } } });
      const page = await H.openSchedule(ctx);
      await page.setViewportSize({ width: 1440, height: 900 });
      await sleep(500);
      // The glass card is the backdrop. Chips and the Check button are tints inside it (no blur of their own),
      // so only the card is checked for the blur and the rules; the chips must just be transparent-ish.
      const card = await glassReport(page, "#db-schedule-host", ".db-card");
      assert.match(card.backdrop, /blur/, "the card has a blur");
      // Light: Liquid glass (fill ≤ 0.3). Dark: Frosted by default (fill 0.75, blur 18 px).
      const maxAlpha = theme === "dark" ? 0.8 : 0.3;
      assert.ok(card.alpha <= maxAlpha, `the card's fill alpha ${card.alpha} ≤ ${maxAlpha}`);
      assert.deepEqual(card.blockers, [], "nothing blocks the card's blur");
      const chip = await glassReport(page, "#db-schedule-host", ".db-chip:not(.on)");
      assert.ok(!chip.missing && chip.alpha <= 0.3, `an unselected chip is a light tint (${chip.alpha})`);
    } finally {
      await H.close(ctx);
    }
  });

  test(`glass ${theme}: the login pill is see-through`, async () => {
    const ctx = await H.launch();
    try {
      const sw = await H.serviceWorker(ctx);
      await H.seed(sw, { appearance: { theme }, showLoginButton: true });
      const page = await ctx.newPage();
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${MOCK}/login.html`);
      await page.waitForSelector("#db-host", { state: "attached", timeout: 15000 });
      await page.waitForFunction(() => { const h = document.getElementById("db-host"); return h && h.shadowRoot && h.shadowRoot.querySelector(".db-btn"); }, null, { timeout: 15000 });
      await sleep(300);
      const r = await glassReport(page, "#db-host", ".db-btn");
      assert.match(r.backdrop, /blur/, "the pill has a blur");
      const pillMax = theme === "dark" ? 0.8 : 0.3;
      assert.ok(r.alpha <= pillMax, `the pill's fill alpha ${r.alpha} ≤ ${pillMax}`);
      assert.deepEqual(r.blockers, [], "nothing blocks the pill's blur");
    } finally {
      await H.close(ctx);
    }
  });
}

test("see-through proof: the drawer's pixels change when the calendar behind it is hidden", async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    await H.mockReset();
    await H.seed(sw, { appearance: { theme: "light" }, locations: { enabled: [GUID.HYD] }, schedulePanel: { collapsed: false, position: { edge: "right", bottom: 24 } } });
    const page = await H.openSchedule(ctx);
    await page.setViewportSize({ width: 1440, height: 900 });
    await sleep(500);
    // the drawer's box, and a box over the calendar where the drawer sits
    const box = await page.evaluate(() => {
      const r = document.getElementById("db-schedule-host").shadowRoot.querySelector(".db-card").getBoundingClientRect();
      return { x: Math.max(0, r.left + 10), y: Math.max(0, r.top + 40), width: Math.min(r.width - 20, window.innerWidth - r.left - 10), height: 60 };
    });
    const withCalendar = await page.screenshot({ clip: box });
    await page.evaluate(() => { document.getElementById("datepicker").style.visibility = "hidden"; document.body.style.background = "#1b1b2f"; });
    await sleep(200);
    const withoutCalendar = await page.screenshot({ clip: box });
    assert.ok(!withCalendar.equals(withoutCalendar), "the glass shows what is behind it: the pixels differ");
  } finally {
    await H.close(ctx);
  }
});
