# Third-party notices

Datebird ships these third-party files. Each keeps its own licence.

## Shipped in the extension

| Component | Licence | Where |
|---|---|---|
| Manrope (font) | SIL Open Font License 1.1 | `assets/fonts/` (licence text: `assets/fonts/OFL-Manrope.txt`) |

The extension has no runtime npm dependencies (`package.json` lists none under `dependencies`).

## Used for development and tests only (not shipped)

| Component | Licence | Use |
|---|---|---|
| Playwright (`playwright`) | Apache-2.0 | End-to-end browser tests |
| `@axe-core/playwright` and axe-core | MPL-2.0 (axe-core) | Accessibility (contrast) tests |
| jQuery 3.7.1 | MIT | The mock portal's page only (`test/mock-portal/vendor/`) |
| jQuery UI 1.13.3 | MIT | The mock portal's datepicker only |
| `@fontsource/manrope` | OFL-1.1 | Source of the bundled font files |
| sharp | Apache-2.0 | Generates the icons (`npm run icons`) |

Datebird's own code is MIT (see `LICENSE`).
