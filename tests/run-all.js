// Runs every test file in this folder and reports the result.
// Usage: node tests/run-all.js
const { execFileSync } = require("child_process");
const path = require("path");
const fs = require("fs");

const dir = __dirname;
const files = fs.readdirSync(dir).filter((f) => f.startsWith("test_") && f.endsWith(".js")).sort();
let failed = 0;
for (const file of files) {
  try {
    const out = execFileSync(process.execPath, [path.join(dir, file)], { encoding: "utf8" });
    process.stdout.write(out);
  } catch (err) {
    failed++;
    process.stdout.write(`FAILED: ${file}\n${err.stdout || ""}${err.stderr || ""}`);
  }
}
console.log(failed ? `${failed} test file(s) failed` : `All ${files.length} test files passed`);
process.exit(failed ? 1 : 0);
