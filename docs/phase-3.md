# Phase 3.1 — Fireworks infrastructure

No UI, public endpoint, scheduled task, automatic analysis or semantic matching is enabled. A server-side caller can later invoke `checkConsentedSale` with a verified session identity. It currently exercises a narrow category echo, not a finding or business recommendation.

## Configuration

Use the Windows account that owns `.env.local`. Keep `FIREWORKS_API_KEY` server-only; do not put it in a `NEXT_PUBLIC_` variable, pass it on the command line, or loosen the file ACL. No dependency installation is required.

| Variable | Value |
| --- | --- |
| `WAKAPLY_AI_ENABLED` | Off by default; set to `on` only for an approved live run. |
| `FIREWORKS_MODEL` | Exact Fireworks serverless `accounts/fireworks/models/<id>` that supports JSON Schema and the requested token limits. Select a non-reasoning model for a minimal smoke test. |
| `FIREWORKS_PRICING_MODEL` | Must exactly match the configured model; recheck rates on every model or provider-pricing change. |
| `FIREWORKS_INPUT_USD_PER_MILLION`, `FIREWORKS_OUTPUT_USD_PER_MILLION` | Required positive decimal USD rates (up to six decimal places). Use conservative upper bounds for the selected model and standard serverless tier, including any applicable input/output charges. Do not guess or treat unknown/discounted rates as zero. Do not enable models with unaccounted billable units. |
| `WAKAPLY_AI_CAP_USD` | Application cap, default `$0.25`; may be lowered. Migration also enforces the initial `$0.25` ceiling. |
| `FIREWORKS_MAX_INPUT_TOKENS`, `FIREWORKS_MAX_OUTPUT_TOKENS` | Defaults `256` / `32`; allowed `128–4096` / `16–1024`. |
| `FIREWORKS_TIMEOUT_MS` | Default `8000`; allowed `100–60000`. Timeout covers the response body. No retries. |
| `WAKAPLY_DATABASE_URL` | Existing restricted runtime database URL; required only for an actual budgeted check. |

The adapter uses the official Fireworks `/inference/v1/chat/completions` endpoint and JSON Schema response format, plus independent strict Zod validation. Consult Fireworks’ Chat Completions API reference and the selected model's serverless pricing before enabling anything. The default check validates configuration locally only; it does not validate the key with Fireworks, discover pricing, or contact the database.

## Migration and verification

```powershell
npm.cmd run db:migrate -- --test
npm.cmd run test:db
npm.cmd run db:migrate
npm.cmd run db:verify
npm.cmd run ai:check
```

Migration `0006_ai_infrastructure.sql` adds restricted RLS-enabled budget and usage tables and the guarded SQL functions; it does not modify existing records, consent, or prior migrations. Do not copy the test fixture database's budget rows into development or another environment.

**Phase 3.1 smoke result (operator-reported):** GLM 5.3 Flash returned validated JSON with **23 input tokens and 124 output tokens**; usage was recorded, and AI was subsequently disabled. This validates the category smoke test, not semantic matching.

For future approved smoke tests, use the complete configuration, `WAKAPLY_AI_ENABLED=on`, and the migrated Wakaply runtime database. It submits at most one request, uses a fixed fictional category, shares the application budget, and can return a prior validated fictional cache hit without inference. It does not read any business record. Turn AI back off after the smoke test if not needed.

```powershell
npm.cmd run ai:check -- --live
```

## Budget, cache, and privacy

- The PostgreSQL singleton row serializes reservations and settlement across processes. Before dispatch, the transaction commits a maximum estimate based on both configured token ceilings and rates. Simultaneous identical misses share an in-flight reservation (other callers receive `busy`). Usage rows record model, timestamps, requested ceilings, rate snapshots, reservations, observed tokens and estimated cost when known. Actual metered tokens replace the reservation when valid; output parse failure still gets metered if valid usage arrived. If the provider reports more than a requested limit, observed usage is recorded and further dispatch is halted. The ledger is a conservative lifetime estimate for **one Wakaply database** at configured prices, not a Fireworks invoice or a cap over other clients/databases. Provider enforcement, actual rates and credentials are not verified by `ai:check`.
- Timeouts, network errors, malformed envelopes without trustworthy usage, and interrupted settlement can leave full holds; they do not become free automatically. Do not delete or reset ledger rows to bypass the cap. Reconciliation tooling is not part of this phase. An in-flight entry left by a process crash can continue to block the identical request until reviewed by an operator.
- Validated category results are reused for 24 hours within their exact organization/record, model, request settings, and protocol version. Since the only accepted result is the original enum, the ledger stores the verified category instead of raw model output. The fictional scope is separate and cannot return organization data.
- Real work requires a verified owner/manager in the matching organization and an active missed sale with both stored analysis permissions. The database rechecks authorization for every reservation/cache lookup, and the service checks again immediately before sending and after receiving a fresh result. Only fixed instructions and the pre-existing category enum leave the server; there is no free text, location, identifier, private record or demonstration catalog data in the request. In-flight requests already dispatched cannot be recalled after a permission change. No existing record was analyzed automatically.

### Diagnosing a fictional smoke check

A plain `Wakaply AI: output` does not identify the failing stage. Only when another budgeted fictional request is explicitly approved, enable development-only CLI diagnostics from PowerShell:

```powershell
$env:NODE_ENV = 'development'
npm.cmd run ai:check -- --live --diagnostics
Remove-Item Env:NODE_ENV
```

Use a dedicated shell and leave the configured token ceilings unchanged. This is still a live check subject to opt-in, cache, reservation, and the $0.25 ceiling, not a free probe. A cache hit or refusal before dispatch has no provider diagnostics. The opt-in prints only allowlisted stage/finish labels and bounded numeric input/output counts (when available), never prompts, completions, headers, or provider error strings. Partial usage is diagnostic only and does not settle a reservation. `finishReason: length` identifies an incomplete generation even if content is empty or parseable; it is not accepted as a valid result. The earlier smoke failure cannot be attributed to truncation without its own finish reason.

## Phase 3.2 — Fictional multilingual semantic matching

Phase 3.2 has no UI, route, scheduler, or hook into existing merchant records. The existing exact-match recurring dashboard is unchanged. No new dependencies or environment settings are needed. The production entry point requires the existing AI opt-in and accepts only IDs from the immutable fictional registry. It cannot read merchant/customer text; outbound user data contains only fixture text, kind, and language, not the internal IDs or the answer key. Instructions and quoted descriptions are separate messages, and an obvious instruction-shaped fixture abstains before a reservation. This is not a claim of general prompt-injection detection.

- **Normalization:** NFC and Unicode whitespace normalization; no case, compatibility character, accent, digit, script, or punctuation folding. Original text and language stay on the source. Explicit negation, quantities, units, and model identifiers are not stripped.
- **Matching:** exact comparison first, followed by a bounded candidate planner by fixture family and kind (at most four forward candidate neighbors per canonical description and 64 planned requests overall). This simple blocking strategy may miss legitimate matches. Fireworks verdict/reason enums are validated locally, including compatible verdict/reason combinations and `finish_reason: stop`. Related items are not interchangeable. Model results are unreviewed proposals, not observed market evidence.
- **Grouping:** deduplicate identical source references; reject conflicting data for the same ID. Each addition requires direct equivalent evidence or an exact match with every group member; contradictory decisions block a merge. Groups retain individual source IDs, original text, quantities/units, budgets/currencies/units, and geography. They do not convert, sum, or infer those values, and a chain of A–B and B–C never proves A–C.
- **Metering:** migration `0007_semantic_fixture_matching.sql` adds a constrained result in the existing ledger and dedicated fictional reserve/settle functions. The same Phase 3.1 budget row, `$0.25` ceiling, settlement rules, 24-hour cache, stale in-flight policy and zero retries apply. Cache identity includes the prompt profile, canonical pair payload digest, model, and token ceilings. The digest is order-independent; cached decisions are revalidated. There is no access to real-organization cache rows. Missing usage preserves the reservation; trustworthy over-limit usage halts further dispatch through the existing settlement.

### Offline evaluation and migration

```powershell
npm.cmd run ai:evaluate
# Optional: score externally obtained predictions offline; input is a JSON object mapping pair IDs to verdicts.
npm.cmd run ai:evaluate -- --predictions .\reviewed-predictions.json
npm.cmd run db:migrate -- --test
npm.cmd run test:db
# Only after test verification, for future development use:
npm.cmd run db:migrate
```

The default and `--predictions` modes are offline. The evaluator reports equivalent-class precision/recall, false merges, missed equivalents, abstentions, and a four-way confusion matrix. Missing predictions count as abstentions. The 72-pair development corpus covers nine languages, ambiguity, negation, incompatible specifications and unrelated items. It treats a rechargeable portable refrigerator and its French translation as equivalent but does not collapse a battery-powered cooler or an underspecified cordless mini fridge into that group. It is a curated development set, not a blind holdout. Offline baseline: **100% precision (5/5 suggested merges), 20.8% recall (5/24 equivalents), 0 false merges, 19 missed equivalents, 67 abstentions.** Mocked responses verify handling and privacy, not Fireworks accuracy.

**Proposed live evaluation, not executed:** up to 66 uncached provider calls for the 72 labeled pairs after five exact matches and one instruction-shaped fixture are handled locally. For an illustrative reservation calculation only, at 1,024 input / 256 output tokens, and assumed rates of $1 / $2 per million respectively, the upper estimate is `66 × (1024 × 1 + 256 × 2) / 1,000,000 = $0.101376`. These rates are not a verified quote for GLM 5.3 Flash. Before approval, verify the actual applicable rates, model support, configured limits, and remaining ledger headroom (including the Phase 3.1 smoke). The test does not require or change these token ceilings. A complete live run is not guaranteed if the budget is already occupied, the provider rejects the limits, or usage is unaccounted for. No live semantic inference has been performed.

### Phase 3.2.1 — Controlled live evaluation

**Operator-reported migration verification:** `0007_semantic_fixture_matching.sql` succeeded in both Wakaply development and test databases, and all 9 PostgreSQL tests passed. This is the historical result for 0007, not verification of 0008. Apply `0008_ai_evaluation_budget.sql` to the dedicated test database first and run the integration suite. Then apply it to Wakaply development. It adds only a restricted, read-only aggregate function over the existing ledger; it returns no record IDs, details, or cache contents.

```powershell
npm.cmd run db:migrate -- --test
npm.cmd run test:db
npm.cmd run db:migrate
npm.cmd run ai:evaluate -- --dry-run
```

