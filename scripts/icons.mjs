// Generates the extension icons and the store icon from assets/logo.svg.
// Run: npm run icons
import sharp from "sharp";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "assets", "logo.svg");
const SIZES = [16, 32, 48, 128];

const svg = await readFile(SOURCE);
await mkdir(path.join(ROOT, "icons"), { recursive: true });
await mkdir(path.join(ROOT, "store"), { recursive: true });

// density 384 renders the SVG sharply at every size.
for (const size of SIZES) {
  const out = path.join(ROOT, "icons", `icon-${size}.png`);
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(out);
  console.log("wrote", path.relative(ROOT, out));
}

const store = path.join(ROOT, "store", "icon-128.png");
await sharp(svg, { density: 384 }).resize(128, 128).png().toFile(store);
console.log("wrote", path.relative(ROOT, store));
