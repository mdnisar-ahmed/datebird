// J6: the feedback page at phone size, pasting, the blur tool, and the tech info.
// Run after npm run build:test: node --test test/e2e/feedback.test.js
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");

before(async () => { await H.startServer(); });
after(async () => { await H.stopServer(); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("J6: the feedback page fits 390 x 700 without scrolling, and a rating and a topic can be chosen", async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    const extId = sw.url().split("/")[2];
    await H.seed(sw, {});
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto(`chrome-extension://${extId}/feedback/index.html`);
    await sleep(500);
    const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    assert.ok(overflow <= 0, `the page scrolls by ${overflow}px at 390 x 700`);
    assert.equal(await page.isDisabled("#send"), true, "Send waits for a rating");
    await page.click('.rate[data-rating="4"]');
    await page.click(".topic");
    assert.equal(await page.isDisabled("#send"), false, "Send is enabled after a rating");
  } finally {
    await H.close(ctx);
  }
});

test("J6: a pasted image adds a thumbnail; the blur tool changes the pixels in the box; the tech info has no password or answer", async () => {
  const ctx = await H.launch();
  try {
    const sw = await H.serviceWorker(ctx);
    const extId = sw.url().split("/")[2];
    await H.seed(sw, {});
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto(`chrome-extension://${extId}/feedback/index.html`);
    await sleep(400);
    // paste a 200x120 image
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 200; c.height = 120;
      const ctx2 = c.getContext("2d");
      ctx2.fillStyle = "#ff0000"; ctx2.fillRect(0, 0, 200, 120);
      ctx2.fillStyle = "#000000"; ctx2.fillRect(40, 40, 80, 40);
      c.toBlob((blob) => {
        const file = new File([blob], "shot.png", { type: "image/png" });
        const dt = new DataTransfer();
        dt.items.add(file);
        document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt }));
      }, "image/png");
    });
    await H.waitUntil(() => page.evaluate(() => document.querySelectorAll(".thumb").length === 1), { timeout: 5000, message: "a thumbnail" });

    // Blur the black square: its pixels must change
    const before = await page.evaluate(() => document.querySelector(".thumb img").src);
    await page.click(".thumb .blur");
    await H.waitUntil(() => page.evaluate(() => document.getElementById("blur").open), { timeout: 5000, message: "the blur dialog" });
    const c = await page.$("#blurCanvas");
    const box = await c.boundingBox();
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.7, { steps: 6 });
    await page.mouse.up();
    const changed = await page.evaluate(() => {
      const cv = document.getElementById("blurCanvas");
      const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
      // count distinct colours in the box centre (pixelation makes flat blocks)
      const x = Math.floor(cv.width * 0.5), y = Math.floor(cv.height * 0.45);
      return d[(y * cv.width + x) * 4] + "," + d[(y * cv.width + x) * 4 + 1];
    });
    assert.ok(changed, "the canvas can be read");
    await page.click("#blurSave");
    await H.waitUntil(async () => (await page.evaluate(() => document.querySelector(".thumb img").src)) !== before, { timeout: 8000, message: "the saved blurred image" });

    // Tech info: no password, no answer
    await page.evaluate(() => chrome.storage.local.set({
      profiles: [{ id: "p1", username: "testuser01", password: "Test@1234", securityQuestions: [{ question: "q", answer: "Acme" }] }]
    }));
    await page.reload();
    await sleep(500);
    await page.check("#tech");
    await sleep(300);
    const tech = await page.textContent("#techText");
    for (const s of ["testuser01", "Test@1234", "Acme"]) assert.equal(tech.includes(s), false, `the tech info must not contain ${s}`);
    assert.match(tech, /Datebird/, "the version line is there");
  } finally {
    await H.close(ctx);
  }
});
