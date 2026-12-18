# Phase 2: local setup and security verification

Phase 1 remains available when `WAKAPLY_AUTH_MODE=off`. The account pages explicitly show that persistence is unavailable in that state. An account can use the personal workspace and any organizations that admit it. Phase 1 local records are not automatically transferred. Device import transfers one previewed, explicitly authorized entry at a time; private need imports cannot become public as part of import.

## Local Windows provisioning (Phase 2.1)

Use Node.js 24.12.0 or a compatible Node version specified by `package.json`. The installed PostgreSQL dependencies are `postgres@3.4.11` and `drizzle-orm@0.45.4`; use `npm.cmd install` only if the project dependencies are missing. The setup does not need `psql`, Docker, Supabase credentials, or a hosted database.

Start only the dedicated Wakaply server first, using **127.0.0.1:54822**, bootstrap administrator **`wakaply_admin`**, SCRAM, and **`%LOCALAPPDATA%\Wakaply\postgres-data`**. Then, in the Wakaply project directory:

```powershell
npm.cmd run db:setup
npm.cmd run db:verify
npm.cmd audit
```

If `npm.cmd` is not on PATH and Node was installed with nvm-windows, prepend its installed directory in that PowerShell session: `$env:Path = "$env:NVM_HOME\v24.12.0;$env:Path"`. Enter the administrator password **only at the hidden local prompt**. Do not pass it as an argument, add it to environment variables, or paste it into chat. The script does not store it or print connection strings. Audit requires registry access and a failed/blocked audit does not show that the dependencies are clean.

The setup confirms the authenticated server endpoint, data directory, SCRAM settings, and dedicated database inventory **before writing**. It refuses additional databases, an unexpected database owner, unexpected role privileges/memberships, conflicting connection URLs, or existing roles whose credentials cannot be verified. It never drops databases, rotates existing passwords, modifies PostgreSQL server configuration, or connects to another application's database. Only `wakaply_dev` and `wakaply_test` are created or migrated; the PostgreSQL maintenance database is used for catalog checks and the provisioning lock. The role `wakaply_runtime` is restricted; `wakaply_migrator` owns the two databases. The migrator can `SET ROLE` to runtime for integration tests; runtime cannot assume the migrator role.

The script generates distinct random role passwords and a 32-byte session key when missing. Before creating roles, it atomically saves the generated settings to Git-ignored `.env.local` so interrupted setup can be rerun without regenerating credentials. New or rewritten files receive a private Windows ACL (or mode `0600` on systems supporting POSIX permissions). Nonempty existing settings are preserved, including explicit `WAKAPLY_AUTH_MODE=off`, `WAKAPLY_TEST_MAIL=off`, and existing Supabase values. A pristine setup defaults to `test` with the local mail preview enabled. If a configuration conflict is reported, review it manually rather than resetting a role or moving a database as a workaround. If a setup lock remains after interruption, remove `.env.local.wakaply-setup.lock` only after confirming no setup process is still running.

`db:setup` runs the versioned migrations in order on both dedicated databases, followed by the local `db/test-auth.sql` bootstrap. `db:verify` checks all four authenticated connections, migration checksums, the local auth schema, the role boundary, and RLS flags, then runs the real PostgreSQL integration suite. Both `db:verify` and `test:db` fail instead of skipping if their local settings are missing. To run migrations independently later:

```powershell
npm.cmd run db:migrate -- --test-auth
npm.cmd run db:migrate -- --test --test-auth
npm.cmd run test:db
npm.cmd run test:db-setup
```

### Isolated test authentication

To exercise the app locally without Supabase, set `WAKAPLY_AUTH_MODE=test` and `WAKAPLY_TEST_MAIL=on` in `.env.local` if you previously set either to `off`. Start or restart only Wakaply on `http://localhost:3001` after configuration. Test credentials are salted scrypt hashes; local verification and recovery links are single-use and expire. No mail is sent. This provider refuses nonlocal hosts, unexpected databases, and production mode. It cannot generate administrator AAL2 sessions. Never apply `db/test-auth.sql` to Supabase or production.
### Live Supabase integration (not exercised in this session)

