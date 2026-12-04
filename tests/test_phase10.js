const path = require("path").join(__dirname, "..", "shared") + "/";
const mem = {};
globalThis.chrome = { storage: { local: {
  get: async (keys) => { const out = {}; for (const k of keys) if (k in mem) out[k] = mem[k]; return out; },
  set: async (obj) => Object.assign(mem, JSON.parse(JSON.stringify(obj))) } } };
globalThis.window = globalThis;
require(path + "defaults.js"); require(path + "storage.js");
const S = globalThis.DB_STORAGE; const assert = require("assert");
(async () => {
  for (let i = 0; i < 510; i++) await S.addHistory({ t: i, loc: "HYD", result: "none", dates: [], inRange: 0, source: "manual" });
  const h = await S.getHistory();
  assert.equal(h.length, 500, "keeps the last 500");
  assert.equal(h[0].t, 10, "oldest dropped");
  assert.equal(h[499].t, 509, "newest kept");
  await S.clearHistory();
  assert.equal((await S.getHistory()).length, 0);
  console.log("phase 10 history tests passed");
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
