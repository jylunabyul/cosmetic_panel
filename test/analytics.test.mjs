import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, askReport } from '../analytics.mjs';
import { sampleReport, validateReport } from '../report-engine.mjs';
import { createApp } from '../server.mjs';

const plan = { supported: true, title: '성별 평균', chart: 'bar', dimension: 'sex', metric: 'mean_intent', filters: {} };
const data = { source: 'sample', run_id: 'test', excluded: 1, missing: 2, rows: [
  { id: 'P01', age_band: '20대', sex: '여자', region: '서울', intent: 7, fair_price: 10000 },
  { id: 'P02', age_band: '20대', sex: '여자', region: '서울', intent: 5, fair_price: null },
  { id: 'P03', age_band: '30대', sex: '남자', region: '부산', intent: 2, fair_price: 30000 }
] };
test('statistics use real denominators, missing-price handling and sample standard deviation', () => {
  const result = calculate(data, plan);
  assert.equal(result.summary.count, 3);
  assert.equal(result.summary.mean_intent, 4.67);
  assert.equal(result.summary.positive_rate, 66.67);
  assert.equal(result.summary.median_price, 20000);
  assert.equal(result.summary.price_n, 2);
  assert.equal(result.summary.sd_intent, 2.52);
  assert.equal(result.series.find(s => s.label === '여자').value, 6);
  assert.equal(result.excluded, 1);
  assert.equal(result.missing, 2);
});
test('filters, empty groups, chart semantics and price scatter are explicit', () => {
  const female = calculate(data, { ...plan, filters: { sex: '여자' }, metric: 'positive_rate', chart: 'pie' });
  assert.equal(female.summary.positive_rate, 100);
  assert.equal(female.chart, 'bar');
  assert.equal(calculate(data, { ...plan, filters: { region: '대구' } }).summary.mean_intent, null);
  const scatter = calculate(data, { ...plan, chart: 'scatter' });
  assert.equal(scatter.points.length, 2);
  const histogram = calculate(data, { ...plan, chart: 'bar', dimension: 'intent', metric: 'count' });
  assert.equal(histogram.series.length, 7);
  assert.equal(histogram.series.reduce((s, r) => s + r.value, 0), 3);
  assert.throws(() => calculate(data, { ...plan, dimension: 'constructor' }));
  assert.throws(() => calculate(data, { ...plan, filters: { min_intent: 99 } }));
  assert.equal(calculate(data, { ...plan, supported: false }).supported, false);
});
test('report validation rejects duplicates, forged source IDs and invalid answers', () => {
  const sample = JSON.parse(JSON.stringify(sampleReport()));
  assert.equal(validateReport(sample).rows.length, 50);
  sample.responses[1] = sample.responses[0];
  assert.throws(() => validateReport(sample));
  const forged = JSON.parse(JSON.stringify(sampleReport()));
  forged.responses[0].source_uuid = 'forged';
  assert.throws(() => validateReport(forged));
  const invalid = JSON.parse(JSON.stringify(sampleReport()));
  invalid.responses[0].answer.intent = 100;
  assert.throws(() => validateReport(invalid));
});
test('Gemini plans receive no report profiles, credentials stay in headers, and numbers are computed locally', async () => {
  let called = false;
  const result = await askReport({ question: '여성은?', history: ['성별 평균을 비교해줘'], report: sampleReport() }, { GEMINI_API: 'test-secret' }, async (url, options) => {
    called = true;
    assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\//);
    assert.equal(options.headers['x-goog-api-key'], 'test-secret');
    assert.ok(!options.body.includes('test-secret'));
    assert.ok(!options.body.includes('source_profile'));
    assert.ok(!options.body.includes('source_uuid'));
    assert.ok(options.body.includes('previous_questions'));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ ...plan, filters: { sex: '여자' } }) }] } }] }));
  });
  assert.ok(called);
  assert.equal(result.source, 'sample');
  assert.ok(result.summary.count > 0 && result.summary.count < 50);
  assert.ok(!JSON.stringify(result).includes('test-secret'));
  await assert.rejects(askReport({ question: '평균', report: sampleReport() }, {}), /GEMINI_API/);
  await assert.rejects(askReport({ question: '평균', report: sampleReport() }, { GEMINI_API: 'test' }, async () => new Response('{}', { status: 429 })), /한도/);
  await assert.rejects(askReport({ question: '평균', report: sampleReport() }, { GEMINI_API: 'test' }, async () => new Response('{"candidates":[]}')), /분석 계획/);
});
test('both versions and report APIs are served under the existing app authentication', async t => {
  const server = createApp({ APP_PASSWORD: 'test-only', GEMINI_API: 'test-secret' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const headers = { Authorization: 'Basic ' + Buffer.from('panel:test-only').toString('base64') };
  assert.equal((await fetch(url + '/chat')).status, 401);
  for (const route of ['/dashboard', '/chat', '/chat.js', '/chat.css', '/charts.js']) assert.equal((await fetch(url + route, { headers })).status, 200);
  const config = await (await fetch(url + '/api/config', { headers })).json();
  assert.equal(config.chat_available, true);
  assert.ok(!JSON.stringify(config).includes('test-secret'));
  const body = JSON.stringify({ report: sampleReport() });
  const check = await fetch(url + '/api/report-check', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body });
  assert.equal(check.status, 200);
  assert.equal((await check.json()).valid, 50);
  assert.equal((await fetch(url + '/api/report-chat', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Origin: 'https://other.example' }, body })).status, 403);
});
