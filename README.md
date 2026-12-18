# Wakaply · Phase 1

Wakaply helps entrepreneurs explore unmet demand before committing to supply. Phase 1 is an offline-first demonstration: all opportunity reports and evidence are fictional, and requests and missed sales stay in this browser.

## Local development

Use Node.js 22.18+ and npm:

```sh
npm install
npm run dev
```

The development server uses port 3001. Main routes (change `/en` to `zh`, `es`, `fr`, `ar`, `he`, `de`, `ko`, or `ja`):

| Page | Route |
| --- | --- |
| Home | `/en` |
| Discover | `/en/discover` |
| Sample report | `/en/discover/shared-cold-storage` |
| Express a need | `/en/express-a-need` |
| For businesses | `/en/for-businesses` |
| How it works | `/en/how-it-works` |

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:browser
npm ls --depth=0
```

Playwright starts the app if no dev server is running. Viewport tests write screenshots under `test-results/`.

## Boundaries

- Authored fictional fixtures are in `src/demo/`; nothing submitted in a form can appear in Discover or the sample reports.
- Requests and missed sales use separate versioned local storage keys. In-progress forms use session storage so switching languages does not reset the form. Saving does not publish anything, including when the user records an interest in sharing later.
- The report simulator performs price-per-unit arithmetic only. It does not estimate conversions, revenue, profitability, or market size.
- `src/services/ports.ts` contains future repository, permitted-source, and interpretation contracts. No external collection, accounts, telemetric events, API calls or AI inference are implemented.
- Environment observations and validation status: `docs/nexus-log.md`.
## Phase 2 persistence

See [Phase 2 local setup and verification](docs/phase-2.md) for dedicated PostgreSQL databases, the Supabase adapter, the isolated test provider, and verification commands. Phase 1 remains available with no credentials.
