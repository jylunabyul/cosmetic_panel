import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);const read=async p=>JSON.parse(await readFile(new URL(p,root),'utf8'));
const flow=await read('n8n/panel-agent.json');
let state;try{state=await read('.env.nemotron-v3-state');}catch{state=await read('n8n/data-table-bindings.json');}
const tables=state.tables,base='https://n8n-production-3e2d1.up.railway.app/api/v1';
const shared=await readFile(new URL('n8n/data-table-storage.js',root),'utf8');
const link=(a,b,out=0)=>{flow.connections[a]||={main:[]};flow.connections[a].main[out]=[{node:b,type:'main',index:0}];};
const node=name=>flow.nodes.find(n=>n.name===name);
const code=(name,jsCode,x,y)=>flow.nodes.push({id:name,name,type:'n8n-nodes-base.code',typeVersion:2,position:[x,y],parameters:{mode:'runOnceForAllItems',jsCode}});
function branch(name,test,x,y){const n=structuredClone(node('Frontend panel?'));Object.assign(n,{id:name,name,position:[x,y]});n.parameters.conditions.conditions[0].leftValue=`={{ ${test} }}`;flow.nodes.push(n);}
function http(name,url,method,x,y,jsonBody){const n=structuredClone(node('API structured strategy'));Object.assign(n,{id:name,name,position:[x,y]});n.parameters={method,url,authentication:'genericCredentialType',genericAuthType:'httpHeaderAuth',options:{timeout:30000,response:{response:{fullResponse:true,neverError:true,responseFormat:'json'}},batching:{batch:{batchSize:3,batchInterval:100}}},...(jsonBody?{sendBody:true,specifyBody:'json',jsonBody}:{})};n.credentials={httpHeaderAuth:state.storage_credential};flow.nodes.push(n);}
// Retain production workflow untouched; only isolated v3 paths are registered by this export.
node('Frontend research').parameters.path='panel-lab-v3-runs';node('Frontend research').webhookId='panel-lab-v3-runs';
node('Report question').parameters.path='panel-lab-v3-report';node('Report question').webhookId='panel-lab-v3-report';
flow.name='Panel Lab · Nemotron 1000 · Gemini 3.1 parallel';flow.nodes=flow.nodes.filter(n=>n.type!=='@n8n/n8n-nodes-langchain.chatTrigger');delete flow.connections['When chat message received'];
branch('Read saved state?',"['batch','export','load_plan'].includes($json.body?.action)",-100,800);
code('Build storage lookup',shared+`\ntry{return [{json:TableStorage.lookup($input.first().json.body,${JSON.stringify(base)},${JSON.stringify(tables)})}];}catch(e){return [{json:{lookup_error:e.message}}];}`,-100,1000);
branch('Lookup valid?','!$json.lookup_error',100,1000);
http('Read stored rows','={{ $json.lookup_url }}','GET',300,1000);
code('Attach saved state',`const response=$input.first().json,source=$('Frontend research').first().json;if(!(response.statusCode>=200&&response.statusCode<300))return [{json:{storage_error:'저장 응답 조회 실패 (HTTP '+response.statusCode+')'}}];return [{json:{...source,saved_responses:response.body.data||[],saved_next_cursor:response.body.nextCursor||null}}];`,500,1000);
branch('Stored lookup succeeded?','!$json.storage_error',650,1000);
branch('Export stored data?',"['export','load_plan'].includes($json.body.action)",800,1000);
code('Stored data JSON',`const source=$input.first().json;const payload=source.body.action==='load_plan'?{plan:source.saved_responses[0]?.plan_json?JSON.parse(source.saved_responses[0].plan_json):null}:{run_id:source.body.run_id,rows:source.saved_responses.map(r=>JSON.parse(r.response_json)).filter(r=>r.error_kind!=='pending'),allocated_rows_in_page:source.saved_responses.length,next_cursor:source.saved_next_cursor};return [{json:{status:200,payload}}];`,1000,1000);
code('Storage lookup error',`const j=$input.first().json;return [{json:{status:503,payload:{message:j.storage_error||j.lookup_error||'저장소 조회 오류'}}}];`,750,1200);
link('Frontend research','Read saved state?');link('Read saved state?','Build storage lookup');link('Read saved state?','Frontend input',1);link('Build storage lookup','Lookup valid?');link('Lookup valid?','Read stored rows');link('Lookup valid?','Storage lookup error',1);link('Read stored rows','Attach saved state');link('Attach saved state','Stored lookup succeeded?');link('Stored lookup succeeded?','Export stored data?');link('Stored lookup succeeded?','Storage lookup error',1);link('Export stored data?','Stored data JSON');link('Export stored data?','Frontend input',1);link('Stored data JSON','Frontend response');link('Storage lookup error','Frontend response');
// Add cache annotations after the existing pure request validation and seeded selection.
node('Frontend input').parameters.jsCode=shared+'\n'+node('Frontend input').parameters.jsCode.replace('return p.tasks.map(task=>','return TableStorage.cacheTasks(p.tasks,$input.first().json.saved_responses,Cosmetics).map(task=>');
branch('All panels cached?','$input.all().every(i=>!!i.json.stored_response)',900,1500);
code('Cached batch result',`const tasks=$input.all().map(i=>i.json);return [{json:{status:200,payload:{status:'batch_complete',run_id:tasks[0].run_id,offset:tasks[0].api_offset,responses:tasks.map(t=>t.stored_response),cache_hits:tasks.length,retry_delay_seconds:0}}}];`,1150,1500);
link('Frontend panel?','All panels cached?');link('All panels cached?','Cached batch result');link('All panels cached?','Parallel panel requests',1);link('Cached batch result','Frontend response');
node('Parallel panel requests').parameters.jsCode=node('Parallel panel requests').parameters.jsCode.replace('$input.all().map(i=>','$input.all().filter(i=>!i.json.stored_response).map(i=>');
const aggregation=node('Parallel panel results');aggregation.parameters.jsCode=aggregation.parameters.jsCode.replace('const rows=items.map((r,i)=>Cosmetics.inspect(tasks[i],asOpenAI(r.json)));',`const newRows=items.map((r,i)=>Cosmetics.inspect(tasks[i],asOpenAI(r.json)));const allTasks=$('Frontend input').all().map(i=>i.json);const byId=new Map(newRows.map(r=>[r.persona.persona_id,r]));const rows=allTasks.map(t=>byId.get(t.persona.persona_id)||{...t,valid:true,answer:t.stored_response.answer,usage:t.stored_response.usage,attempt_log:t.stored_response.attempt_log});`);
// All answers are acknowledged only after their Data Table upserts succeed.
const originalEdges=[];for(const [from,value]of Object.entries(flow.connections))for(const branch of value.main||[])for(const edge of branch||[])if(edge.node==='Frontend response')originalEdges.push(edge);
for(const e of originalEdges)e.node='Prepare table writes';
code('Prepare table writes',shared+`\nconst result=$input.first().json,request=$('Frontend research').first().json.body;const writes=TableStorage.writes(result,request);return writes.length?writes.map(write=>({json:{result,write,has_write:true}})):[{json:{result,has_write:false}}];`,1500,1800);
branch('Has storage writes?','$json.has_write',1700,1800);
http('Upsert stored rows',`={{ '${base}/data-tables/' + ${JSON.stringify(tables)}[$json.write.table] + '/rows/upsert' }}`,'POST',1900,1800,'={{ {filter:$json.write.filter,data:$json.write.data,returnData:false} }}');
code('Confirm stored result',`const rows=$input.all().map(i=>i.json);const failed=rows.find(r=>!(r.statusCode>=200&&r.statusCode<300));if(failed)return [{json:{status:503,payload:{message:'응답은 생성됐으나 저장에 실패했습니다. 이어서 분석하면 저장된 응답은 재사용합니다. HTTP '+failed.statusCode}}}];return [{json:$('Prepare table writes').first().json.result}];`,2100,1800);
code('Unwrap read-only result','return [{json:$input.first().json.result}];',1900,2000);
link('Prepare table writes','Has storage writes?');link('Has storage writes?','Upsert stored rows');link('Has storage writes?','Unwrap read-only result',1);link('Upsert stored rows','Confirm stored result');link('Confirm stored result','Frontend response');link('Unwrap read-only result','Frontend response');
// Allocate one row per selected identity before evaluation, so concurrent completion updates existing rows.
branch('Needs response slots?',"$json.payload?.status === 'planned'",2250,1800);
code('Prepare response slots',`const result=$input.first().json,p=result.payload.plan;const data=p.sampling.selected_ids.map(id=>({row_key:p.run_id+':'+id,run_id:p.run_id,persona_id:id,source_uuid:'',model:p.model,valid:false,response_json:JSON.stringify({persona_id:id,model:p.model,valid:false,error_kind:'pending'}),error_kind:'pending',attempts:0}));return [{json:{result,data}}];`,2450,1800);
http('Allocate response rows',`${base}/data-tables/${tables.panel_responses}/rows`,'POST',2650,1800,'={{ {data:$json.data,returnType:"count"} }}');
code('Confirm response slots',`const r=$input.first().json,source=$('Prepare response slots').first().json;if(!(r.statusCode>=200&&r.statusCode<300))return [{json:{status:503,payload:{message:'분석 대상의 저장 공간 준비에 실패했습니다.'}}}];if((r.body?.insertedRows??r.body?.count)!==source.data.length)throw Error('저장 대상 인원 확인 실패');return [{json:source.result}];`,2850,1800);
link('Confirm stored result','Needs response slots?');link('Needs response slots?','Prepare response slots');link('Needs response slots?','Frontend response',1);link('Prepare response slots','Allocate response rows');link('Allocate response rows','Confirm response slots');link('Confirm response slots','Frontend response');
// Keep only demographic indexes in executable code. Fetch full official profiles for uncached people.
const html=await readFile(new URL('public/index.html',root),'utf8');const fullPoolText=[...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].find(x=>x[1].includes('panel-data'))[2];const fullPool=JSON.parse(fullPoolText);
const minimal=p=>({persona_id:p.persona_id,source_uuid:p.source_uuid,name:p.name,source_profile:Object.fromEntries(['sex','age','region','district','occupation','income_bracket'].filter(k=>p.source_profile[k]!=null).map(k=>[k,p.source_profile[k]])),selection:{age_band:p.selection.age_band,geography:p.selection.geography,income_group:p.selection.income_group,life_group:p.selection.life_group},simulation_assumptions:{label:'별도 가정은 평가 전에 프로필 저장소에서 조회'},provenance:{kind:p.provenance?.kind||'nvidia_source'}});
const index={...fullPool,panels:fullPool.panels.map(minimal),legacy_panels:(fullPool.legacy_panels||[]).map(minimal)};const compactPoolText=JSON.stringify(index);for(const n of flow.nodes)if(n.parameters.jsCode?.includes(fullPoolText))n.parameters.jsCode=n.parameters.jsCode.replaceAll(fullPoolText,compactPoolText);
// Immutable public data artifact; keep large profile payloads out of executable workflow metadata.
const poolURL='https://raw.githubusercontent.com/jylunabyul/cosmetic_panel/1c83ffa075f05b03f965c841c412e8c4ffcbfde0/public/nemotron-pool.json';
http('Load official pool',poolURL,'GET',-350,400);const loader=node('Load official pool');loader.parameters.authentication='none';delete loader.parameters.genericAuthType;loader.parameters.options.response.response.fullResponse=false;
code('Validate loaded pool',`const p=$input.first().json;if(p.panel_version!=='ko-cosmetics-nemotron-official-1000-v1'||p.source!=='nvidia/Nemotron-Personas-Korea'||p.panels?.length!==1000||new Set(p.panels.map(x=>x.source_uuid)).size!==1000||p.panels.some(x=>x.provenance?.dataset!=='nvidia/Nemotron-Personas-Korea'))throw Error('공식 프로필 데이터 검증 실패');return [{json:p}];`,-150,400);
code('Restore incoming request',`let source,research=true;try{source=$('Frontend research').first().json;}catch{source=$('Report question').first().json;research=false;}return [{json:{...source,research_request:research}}];`,0,400);
branch('Research route?','$json.research_request',150,400);
link('Frontend research','Load official pool');link('Report question','Load official pool');link('Load official pool','Validate loaded pool');link('Validate loaded pool','Restore incoming request');link('Restore incoming request','Research route?');link('Research route?','Read saved state?');link('Research route?','Prepare query',1);
for(const name of ['Frontend input','Prepare query'])node(name).parameters.jsCode=node(name).parameters.jsCode.replaceAll(compactPoolText,"$('Validate loaded pool').first().json");
code('Hydrate official profiles',`const profiles=new Map($('Validate loaded pool').first().json.panels.map(p=>[p.persona_id,p]));return $input.all().map(i=>{const t=i.json;if(t.stored_response)return {json:t};const p=profiles.get(t.persona.persona_id);if(!p||p.source_uuid!==t.persona.source_uuid||p.provenance?.kind!=='nvidia_source')throw Error('공식 프로필 출처가 일치하지 않습니다.');return {json:{...t,persona:p}};});`,1100,1650);
link('All panels cached?','Hydrate official profiles',1);link('Hydrate official profiles','Parallel panel requests');
// No credentials or private key values are exported. Deployment attaches credential references.
for(const n of flow.nodes)delete n.credentials;
// Remove unreachable legacy chat/Agent branches from this isolated export; source template is retained separately.
const reachable=new Set(),visit=name=>{if(reachable.has(name))return;reachable.add(name);for(const out of flow.connections[name]?.main||[])for(const e of out||[])visit(e.node);};visit('Frontend research');visit('Report question');flow.nodes=flow.nodes.filter(n=>reachable.has(n.name));for(const name of Object.keys(flow.connections))if(!reachable.has(name))delete flow.connections[name];
flow.active=false;
await writeFile(new URL('n8n/nemotron-v3.json',root),JSON.stringify(flow,null,2));console.log('Built isolated v3 workflow with official pool, concurrency 3, persisted rows and cache reuse.');
