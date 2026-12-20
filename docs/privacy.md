# Privacy and Responsible AI

Wakaply is designed to collect the minimum evidence needed to compare demand while preserving consent, tenant isolation and human judgment.

## Data domains

| Domain | Contents | Visibility |
| --- | --- | --- |
| Fictional demonstrations | Authored examples in `src/demo/` | Publicly viewable and clearly labeled as fictional |
| Private personal requests | User-entered requests and local/account records | Owner and authorized administrators only |
| Business missed sales | Organization-scoped demand records | Organization members by role |
| External procurement | Allowlisted TED search metadata | Private administrators only |
| Public evidence | Consented, moderated, thresholded aggregates | Public only after explicit publication |
| AI interpretations | Validated structured suggestions | Authorized administrators/reviewers only |

These domains are not interchangeable. External procurement notices do not count as Wakaply contributors, and AI results do not become verified facts.

## Consent and withdrawal

- Personal, internal-analysis, public-aggregation and external-AI permissions are independent.
- New permissions are unchecked by default and require an explicit action.
- Consent can be withdrawn. Withdrawal, deletion, fulfillment, material edits or moderation reversal invalidate affected eligibility.
- Public aggregates that fall below thresholds are suppressed and removed from public retrieval.
- Previously copied or downloaded public data is outside Wakaply's control.

## Tenant and role isolation

PostgreSQL RLS and restricted security-definer functions enforce organization and role boundaries. Administrators require AAL2 MFA. The runtime database role cannot own tables or bypass RLS.

## AI data minimization

- Business insight analysis sends approved structured descriptors, not raw request text or customer identities.
- Public clustering sends reviewed descriptors, not original wording or contributor identity.
- External interpretation sends allowlisted procurement metadata and candidate indices, not publication identifiers, contact details, budgets or private records.
- API keys, prompts, raw provider responses and authorization headers are not returned to browsers or logged.
- Structured output is validated with JSON Schema, Zod and semantic consistency checks.
- AI is disabled by default; automatic retries and model fallbacks are not implemented.

## Public evidence safeguards

- Independent consent, moderation and administrator publication are required.
- Minimum distinct-contributor thresholds prevent small-group disclosure.
- Geographic and budget breakdowns are suppressed when unsupported.
- Related and uncertain observations remain separate from equivalent totals.
- Repeated records are not described as unique customers.
- Publication and AI switches default to off.

## Limitations

Automated sanitization and thresholding reduce risk but do not guarantee anonymity. Operators must review source terms, retention, access logs, backups and legal obligations before production use. Wakaply does not claim security certifications or automated anonymity guarantees.
