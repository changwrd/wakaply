<p align="center">
  <img src="public/wakaply.svg" alt="Wakaply logo" width="96" height="96" />
</p>

<h1 align="center">Wakaply</h1>

<p align="center"><strong>Discover demand before investing in supply.</strong></p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/PostgreSQL-RLS-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL RLS" />
  <img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="MIT License" />
  <img src="https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white" alt="GitHub Actions CI" />
</p>

<p align="center">
  <a href="JUDGES.md">Judges Guide</a> ·
  <a href="#installation-and-configuration">Getting Started</a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="SECURITY.md">Security</a> ·
  <a href="docs/">Documentation</a>
</p>

Wakaply is a multilingual demand intelligence application built for the **Fireworks Ultra-Fast Buildathon** public GitHub submission. It turns first-party requests, business missed-sale records and permitted public procurement observations into reviewable evidence — without pretending that observations are sales, customers or guaranteed market demand.

> **Live demo:** [wakaply.vercel.app](https://wakaply.vercel.app/en). Local routes and isolated preview instructions are below.

![Wakaply homepage — genuine application build](docs/assets/home.png)

_Genuine Wakaply homepage. Demonstration reports are fictional and clearly labeled._

## Table of contents

- [Project overview](#project-overview)
- [The problem](#the-problem)
- [Who Wakaply serves](#who-wakaply-serves)
- [How Wakaply works](#how-wakaply-works)
- [Realistic use cases](#realistic-use-cases)
- [Core features](#core-features)
- [Product and service demand discovery](#product-and-service-demand-discovery)
- [Customer requests and consent](#customer-requests-and-consent)
- [Business demand intelligence](#business-demand-intelligence)
- [Missed sales and recurring requests](#missed-sales-and-recurring-requests)
- [External procurement intelligence](#external-procurement-intelligence)
- [Interactive geographic discovery](#interactive-geographic-discovery)
- [Evidence-backed demand reports](#evidence-backed-demand-reports)
- [Budget analysis and scenario simulation](#budget-analysis-and-scenario-simulation)
- [Administrator moderation and human review](#administrator-moderation-and-human-review)
- [Fireworks AI integration](#fireworks-ai-integration)
- [Fireworks Nexus development workflow](#fireworks-nexus-development-workflow)
- [Architecture](#architecture)
- [Technology stack](#technology-stack)
- [Repository layout](#repository-layout)
- [Database architecture and migration strategy](#database-architecture-and-migration-strategy)
- [Authentication and authorization](#authentication-and-authorization)
- [Privacy and responsible AI](#privacy-and-responsible-ai)
- [Nine supported languages and RTL](#nine-supported-languages-and-rtl)
- [Prerequisites](#prerequisites)
- [Installation and configuration](#installation-and-configuration)
- [Environment variable reference](#environment-variable-reference)
- [Local development](#local-development)
- [Available commands](#available-commands)
- [Testing and verification](#testing-and-verification)
- [Deployment](#deployment)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Security](#security)
- [Licensing](#licensing)
- [Acknowledgments and authorship](#acknowledgments-and-authorship)

## Project overview

Wakaply is an evidence-first demand discovery workspace. It combines a public multilingual discovery experience, private business demand insights, public evidence moderation, and private external procurement intelligence.

The product is intentionally conservative:

- A request is not a sale, a customer or a guaranteed purchase.
- A procurement notice is institutional demand, not consumer willingness to pay.
- A non-award reason may suggest a supply gap but does not prove a shortage.
- AI output is a suggestion or interpretation, never an established fact.
- Fictional demonstrations never mix with genuine evidence.
- Publication requires independent consent, moderation, thresholds and explicit administrator action.

### Verified status

| Area                               | Current status                                                                                                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fictional demonstration data       | Authored fixtures in `src/demo/`; clearly labeled; no real customer records.                                                                                                     |
| Live-verified business AI matching | DeepSeek V4.1 Flash 1214 with `reasoning_effort: none` evaluated live on fictional multilingual benchmarks. Accuracy is limited and human review is mandatory.                   |
| Live-verified TED ingestion        | Bounded TED Search API validation imported 12 genuine notices in a disposable PostgreSQL environment with zero failures and zero public exposure. Search-only; no XML downloads. |
| External AI interpretation         | Implemented with strict structured output, mocked provider tests and disposable PostgreSQL. **Not yet verified with live Fireworks inference.** Disabled by default.             |
| Public evidence publication        | Thresholded, consent-based and human-approved. No live publication was enabled for this update.                                                                                  |

## The problem

Entrepreneurs often decide what to supply from anecdotes, a few messages or one loud request. That is risky: similar wording may describe different needs, translated requests may be missed, and a single customer may look like a market.

Wakaply separates what was observed from what might be true:

1. **Capture** requests and missed-sale signals without forcing them into public exposure.
2. **Normalize** multilingual wording while preserving specifications, quantities, negation and language.
3. **Compare** exact matches first, then bounded semantic candidates only where explicitly permitted.
4. **Review** suggestions with traceable evidence and human decisions.
5. **Publish** only thresholded, consented, moderated aggregates when an administrator explicitly approves.

## Who Wakaply serves

- **Entrepreneurs and small businesses** exploring whether a product, item or service has repeated demand.
- **Local merchants** reviewing missed sales and recurring requests without inventing market size.
- **Organization owners and managers** coordinating private demand intelligence with role-based access.
- **Administrators and moderators** reviewing public evidence and external procurement observations.
- **Buildathon judges and reviewers** evaluating a complete privacy- and cost-aware AI product workflow.

## How Wakaply works

1. A user explores fictional examples or, where available, approved public demand.
2. Signed-in users record requests or business missed sales with explicit consent choices.
3. Organization members review exact matches and bounded AI-assisted suggestions.
4. Human reviewers confirm, relate, dismiss or reopen relationships with audit history.
5. Independently consented first-party records may enter moderation and thresholded public evidence readiness.
6. An MFA administrator explicitly publishes a sealed aggregate; withdrawal or invalidation suppresses it.
7. External TED observations remain in a separate private domain and cannot inflate contributor counts.

### End-to-end demand discovery workflow

```mermaid
flowchart LR
  A[Request or missed sale] --> B[Normalize and validate]
  B --> C[Exact deterministic match]
  C --> D[Bounded candidate generation]
  D --> E{AI enabled and permitted?}
  E -- No --> F[Human review with exact evidence]
  E -- Yes --> G[Reserved structured inference]
  G --> H[JSON Schema + Zod + semantic validation]
  H --> I[Human confirm / relate / dismiss]
  F --> I
  I --> J[Private demand insight]
  J --> K{Independent public consent and moderation?}
  K -- Yes --> L[Thresholded aggregate readiness]
  L --> M[Explicit administrator publication]
  K -- No --> N[Remains private]
```

## Realistic use cases

- **Shared cold storage in Lagos:** several people describe vegetables spoiling, overnight fish storage and expensive daily ice. Wakaply keeps the original statements, shows a fictional potential service, surfaces counter-evidence and lets a user test a proposed bundle price.
- **Mobile cargo-bike repair in Berlin:** fictional requests describe a heavy broken bike and lost deliveries. The report separates observed statements from supply assumptions and lets the user challenge the opportunity.
- **Business missed-sale review:** an organization records items customers asked for but could not buy, reviews exact recurring wording and uses optional consented analysis for related demand.
- **Public demand discovery:** after moderation and thresholds, an approved aggregate can be published for entrepreneurs to search by topic, country, category, type and reporting period.
- **External procurement review:** an administrator inspects private TED observations, CPV classification and official notice links, then optionally requests a bounded AI-assisted interpretation with explicit cost confirmation and human review.

## Core features

- Multilingual public demand discovery with fictional and published views kept separate
- Interactive local world map with synchronized country filter and accessible country list
- Evidence-backed fictional demand reports with challenge panels and original statements
- Exact-decimal budget analysis and scenario simulation
- Device-local request and missed-sale workflows
- PostgreSQL-backed personal and business workspaces
- Organization roles, invitations, missed-sale ledger and CSV export
- Manual demand insights with consent, evidence comparison, human review and audit history
- Public evidence moderation, thresholded aggregates and explicit publication
- Private external TED ingestion with CPV classification and official notice links
- Server-only Fireworks AI adapter with structured output, validation, shared spending cap, caching and zero retries
- Nine-language interface with Arabic and Hebrew RTL support
- Optional isolated preview harnesses using disposable PostgreSQL and mocked auth/providers

## Product and service demand discovery

`/en/discover` provides two clearly separated experiences:

- **Explore examples:** authored fictional reports illustrating the workflow without implying real-world validation.
- **Published demand:** sanitized, currently eligible published findings. When publication is disabled or no findings exist, the page shows an honest empty state.

Search and filters use only approved fields: topic, country, category, demand type, reporting period and supported sorting. Active filters, clear-all controls, shareable URLs and browser back-navigation are supported.

![Interactive geographic discovery — fictional examples](docs/assets/discovery-map.png)

_Genuine application build using fictional example data. Highlighted countries reflect displayed fictional reports; neutral shading does not imply zero demand._

## Customer requests and consent

Requests preserve original wording, language, quantity, budget, currency, budget basis and location where recorded. Consent is independent:

- private storage
- internal demand analysis
- contribution to public aggregates
- external AI processing

Permissions are unchecked by default, revocable and never implied by one another. Withdrawal redacts or excludes the source from active aggregates and invalidates affected relationships.

## Business demand intelligence

The business workspace includes **Demand insights** for organization owners and managers:

- eligible and excluded record counts with understandable reasons
- confirmed equivalent demand, related demand and suggestions awaiting review
- confirmed demand summaries with source counts, recorded quantities, compatible stated budgets and unit limitations
- side-by-side evidence with original wording, category, type, purpose, requirement, location, date and language
- explicit human actions: confirm as equivalent, mark as related, insufficient evidence, dismiss and reopen
- analysis history and audit events

AI analysis is disabled by default. Existing review and consent controls remain usable with AI off.

![Business demand insights — isolated fictional workspace fixture](docs/assets/business-insights.png)

_Isolated preview with fictional workspace records. Counts are source records or pairs, not unique customers; related alternatives are excluded from equivalent totals._

## Missed sales and recurring requests

Organizations can record products or services customers requested but could not buy, including reason unavailable, category, location, quantity, budget, currency, urgency and date. The existing exact-match recurring request dashboard groups active records by exact wording and is unchanged by AI features.

Exports are role-protected and bounded. CSV cells are escaped and spreadsheet formula prefixes are neutralized. Repeated records are never presented as unique customers.

## External procurement intelligence

The External Sources administrator workspace uses the official anonymous TED Search API:

- opt-in, bounded manual synchronization (maximum 12 unique notices per run)
- six verified Search fields only: publication number, publication date, form type, CPV, place-of-performance country and non-award justification
- no XML downloads, no arbitrary administrator URLs and no automatic retries
- private storage in separate `external_*` tables with no public or contributor-count path
- CPV division titles mapped to six broad localized themes
- official notice links and controlled interpretation status
- explicit approval, cost confirmation, shared `$0.25` cap and human review for AI-assisted interpretation

Search-only observations are notice-level. They do not infer lot relationships, budgets, shortages, consumer demand or purchasing commitments.

![External sources — isolated preview with fictional TED fixtures](docs/assets/external-sources.png)

_Isolated preview using fictional TED fixtures and a mocked AI interpretation. This is not live TED data and external AI interpretation has not been live-verified with Fireworks._

## Interactive geographic discovery

The map is a locally bundled simplified Miller-projection SVG world map:

- no paid map APIs, tile requests or API keys
- highlighted countries reflect evidence in the current view only
- hover/focus shows the localized country name and displayed report/finding count
- activation synchronizes the existing location filter and results
- reset, keyboard selection, compact legend and accessible country list are provided
- map SVG geometry stays left-to-right while labels and lists respect RTL
- neutral countries do not imply zero demand

Attribution is preserved in `public/world-map-notice.txt`.

## Evidence-backed demand reports

Fictional reports (`/en/discover/shared-cold-storage`) and published findings organize:

- demand description and geographic scope
- reporting period
- supporting evidence or traceable source references
- available budget intelligence and limitations
- interpretation guidance: what the evidence supports, what remains unknown and what to validate next
- relevant next actions

Published reports expose only sanitized, currently eligible aggregate evidence. Private wording, identities, internal cluster IDs and precise locations are never exposed.

![Demand report and evidence visualization — fictional demonstration](docs/assets/demand-report.png)

_Fictional demonstration report showing evidence connections, budget intelligence, scenario simulation and interpretation guidance._

## Budget analysis and scenario simulation

Budget intelligence preserves exact decimal precision and keeps currencies, budget bases and units separate. It does not combine incompatible currencies or treat missing budgets as zero.

The fictional scenario simulator:

- divides a proposed total by one or three units
- uses integer decimal arithmetic and rounds once to the currency minor unit
- displays the formula and rounding note
- clearly states that it is arithmetic, not revenue, profit, sales or market size

![Budget simulator — fictional demonstration](docs/assets/budget-simulator.png)

_Fictional scenario simulator. Proposed prices are user assumptions, not observed market demand._

## Administrator moderation and human review

Administrator routes require platform-admin authorization and AAL2 MFA. They support:

- public evidence review queue, moderation decisions, reason codes and audit history
- eligible evidence, inference descriptors and candidate relationships
- multi-record group review with direct-pair evidence checks and no unsafe transitive merges
- confirmed-demand publication readiness and explicit publication
- private external source inspection, CPV classification and AI-assisted interpretation review
- safe disabled/unavailable states when AI is off

![Administrator evidence review — isolated fictional evidence fixture](docs/assets/admin-evidence-review.png)

_Isolated preview using fictional evidence fixtures. Confirming a relationship never automatically publishes it._

## Fireworks AI integration

The server-only adapter lives in `src/ai/`.

- Official Fireworks Chat Completions endpoint with configurable `FIREWORKS_MODEL`
- Model-specific profile for `accounts/fireworks/models/deepseek-v4p1-flash-1214` with `reasoning_effort: "none"`
- Structured JSON Schema plus independent Zod and semantic validation
- Configurable input/output token ceilings and whole-request timeout
- No automatic retries and no fallback model switching
- Shared PostgreSQL budget singleton and usage ledger with default/hard cap **$0.25**
- Unknown pricing rejected; no zero-cost assumption
- Scoped caching and safe diagnostics
- AI disabled by default; explicit consent/confirmation required per workflow

External procurement interpretation adds a second explicit switch (`WAKAPLY_EXTERNAL_AI_ENABLED`) and has only been verified with mocked inference.

## Fireworks Nexus development workflow

Fireworks Nexus Auto and OpenAI Codex were used as AI development tools:

- **OpenAI Codex** assisted with repository inspection, implementation support, test authoring, debugging and documentation.
- **Fireworks Nexus Auto** supported Fireworks integration iteration and model-configuration review during the buildathon.

The solo developer and project creator remains responsible for architecture, security decisions, review and verification. AI-assisted code and documentation were checked against the actual repository and test suites. No real customer records or credentials were sent to development tools.

## Architecture

### High-level system architecture

```mermaid
flowchart TB
  Browser[Browser: React 19 client components] --> App[Next.js App Router]
  App --> Auth[Supabase Auth adapter / encrypted session]
  App --> Routes[Route handlers and server actions]
  Routes --> DB[(PostgreSQL: RLS + restricted functions)]
  App --> DB
  Routes --> AI[Server-only Fireworks adapter]
  AI --> FW[Fireworks Chat Completions]
  Routes --> TED[TED Search API]
  Routes --> Public[Sanitized public evidence API]
  DB --> Public
  DB --> Audit[Audit and consent history]
```

### AI processing and human review

```mermaid
sequenceDiagram
  participant Admin as MFA administrator
  participant UI as Admin UI
  participant Service as Server service
  participant DB as PostgreSQL
  participant FW as Fireworks
  Admin->>UI: Check approval + cost confirmation
  UI->>Service: Submit authorized request
  Service->>DB: Reserve shared budget / check cache
  DB-->>Service: Ticket, cached result, busy or budget outcome
  Service->>FW: One structured request, zero retries
  FW-->>Service: JSON response and usage
  Service->>Service: JSON Schema + Zod + semantic checks
  Service->>DB: Settle usage and store validated result
  Admin->>UI: Accept, reject or reopen review
  UI->>DB: Record human decision and audit event
```

### Evidence eligibility and publication lifecycle

```mermaid
stateDiagram-v2
  [*] --> Private
  Private --> Consented: explicit aggregation opt-in
  Consented --> ModerationPending: submit for review
  ModerationPending --> Approved: administrator approval
  ModerationPending --> RequiresChanges: request changes
  ModerationPending --> Rejected: reject
  Approved --> Ready: thresholds and compatible evidence
  Ready --> Published: explicit administrator publication
  Published --> Suppressed: withdrawal, edit, consent revocation or moderation reversal
  Approved --> Suppressed: suspension or invalidation
  Suppressed --> [*]
```

### External TED ingestion and interpretation

```mermaid
flowchart LR
  Admin[Admin External Sources] --> Sync[Manual bounded sync]
  Sync --> Search[TED Search API: six verified fields]
  Search --> Project[Allowlisted metadata projection]
  Project --> ExternalDB[(external_notices / external_lots)]
  ExternalDB --> Inspect[Private admin inspection]
  Inspect --> Consent{Approval + cost confirmation?}
  Consent -- No --> Inspect
  Consent -- Yes --> AI[External interpretation profile]
  AI --> Validate[Theme / outcome / relationship / limitations]
  Validate --> Review[Human accept, reject or reopen]
  Review --> PrivateResult[Private AI-assisted interpretation]
```

### Simplified database relationships

```mermaid
erDiagram
  PROFILES ||--o{ ORGANIZATION_MEMBERS : joins
  ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERS : has
  PROFILES ||--o{ DEMAND_SIGNALS : submits
  DEMAND_SIGNALS ||--o| MISSED_SALES : may_be
  DEMAND_SIGNALS ||--o{ CONSENT_EVENTS : records
  DEMAND_SIGNALS ||--o{ MODERATION_CASES : reviewed_by
  DEMAND_SIGNALS ||--o{ EVIDENCE_CONTRIBUTIONS : contributes
  EVIDENCE_CONTRIBUTIONS ||--o{ EVIDENCE_FINDING_MEMBERS : sealed_in
  EVIDENCE_FINDINGS ||--o{ EVIDENCE_FINDING_MEMBERS : contains
  EVIDENCE_CLUSTER_PAIRS ||--o{ EVIDENCE_CLUSTER_GROUPS : groups
  EXTERNAL_NOTICES ||--o{ EXTERNAL_LOTS : contains
  EXTERNAL_NOTICES ||--o{ EXTERNAL_INTERPRETATIONS : interpreted_as
  AI_USAGE ||--o{ EXTERNAL_INTERPRETATIONS : meters
  AI_USAGE ||--o{ EVIDENCE_CLUSTER_PAIRS : meters
```

Expanded diagrams and boundaries are in [`docs/architecture.md`](docs/architecture.md).

## Technology stack

| Layer          | Technology                                                        |
| -------------- | ----------------------------------------------------------------- |
| Application    | Next.js 16 App Router, React 19, TypeScript                       |
| Styling        | Tailwind/PostCSS plus custom Wakaply CSS                          |
| Localization   | next-intl, nine locales, RTL                                      |
| Data           | PostgreSQL, Drizzle ORM, postgres.js, RLS                         |
| Authentication | Supabase Auth adapter, Google OAuth/PKCE, encrypted sessions, MFA |
| Validation     | Zod, JSON Schema, server-side allowlists                          |
| AI             | Server-only Fireworks Chat Completions adapter                    |
| Maps           | Locally bundled SVG world paths                                   |
| Classification | CPV 2008 division vocabulary                                      |
| Testing        | Node test runner, Playwright, disposable PostgreSQL harnesses     |
| CI             | GitHub Actions, Dependabot                                        |

## Repository layout

```text
.
├── .github/                 CI, Dependabot, PR and issue templates
├── .githooks/               Optional local pre-commit hook
├── db/migrations/           Additive SQL migrations 0001–0018
├── docs/                    Architecture, deployment, privacy, AI, phase logs and assets
├── public/                  Logo, attribution notices and static assets
├── scripts/                 Migration, verification and preview harnesses
├── src/
│   ├── ai/                  Fireworks adapter, config, diagnostics, usage service
│   ├── app/                 Next.js routes and API handlers
│   ├── components/          Shared UI and geographic components
│   ├── demo/                Fictional demonstration fixtures
│   ├── domain/              Shared domain models and exact decimal helpers
│   ├── evidence/            Public evidence, clustering, reports and discovery
│   ├── external/            TED connector, CPV vocabulary and external interpretation
│   ├── features/            Client feature components (discover, simulator)
│   ├── i18n/                Locale configuration and messages
│   ├── insights/            Business demand insights and review
│   ├── matching/            Evidence-aware matching and validation
│   ├── phase2/              Persistence, auth, workspaces and business operations
│   ├── services/            Client/server service helpers
│   ├── storage/             Local persistence adapters
│   └── validation/          Shared validation helpers
├── tests/                   Unit, integration, browser and fixture suites
├── CONTRIBUTING.md
├── JUDGES.md
├── SECURITY.md
├── THIRD_PARTY_NOTICES.md
└── README.md
```

## Database architecture and migration strategy

- PostgreSQL is the source of truth for accounts, organizations, requests, missed sales, consent, moderation, public evidence, external observations and AI usage.
- `wakaply_runtime` is a restricted role; `wakaply_migrator` owns and migrates the schema.
- RLS and narrowly scoped security-definer functions enforce actor, organization, role and AAL boundaries.
- Migrations `0001` through `0018` are additive and checksum-tracked. Previously applied migrations are never edited.
- The `ai_budget` singleton serializes reservations and settlement across processes.
- The disposable preview harnesses create isolated PostgreSQL clusters and never modify existing development or test databases.

## Authentication and authorization

- Supabase Auth adapter supports email/password and Google OAuth with S256 PKCE.
- Sessions use encrypted cookies, access-token refresh and refresh-token rotation.
- Mutation routes validate same-origin requests and rate limits.
- Administrator operations require a platform-admin profile and AAL2 MFA.
- Organization roles: owner, manager, contributor and viewer. Viewers are read-only; owners manage membership; managers manage contributors/viewers and exports.

## Privacy and responsible AI

- Separate domains for fictional data, private requests, business records, external procurement, public evidence and AI interpretations.
- No automatic publication or automatic analysis of existing records.
- Explicit, independent and revocable consent for personal, analysis, aggregation and external AI processing.
- AI payloads are minimized to approved structured metadata; raw customer text, identities, contact details, exact addresses and credentials are excluded.
- AI output is labeled, validated, budgeted and subject to human review.
- Public aggregates require independent consent, moderation, thresholds and explicit administrator publication.
- Raw provider responses, API keys and authorization headers are never exposed to browsers or logs.

See [`docs/privacy.md`](docs/privacy.md), [`SECURITY.md`](SECURITY.md) and [`docs/ai.md`](docs/ai.md).

## Nine supported languages and RTL

English (`en`), Chinese (`zh`), Spanish (`es`), French (`fr`), Arabic (`ar`), Hebrew (`he`), German (`de`), Korean (`ko`) and Japanese (`ja`).

- Arabic and Hebrew use RTL layout and reading order.
- Dates, numbers and currencies are localized while decimal calculations preserve precision.
- Country labels and ordering are resolved on the server to avoid Node/browser ICU hydration differences.
- Responsive checks cover desktop, tablet, 375px and 320px mobile widths.

## Prerequisites

- Node.js **22.18+** and npm
- Optional PostgreSQL for persistence, workspaces, public evidence and external sources
- Optional Supabase project for production authentication and MFA
- Optional Fireworks API credentials only when AI is explicitly approved

## Installation and configuration

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

The development server uses port **3001**. Never commit `.env.local`; `.env.example` contains placeholders only. All AI, synchronization and publication switches default to off.

Optional local database setup:

```powershell
npm run db:setup
npm run db:migrate
npm run db:migrate -- --test
npm run test:db
```

## Environment variable reference

| Variable                                                               | Default / placeholder   | Purpose                                                      |
| ---------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------ |
| `WAKAPLY_AUTH_MODE`                                                    | `off`                   | `off`, `test` or `supabase`. Production must use `supabase`. |
| `WAKAPLY_ORIGIN`                                                       | `http://localhost:3001` | Exact origin for same-origin checks and links.               |
| `WAKAPLY_DATABASE_URL`                                                 | empty                   | Restricted runtime connection.                               |
| `WAKAPLY_MIGRATION_URL`                                                | empty                   | Trusted migrator connection.                                 |
| `WAKAPLY_TEST_DATABASE_URL` / `WAKAPLY_TEST_MIGRATION_URL`             | empty                   | Dedicated test database connections.                         |
| `WAKAPLY_SESSION_KEY`                                                  | empty                   | Base64url encoding of exactly 32 random bytes.               |
| `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY`                            | empty                   | Server-side Supabase Auth configuration.                     |
| `WAKAPLY_TEST_MAIL` / `WAKAPLY_TEST_AUTH_DEBUG`                        | `off`                   | Test-only local preview controls.                            |
| `WAKAPLY_AI_ENABLED`                                                   | `off`                   | Global AI opt-in.                                            |
| `WAKAPLY_INSIGHTS_ENABLED`                                             | `off`                   | Organization insight analysis opt-in.                        |
| `WAKAPLY_PUBLIC_CLUSTERING_ENABLED`                                    | `off`                   | Public evidence clustering opt-in.                           |
| `WAKAPLY_PUBLIC_EVIDENCE_ENABLED`                                      | `off`                   | Public projection/API switch.                                |
| `WAKAPLY_TED_SYNC_ENABLED`                                             | `off`                   | External TED synchronization switch.                         |
| `WAKAPLY_TED_REUSE_REVIEWED`                                           | `no`                    | Operator confirmation of TED reuse terms.                    |
| `WAKAPLY_EXTERNAL_AI_ENABLED`                                          | `off`                   | External procurement AI interpretation opt-in.               |
| `WAKAPLY_AI_CAP_USD`                                                   | `0.25`                  | Shared AI spending cap, maximum `0.25`.                      |
| `FIREWORKS_API_KEY`                                                    | empty                   | Server-only Fireworks credential when AI is enabled.         |
| `FIREWORKS_MODEL` / `FIREWORKS_PRICING_MODEL`                          | empty                   | Exact model and matching pricing model.                      |
| `FIREWORKS_INPUT_USD_PER_MILLION` / `FIREWORKS_OUTPUT_USD_PER_MILLION` | empty                   | Positive explicit USD rates.                                 |
| `FIREWORKS_MAX_INPUT_TOKENS` / `FIREWORKS_MAX_OUTPUT_TOKENS`           | `256` / `32`            | Conservative token ceilings.                                 |
| `FIREWORKS_TIMEOUT_MS`                                                 | `8000`                  | Whole-request timeout.                                       |

## Local development

| Page                     | Route                              |
| ------------------------ | ---------------------------------- |
| Home                     | `/en`                              |
| Discover examples        | `/en/discover`                     |
| Published demand         | `/en/discover?view=published`      |
| Sample report            | `/en/discover/shared-cold-storage` |
| Express a need           | `/en/express-a-need`               |
| For businesses           | `/en/for-businesses`               |
| Workspace                | `/en/workspace`                    |
| Business demand insights | `/en/workspace/business/insights`  |
| Administration           | `/en/workspace/admin`              |
| Cluster review           | `/en/workspace/admin/clusters`     |
| External sources         | `/en/workspace/admin/external`     |

Isolated preview harnesses (disposable PostgreSQL, mocked auth/providers, no live inference):

```powershell
npm run evidence:preview -- C:\path\to\postgresql\bin --external
npm run evidence:preview -- C:\path\to\postgresql\bin --external-live
npm run evidence:preview -- C:\path\to\postgresql\bin --external-live --external-ai-review
```

The live modes require network access and explicit operator action. The manual AI review preview keeps the app running, does not call Fireworks automatically and halts the shared budget after the first interpretation.

## Available commands

| Command                                         | Purpose                                            |
| ----------------------------------------------- | -------------------------------------------------- |
| `npm run dev`                                   | Start Next.js development server on port 3001.     |
| `npm run build`                                 | Production build.                                  |
| `npm run start`                                 | Start production server.                           |
| `npm run typecheck`                             | TypeScript check.                                  |
| `npm run lint`                                  | ESLint.                                            |
| `npm test`                                      | Unit tests.                                        |
| `npm run test:browser`                          | Playwright browser tests.                          |
| `npm run db:setup` / `db:verify` / `db:migrate` | Local database provisioning and migrations.        |
| `npm run test:db`                               | Disposable PostgreSQL integration suite.           |
| `npm run ai:check`                              | Local AI configuration check without inference.    |
| `npm run ai:evaluate`                           | Offline semantic benchmark evaluation.             |
| `npm run evidence:preview`                      | Isolated external/public evidence preview harness. |
| `npm run auth:preview`                          | Isolated authentication preview.                   |

Windows users can use the npm commands directly; `Makefile` wraps the same targets for Unix-like environments.

## Testing and verification

```powershell
npm test
npm run typecheck
npm run lint
npm run build -- --webpack
```

Latest verified development results:

- **116 unit tests passed**
- **19 disposable PostgreSQL integration tests passed**
- **2 Playwright external preview tests passed** (including mocked AI review controls)
- TypeScript, ESLint and Webpack production build passed
- Additional browser suites and screenshots are documented in `docs/phase-3.md`, `docs/nexus-log.md` and `test-results/`

Automated checks use fictional fixtures, mocked authentication and mocked Fireworks responses. No live inference or paid credits are consumed by the automated suites.

## Deployment

Wakaply is hosted on Vercel at [wakaply.vercel.app](https://wakaply.vercel.app/en). See [`docs/deployment.md`](docs/deployment.md) for runtime requirements, environment variables, database provisioning, Supabase/MFA setup, service activation and release checks.

`.github/workflows/ci.yml` runs clean dependency installation, TypeScript, ESLint, unit tests, production build and database-free browser checks. PostgreSQL integration tests are intentionally local/disposable because they require dedicated roles and databases.

## Known limitations

- External AI interpretation is implemented and mocked but **not live-verified with Fireworks**.
- TED ingestion is search-only and notice-level; no XML downloads, lot relationships, budgets, deadlines or revision links from search-only imports.
- Business semantic matching has live fictional-benchmark results, but accuracy is limited and human review is mandatory.
- A hosted homepage does not imply that protected workspaces or optional services are enabled. This update does not enable scheduled synchronization or automatic publication.
- Public evidence publication thresholds and invalidation behavior are implemented, but real-world evidence is not published.
- Geographic visualization uses a generalized bundled basemap, not authoritative live boundaries.
- CPV coverage is a limited division vocabulary; review current European Commission reuse terms before external redistribution.
- Automated sanitization and thresholding reduce risk but do not guarantee anonymity.

## Roadmap

- Controlled live external AI interpretation with operator approval
- Broader CPV/eForms coverage and controlled scheduled TED synchronization
- More multilingual evaluation benchmarks and human calibration
- Production observability and backup verification
- Additional discovery/reporting refinements and accessibility validation

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Use the pull request template and issue templates in `.github/`. Optional local pre-commit hooks are available in `.githooks/`; do not overwrite existing user hooks or change global Git configuration.

## Security

See [`SECURITY.md`](SECURITY.md) for responsible disclosure and security boundaries. Do not open public issues containing credentials, private records or exploit details. Wakaply does not claim security certifications.

## Licensing

The project license is proposed as MIT in [`LICENSE`](LICENSE), copyright 2026 **Mujeeb Adewale**. Review and confirm the license before public release. Third-party software, geographic boundaries, CPV vocabulary and TED data remain subject to their own licenses and terms; see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md), `public/world-map-notice.txt` and `public/cpv-vocabulary-notice.txt`.

## Acknowledgments and authorship

- **Creator and solo developer:** Mujeeb Adewale
- **AI development tools:** OpenAI Codex and Fireworks Nexus Auto
- **Runtime AI provider:** Fireworks AI (optional, server-only, disabled by default)
- **Public data sources:** TED / Publications Office of the European Union and CPV 2008 division vocabulary
- **Open-source ecosystem:** Next.js, React, TypeScript, PostgreSQL, Drizzle, next-intl, Zod, Playwright and other dependencies listed in `THIRD_PARTY_NOTICES.md`

**AI-assisted development disclosure:** OpenAI Codex and Fireworks Nexus Auto assisted with implementation support, review, testing and documentation. The project creator remains responsible for architecture, security decisions, verification and final content. AI model output inside the product is never treated as verified fact; it is labeled, budgeted, validated and subject to human review.

See [`JUDGES.md`](JUDGES.md) for the four-minute evaluation walkthrough and [`docs/architecture.md`](docs/architecture.md) for detailed architecture.
