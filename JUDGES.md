# Wakaply — Judges Guide

Wakaply is a multilingual demand intelligence workspace built for the **Fireworks Ultra-Fast Buildathon**. It helps entrepreneurs separate real signals from anecdotes before investing in supply.

## 30-second overview

Wakaply connects first-party requests, business missed-sale records and permitted public procurement observations into reviewable evidence. It uses deterministic matching first, bounded Fireworks AI where explicitly permitted, and human review before anything is confirmed or published.

The project demonstrates:

- a complete multilingual product workflow across nine languages
- PostgreSQL/RLS tenant isolation and MFA-protected administration
- a Fireworks AI adapter with structured output, validation, cost caps, caching and zero retries
- live-verified TED Search API ingestion in an isolated disposable environment
- a privacy-preserving public evidence publication pipeline
- an interactive local world map, evidence reports and exact-decimal scenario simulation

## Problem, innovation and differentiation

Entrepreneurs often see one loud request and assume a market. Wakaply treats requests as evidence to compare, not as sales or guaranteed demand. Its differentiation is the combination of:

1. **Evidence-first language:** every screen distinguishes observations, suggestions, confirmed relationships and limitations.
2. **Human review:** AI never confirms equivalence, publishes evidence or creates a customer count.
3. **Privacy boundaries:** fictional demos, private requests, business records, external procurement and public aggregates are separate domains.
4. **Cost-aware AI:** explicit opt-ins, shared PostgreSQL reservations, conservative caps, scoped caching and zero automatic retries.
5. **Global context:** nine languages, RTL layouts, localized formatting and external procurement metadata with CPV classification.

## Why this matters

Small entrepreneurs often lack market-research budgets. Wakaply gives them a disciplined way to collect local signals, compare wording across languages and see what remains unknown before spending on inventory or infrastructure. The same evidence discipline is useful to business owners reviewing missed sales and to administrators evaluating whether an aggregate is safe to publish.

## Recommended four-minute demonstration