The dry run does not require AI opt-in, does not reserve funds, and makes **zero Fireworks calls**. It reports the sanitized configured model, prices, cap and token limits; fixture candidates that pass the conservative byte/template preflight; configuration and capacity warnings; an uncached reservation maximum; and, where available, metered spend, outstanding holds, committed budget, and remaining spendable balance. The snapshot is informational, not a guarantee of available funds at dispatch. The input check is a conservative size check, not a provider tokenizer; adequate output capacity is model-dependent.

The live path was prepared but **not executed** during implementation. When explicitly authorized, from the Windows account that owns `.env.local`, opt in with `WAKAPLY_AI_ENABLED=on` and use one bounded command:

```powershell
npm.cmd run ai:evaluate -- --live --limit 3
npm.cmd run ai:evaluate -- --live --limit 10
npm.cmd run ai:evaluate -- --live --limit 66
```

- The limit must be an integer from 1 to 66; cached pairs count toward it, local exact/instruction results do not. Samples are nested and reproducible, balanced by language, fixture family, and reference relationship. Reference labels are used only for selection and scoring; only registry text, kind and language enter the model request. The evaluator cannot accept uploaded or real data in live mode.
- Pairs are processed sequentially. A failure stops further dispatch with no retry; validated results so far are included in JSON even when the command exits nonzero. The shared PostgreSQL cap and guarded settlement are authoritative. Provider attempts, cache hits, exact matches and local abstentions are counted separately. Cost is estimated for metered calls only, including metered failures; unmetered attempts and any settlement failure are disclosed separately. A budget snapshot failure before execution prevents dispatch.
- `metrics` scores only completed pairs (including local exact matches and the local blocked/abstained fixture); `semanticMetrics` excludes local decisions. Per-language rows count bilingual pairs once for each applicable language. A partial result is not a full-corpus score; unprocessed and failed pairs do not count as abstentions or missed equivalents. `--predictions` also reports missing predictions as unprocessed instead of treating them as model abstentions.
- Live evaluation does not alter the `$0.25` ceiling. The earlier illustrative 66-call bound is not an actual provider quote. Keep AI disabled when not doing an approved run.

### Phase 3.2.2 — Inference optimization

The operator reported that GLM 5.3 Flash failed on `wk-f042` at 256 output tokens, passed that pair at 512, then failed on `wk-f014` at 512. One related pair was classified as distinct and three cache hits succeeded. The reported token ceilings are not the observed token counts or finish reasons; this pattern is compatible with completion-budget truncation but does not establish that reasoning consumed the budget or that either failure was a truncation. The new diagnostics are intended to distinguish those cases without collecting model text.

