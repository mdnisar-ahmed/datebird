const path = require("path").join(__dirname, "..", "shared") + "/";
const mem = {};
globalThis.chrome = { storage: { local: {
  get: async (keys) => { const out = {}; for (const k of keys) if (k in mem) out[k] = mem[k]; return out; },
  set: async (obj) => Object.assign(mem, JSON.parse(JSON.stringify(obj))) } } };
globalThis.window = globalThis;
require(path + "defaults.js"); require(path + "storage.js");
const S = globalThis.DB_STORAGE; const assert = require("assert");
(async () => {
  assert.equal((await S.getSettings()).autoClickSignIn, true, "default on");
  mem.settings = { autoClickSignIn: false, futureKey: 1 };
  assert.equal((await S.getSettings()).autoClickSignIn, false, "saved value wins");
  await S.saveSettings({ autoClickSignIn: true });
  assert.equal(mem.settings.autoClickSignIn, true); assert.equal(mem.settings.futureKey, 1, "unrelated keys kept");
  delete mem.settings; assert.equal((await S.getSettings()).autoClickSignIn, true, "missing settings -> defaults");
  console.log("settings tests passed");
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
