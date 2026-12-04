// Fails when a commit (or the repo) contains things that must never be published (I4):
//  - a real-looking username, password or security answer next to its key, outside test/ and tests/;
//  - .env files;
//  - profile or history exports.
// Usage:
//   node scripts/check-secrets.mjs --staged   (pre-commit: the files being committed)
//   node scripts/check-secrets.mjs --all      (CI: every tracked file)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const mode = process.argv[2] || "--all";
const git = (args) => execFileSync("git", args, { encoding: "utf8" }).split("\n").filter(Boolean);

const files = mode === "--staged" ? git(["diff", "--cached", "--name-only", "--diff-filter=ACM"]) : git(["ls-files"]);

// Values that are fine to publish: the test account, placeholders, empty values.
const ALLOWED = new Set(["", "testuser01", "Test@1234", "Test Applicant", "password", "answer", "username", "****", "xxxx", "secret-placeholder"]);
const TYPE_WORDS = new Set(["password", "text", "email", "hidden", "number", "date"]);
const KEY_VALUE = /["']?\b(username|password|answer)\b["']?\s*[:=]\s*["'`]([^"'`\n]*)["'`]/i;
const EXEMPT = /^(test\/|tests\/|docs\/|PRIVACY\.md|README\.md|CONTRIBUTING\.md|scripts\/check-secrets\.mjs|\.github\/ISSUE_TEMPLATE\/)/;

const problems = [];
for (const file of files) {
  if (/(^|\/)\.env(\..*)?$/.test(file) && !/\.example$/.test(file)) {
    problems.push(`${file}: environment file (.env) must not be committed`);
    continue;
  }
  if (/(profile|history)[-_]?exports?|export[-_]?(profile|history)/i.test(file)) {
    problems.push(`${file}: looks like a profile or history export`);
    continue;
  }
  if (EXEMPT.test(file) || /\.(png|jpg|jpeg|gif|woff2?|m4a|zip|ico)$/i.test(file)) continue;
  let text;
  try {
    text = mode === "--staged"
      ? execFileSync("git", ["show", `:${file}`], { encoding: "utf8" })
      : readFileSync(file, "utf8");
  } catch (err) {
    continue; // binary or deleted
  }
  text.split("\n").forEach((line, i) => {
    const m = KEY_VALUE.exec(line);
    if (!m) return;
    const value = m[2].trim();
    // Only a value that looks like a credential: one unbroken run of 6+ characters, not a selector or a type name.
    const looksLikeSecret = /^[A-Za-z0-9@#$%^&*!._+-]{6,}$/.test(value) && !/^[#.\[]/.test(value) && !TYPE_WORDS.has(value.toLowerCase());
    if (!looksLikeSecret || ALLOWED.has(value) || value.startsWith("your ") || value.startsWith("e.g.")) return;
    problems.push(`${file}:${i + 1}: ${m[1]} with a value that is not a placeholder`);
  });
}

if (problems.length) {
  console.error("check-secrets: these must be fixed before publishing:");
  for (const p of problems) console.error("  " + p);
  console.error("Use testuser01 / Test@1234 in examples, and never commit .env files or exports.");
  process.exit(1);
}
console.log(`check-secrets: ${files.length} file(s) checked, nothing to block.`);