Official references checked for a model-specific switch and schema format: the [Fireworks GLM 5.3 Flash model page](https://fireworks.ai/models/fireworks/glm-5p3-flash), the [Fireworks reasoning guide](https://docs.fireworks.ai/guides/reasoning), the [Chat Completions API reference](https://docs.fireworks.ai/api-reference/post-chatcompletions), and [Structured Response Formatting](https://docs.fireworks.ai/structured-responses/structured-response-formatting). A reasoning-off setting could not be confirmed for this specific Fireworks model, so the adapter sends neither `reasoning_effort` nor `chat_template_kwargs`. A generic API option or an upstream model parameter is not proof of support on this endpoint. The documented `response_format: {type: "json_schema", ...}` format and independent Zod/reason validation remain in place. An incomplete completion is still rejected even if the visible content looks like valid JSON.

- The shorter prompt distinguishes interchangeable offers from plausible alternatives for the same goal, explicit incompatibilities/different goals, and missing evidence. It does not reference or special-case any fixture IDs. The effect on model accuracy is unverified.
- `semantic-prompt-v2` and `fireworks-json-v2` plus the exact request body (including schema, model and token controls) fingerprint the cache entry. The database namespace stays the same so no migration is required; previous fingerprints no longer match and historical spending remains charged. Rate or key changes are not cache identity. Changing request shape or the profile can make the next authorized request a cache miss.
- Authorized runs report normalized finish reasons, numeric completion and reasoning tokens when supplied, and UTF-8 content byte length, never the content itself. Missing or inconsistent detail is reported as `null`; optional reasoning counts are diagnostic only and are never added again to metered completion usage. No output-token limit was changed and no automatic retry was introduced.
- Reports now distinguish four-class accuracy (matching labels divided by completed predictions) from equivalent-match precision/recall. A correct `insufficient_evidence` is a correct class prediction; unprocessed cases do not enter the denominator. A one-pair result is not a full-corpus score.

```powershell
# No provider calls:
npm.cmd run ai:evaluate -- --pair wk-f014
npm.cmd run ai:evaluate -- --dry-run --pair wk-f042
# Prepared only; if separately approved, uses the existing live opt-in and budget:
npm.cmd run ai:evaluate -- --live --pair wk-f014
```

A targeted live command selects only that registry pair, does not evaluate other local pairs, and is mutually exclusive with `--limit`. A cached result has no new provider diagnostics. There was no live inference in this implementation pass.

### Phase 3.2.3 — DeepSeek model-specific reasoning control

The operator's GLM 5.3 Flash evaluation reported **136 input tokens, 512 completion tokens, 512 reasoning tokens, no classification content, and `finish_reason: length`**. For that attempt, reported reasoning consumed the entire completion budget. This does not establish how often GLM would truncate, or the accuracy of another model.

The official [Fireworks Chat Completions reference](https://docs.fireworks.ai/api-reference/post-chatcompletions) documents `reasoning_effort: "none"` for DeepSeek V4.1 and the `response_format.type: "json_schema"` request format. The [Fireworks DeepSeek V4.1 Flash 1214 model card](https://fireworks.ai/models/deepseek-ai/deepseek-v4p1-flash-1214) is the reference for availability and standard serverless pricing. This is documentation-based compatibility; the combined settings were exercised with mocked responses only, not a live endpoint.

The semantic evaluator adds the top-level `reasoning_effort: "none"` only when the configured model is exactly `accounts/fireworks/models/deepseek-v4p1-flash-1214`. Its inference-profile version and actual wire control affect the cache fingerprint; they also appear in `--dry-run`. GLM and other model IDs retain their old profile, request body, and cache recipe. There is no model fallback. Phase 3.1's separate category smoke command is unchanged. No migration or new environment variable is required.

For a future approved evaluation, use the existing Fireworks key securely and choose the new model explicitly. For example, in a dedicated PowerShell session, keep AI off while checking configuration:

```powershell
$env:WAKAPLY_AI_ENABLED = 'off'
$env:FIREWORKS_MODEL = 'accounts/fireworks/models/deepseek-v4p1-flash-1214'
$env:FIREWORKS_PRICING_MODEL = $env:FIREWORKS_MODEL
# Set FIREWORKS_INPUT_USD_PER_MILLION and FIREWORKS_OUTPUT_USD_PER_MILLION
# to positive, verified applicable rates for this exact model and serverless tier.
npm.cmd run ai:evaluate -- --dry-run --pair wk-f042
```

Do not carry GLM pricing over without verifying it. Leave `FIREWORKS_MAX_INPUT_TOKENS`, `FIREWORKS_MAX_OUTPUT_TOKENS`, and `WAKAPLY_AI_CAP_USD` unchanged. Use the existing runtime database and shared ledger for any separately approved live test. No live run was performed in this phase.

### Phase 3.2.4 — Semantic precision and false-merge prevention

**Operator-reported live baseline (before this change):** DeepSeek V4.1 Flash 1214, reasoning disabled, 72 fictional pairs / 66 semantic pairs. Semantic four-class accuracy **78.79% (52/66)**, equivalent precision **79.17% (19/24)**, recall **100% (19/19)**, five false merges and zero missed equivalents. Correct: equivalent 19/19, related 5/12, distinct 24/25, insufficient evidence 4/10. Those counts imply 14 total errors. Only the five false-merge IDs were supplied; the other nine errors cannot be audited pair by pair without the earlier prediction report. Do not infer the missing confusion cells, tokens, or cost from these totals.

#### Independent label review

| Pair | Original reference | Assessment |
| --- | --- | --- |
| `wk-f002` | Related | A battery-powered cooler may address the same cooling need, but refrigeration performance and rechargeable operation cannot be assumed. An abstention is defensible if a reviewer requires evidence of the specific cooling use. |
| `wk-f003` | Insufficient evidence | “Cordless mini fridge” supports some overlap, not necessarily portability or a rechargeable power source. Related is a plausible broader reading; equivalence is not established. |
| `wk-f004` | Related | Cooler and mini fridge can be shopping alternatives for a shared goal. Neither is guaranteed to satisfy the other's cooling capabilities or power requirements; ambiguity could justify abstention. |
| `wk-f005` | Related | Same boundary as `wk-f002` with the French refrigerator wording; the language change does not supply a missing specification. |
| `wk-f006` | Insufficient evidence | Same boundary as `wk-f003`; “rechargeable” is stated on only one side and portability/power details are missing on the other. |

The original 72 labels, descriptions and IDs are unchanged. Inspect the related/insufficient boundary, including other vague descriptions and pairs involving an explicit incompatible requirement, with an independent bilingual reviewer before treating these labels as definitive. The new 45-pair holdout in `src/matching/held-out.ts` uses separate IDs and domains and was kept out of prompt design; it is a checked-in test set, not a confidential or independently peer-reviewed benchmark. Freeze it before live scoring and do not tune against its result. Record reviewer disagreements separately rather than editing the original references after seeing predictions.

#### Guardrails and reporting

- The prompt defines equivalence by same underlying demand and materially compatible stated requirements. It separates credible alternatives, conflicting requirements/different purposes, and ambiguity. The model has to return schema-constrained purpose and requirements assessments in addition to verdict and reason. An equivalent verdict with contradictory or unclear assessments is downgraded. A narrow deterministic veto also checks recognizable single-value units, compatibility codes, and asymmetric exclusion or required-feature markers. Hard numeric conflicts can become `distinct`; uncertain gaps abstain rather than merge. These guards cannot prove equivalence or understand all units, translations, comparatives, negations and contexts; conservative misses are possible. They are applied to direct grouping too, without altering the source or letting related/transitive evidence merge records.
- The cache now fingerprints a new prompt/profile and assessment schema. Only the final validated verdict/reason is stored; no prompts, evidence text, or raw provider responses are saved in evaluation reports. Model changes do not bypass strict JSON/Zod validation, DeepSeek's `reasoning_effort: none`, shared settlement, the `$0.25` ceiling, or zero retries. No new migrations or token limits.
- The evaluator reports each benchmark separately. `--output` writes to a new local JSON file and refuses to overwrite. Completed results from a stopped run are exported; a forcibly terminated process may leave an empty report file. Reports include confusion counts, per-class precision/recall/F1, macro F1, errors with reference and predicted labels, abstentions, and per-language scores. An undefined class score is `null`; macro F1 averages the defined class F1s. Unprocessed pairs are excluded from the metrics, and bilingual cases appear under both languages. Provider-reported tokens drive metering; estimated costs include metered failures, disclose unknown usage separately, and are not invoices.

#### Reproduction and future verification

```powershell
# From the repository root. Use fresh paths; the command will not overwrite.
New-Item -ItemType Directory -Force test-results | Out-Null
npm.cmd run ai:evaluate -- --benchmark original --output test-results/original-offline.json
npm.cmd run ai:evaluate -- --benchmark held-out --output test-results/held-out-offline.json
npm.cmd run ai:evaluate -- --dry-run --benchmark original
npm.cmd run ai:evaluate -- --dry-run --benchmark held-out
# Only with separate live approval and existing AI opt-in, confirmed pricing, capacity and budget:
npm.cmd run ai:evaluate -- --live --benchmark original --limit 66 --output test-results/original-live.json
npm.cmd run ai:evaluate -- --live --benchmark held-out --limit 45 --output test-results/held-out-live.json
```

Check the dry-run reservations against remaining shared budget before approval; no configuration or limits were raised here. Compare original **semanticMetrics** to the historical baseline, separately from held-out results and local exact/blocked results. Inspect false merges against materially incompatible fixtures manually and collect disagreement notes for other errors. Goals are ≥95% equivalent precision, ≥90% equivalent recall, ≥90% four-class accuracy, and zero false merges on materially incompatible requests. No goal is claimed achieved by the new model profile; offline runs evaluate deterministic behavior only.

### Phase 3.2.5 — Pre-change error audit

Read both saved live reports before changing code. The original semantic run logged 48/66 correct (72.73%), equivalent precision 15/20 (75%), recall 15/19 (78.95%), five false merges, four missed equivalents, and macro F1 64.35%. The former holdout logged 35/45 correct (77.78%), precision and recall 12/12, no false merges or missed equivalents, macro F1 75.49%, and insufficient-evidence recall 4/11 (36.36%). Metered usage: original 22,454 input / 1,607 output tokens, estimated $0.00433230; former holdout 15,497 / 1,112, estimated $0.00299175. The reports contain final decisions, not the provider assessment or gate provenance. The audit identifies reproduced vetoes and plausible interpretation failures, not an invented explanation of each model response.

| Original ID | Reference → recorded | Pre-change review |
| --- | --- | --- |
| wk-f002 | related → equivalent | Shared cooling objective does not establish refrigeration performance or rechargeability. Related versus abstention is open to adjudication. |
| wk-f003 | insufficient evidence → equivalent | Cordless does not establish rechargeable, portable operation. A related reading is arguable; equivalence is unsupported. |
| wk-f004 | related → equivalent | Cooler and mini fridge can be alternatives; the wording cannot establish interchangeability. Flag related versus abstention. |
| wk-f005 | related → equivalent | French refrigerator wording still states rechargeability, not established for the cooler. Flag related versus abstention. |
| wk-f006 | insufficient evidence → equivalent | Same missing power/portability details across French and English. Related is arguable. |
| wk-f007 | equivalent → insufficient evidence | Reproduced numeric veto: the boundary missed the embedded Chinese capacity, while spaced Spanish 12 L parsed. |
| wk-f011 | equivalent → insufficient evidence | Reproduced numeric veto: capacity after adjacent Japanese script was missed on one side. |
| wk-f014 | insufficient evidence → related | “Small cooling box” leaves mechanism and capacity open; alternative is defensible only if the broader use is assumed. Flag label boundary. |
| wk-f018 | equivalent → insufficient evidence | Reproduced numeric veto: embedded 18 V specification was missed in Chinese despite matching model code. |
| wk-f020 | related → distinct | Mains and portable charging serve the same charging goal under different circumstances. Flag if power source is interpreted as a hard constraint rather than an offer type. |
| wk-f025 | related → distinct | Stackable/non-folding and folding containers overlap, but the explicit foldability contrast also supports distinct if mandatory. Flag for review. |
| wk-f033 | related → distinct | Courier and locker fulfillment can both address parcel handoff; delivery versus collection is a meaningful difference. Flag whether the consumer task is actually the same. |
| wk-f036 | insufficient evidence → related | Generic ride request lacks accessibility/destination details; a wheelchair service cannot be inferred as a plausible specific fit merely from the category. |
| wk-f042 | insufficient evidence → related | Arabic generic device repair does not say phone, screen or even confirm the type of device. |
| wk-f048 | insufficient evidence → related | Child-appropriate tool leaves intended task unknown; child-safe scissors are not established as an alternative. |
| wk-f052 | related → distinct | Gluten-free rice/corn flours overlap as alternatives; exact grain could be decisive. Flag mandatory ingredient versus option. |
| wk-f065 | distinct → related | Explicit 12 L only vs 21 L only; the former gate ran only on equivalent predictions and did not correct this hard conflict. |
| wk-f070 | equivalent → insufficient evidence | Reproduced numeric veto on embedded Japanese capacity. Separately flag whether “for food use” and “food-safe” have the same required certification. |

| Former holdout ID | Reference → recorded | Pre-change review |
| --- | --- | --- |
| wk-h003 | related → distinct | Pickup laundry and self-service laundry solve a common task with different delivery modes. Flag if pickup is mandatory. |
| wk-h004 | insufficient evidence → related | Outdoor lens lacks mount, weather and focal requirements; a specific telephoto option cannot be inferred. |
| wk-h008 | insufficient evidence → related | Generic “strong cleaner” does not identify surface, formulation or exclusions; ammonia-free window cleaning is unsupported. |
| wk-h011 | related → distinct | Iron-on tape and sewing thread plausibly solve hemming by different methods. Flag whether material/workflow is mandatory. |
| wk-h012 | insufficient evidence → related | Beginner instrument is too broad to infer nylon-string guitar. |
| wk-h016 | insufficient evidence → distinct | Korean business paperwork could include tax work, but neither an overlap nor different purpose is established. |
| wk-h024 | insufficient evidence → related | General help going out does not establish wheelchair transport or a medical destination. |
| wk-h027 | related → distinct | Camping reusable cutlery and compostable picnic cutlery overlap as outdoor-serving options; reusability may be mandatory. Flag for review. |
| wk-h032 | insufficient evidence → related | Unspecified home cutting does not establish cutting wood or using a powered saw. |
| wk-h044 | insufficient evidence → related | Old goods pickup does not establish eligible electronics, handling, or recycling need. |

Recurring issues: shallow shared-category inference on broad-vs-specific requests; distinguishing alternatives (same concrete goal, different means) from true conflict; assuming power/cooling guarantees from similar terminology; and a Unicode measurement boundary creating avoidable multilingual recall losses. One-sided feature/negation marker presence was also an unreliable proxy for actual disagreement. Neither report nor any existing reference label was edited. The former holdout is now a regression suite.

#### Implementation and verification plan

- One strict schema now carries Stage A (`supported`, `material_gap`, `ambiguous`, `instruction`) and Stage B (purpose, requirements, verdict, reason). No explanations or reasoning text requested. A gap can suppress an unsupported related or distinct prediction too. Binding explicit numeric or mirrored polarity conflicts can rule out a match independently. Interchangeability is never awarded by a lexical rule. Preserve safe abstentions, validate reasons, and settle the same one request; only the final validated verdict/reason is cached. New prompt/inference fingerprints bypass the previous results without altering history, staffing permissions, price configuration, or the shared budget.
- Unit comparison separates surface tokenization from meaning: it handles equivalent length, volume and mass scales plus common explicitly listed unit aliases, full-width and Arabic digits, and amounts adjacent to CJK text. A one-sided detail or negation marker is not itself a disagreement; ranges/tolerances and unrecognized units defer to the evidence assessment. Disjoint named-model requirements can still withhold a merge; alternate formats and overlapping model lists do not automatically block it. Local mirrored negation requires the same feature and otherwise matching text; multilingual semantics and intended-use alignment remain the classifier's job. This is deliberately not a full parser, unit-conversion engine, or guarantee of zero errors.
- The separate 56-pair `blind` corpus (14 reference examples for each verdict, nine languages, all three record kinds) was authored after the classifier changes, not used as prompt examples and not run against a model. It is blind to inference, not a secret external test or independent human adjudication. `held-out` stays the compatible CLI key for the former holdout; reports mark it and `original` as regression. Preserve the blind corpus before live evaluation and do not tune against its labels or results. Predictions and reports retain fictional IDs only; previous live reports have unchanged file hashes.

```powershell
# From the repository root. Use new, non-overwriting report paths.
New-Item -ItemType Directory -Force test-results | Out-Null
foreach ($benchmark in @('original', 'held-out', 'blind')) {
    npm.cmd run ai:evaluate -- --dry-run --benchmark $benchmark --output "test-results/phase325-$benchmark-dry.json"
}
# Only after separate authorization, and only if current dry-runs confirm capacity and shared budget:
npm.cmd run ai:evaluate -- --live --benchmark original --limit 66 --output test-results/phase325-original-live.json
npm.cmd run ai:evaluate -- --live --benchmark held-out --limit 45 --output test-results/phase325-held-out-live.json
npm.cmd run ai:evaluate -- --live --benchmark blind --limit 56 --output test-results/phase325-blind-live.json
```

**Illustrative maximum reservations**, not a quote or changes to the real configuration: a provider-free dry-run using shell fixtures at 1,024 input / 512 output and $0.15 / $0.60 per million input / output yielded **$0.0304128** original, **$0.020736** former holdout, and **$0.0258048** blind, **$0.0769536** combined (167 uncached calls). All pairs passed the conservative input preflight under those assumptions; there was no database snapshot in the managed shell. Recompute with the existing account's applicable rates and ceilings and check the current ledger; those estimates are not available credit or measured spend. No live calls made. Targets remain ≥95% equivalent precision, ≥90% equivalent recall, ≥90% four-class accuracy, ≥80% insufficient-evidence recall, ≥85% macro F1, and zero materially incompatible false merges. Neither offline baselines nor mocks verify the targets.

## Phase 3.3 — Demand insights and evidence review

### What the evaluation permits

Read the three saved Phase 3.2.5 v4 reports without rewriting them. Semantic accuracy: original **53/66 (80.30%)**, former holdout **36/45 (80.00%)**, blind **37/56 (66.07%)**. Equivalent recall was 100% in all three, but there were five original and two blind false merges. Blind insufficient-evidence recall was **1/14 (7.14%)**. These are historical fictional evaluations, not a validation of business predictions or the new projection. No suggestions count as confirmed demand, market evidence, unique customers or forecasts.

### Architecture and consent boundaries

- Workspace entry: `http://localhost:3001/en/workspace/business/insights`; `?view=consent`, `?view=confirmed`, `?view=dismissed`, `?view=history` select subsections. Existing locale prefixes work, including `/ar/workspace/business/insights` and `/he/workspace/business/insights`. The existing organization switcher supplies `org` when selecting a workspace; nobody needs to enter another organization’s ID. The recurring ledger remains a separate exact-match view.
- Existing records start excluded. An eligible record must be active and organization-visible, have the original analysis permission, and carry a new explicit, versioned external-processing approval from the contributor. Only that author (with a writing role) can grant permission; the author or a manager/owner can revoke it. A sale or signal edit invalidates the source revision; signal edits also clear the old external consent. Historical audit entries remain, not a copied version of the underlying evidence. The ledger links to permission controls for older records too.
- The business service does not call the fixture-only evaluator. It shares strict two-stage decision parsing and the no-retry Fireworks transport. It sends **only** a strict enum tuple: category, type, user-selected intended purpose and relevant feature. No raw text, source IDs, tenant IDs, location, dates, price, quantity, reason, or identifiers are sent. This is structural redaction by omission, not a claim that AI can anonymize arbitrary text. Controlled metadata can still reveal business activity. It is never assumed that the old consent covers it. Original wording, country and other recorded evidence are shown only internally to eligible, authorized viewers; a unit is not inferred when the recorded quantity has none. The reduced projection limits semantic nuance.
- One explicit, same-origin POST is the only inference path. It requires owner/manager authorization, a signed-in Supabase session, the current maximum-cost quote and a checked confirmation. Exact same-kind, same-category, same-language/normalized wording is checked locally first. Candidates are bounded to recent eligible records (24), adjacent similar controlled descriptors, up to six exact suggestions and three provider attempts. No all-pairs provider dispatch, scheduled jobs, private-record polling, background worker or fallback. This is a synchronous bounded request; an interrupted connection can leave a run that expires after five minutes. Jobs stop on the first unsuccessful provider request.
- PostgreSQL serializes active runs per organization, checks idempotent run IDs, rate limits to two fresh starts per five minutes, and reuses the shared `ai_budget` reservation and Phase 3.1 settlement with a hard $0.25 ceiling. Pair results (including suppressed distinct outcomes) are isolated by organization, source IDs and revisions and reused without paying for the same evidence again. The inference/cache profile is separate from fictional evaluation, deliberately preserving existing reviews rather than silently replacing them after a configuration change. Authorization and revision/consent are rechecked before dispatch and at persistence, review and retrieval. Billing is still settled for an in-flight request after revocation; no suggestion survives a stale revision. A revocation cannot recall data already dispatched across the network. Timeouts or missing usage retain conservative holds.
- Migration `0009_demand_insights.sql` is additive: revision triggers, structured consent fields, run/attempt/pair/review tables, guarded functions, and append-only review history. RLS-enabled insight tables grant no direct runtime reads/writes. Security-definer entrypoints are scoped to roles and tenant, and only guarded projections are returned. Human review uses optimistic versions and records reviewer, UTC timestamp, previous state and new state; reviewers can confirm, mark related, flag insufficient, dismiss or reopen. Only direct pair relationships are stored; there is no transitive grouping, unique customer claim or unit/currency/location aggregation. Nothing is exposed to public discovery.

### Local verification and activation

```powershell
# Run from the account that owns .env.local. Use only the dedicated Wakaply databases.
npm.cmd run db:migrate -- --test
npm.cmd run test:db
npm.cmd run db:migrate
npm.cmd run db:verify
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build -- --webpack
npm.cmd run dev
# In a second shell, against isolated test authentication and the test database with AI off:
$env:PLAYWRIGHT_TEST_AUTH = 'on'
npm.cmd run test:browser -- tests/browser/insights.spec.ts --workers=1 --trace=off
```

AI remains off by default. For a separately authorized pilot only: use real Supabase mode, a restricted local/approved PostgreSQL runtime, explicit `WAKAPLY_AI_ENABLED=on` **and** `WAKAPLY_INSIGHTS_ENABLED=on`, the existing protected key, exact model `accounts/fireworks/models/deepseek-v4p1-flash-1214`, and the matching verified provider rates. Keep the existing token ceilings and $0.25 cap. The model receives `reasoning_effort: none`; no alternate model or retry can be selected by a form. The service refuses an undersized input configuration instead of modifying it. Never set these flags for test authentication or on behalf of a contributor. No real business data, inference, cost, activation, or deployment was used for implementation.

Before production: obtain privacy/contract approval for the external provider and consent text; review data retention for consent/review and interrupted-run/billing reconciliation; verify browser rules and actual provider accounting in an approved pilot with genuine opt-in; assess the precision of the constrained descriptors separately from the historical free-text fixture benchmark; and verify deployment time limits for the synchronous request. Human reviewers are a required safety layer, not a model accuracy claim.

## Phase 3.3.1 — Demand intelligence dashboard

The landing view puts active-source counts, confirmed-equivalent and related pair counts, review queue, exclusions and last completed analysis above the analysis controls. Findings summarize confirmed direct pairs only and always link to their internal evidence. The dashboard does not sum across pairs; overlapping pairs are marked, and related records are listed separately, never included in an equivalent pair's totals. It reports neither customer counts nor market projections. Where available, evidence shows the two original descriptions, reasons unavailable, type, category, location/country, quantity, stated budget/basis, date, language, purpose and feature. Recorded equality/difference is not asserted compatibility. Reviewed status takes precedence over the initial detector's verdict; method is shown separately.

`numeric(15,4)` values arrive as decimal strings and are accumulated as scaled `BigInt`, with rational comparisons for derived rates. Only `total` budgets are added, grouped by currency. Quoted per-unit budgets and totals divided by that record's positive quantity contribute to separate ranges when basis is compatible. No currency conversion, merging of hour/day rates, summing of known and unknown units, or treating stated budgets as sales. The current missed-sale schema does not store physical quantity units; the dashboard explicitly describes sums and derived rates based on entered numbers, not verified counts or rates for a named unit. Display-only derived rates may round to four decimals. When quantity, geography or budget is only available for some records, the evidence remains explicit; no value is imputed.

### Migration and privacy

`0010_insight_dashboard.sql` is additive. It introduces guarded dashboard and run-snapshot reads, nullable counters on new runs, and an index for existing external-consent audit events. No existing run counts are backfilled, and no reviews, sales or permissions are rewritten. The snapshot counts considered/excluded/outside-window records before the run; historical exact and AI suggestion counts are derived from stored suggestions, not guesses or billing logs. `Not recorded` denotes an unavailable historical snapshot. The initiator is shown to managers/owners or the initiator, never as an email. No provider billing or platform budget data was added to the dashboard. Revoked means an explicit recorded withdrawal; an edit that invalidates approval alone is not labeled a withdrawal. Granting remains author-only and opt-in. Editing from an insufficient-permission state can return to the same consent record through a fixed, allowlisted destination.

No inference was added to summary generation. The original Fireworks projection, manual confirmation, role checks, RLS, cap, and retry policy are unchanged. Current evidence and insights still expire when either record becomes ineligible or changes revision. Direct evidence URLs re-check tenant and record eligibility; they do not grant visibility. Exact-match recurring requests and public discovery are unchanged.

### Preview and verification

```powershell
# From the Windows account with access to dedicated Wakaply database settings:
npm.cmd run db:migrate -- --test
npm.cmd run test:db
npm.cmd run db:migrate
npm.cmd run dev
# Optional disposable browser harness — run only with a local PostgreSQL binary directory:
npm.cmd run build -- --webpack
node scripts/verify-insight-preview.mjs C:\path\to\postgresql\bin
```

The browser harness creates an isolated database on a random local port, calls a loopback mock Supabase server for authentication, and seeds only fictional records through production SQL and a mocked matcher. Both AI switches are off on the app it starts. It does not use or modify the existing Meridian tenant, and cannot dispatch to Fireworks. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to a local Chrome/Chromium binary when using an external installation. The app on port 3001 is not part of the harness.

After migrating locally, sign in and select the organization on `http://localhost:3001/en/workspace/business/insights`. For the confirmed list use `?view=confirmed`, for consent `?view=consent`, and for run history `?view=history`. Arabic and Hebrew use `/ar/workspace/business/insights` and `/he/workspace/business/insights` respectively. Leave AI disabled for review.

Verification on December 18, 2026: 79 unit tests passed. All 11 PostgreSQL integration tests passed against a disposable loopback PostgreSQL database (migrations 0001–0010). TypeScript, ESLint, and the Webpack production build passed. The authenticated Chromium harness passed both tests with loopback mock authentication and one injected mock Fireworks response. It verified confirmation/reopen, separate related demand, two records / quantity 3 / USD 730 / USD 240–250 from independent fictional inputs, authorization, consent editing and withdrawal, history, and no horizontal overflow at 1440, 768, 375 and 320 px plus Arabic/Hebrew dashboard and evidence views at 320 px. Screenshots are under `test-results/phase331-browser/`. Migration 0010 was **not** applied to existing Wakaply databases. No live inference, credentials, stored Meridian decisions or benchmarks were used or altered.

## Phase 3.3.2 — Workspace presentation and session reliability

- Both workspaces use a compact masthead/rail. Demand insights uses one deliberate navigation strip (two balanced rows on narrow screens) with a native keyboard-operable More views disclosure; dismissals, permission and history keep their active states, translated labels and organization context. Switching an organization retains the selected Insights view but drops the old organization’s evidence IDs.
- Summaries prioritize names and recorded values; coverage explicitly states how many source records supplied each measure. Comparison identifies Record A/B with date/location, retains original text and names identical/different recorded values rather than inferring compatibility. Review instructions explain that reopening or reclassifying a confirmed pair removes it from confirmed totals; status notices distinguish confirmation, reopening and a recorded revocation. Empty states are specific to the section. Formatting removes database padding, preserves significant stored fractional digits, and uses each currency’s normal minimum minor-unit precision; calculations and stored numbers are unchanged.
- Migration `0011_private_insight_audit_labels.sql` changes only guarded read functions. A current, authorized organization display name is shown when available; the reader’s own action is “You” and unknown, departed or email-like display names get a neutral fallback. Initiator visibility is unchanged. UUIDs and audit events remain in the immutable ledger and are not returned as display fallbacks. Dates and timestamps are formatted in the selected locale; timeline times explicitly display **UTC**, not browser timezone. Apply the migration before using the revised audit labels.
- **Confirmed refresh defect:** protected reads previously rejected expired access immediately, even when the encrypted cookie still held a usable refresh credential. Renewal was only available from a manual sign-in form. Protected workspace navigation now renews usable Supabase sessions within 30 seconds of access expiry or after access expiry, before the existing server-side identity/authorization check. Same-origin validated mutations can do the same before verification. The rotated cookie is forwarded into that render and persisted; speculative prefetch requests do not rotate credentials. Overlapping exchanges are coalesced within one process; cross-instance rotation follows Supabase’s session reuse rules. The original absolute expiry, recovery exclusions, cookie protections, provider identity/MFA verification and POST origin checks are unchanged. An expired absolute session, revoked or unusable refresh token, or unavailable provider can still require sign-in. The exact trigger of the operator’s earlier Google login prompt cannot be established from the report alone.
- Reauthentication preserves only allowlisted same-locale workspace paths and selected safe query fields; password sign-in validates them again and Google binds the target in the encrypted PKCE flow rather than trusting callback query parameters. Failed mutations are not replayed automatically. Editor drafts remain in same-tab session storage and can be recovered after signing back into the same user; unrelated UI state is not guaranteed to survive sign-in. See the Supabase session documentation for rotation/reuse behavior (`https://supabase.com/docs/guides/auth/sessions`).

```powershell
# From the account that owns the dedicated local Wakaply configuration:
npm.cmd run db:migrate -- --test
npm.cmd run test:db
npm.cmd run db:migrate
npm.cmd run dev
# Separate disposable benchmark-free browser harness; both app AI switches are off:
npm.cmd run build -- --webpack
node scripts/verify-insight-preview.mjs C:\path\to\postgresql\bin
```

Local review: `http://localhost:3001/en/workspace`, `http://localhost:3001/en/workspace/business`, and `http://localhost:3001/en/workspace/business/insights` with `?view=confirmed`, `?view=consent`, or `?view=history`. RTL: `http://localhost:3001/ar/workspace/business/insights` and `http://localhost:3001/he/workspace/business/insights`. No migration is applied by a browser preview.

Verification: 85 unit tests, 11 real PostgreSQL tests against a clean disposable instance, TypeScript, ESLint and the Webpack production build passed. Three isolated authenticated Chromium scenarios passed. They confirmed keyboard navigation to history, confirmation/reopen/reconfirmation/withdrawal, role boundaries, localized token rotation and rejected-refresh return to the intended page. The browser harness used mocked Supabase and a mocked matcher with both AI switches off. Widths 1440, 1366, 1024, 768, 375 and 320 px passed; Arabic and Hebrew evidence views fit at 320 px. An effective 200% layout was verified using Chromium device metrics (720 CSS px at 2×), not the browser-settings zoom UI. Screenshots are in `test-results/phase332-browser/`. No live Google session or real provider refresh was exercised. Migration 0011 was verified only on the disposable database.

## Phase 3.4.1 — Public demand evidence foundation

### Evidence domain and eligibility

- Migration `0012_public_evidence.sql` is additive and checksum-tracked. It separates the private source (`demand_signals`), explicit consent (`consent_events`/`evidence_contributions`), moderation (`moderation_cases.kind='aggregate'`), a sanitized frozen contribution snapshot, sealed aggregate findings, publication state, and immutable audit history. Existing tables are extended with additional lifecycle values rather than duplicated.
- Only an active, private, first-party, direct-submission personal request can opt in. It must already have internal processing consent; **public aggregation is a separate, unchecked, voluntary, revocable permission**. Historical requests are never enrolled automatically. Organization/missed-sale records, public individual requests, imported device records, fictional demonstrations, business insights, and human-confirmed business relationships are explicitly excluded.
- A contributor chooses one controlled topic. Submission locks the contributor row, checks the source and rate/contribution limits, stores a controlled snapshot, records consent, and creates a pending aggregate moderation case. An identical retry returns the same contribution ID. There is one active contribution topic per source, at most three accepted submissions per contributor per UTC quarter, and a database rate limit of four submissions per five minutes. Existing records are never expanded by these changes.
- Contribution snapshots retain internal traceability to `source_id`, `case_id`, contributor, topic, ISO country, UTC quarter, language, quantity/unit, budget/currency/basis, grant and expiry (400 days), and revocation time. Raw wording and precise location are not copied into the public snapshot.

### Moderation, sanitization, and publication

- Moderation states are pending, approved, rejected, requires changes, withdrawn, suspended, superseded, and expired, with controlled reasons: verified, privacy, duplicate, classification, incomplete, and policy. Only a platform administrator with the existing MFA requirement can review. An administrator cannot review their own contribution. Decisions and publication actions append audit events.
- The server-side sanitization boundary uses a closed projection independently validated with strict Zod parsing: public output can contain only a safe public UUID, controlled topic, country, UTC quarter window, coarse contributor-count band, first-party source classification, calculation version, review date, and—only above the budget threshold—one compatible currency/basis median band. Suspended or currently ineligible findings are omitted entirely. A row with an unexpected field or shape is withheld. No user/database IDs, contact data, street/GPS location, organization IDs, private notes, original wording, exact timestamps, exact suppressed counts, quantity totals, or extreme budget values are exposed.
- Aggregation is deterministic and exact: topic × supported country × closed UTC calendar quarter. At most one approved eligible contribution is selected per contributor per quarter. Initial publication requires at least five distinct eligible contributors and a closed quarter. Once published, that cohort is sealed; any member invalidation withholds the entire finding, and the same bucket cannot be recomputed, replaced, or republished. This prevents replacing a withdrawn contributor to keep a threshold satisfied.
- Budget statistics are exact `numeric` medians, grouped by currency and budget basis. Only one compatible currency/basis median band with at least five in-range observations is published. Currencies and total/unit/hour/day bases are never combined or converted. Public responses state that these are recorded requests, not transactions, purchases, revenue, willingness to pay, or market size.
- Any material source edit, withdrawal, fulfillment, deletion, moderation reversal, contributor restriction, expiry, or consent revocation invalidates the affected contribution. `evidence_visible` rechecks policy, threshold, publication state, and every sealed member on each public read, so cached snapshots cannot bypass current eligibility. Restriction revokes outstanding contributions; restoring future permission does not restore revoked evidence.
- Publication is disabled by default and requires both the application switch `WAKAPLY_PUBLIC_EVIDENCE_ENABLED=on` and a separate deliberate database policy enablement. An authorized admin must explicitly approve a sealed aggregate and confirm publication. Review and approval alone publish nothing. The admin cannot include their own contribution in a published cohort. A suspended publication can be hidden again.
- Operator activation is intentionally two-step and has no browser toggle. After privacy/legal review, set `WAKAPLY_PUBLIC_EVIDENCE_ENABLED=on` in the protected local environment and, using only the dedicated migrator role, run `UPDATE wakaply.evidence_policy SET enabled=true WHERE singleton;`. Set either value back to off/false to hide all public findings immediately. The initial policy also exposes conservative `min_contributors`, `min_geo`, `min_budget`, and `submissions_per_window` controls; do not lower them without an independent privacy review.

### Interface and API

- Contributor controls are on the saved private request editor: `http://localhost:3001/en/workspace/requests/new?edit=<owned-request-id>`. Locale equivalents work for all nine languages, including Arabic and Hebrew RTL.
- Administrative review is `http://localhost:3001/en/workspace/admin#public-evidence`, protected by the existing authenticated platform-admin layout and MFA rules. It exposes the queue, eligibility/exclusion reasons, controlled candidate fields, bounded revision history, aggregate readiness, publication confirmation, and audit events—not raw private source text.
- Anonymous evidence is served only by `GET /api/evidence/findings`. The route accepts no filter, pagination, lookup, or diagnostic query, sends no-store/no-index/no-sniff headers, and returns an empty array while either publication switch is off. Safe failure handling also returns an empty list rather than a probeable error.
- No AI provider, semantic clustering, or semantic matching is used in this phase. Existing Phase 1 discovery, exact-match business recurring demand, Phase 3.3 insights, consent boundaries, RLS, tenant isolation, and authentication are unchanged.

### Migration and verification

```powershell
# From the account that owns the dedicated Wakaply database configuration:
npm.cmd run db:migrate -- --test
npm.cmd run test:db
# Only after reviewing the migration and backup/rollback plan for the development database:
npm.cmd run db:migrate
npm.cmd run db:verify
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build -- --webpack
npm.cmd run dev

# Complete disposable PostgreSQL + authenticated browser acceptance harness:
npm.cmd run evidence:preview -- C:\path\to\postgresql\bin

# Signed-out browser regression while publication switches remain off:
$env:PLAYWRIGHT_TEST_AUTH = 'off'
npm.cmd run test:browser -- --workers=1 --trace=off
```

Verification on December 18, 2026: all 13 real PostgreSQL integration tests passed against a fresh disposable local PostgreSQL instance with migrations 0001–0012. In addition to the original frozen-cohort case, the new acceptance scenario verified:

- Four eligible independent contributors remain suppressed.
- A fifth independent contributor reaches readiness but does not publish automatically.
- An authorized administrator publishes only the sanitized permitted aggregate.
- One contributor withdrawal suppresses the sealed aggregate again and prevents republication.
- Multiple submissions from one contributor cannot independently satisfy the distinct-contributor threshold.
- Private-by-default state, separate consent permissions, unauthorized access, administrator/MFA enforcement, moderation transitions, contact/address exclusion, unsupported geography, merchant/import exclusion, duplicate suppression, exact decimal medians, mixed currencies, missing quantity units, cross-tenant isolation, advisory-lock serialization, material revisions, and post-publication withdrawal.

TypeScript, ESLint, the Webpack production build, and 88 unit tests (including the new public-evidence localization/API regressions) passed. The isolated authenticated browser harness passed both new Playwright scenarios with mock Supabase, fictional users, and both AI switches off: acceptance/publication/withdrawal and Arabic/Hebrew RTL administration at 320 px. Screenshots are saved under `test-results/phase341-browser/`. The signed-out Chromium suite on port 3001 passed 22 tests and skipped its 11 isolated-authentication-only tests; it included the new empty, non-cacheable, no-index evidence feed check. The automated verification used only disposable databases. The operator separately confirmed that migration 0012 was applied successfully to the dedicated local test database; the development database was not modified from this environment. No AI, provider calls, credits, or public publication occurred.

### Current limitations

- The public discovery interface, maps, city/region breakdowns, time-series trends, semantic clustering, AI-assisted grouping, and budget rate conversion are intentionally not implemented.
- Public quantity observations are withheld because the current request schema does not reliably carry comparable physical units. No public response claims unique customers.
- Five-contributor thresholds are safeguards, not an anonymity guarantee. Suppression is fail-closed and intentionally does not reveal exact withheld cells.
- Database policy enablement is deliberately operator-controlled and has no browser toggle. The application switch and database policy must both be enabled only after independent privacy/legal review.
- The authenticated contributor and admin UIs are now browser-tested with disposable fictional fixtures, but no live publication or real-user screenshot is claimed.
- The public discovery redesign, map experience, semantic clustering, and Phase 3.4.2 interfaces are intentionally deferred. The current `/api/evidence/findings` response and guarded database functions provide the stable read boundary for that future work.

## Phase 3.4.2A — Public evidence clustering engine

Migration `0013_public_evidence_clustering.sql` adds restricted, RLS-enabled consent and pair ledgers. It does not change migration 0012, enroll existing records, or alter the public feed. The internal server entry points are in `src/evidence/cluster-service.ts`. There is no route, scheduled job, admin UI, contributor UI, or publication integration.

1. After Phase 3.4.1 approval, the contributor must explicitly grant separate external-AI consent for that specific contribution revision and select a controlled purpose and requirement. The new policy (`external-cluster-v1`) is independent of internal processing, public aggregation, and business AI consent. An AAL2 platform admin who is not the contributor must approve the exact structured projection. A revoked grant cannot be restored on the same revision. Prospective UI must obtain informed consent naming the external processor before calling the service; it must not preselect consent or treat fixture setup as a real grant.
2. One administrator-requested country/UTC quarter is processed at a time. The plan uses up to 24 eligible sources, retains the existing oldest eligible contribution per contributor per quarter, skips members of sealed public cohorts, and selects at most three neighbors per source and 18 direct pairs overall. Local PostgreSQL NFC/whitespace comparison prioritizes identical same-language wording with the same controlled descriptors; raw wording and normalization values never leave PostgreSQL. The semantic path compares language-independent approved descriptors across languages. It does not translate or send descriptions.
3. Fireworks receives only `topic`, `category`, `kind`, `purpose`, and `requirement` for two records. No free text, IDs, language, geography, dates, budgets, quantities, contacts or notes are sent. The DeepSeek 1214 profile uses `reasoning_effort: none`, evidence-aware JSON Schema and independent Zod checks, the existing timeout, and no retries. Explicitly incompatible controlled requirements block a pair. AI equivalence requires matching descriptors and a known requirement; differing wording with detected numeric detail cannot be promoted based on the five descriptors. This deliberately sacrifices recall; unstated and unsupported specifications cannot be certified compatible by the model.
4. Results are direct two-record candidates, not a transitive graph. Related and insufficient evidence are separate review rows; distinct results are not shown. There are no combined totals. Only AAL2 admins who are not the contributors may confirm a non-stale equivalent candidate. Active confirmed pairs cannot share a contributing record. Reopening is audited; prior consent and decision events remain traceable. The Phase 3.4.1 publication and five-contributor thresholds are separate and unchanged: **even a confirmed pair cannot publish or contribute to the public feed via the clustering service**.
5. Each candidate links to two immutable contribution revisions and records its method, version/fingerprint, and controlled reason; AI's model and metered usage are recorded in the shared ledger. Each run dispatches at most three requests; PostgreSQL imposes an additional shared rate limit and reserves against the same hard $0.25 cap. Matching revision pairs and wire profiles reuse an existing attempt/result without another dispatch; the cache never crosses evidence pairs, organizations, or fictional benchmarks. Invalid output is not a usable decision. Unknown billing retains the hold. Consent and eligibility are checked before reservation, just before dispatch, at settlement, and for review and reads. Withdrawal, a source edit, fulfillment, moderation reversal, exclusion or expiry hides the entire affected pair, even if it was already confirmed. Revocation cannot recall a request already dispatched; metered billing is still settled.

**Activation:** Both `WAKAPLY_PUBLIC_CLUSTERING_ENABLED` and `WAKAPLY_AI_ENABLED` would have to be explicitly enabled by an operator for a future, separately authorized integration, with the exact DeepSeek model and its configured rates and existing token limits. `WAKAPLY_INSIGHTS_ENABLED` is independent. No activation is needed to run the tests. No inference or real publication was performed.

```powershell
# Offline checks plus real PostgreSQL on a fresh disposable loopback instance:
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build -- --webpack
npm.cmd run evidence:preview -- C:\path\to\postgresql\bin --db-only

# Only when explicitly authorized: checksum-tracked migration on dedicated Wakaply databases
npm.cmd run db:migrate -- --test
npm.cmd run db:migrate
```

Deferred: contributor and review interfaces, human review of model candidate quality, multi-record clustering, public routing/publication, real provider verification, multilingual free-text matching, and cross-country matching. Controlled descriptors are narrower than original submissions and do not prove interchangeable specifications or anonymity. Human review must decline a suggestion if such compatibility cannot be established.

## Phase 3.4.2B — Administrator cluster review

The operator confirmed that migration **0013** applied locally and that **15 database tests** passed for Phase 3.4.2A. This phase adds checksum-tracked migration **0014** (`0014_public_cluster_review.sql`); prior migrations are unchanged. It adds the RLS-protected group review ledger, guarded read/mutation functions, and pair rejection with audit events. It does not add to the publication feed.

- Open `http://localhost:3001/en/workspace/admin/clusters` from Administration with an assigned platform admin account and verified MFA. Select a supported country and UTC quarter (for example `?country=NG&period=2024-10-01` for disposable fixtures). Arabic and Hebrew use `/ar/workspace/admin/clusters` and `/he/workspace/admin/clusters`. The authorization gate protects both reads and POSTs, including direct URLs.
- Eligible records and side-by-side comparisons show controlled evidence, original language when available, a decision reason and the method/profile. No original wording, exact locations, contacts or contributor identities appear. The contributor can separately grant or withdraw Fireworks permission from the private editor **after** the evidence revision is approved. A different AAL2 administrator must review that exact descriptor projection. No old permissions are inherited.
- Exact-only generation uses PostgreSQL normalization and remains functional with AI off. For a future expressly authorized AI run, the administrator can select two specific eligible revisions or use the bounded country/quarter plan. Both AI switches, configured DeepSeek pricing and an explicit confirmation of the current maximum reservation estimate are required. The server recomputes the quote and PostgreSQL enforces the existing shared $0.25 ceiling, rate limits and reservation/settlement. Nothing runs automatically or retries.
- Equivalent suggestions may be confirmed; related and insufficient-evidence suggestions may be marked reviewed without becoming equivalents. All three can be rejected or reopened. Groups contain **3–8** independently contributed revisions; every pair must have a direct exact proof or a current validated equivalent suggestion. The reviewer explicitly attests compatibility. A chain alone is insufficient. The same contributor cannot appear twice; a live confirmed pair/group cannot overlap another live confirmation. Reopen a standalone confirmation before moving the records into a group. A rejected supporting pair permanently invalidates its existing group; reopening that pair does not silently reactivate it. Consent/revision changes and moderation reversals exclude stale evidence at read and review time.
- A five-contributor group can satisfy the **count** requirement for future publication review. It is not a publication decision: quarter closure, all existing publication eligibility and thresholds, and separate authorization still apply. The group ledger cannot publish, waive those requirements, or feed public discovery. The private audit shows event types and UTC times, without actor emails, names or raw identifiers.

```powershell
# Disposable database + mocked inference in integration tests + mock Supabase browser tests
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build -- --webpack
npm.cmd run evidence:preview -- C:\path\to\postgresql\bin --clusters

# Operator only, when authorized; test first, then development
npm.cmd run db:migrate -- --test
npm.cmd run db:migrate
```

Verification: 95 unit tests, 16 real PostgreSQL tests on a fresh disposable instance (migrations 0001–0014), TypeScript, ESLint, and the Webpack production build passed. Three authenticated Chromium scenarios passed with mock Supabase, including five-contributor confirmation and invalidation after withdrawal, review of mocked related/uncertain suggestions, and Arabic and Hebrew at 320 px. Captures are in `test-results/phase342b-browser/`.

Limitations: workbench lists are bounded, not a historical export. Compatible descriptors do not establish specifications that were not captured, and generation is not exhaustive. The browser harness exercises exact-only generation and review of seeded mocked model results with AI off; mocked provider behavior and accounting also run in the database/unit tests. Live inference quality, real MFA-provider interoperability, and the future publication integration are not verified in this phase.

## Phase 3.4.2C — Authentication and account security

- Account pages share a compact, responsive layout and the existing localized form feedback. Signed-in users are directed back to their workspace or profile, not registration and recovery links. Google sign-in, generic mail outcomes, password reset and the session refresh flow retain their existing endpoints and protections.
- Assigned administrators at AAL1 are directed to verification with a same-locale allowlisted return destination (including cluster filters); a verified administrator still passes the existing database check on return. Other users see a role-based explanation. Completing MFA writes only a provider-verified AAL2 session for the same account and preserves the original absolute session expiry.
- The authenticator page distinguishes setup, enrollment, code verification, invalid/expired codes and verified sessions. Provider factor IDs are kept on the server. The selector uses account-bound opaque handles and friendly labels, and is hidden for a single verified factor. The six visible positions represent one labeled field with a numeric keyboard, one-time-code autofill, paste, and leading-zero handling.
- Enrollment refuses to create another TOTP factor when any TOTP factor already exists; it never removes or replaces factors. Concurrent enrollment attempts are rejected within one process, and the stable provider factor name is used to guard conflicting enrollment across processes. The account-bound encrypted, HTTP-only setup cookie expires after at most five minutes. Only a still-pending factor owned by the current account can display its key or inline provider QR. It is not shown after verification and the cookie is cleared on success/sign-out. Unsupported or oversized QR images fall back to the manual key; an expired setup can only be completed with the already-added authenticator or through support. No external QR service is used.

Local preview: `http://localhost:3001/en/account/signin`, `/en/account/signup`, `/en/account/recover`, and `/en/account/mfa?from=profile` after signing in. Replace `en` with `ar` or `he` to review RTL. Password reset requires a recovery session. No database migration is required for Phase 3.4.2C.

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build -- --webpack
npm.cmd run auth:preview -- C:\path\to\postgresql\bin
```

Verification: 98 unit tests, TypeScript, ESLint, the Webpack production build, and 10 Chromium scenarios passed. The preview harness uses a disposable PostgreSQL instance, fictional accounts and loopback mock Supabase with AI and publication off. Tests covered enrollment, duplicate prevention, incorrect and expired codes, OAuth/CSRF regressions, recovery/reset, localized protected return, and desktop/tablet/375/320 px layouts including Arabic and Hebrew MFA. Captures are in `test-results/phase342c-browser/`. The enrollment image is a mock; a real authenticator scan and live Supabase/Google were not exercised.

## Phase 3.4.3A — Confirmed cluster publication integration

The operator confirmed migrations 0013 and 0014 applied to local development/test and 16 database tests passed. Migration **0015** (`0015_confirmed_cluster_publication.sql`) adds the cluster binding on the existing frozen finding, a single internal sealing writer shared by legacy and cluster publication, cluster-aware eligibility checks, publication readiness reasons, and guarded reopen/reject actions. Earlier migrations are unchanged. No public discovery redesign was made.

- Readiness is visible in `http://localhost:3001/en/workspace/admin/clusters?country=NG&period=2024-10-01` (Arabic/Hebrew via `/ar` and `/he`). Confirmed groups are evaluated against the same policy, five-distinct-contributor threshold, closed UTC quarter, one-topic bucket, self-review/publication exclusion, and existing cohort claim checks. Reasons are localized: unconfirmed, threshold, open quarter, claimed, stale, mixed topic, self, disabled, ready, published, or withheld. Four-contributor groups remain private; five can become ready. Related, uncertain, rejected, and unconfirmed pairs never qualify.
- Publication requires an explicit checkbox and an MFA-verified administrator distinct from all group contributors. Both `WAKAPLY_PUBLIC_EVIDENCE_ENABLED=on` and the existing database policy are required. Confirmation alone publishes nothing. Legacy and cluster publication share the same transaction lock, claim checks, finding table uniqueness, and frozen membership table, so they cannot double count or publish overlapping cohorts. A sealed cluster keeps its original cohort even if read-time verification differs.
- `evidence_seal` uses the existing exact `numeric` median and budget-band rules, currency/basis separation, missing-budget coverage, and five-observation budget threshold. The public API keeps its closed allowlist; cluster findings add only the approved calculation version and never expose cluster, source, or contributor IDs.
- Read-time eligibility rechecks policy, publication state, all sealed members, and the exact current cluster confirmation version and direct all-pairs proofs. Withdrawal, material edits, moderation reversal, consent changes, rejected supporting pairs, or a reopened confirmation hide the finding. The public read does not release the sealed cohort. Reopening or rejecting after publication is explicit and audited; it cannot make the same release publishable again. A sealed cohort can never be republished under another path.

```powershell
# Disposable verification (migrations 0001–0015, fictional fixtures)
npm.cmd run evidence:preview -- C:\path\to\postgresql\bin --clusters --cluster-publication

# Operator only, when authorized; never run automatically
npm.cmd run db:migrate -- --test
npm.cmd run db:migrate
```

Limitations: cluster publication is exact bucket-and-quarter frozen evidence, not semantic discovery or a public report UI. Group sizes remain 3–8 and only one frozen finding per topic/country/quarter is allowed. A reopened or invalidated release stays withheld permanently; the cohort is not released for automatic replacement. The browser check uses mocked Supabase and fictional data with AI off. Live provider/account behavior and production readiness were not tested.

Verification: 99 unit tests, 17 real PostgreSQL tests on a fresh disposable instance (migrations 0001–0015), TypeScript, ESLint, the Webpack production build, and three authenticated Chromium scenarios passed. The browser harness confirmed five-contributor readiness, explicit publication, sanitized public output, withdrawal suppression, and Arabic/Hebrew at 320 px. Captures are in `test-results/phase343a-browser/`.

## Phase 3.4.3B — Public demand discovery

No migration was required. The existing `/discover` route now keeps two clearly separated views: the default **Explore examples** view retains the existing fictional catalog and every demonstration label, while `?view=published` uses `wakaply.evidence_public()` through the existing sanitized evidence service as the authoritative source of genuine published findings. Fictional and published findings are never combined in counts, filters, search results, or reports.

- Published demand filters use only approved projection fields plus the fixed controlled-topic taxonomy: localized topic search, country, category, demand type, UTC reporting quarter, and sorting by recent quarter, oldest quarter, or largest contributor band. Filters are encoded in the URL, active filters have individual clear links, a clear-all link restores the published view, and browser back/forward navigation works through ordinary GET navigation.
- Finding cards and `/discover/published/[id]` show only the approved topic, country, reporting period, coarse contributor band, compatible stated-budget band or missing-budget notice, calculation method, review date, source classification, limitation text, and privacy note. They never expose original wording, identities, internal cluster/source IDs, precise locations, or individual submissions. Published findings remain read through the live eligibility checks, so withdrawal, edits, moderation reversal, pair invalidation, and reopening suppress them from discovery immediately.
- The genuine empty state explains that findings require consent, moderation, cluster review, and explicit publication and offers a prominent Explore fictional examples action. The filtered-empty state offers clear filters. The existing `/discover/public` individual-request route and its links remain available as a separate legacy surface.

Local previews: `http://localhost:3001/en/discover`, `http://localhost:3001/en/discover?view=published`, and `/ar/` or `/he/` equivalents. Public findings appear only when both publication switches are deliberately enabled and a finding is currently eligible.

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build -- --webpack
npm.cmd run evidence:preview -- C:\path\to\postgresql\bin --clusters --discovery
```

Verification: 102 unit tests, 17 disposable PostgreSQL integration tests, TypeScript, ESLint, the Webpack production build, and 3 isolated discovery Chromium scenarios passed; 12 existing navigation/phase-one Chromium regression tests also passed. Discovery captures are in `test-results/phase343b-browser/`. The browser verification used fictional fixtures, disposable PostgreSQL, and mocked Supabase with AI and publication switches controlled by the harness. No live publication, production search service, interactive report, map, or geographic visualization was implemented.

## Phase 3.4.3C — Interactive reports and geographic discovery

- Discover uses a local, simplified Miller-projection SVG world map (jVectorMap World boundary paths; attribution in `public/world-map-notice.txt`). It makes no tile, geocoding or map-service requests. Only countries with evidence in the current view and other filters are actionable. Hover and focus identify the country and count **displayed published findings or fictional reports**, not submissions or contributors. Neutral shading means no evidence is displayed, not that demand is absent. Very small territories without shapes remain selectable from the localized country list when they have evidence. Published controls preserve filters in links; example controls update the existing country filter in place. Country labels and option order are resolved on the server to avoid browser ICU hydration differences.
- Reports organize scope, evidence, budgets, interpretation and next actions while keeping the existing fictional evidence map, challenge, simulator and bookmarks. Published reports display only sanitized, currently eligible aggregate evidence. Reporting periods display the final covered month rather than the exclusive quarter-end boundary. No raw published submissions, inferred locations, new counts, or estimates of market size are added.
- Published budget visuals show the published band containing the compatible median, with its stated currency and budget basis; they do not depict individual amounts or a distribution. A missing band can mean missing data or suppression. Fictional observations are shown separately by currency with explicit missing coverage and no assumption of unit comparability. The simulator divides the proposed price by one or three units using integer decimal arithmetic, rounds once to the currency's minor unit, and is not a purchase, revenue, profit or delivery-cost estimate.
- Local: `http://localhost:3001/en/discover`, `http://localhost:3001/en/discover?view=published`, and `http://localhost:3001/en/discover/shared-cold-storage`. Published finding reports are reachable from eligible listings; when publication is off, the published view is empty. No migration or new dependency is required.

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build -- --webpack
npm.cmd run evidence:preview -- C:\path\to\postgresql\bin --clusters --discovery --reports
```

The preview harness uses only disposable PostgreSQL and fictional data, with mock authentication and no provider calls. Its local publication settings do not affect existing databases or the normal application.

Verification: 105 unit tests, 17 disposable PostgreSQL integration tests, 4 isolated Playwright discovery/report scenarios, and 13 existing navigation and Phase 1 Playwright regressions passed. TypeScript, ESLint and the Webpack production build passed. Playwright covered country selection by keyboard, report/budget rendering, withdrawal on the list and direct report URL, Arabic/Hebrew RTL, and 768/375/320 px layouts. Screenshots are in `test-results/phase343c-browser/`.

## Phase 3.4.3D — Final public discovery verification

- Reproduced two defects on the production build: the save-report sign-in link lost the localized report destination, and browser Back restored an aggregate that had been withdrawn in another session. Bookmark authentication now permits only known fictional report routes or the existing individual-public UUID route (which rechecks visibility). Workspace and MFA allowlists are unchanged.
- Restoring an already-rendered aggregate listing or report from history now hides that projection and requests a fresh server render. Aggregate navigation does not prefetch results. The API retains its sanitized projection and `no-store` response; the regression checks the listing, API, direct report, and Back/Forward after withdrawal. This does not continuously refresh an open tab or retract previously delivered public data.
- Verified country selection and filter synchronization, result order and scope, language hydration, keyboard and touch controls, Arabic/Hebrew at 375/320 px, budget arithmetic and currency separation, and bookmark/save/remove navigation. The bundled boundaries make no external map requests and carry attribution in `public/world-map-notice.txt`. Upstream asset and license provenance could not be independently rechecked because network access was unavailable; confirm it before release.

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build -- --webpack
npm.cmd run evidence:preview -- C:\path\to\postgresql\bin --clusters --discovery --reports --final-discovery
```

The final preview creates its own PostgreSQL cluster and loopback mock authentication, and exposes only fictional test aggregates in that isolated process. It does not enable live publication, call Fireworks or use existing databases. Results: 107 unit tests, 17 disposable PostgreSQL tests, and 20 Chromium tests passed. TypeScript, ESLint and the Webpack production build passed. Chromium screenshots are in `test-results/phase343d-browser/`.

## Phase 3.5A — External procurement observations

- **Source:** [TED Search API](https://docs.ted.europa.eu/api/latest/search.html), [search fields](https://docs.ted.europa.eu/ODS/latest/reuse/field-list.html), [TED Legal notice](https://ted.europa.eu/en/legal-notice), [direct notice download instructions](https://docs.ted.europa.eu/ODS/latest/reuse/download-direct.html), [eForms SDK](https://docs.ted.europa.eu/eforms/latest/). Attribution in the admin UI: **TED · Publications Office of the European Union**, with official notice and terms links. TED's bulk download/API terms permit retrieval and reuse of all or part of the TED database; they prohibit website scraping, retain data-protection obligations for any personal data and reserve the ability to limit abusive use. The connector uses API search and the documented XML document URL, not HTML scraping. Do not assume a blanket license for attachments, personal data, logos or other third-party materials. Wakaply permits only private metadata processing in this phase; no redistribution or external AI.
- **Data flow:** An MFA platform admin selects one UTC publication day in the last 30 days. The server queries the anonymous `/v3/notices/search` endpoint using bounded page-number pagination, prioritizes the exact `non-award-justification=no-rece` search lane, then scans competition and result forms. It requests publication numbers only and builds official XML URLs itself. Redirects and arbitrary URLs are rejected. The namespace-aware XML projection never resolves entities or downloads schemas. It persists coded identifiers, coarse place of performance, dates, CPV, exact decimal estimates/currencies and controlled outcomes only; raw XML and contact fields are not retained.
- **Meaning:** BT-142 closed without a winner plus BT-144 `no-rece` identifies explicit no submissions. Other closed non-awards, cancelled notices, deadlines passed, winners selected and still-open/unclear cases remain distinct. A correction or cancellation supersedes its recognized predecessor without deleting history. Cancellation of a notice does not establish cancellation of the entire procurement. Same procedure and lot can link a prior request and later result for review; this is not a claim of equivalence. Procurement is institutional demand, not verified customers, sales, consumer willingness to pay or proof of a market shortage.
- **Isolation and operations:** Migration 0016 adds private RLS tables and restricted MFA-checked database functions. No feeds, contributor elections, public findings, matching or AI paths query these tables. Imports are atomic per notice and idempotent, keeping earlier completed work on a failure. Counts are notices, not contributors or lots. Limits: 12 unique notices per run, up to two pages per search lane, 5-second request timeouts and a 28-second network/run deadline, no retries. Syncs are serialized and throttled in PostgreSQL. HTTP 429 stores a bounded cooldown; abandoned leases recover after two minutes. Inspection shows the latest 50 imported lot/notice observations and 10 runs. No scheduler exists.
- **Limitations:** The initial parser supports selected eForms competition/result subtypes and coded values, not legacy XML, all notice variants or grouped/multiple results for a single lot. It skips unsupported or ambiguous structures rather than inferring outcomes, budgets or locations. A missing XML document, including 404/410, is an exclusion, not proof of withdrawal; no bulk historical reconciliation or inference from disappearance is implemented. Publication-day queries are bounded samples, not a complete feed. Live compatibility, source coverage and operational rate limits still need a controlled test.

```powershell
# Local, only when ready to apply the additive migration:
npm.cmd run db:migrate
npm.cmd run db:migrate -- --test

# Offline verification: never uses TED or Fireworks and applies migrations
# only in its own disposable PostgreSQL cluster:
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build -- --webpack
npm.cmd run evidence:preview -- C:\path\to\postgresql\bin --external
```

**Later controlled smoke test (not performed):** Use a separate approved environment/database, review current source terms and record the approval. Set `WAKAPLY_TED_REUSE_REVIEWED=yes` and `WAKAPLY_TED_SYNC_ENABLED=on` in that server process only. Keep AI and publication off. Sign in as an MFA platform administrator, open `http://localhost:3001/en/workspace/admin/external`, choose a recent UTC publication day and run one synchronization. Compare the private lot metadata to official TED links; check history and absence from public discovery, then turn the sync switch off. Neither setting is enabled by default. Preview screenshots: `test-results/phase35a-browser/`.

**Verified offline:** 111 unit tests, 18 disposable PostgreSQL tests, 2 Playwright Chromium tests, TypeScript, ESLint and the Webpack production build passed. Browser verification covered private inspection, disabled synchronization, non-admin denial, AAL1 step-up, separation from published discovery, and Arabic/Hebrew RTL at 320px. Next reported a sandbox permission warning when attempting to read `.env.local`; the build and isolated preview completed using process configuration, without changing the file.

### Controlled live validation (Phase 3.5A.1)

The live validation command is intentionally opt-in and runs only against a disposable PostgreSQL cluster:

```powershell
$env:Path="$env:NVM_HOME\v24.12.0;$env:Path"; npm.cmd run evidence:preview -- "C:\Users\hp\Desktop\antipaying\private\tools\node_modules\@embedded-postgres\windows-x64\native\bin" --external-live
```

It selects a recent weekday with competition notices by probing up to five recent UTC weekdays on the official TED search endpoint, then performs one bounded synchronization (maximum 12 unique notices). It enables `WAKAPLY_TED_SYNC_ENABLED=on` and `WAKAPLY_TED_REUSE_REVIEWED=yes` only inside that process, restores the prior values, and keeps AI and public publication off. It prints actual imported, duplicate, excluded and failed counts, private table counts, public-projection count and official notice references. Use `--day YYYY-MM-DD` to override the selected weekday.

This environment could not reach `https://api.ted.europa.eu` (connection blocked), so no live synchronization was executed and no live counts are claimed. Offline connector tests remain the only compatibility evidence. Narrow compatibility adjustments were added: form kind is derived from the eForms type code instead of relying on `NoticeTypeCode@listName`, deadline parsing accepts both `TenderingTerms` and `TenderingProcess`, version IDs accept one or two digits, and single-lot results without `TenderLot` are accepted only when the notice has no project lots.

**Search-only correction:** Local validation reported HTTP 200 for Search and HTTP 405 Human Verification for XML. Synchronization now requests only the six verified Search fields and never downloads XML. It deduplicates repeated values, normalizes publication dates as calendar dates, retains only unambiguous singleton country/CPV/reason values, and stores a single notice-level observation without linking independent arrays. A result reason (including `no-rece`) is not a confirmed outcome. Budgets, lot identifiers, and revision links are not available in this projection. Migration 0017 permits absent revision metadata, deduplicates by publication number, and retains existing detailed imports and their revision behavior. The same `--external-live` command applies migrations in its disposable cluster; apply migration 0017 locally before using the application connector. The corrected path has not been run live here.

## Phase 3.5B — External demand intelligence

- **CPV vocabulary:** CPV 2008 division titles are bundled in `src/external/cpv.ts` with source and reuse notes in `public/cpv-vocabulary-notice.txt`. Division titles remain the authoritative human-readable classification; Wakaply maps them to six broad localized themes. Unknown divisions remain `unclear`, never guessed. Review current European Commission reuse terms before external redistribution.
- **Private AI interpretation:** MFA platform administrators can request a bounded interpretation of one imported observation. The request is sent only after two explicit confirmations: approval to send the displayed structured metadata to Fireworks and confirmation of the quoted maximum cost. `WAKAPLY_AI_ENABLED=on` and `WAKAPLY_EXTERNAL_AI_ENABLED=on` are both required; both default off. The DeepSeek V4.1 Flash 1214 profile uses `reasoning_effort: none`, structured JSON Schema, strict Zod and semantic validation, zero retries, the shared `ai_budget`/`ai_usage` $0.25 cap, and scoped caching. Failed requests do not create a reusable result.
- **Wire boundary:** The provider receives only approved structured metadata: procurement form, outcome/reason codes, CPV code/title, three-letter country, publication date, availability flags, and up to three candidate observations represented by indices. It never receives publication IDs, raw text, contact details, exact locations, budgets, customer records, or contributor data. Candidate observations are generated deterministically from same-CPV or same-country metadata and are never joined by position.
- **Controlled output:** The model returns controlled theme, outcome class, relationship, related indices, limitations and abstention. Validation requires the outcome class and CPV theme to match the stored observation. The prompt forbids inferring lot relationships, budgets, shortages, consumer demand, purchasing commitments or missing values. A reported non-award reason is not a confirmed outcome; search-only observations remain notice-level. The result is labeled AI-assisted, not a verified fact, and requires human acceptance, rejection or reopening. AI never publishes or mixes external observations into contributor counts or public findings.
- **Storage and review:** Migration 0018 adds private RLS-protected `external_interpretations`, approval/timestamps, shared usage links, cache fingerprinting and review history. The admin External Sources page displays localized CPV classification, outcome class, AI labels, limitations, related official notice links and review controls. The UI remains usable with AI disabled; existing interpretations remain reviewable.
- **Controlled live test (not performed):** In an isolated approved environment, apply migration 0018 to that environment, keep public publication off, set `WAKAPLY_AI_ENABLED=on`, `WAKAPLY_EXTERNAL_AI_ENABLED=on`, and the existing Fireworks model/pricing/limits settings. Sign in as an MFA platform administrator, open `http://localhost:3001/en/workspace/admin/external`, review the quoted maximum cost, check both confirmations for one observation, and run one interpretation. Verify the AI label, limitations, official link and human review actions, then turn both AI switches off. No live inference was performed during implementation.

**Verified offline:** 116 unit tests, 19 disposable PostgreSQL tests, 2 Playwright Chromium tests, TypeScript, ESLint and the Webpack production build passed. The disposable preview applied migrations 0016–0018 only in its own cluster and used mocked Fireworks output. No live inference, credits, publication, existing database changes, deployment or commit occurred.

### Disposable live AI review preview

`--external-live` now accepts an optional `--external-ai-review` flag. It runs the bounded live TED synchronization into a disposable PostgreSQL cluster, starts the built app with the mock MFA administrator and AI enabled, and keeps running for manual browser review. It does not call Fireworks automatically. The shared `ai_budget` is halted after the first recorded interpretation so only one explicitly approved live request can proceed. Publication and TED sync remain off in the running app. Fireworks values are forwarded from the local environment without being printed; the harness never prints credentials.

```powershell
$env:Path="$env:NVM_HOME\v24.12.0;$env:Path"; npm.cmd run evidence:preview -- "C:\Users\hp\Desktop\antipaying\private\tools\node_modules\@embedded-postgres\windows-x64\native\bin" --external-live --external-ai-review
```

The harness prints the local URL and cleanup instructions. Sign in with the isolated mock administrator fixture from `tests/browser/external-sources.spec.ts`, open External Sources, review the quoted maximum cost, check both confirmations and run at most one interpretation. Press `Ctrl+C` to stop the preview and remove the disposable cluster. This mode was not executed here; verification used mocked inference through the existing `--external` preview.
