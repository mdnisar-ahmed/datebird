// J2: every text/background pair meets WCAG AA. Body text 4.5:1; large text and icons 3:1.
const { test } = require("node:test");
const assert = require("node:assert/strict");

function lum(hex) {
  const c = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.substr(i, 2), 16) / 255);
  const f = (v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Dark palette (shared/theme.css, the dark blocks)
const DARK = { dark: true, text: "#F5F2EA", muted: "#C3BDD6", link: "#A5B4FC", good: "#86EFAC", warn: "#FCD34D", bad: "#FCA5A5",
  accent: "#FBBF24", onAccent: "#1E1B4B", paper: "#0E0D18", card: "#1B1930" };
// Light palette (shared/theme.css, the root block)
const LIGHT = { text: "#1E1B4B", muted: "#6B6577", link: "#312E81", good: "#15803D", warn: "#B45309", bad: "#B91C1C",
  accent: "#F59E0B", onAccent: "#1E1B4B", paper: "#FBF8F3", card: "#FFFFFF" };

const BODY = 4.5, LARGE = 3;
const pairs = (p) => [
  // [name, text colour, background, minimum]
  ["text on page", p.text, p.paper, BODY],
  ["text on card", p.text, p.card, BODY],
  ["muted on page", p.muted, p.paper, BODY],
  ["muted on card", p.muted, p.card, BODY],
  ["link on page", p.link, p.paper, BODY],
  ["link on card", p.link, p.card, BODY],
  ["good on card", p.good, p.card, BODY],
  ["warn on card", p.warn, p.card, BODY],
  ["bad on card", p.bad, p.card, BODY],
  ["on-accent text on saffron", p.onAccent, p.accent, BODY],
  // Saffron is only an icon colour in the dark theme (the light theme uses it as a fill, never as text or an icon).
  ...(p.dark ? [["saffron icon on page", p.accent, p.paper, LARGE], ["saffron icon on card", p.accent, p.card, LARGE]] : [])
];

for (const [label, palette] of [["light", LIGHT], ["dark", DARK]]) {
  for (const [name, fg, bg, min] of pairs(palette)) {
    const r = ratio(fg, bg);
    test(`${label}: ${name} ${r.toFixed(2)}:1 ≥ ${min}:1`, () => {
      assert.ok(r >= min, `${name} is ${r.toFixed(2)}:1, needs ${min}:1`);
    });
  }
}
