# Security Policy

Wakaply is a privacy-sensitive demand intelligence application. Please report suspected vulnerabilities responsibly and do not include secrets, private records or database dumps in public issues.

## Reporting a vulnerability

Use the repository's **Security** tab to open a private GitHub security advisory or contact the repository owner through their GitHub profile. If private reporting is unavailable, open a minimal public issue asking for a private channel without disclosing exploit details, credentials or personal data.

Do not include:

- API keys, session cookies, tokens or `.env.local` contents
- Customer names, contact details or private request text
- Database connection strings or dumps
- Production URLs with credentials or signed query parameters

## Security boundaries

- PostgreSQL row-level security and restricted `wakaply_runtime` / `wakaply_migrator` roles enforce tenant and data boundaries.
- Administrator operations require platform-admin authorization and AAL2 MFA.
- Google OAuth uses PKCE and an encrypted, browser-bound verifier cookie.
- Session cookies are encrypted and refreshed with rotation; mutation routes enforce same-origin checks.
- External procurement observations, AI interpretations and public evidence are isolated from private requests and contributor counts.
- AI calls are server-only, opt-in, budgeted, validated and non-retrying. Raw provider responses and credentials are not returned to browsers.
- Public evidence requires independent consent, moderation, distinct-contributor thresholds and explicit administrator publication.

## Development-only controls

The test auth provider (`WAKAPLY_AUTH_MODE=test`), local mail previews (`WAKAPLY_TEST_MAIL=on`), isolated preview harnesses and Playwright mock providers are for development and testing only. They must never be enabled in a production deployment.

The project does not claim SOC 2, ISO 27001 or other security certifications. Security properties should be independently reviewed before production use.

## Release checklist

- Keep all AI, TED sync and publication switches off by default.
- Use separate runtime and migrator database roles; never use a migrator or service-role credential in browser code.
- Apply migrations through the trusted migrator and verify backups.
- Confirm `.env.local` and generated artifacts are untracked.
- Run typecheck, lint, unit tests, production build and relevant browser/PostgreSQL checks.
- Review third-party notices and provider terms before enabling external services.
