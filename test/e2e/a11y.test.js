// J2: colour contrast with axe (color-contrast rule) on the side panel, the drawer and the welcome page,
// in light and dark. Any violation fails the run.
// Run: node --test test/e2e/a11y.test.js   (after npm run build:test)
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { AxeBuilder } = require("@axe-core/playwright");
const H = require("./harness.js");
const { MOCK, GUID } = H;

before(async () => { await H.startServer(); });
after(async () => { await H.stopServer(); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// scope: the part that is Datebird's (the drawer, or the whole extension page). The portal's own pages are not ours.
async function contrastViolations(page, scope) {
  let builder = new AxeBuilder({ page }).withRules(["color-contrast"]);
  if (scope) builder = builder.include(scope);
  const results = await builder.analyze();
  return results.violations.map((v) => `${v.id}: ${v.nodes.length} node(s) — ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join("; ")}`);
}

for (const theme of ["light", "dark"]) {
  test(`J2 axe ${theme}: the side panel has no contrast violations`, async () => {
    const ctx = await H.launch();
    try {
      const sw = await H.serviceWorker(ctx);
      const extId = sw.url().split("/")[2];
      await H.seed(sw, { appearance: { theme }, locations: { enabled: [GUID.HYD] } });
      const page = await ctx.newPage();
      await page.setViewportSize({ width: 400, height: 860 });
      await page.goto(`chrome-extension://${extId}/sidepanel/index.html`);
      await sleep(600);
      const v = await contrastViolations(page);
      assert.deepEqual(v, [], "contrast violations in the side panel");
    } finally {
      await H.close(ctx);
    }
  });

  test(`J2 axe ${theme}: the drawer on the schedule page has no contrast violations`, async () => {
    const ctx = await H.launch();
    try {
      const sw = await H.serviceWorker(ctx);
      await H.mockReset();
      await H.seed(sw, { appearance: { theme }, locations: { enabled: [GUID.HYD, GUID.CHE] }, schedulePanel: { collapsed: false, position: { edge: "right", bottom: 24 } } });
      const page = await H.openSchedule(ctx);
      await page.setViewportSize({ width: 1440, height: 900 });
      await sleep(600);
      const v = await contrastViolations(page, "#db-schedule-host");
      assert.deepEqual(v, [], "contrast violations in the drawer");
    } finally {
      await H.close(ctx);
    }
  });

  test(`J2 axe ${theme}: the welcome page has no contrast violations`, async () => {
    const ctx = await H.launch();
    try {
      const sw = await H.serviceWorker(ctx);
      const extId = sw.url().split("/")[2];
      await H.seed(sw, { appearance: { theme } });
      const page = await ctx.newPage();
      await page.setViewportSize({ width: 900, height: 1000 });
      await page.goto(`chrome-extension://${extId}/onboarding/onboarding.html`);
      await sleep(600);
      const v = await contrastViolations(page);
      assert.deepEqual(v, [], "contrast violations on the welcome page");
    } finally {
      await H.close(ctx);
    }
  });
}
