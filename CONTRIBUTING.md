# Contributing to Datebird

Thank you for helping. Please read this first.

## Ground rules

- **Never commit real credentials.** Use `testuser01` and `Test@1234` in tests and screenshots. No real usernames, passwords or security answers.
- **Never add the personal build to a release.** Only `dist-public` goes to the Chrome Web Store or a GitHub release.
- **No automatic booking.** Datebird must not select a slot or click Submit. Go to Submit only focuses the control.
- **No CAPTCHA, waiting-room or authentication bypass.** Those stay with the user.
- Keep the design tokens in `shared/theme.css`. Do not add colours inline.

## Setup

Turn on the pre-commit check once, so a commit with a real credential is blocked:

```bash
git config core.hooksPath .githooks
```

```bash
npm install
npm run icons          # regenerate icons from assets/logo.svg
npm test               # unit tests and build tests
npm run test:e2e       # browser tests against the offline mock portal (needs Chromium via Playwright)
npm run build:public   # release folder with the login helper only
npm run build:personal # full build, for your own use only
```

Load an unpacked build from `dist-test/`, `dist-public/` or `dist-personal/` at `chrome://extensions` (Developer mode).

## Pull requests

1. Open an issue first for anything larger than a small fix.
2. Add or update a test for each behaviour you change.
3. `npm test` and `npm run test:e2e` must pass.
4. Describe what you tested, including the portal page or the mock page.

## Selectors

The portal selectors live in `shared/selectors.js`. If the portal changes, update them there and note the date in the pull request.