- Set `WAKAPLY_AUTH_MODE=supabase`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (not the service role key), the canonical origin, and a separate session key. The server verifies the exact access token against Supabase Auth’s `/user` endpoint before deriving identity and its MFA assurance level. Enable email confirmation and email/password sign-in. Do not put Supabase service credentials in Wakaply.
- Allow the nine locale-prefixed `/account/verify` redirects in Supabase Auth for the chosen origin. Set the confirm-signup template URL to `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email` and the recovery template URL to `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`. Links display a confirmation screen before consuming a token. Enable TOTP MFA. Sign-up and recovery UI do not assert that mail was delivered.
- Provision a dedicated Supabase project/database separately if authorized later. Apply the same ordered SQL migrations as a trusted migrator with equivalent migration tracking; provision the restricted `wakaply_runtime` login first. Use a direct PostgreSQL connection with TLS and an independent runtime password. Keep the `wakaply` and `wakaply_meta` schemas out of the exposed Supabase API schemas. Do not give runtime ownership, memberships in privileged roles, or `BYPASSRLS`. The supplied CLI intentionally does not apply remote migrations. No hosted service was created for this phase.
- To assign an administrator, first verify the person’s Supabase user identity through trusted administration and have that user sign in to create their profile. From an authenticated *migration/administration* connection, update `wakaply.profiles.platform_admin` for the exact verified UUID. The assignment is audited. There is no app action for assigning administrator roles. The administrator must then enroll a TOTP factor and verify a current code via `/en/account/mfa`; DB admin checks require AAL2 for both reads and writes. Losing the role revokes access immediately.

### Integration and browser verification

Set `WAKAPLY_TEST_MIGRATION_URL` and `WAKAPLY_TEST_DATABASE_URL` to the dedicated `wakaply_test` database (migrator and runtime, respectively). Migrate it first by pointing `WAKAPLY_MIGRATION_URL` at the test migration URL in that shell. The integration suite verifies the runtime role against real PostgreSQL, uses isolated random IDs and a rollback transaction, and refuses to run without both test URLs. It does not replace live Supabase verification.

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run test:db
npm.cmd run test:browser
npm.cmd run build -- --webpack
```

For the real local authentication browser scenario, run a dev server configured with the local test provider and mail preview above, and set `$env:PLAYWRIGHT_TEST_AUTH='on'` before running Playwright. Set `$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE` only to use an installed Chromium-based browser instead of Playwright’s bundled one. The account screenshot test distinguishes unconfigured previews from authenticated screenshots. No verified-session screenshots can be produced while integration is disabled.

## Data and policy boundaries

- No Phase 1 fictional signal is written to PostgreSQL. Public discovery projects approved data only, without identifying account columns. Withdrawal and fulfillment immediately remove it from server-side public retrieval; withdrawal redacts request content and numerical details while retaining the minimum row, idempotency key, and audit/consent history. Previously copied/downloaded material is not in Wakaply’s control.
- Owners manage all members; managers may manage contributors/viewers and export; contributors can record and edit/delete their own missed sales; viewers are read-only. Acceptance links are shared manually and bound to a verified email. They expire after seven days, are single-use, and are rejected if the issuer’s current permissions no longer authorize the grant. Never enter customer-identifying information in missed sales.
- The workspace currently lists bounded pages (200 records per main view, 100 public results, 10,000 rows in an authorized export). Recurrence is exact-text grouping over active missed-sale rows, not AI or market analytics. CSV cells are escaped and spreadsheet formula prefixes are neutralized.
- `processing_jobs`, source identifiers, and stable demand IDs are extension points only. Future cluster membership, evidence, AI outputs, and validation surveys can reference demand IDs through separate tables with consent checks. No workers, automatic collection, sharing of local demo records, or Phase 3 intelligence are enabled.
## Configuration reference

| Variable | Use |
| --- | --- |
| `WAKAPLY_AUTH_MODE` | `off` preserves the local demo; `test` enables only the isolated local provider; `supabase` uses the configured Auth project. |
| `WAKAPLY_ORIGIN` | Exact local browser origin, normally `http://localhost:3001`; used for same-origin mutation checks and callback links. |
| `WAKAPLY_DATABASE_URL` | Application connection as the restricted `wakaply_runtime` role; never use a migrator or Supabase service credential. |
| `WAKAPLY_MIGRATION_URL` | Local migration connection, separate from the application connection. |
| `WAKAPLY_TEST_DATABASE_URL` / `WAKAPLY_TEST_MIGRATION_URL` | Restricted runtime and trusted migrator connections for the disposable `wakaply_test` integration suite. |
| `WAKAPLY_SESSION_KEY` | Server-only base64url-encoded 32-byte encryption key; distinct for each environment. |
| `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` | Auth project URL and publishable (or legacy anon) key, used by the server adapter only. |
| `WAKAPLY_TEST_MAIL` | `on` shows disposable local verification/recovery links in test mode; no outbound mail is sent. |

