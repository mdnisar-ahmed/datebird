# Project notes for Claude

- Never add Co-Authored-By, Claude-Session or "Generated with Claude" lines to commits, PRs or releases.
- Commits use the repo's own identity (swift-guy0). Do not change it.
- Never commit real credentials. Use `testuser01` and `Test@1234` in examples and tests.
- Run `npm test` and `node scripts/check-secrets.mjs --all` before committing.
