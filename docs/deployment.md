# Deployment Guide

Wakaply’s official Vercel production origin is `https://wakaply.vercel.app`. The previous origin, `https://wakaply-bice.vercel.app`, is not canonical. This document describes the requirements for a controlled deployment without enabling external services by default.

Public pages use locale-specific canonicals and Open Graph/Twitter metadata on the official origin. `/sitemap.xml` lists stable public routes and fictional reports with locale alternates; it does not index protected routes or evidence that can be withdrawn. `/robots.txt` advertises the sitemap and discourages crawling protected routes; authentication and authorization remain the actual access controls. Production operators should configure the exact `WAKAPLY_ORIGIN` in their deployment environment; local development origins are unchanged.

## Runtime requirements

- Node.js 22.18 or newer
- PostgreSQL with separate migrator and restricted runtime roles
- Optional Supabase project for production authentication and MFA
- Optional Fireworks API credentials only when AI is explicitly approved
- TLS termination and an exact `WAKAPLY_ORIGIN`

## Environment variables

Copy `.env.example` to the deployment secret store. Never commit the resulting file or pass secrets in command-line arguments.

| Variable | Purpose |
| --- | --- |
| `WAKAPLY_AUTH_MODE` | `off`, `test` or `supabase`. Production must use `supabase`. |
| `WAKAPLY_ORIGIN` | Exact public origin for same-origin checks and links. |
| `WAKAPLY_DATABASE_URL` | Restricted `wakaply_runtime` connection. |
| `WAKAPLY_MIGRATION_URL` | Trusted migrator connection used only for migrations. |
| `WAKAPLY_SESSION_KEY` | Base64url encoding of exactly 32 random bytes. |
| `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` | Server-side Supabase Auth configuration. |
| `WAKAPLY_TEST_MAIL` / `WAKAPLY_TEST_AUTH_DEBUG` | Test-only; keep `off` in production. |
| `WAKAPLY_AI_ENABLED` | Global AI switch; default `off`. |
| `WAKAPLY_INSIGHTS_ENABLED` | Organization insight analysis switch; default `off`. |
| `WAKAPLY_PUBLIC_CLUSTERING_ENABLED` | Public evidence clustering switch; default `off`. |
| `WAKAPLY_PUBLIC_EVIDENCE_ENABLED` | Public projection/API switch; default `off`. |
| `WAKAPLY_TED_SYNC_ENABLED` | External TED synchronization switch; default `off`. |
| `WAKAPLY_TED_REUSE_REVIEWED` | Operator confirmation of TED reuse terms; default `no`. |
| `WAKAPLY_EXTERNAL_AI_ENABLED` | External procurement AI interpretation switch; default `off`. |
| `FIREWORKS_API_KEY` | Server-only Fireworks credential when AI is enabled. |
| `FIREWORKS_MODEL` / `FIREWORKS_PRICING_MODEL` | Must match exactly; use an approved model. |
| `FIREWORKS_INPUT_USD_PER_MILLION` / `FIREWORKS_OUTPUT_USD_PER_MILLION` | Positive explicit pricing. |
| `FIREWORKS_MAX_INPUT_TOKENS` / `FIREWORKS_MAX_OUTPUT_TOKENS` | Conservative ceilings. |
| `FIREWORKS_TIMEOUT_MS` | Whole-request timeout. |
| `WAKAPLY_AI_CAP_USD` | Shared spending cap, maximum `0.25`. |

## Database provisioning

1. Create a dedicated PostgreSQL database and trusted migrator role.
2. Create the restricted runtime role without ownership, `BYPASSRLS` or privileged memberships.
3. Apply migrations in order with `WAKAPLY_MIGRATION_URL` pointing at the migrator connection.
4. Verify the runtime role with the application connection.
5. Keep backups and migration logs; never run the Windows disposable preview scripts against production data.

```powershell
npm run db:migrate
npm run db:verify
```

For Supabase deployments, keep the `wakaply` and `wakaply_meta` schemas out of exposed API schemas and use a direct TLS PostgreSQL connection for the restricted runtime role. Apply migrations as the trusted migrator, not through the public API.

## Build and start

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run build -- --webpack
npm run start
```

Run `npm run start` behind a TLS reverse proxy. Keep the server-side `FIREWORKS_API_KEY` out of `NEXT_PUBLIC_*` variables and browser bundles.

## Authentication and administrator access

- Configure Supabase Auth with the exact production callback origin.
- Enable TOTP MFA for administrator accounts.
- Assign platform-admin status only through a trusted migration/administration connection for a verified profile UUID.
- Verify session refresh, revocation and MFA enforcement before exposing administrator routes.

## Service activation

Keep all of the following off for an initial deployment:

- AI inference and external interpretation
- Public clustering and public evidence publication
- TED synchronization

Enable each capability only after reviewing provider terms, privacy impact, database policy, operator approval and cost controls. AI activation requires explicit model/pricing configuration and an approved budget. External AI interpretation additionally requires both `WAKAPLY_AI_ENABLED=on` and `WAKAPLY_EXTERNAL_AI_ENABLED=on`.

## CI and release checks

`.github/workflows/ci.yml` runs clean dependency installation, TypeScript, ESLint, unit tests, production build and database-free Playwright checks. PostgreSQL integration tests are intentionally local/disposable because they require dedicated roles and databases.

Before release:

- Confirm no credentials, `.env.local`, screenshots with private data or database artifacts are tracked.
- Run relevant browser and disposable PostgreSQL tests.
- Review `SECURITY.md`, `THIRD_PARTY_NOTICES.md` and provider terms.
- Confirm public evidence, AI and synchronization switches are off unless explicitly approved.
