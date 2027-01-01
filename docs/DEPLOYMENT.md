# Deployment Guide

This guide documents the official production path for the Cloudflare Worker API, Cloudflare Pages frontend, versioned npmmirror assets, WeChat Mini Program, and Playwright report site.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Configuration and Secrets](#configuration-and-secrets)
3. [CI Deployment Pipeline](#ci-deployment-pipeline)
4. [Frontend CDN and Caching](#frontend-cdn-and-caching)
5. [Release Process](#release-process)
6. [Local Verification](#local-verification)
7. [Production Verification](#production-verification)
8. [Rollback](#rollback)
9. [Troubleshooting](#troubleshooting)

## Prerequisites

### Toolchain

- Node.js `22.22.1` from `.nvmrc`; `package.json` accepts Node.js `>=22.18.0` (default type stripping, used by `scripts/new-game`).
- pnpm `10.32.1` through the `packageManager` field.
- Wrangler is a workspace dependency. Do not install a separate global copy.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm exec wrangler --version
```

### Service Setup

The official deployment requires:

- A Cloudflare account with the D1 database, R2 bucket, Durable Object namespaces, Analytics Engine datasets, Worker custom domain, and Pages project named in the Wrangler configuration.
- Configure the `GAME_MEDIA` bucket lifecycle to expire the `drawbluff/` prefix after 48 hours before enabling 画里有话; preserve the existing rules for other prefixes.
- Rate Limiting bindings (`[[ratelimits]]`) need no provisioning; `namespace_id` values are account-unique integers chosen in `wrangler.toml` and counters are per Cloudflare location.
- A GitHub repository with Actions enabled and the deployment secrets listed below.
- The npm package `werewolf-judge-cdn` configured with a GitHub Actions trusted publisher for this repository and workflow `ci.yml`.
- GitHub Pages configured to deploy from GitHub Actions for the merged Playwright report.
- A WeChat Mini Program whose AppID and upload key match the workflow configuration.

Forks and self-hosted deployments must replace the official account IDs, database IDs, bucket and project names, custom domains, npm package name, Sentry project, GitHub feedback repository, and WeChat AppID. Do not point a fork at the official production resources.

## Configuration and Secrets

### Client Build Environment

The web client is built by Vite from `packages/web`; any `VITE_*` value is embedded in the client bundle and must never contain a secret. Use a gitignored `.env.local` in the web package for local overrides.

The frontend CI build provides these values directly:

| Variable            | Purpose                                                               |
| ------------------- | --------------------------------------------------------------------- |
| `CF_PAGES_BRANCH`   | Selects `VITE_DEPLOY_ENV`; `main` maps to `production`                |
| `WEB_ASSET_BASE`    | Versioned npmmirror CDN address used as the Vite `base`               |
| `VITE_SENTRY_DSN`   | Public client DSN embedded in the web bundle                          |
| `SENTRY_AUTH_TOKEN` | Build-only source-map upload credential; never embedded in the bundle |

### Worker Error Reporting

The Worker uses Sentry Cloudflare 11 with `nodejs_compat`. Shared options in
`packages/api-worker/src/platform/observability/sentryOptions.ts` avoid the broader
v11 collection defaults: user/IP collection stays enabled for HTTP requests and disabled
for Durable Objects. Cookies, request/response bodies, AI inputs/outputs, database
query data, and GraphQL documents/variables are explicitly disabled.

Clients remain per invocation (`cacheClient: false`) and tracing stays in transaction
mode (`traceLifecycle: 'static'`) so this SDK upgrade does not change request isolation,
cross-request error counts, or trace delivery. Transaction mode is a compatibility
setting; migrate dashboards before switching to streamed spans. Sentry logs no longer
require `enableLogs` in v11. Self-hosted Sentry must be version 26.4.2 or newer.

### Investigating a stalled room

For host music, expand `room.bgm.playback` in the client timeline. A successful
play request does not prove audible output. Compare the catalogue track ID,
position, duration, gain, media readiness, pause flag and audio context state.
Every five seconds during foreground playback the client checks for position
changes and a running context. It reports first progress, one anomaly per
interruption and subsequent recovery, not periodic samples. Background pauses
and playlist gaps stop the check. Settings previews are not room events.

In **Admin → 房间**, each listed room has a diagnose key that opens its timeline in a
panel. A listed room is read by its instance ID from the room's creation onward. A
deleted room is looked up by its four-digit code under the table, over the last
seven days, and may span several instances that shared the code.

The Worker queries each provider on demand, one source and one page per request,
with an 8-second deadline per page. Both queries filter to the recognized
checkpoints at the provider (Sentry: the `RoomDiagnostics` module's events and the
legacy runtime lines; Workers Observability: the checkpoint messages), so a page
holds up to 100 checkpoints and its cursor continues with older ones. Each page
reports its oldest row's time, which the panel shows as the point before which
nothing is read yet. A row outside the query, or a Workers page that is not newest
first, fails that page as `invalid`: the events view takes no sort order, so the
order is checked rather than assumed. A failed first page is the source's failure;
a failed earlier page keeps the rows already read and can be retried on its own.

Times show in the browser's local time, or in Beijing time when toggled. Permission errors,
missing configuration, rate limits and timeouts are not empty results. Old events
without an instance ID are separate, not evidence that two events belong to the
same game.

Before deploying, provision both read-only Worker secrets below. Local development
uses the same secret names in the ignored Worker `.dev.vars`. The project slug
and organization match the web release configuration; the Worker reuses the
existing account and script name. Never use the release token or dashboard cookies.
The [Sentry Logs retention](https://docs.sentry.io/security-legal-pii/security/data-retention-periods/)
is 30 days, but the combined view uses the shorter Workers retention. The free
allowances observed were 5 GB/month for Sentry Logs and 500 MB/day shared by
Workers observability datasets; ingestion limits can leave gaps in either source.

Use the two read-only log views with the same UTC interval. Start with the four-digit
code, then restrict to one room instance (`roomId`) and one game in that room.
Never join reused codes or assume that browser clocks agree.

1. In **Sentry → Logs**, query `roomCode:1234 module:RoomDiagnostics`. Use `event`
   for checkpoints and `commandId` for a particular attempt and its replays.
   `clientBuild` identifies the CI build by its first 12 commit digits; it can be
   absent on historical or local logs. Select numeric and boolean attributes by
   type (`tags[revision,number]`, `tags[visible,boolean]`), not as bare string fields.
   Missing visibility is unknown, not a background transition.
   `room.sync.completed` describes an applied sync, not every broadcast. Compare
   revisions with subsequent `room.action.ready` or `room.action.blocked`. These
   describe task eligibility, not visibility to a human. **玩家操作排查** in the same
   panel includes `room.interaction.checkpoint` and its six interaction stages.
   `mounted` means an entry rendered, not that it was unobstructed. `confirm`
   opens a confirmation, `guarded` records only the first tap during its 400 ms
   protection, and `armed` ends that protection. `reading` and `resume` distinguish
   reading from waiting for the host to restart audio. Join by the opaque `taskId`
   to the send, then by `commandId` to replays and settlement. A reload can lose
   the local task reference; never infer a missed turn from a missing row. Only
   match within the same room instance and player. An ambiguous command stays
   unlinked. The two-second timeline groups are display only, not correlations.
   Inspect the last client checkpoint separately from the server decision. Offline
   blocks and explicit delivery failures can flag a suspected obstruction; reading,
   guard taps, rule refusals and silence cannot. Check loaded pages and source
   errors before drawing conclusions. The **只看异常** filter retains the related
   recovery steps in each matching task. `syncing` also occurs on a healthy
   foreground return over the same socket. `connecting`, `hidden`, `backoff`,
   `idle` and `closed` describe separate connection states. Only an explicit
   `waiting` cause of `offline` produces a new offline action block; older
   clients conflated non-live states. Cross-check older rows against link events.
   Narrated games distinguish batch preparation (`room.audio.started`) from the first
   clip starting (`room.audio.playbackStarted`), completion, acknowledgement request
   and confirmed success. `interrupted` means a deliberate background pause, not failure.
   `stalled` and `failed` are anomalies: inspect the stage, time without progress,
   media position, readiness and pause state. `retryRequested` is a host gesture;
   `recovered` requires a successful acknowledgement, not just another playback attempt.
   A missing completion alone does not prove a stall (the host may have left).
2. In **Cloudflare → Workers & Pages → Worker → Observability → Events**, filter
   `roomCode = "1234"` and narrow by `commandId` for a public command. Distinguish
   replay from a new decision, `domainRejected` from success, and delivery to a socket
   from application by a browser. For abnormal closes use `roomCode = "1234" AND code = 1006`.
   Check `room protocol mismatch` for stale pages (terminal 1002; refresh the page).
   On a refused user command, `commandKind` and `rejectionCode` are allowlisted
   categories; `other` deliberately hides unknown or private values. Do not infer
   a specific action from it.

   Follow the [room contract allocation rules](realtime-link-redesign.md#31-共享协议-v3)
   and deploy Worker before Web:

   - An incompatible command or snapshot for one game needs a fresh override for that game only.
   - An incompatible shared frame needs a fresh default and removal of all overrides.
   - A compatible change, such as a layout-only update, needs no contract change.

#### Coordinated room and diagnostics cutover

This procedure applies only to the [room decision cutover](room-decision-design.md#11-合并切换和恢复),
not to routine deployments or contract allocation. That cutover expires pre-release rooms,
including games in progress. No drain, room migration or dual protocol is required.

Before switching, verify the 48-hour R2 lifecycle rule on `drawbluff/`. A retired room cannot
check its drawing references and will not delete PNGs directly. Monitor `retiring incompatible room`,
outbox failures and directory reconciliation. Preserve failed rows for [recovery](outbox-recovery.md);
do not clear the DO to free a code. A retirement write also counts as a new-format write for rollback.

1. Deploy `deploy-api-worker` then `deploy-frontend` through [CI](../.github/workflows/ci.yml).
   Verify both ran for the same revision. Reload cached player pages, WeChat web-views
   and admin tabs: the old admin decoder rejects new task IDs, `armed` and block reasons.
2. Check that old links and connections end with a clear room or version error, not
   a retry loop. Reusing a room code must not replay old commands into the new room.
   Check creation, joining, reconnect, replay and the diagnostics timeline on a new room.
3. If deployment fails before new-format writes, roll back Worker and Web together.
   After new writes, use a pair that can read them or fix forward. Refresh and repeat
   the checks. Restoring service does not restore expired rooms.

All games share transport diagnostics. Readiness applies to declared room tasks,
not to every optional control. High-frequency strokes, reactions, guesses and card claims aren't
logged individually as ordinary successful commands. Missing evidence (offline client,
expired data, filtering, quota or unsupported control) is **unknown**, not inactivity.

After rollout compare seven complete UTC days including peak traffic against the prior
week. Check **Cloudflare Observability → Usage** for dropped days and ingestion by
dataset; the 5% Workers trace sample is separate from Workers Logs and Sentry's 20%
performance sample. Check **Sentry → Stats & Usage** for Logs bytes and Errors by
outcome separately (quota, spike protection, client discards). If trace coverage is
insufficient, adjust only the traces sampling rate; do not sample away individual
command results. Reverting the diagnostics needs no state or protocol migration.

### Site Maintenance Mode

After deploying the API Worker and frontend, open `/admin` and sign in with the admin
password, or tap the maintenance page's moon four times (no more than three seconds
between taps) to reach the same password gate. The default **维护** tab lets you
enable or disable maintenance, write the maintenance message, and select **自动恢复时间**.
The date/time picker uses the administrator's displayed device timezone and stores
an absolute ISO timestamp; visitors see it in their own timezone.
Its live preview matches the standalone public maintenance page.
Click **保存维护设置** to apply changes; editing alone does not publish them.

The only production configuration is `system/maintenance.json` in the dedicated
`PUBLIC_MAINTENANCE` R2 bucket, not in D1. Development, tests, E2E and paired previews
use their isolated `GAME_MEDIA`, never the production object. Admin authentication (`GET /admin/session`), configuration
read/write (`GET` / `POST /admin/maintenance`), and public status (`GET /maintenance`)
do not query D1. The admin portal is outside player authentication and remains
accessible during maintenance, although its database-backed tabs still require D1.
Do not apply a bucket-wide expiry rule to this configuration object.

Player pages check uncached status before mounting authentication/game services,
then every 60 seconds while visible, at the scheduled end time, and when the page regains focus. Enabling
maintenance unmounts the player UI and closes its room links; disabling it restores
the current URL on the next successful check. Visitors can also check manually.
Hidden/offline pages check when they become active/reconnect; this is a UI gate, not
an API lockdown or a forced disconnection of older frontend deployments.

Maintenance status is an application-scoped Query (`meta.authScope: 'application'`).
Login, account switching, and logout cancel and remove session queries only; queries
without an explicit scope remain session-scoped. Authentication changes must not
cancel maintenance checks or reset the gate to its startup loader during gameplay.

An enabled configuration requires a future recovery time. At or after that instant,
the server reports maintenance as disabled, without a cron job, D1 query, or read-time
R2 write. A saved expired setting cannot keep the site locked; to extend maintenance,
save a new future time before it expires. You can also disable it manually at any time.
The page rechecks the server at the deadline rather than trusting the visitor's clock
to unlock the site. Status/storage failures are shown as errors rather than silently
treating maintenance as disabled. No database migration is required.

### Optional capacity cutovers (off by default)

**Merge blocker:** the first main deployment installs **both** the route and the R2
binding, even with both Web switches off. Do not merge until an operator has confirmed
the prerequisites below, frozen maintenance edits, seeded and verified the object,
and checked both GitHub repository Actions variables are absent or `false`. Do not
enable either switch until that deployment has passed both sets of live checks.

The same Pages bundle serves several origins. Keep
`VITE_CF_API_URL=https://api.werewolfjudge.eu.org` in `packages/web/.env.production`.
Use **Settings → Secrets and variables → Actions → Variables** (repository variables,
not secrets, Pages settings or `VITE_*`). Missing/empty means `false`; only lowercase
`true` enables a switch. Other nonempty values except `false` block Pages upload.

| Switch                    | Only on `https://werewolfgamer.com`                     |
| ------------------------- | ------------------------------------------------------- |
| `MAIN_SAME_ORIGIN_API`    | API and WS use `/_wwgj`; includes Worker `/maintenance` |
| `MAIN_PUBLIC_MAINTENANCE` | Read the public object before any Worker confirmation   |

`https://werewolfjudge.eu.org`, `https://werewolfgamejudge.pages.dev` and other origins
retain the absolute API and its `/maintenance` even with both switches on. This is origin
selection, not failover. Full-stack previews keep their paired Worker. The `same-origin`
API sentinel and `VITE_PUBLIC_MAINTENANCE_URL` override are for non-production testing only.
Keep native mini-program and other external API clients on their existing absolute URLs;
verify the embedded web-view on its actual origin.

GitHub Actions builds the bundle, not Pages. A push to `main` or normal `main` dispatch
with empty `recovery_sha` runs `publish-frontend-assets` after static checks; `scripts/build.sh`
maps `CF_PAGES_BRANCH=main` to `VITE_DEPLOY_ENV=production`. Pages publication requires
the CI gate, successful Worker deployment, published assets, current main HEAD and CDN check.
Only `deploy-frontend` injects the two booleans into the downloaded `index.html` before
upload, then repeats the boot check. No extra request, executable inline script, CSP
change, secret or per-switch CDN version. Repeated releases of a SHA reuse the npm
assets, never a previously patched HTML file. PR builds and recovery cannot cut over.

**Before merge — API route.** `packages/api-worker/wrangler.toml` retains the existing
`api.werewolfjudge.eu.org` custom domain and all bindings.
Confirm account/zone ownership, Workers Scripts and Workers Routes edit permissions for the
deployer, proxied DNS, Pages route precedence and cache bypass first. DNS and cache settings
were not verifiable with read access (403); obtain the necessary read permissions and separate
approval for any edits. Route directly to `werewolf-api`, never via a Function or fetch proxy:

```toml
[[routes]]
pattern = "werewolfgamer.com/_wwgj/*"
zone_name = "werewolfgamer.com"
```

**Before merge — public status.** Require independent confirmation of the bucket
`werewolf-public-maintenance` and `https://status.werewolfgamer.com/system/maintenance.json`.
Verify R2 bucket/object and custom-domain permissions, DNS, TLS and cache rule permissions.
With separate approval use a dedicated Standard bucket containing **only** that object;
never expose `GAME_MEDIA`. Require GET CORS for `https://werewolfgamer.com`, no credentials,
no redirects, no lifecycle expiry, and cache bypass including negative responses. Verify
the exact origin from a browser; never direct additional origins there without testing CORS.

```toml
[[r2_buckets]]
binding = "PUBLIC_MAINTENANCE"
bucket_name = "werewolf-public-maintenance"
```

Freeze admin edits through Worker rollout. Save a rollback copy, validate the current
setting in `GAME_MEDIA` against the admin response (including trusted expiry; if absent,
use the validated disabled default), and seed just this JSON object with
`Content-Type: application/json` and `Cache-Control: no-store`. Verify content, headers
and CORS before merge. Missing or invalid production data fails closed; there is no
fallback to media. The binding changes the **single** Worker source for all clients
at deployment, without dual writes. Never expose the original bucket.

**After merge — both switches off.** Wait for the gated main Worker and Pages deploys.
Verify admin/API/object agreement before reopening edits. Confirm HTTPS, authenticated
HTTP, WebSocket upgrades, media isolation and uploaded URLs, `/room/*` shares, admin
and SPA navigation. Check direct route precedence and absolute API CORS on aliases.
Test disable, enable, trusted expiry, errors and overwrites within one minute across edges,
including foreground resume, aliases and old tabs, in an approved maintenance window.

**Activate or reverse one switch at a time.** Drain queued/running deployments before
each change. Check both persistent values, change only the intended one, then start
a **fresh** CI · Main dispatch on current `main` with empty `recovery_sha` (no commit
or PR). This repeats the full gated deployment including migrations and Worker, not
just Pages. Do not rerun an older queued configuration. Check the actual
`data-main-api` and `data-public-maintenance` on a fresh page after upload; changing
variables alone does not publish and future main builds inherit their current values.
Enable API first. Confirm one Worker invocation, no same-origin preflight, no extra
Pages invocation and unchanged aliases. Monitor latency and errors before the separate
status rollout. To reverse either, set just that variable to `false` and dispatch again.
Retain the route for old tabs and persisted upload links.

Disabled: one R2 GET, zero Worker requests. Enabled (including expired until explicitly
disabled): one direct GET plus one Worker confirmation and its R2 GET. Count both. Failures
surface at the gate; there is no silent fallback. Roll back only this Web switch first.
Keep the public source current until old tabs drain; freeze edits and copy the latest validated
setting back to `GAME_MEDIA` before reverting the Worker source selection and binding
together, regenerating types (`pnpm -C packages/api-worker run types`) and redeploying.
Do not roll the Worker back to a stale object. Recheck admin and aliases before unfreezing.

- **Compatibility:** deploy the Worker before Web. Keep `/room/batch` until clients drain;
  each 1–5 item list spends one token per admitted code. Stop on first denial. With no
  admissions return 429; otherwise preserve order and put `{ success: false, reason:
"RATE_LIMITED" }` in each unqueried slot, never `null`. Do not resplit or retry refusals.
  Never cache by room code across visits.
  The existing status GET without `sync=1` returns the original four counters. Use the fixed
  `/api/gacha/status?sync=1` for `{ status, waitMs }` so changing balances do not fragment
  the cross-origin preflight cache. Old Workers ignore the query; only POST grants. Keep the 60-second
  freshness boundary and explicit mutation/settlement invalidation. Auto-claim only
  in the foreground; on resume recheck overdue status before attempting a grant.
- **Accounting:** run `node scripts/room-capacity.mjs` from the checkout for disposable
  workerd SQLite samples (warm-up + 20 paired trials, total local request latency including
  initialization and reopen). Alternate layout order; exclude each warm-up. For every
  workload/layout, `metrics` reports sum, min, nearest-rank p50/p95, max and whether
  each metric was constant in the observed trials, not a guarantee of determinism.
  Byte sums span disposable rooms, not one database. Idle socket sweeps are separate
  single controlled simulations (`trials: 1`), not latency samples or part of these totals.
  Synthetic SQL rows are followed by real command transactions
  (12-player first night and 20-player Spotmatch); the clock advances manually, the workload
  acknowledges claimed effects without external delivery and clears their alarms. Baseline
  reads the schema and pipeline from `659ecaf8`, sharing unchanged game code. Count final
  cursor totals once, separately track alarm sets, KV, D1, R2 and storage bytes. Compare the
  same UTC day by script including Pages and by DO namespace; record rejected demand,
  sampling uncertainty and unattributed residuals separately. Do not extrapolate a daily
  budget from rolling route totals. Existing tables are never rebuilt for this optimization;
  rolling back leaves new outboxes readable. Do not replay successful external effects.

### Worker Runtime Secrets

`packages/api-worker/wrangler.toml` declares the required Worker secrets:

| Secret                        | Purpose                                                        |
| ----------------------------- | -------------------------------------------------------------- |
| `ADMIN_PASSWORD`              | Admin API authentication                                       |
| `CF_API_TOKEN`                | Cloudflare Analytics API queries from the admin API            |
| `CF_OBSERVABILITY_READ_TOKEN` | Workers Observability: Read, restricted to the Worker account  |
| `SENTRY_LOGS_READ_TOKEN`      | Internal integration with Organization: Read (`org:read`)      |
| `GEMINI_API_KEY`              | Gemini AI requests                                             |
| `TAVILY_API_KEY`              | Free-tier FibKing source discovery and definition verification |
| `GITHUB_REPO_OWNER`           | GitHub feedback integration configuration                      |
| `GITHUB_TOKEN`                | Create and update feedback issues and comments                 |
| `GITHUB_WEBHOOK_SECRET`       | Verify feedback webhook signatures                             |
| `JWT_SECRET`                  | Sign access tokens and derive refresh-token successors         |
| `RESEND_API_KEY`              | Send password-reset email through Resend                       |
| `WECHAT_APP_ID`               | WeChat `code2Session` client identifier                        |
| `WECHAT_APP_SECRET`           | WeChat `code2Session` credential                               |

Set each value through Wrangler's interactive prompt. Never put secret values in a command, shell history, committed file, or documentation.

FibKing supply is disabled by default. See [the supply and migration runbook](fibking-word-supply.md) before enabling it.

```bash
cd packages/api-worker
pnpm exec wrangler secret put JWT_SECRET --config wrangler.toml
pnpm exec wrangler secret list --config wrangler.toml
```

### GitHub Actions Secrets

| Secret                  | Job                         |
| ----------------------- | --------------------------- |
| `CLOUDFLARE_API_TOKEN`  | Worker and Pages deployment |
| `CLOUDFLARE_ACCOUNT_ID` | Worker and Pages deployment |
| `SENTRY_DSN`            | Frontend production build   |
| `SENTRY_AUTH_TOKEN`     | Frontend source-map upload  |
| `MINIAPP_UPLOAD_KEY`    | WeChat Mini Program upload  |

`GITHUB_TOKEN` is supplied by GitHub Actions. Frontend asset publication uses npm trusted publishing with OIDC and `id-token: write`; there is no `NPM_TOKEN`. **Before merging**, enable both publish and [Allow npm dist-tag](https://docs.npmjs.com/adding-dist-tags-to-packages/) for the `werewolf-judge-cdn` trusted publisher `ci.yml`. Tag promotion requires npm 11.21.0 or later in the 11.x series.

`ci.yml` grants `contents: read` at the workflow level. A job that needs more declares its full set in its own `permissions` block, where every unlisted scope is `none`:

| Job                       | Write scopes              | Used by                                                   |
| ------------------------- | ------------------------- | --------------------------------------------------------- |
| `publish-frontend-assets` | `id-token`                | npm trusted publishing (OIDC)                             |
| `deploy-frontend`         | `deployments`, `id-token` | Pages deployment record and post-deployment npm promotion |
| `deploy-miniapp`          | `deployments`             | WeChat development upload receipts                        |
| `github-release`          | `contents`                | Source tag and GitHub Release only                        |
| `recover-release`         | `contents`                | Same source objects; reads original Actions gate evidence |
| `deploy-e2e-report`       | `pages`, `id-token`       | `actions/deploy-pages`                                    |
| `failure-digest`          | `pull-requests`, `issues` | PR failure-digest comment and the flake-ledger issue      |

Both CI entry points grant the `tests` call the write scopes needed by `failure-digest`.
Inside `ci-tests.yml` only that job requests them. Other checks, including `e2e-run.yml`, run with `contents: read` only. Neither caller passes deployment secrets.

## CI Deployment Pipeline

`ci.yml` (CI · Main) handles pushes to `main` and manual dispatches. It remains the npm trusted publisher. A nonempty `recovery_sha` selects [source release recovery](#release-process) instead of CI and deployment.
`ci-pr.yml` (CI · PR) handles all pull requests targeting `main`, including forks whose source branch is named `main`.
Main and PRs call `ci-static.yml` and `ci-tests.yml` in parallel. Both keep `ci-gate` at the top level so the required check name does not acquire a caller prefix.
PR CI listens for open, synchronize, reopen and both draft transitions. [GitHub does not run `pull_request` workflows while a PR has merge conflicts](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request). Resolve conflicts first, then verify a new `CI · PR` run for the current PR head and Ready state. Require that run's `ci-gate` conclusion to be `success`; a missing run or an earlier green check is not evidence.

When a draft conversion starts a run, it cancels the previous workflow for that PR, not just individual jobs. Other PRs, main and manual Single Spec and Visual runs are independent.
Drafts keep static checks, workspace builds and non-browser tests with their job logs and unit artifacts. They skip automatic fork builds, functional and visual browser pipelines, their dedicated builds and reports. The required `ci-gate` fails explicitly. A `ready_for_review` run uses full CI even on the same SHA. [Manual visual comparisons](game-ui-mock-design.md#visual-preview-ci) never replace this gate.

```text
quality + lint + links + actions-lock + test-root + test-web + test-api-worker + catalogues + (build-web → e2e) + (build-visual → e2e-visual)
└── ci-gate (all required jobs must succeed)
	├── deploy-api-worker (main only)
	│   └── deploy-frontend (main only; waits for API deployment and the published assets)
	└── deploy-miniapp (main push only; conditional upload)

quality + lint
└── publish-frontend-assets (main only; runs alongside the test jobs)
```

E2E uses local Wrangler/D1 and a local web build. It validates the commit independently of production deployment and does not wait for deploy jobs. All production deployment jobs wait for `ci-gate`, so remote migrations and releases cannot start while required tests are still running or have failed. The one production-side step ahead of the gate is `publish-frontend-assets`: it publishes an immutable, commit-versioned asset package that nothing references until `deploy-frontend` publishes the HTML. E2E reports are published separately after the matrix finishes.

### Actions sidebar

Keep **CI · Main**, **CI · PR**, **Preview · PR**, **E2E · Single Spec**, **E2E · Visual**
and **GitHub Release · tag notes only** pinned via **Workflow options → Pin workflow**.
**Internal · E2E Runner** is called by CI and both manual E2E workflows.
Look for its jobs in the caller's run, not in its own run list.
**Preview · PR** accepts only dispatches on `main`. The private
GitHub App filters completions before dispatch, not inside a skipped workflow.
GitHub can still show a skipped read-only build for an unrelated label addition:
the isolated `pull_request` build must not run fork code in a main-branch context.
Main uses GitHub's default push title rather than the entire commit message.
**Maintenance · Cache Cleanup** runs only for a closed PR with remaining merge-ref caches.
It verifies the PR again and deletes by cache ID, never by shared key. CodeQL
and dependency caches on `main` are left to GitHub's own retention policy.
**Maintenance · Reward Thumbnails** is a manual asset build. Pins and
disabled states are repository settings, not part of workflow YAML. Reuse
the single-spec and visual workflows for experiments where possible. When
retiring a temporary workflow, disable it in Actions to retain its history
without leaving it among the active workflows.

### Preview router

Install the private App on `olveryu/WerewolfGameJudge` only. Grant Actions
read/write (required for dispatch), Pull requests read and mandatory Metadata
read. Subscribe to Workflow run and Pull request. Use the HTTPS `/github`
endpoint of `wwgj-preview-router` with a unique webhook secret. Keep the App
private key, App ID and shared secret in that Worker only (`APP_PRIVATE_KEY`
as multiline PEM, `APP_ID`, `WEBHOOK_SECRET`). Never give it Cloudflare tokens.

Before switching, check the installation ID and the existing registry D1 ID.
Deploy `pnpm exec wrangler deploy --config scripts/preview-router/registry.toml` first.
This private Worker has no public route. It exposes only PR numbers, live
revision names for comment repair and whether any resource is not live.
The router gets a service binding, not D1 access.
From the worktree root, run `pnpm exec wrangler deploy --config scripts/preview-router/wrangler.toml`
for observe mode. Use `pnpm exec wrangler secret put NAME --config scripts/preview-router/wrangler.toml`
for each binding. Verify a signed ping
and the installation delivery (`verified observe` checks token issuance and
repository access). Check the scheduled trigger in observe mode before merging.
Observe mode neither dispatches nor requests redeliveries. Immediately after the
dispatch workflow lands on main, use `pnpm exec wrangler deploy --config scripts/preview-router/wrangler.toml --var MODE:live`.
A normal redeploy switches back to observe. For manual recovery dispatch
`fork-preview.yml` on main with `operation` (`fork` for fork CI, `stack` for
any full-stack build, `cleanup` for reconciliation), `pr`, and for
publication the successful run's `run_id`, `attempt` and full `sha`.
The workflow rechecks GitHub evidence; inputs alone never authorize deployment.
Signed events receive HTTP 202 only after durable receipt. Separate alarms
recheck the PR and latest attempt for each target. A failed optional job cannot
veto a different preview: require the exact `ci-gate` and corresponding build
on that attempt. Missing, cancelled, ambiguous or incomplete evidence blocks it.
Use **Re-run all jobs** after partial reruns. The two paths may produce separate
dispatches; a pending Pages approval does not hold the full-stack queue.

Receipts are keyed by mode, operation, PR, source run, attempt and SHA for seven
days. Alarm failures back off; on retry exhaustion inspect Worker exceptions and
redeliver the event in App settings. Replaying a stack completion rechecks the
current CI/build pair and wakes an exhausted pair without restarting a successful
one. Since CI reruns can reuse the same standalone build, each pair records
matching dispatch IDs before sending. Only a new matching run in the latest
100 main dispatches counts as evidence after a lost response;
the executor serializes duplicates, checks the Pages bot marker and reuses the
live stack. A crash between Pages upload and posting its comment can still leave
an unreferenced Pages deployment. A dispatch acknowledgment is not deployment
success: inspect Actions and rerun failed deployments separately.

At minute 17 UTC each hour the Worker checks the registry and PR cache refs,
and in live mode requests replay of failed original App deliveries from the last
three hours. Inspect older failures manually. Empty sweeps create no Actions runs.
To roll back, redeploy in observe mode and use manual dispatch for maintenance;
automatic recovery is paused too. Verify both old and new resource removal before
retiring the old cleanup code. Do not roll back to code unable to retire `wwgj-pv-`
while native previews remain registered.

### Opt-in full-stack previews

Only the upstream repository owner can authorize full-stack previews by adding
`full-stack-preview` to a specific open PR targeting `main`. This includes approval
for future revisions on that PR, not for other PRs from the same contributor.
Remove the label to revoke. After reopening, remove and reapply the label.
There is no second environment review. Ordinary Pages previews remain independent:
unlisted forks still need review for each frontend deployment.

The trusted workflow reads GitHub's label history, checks the owner by numeric ID
and binds publication to that label event. The matching PR CI and preview build
must succeed for the current head, with both original and rerun actors restricted
to the PR author or upstream owner. Other actors pause publication. This checks
the current runs, not the entire push history: a later authorized push or rebase
can deploy changes from intermediate commits. Review the PR before labeling it.
The owner label is rechecked before provisioning and activation. The registry
no longer grants deployment authority.

Removing the label or closing a labeled PR signals reconciliation directly
through the App, independently of cache cleanup. Unlabeled pushes start no separate build.
This signal only requests reconciliation: the trusted main job checks
the registry and live GitHub state before deleting anything. No workflow needs
Actions write for previews or a `pull_request_target` exception. The hourly sweep
also covers missed events and forks whose workflows have not been approved.

A fresh D1 receives the PR migrations and shared
word fixtures, never the local dev login, rewards or production data. The last
published revision stays live until its replacement passes smoke checks.

Configure `CLOUDFLARE_PREVIEW_API_TOKEN` in the automatic `full-stack-owner`
environment. The former `full-stack-preview` environment is not used. Use preview
credentials only, never the production token. Automatic retirement uses a **different**
`CLOUDFLARE_CLEANUP_API_TOKEN` in `full-stack-cleanup`, without review. Restrict
both environments to the `main` branch only. Both token types need Workers Scripts,
D1 and Workers R2 Storage Edit for the account in `CLOUDFLARE_ACCOUNT_ID`.
These permissions and free quotas are account-wide, not resource-scoped.
Never put either token in the PR build or deployed Worker.

The read-only `pull_request` build uploads only the site, one Worker module and
SQL, all from the same PR head. Older branches must sync `main` before opting
in; the build checks for shared fixtures and runs the API resolver tests. In full-stack mode
the client requires the exact HTTPS `wwgj-pv-<number>-<run>-<attempt>-wwgj-sandbox-web.<account>.workers.dev`
origin format and calls its sibling Worker without `-web`. Deployment never
rewrites hashed JavaScript or boot metadata. Add sample data to
`scripts/seed-words.mjs` when adding a word game; the local setup contract checks every
registered game for a nonempty general draw pool. No PR seed script runs in the
deployment job. On a labeled push (including a draft) or a labeled PR becoming ready,
the read-only build runs inside PR CI and its artifact belongs to that CI attempt.
A draft build cannot publish without a successful gate. Adding the label separately starts only the
preview build, without rerunning CI. Either completion can resolve a ready pair;
one receipt per CI attempt, build attempt and label event dispatches the build.
The trusted publisher compares the packaged resolver with main before provisioning;
sync older branches and rerun the build if their resolver differs or is missing.
Both attempts, the PR and artifact are checked again before each Worker upload
and activation. If the artifact expires, rerun
all jobs of the workflow that produced it. The frontend and API are separate
native Worker Previews on `wwgj-sandbox-web` and `wwgj-sandbox` with base config
ignored, per-revision secrets and isolated Durable Objects. D1 and R2 are provisioned
separately. No production routes are involved; clients need access
to that domain. The public PR comment is the live link. Use guests only. There
are no production credentials, scheduled tasks, email or AI integrations.

The first deployment creates a permanent management D1,
`wwgj-preview-registry`, never bound to game Workers. Reserve this name,
`wwgj-pv-<number>-<source run>-<attempt>` and the two sandbox parents exclusively
for previews. Account mutations queue serially. At most three registered PRs
and ten D1 databases including production, registry and staged replacements
are allowed. One SQL update makes the verified candidate live and marks its
predecessor for retirement. The Actions environment URL and publish summary
report that result. The bot comment is a repairable display, not a retention rule.

Preflight, publication and cleanup are direct jobs in `fork-preview.yml`.
Each reads its environment token only in the corresponding Cloudflare step.
Do not forward tokens through a caller or use the production token as a fallback.
Preflight checks only read access to D1, R2 and Workers. It does not prove
delete access. A separate cleanup job reports comment synchronization and
retirement failures without changing the publish job result. Close, merge or
unlabel to retire; an hourly sweep retries failures and abandoned builds.
Only registered resources are retired. Workers are deleted first. Nonempty
R2 buckets use a one-day expiration rule; until Cloudflare empties them, deletion
reports a failure and the registration still occupies a slot. Check the run log
for the affected name before retrying. If the cleanup secret is absent, provisioning
stops before provisioning. Rotate tokens before expiry and check actual account
capacity on the first supervised run; local validation does not deploy remotely.

### Approved fork previews

Cloudflare Pages Git integration previews branches in the connected repository.
For external forks, configure the `fork-preview` GitHub environment with the
repository owner as the sole required reviewer, admin bypass disabled and only
the `main` branch allowed. Never use real accounts or sensitive data: the
**public frontend** targets the live API.

For automatic frontend previews, create `fork-preview-trusted` with only the
`main` branch permitted and no reviewers. Set the repository Actions variable
`TRUSTED_FORK_USER_IDS` to a JSON array of numeric GitHub user IDs (`[]` by default).
The PR author must own the fork and be listed, and the original CI actor must be
that author or the base repository owner. Otherwise the usual approval applies.
Remove an ID to revoke automatic deployment for future runs. The title and
username never grant trust. Adding the full-stack label does not replace or delay
Pages. The two links use different backends and follow independent approval rules.

1. Successful fork PR CI automatically starts **Preview · PR** on `main`.
   For manual approval, open the pending run from the review notification or Actions. Review the PR
   and exact SHA shown in the publish job, including build scripts and client behavior.
2. Unless the frontend is automatically deployed, select **Review deployments → fork-preview → Approve and deploy**. No PR
   number or SHA input is needed. Reject the deployment if it is not approved.
3. Find the immutable Pages URL in the run summary and PR comment. A new commit
   needs a new approval unless it qualifies for automatic deployment. Old URLs identify older revisions and do
   not expire when a PR closes; remove unwanted deployments in Cloudflare Pages.

The `fork-preview-build` job runs only in fork PR CI with read-only permissions.
It builds the head SHA, not the merge commit. Its artifact expires after seven
days. For PRs predating this workflow, sync with `main` and push a new revision.
If a partial rerun has no preview artifact for its attempt, rerun all CI jobs.

The deployment workflow never checks out the fork. It downloads only the verified
artifact from the latest matching PR CI attempt with successful required checks
and frontend build (a newer attempt supersedes it). It rejects Workers and non-static files, replaces Pages
policies with those from `main`, rechecks the PR head, run and attempt, and
publishes with `main` tooling and Pages Functions to a non-production branch.
It does not deploy the fork's Worker, migrations or Functions. Features requiring
new server behavior need local testing. The E2E web artifact is unsuitable here
because it targets localhost.

### Quality

For local changes, use the scoped checks in [AGENTS.md](../AGENTS.md#commands). CI runs the full quality and E2E gates. `turbo.json` registers root and workspace checks and builds `game-engine` before its consumers. CI splits the checks into jobs.

- `quality` runs `turbo run build typecheck knip` for workspace builds, generated types, TypeScript and Knip, then runs `pnpm run validate:agents`.
- `lint`: ESLint, Stylelint and Prettier.
- `links`: lychee checks repository-local links, images and heading anchors in every Markdown file outside `docs/archive/` (`lychee.toml`); external URLs are not checked.
- `test-root`: two engine shards. Complementary root test-name filters split the expensive generated-game toolchain across two runners (five night-related profiles and four combined profiles). Other root tests run once.
- `test-web`: independent web Vitest shards, so the generator integration tests do not delay web feedback.
- `test-api-worker`: three parallel Worker integration shards, each running at most two files at once to limit concurrent runtime and D1 setup. Each file retains its isolated storage and full migration chain.
- `catalogues`: generates the player-flow catalogue candidates and their differences from the reviewed baselines (`docs/catalogues/README.md`).
- `e2e`: Playwright shards using the `build-web` artifact, independently of unit-test completion.
- `actions-lock`: checks `.github/workflows/actions.lock` with GitHub's official verify action (`github/gh-actions-lock@verify/<version>`, which runs `gh actions-lock --verify`).
- `e2e-visual`: CI and manual runs share the same screenshot workflow. Three Chromium shards, WebKit iPhone and the viewport matrix download one cross-origin build per run. Manual regeneration checks for duplicate and missing baselines.

Independent checks start together, subject to runner capacity. Functional E2E waits for `build-web`; the visual suite waits for `build-visual`. Both use the producer's artifact identity on partial reruns. A lint failure does not suppress browser results. `ci-gate` requires explicit success from all ten required jobs across the two shared workflows. Missing results fail the gate. Reporting results are separate but their jobs can still delay completion of the reusable workflow. Production deployments depend on this aggregate gate rather than a separate subset of checks.

A newer push to the same pull request cancels its run in flight (`concurrency` grouped by PR number, `cancel-in-progress: true`). Pushes to `main` and manual dispatches have no workflow-level concurrency group: main runs never queue behind one another and are never cancelled, and every main commit keeps its own `ci-gate` verdict. Jobs and steps that must run after a failure use `!cancelled()` rather than `always()`, so a superseded run stops at once; only `ci-gate` keeps `always()` (a skipped required check would report success), so the superseded run still needs a runner for that one short job, and when runners are busy the new run waits until it has run. Re-run only the latest run of a pull request: re-running an older one joins the same group and cancels the newer run.

### Deployment order on main

Every push to `main` runs its own pipeline, and runs reach their deploy jobs at different times: `publish-frontend-assets` waits for npm's publish-time scan, which varies by tens of minutes. An older run can therefore reach deployment after a newer one. To keep production from moving backwards, `deploy-api-worker`, `deploy-frontend`, `deploy-miniapp` and `deploy-e2e-report` each:

1. Hold a job-level `concurrency` group named after the job, with `queue: max` and without `cancel-in-progress`. Deployments of one target run one at a time, a running deployment is never cancelled, and every waiting deployment stays queued instead of being cancelled and replaced (GitHub's default `queue: single` behaviour).
2. Run `.github/actions/require-main-head` as the first step after checkout. It reads `refs/heads/main` through the GitHub API and compares it with `GITHUB_SHA`; every later step runs only when `steps.main-head.outputs.current == 'true'`.

Because the check runs while the job holds its group, a newer commit's deployment cannot start between the check and the end of the deployment it allowed. A superseded run finishes the job successfully with its deploy steps skipped and a `<job> skipped` notice naming its own commit and the current head of `main`; the run for the head commit performs the deployment, including any D1 migrations that landed in between. When the head commit's run fails `ci-gate`, nothing deploys until a later commit passes; an older commit that passed is not deployed in its place. The two targets are checked separately, so a run can deploy its Worker while it is the head and then skip its frontend because a newer commit landed in the meantime; if that newer run then fails before `deploy-frontend`, production keeps the newer Worker with the previously deployed frontend until a later commit deploys both. The Worker always moves first, so this is the same order a normal deployment passes through. A failed GitHub API read fails the job.

Every head of `main` needs its own CI run. Do not use `[skip ci]` or merge with `GITHUB_TOKEN`: a head without a run prevents deployment while older runs skip it. Keep `on.push` unfiltered. Renovate merges with `RENOVATE_TOKEN`. Source releases do not push to `main`.

A superseded `deploy-e2e-report` run still creates a `github-pages` environment deployment, without a URL. The job-level `environment` is created before any step runs, and the `deployment` key accepts only expressions known when the job starts, so the skip decided inside the job cannot suppress it. Moving the check to an earlier job would release the concurrency group between the check and the deployment, which reopens the race the gate closes, so the empty record is accepted. That record is then the newest one listed for the environment, while the Pages site keeps serving the report of the newer commit; the `<job> skipped` notice on the run identifies it. Do not set `environment.deployment: false` to avoid it: the Pages API creates no deployment record of its own, so it would drop the record of real deployments as well, and the `actions/deploy-pages` documentation does not state that the action works without the environment deployment.

`contracts/ciE2eCoverage.contract.test.ts` classifies CI jobs and checks head guards and permissions. Non-deployment checks cannot use deployment secrets or environments, including through nested local reusable workflows. External reusable workflows are not permitted. The entry point grants only `contents: read`; additional job permissions must match the table above.

The public npm `candidate` tag can move out of order. Production HTML always uses the commit-versioned package address, never a mutable tag. GitHub Releases describe source tags, not successful deployment.

### Workflow action lockfile

Every action used by `.github/workflows/*.yml`, including the actions those actions use, is locked in `.github/workflows/actions.lock`, GitHub's workflow dependency lockfile. Workflows reference each action by its full version tag (`actions/checkout@v6.1.0`); the lockfile records the commit each tag resolved to and the source repository's `owner_id`/`repo_id`, and GitHub rejects a workflow whose `uses:` lines have no matching entry. Same-repository reusable workflows (`uses: ./.github/workflows/e2e-run.yml`) are not lockfile entries; their own `uses:` lines are locked under their own file.

- After adding, removing or changing a `uses:` line, run `gh actions-lock` (extension `github/gh-actions-lock`, installed with `gh extension install github/gh-actions-lock --pin <version>`, the same version as the `github/gh-actions-lock@verify/<version>` step in `ci.yml`) and commit the rewritten workflows together with `actions.lock`. Never edit `actions.lock` by hand.
- Renovate (`.github/workflows/renovate.yml`) regenerates `actions.lock` in its own action-update pull requests: its `github-actions` manager runs `gh actions-lock` once per branch after rewriting the workflows (Renovate 44.184.0 or later; the `renovatebot/github-action` default image tracks the current major). Renovate installs the extension version from its `constraints.ghActionsLock` default; when that differs from the `verify/<version>` step in `ci.yml`, update both together.
- The `actions-lock` CI job fails when an entry is stale or missing, a locked full-version tag moved, or a locked commit is no longer reachable upstream. A moved tag is re-resolved with `gh actions-lock --relock` after reviewing the upstream history.
- Review a lockfile diff as a dependency change: a changed `commit` is new code; a changed `owner_id` or `repo_id` means the repository behind the name changed and must be investigated before merging.

### API Worker

After `ci-gate` succeeds on `main`, `deploy-api-worker`:

1. Builds `@game-judge/game-engine`.
2. Applies remote D1 migrations with the API package's `db:migrate:remote` script.
3. Deploys `werewolf-api` with the API package's `deploy` script.

Migrations run before Worker deployment. One run applies every pending migration on main, so merging a migration PR is what schedules it; see `packages/api-worker/AGENTS.md` for the D1 write budget and merge window. A migration failure stops the job and leaves the previous Worker deployed.

### Frontend

Frontend release is split into two jobs so the slow part overlaps with the test jobs. npm scans every published version before serving it, which takes minutes, and that wait used to run after `ci-gate`.

`publish-frontend-assets` starts on `main` as soon as `quality` and `lint` succeed, in parallel with the test jobs:

1. Resolves the versioned npmmirror files address of `werewolf-judge-cdn@0.0.0-g<sha8>`.
2. Runs `scripts/build.sh` with that address as `WEB_ASSET_BASE`: it builds `game-engine`, builds `packages/web` with Vite (per-route gzip budgets included), copies the result to `dist/`, and uploads Sentry source maps. Hashed assets reference the CDN; `index.html`, `manifest.json` and PWA icons stay on Pages.
3. Packages `dist/assets` as `werewolf-judge-cdn@0.0.0-g<sha8>`.
4. Publishes that package to npm with OIDC trusted publishing.
5. Waits for npm to serve the version (`scripts/await-npm-version.mjs`): npm documents its publish-time scan as typically about five minutes and up to 15 minutes or more, with no guarantee; the script polls the version document for up to 45 minutes.
6. Triggers npmmirror synchronization and polls both npmmirror registry metadata and the CDN `index.js` artifact for up to 15 minutes.
7. Uploads `dist/` (hidden files included) as the `frontend-release-dist` artifact, retained for 7 days.

`deploy-frontend` waits for `ci-gate`, `deploy-api-worker` and `publish-frontend-assets`, then:

1. Builds `game-engine` for the Pages Functions bundle.
2. Downloads `frontend-release-dist` instead of rebuilding, injects the [primary-site switches](#optional-capacity-cutovers-off-by-default) only in HTML and rechecks boot sizes against the restored assets.
3. Verifies every file under `dist/assets` byte-for-byte against the CDN. Each GET has up to three attempts with exponential backoff and jitter for timeouts, interrupted connections and HTTP 502/503/504. Other HTTP errors and digest mismatches fail immediately.
4. Rechecks the main head immediately before deploying `dist/` to the `werewolfgamejudge` Cloudflare Pages project.
5. Rechecks the current main head, then promotes that exact version to npm `latest`. Failure here does not roll back Pages. Check trusted-publisher permissions and rerun the job only for the current main head.

This order prevents production HTML from referencing an asset package that the CDN cannot yet serve. A commit that fails `ci-gate` leaves an unreferenced `werewolf-judge-cdn` version on npm; it is never deployed.

### WeChat Mini Program

`deploy-miniapp` runs only on a push to `main` after `ci-gate` succeeds. Under its concurrency group it checks the latest GitHub deployment receipt for `wechat-development` / `upload-miniapp`. Missing, interrupted or failed uploads force a new upload, including the first run after migration. Otherwise it uploads when either condition is true:

- The root package version differs from that successful upload, regardless of merge title or skipped intermediate runs.
- The `miniapp/` tree differs from that successful upload.

The workflow reads the version from `package.json` and removes the temporary upload-key file after `miniprogram-ci` finishes.

### Playwright E2E

CI divides functional E2E using the [test matrix](../.github/workflows/ci-tests.yml). Each group uses the local Cloudflare Worker and D1 database created by `scripts/setup-e2e-api.mjs`; it does not connect to production data. Blob reports are retained for one day, merged into an HTML report retained for 30 days, and published to GitHub Pages for successful `main` runs.

## Frontend CDN and Caching

Production HTML points to assets under a commit-specific URL:

```text
https://cdn.npmmirror.com/packages/werewolf-judge-cdn/0.0.0-g<sha8>/files/
```

Each deployment therefore references an immutable package version. The pipeline does not perform a blanket Cloudflare cache purge and does not require a long-lived npm token.

`packages/web/public/_headers` controls files served by Cloudflare Pages:

| Path                                 | Cache-Control                         | Reason                                                         |
| ------------------------------------ | ------------------------------------- | -------------------------------------------------------------- |
| `/assets/*`                          | `public, max-age=31536000, immutable` | Vite output, content-hashed (preview builds serve it on Pages) |
| `/`, `/index.html`, `/manifest.json` | `no-cache`                            | HTML must revalidate before selecting an asset package         |
| `/HVChYlYloJ.txt`                    | `no-cache, no-store, must-revalidate` | WeChat domain verification                                     |
| Everything else (including `/pwa/*`) | Pages default (revalidates)           | Fixed filenames that can change in place                       |

The same file sets `X-Content-Type-Options`, `X-Frame-Options`, and `Referrer-Policy` response headers.

## Release Process

1. Confirm authority for a patch, minor or major PR. From clean current `origin/main`, privately verify one matching fetch and push destination for `olveryu/WerewolfGameJudge`. Check `git rev-parse --is-shallow-repository`; fetch full history if shallow. Fetch tags, compare `git describe --tags --match 'v[0-9]*' --abbrev=0 HEAD` with the root version and verify the previous tag against origin. Stop on uncertainty or an existing target tag locally or remotely.
2. Review `git log --oneline <previous-tag>..HEAD`. Increment one component, zeroing lower components. Show the exact Chinese announcement for `vX.Y.Z` and wait for approval **before editing**, including when an entry already exists. Copy approval does not authorize publication.
3. On `release/vX.Y.Z`, change only the root version, the corresponding [announcement](../packages/web/src/config/announcements.ts) if needed, and prepend `## [X.Y.Z] - YYYY-MM-DD` with reviewed bullet notes to [the changelog](../CHANGELOG.md). Preserve history. Keep hooks enabled, inspect the diff and follow [scoped checks](../AGENTS.md#verify-and-report). When authorized push only the branch and open a PR to `main`. Include previous tag, confirmed copy, candidate scope, target, head and checks.
4. Keep the PR up to date with main. Both [PR](../.github/workflows/ci-pr.yml) and [main](../.github/workflows/ci.yml) require the same static and test workflows, including unit, generator integration, functional and visual shards. Obtain separate merge authorization after green PR CI. Merge without changing the reviewed tree. Never tag locally.
5. Only after `ci-gate` succeeds on that main push, `github-release` rechecks the version transition and release scope against the push base, creates the tag at the event SHA and publishes the reviewed changelog notes. The branch name is a convention; publication does not query PR metadata or repeat PR CI checks. Verify both remote objects independently. Deployment and manual WeChat publication are separate.

**Recovery:** Before merge, correct the candidate and repeat checks. After merge, inspect the original main push, its gate, event SHA, tag and Release. Obtain explicit recovery approval.

- For transient errors rerun only `github-release` on the original main push. A rerun uses the original revision, not later script fixes.
- If the original publisher needs a fix, first land and verify the fix on `main`. In **Actions → CI · Main → Run workflow**, select `main` and enter the original main push's full 40-character SHA in `recovery_sha` (not the PR head or fix commit). **Leaving this field blank runs normal CI and deployment.** The equivalent command is `gh workflow run ci.yml --ref main -f recovery_sha=<original-main-push-sha>` with the placeholder replaced.
- Recovery runs only `recover-release`. The current script reads the historical commit and its first parent as data, never runs historical code, and rechecks the isolated version bump and notes. It requires one completed `CI · Main` push for that SHA, a successful `ci-gate` and an attempted `github-release` in the same attempt. A failed publish need not make the whole run green. Missing or ambiguous evidence stops recovery. No builds, deployments or new CI gate are produced by recovery.

Both paths create a missing tag only if neither object exists; a matching tag can resume missing notes. Matching objects are left alone. Stop on another SHA, conflicting notes or a Release without a tag. Verify the remote tag SHA and published notes independently. Never rebump, move or delete a tag. Reverting code does not revoke an issued tag or deployment.

## Local Verification

Choose verification commands for the affected area from [AGENTS.md](../AGENTS.md#commands). To start the local stack:

```bash
pnpm install
pnpm run dev       # Matched local Worker and Vite servers print their URLs at startup
```

`pnpm run dev` applies local D1 migrations, inserts missing development seed data,
then starts Worker and Vite. Either initialization failure stops startup.
Wrangler stores local state in this worktree's `packages/api-worker/.wrangler/state`;
no remote database or other worktree is initialized.

Startup prefers Worker `127.0.0.1:8787` and uses an OS-assigned Worker port when
occupied. Vite and inspector ports start at `5173` and `9229`, skipping occupied
IPv4 and IPv6 loopback ports without stopping their owners.
Vite receives the selected Worker URL through
`VITE_CF_API_URL` and uses a strict port so a startup race fails rather than silently
changing the Web origin. If either server exits, the other is stopped too.

Local auth needs `JWT_SECRET`. Existing Wrangler `.dev.vars` values are preserved;
without that file, `.env`, `.env.local` and process environment values are respected.
When missing, a random key is persisted in the Worker's gitignored `.env.local`
(or appended to an existing `.dev.vars`) and reused on later starts. An explicitly
empty key fails startup. Do not commit these files. Other secret warnings refer to
external integrations (AI, email, WeChat, GitHub, admin); configure real credentials
only when testing those features. No fake credentials are generated for them.

The initial account is `dev@test.local` / `dev123`, with level 99, all reward items
unlocked and sample words from the shared fixtures. Later starts append missing
catalog rewards to this account only, preserving credentials, progress, existing
items, edited words and disabled entries. Missing rows are
inserted independently, so rerunning after an interrupted seed completes it
without resetting rows already written. An existing account with this email keeps
its UUID; an unrelated account using the reserved seed UUID causes an explicit
constraint failure rather than being replaced.

For database-only initialization without starting servers:

```bash
pnpm --filter @game-judge/api-worker run db:migrate:local
pnpm --filter @game-judge/api-worker run db:seed:local
```

Production frontend deployment must use CI because URL rewriting, npm publication, npmmirror propagation checks, and Pages deployment form one ordered operation. A direct local Pages upload skips those gates.

## Production Verification

1. Confirm `ci-gate`, `deploy-api-worker`, `publish-frontend-assets`, and `deploy-frontend` succeeded in GitHub Actions, and that the deploy jobs show no `skipped` notice from `Require main head`: a superseded run also ends green, and the run of the current head of `main` is the one that deployed.
2. Confirm `publish-frontend-assets` recorded the expected npm package version and both npmmirror checks passed.
3. Visit [werewolfgamer.com](https://werewolfgamer.com) and confirm the document and versioned CDN assets load without errors.
4. Request [api.werewolfjudge.eu.org/health](https://api.werewolfjudge.eu.org/health) and confirm the Worker is healthy.
5. Create a room, join it from a second browser or device, and confirm WebSocket state synchronization.
6. Open the merged Playwright report artifact or the GitHub Pages report for the run.

## Rollback

For incompatible room or diagnostics changes, apply the
[coordinated cutover boundaries](#coordinated-room-and-diagnostics-cutover)
before using the individual rollback procedures below.

### Frontend

In Cloudflare Dashboard, open **Workers & Pages -> werewolfgamejudge -> Deployments**, select the menu for a previous successful production deployment, and choose **Rollback to this deployment**. Preview deployments cannot be rollback targets.

An older HTML deployment continues to reference its immutable npm/npmmirror asset version. Do not unpublish historical `werewolf-judge-cdn` versions that may still be rollback targets.

### API Worker

Use Cloudflare's Worker version rollback from the dashboard or Wrangler:

```bash
cd packages/api-worker
pnpm exec wrangler versions list --config wrangler.toml
pnpm exec wrangler rollback <VERSION_ID> --config wrangler.toml
```

D1 migrations are not reverted by a Worker rollback. Database rollback requires a separately reviewed forward migration that preserves compatibility with the selected Worker version.

Game-room state has no per-game version or compatibility migration. Invalid persisted game state fails parsing; Durable Object storage-schema mismatches discard the room. A Worker rollback does not restore discarded room state.

## Troubleshooting

### npm publish reports `ENEEDAUTH`

Verify the npm trusted publisher uses the exact GitHub owner, repository, and workflow filename `ci.yml`; confirm the job runs on a GitHub-hosted runner with `id-token: write`. Do not add `NPM_TOKEN` as a workaround.

### npm does not serve the version within 45 minutes

`npm publish` succeeded, so npm accepted the upload, but the version document still returns 404. npm may be holding the version for manual review or have blocked it: check the publisher's email and the package page named in the error. A blocked version never becomes available; ship a new commit or appeal. Rerun the failed job only after the version is visible; the job then skips publishing and continues. If a newer commit has landed on `main` since, the rerun's deploy jobs skip as superseded and the newer commit's run deploys. Do not rerun earlier: the pre-publish check cannot see a version npm is still scanning, so the rerun runs `npm publish` again, and npm does not document how it answers a second upload of a version under scan.

### npmmirror propagation times out

The workflow retriggers synchronization and polls for up to 15 minutes. If either registry metadata or the CDN artifact is still missing, `publish-frontend-assets` fails and Pages deployment correctly does not run. Inspect the reported sync task and artifact URLs, then rerun the failed job after npmmirror recovers; `deploy-frontend` reruns with it and skips as superseded if a newer commit has landed on `main`.

### `deploy-frontend` cannot download `frontend-release-dist`

The artifact expires after 7 days. Rerun the whole workflow rather than the single job: `publish-frontend-assets` rebuilds, skips the already published version, and the byte-for-byte CDN verification stops the deployment if the rebuild differs from what was published.

### Frontend loads a white screen

Inspect `index.html` to identify its `0.0.0-g<sha8>` asset version, then verify that version's JavaScript artifacts on npmmirror. Also confirm HTML responses use `no-cache`. A blanket Cloudflare cache purge is not part of this architecture.

### API deployment fails after a migration

Inspect the `Apply D1 migrations` step first. Do not deploy the new Worker manually around a failed migration. Wrangler sends each migration file together with its `d1_migrations` insert as one request and applies files in order, stopping at the first failure: the failed file is rolled back as a whole and stays unapplied, files applied before it in the same run stay applied, and later files are not attempted. Until the rerun succeeds the previous Worker serves against that partly advanced schema. Fix the failed file the way `packages/api-worker/AGENTS.md` prescribes for unapplied migrations, verify it locally, and rerun the CI job in a fresh D1 write window.

### Realtime updates fail

Confirm the Worker deployment is healthy, the `GAME_ROOM` Durable Object binding exists, and the browser can establish a WebSocket to the API custom domain.

## Current Production Endpoints

| Service                  | URL                                   |
| ------------------------ | ------------------------------------- |
| Frontend                 | <https://werewolfgamer.com>           |
| Cloudflare Pages default | <https://werewolfgamejudge.pages.dev> |
| API Worker               | <https://api.werewolfjudge.eu.org>    |
