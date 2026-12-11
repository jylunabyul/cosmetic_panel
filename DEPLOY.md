# Production: GitHub Pages + n8n

## Live frontend

- Dashboard/research: https://jylunabyul.github.io/cosmetic_panel/
- Report Q&A: https://jylunabyul.github.io/cosmetic_panel/chat.html

The frontend is a static GitHub Pages site. n8n performs every production Gemini request and calculates report statistics. No separate Railway app or Node production server is used. The existing n8n instance remains on its current host.

Production starts with empty report metrics and product fields. It ignores old cached sample reports and requires a successful authenticated readiness check before a research run. There is no automatic sample fallback on connection/model errors. The report Q&A page hides the sample entry point and uses the fixed production backend. Imported real results and same-tab report transfer are supported.

## Access

On the dashboard, open **연결 설정**, enter the team access code in **분석 로그인**, and select **로그인**. Then enter the product brief and run **실제 분석 시작**. On the Q&A page, expand **분석 서버 연결** and enter the same code. The code is an application-scoped `X-Panel-Token`, not the Gemini key or n8n management key.

The access code is kept only in tab memory and must be entered again after reloading or changing pages. Do not place it in runtime-config.js, browser storage, URL queries, Git or screenshots. The generated owner-only `.env.production-access` file holds the code in the Cloud workspace; it is ignored by Git/Docker/Pages builds. Keep a private backup of the access code and `.env.n8n-deploy` deployment state. The access code delivery copy is a private file, not a public frontend asset.

## Backend

Active app workflows and validation metadata are recorded in `n8n/deployment.json` (no secret values):

- POST `/webhook/panel-lab-runs`: authenticated readiness or product research.
- POST `/webhook/panel-lab-report`: authenticated readiness or report question/chart.

Both Webhooks require an n8n Header Auth credential (`X-Panel-Token`). CORS permits the exact frontend origin `https://jylunabyul.github.io`; unauthenticated POST requests were verified denied (403), authenticated status requests succeeded (200), and OPTIONS preflight succeeded (204) with the required header allowance. CORS does not replace authentication.

Gemini calls use a domain-restricted n8n Google Gemini credential. The deployment helper creates it from the Cloud `GEMINI_API` value without printing or committing the key. It does not require allowing Code nodes access to process environment variables. Other pre-existing n8n workflows and credentials are preserved.

`status` requests consume no model calls. They verify workflow reachability/authentication, not provider quota; actual research/chat validation is required after material model/credential changes.

## Source, builds and deployment

```sh
npm run build:n8n
npm run build:pages
npm test
python3 scripts/deploy-n8n.py
node scripts/publish-pages.mjs
```

The deployment helper requires injected `n8n_cosmetic_panel` (n8n management API key) and `GEMINI_API`. It creates the two application workflows, or updates only the IDs in the private deployment state. It attaches scoped credentials and activates those workflows. The generated JSON exports remain inactive templates with no secret values. Existing matching workflows without local deployment state cause a stop rather than duplicate creation; restore the private state before redeploying.

Pages publishes generated assets to `gh-pages` using a separate temporary Git index; it does not switch/reset the development checkout. GitHub Pages settings use **Deploy from a branch → gh-pages → /(root)**. A GitHub Pages build succeeds independently of n8n deployment; validate both.

Success/error execution data retention is disabled for normal app executions. Reports are held in browser tab memory/session storage for same-tab transfer; export JSON to retain them. The backend does not provide persistent run archives or asynchronous job polling. Research uses the `client-batched-v1` protocol: plan the cohort once, evaluate sequential groups of at most 50, then finalize the complete report. Each browser request has a three-minute deadline. Progress and completed answers are saved in same-tab session storage for **이어서 분석**; the tab must stay open while running. This is browser-driven processing, not a durable background queue. A cancelled in-flight group may need re-evaluation. Provider retry delays are honored; authorization or quota errors retain progress and stop.

## Consumer pool and sampling

The pool has 1,000 unique identities: 50 preserved NVIDIA NGC synthetic profiles plus 950 explicitly labeled additional procedural synthetic scenarios. The extra 950 are **not NVIDIA source rows**; their demographics, financial/lifestyle details and cosmetic assumptions are generated scenario settings. This is not a representative population sample or an actual consumer study. Provenance is shown in profiles/reports and saved in sampling metadata.

Each run filters the full pool using the target before seeded Fisher–Yates sampling without replacement. The UI offers 100, 500 and 1,000 buttons and defaults to 1,000, with unrestricted targeting by default. The job API supports these presets; the legacy direct endpoint still accepts at most 50. Smaller candidate groups are not padded with off-target people. Empty or incompletely understood targets stop before model calls. Reports retain the seed, selected IDs, pool version/size, candidate count, requested/selected counts and source composition. Normalization validates/replays that selection. Counts and denominators use the actual selected sample. Legacy fixed-50 reports remain readable. All selected valid responses contribute to numerical statistics. To bound strategy prompt size, narrative strategy evidence uses at most 40 evenly spaced valid responses; the report discloses this count.

Reproduce the current mixed pool with `python3 scripts/build-scenario-pool.py`. To replace added scenarios with official NVIDIA rows later, use `python3 scripts/expand-panel-pool.py --fetch` or `--input path/to/official-rows.json`. Keep the relevant pool versions for historical report replay. The earlier official dataset download was blocked by Cloud network policy; the source importer never silently fabricates official source rows.

## Verified production behavior

- Actual 1,000-consumer batched n8n research: 1,000 unique valid model answers, complete strategy report, no invalid responses; 1,057 seconds. Numerical statistics include all 1,000 valid responses; narrative strategy evidence uses 40.
- Actual targeted research also passed: 50 selected from 95 target-matching candidates in the 1,000-profile pool.
- Actual n8n report Q&A: the live 1,000-consumer report produced a pie chart with 468 men and 532 women (sum 1,000); HTTP 200.
- Actual small-sample research and report Q&A also passed.
- The original active workflow `2tln6jZE6UnkUTgD` retained its version and active state.
- Automated unit tests and local production UI checks cover empty initial metrics, ignored cached samples, access gating, inactive-backend/provider errors without sample fallback, server result rendering, report transfer and mobile layout. Provider responses in local browser tests are mocked; the separate HTTP checks above used the real n8n/Gemini services.

The current Cloud network blocks direct navigation to the GitHub Pages hostname. Public frontend deployment is verified through GitHub Pages build status/source commit and local static UI tests; direct public-page browser rendering from this Cloud instance is not claimed.
