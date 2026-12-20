# Contributing to Wakaply

Wakaply is a focused buildathon project. Contributions should preserve its evidence-first, privacy-first behavior and avoid turning observations or AI output into unsupported claims.

## Development setup

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Use Node.js 22.18 or newer. Never commit `.env.local` or real credentials. Database and AI switches default to off.

## Checks before opening a pull request

```powershell
npm run typecheck
npm run lint
npm test
npm run build -- --webpack
```

Run relevant browser tests and disposable PostgreSQL tests when your change affects those areas. The isolated PostgreSQL suites use dedicated `wakaply_test` roles/databases and must not target existing development data.

## Optional local pre-commit hook

The repository includes `.githooks/pre-commit`. It rejects private environment and generated files and runs TypeScript and ESLint when dependencies are installed. Enable it only for this repository:

```sh
chmod +x .githooks/pre-commit
git config core.hooksPath .githooks
```

Inspect any existing `.git/hooks/pre-commit` before enabling. Do not overwrite user hooks or change global Git configuration.

## Code and data guidelines

- Keep changes focused and preserve existing authorization, RLS, consent, publication and spending controls.
- Add migrations; never modify previously applied migrations.
- Keep fictional demonstrations separate from genuine evidence.
- Do not add automatic publication, background inference, automatic retries or model fallbacks.
- Validate structured AI output with JSON Schema and independent Zod/semantic checks.
- Treat external text as untrusted data and minimize outbound payloads.
- Add tests for privacy, malformed responses, budget exhaustion and permission boundaries.
- Do not include personal data, secrets, screenshots with account information or local database artifacts.

## AI-assisted contributions

If AI tools assist a change, disclose that in the pull request and verify the result yourself. AI-generated code, tests or documentation must not be represented as independently validated facts.
