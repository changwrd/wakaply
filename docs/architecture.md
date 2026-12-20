# Wakaply Architecture

Wakaply is a Next.js App Router application with a PostgreSQL evidence domain. The implementation keeps fictional demonstrations, private requests, business records, external procurement observations, public evidence and AI interpretations in separate boundaries.

## High-level system architecture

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

Server components read authorized data and resolve locale-sensitive labels. Client components handle interactive filters, the world map, scenario simulation, review controls and form state. No API key is sent to the browser.

## End-to-end demand discovery workflow

```mermaid
flowchart LR
  A[Request or missed-sale record] --> B[Normalize and validate]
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

The workflow never turns a request into a sale, a contributor count into a customer count, or an AI suggestion into a confirmed relationship.

## AI processing and human review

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

The provider receives only approved structured metadata. Raw prompts, provider responses, credentials and authorization headers are never returned to browsers or written to diagnostic logs.

## Evidence eligibility and publication lifecycle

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

Public publication is separate from moderation, cluster confirmation and AI interpretation. The minimum distinct-contributor threshold is five; related and uncertain observations are excluded from equivalent totals.

## External TED ingestion and interpretation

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

XML downloads are not used by the connector. Search-only observations are notice-level and do not infer lot relationships, budgets, shortages, consumer demand or purchasing commitments. The external AI path is implemented and mocked; live Fireworks validation remains unverified.

## Simplified database relationships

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

The ER diagram is intentionally simplified. Migrations `0001` through `0018` are additive and checksum-tracked; they define the authoritative constraints, RLS policies and security-definer functions.

## Database and migration strategy

- PostgreSQL is accessed through Drizzle ORM and `postgres.js`.
- `wakaply_runtime` is a restricted runtime role. It cannot own tables or bypass RLS.
- `wakaply_migrator` owns the schema and applies ordered migrations. The runtime role cannot assume the migrator role.
- RLS is enabled on private and public evidence tables. Sensitive operations use narrowly scoped security-definer functions with explicit actor/AAL checks.
- Migrations are applied in order by `scripts/migrate.mjs`; previously applied migrations are never edited.
- The shared `ai_budget` singleton serializes reservations and settlement across processes. `ai_usage` records model, prompt version, ceilings, rates, reserved cost, observed tokens and settled cost.

## Authentication and authorization

- The Supabase Auth adapter supports email/password and Google OAuth with S256 PKCE.
- Sessions use encrypted cookies, access-token refresh and refresh-token rotation.
- Administrator operations require a platform-admin profile and AAL2 MFA.
- Organization roles are owner, manager, contributor and viewer. Owners manage members; managers manage contributors/viewers; viewers are read-only.
- Mutation routes validate same-origin requests and rate limits.

## External boundaries

- **Fictional demonstrations:** authored in `src/demo/`; never written to PostgreSQL or mixed with public evidence.
- **Private business records:** organization-scoped missed sales and requests; never automatically published.
- **Public evidence:** derived only from independently consented, approved, eligible first-party contributions with thresholds.
- **External procurement:** stored in separate external tables and never counted as Wakaply contributors.
- **AI results:** private, labeled, budgeted and subject to human review; never published automatically.
