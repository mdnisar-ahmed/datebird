<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="Datebird logo">
</p>

<h1 align="center">Datebird</h1>
<p align="center"><em>Your visa appointment lookout.</em></p>

> **Independent tool.** Datebird is not affiliated with the U.S. Department of State, CGI Federal, or any embassy. Follow the visa portal's terms and usage limits. Automated checking can trigger rate limits (error 1015) or a locked session.

## What it does

Datebird is a Chrome extension for the U.S. visa scheduling portal.

- **Quick sign-in.** Press *Fill Credentials* on the sign-in page to fill your username and password, then answer the security questions. You still choose when to sign in, unless you turn auto-click on.
- **Location checks.** On the schedule page, check one location at a time with *CHECK NOW*. Automatic checks run only inside the release windows you choose, at the interval you set.
- **Found-slot alerts.** When a date in your range appears, Datebird highlights it, pauses automation and focuses *Submit*. It never picks a slot and never clicks Submit. You do that.
- **Privacy first.** Everything stays in your browser. There is no account, no server and no tracking. See the [privacy notice](docs/privacy.html).

## Screenshots

| Popup (light) | Popup (dark) |
|---|---|
| ![Popup in light mode](docs/screenshots/popup-light.png) | ![Popup in dark mode](docs/screenshots/popup-dark.png) |

| Schedule page widget (collapsed) | Schedule page widget (expanded) |
|---|---|
| ![Collapsed widget](docs/screenshots/widget-collapsed.png) | ![Expanded widget](docs/screenshots/widget-expanded.png) |

| Login pill | Welcome page |
|---|---|
| ![Login pill](docs/screenshots/login-pill.png) | ![Welcome page in light mode](docs/screenshots/onboarding-light.png) |

Screenshots use the offline mock portal and the test account `testuser01`.

## Install

**From a release (recommended):** download `datebird-vX.Y.Z.zip` from the [Releases](../../releases) page, unzip it, then open `chrome://extensions`, turn on *Developer mode*, press *Load unpacked* and choose the unzipped folder.

**From source:**

```bash
npm install
npm run build:public       # login helper only (what you should publish or share)
npm run build:personal     # everything (for your own use only, never upload it)
```

Then load `dist-public/` or `dist-personal/` with *Load unpacked*.

## Builds

| Build | Folder | What it has |
|---|---|---|
| Public | `dist-public/` | Login helper: profiles, Fill Credentials, security answers, the welcome page, privacy and delete-all. No checks, no alarms, no notifications. |
| Personal | `dist-personal/` | Everything above, plus schedule checks, release windows, recovery window, waiting-room watch and found-slot alerts. |

The personal build is for your own use. Do not publish it.

## Your data

Profiles, settings and check history are stored in your browser's extension storage on your computer. Passwords and security answers are stored in plain text there, because Datebird has to type them for you. Use a computer you trust. To remove everything, open *Welcome & privacy* from the popup footer and press *Delete all my data*.

Read the full [privacy notice](docs/privacy.html) or [PRIVACY.md](PRIVACY.md).

## Development

```bash
npm test               # unit tests and build tests
npm run test:e2e       # browser tests against the offline mock portal
npm run icons          # regenerate the icons from assets/logo.svg
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Feedback

Found a bug or have an idea? [Open an issue](https://github.com/mdnisar-ahmed/datebird/issues/new/choose), or share ideas in the [Discussions Feedback category](https://github.com/mdnisar-ahmed/datebird/discussions). Do not include your username, password or security answers.

Security problems: see [SECURITY.md](SECURITY.md). Report them privately, not in an issue.

## License

[MIT](LICENSE). Datebird is provided as is, with no warranty. You are responsible for how you use it and for following the visa portal's terms.
