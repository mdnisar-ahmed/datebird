# Changelog

## 0.2.0 (unreleased)

- Security questions: the portal's 15 questions, matched by text. Apostrophes (straight or curly) and spacing no longer matter.
- Announcements in a human voice: recorded clips when they are bundled, otherwise the system voice; a per-event on/off list with ▶ Test buttons; repeats within 10 seconds are dropped; they play from an offscreen document, so they work in the background.
- Recovery window opens by itself only after a check timeout (1, 2 or 3 timeouts in a row). Login redirects, expired sessions, error pages and human checks never open it by themselves; the panel shows the Open recovery window button and announces the problem.
- Human check (Cloudflare-style "are you human"): checks stop, the portal tab comes to the front, the title flashes, and the panel says what to do. Datebird never clicks, solves or hides it.
- Readiness reminder one minute before a release window (personal build): a voice line and a notification; no portal request.
- Repository: secrets check (`scripts/check-secrets.mjs`) in CI, the release workflow and an optional pre-commit hook; SECURITY.md; CI workflow.

## 0.1.0 (unreleased)

First public version, renamed from "Visa Quick Login" to Datebird.

- Login helper: profiles, Fill Credentials on the sign-in and security-question pages, optional auto-click of Sign In, a login pill that shows the masked username.
- Welcome page with a consent gate ("I understand, continue") and a privacy notice.
- Delete all my data (welcome page and the personal build's Advanced tab).
- Schedule page (personal build): location chips, CHECK NOW and ↺, one location per press, a 1015 back-off that skips the current and next window, a timeout box with Open recovery window and Retry.
- Release windows (personal build): automatic checks only inside the windows you set, at a "Check every" interval with ±10 % jitter.
- Found-slot alert: highlights the slot, pauses automation and focuses Submit. It never clicks Submit.
- Two builds: `npm run build:public` (login helper only) and `npm run build:personal` (everything).
- Redesigned popup (icon rail, cards, profile footer), on-page widget (collapsed pill with countdown ring), light and dark themes, Manrope font bundled.
