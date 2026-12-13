# Production: GitHub Pages + n8n

- Dashboard: https://jylunabyul.github.io/cosmetic_panel/
- Report Q&A: https://jylunabyul.github.io/cosmetic_panel/chat.html
- Workflow: `2tln6jZE6UnkUTgD`
- POST `/webhook/panel-lab-v3-runs`: status, plan, batch, finalize, load_plan, export.
- POST `/webhook/panel-lab-v3-report`: status and report questions/charts.

The static public frontend requires no login/access code, as requested by the owner. Gemini and n8n management credentials stay server-side. CORS permits the Pages origin but is not authentication. The owner controls API availability in n8n. No separate Railway frontend/server is used.

## Current execution

All 1,000 active personas are official NVIDIA Nemotron Personas Korea rows, attributed under CC BY 4.0. Cosmetic simulation assumptions are separately labeled; this is synthetic research, not real consumer survey evidence. The UI evaluates 100 people, drawn without replacement from target-matching candidates. Smaller candidate groups are not padded. All selected valid responses determine statistics; narrative strategy uses up to 40 disclosed evidence responses. The overview includes marketing strategy and three proposed copies. The response tab shows every participant with sex/age/search filters and full details.

The model is `gemini-3.1-flash-lite`. Each ten-person API batch uses at most three parallel native Gemini HTTP calls. Official profile data loads from an immutable GitHub commit without credentials, keeping the executable workflow small. Data Tables persist plans, pending slots, valid answers and reports. Valid cached answers are reused after model/source/schema checks. Storage errors are not acknowledged as completed batches. There is no DB unique constraint or global task lock; do not run multiple orchestrators for the same run.

The browser starts subsequent batches; keep its tab open. Session checkpoints support resume, and saved data can be exported by run ID. This is not a durable server background queue. Transport failures get bounded retries, provider Retry-After is respected, and strategy errors preserve consumer responses for strategy-only retry. Incompatible old pool/model session jobs are cleared on the new page. Errors never switch to sample results.

## Deployment

Private ignored state files `.env.n8n-deploy` and `.env.nemotron-v3-state` preserve credential references, table IDs and target workflow ID. Restore these files rather than creating duplicate production workflows. Environment variable `n8n_cosmetic_panel` authorizes management requests. The Google Gemini credential is attached by the deployment helper; secret values never enter JSON exports or Pages assets.

```sh
npm run build:n8n
node scripts/build-agent-workflow.mjs
node scripts/build-data-table-workflow.mjs
npm test
python3 scripts/deploy-nemotron-v3.py
npm run build:pages
node scripts/publish-pages.mjs
```

`scripts/deploy-n8n.py` delegates official-pool deployment to the Data Tables helper. Its private state now targets the owner's original workflow. The original Agent graph remains in `n8n/original-agent-template.json`; production uses bounded native HTTP calls. The previous isolated validation workflow is inactive. Existing unrelated w12 tables/workflows are untouched.

Pages uses `gh-pages` at the repository root. The publish script uses a temporary index without switching the development checkout. Verify the new Pages build SHA and both API status responses after publishing. Status proves reachability, not provider quota; actual model evaluation and report Q&A were also validated for this release.

Official source importer: `scripts/expand-panel-pool.py`. The obsolete mixed-pool scenario generator is not the active source. Pool version and selected IDs are stored to support report replay. See [validation and limitations](docs/nemotron-v3-upgrade.md) and `n8n/nemotron-v3-validation.json` for measured checks.
