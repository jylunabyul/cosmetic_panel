import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createApp } from '../server.mjs';

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
const panel = JSON.parse(scripts.find(s => s[1].includes('panel-data'))[2]);
const core = scripts.filter(s => !s[1].includes('panel-data')).map(s => s[2]).join('\n').split("'use strict';")[0];
const product = { product: 'Test sunscreen', category: '선케어', price: 24000, target: '전체' };
const fixture = vm.runInNewContext(core + '\nPanelDomain.demo(product,panel,"test-run")', { product, panel });

test('50-panel demo and result normalization work with the bundled panel', () => {
  assert.equal(fixture.responses.length, 50);
  const normalized = vm.runInNewContext(core + '\nPanelDomain.normalize(fixture,panel)', { fixture, panel });
  assert.equal(normalized.stats.n_valid, 50);
  for (const s of scripts.filter(s => !s[1].includes('panel-data'))) new vm.Script(s[2]);
});

test('production requires app authentication', () => {
  assert.throws(() => createApp({ NODE_ENV: 'production' }), /APP_PASSWORD/);
  assert.throws(() => createApp({ N8N_WEBHOOK_URL: 'http://example.com' }), /HTTPS/);
});

test('HTTP app, authentication and n8n bridge contract', async t => {
  const server = createApp({ APP_PASSWORD: 'test-only', N8N_WEBHOOK_URL: 'https://n8n.example/webhook/panel', N8N_WEBHOOK_TOKEN: 'test-token' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const auth = { Authorization: 'Basic ' + Buffer.from('panel:test-only').toString('base64') };
  assert.equal((await fetch(url + '/healthz')).status, 200);
  assert.equal((await fetch(url)).status, 401);
  assert.match(await (await fetch(url, { headers: auth })).text(), /콘셉트 리서치/);
  assert.equal((await (await fetch(url + '/api/config', { headers: auth })).json()).analysis_available, true);
  assert.equal((await fetch(url + '/.env', { headers: auth })).status, 404);
  const post = { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ product }) };
  assert.equal((await fetch(url + '/api/panel-runs', { ...post, headers: { ...post.headers, Origin: 'https://other.example' } })).status, 403);
  assert.equal((await fetch(url + '/api/panel-runs', { ...post, body: '{' })).status, 400);
  const nativeFetch = globalThis.fetch;
  let response = fixture;
  t.mock.method(globalThis, 'fetch', (target, options) => {
    if (String(target).startsWith('https://n8n.example')) {
      assert.equal(options.headers['X-Panel-Token'], 'test-token');
      assert.equal(JSON.parse(options.body).product.product, product.product);
      return Promise.resolve(new Response(JSON.stringify(response)));
    }
    return nativeFetch(target, options);
  });
  const result = await fetch(url + '/api/panel-runs', post);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).responses.length, 50);
  response = { output: 'Chat output is not a completed report' };
  assert.equal((await fetch(url + '/api/panel-runs', post)).status, 502);
});
