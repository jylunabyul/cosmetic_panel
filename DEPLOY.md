# GitHub Pages + n8n

## Architecture

- Frontend: static GitHub Pages site, with `index.html` (dashboard/report) and `chat.html` (report Q&A).
- Operations: the existing n8n instance handles Gemini calls, research report generation and descriptive statistics through authenticated Webhooks.
- Gemini key: n8n environment variable `GEMINI_API`, never a browser variable. The Cloud development binding is a different runtime; it does not automatically exist in n8n.
- No separate Railway application, Node production server or GitHub Actions secret is required. Existing Node files remain a local development/test option.

## Publish frontend

```sh
npm run build:pages
node scripts/publish-pages.mjs
```

The publish script updates `gh-pages` with a separate temporary Git index; it does not switch/reset the source checkout. It preserves the previous deployment commit as parent and pushes without force.

In GitHub repository **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, branch **gh-pages**, folder **/(root)**, then Save.

Expected URLs after successful Pages publication:

- `https://jylunabyul.github.io/cosmetic_panel/`
- `https://jylunabyul.github.io/cosmetic_panel/chat.html`

These are expected URLs, not proof of a live deployment. The GitHub App token currently returned 403 when enabling Pages, although the static branch push succeeded. Pages is not yet confirmed enabled. The source branch is `upload/panel-lab-cloud`.

## n8n workflows

Build/import files:

```sh
npm run build:n8n
```

- `n8n/report-chat.json`: POST `/webhook/panel-lab-report`, authenticates requests, validates the report, sends only questions/filter metadata to Gemini, and computes chart/table statistics in Code nodes.
- `n8n/research.json`: POST `/webhook/panel-lab-runs`, randomly samples up to 50 target-matching consumers from the 1,000-profile pool and prepares their tasks, calls Gemini, validates responses, aggregates code statistics and obtains a cited strategy report.

Both exports are INACTIVE and contain no keys. Import as new workflows, leaving the existing workflow `2tln6jZE6UnkUTgD` intact until it has been inspected/backed up. Import/activation has not been performed: the shared browser still shows n8n Sign in and there is no injected n8n management credential.

Before activation:

1. Set `GEMINI_API` securely in the n8n runtime. The HTTP Request nodes use `{{$env.GEMINI_API}}`. If environment access is blocked by your n8n policy, switch those nodes to an n8n Header Auth credential with name `x-goog-api-key` and the Gemini key as its value. Do not relax environment access policies just for this workflow.
2. On each **Webhook** node, select a **Header Auth** credential: header name `X-Panel-Token`, value a strong application access token. This is distinct from the Gemini key. The exports intentionally do not contain a credential ID/value and should not be activated without binding it.
3. Keep the configured allowed origin `https://jylunabyul.github.io`. Respond nodes return that exact CORS origin and allow `Content-Type, X-Panel-Token`. Verify OPTIONS preflight works with Header Auth in the installed n8n version before release. CORS is not authentication; the Header Auth credential is required.
4. Review model/quota. Default is `gemini-2.5-flash`; change the model URL in the HTTP Request nodes if your account requires another structured-output-capable model. A default full research run attempts 50 panel calls plus a strategy call (fewer if the target candidate group is smaller), batches panel calls at one per second, and can consume paid quota. Invalid/missing provider responses are reported as partial results rather than replaced by samples. Automatic retries are not implemented in this generated pipeline.
5. Validate the installed n8n version accepts the exported node versions/settings. Native HTTP nodes handle provider traffic; Code nodes need no external modules. Success/error execution data saving is disabled in the exports to avoid retaining full report profiles and credentials in normal execution history.
6. Test in the editor or with the test Webhook first. Only then activate and confirm the Production Webhook URLs.

## Connect the frontend

Chat includes **n8n 연결 설정**. It defaults to the planned Production Webhook URL but requires the workflow to be active and a valid application access token. Enter the `X-Panel-Token` value there, not the Gemini key. The token is kept only in tab memory; re-enter after reload. A status call verifies the workflow can be reached, not Gemini quota/model health.

The production dashboard defaults to the configured research Webhook and requires a successful authenticated readiness check before a run. Enter the analysis access code in **연결 설정**. Product fields and metrics start empty; old cached sample reports are not restored. Readiness failures and model errors do not fall back to sample data. The chat production view also hides the sample entry point and uses only the fixed configured backend host.

