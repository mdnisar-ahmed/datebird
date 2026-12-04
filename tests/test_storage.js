const path = require("path").join(__dirname, "..", "shared") + "/";
const mem = {};
globalThis.chrome = { storage: { local: {
  get: async (keys) => { const out = {}; for (const k of keys) if (k in mem) out[k] = mem[k]; return out; },
  set: async (obj) => Object.assign(mem, JSON.parse(JSON.stringify(obj))) } } };
globalThis.window = globalThis;
require(path + "questions.js");
require(path + "defaults.js"); require(path + "storage.js");
const S = globalThis.DB_STORAGE, Q = globalThis.DB_QUESTIONS;
const assert = require("assert");
(async () => {
  const a = await S.saveProfile({ username: "alice", securityQuestions: [] });
  assert.equal(await S.getActiveProfileId(), a.id, "first profile becomes active");
  const b = await S.saveProfile({ username: "bob", securityQuestions: [] });
  assert.equal(await S.getActiveProfileId(), a.id, "second profile does not steal active");
  await S.setActiveProfile(b.id);
  await S.deleteProfile(b.id);
  assert.equal((await S.getActiveProfile()).username, "alice", "deleting active picks next");
  await S.deleteProfile(a.id);
  assert.equal(await S.getActiveProfileId(), null, "none left -> null active");
  assert.equal((await S.getProfiles()).length, 0);
  const c = await S.saveProfile({ username: "carol", securityQuestions: [{question:"What was your first car?", answer:"x"}] });
  const c2 = await S.saveProfile({ id: c.id, username: "carol2", dateRange: null });
  assert.equal(c2.username, "carol2"); assert.equal(c2.createdAt, c.createdAt);
  assert.equal((await S.getProfiles()).length, 1);
  assert.equal(Q.normalizeText("  What was your FIRST car?! "), "what was your first car");
  console.log("storage tests passed");
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
