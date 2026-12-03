# Railway deployment

This branch contains the static UI and a Node 24 server with no package dependencies.

## Local validation

```sh
npm test
npm start
```

Open the app on port 3000. Without N8N_WEBHOOK_URL the UI uses explicitly labeled demo data. `/healthz` checks the app process only; it does not verify n8n.

## Railway

1. Create a Railway service from `jylunabyul/cosmetic_panel`, branch `upload/panel-lab-cloud` (or merge the reviewed changes into the intended release branch).
2. Railway reads `railway.json` and builds the Dockerfile. Set these service variables securely:
   - `APP_USERNAME`: login name (default `panel`).
   - `APP_PASSWORD`: a strong password; required in production.
   - `N8N_WEBHOOK_URL`: the published workflow's production POST webhook URL. The editor URL `/workflow/2tln6jZE6UnkUTgD` is not an API endpoint.
   - `N8N_WEBHOOK_TOKEN`: the secret configured as `X-Panel-Token` Header Auth on the n8n webhook.
3. Generate a Railway HTTPS domain. Railway supplies `PORT`; the server binds to `0.0.0.0`.
4. Verify `/healthz`, app login, and one real research run. Confirm that the result is a live result rather than a SAMPLE report, and check the n8n execution log.

The n8n URL/token never enter frontend configuration. Browser requests use the same-origin `/api/panel-runs` endpoint. Keep the app behind its login; this endpoint can trigger paid model calls. The production server refuses to start without APP_PASSWORD.

## n8n contract to verify after login

The existing remote workflow has not yet been inspected because the shared browser requires login. Do not replace or publish it blindly. Export a backup first, then inspect its trigger, model credentials, panel version and final output.

- Add/use a POST Webhook trigger with Header Auth (`X-Panel-Token`).
- Request JSON is `{ "product": { "product": "name and description", "category": "선케어", "price": 24000, "volume": "50ml", "features": "...", "evidence": "...", "target": "전체", "copy": "..." }, "client_run_id": "web-..." }`.
- Return the final completed report as JSON in the webhook response (directly or under `result`). Chat text is not accepted. Set a Respond to Webhook node to return the final report, not the initial acknowledgement.
- Report requires `run_id`, `product`, `responses` and compatible optional `strategy`. Each response must use the bundled panel's `persona_id` and `source_uuid`, with `valid`, `answer` or error details. The frontend validates responses and recomputes statistics; arbitrary chat output will fail.
- See `PanelDomain.normalize`, `Cosmetics.validatePanel` and `Cosmetics.validateAnalysis` in `public/index.html` for the exact existing schema. Do not mark generated/sample responses as real model results.
- This server supports synchronous completed JSON responses only, with a 590-second upstream timeout and 5 MB result limit. Verify the Railway/n8n request timeout limits and actual 50-panel duration before release. Async job persistence and polling are not implemented by this server.

## Current verification scope

Automated tests cover the bundled 50-panel demo/normalization, JavaScript syntax, HTTP serving, app authentication, input validation, and the bridge against a mocked n8n response. A local headless browser check also passed demo execution, 50 panel rows, search, relative API configuration, missing-backend error handling and a 390px mobile layout without JavaScript errors. Docker image build and production container startup with authenticated HTTP access passed. These checks do not establish that the remote workflow works. Railway deployment, real model calls and a full live browser run remain release checks until the remote login and deployment access are available.
