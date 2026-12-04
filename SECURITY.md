# Security policy

## Reporting a vulnerability

Please report security problems **privately**, not in a public issue.

1. Go to the repository's **Security** tab and choose **Report a vulnerability** (GitHub private vulnerability reporting).
2. Describe what you found, how to reproduce it, and which build (public or personal) and version (see `manifest.json`).

You will get a reply as soon as the report is read. Please give a reasonable time to fix the problem before you publish details.

## Never post credentials

Do not paste a username, password, security answer, profile export or the contents of extension storage into an issue, a discussion or a pull request. Use `testuser01` and `Test@1234` in examples. The repository checks for common credential patterns (`scripts/check-secrets.mjs`), but you are the first line of defence.

## Scope

Datebird runs in your browser and stores everything in extension storage on your computer. Reports about the visa portal itself (its pages, its login service or its rate limits) should go to the portal's operator.
