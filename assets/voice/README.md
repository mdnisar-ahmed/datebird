# Recorded announcements

Datebird can speak with short recorded clips. When a clip file is missing, that line is spoken with the system voice instead, so the extension works without any clips.

## Replacing the clips with your own recordings

1. Record each line listed in `clips.json` (run `node scripts/voice-placeholders.mjs` to refresh the list).
2. Save it with the same file name, for example `login-ready.m4a`, in this folder.
3. Format: m4a (AAC), mono, 64 kbps, peak-normalised. Keep each clip under 3 seconds.
4. Record in a quiet room. Use a voice you have the rights to. Do not use a voice-generation service unless its licence allows commercial use of its output.
5. Run `npm run build:public` and reload the extension.

The chime is `assets/chime.m4a`. It plays for the "Chime only" style.
