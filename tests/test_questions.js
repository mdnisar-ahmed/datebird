// I1: the 15 security questions match the portal text, whatever the apostrophe style or spacing.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const src = fs.readFileSync(path.join(__dirname, "..", "shared", "questions.js"), "utf8");
const sandbox = { window: undefined, globalThis: {} };
new Function("window", "globalThis", src)(undefined, sandbox.globalThis);
const Q = sandbox.globalThis.DB_QUESTIONS;
const pool = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "test", "mock-portal", "security-pool.json"), "utf8"));

assert.equal(Q.SECURITY_QUESTIONS.length, 15, "15 questions");
assert.deepEqual(Q.SECURITY_QUESTIONS, pool.map((p) => p.question), "the list matches the mock portal pool, in order");

for (const q of Q.SECURITY_QUESTIONS) {
  const straight = q;
  const curly = q.replace(/'/g, "’");
  const spaced = "  " + q.replace(/ /g, "   ") + "  ";
  const key = Q.normalizeText(straight);
  assert.equal(Q.normalizeText(curly), key, `curly apostrophe matches: ${q}`);
  assert.equal(Q.normalizeText(spaced), key, `extra spaces match: ${q}`);
  assert.equal(Q.normalizeText(q.toUpperCase()), key, `case does not matter: ${q}`);
}
assert.equal(Q.normalizeText("didn’t"), Q.normalizeText("didn't"));
console.log("questions tests passed");
