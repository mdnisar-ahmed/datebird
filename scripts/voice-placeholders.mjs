// Writes assets/voice/clips.json: the list of recorded clips the announcements can use (I2).
// It does not create any audio. Until a clip file exists in assets/voice/, that line is spoken with
// the system voice instead. Run: node scripts/voice-placeholders.mjs
import { readFile, writeFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.join(ROOT, "assets", "voice");

// The text each clip should say. Keep these in step with shared/voice.js.
const CLIPS = {
  "login-ready": "Datebird here. The login page is ready.",
  "good-news-dates-found": "Good news! Dates found in",
  "earliest": "Earliest:",
  "loc-chennai": "Chennai",
  "loc-hyderabad": "Hyderabad",
  "loc-kolkata": "Kolkata",
  "loc-mumbai": "Mumbai",
  "loc-new-delhi": "New Delhi",
  "no-dates": "No dates in your location right now.",
  "timeout": "The portal didn't respond.",
  "signed-in-again": "You're signed in again.",
  "session-expired": "Your session has expired.",
  "portal-error": "The portal showed an error.",
  "human-check": "The portal wants a human check. Please tick the box.",
  "window-1min": "Release window starts in one minute."
};

const clips = [];
for (const [name, text] of Object.entries(CLIPS)) {
  let recorded = true;
  try { await access(path.join(DIR, name + ".m4a")); } catch (err) { recorded = false; }
  clips.push({ file: name + ".m4a", text, recorded });
}
await writeFile(path.join(DIR, "clips.json"), JSON.stringify({ format: "m4a, mono, 64 kbps, peak-normalised", clips }, null, 2) + "\n");
console.log(`clips.json: ${clips.length} clips, ${clips.filter((c) => c.recorded).length} recorded`);