The [hosted homepage](https://wakaply.vercel.app/en), [discovery map](https://wakaply.vercel.app/en/discover) and [shared cold storage example](https://wakaply.vercel.app/en/discover/shared-cold-storage) are public entry points. Use the local isolated previews below for protected workflows and controlled fixture data.

### 1. Home and product story (30 seconds)

Open `http://localhost:3001/en`.

Point out the fictional demonstration label, the “Discover → Connect Evidence → What If?” flow and the evidence-first framing. No login is required.

### 2. Explore demand and interactive map (45 seconds)

Open `http://localhost:3001/en/discover`.

- Select a country on the world map or from the accessible country list.
- Show the synchronized location filter and result count.
- Toggle to **Published demand** (`/en/discover?view=published`). With publication disabled, it honestly shows an empty state rather than fabricated findings.
- Mention that map boundaries are locally bundled and neutral shading does not imply zero demand.

### 3. Fictional demand report and simulator (60 seconds)

Open `http://localhost:3001/en/discover/shared-cold-storage`.

- Show the four fictional requests connected to “Affordable shared cold storage.”
- Open **Show original statement** to demonstrate retained evidence and multilingual originals.
- Open **Challenge this opportunity** to show counter-evidence and limitations.
- Scroll to **Budget intelligence** and **What If?**.
- Enter `1000` for a three-unit bundle and show `333.33` per unit. Explain that this is arithmetic, not revenue, profit or market size.

### 4. Business demand insights (45 seconds)

With the local isolated preview harness running, sign in as the fixture owner and open:

`/en/workspace/business/insights?org=<fixture-org>&view=overview`

Show:

- eligible records versus confirmed equivalent demand and related demand
- two confirmed source records with combined stated budget and derived per-unit range
- the related alternative shown separately and excluded from totals
- the human review actions: **Confirm as equivalent**, **Mark as related**, **Insufficient evidence**, **Dismiss**, **Reopen review**
- the statement that AI analysis is disabled by default and permission/review controls remain usable

### 5. Administrator evidence review and external sources (45 seconds)

With administrator access and MFA:

- Open `/en/workspace/admin/clusters` to show private evidence review, descriptor approval, candidate relationships, multi-record groups and audit history.
- Open `/en/workspace/admin/external` to show private TED observations, CPV classification, official notice links, AI-assisted interpretation labels and human review controls.
- Point out that publication and external AI remain off by default and that external observations never enter contributor counts.

### 6. Architecture and Fireworks integration (15 seconds)

Open `docs/architecture.md` or `docs/ai.md`. Summarize:

- Next.js App Router + PostgreSQL RLS + restricted roles
- server-only Fireworks adapter with JSON Schema and Zod
- shared `$0.25` cap, reservations, settlement, scoped cache and no retries
- human review and explicit publication separation

## Exact working demonstration routes

| Route                              | Access              | Purpose                                              |
| ---------------------------------- | ------------------- | ---------------------------------------------------- |
| `/en`                              | Public              | Homepage and fictional examples                      |
| `/en/discover`                     | Public              | Explore examples, filters, world map, country list   |
| `/en/discover?view=published`      | Public              | Published demand or honest empty state               |
| `/en/discover/shared-cold-storage` | Public              | Fictional report, evidence map, budget and simulator |
| `/en/express-a-need`               | Public              | Local/account request flow                           |
| `/en/for-businesses`               | Public              | Missed-sale entry and business value story           |
| `/en/how-it-works`                 | Public              | Product explanation                                  |
| `/en/account/signin`               | Public              | Sign-in                                              |
| `/en/workspace`                    | Authenticated       | Personal workspace                                   |
| `/en/workspace/business/insights`  | Organization member | Demand insights and evidence review                  |
| `/en/workspace/admin`              | MFA administrator   | Moderation and evidence administration               |
| `/en/workspace/admin/clusters`     | MFA administrator   | Cluster review and publication readiness             |
| `/en/workspace/admin/external`     | MFA administrator   | TED observations and external AI review              |

Change `/en` to `zh`, `es`, `fr`, `ar`, `he`, `de`, `ko` or `ja` for the other supported languages.

## What judges can try without authentication

- Homepage and product narrative
- Fictional demand discovery, search, filters, sorting and country map/list
- Fictional demand reports, evidence map, challenge/limitations and scenario simulator
- Public published-demand view and its empty state when publication is disabled
- Local request and missed-sale forms (device-local persistence)
- Language switching and RTL layouts for Arabic and Hebrew

## What requires authentication or administrator access

- Personal workspace, saved reports and account profile
- Organization business workspace, missed-sale ledger, roles, invitations and CSV export
- Demand insights consent, analysis and human review
- Public evidence moderation and publication
- Cluster review and publication readiness
- External TED synchronization and external AI interpretation

Administrator routes require a platform-admin account with AAL2 MFA. No administrator credentials, API keys or secrets are included in the repository.

## Shared cold storage example

The fictional report at `/en/discover/shared-cold-storage` demonstrates the core product logic:

- Four fictional requests describe vegetables spoiling, overnight fish storage, expensive daily ice and inability to afford a freezer.
- They connect to a potential shared cold-storage service in Lagos, Nigeria.
- The report explicitly says these are fictional examples, not validated opportunities or market research.
- The challenge panel asks what else could explain the requests and what remains unknown.
- The budget panel separates NGN observations by currency and discloses missing budgets instead of treating them as zero.
- The simulator divides a proposed total by one or three units using exact decimal arithmetic and rounds once to the currency minor unit.

## Interactive map and simulator walkthrough

**Map:** On `/en/discover`, hover or focus a highlighted country to see its localized name and count of displayed fictional reports. Activate a country to synchronize the existing location filter. Use **All** or the country list as an accessible alternative. Neutral countries are not claims of zero demand.

**Simulator:** On the fictional report, choose single or bundle, enter a proposed total in the stated currency and compare the per-unit result. It is a transparent arithmetic aid, not a demand forecast, revenue estimate or profitability model.

## Fireworks Nexus and coding-agent workflow

Fireworks Nexus Auto and OpenAI Codex were used as AI development tools during the buildathon:

- **OpenAI Codex** assisted with repository inspection, implementation support, test authoring, debugging and documentation.
- **Fireworks Nexus Auto** supported Fireworks integration iteration and model-configuration review.

The project creator, **Mujeeb Adewale**, remains responsible for architecture, security decisions, review and verification. AI-assisted code and documentation were checked against the actual repository and test suites. No real customer records or credentials were sent to development tools.

## Actual Fireworks API integration

- Server-only adapter: `src/ai/fireworks.ts`
- Configuration and cap validation: `src/ai/config.ts`
- Safe diagnostics: `src/ai/diagnostics.ts`
- Model profile: `accounts/fireworks/models/deepseek-v4p1-flash-1214` with `reasoning_effort: "none"`
- Official Chat Completions endpoint with JSON Schema response format
- Independent Zod and semantic validation
- Input/output token ceilings, timeout, no retries and no fallback
- Shared PostgreSQL `$0.25` cap with reservations and usage settlement
- Scoped caching and safe diagnostics that never expose raw provider responses or credentials

External procurement interpretation is implemented with mocked provider tests and disposable PostgreSQL. It remains unverified with live Fireworks inference.

## Technical challenges and engineering decisions

- **Evidence versus inference:** separate deterministic exact matching from AI suggestions and require human confirmation.
- **Privacy boundaries:** keep external procurement, private business records, fictional demos and public aggregates distinct.
- **Cost control:** reserve the maximum estimate before dispatch and settle actual usage in PostgreSQL.
- **Hydration consistency:** resolve country labels and ordering on the server to avoid Node/browser ICU differences.
- **TED compatibility:** after XML downloads returned HTTP 405 Human Verification, switched to the six verified Search API fields and avoided inventing lot relationships or budgets.
- **Publication integrity:** require independent consent, moderation, distinct-contributor thresholds and explicit administrator publication.

## Evidence of testing

Latest verified checks in the development environment:

- 116 unit tests
- 19 disposable PostgreSQL integration tests
- 2 Playwright external preview tests
- TypeScript, ESLint and Webpack production build
- Additional browser suites for navigation, discovery, RTL, insights, moderation and withdrawal are documented in `docs/phase-3.md` and `docs/nexus-log.md`

The disposable previews use fictional fixtures, mocked authentication and mocked Fireworks responses. No paid inference is performed by automated checks.

## Honest implementation status and limitations

| Area                               | Status                                                                                  |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| Fictional demonstrations           | Complete and clearly labeled                                                            |
| Live-verified business AI matching | Evaluated on fictional multilingual benchmarks; accuracy limited; human review required |
| Live-verified TED ingestion        | 12 genuine notices imported in disposable validation; search-only; zero public exposure |
| External AI interpretation         | Implemented and mocked; **not live-verified with Fireworks**                            |
| Public evidence publication        | Implemented and thresholded; no live publication enabled for this update                |
| Hosted deployment                  | [Vercel](https://wakaply.vercel.app/en); see isolated previews for protected workflows  |

Additional limitations: TED search-only imports are notice-level, no XML, budgets or lot relationships; no scheduler/background sync; no automatic publication; CPV coverage is a limited division vocabulary; the map is a generalized bundled basemap.

## Relevant source files and references

- `src/app/[locale]/` — routes and localized pages
- `src/ai/` — Fireworks adapter and cost configuration
- `src/evidence/` — public evidence, clustering, reports and discovery
- `src/external/` — TED connector, CPV vocabulary and external interpretation
- `src/insights/` — business demand insights and review
- `src/phase2/` — persistence, auth, workspaces and business operations
- `db/migrations/` — additive PostgreSQL schema and security functions
- `docs/architecture.md` — architecture diagrams and boundaries
- `docs/ai.md` — AI model, validation and cost controls
- `docs/privacy.md` — consent, privacy and publication safeguards
- `docs/phase-3.md` and `docs/nexus-log.md` — implementation and verification history

## Future development potential

- Controlled live external AI interpretation with operator approval
- Broader CPV/eForms coverage and controlled scheduled TED synchronization
- More multilingual evaluation benchmarks and human-labeled calibration
- Production Supabase/PostgreSQL observability and backup verification
- Public discovery refinements and saved research workflows
- Additional languages and accessibility validation