Migration order is `0001_foundation.sql` (tables and RLS), `0002_operations.sql` (request, membership and moderation operations), `0003_merchant_permissions.sql` (missed-sales operations and runtime grants), `0004_member_directory.sql` (organization directory and trusted administrator role auditing), and `0005_submission_key.sql` (strict submission keys and source-safe retries). The runner records each applied file and its checksum in `wakaply_meta.migrations`; add a new versioned file rather than editing an applied migration. `db/test-auth.sql` is a separate, opt-in local-only setup step. This order is documented, not a claim that migration execution was verified here.

## Verification closeout

- **Verified locally:** the existing dev server remained on port 3001. Prior Phase 2 run: strict TypeScript, ESLint, Webpack build, 17 unit tests and 13 Chromium tests passed. Desktop/mobile captures additionally checked that unconfigured auth controls were disabled, anonymous moderation exposed no queue, device-only demo records survived reload and stayed out of discovery, the tested cross-origin mutation returned 403, and a GET request to the mutation route returned 405. The follow-up also fixed a cross-runtime Intl hydration mismatch by serializing country and currency options on the server. The origin checks do not certify the full application or database permission model.
- **Fictional/demo:** featured opportunities are fictional. The screenshot examples for missed sales and request management were entered through the real Phase 1 forms in fresh disposable Chromium contexts. They used browser-local persistence, not PostgreSQL. No mock database or fake signed-in/admin state was used.
- **Pending:** PostgreSQL packages, dedicated local databases and credentials are still unavailable in this session. The real integration suite and the isolated authenticated browser scenario were skipped. RLS, tenant isolation, audit integrity, persistent workflows, live Supabase sign-in, email delivery/recovery and administrator MFA require their respective real integration runs before release. The local test provider was not exercised and cannot verify live Supabase behavior.

### Full-page preview screenshots

All captures use Chrome at **1440 px desktop** and **375 px mobile**. The protected screens show their honest unconfigured state; the two device-only captures are the available local equivalents, not authenticated workspace views.

| Screen | Preview path | Desktop | Mobile |
| --- | --- | --- | --- |
| Registration | `/en/account/signup` | [Desktop](../test-results/phase2-closeout/registration-desktop-unconfigured.png) | [Mobile](../test-results/phase2-closeout/registration-mobile-unconfigured.png) |
| Sign-in | `/en/account/signin` | [Desktop](../test-results/phase2-closeout/sign-in-desktop-unconfigured.png) | [Mobile](../test-results/phase2-closeout/sign-in-mobile-unconfigured.png) |
| Personal workspace | `/en/workspace` | [Desktop](../test-results/phase2-closeout/personal-workspace-desktop-unconfigured.png) | [Mobile](../test-results/phase2-closeout/personal-workspace-mobile-unconfigured.png) |
| Business workspace | `/en/workspace/business` | [Desktop](../test-results/phase2-closeout/business-workspace-desktop-unconfigured.png) | [Mobile](../test-results/phase2-closeout/business-workspace-mobile-unconfigured.png) |
| Missed sales (device demo) | `/en/for-businesses` | [Desktop](../test-results/phase2-closeout/missed-sales-desktop-device-only.png) | [Mobile](../test-results/phase2-closeout/missed-sales-mobile-device-only.png) |
| Request management (device log) | `/en/express-a-need` | [Desktop](../test-results/phase2-closeout/request-management-desktop-device-only.png) | [Mobile](../test-results/phase2-closeout/request-management-mobile-device-only.png) |
| Admin moderation (protected entry) | `/en/workspace/admin` | [Desktop](../test-results/phase2-closeout/admin-moderation-desktop-unconfigured.png) | [Mobile](../test-results/phase2-closeout/admin-moderation-mobile-unconfigured.png) |

Reproduce the unconfigured preview against the already-running server with `node scripts/capture-phase2-preview.mjs`. To use an installed Chromium browser, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. The closeout reused the three previously captured full-page desktop screenshots and captured the remaining eleven. The script does not start or reconfigure the server, create accounts, or connect to a paid service.
### Native POST origin check

