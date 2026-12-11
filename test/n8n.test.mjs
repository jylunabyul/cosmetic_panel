import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { sampleReport } from '../report-engine.mjs';

const read = async name => JSON.parse(await readFile(new URL('../n8n/' + name + '.json', import.meta.url)));
function execute(workflow, name, input, previous = {}) {
  const code = workflow.nodes.find(n => n.name === name).parameters.jsCode;
  return vm.runInNewContext('(function(){' + code + '\n})()', {
    module: { exports: {} }, require: () => { throw Error('No external modules allowed'); },
    $input: { first: () => ({ json: input[0] }), all: () => input.map(json => ({ json })) },
    $: key => ({ first: () => ({ json: previous[key][0] }), all: () => previous[key].map(json => ({ json })) }),
    $execution: { id: 'test-execution' }
  }, { timeout: 5000 });
}
test('generated n8n chat flow validates, requests a model plan and computes report statistics', async () => {
  const flow = await read('report-chat');
  assert.equal(flow.active, false);
  assert.equal(flow.nodes[0].parameters.authentication, 'headerAuth');
  const status = execute(flow, 'Prepare query', [{ body: { action: 'status' } }]);
  assert.equal(status[0].json.payload.chat_available, true);
  const prepared = execute(flow, 'Prepare query', [{ body: { question: '성별 평균', report: JSON.parse(JSON.stringify(sampleReport())) } }])[0].json;
  assert.equal(prepared.kind, 'chat');
  assert.ok(!JSON.stringify(prepared.geminiBody).includes('source_uuid'));
  const plan = { supported: true, title: '성별 평균', chart: 'bar', metric: 'mean_intent', dimension: 'sex', filters: {} };
  const response = { statusCode: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(plan) }] } }] } };
  const result = execute(flow, 'Calculate result', [response], { 'Prepare query': [prepared] });
  assert.equal(result[0].json.payload.summary.count, 50);
  assert.equal(result[0].json.payload.series.length, 2);
  const quota = execute(flow, 'Calculate result', [{ statusCode: 429 }]);
  assert.equal(quota[0].json.status, 429);
});
test('generated n8n research flow creates 50 native Gemini requests and reports provider failure honestly', async () => {
  const flow = await read('research');
  const tasks = execute(flow, 'Create panel tasks', [{ body: { product: { product: 'Test sunscreen', price: 24000, category: '선케어', target: '전체' } } }]);
  assert.equal(tasks.length, 50);
  assert.equal(tasks[0].json.geminiBody.generationConfig.responseSchema.type, 'OBJECT');
  const aggregate = execute(flow, 'Aggregate panel responses', tasks.map(() => ({ statusCode: 429, body: {} })), { 'Create panel tasks': tasks.map(x => x.json) })[0].json;
  assert.equal(aggregate.ready, false);
  const report = execute(flow, 'Complete report', [aggregate], { 'Aggregate panel responses': [aggregate] })[0].json.payload;
  assert.equal(report.responses.length, 50);
  assert.equal(report.stats.n_valid, 0);
  assert.equal(report.validation_source, 'live');
  assert.equal(report.status, 'partial');
});

test('research readiness and invalid input return before any model call', async () => {
  const flow = await read('research');
  const status = execute(flow, 'Create panel tasks', [{ body: { action: 'status' } }])[0].json;
  assert.equal(status.kind, 'response');
  assert.equal(status.payload.analysis_available, true);
  assert.ok(!status.geminiBody);
  const bad = execute(flow, 'Create panel tasks', [{ body: { product: { product: 'x', sample_size: 1000 } } }])[0].json;
  assert.equal(bad.status, 400);
  assert.ok(!bad.geminiBody);
  assert.equal(flow.connections['Needs research'].main[1][0].node, 'Respond');
});

test('generated research pipeline assembles and normalizes a completed report from fixture model answers', async () => {
  const flow = await read('research');
  const sample = JSON.parse(JSON.stringify(sampleReport()));
  const tasks = execute(flow, 'Create panel tasks', [{ body: { product: { product: sample.product.product, category: '선케어', price: 24000, target: '전체' } } }]);
  const asGemini = answer => ({ statusCode: 200, body: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(answer) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20, totalTokenCount: 30 } } });
  const answers = tasks.map(t => asGemini({ ...sample.responses[0].answer, persona_id:t.json.task.persona.persona_id, run_id: t.json.task.run_id }));
  const aggregate = execute(flow, 'Aggregate panel responses', answers, { 'Create panel tasks': tasks.map(x => x.json) })[0].json;
  assert.equal(aggregate.ready, true);
  assert.equal(aggregate.task.stats.n_valid, 50);
  const strategy=JSON.parse(JSON.stringify(sample.strategy));
  const ids=tasks.slice(0,3).map(t=>t.json.task.persona.persona_id);
  const rebase=x=>{if(x&&typeof x==='object'){if(x.evidence_ids)x.evidence_ids=ids;for(const value of Object.values(x))rebase(value);}};rebase(strategy);
  const completed = execute(flow, 'Complete report', [asGemini(strategy)], { 'Aggregate panel responses': [aggregate] })[0].json.payload;
  assert.equal(completed.status, 'complete');
  assert.equal(completed.stats.n_valid, 50);
  const { validateReport } = await import('../report-engine.mjs');
  assert.equal(validateReport(JSON.parse(JSON.stringify(completed))).rows.length, 50);
});
