import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import vm from 'node:vm';import {sampleReport,validateReport} from '../report-engine.mjs';
const flow=JSON.parse(await readFile(new URL('../n8n/panel-agent.json',import.meta.url)));
const run=(name,input,previous={})=>vm.runInNewContext('(function(){'+flow.nodes.find(n=>n.name===name).parameters.jsCode+'\n})()',{module:{exports:{}},require:()=>{throw Error('no modules');},$input:{first:()=>({json:input[0]}),all:()=>input.map(json=>({json}))},$:key=>({first:()=>{if(!previous[key])throw Error('not executed');return {json:previous[key][0]}},all:()=>previous[key].map(json=>({json}))}),$execution:{id:'owner-test'}},{timeout:5000});
test('owner native Agent workflow exposes unchanged frontend protocol and returns validated batches',()=>{
 const plan=run('Frontend input',[{body:{action:'plan',product:{product:'test',category:'스킨케어',sample_size:100,target:'전체'}}}])[0].json.payload.plan;
 assert.equal(plan.expected_count,100);
 assert.equal(flow.nodes.find(n=>n.name==='Parallel panel Gemini').parameters.options.batching.batch.batchSize,3);
 const tasks=run('Frontend input',[{body:{action:'batch',plan,offset:0}}]).map(x=>x.json);assert.equal(tasks.length,10);
 const sample=sampleReport();const rows=tasks.map(t=>({...t,valid:true,answer:{...sample.responses[0].answer,run_id:t.run_id,persona_id:t.persona.persona_id}}));
 const batch=run('타깃 통계·코드 판정',rows,{'Frontend input':tasks})[0].json;assert.equal(batch.payload.responses.length,10);assert.equal(batch.payload.run_id,plan.run_id);
 assert.equal(batch.payload.offset,0);assert.equal(new Set(batch.payload.responses.map(x=>x.persona_id)).size,10);
 assert.equal(flow.nodes.find(n=>n.name==='When chat message received').parameters.options.responseMode,'lastNode');
 const waitExpression=flow.nodes.find(n=>n.name==='Gemini 호출 간격').parameters.amount.slice(3,-2);assert.equal(vm.runInNewContext(waitExpression,{$json:{config:{}}}),1);
 for(const n of flow.nodes.filter(n=>n.type==='n8n-nodes-base.wait'))assert.equal(n.parameters.unit,'seconds');
 assert.ok(flow.nodes.some(n=>n.name==='패널 AI Agent'));assert.ok(flow.nodes.some(n=>n.name==='출시 전략 AI Agent'));
 assert.equal(flow.connections['Frontend panel?'].main[0][0].node,'Parallel panel requests');
 const routes=flow.nodes.filter(n=>n.type==='n8n-nodes-base.webhook').map(n=>n.parameters.path);assert.deepEqual(routes.sort(),['panel-lab-report','panel-lab-runs']);
 assert.ok(flow.nodes.find(n=>n.name==='실행 설정·입력 검증').parameters.jsCode.includes('gemini-3.1-flash-lite'));
});
test('frontend completes ten-person Agent chunks without changing sample presets',async()=>{
 const {runResearchJob}=await import('../public/research-client.js');let batches=0;
 const report=await runResearchJob({product:{product:'integration',category:'스킨케어',sample_size:100,target:'전체'},request:async body=>{
  const prepared=run('Frontend input',[{body}]).map(x=>x.json);const first=prepared[0];if(first.payload)return first.payload;
  if(body.action==='batch'){batches++;const sample=sampleReport();const requests=run('Parallel panel requests',prepared).map(x=>x.json);const rows=prepared.map(t=>({statusCode:200,body:{candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({...sample.responses[0].answer,run_id:t.run_id,persona_id:t.persona.persona_id})}]}}]}}));return run('Parallel panel results',rows,{'Parallel panel requests':requests})[0].json.payload;}
  const strategy=JSON.parse(JSON.stringify(sampleReport().strategy));const ids=first.analysis_input.responses.slice(0,3).map(x=>x.persona_id);const rebase=x=>{if(x&&typeof x==='object'){if(x.evidence_ids)x.evidence_ids=ids;for(const v of Object.values(x))rebase(v);}};rebase(strategy);const strategyPrepared=run('API strategy input',[first])[0].json;assert.equal(strategyPrepared.geminiBody.generationConfig.responseSchema.type,'OBJECT');const raw={statusCode:200,body:{candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(strategy)}]}}]}};return run('API strategy report',[raw],{'API strategy input':[strategyPrepared]})[0].json.payload;
 }});
 assert.equal(batches,10);assert.equal(validateReport(JSON.parse(JSON.stringify(report))).rows.length,100);
});
