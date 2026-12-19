import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import vm from 'node:vm';import {sampleReport} from '../report-engine.mjs';
const flow=JSON.parse(await readFile(new URL('../n8n/nemotron-v3.json',import.meta.url)));const code=name=>flow.nodes.find(n=>n.name===name).parameters.jsCode;
const officialPool=JSON.parse(await readFile(new URL('../public/nemotron-pool.json',import.meta.url)));
const run=(name,input,previous={})=>{previous={'Validate loaded pool':[officialPool],...previous};return vm.runInNewContext('(function(){'+code(name)+'\n})()',{module:{exports:{}},$input:{first:()=>({json:input[0]}),all:()=>input.map(json=>({json}))},$:key=>({first:()=>({json:previous[key][0]}),all:()=>previous[key].map(json=>({json}))}),$execution:{id:'v3-test'}},{timeout:5000});};
const product={product:'보습 크림',category:'스킨케어',price:24000,target:'전체',sample_size:100};
test('v3 allocates one pending storage row per selected NVIDIA identity before acknowledging plan',()=>{
 const wrapper=run('Frontend input',[{body:{action:'plan',product}}])[0].json;assert.equal(wrapper.payload.plan.model,'gemini-3.1-flash-lite');const slots=run('Prepare response slots',[wrapper])[0].json;assert.equal(slots.data.length,100);assert.equal(new Set(slots.data.map(x=>x.row_key)).size,100);assert.ok(slots.data.every(x=>x.error_kind==='pending'&&!x.valid));assert.equal(flow.connections['Confirm stored result'].main[0][0].node,'Needs response slots?');
});
test('v3 excludes cached people from model requests and merges cached and new responses in cohort order',()=>{
 const p=run('Frontend input',[{body:{action:'plan',product}}])[0].json.payload.plan;const tasks=run('Frontend input',[{body:{action:'batch',plan:p,offset:0}}]).map(x=>x.json);const sample=sampleReport();const rows=tasks.map(t=>({model:t.config.model,persona_id:t.persona.persona_id,source_uuid:t.persona.source_uuid,valid:true,answer:{...sample.responses[0].answer,persona_id:t.persona.persona_id,run_id:t.run_id},attempt_log:[]}));const saved_responses=rows.slice(0,5).map(r=>({response_json:JSON.stringify(r)}));const mixed=run('Frontend input',[{body:{action:'batch',plan:p,offset:0},saved_responses}]).map(x=>x.json);const hydrated=run('Hydrate official profiles',mixed).map(x=>x.json);const requests=run('Parallel panel requests',hydrated).map(x=>x.json);assert.ok(requests.every(x=>typeof x.task.persona.source_profile.persona==='string'));assert.equal(requests.length,5);assert.ok(requests.every(x=>!x.task.stored_response));const input=rows.slice(5).map(r=>({statusCode:200,body:{candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(r.answer)}]}}]}}));const result=run('Parallel panel results',input,{'Parallel panel requests':requests,'Frontend input':mixed})[0].json.payload;assert.equal(result.responses.length,10);assert.ok(result.responses.every(x=>x.valid));assert.deepEqual(Array.from(result.responses,x=>x.persona_id),Array.from(tasks,t=>t.persona.persona_id));
});
test('storage transport failures cannot be acknowledged as a successful consumer batch',()=>{
 const result=run('Confirm stored result',[{error:'connection lost'}],{'Prepare table writes':[{result:{status:200,payload:{status:'batch_complete'}}}]})[0].json;assert.equal(result.status,503);assert.equal(run('Confirm response slots',[{statusCode:200,body:{success:true,insertedRows:100}}],{'Prepare response slots':[{data:Array(100),result:{status:202,payload:{}}} ]})[0].json.status,202);assert.throws(()=>run('Confirm response slots',[{statusCode:200,body:{count:99}}],{'Prepare response slots':[{data:Array(100),result:{status:202,payload:{}}} ]}),/인원/);
});
test('v3 accepts the etc category with an optional detail and passes it to panel tasks',()=>{
 const etc={product:'바디 로션',category:'기타',category_detail:'바디케어',price:24000,target:'전체',sample_size:100};
 const plan=run('Frontend input',[{body:{action:'plan',product:etc}}])[0].json.payload.plan;
 assert.equal(plan.product.category,'기타');assert.equal(plan.product.category_detail,'바디케어');
 assert.equal(plan.product.category_question,'바디케어 제품으로서 사용 목적·사용 편의·차별성·가격 대비 가치·신뢰와 필요한 정보를 평가하세요.');
 const plain=run('Frontend input',[{body:{action:'plan',product:{...product,category:'기타'}}}])[0].json.payload.plan;
 assert.equal(plain.product.category,'기타');assert.equal(plain.product.category_detail,undefined);assert.ok(plain.product.category_question.startsWith('사용 목적'));
});
test('strategy schema restricts citations to supplied evidence and requires exactly three copies',()=>{
 const task={kind:'analysis',analysis_allowed:true,analysis_input:{responses:[{persona_id:'P0359'},{persona_id:'P0913'}]},config:{model:'gemini-3.1-flash-lite',context_token_limit:128000,analysis_max_completion_tokens:8192}};
 const schema=run('API strategy input',[task])[0].json.geminiBody.generationConfig.responseSchema;
 assert.deepEqual(Array.from(schema.properties.validation.items.properties.evidence_ids.items.enum),['P0359','P0913']);
 assert.equal(schema.properties.copies.minItems,undefined);assert.equal(schema.properties.copies.maxItems,undefined);
});
