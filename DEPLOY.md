# Production: GitHub Pages + n8n

## Live frontend

- Dashboard/research: https://jylunabyul.github.io/cosmetic_panel/
- Report Q&A: https://jylunabyul.github.io/cosmetic_panel/chat.html

The frontend is a static GitHub Pages site. n8n performs every production Gemini request and calculates report statistics. No separate Railway app or Node production server is used. The existing n8n instance remains on its current host.

Production starts with empty report metrics and product fields. It ignores old cached sample reports and does not require login or a frontend access code. There is no automatic sample fallback on connection/model errors. The report Q&A page hides the sample entry point and uses the fixed production backend. Imported real results and same-tab report transfer are supported.

## Access

The owner requested public access without a login/code prompt. Enter a product brief and run **실제 분석 시작** directly; the report Q&A page connects automatically. Both application Webhooks use `authentication: none`. Gemini keys and the n8n management key remain server-side and are never included in Pages assets.

The previous `.env.production-access` file and header credential are no longer used by these workflows. Existing credentials are preserved, not deleted. Keep `.env.n8n-deploy` private for future updates. The owner manages API availability and can deactivate the two app workflows in n8n.

## Backend

Active app workflows and validation metadata are recorded in `n8n/deployment.json` (no secret values):

- POST `/webhook/panel-lab-runs`: public readiness or product research.
- POST `/webhook/panel-lab-report`: public readiness or report question/chart.

Both Webhooks are publicly callable without `X-Panel-Token`. CORS permits the frontend origin `https://jylunabyul.github.io`; it is not authentication. Public readiness requests return HTTP 200 without any access code.

Gemini calls use a domain-restricted n8n Google Gemini credential. The deployment helper creates it from the Cloud `GEMINI_API` value without printing or committing the key. It does not require allowing Code nodes access to process environment variables. Other pre-existing n8n workflows and credentials are preserved.

`status` requests consume no model calls. They verify workflow reachability, not provider quota; actual research/chat validation is required after material model/credential changes.

## Owner-selected Agent workflow

Production now runs both frontend APIs inside `2tln6jZE6UnkUTgD`, selected by the owner. The original panel Agent, strategy Agent, evaluation tools and per-person loop are retained. API finalization uses schema-constrained Gemini output in the same workflow; the strategy Agent remains available to original chat runs. The old API workflows are deactivated rather than deleted. Frontend HTML, endpoint paths and sample buttons are unchanged. Only the request helper accepts the server-advertised 10-person chunk size, avoiding long Agent requests.

`n8n/original-agent-template.json` preserves the original graph without credential references. `scripts/build-agent-workflow.mjs` upgrades its shared pool/validation logic and adds the frontend plan/batch/finalize and report-question routes, producing `n8n/panel-agent.json`. Deployment attaches private Gemini credentials to model/HTTP nodes, backs up the live workflow, transfers existing paths and activates the selected workflow. Future deployments target this workflow, not the retired API flows.

The configured original model failed its access check; the connected model is `gemini-2.5-flash`. Chat trigger response mode is `lastNode`, because `responseNodes` intercepts API responses as chat waits in this mixed-trigger workflow. Wait-node units are explicitly seconds and missing frontend interval settings default to one second. Failure execution records are retained for diagnosis; successful execution data is not retained. Native Agent internal model/tool token counts are not collected by the report. Historical validation below refers to the previous HTTP-node backend unless marked as Agent validation.

## Source, builds and deployment

```sh
npm run build:n8n
npm run build:pages
npm test
python3 scripts/deploy-n8n.py
node scripts/publish-pages.mjs
```

The deployment helper requires injected `n8n_cosmetic_panel` (n8n management API key) and `GEMINI_API`. It creates the two application workflows, or updates only the IDs in the private deployment state. It attaches the server-side Gemini credential and activates those workflows with public Webhooks. The generated JSON exports remain inactive templates with no secret values. Existing matching workflows without local deployment state cause a stop rather than duplicate creation; restore the private state before redeploying.

Pages publishes generated assets to `gh-pages` using a separate temporary Git index; it does not switch/reset the development checkout. GitHub Pages settings use **Deploy from a branch → gh-pages → /(root)**. A GitHub Pages build succeeds independently of n8n deployment; validate both.