The same-tab session carries the latest report between both versions. JSON import remains supported. Sample helpers remain available for local development; the production view does not automatically load sample results. Session storage is not durable storage; export reports you need to keep. The chat page refuses incompatible report IDs/UUIDs and response schemas. Reports sent to n8n are capped around 1 MB; browser JSON uploads are capped at 900 KB.

## Live release checks

1. Confirm both Pages URLs return HTML and load under the `/cosmetic_panel/` subpath without missing assets.
2. Confirm sample and imported reports retain their source labels when switching pages.
3. Confirm unauthenticated n8n requests are denied; authenticate with `X-Panel-Token` and confirm CORS preflight from the Pages origin.
4. Run a real chat question, verify the actual Gemini request and code-computed result. Test a quota/error path without exposing raw provider errors or keys.
5. Run a real 50-panel product brief, confirm the exact input/product and panel version, then transfer the live report to chat. Confirm non-sample labels and correct exclusions/missing counts.
6. Verify your n8n host's request timeout allows the synchronous research run. The frontend waits up to ten minutes; hosting limits can be lower. Async job storage/polling is not implemented by these workflows.

Local tests validate static subpath navigation, bundled domain validation, grounded chart calculations, key isolation, and generated n8n Code-node logic with fixture provider responses. They do not establish live n8n execution, account quota or CORS behavior. GitHub Pages activation and n8n login are the current external blockers.

## Consumer pool and targeting (v2)

The pool now has 1,000 unique IDs/UUIDs: the original 50 NVIDIA NGC profiles are preserved unchanged, plus 950 explicitly labeled additional procedural synthetic scenarios. **The extra 950 are not NVIDIA source data.** Their profile fields, financial/lifestyle details and cosmetic assumptions are invented scenario settings, not observations. The pool is not population representative. Per-profile provenance and selected-source counts are displayed and exported.

The official source API was blocked in the current Cloud network. The needed NGC/Hugging Face domains were saved to the environment draft, pending publication. To use only original NVIDIA rows later, securely obtain that dataset and run `python3 scripts/expand-panel-pool.py --fetch` or `--input path/to/official-rows.json`. The importer requires 950 additional unique adult source rows and never silently fabricates them. Changing the pool version can invalidate reports from a replaced pool; keep the relevant historical pool for archival replay.

The current mixed scenario pool is reproducible with `python3 scripts/build-scenario-pool.py` (seed 20261205). This deliberately labeled scenario expansion was used while the original-data network access was unavailable.

At each run, targeting filters the entire pool first. Selection uses seeded Fisher–Yates sampling without replacement. The default requested sample is 50; the current synchronous UI/n8n route supports 1–50 evaluations per run. This expands the candidate pool, not the default number of model calls. If fewer candidates match, all matching candidates are sampled without padding with off-target profiles. Zero matches or incompletely understood target filters stop before model calls.

Reports contain `sampling`: pool version/size, candidate count, requested/selected counts, seed, method, source composition and selected IDs. Normalization replays and validates this record. Counts, missing responses and percentages use the actual selected sample size, not 1,000. Different execution IDs produce different samples; the same seed and input replay the same selection. Legacy fixed-50 v0.9 reports retain their old ID/UUID mapping.

After a pool or sampling change, regenerate both `npm run build:n8n` and `npm run build:pages`, test, and republish the static branch. The live n8n workflows must also be replaced with the updated exports after authorized sign-in; a Git push does not update n8n automatically.

## Production preparation: 2026-12-11

The Cloud runtime currently injects `GEMINI_API`; the saved optional user-provided requirement `n8n_cosmetic_panel` is declared but was absent from the actual process environment. n8n management API returned 401, and the planned production Webhooks returned 404/unregistered. Publishing an environment definition is separate from injecting a personal variable value into the current machine. Supply the n8n management credential securely through the environment or sign in through the shared Desktop; do not paste it in chat.

The existing Gemini key was validated with the official models API (HTTP 200; gemini-2.5-flash available), a live chart query plan, and a live one-consumer-plus-strategy smoke check using the generated research request bodies. Both provider requests returned HTTP 200, the consumer answer validated, and the strategy report was completed. Those checks ran in Cloud, not through deployed n8n, and do not certify the production route.

The production UI changes are prepared with an empty initial report, authentication/readiness gating, no implicit demo fallback and no restoration of cached samples. Activate/apply the updated n8n workflow and perform an authenticated Pages-origin CORS + actual research/chat run before publishing the updated production frontend. `status` only proves that the authenticated workflow is reachable; it does not consume model calls or verify model quota.
