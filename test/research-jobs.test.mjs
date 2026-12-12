import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { runResearchJob } from '../public/research-client.js';

const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
const scripts=[...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
const pool=JSON.parse(scripts.find(s=>s[1].includes('panel-data'))[2]);
const core=scripts.filter(s=>!s[1].includes('panel-data')).map(s=>s[2]).join('\n').split("'use strict';")[0];
const jobs=await readFile(new URL('../n8n/research-jobs.js',import.meta.url),'utf8');
const {J,C,D}=vm.runInNewContext(core+'\n'+jobs+'\n({J:ResearchJobs,C:Cosmetics,D:PanelDomain})');
const example=JSON.parse(JSON.stringify(D.demo({product:'fixture',category:'스킨케어',price:24000,target:'전체'},pool,'fixture-source')));
const product=count=>({product:'테스트 크림',category:'스킨케어',price:24000,target:'전체',sample_size:count});
const records=tasks=>tasks.map((t,i)=>({persona_id:t.persona.persona_id,source_uuid:t.persona.source_uuid,valid:true,answer:{...example.responses[0].answer,run_id:t.run_id,persona_id:t.persona.persona_id,intent:1+i%7,decision:i%7>=4?'구매':i%7===3?'보류':'비구매'},usage:{prompt_tokens:10,completion_tokens:10,total_tokens:20},attempt_log:[{attempt:1,status:200}]}));
function finish(task){
  const strategy=JSON.parse(JSON.stringify(example.strategy));
  const ids=task.analysis_input.responses.slice(0,3).map(x=>x.persona_id);
  const visit=x=>{if(x&&typeof x==='object'){if(x.evidence_ids)x.evidence_ids=ids;for(const v of Object.values(x))visit(v);}};
  visit(strategy);
  return C.render({...task,valid:true,answer:strategy});
}
function server(log){return async body=>{
  log.push({action:body.action,offset:body.offset});
  const r=J.prepare(body,'fixture-'+body.product?.sample_size,pool);
  if(r.payload)return r.payload;
  if(body.action==='batch')return {status:'batch_complete',offset:body.offset,run_id:body.plan.run_id,responses:records(r.tasks)};
  return finish(r.task);
};}

for(const count of [100,500,1000])test(`${count}-consumer job uses bounded batches and computes full-cohort statistics`,async()=>{
  const log=[];let saved;
  const result=await runResearchJob({product:product(count),request:server(log),store:x=>{saved=JSON.parse(JSON.stringify(x));}});
  assert.equal(result.responses.length,count);
  assert.equal(result.stats.n_valid,count);
  assert.equal(new Set(result.responses.map(r=>r.persona_id)).size,count);
  assert.equal(log.filter(x=>x.action==='batch').length,count/50);
  assert.equal(result.strategy_evidence_count,40);
  assert.equal(saved.next_offset,count);
  assert.equal(D.normalize(result,pool).expected_count,count);
  assert.equal(D.normalize(result,pool).strategy_evidence_count,40);
  const task=J.prepare({action:'finalize',plan:saved.plan,responses:saved.responses},'fixture',pool).task;
  assert.equal(task.analysis_input.stats.n_valid,count);
  assert.equal(task.analysis_input.responses.length,40);
  assert.ok(Buffer.byteLength(JSON.stringify(task.analysis_input))<100000,'strategy context must remain bounded');
});
test('interrupted jobs resume without calling completed consumer batches again',async()=>{
  let saved;const log=[];const normal=server(log);
  await assert.rejects(runResearchJob({product:product(100),store:x=>{saved=JSON.parse(JSON.stringify(x));},request:body=>{if(body.action==='batch'&&body.offset===50)throw Error('network interruption');return normal(body);}}),/network interruption/);
  assert.equal(saved.next_offset,50);assert.equal(saved.responses.length,50);
  const replay=[];
  const result=await runResearchJob({product:product(100),resume:saved,request:server(replay)});
  assert.equal(result.stats.n_valid,100);
  assert.deepEqual(replay.map(x=>x.action),['batch','finalize']);
  assert.equal(replay[0].offset,50);
});
test('job plans enforce target membership, offsets and complete untampered results',()=>{
  const plan=J.prepare({action:'plan',product:{...product(1000),target:'20대 여성'}},'target-test',pool).payload.plan;
  assert.ok(plan.expected_count<1000);
  const batch=J.prepare({action:'batch',plan,offset:0},'ignored',pool);
  assert.ok(batch.tasks.every(t=>t.persona.source_profile.sex==='여자'&&t.persona.source_profile.age<30));
  assert.throws(()=>J.prepare({action:'batch',plan,offset:1},'ignored',pool),/진행 위치/);
  assert.throws(()=>J.prepare({action:'batch',plan,offset:0,retry_ids:['unknown']},'ignored',pool),/재시도/);
  assert.throws(()=>J.prepare({action:'finalize',plan,responses:[]},'ignored',pool),/모든 평가/);
  const changed=JSON.parse(JSON.stringify(plan));changed.sampling.selected_ids.reverse();
  assert.throws(()=>J.prepare({action:'batch',plan:changed,offset:0},'ignored',pool),/추출 기록/);
});
test('provider Retry-After is persisted and respected without repeated requests',async()=>{
  let saved;const normal=server([]);
  await assert.rejects(runResearchJob({product:product(100),store:x=>{saved=JSON.parse(JSON.stringify(x));},request:async body=>{
    const r=await normal(body);
    if(body.action==='batch')return {...r,retry_delay_seconds:120,responses:r.responses.map(x=>({...x,valid:false,answer:null,error_kind:'rate_limit'}))};
    return r;
  }}),/120초/);
  let requested=false;
  await assert.rejects(runResearchJob({product:product(100),resume:saved,request:async()=>{requested=true;}}),/대기 중/);
  assert.equal(requested,false);
});
test('temporary HTTP 503 recovers within the current batch without replaying completed cohorts',async()=>{
 const normal=server([]),attempts=[],delays=[];let failed=false;
 const result=await runResearchJob({product:product(100),waitForRetry:async ms=>delays.push(ms),request:async body=>{
  if(body.action==='batch'){attempts.push(body.offset);if(body.offset===50&&!failed){failed=true;throw Object.assign(Error('upstream unavailable'),{status:503});}}
  return normal(body);
 }});
 assert.equal(result.stats.n_valid,100);assert.deepEqual(attempts,[0,50,50]);assert.deepEqual(delays,[2000]);
});
test('network failure during finalization retries only finalization',async()=>{
 const normal=server([]),calls=[];let failed=false;
 const result=await runResearchJob({product:product(100),waitForRetry:async()=>{},request:async body=>{
  calls.push(body.action);if(body.action==='finalize'&&!failed){failed=true;throw new TypeError('Failed to fetch');}return normal(body);
 }});
 assert.equal(result.stats.n_valid,100);assert.deepEqual(calls,['plan','batch','batch','finalize','finalize']);
});
test('exhausted transport retries preserve the exact failed offset and allow a later resume',async()=>{
 const normal=server([]);let saved,attempts=0;
 await assert.rejects(runResearchJob({product:product(100),store:x=>{saved=JSON.parse(JSON.stringify(x));},waitForRetry:async()=>{},request:async body=>{
  if(body.action==='batch'&&body.offset===50){attempts++;throw Object.assign(Error('gateway error'),{status:502});}return normal(body);
 }}),/HTTP 502/);
 assert.equal(attempts,3);assert.equal(saved.next_offset,50);assert.equal(saved.responses.length,50);assert.equal(saved.last_error.action,'batch');assert.equal(saved.last_error.http_status,502);
 const calls=[];const result=await runResearchJob({product:product(100),resume:saved,request:server(calls)});
 assert.equal(result.stats.n_valid,100);assert.deepEqual(calls.map(x=>[x.action,x.offset]),[['batch',50],['finalize',undefined]]);
});
test('transport Retry-After and permanent configuration failures are not retried blindly',async()=>{
 const normal=server([]);let saved,calls=0;
 await assert.rejects(runResearchJob({product:product(100),store:x=>{saved=JSON.parse(JSON.stringify(x));},request:async body=>{
  if(body.action==='batch'){calls++;throw Object.assign(Error('quota'),{status:429,retryAfterSeconds:120});}return normal(body);
 }}),/120초 후/);
 assert.equal(calls,1);assert.ok(saved.retry_not_before>Date.now());
 let waits=0;
 await assert.rejects(runResearchJob({product:product(100),waitForRetry:async()=>waits++,request:async()=>{throw Object.assign(Error('invalid credentials'),{status:401});}}),/invalid credentials/);
 assert.equal(waits,0);
});
