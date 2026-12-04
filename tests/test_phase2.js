const path = require("path").join(__dirname, "..", "shared") + "/";
const mem = {};
globalThis.chrome = { storage: { local: {
  get: async (keys) => { const out = {}; for (const k of keys) if (k in mem) out[k] = mem[k]; return out; },
  set: async (obj) => Object.assign(mem, JSON.parse(JSON.stringify(obj))) } } };
globalThis.window = globalThis;
require(path + "defaults.js"); require(path + "storage.js");
const S = globalThis.DB_STORAGE; const assert = require("assert");
(async () => {
  let s = await S.getSettings();
  assert.equal(s.fillOnLoad, false, "fill on load is off by default"); assert.equal(s.showLoginButton, true); assert.equal(s.voice.events.loginReady, true, "login page announcement is on by default (I2)");
  assert.equal(s.autoSubmit, undefined);
  // old install where the user turned auto-submit off
  mem.settings = { autoSubmit: false };
  s = await S.getSettings();
  assert.equal(s.autoClickSignIn, false); assert.equal(s.autoClickSecurityContinue, false);
  assert.equal(s.showLoginButton, true, "other defaults untouched");
  // old install with auto-submit on: defaults stay on
  mem.settings = { autoSubmit: true };
  assert.equal((await S.getSettings()).autoClickSignIn, true);
  // saving a checkbox keeps the rest
  await S.saveSettings({ voice: { events: { loginReady: true } } });
  s = await S.getSettings();
  assert.equal(s.voice.events.loginReady, true); assert.equal(s.autoClickSignIn, true);
  assert.equal("autoSubmit" in mem.settings, false, "legacy key removed on save");
  // Part F: retired page-load keys are removed on read.
  mem.settings = { autoFillCredentials: true, autoClickSignInRecoveryOnly: true, autoSubmit: true };
  s = await S.getSettings();
  assert.equal("autoFillCredentials" in s, false); assert.equal("autoClickSignInRecoveryOnly" in s, false);
  console.log("phase 2 settings tests passed");
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