Successful execution data retention is disabled; failed Agent executions are retained for diagnosis. Reports are held in browser tab memory/session storage for same-tab transfer; export JSON to retain them. The backend does not provide persistent run archives or asynchronous job polling. Research uses the `client-batched-v1` protocol: plan the cohort once, evaluate sequential groups of at most 10 in the Agent workflow (legacy HTTP templates use 50), then finalize the complete report. Each browser request has a three-minute deadline. Progress and completed answers are saved in same-tab session storage for **이어서 분석**; the tab must stay open while running. This is browser-driven processing, not a durable background queue. A cancelled in-flight group may need re-evaluation. Old 50-person plans must be restarted after the Agent migration. Provider retry delays are honored; authorization or quota errors retain progress and stop. Transient transport failures (network errors, request timeouts and HTTP 408/425/429/500/502/503/504) receive at most two automatic retries with backoff; long Retry-After values stop with a saved retry deadline. Completed cohorts are not replayed by this retry loop, though an ambiguous lost response can cause the in-flight group to be evaluated again. Waiting requests emit an elapsed-time heartbeat every ten seconds. Exhausted retries record the failed action, offset and HTTP status in the checkpoint. Strategy failures retain the completed cohort for strategy-only resume.

## Consumer pool and sampling

The pool has 1,000 unique identities: 50 preserved NVIDIA NGC synthetic profiles plus 950 explicitly labeled additional procedural synthetic scenarios. The extra 950 are **not NVIDIA source rows**; their demographics, financial/lifestyle details and cosmetic assumptions are generated scenario settings. This is not a representative population sample or an actual consumer study. Provenance is shown in profiles/reports and saved in sampling metadata.

Each run filters the full pool using the target before seeded Fisher–Yates sampling without replacement. The UI offers 100, 500 and 1,000 buttons and defaults to 1,000, with unrestricted targeting by default. The job API supports these presets; the legacy direct endpoint still accepts at most 50. Smaller candidate groups are not padded with off-target people. Empty or incompletely understood targets stop before model calls. Reports retain the seed, selected IDs, pool version/size, candidate count, requested/selected counts and source composition. Normalization validates/replays that selection. Counts and denominators use the actual selected sample. Legacy fixed-50 reports remain readable. All selected valid responses contribute to numerical statistics. To bound strategy prompt size, narrative strategy evidence uses at most 40 evenly spaced valid responses; the report discloses this count.

Reproduce the current mixed pool with `python3 scripts/build-scenario-pool.py`. To replace added scenarios with official NVIDIA rows later, use `python3 scripts/expand-panel-pool.py --fetch` or `--input path/to/official-rows.json`. Keep the relevant pool versions for historical report replay. The earlier official dataset download was blocked by Cloud network policy; the source importer never silently fabricates official source rows.

## Report review

The response tab lists every selected participant, including failed responses, with sex/age, answer summary and full-detail access. Sex and age-band filters combine with target-group and search filters. Cohort summaries use only valid responses and show their own denominator. Filters affect the response list/cohort summary; the upper report and marketing strategy retain the full-run scope. Reset restores all participants. Marketing targets and three proposal-copy drafts are visible in the overview, and the optional input-copy field captures a message to evaluate.

## Verified production behavior

- Selected owner workflow: native Agent response collection completed for 100 unique consumers. Stored answers were finalized with schema-constrained strategy output, yielding a complete normalized report and three proposal copies. A 10-person native batch completed in 27 seconds; a 50-person native request returned 503, so API batching is now 10.
- New report UI: all 1,000 saved live responses rendered; women in their 20s filtered to 109 and men in their 30s to 95. Reset, empty state, full response details and mobile overflow checks passed.

- After removing access-code authentication: both status endpoints returned HTTP 200 without a token; an actual one-consumer Gemini research run completed with strategy, and report Q&A returned a 1,000-person pie chart without a token.

- Actual 1,000-consumer batched n8n research: 1,000 unique valid model answers, complete strategy report, no invalid responses; 1,057 seconds. Numerical statistics include all 1,000 valid responses; narrative strategy evidence uses 40.
- Actual targeted research also passed: 50 selected from 95 target-matching candidates in the 1,000-profile pool.
- Actual n8n report Q&A: the live 1,000-consumer report produced a pie chart with 468 men and 532 women (sum 1,000); HTTP 200.
- Actual small-sample research and report Q&A also passed.
- The original workflow was preserved during earlier deployment; it is now intentionally updated as the owner-selected production Agent workflow.
- Automated unit tests and local production UI checks cover empty initial metrics, ignored cached samples, inactive-backend/provider errors without sample fallback, server result rendering, report transfer and mobile layout. Provider responses in local browser tests are mocked; the separate HTTP checks above used the real n8n/Gemini services.

The current Cloud network blocks direct navigation to the GitHub Pages hostname. Public frontend deployment is verified through GitHub Pages build status/source commit and local static UI tests; direct public-page browser rendering from this Cloud instance is not claimed.
