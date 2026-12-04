// J6: the feedback links carry the fields, and the tech info never carries a password or an answer.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const g = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "feedback", "feedback-core.js"), "utf8"))(g);
const F = g.DB_FEEDBACK;

const SECRETS = ["testuser01", "Test@1234", "Acme", "Pune"];

test("the tech info never contains the test password or the security answers", () => {
  const tech = F.techInfo({
    version: "0.3.1", build: "public", browser: "Chrome 130", system: "macOS", theme: "dark",
    recent: ["signed in as testuser01 with Test@1234", "answer Acme", "answer Pune", "mail me at a.person@example.com", "code 123456789"],
    secrets: SECRETS
  });
  for (const s of SECRETS) assert.equal(tech.toLowerCase().includes(s.toLowerCase()), false, `contains ${s}`);
  assert.equal(/@/.test(tech), false, "no email");
  assert.equal(/\b\d{6,}\b/.test(tech), false, "no long number");
  assert.match(tech, /Datebird 0\.3\.1/);
});

test("the Tally link carries the encoded fields", () => {
  const url = F.buildTallyUrl("abc123", { rating: 4, topics: ["Login fill", "Bug"], message: "Fill & check works", tech: "v0.3.1\nChrome" });
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, "https://tally.so/r/abc123");
  assert.equal(u.searchParams.get("rating"), "4");
  assert.equal(u.searchParams.get("topics"), "Login fill, Bug");
  assert.equal(u.searchParams.get("message"), "Fill & check works");
  assert.equal(u.searchParams.get("tech"), "v0.3.1\nChrome");
});

test("the message is cut to 500 characters", () => {
  const url = F.buildTallyUrl("x", { message: "a".repeat(900) });
  assert.equal(new URL(url).searchParams.get("message").length, 500);
});

test("the GitHub link uses the feedback issue form", () => {
  const url = F.buildGithubUrl({ rating: 5, topics: ["Idea"], message: "More alerts" });
  assert.ok(url.startsWith("https://github.com/swift-guy0/datebird/issues/new?template=feedback.yml"));
  assert.match(decodeURIComponent(url), /Rating: 5\/5/);
});

test("the feedback reminder waits 14 days", () => {
  const day = 24 * 3600 * 1000;
  const last = 1000 * day;
  assert.equal(F.shouldAsk(null, 0), true, "never asked");
  assert.equal(F.shouldAsk(last, last + 13 * day), false, "13 days: not yet");
  assert.equal(F.shouldAsk(last, last + 14 * day), true, "14 days: ask again");
});
