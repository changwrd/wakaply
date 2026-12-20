# AI Integration and Cost Controls

Wakaply uses Fireworks AI as an optional, server-only provider for bounded structured classification and interpretation. AI is disabled by default.

## Adapter

The server adapter is in `src/ai/`. It calls the official Fireworks Chat Completions endpoint with:

- explicit model and matching pricing configuration
- JSON Schema response format
- independent Zod and semantic validation
- configurable input/output token ceilings and whole-request timeout
- bounded response reading and sanitized errors
- no automatic retries and no model fallback

## Model profiles

- `category-echo-v1` is the minimal configuration smoke check.
- `external-demand-deepseek-v1` uses `accounts/fireworks/models/deepseek-v4p1-flash-1214` with `reasoning_effort: "none"`.
- Public clustering and business insight profiles use controlled descriptors and evidence-aware validation.

The configured model must match the priced model. Unknown pricing is rejected rather than assumed zero.

## Spending and caching

- `ai_budget` is a PostgreSQL singleton shared by all AI paths.
- Before dispatch, a conservative maximum reservation is committed against the configured cap (initial maximum **$0.25**).
- `ai_usage` records model, profile, token ceilings, rates, reservation, observed tokens, estimated cost and timestamps.
- Valid usage settles the reservation; missing usage keeps the hold; over-limit usage halts further dispatch.
- Cached results are returned only within the authorized scope and profile.
- External interpretation halts the preview budget after the first recorded request in the manual review harness.

## Verified status

- **Live-verified:** DeepSeek V4.1 Flash 1214 with reasoning disabled was evaluated on fictional multilingual matching benchmarks. Accuracy is limited and human review is mandatory.
- **Mocked only:** External procurement AI interpretation, including approval, cost confirmation, caching, review controls and budget exhaustion, is tested with mocked provider responses and disposable PostgreSQL.
- **Not verified live:** External AI interpretation has not been executed against live Fireworks inference.

## Activation

AI requires explicit server configuration and opt-in switches. External interpretation additionally requires:

```text
WAKAPLY_AI_ENABLED=on
WAKAPLY_EXTERNAL_AI_ENABLED=on
```

Keep these off unless an operator has reviewed model terms, pricing, data boundaries and the approved budget. The manual preview harness does not call Fireworks automatically.