Use the exact `WAKAPLY_ORIGIN` URL in the browser: `localhost` and `127.0.0.1` are different origins. Wakaply uses the site-wide `Referrer-Policy: strict-origin` header to preserve Origin on legitimate native POSTs while excluding the source path and query string from Referer. Do not override it with `no-referrer` on a page containing protected forms: Chromium sends `Origin: null` in that case, and the server rejects it. Null, missing, and foreign origins are not accepted. After restarting Wakaply from the Windows account that owns `.env.local`, set `$env:PLAYWRIGHT_TEST_AUTH='on'` and run `npm.cmd run test:browser -- tests/browser/phase-two.spec.ts tests/browser/origin.spec.ts` for the auth and origin regressions, or `npm.cmd run test:browser` for the full suite.
### Local test mail previews

On the generic mail notice, the test provider shows the preview only when `WAKAPLY_TEST_MAIL=on` and that request issued an eligible token. Verification and recovery use separate encrypted, purpose-bound, two-minute preview cookies; recovering one account does not replace a verification preview in another tab. A preview is cleared when redeemed, at sign-out, or when a new submission of the same purpose is ineligible. The underlying token expiry and one-use database check are unchanged. Live registration and recovery never display these previews.

If a preview is missing, optionally set `WAKAPLY_TEST_AUTH_DEBUG=on` before starting the local dev server. It emits fixed stage labels (such as `duplicate`, `issued_preview_off`, `preview_written`, `preview_missing`, or `preview_unusable`) only in development test mode. It never logs addresses, passwords, tokens, cookies, or connection details. Development request logging excludes verification and invitation pages because their URLs can contain secrets. For an authenticated smoke run against the configured local server, set `PLAYWRIGHT_TEST_AUTH=on` and run `npm.cmd run test:browser -- tests/browser/phase-two.spec.ts --trace=off`.
### Phase 2.3: Google through Supabase

Google is not active while `WAKAPLY_AUTH_MODE=test`. The Google button is visible but disabled in that mode; email verification, test mail, password recovery and private device records continue to work as before. The login flow does not upload browser-local data, merge test-provider identities into live identities, or grant administrator roles.

Manual activation (do not expose secrets):

1. In the existing Supabase project, confirm the Google provider is enabled. The Google Cloud provider redirect is the Supabase project’s Auth callback (`https://<project-ref>.supabase.co/auth/v1/callback` for the default hosted domain); the app return URL is separate. The application allowlist in Supabase must contain the exact `http://localhost:3001/auth/callback` URL provided for Wakaply. If Google restricts sign-in to test users, use an allowed account.
2. In `.env.local`, keep the existing `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, the restricted PostgreSQL runtime URL, and `WAKAPLY_SESSION_KEY`. Keep `WAKAPLY_ORIGIN=http://localhost:3001`. When ready to test live, change only `WAKAPLY_AUTH_MODE` from `test` to `supabase`. Never put a Google client secret or Supabase service key in Wakaply. Ensure the shell is not overriding `WAKAPLY_AUTH_MODE` before starting the server.
3. Restart Wakaply with `npm.cmd run dev`. Open `http://localhost:3001/fr/account/signin` (or any supported locale) in a private window, choose **Continue with Google**, and complete consent. Verify the callback returns to `/fr/workspace`, that the workspace reload still recognizes the user, and that sign-out works. Cancel a second attempt and verify it returns to the same language’s account page with a cancellation notice. Check email sign-in independently. Restore `WAKAPLY_AUTH_MODE=test` and restart before running the disposable test-auth browser suite.

The start route accepts only a same-origin POST. Supabase handles Google-provider state; Wakaply binds its exact, unprefixed callback to the initiating browser with a short-lived encrypted S256 PKCE verifier. Supabase consumes the code once, the server verifies the user before synchronizing a profile under PostgreSQL row-level security, and only then creates the existing encrypted session cookie. The callback clears the pending cookie, ignores externally supplied destinations, and redirects only to localized Wakaply routes. It is non-cacheable and excluded from development request logs; reverse proxies should likewise avoid logging callback query strings. Normal administrator AAL2 requirements still apply. No live Google or Supabase token exchange was exercised by the implementation checks.
### Phase 2.4: personal workspace

The localized overview (`/en/workspace`) links to `/en/workspace/requests`, `/en/workspace/saved`, and `/en/workspace/profile`. The authenticated editor is at `/en/workspace/requests/new`; editing an owned request uses an `edit` query on that route. The editor and device importer continue to use the existing protected actions. Public Express a Need still offers the device-only demo; it links to the authenticated editor rather than embedding another editor. Existing `/workspace?edit=<id>` links redirect to the new editor.

