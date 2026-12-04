# Changelog

## 1.0.0-rc.2 (unreleased)

Own terminology, drop timeline in the button, fewer alerts.

- Terms: "Session refresh" replaces the refresh window; "Drop times" replaces release windows; "Scout now" and "Scout again" replace the check buttons; "Logbook" replaces Slot History; "Portal unavailable" replaces SDH (the logbook code is `error:PORTAL_DOWN`). Portal codes the portal shows (1015, PSE0501) stay as they are.
- The Scout now button shows the timing: the next drop and a countdown, a bar that fills before a drop, the live drop with its end time and the next location, the checking state, and paused states with when they resume. The public build shows the same timeline as a reminder.
- Three alerts only: dates found (sound, voice, desktop notification, "Go to tab"), human check needed (sound once, voice), and signed out (sound once, voice, "Sign in"). Everything else is in the button's second line or the logbook.
- Alert settings: Sound, Voice, and a desktop notification for dates found.
- Saved settings migrate: releaseWindows → dropTimes, recovery → sessionRefresh, notify and voice event switches → alerts.

## 0.3.2 (unreleased)

Liquid glass panels.

- The on-page pill, drawer, sheet and toasts are see-through glass: a very light tint over a light blur. No solid fill. Saffron is tinted glass with ink text.
- The login pill is one horizontal glass pill (logo, Fill Credentials, Sign in as ni**, Go). The emoji is gone.
- Panel style in Advanced: Liquid glass (default), Frosted, or Solid. Frosted is used automatically where the browser can't blur, and Solid when reduced transparency is on.
- The panel's stylesheet is adopted into its Shadow DOM, so the portal's CSS can't override it.
- Side panel, popup and feedback cards keep a solid-enough surface so text stays readable.
- Tests: the blur and the fill are checked on each glass element, nothing between the element and the page blocks the blur, and the drawer's pixels change when the page behind it changes.

## 0.3.1 (unreleased)

Quieter alerts, panel stays on screen, PSE0501 pause.

- Panel and drawer stay fully on screen through drags, window resizes and expand or collapse. Docks to the nearer side edge; "Reset position" in the ⋯ menu.
- Alerts in three levels: Action (dates found, human check, session lost, refresh failed) sound and speak; Info (manual check result, session refreshed, portal slow, PSE0501) show a toast; everything else is only logged.
- Three alert settings: Sound for (action / action + info / off; dates found always sounds), Voice, Desktop notifications.
- Sound at most once per 30 s, except dates found. Repeats within 2 minutes are grouped (×N) instead of sounding again.
- The first timeout is silent; the second opens the session refresh with one Info toast. A refresh that fails raises one Action alert.
- Toasts: at most two at once, the rest fold into "+N". One line each. Action toasts stay with one button; Info toasts hide after 3 s.
- The panel shows one status line.
- PSE0501: automatic checks pause for 1, 6 or 24 hours (default 6), with one alert per pause, a details view with "Copy details for support", and a banner after three PSE0501 errors in 24 hours.

## 0.2.0 (unreleased)

- Security questions: the portal's 15 questions, matched by text. Apostrophes (straight or curly) and spacing no longer matter.
- Announcements in a human voice: recorded clips when they are bundled, otherwise the system voice; a per-event on/off list with ▶ Test buttons; repeats within 10 seconds are dropped; they play from an offscreen document, so they work in the background.
- Session refresh opens by itself only after a check timeout (1, 2 or 3 timeouts in a row). Login redirects, expired sessions, error pages and human checks never open it by themselves; the panel shows the Refresh session button and announces the problem.
- Human check (Cloudflare-style "are you human"): checks stop, the portal tab comes to the front, the title flashes, and the panel says what to do. Datebird never clicks, solves or hides it.
- Readiness reminder one minute before a drop time (personal build): a voice line and a notification; no portal request.
- Repository: secrets check (`scripts/check-secrets.mjs`) in CI, the release workflow and an optional pre-commit hook; SECURITY.md; CI workflow.

## 0.1.0 (unreleased)

First public version, renamed from "Visa Quick Login" to Datebird.

- Login helper: profiles, Fill Credentials on the sign-in and security-question pages, optional auto-click of Sign In, a login pill that shows the masked username.
- Welcome page with a consent gate ("I understand, continue") and a privacy notice.
- Delete all my data (welcome page and the personal build's Advanced tab).
- Schedule page (personal build): location chips, Scout now and ↺, one location per press, a 1015 back-off that skips the current and next window, a timeout box with Refresh session and Retry.
- Drop times (personal build): automatic checks only inside the windows you set, at a "Check every" interval with ±10 % jitter.
- Found-slot alert: highlights the slot, pauses automation and focuses Submit. It never clicks Submit.
- Two builds: `npm run build:public` (login helper only) and `npm run build:personal` (everything).
- Redesigned popup (icon rail, cards, profile footer), on-page widget (collapsed pill with countdown ring), light and dark themes, Manrope font bundled.
