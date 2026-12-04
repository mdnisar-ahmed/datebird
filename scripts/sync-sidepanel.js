// Writes sidepanel/index.html from popup/popup.html (J1). The side panel shows the same screens as the
// popup, so the markup has one source. Run by the builds and checked by tests/build.test.js.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

function sidepanelHtml() {
  const popup = fs.readFileSync(path.join(ROOT, "popup", "popup.html"), "utf8");
  const out = popup
    .replace('<html lang="en">', '<html lang="en" class="sidepanel">')
    .replace('<link rel="stylesheet" href="popup.css">', '<link rel="stylesheet" href="../popup/popup.css">\n  <link rel="stylesheet" href="sidepanel.css">')
    .replace('<script src="popup.js"></script>', '<script src="../popup/popup.js"></script>');
  if (out === popup || !out.includes("sidepanel.css") || !out.includes('../popup/popup.js')) {
    throw new Error("popup/popup.html changed in a way the side panel sync does not expect");
  }
  return "<!-- Generated from popup/popup.html by scripts/sync-sidepanel.js. Edit the popup, not this file. -->\n" + out;
}

function write() {
  const file = path.join(ROOT, "sidepanel", "index.html");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, sidepanelHtml());
  return file;
}

module.exports = { sidepanelHtml, write };

if (require.main === module) console.log("sidepanel/index.html written:", write());