Overview counts and lists are scoped to the signed-in contributor, even for administrators. Saved demo reports are labeled as fictional; a saved public report that is no longer published is shown as unavailable and can still be removed. Delete/withdraw uses the existing request redaction action, retains the minimal audit/idempotency record, and does not hard-delete database rows. Administration appears in the navigation only when the database confirms administrator access for the session. Profile settings show verified email and the linked methods returned by the authenticated provider, when available; existing MFA controls remain separate from authorization.

For the authenticated browser and screenshot checks, stop only the Wakaply development server. From the Windows account that owns `.env.local`, start a temporary test-mode Wakaply process without changing the file:

```powershell
$env:WAKAPLY_AUTH_MODE = 'test'
$env:WAKAPLY_TEST_MAIL = 'on'
npm.cmd run dev
```

In a second PowerShell window, run:

```powershell
$env:PLAYWRIGHT_TEST_AUTH = 'on'
npm.cmd run test:browser -- tests/browser/workspace.spec.ts tests/browser/phase-two.spec.ts --workers=1 --trace=off --output=test-results/phase24-authenticated
```

The tests create disposable verified test accounts and write authenticated screenshots under `test-results/phase24-authenticated/`. End the temporary server and clear the shell overrides before restarting normally to return to the existing Google configuration.
### Phase 2.5: business workspace

The localized business routes are:

| Route | Purpose |
| --- | --- |
| `/[locale]/workspace/business` | Overview, organization switcher, counts, recent missed sales, recurring groups, quick actions |
| `/[locale]/workspace/business/missed-sales` | Searchable and filterable active missed-sales ledger, export, device import |
| `/[locale]/workspace/business/missed-sales/new` | Dedicated recording/editing form; `?edit=<id>` edits an authorized record |
| `/[locale]/workspace/business/requests` | Active customer requests shared with the selected organization |
| `/[locale]/workspace/business/recurring` | Exact recurring-demand groups and supporting-record links |
| `/[locale]/workspace/business/members` | Member list, role changes, removals, and invitations |
| `/[locale]/workspace/business/settings` | Organization profile and creation |

All routes preserve a validated `org` query parameter when a user belongs to multiple organizations. An organization that is not in the signed-in member's RLS-visible list does not fall back to another organization. The switcher submits to the same subsection. Legacy `/business?edit=<id>` links redirect to the dedicated editor.

Recurring demand is intentionally conservative. PostgreSQL trims each active missed-sale description, replaces runs of whitespace with one space, and compares it in lowercase. Rows match only when these normalized descriptions are identical. For each group, Wakaply shows the number of active records, the sum of quantities that were actually reported, how many records supplied a quantity, and separate budget ranges by currency and budget unit (total, unit, hour, or day). It never combines currencies or budget units, estimates missing values, forecasts demand, or claims AI interpretation. Deleted missed-sales rows do not participate.

Permissions remain unchanged: owners and managers manage the organization, members, invitations, profile, and exports; owners additionally manage owners and are protected as the last owner; contributors record and edit their own missed sales; viewers read only. All operations continue through the existing server-side authorization and RLS-bound database functions. CSV export remains limited to authorized members and active records.

For an authenticated regression run and screenshots, stop only the Wakaply development server. From the Windows account that owns `.env.local`, start a temporary test-mode process without changing the file:

```powershell
$env:WAKAPLY_AUTH_MODE = 'test'
$env:WAKAPLY_TEST_MAIL = 'on'
npm.cmd run dev
```

In a second PowerShell window, run:

```powershell
$env:PLAYWRIGHT_TEST_AUTH = 'on'
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm.cmd run test:browser -- tests/browser/business.spec.ts --workers=1 --trace=off --output=test-results/phase25-authenticated
```

The suite creates disposable `example.invalid` accounts and temporary organizations. It verifies subsection navigation, organization switching, last-owner messaging, viewer restrictions, missed-sale recording/editing/deletion/filtering/export, recurring quantity and budget summaries, and 375 px overflow. It does not touch existing organizations such as Meridian Retail. End the temporary server and clear the shell overrides before restarting the normal Google-enabled server.

If the managed shell cannot read `.env.local`, run database and authenticated browser verification from the owning Windows account:

```powershell
npm.cmd run db:verify
npm.cmd test
npm.cmd run test:db
```