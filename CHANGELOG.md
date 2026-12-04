# Changelog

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
