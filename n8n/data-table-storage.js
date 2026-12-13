// Pure storage boundary: fixed table names/URLs; never accept arbitrary destinations from requests.
const TableStorage = (() => {
 const filter=(columnName,value)=>({columnName,condition:'eq',value});
 function lookup(body,base,tables){
  const action=body?.action,runId=body?.plan?.run_id||body?.run_id;
  if(typeof runId!=='string'||!/^n8n-plan-[A-Za-z0-9_-]{1,180}$/.test(runId))throw Error('올바른 실행 ID가 필요합니다.');
  let table='panel_responses',conditions,kind=action;
  if(action==='batch'){
   if(!Number.isInteger(body.offset)||body.offset<0||body.offset%10||!Array.isArray(body.plan?.sampling?.selected_ids))throw Error('분석 구간을 확인하세요.');
   const ids=body.plan.sampling.selected_ids.slice(body.offset,body.offset+10);
   if(!ids.length||ids.some(id=>typeof id!=='string'||id.length>40))throw Error('분석 대상을 확인하세요.');
   conditions={type:'or',filters:ids.map(id=>filter('row_key',runId+':'+id))};
  }else if(action==='load_plan'){table='panel_runs';conditions={type:'and',filters:[filter('run_id',runId)]};}
  else if(action==='export'){conditions={type:'and',filters:[filter('run_id',runId)]};}
  else throw Error('지원하지 않는 조회 요청입니다.');
  let url=base+'/data-tables/'+tables[table]+'/rows?limit=250&filter='+encodeURIComponent(JSON.stringify(conditions));
  if(action==='export'&&body.cursor){if(typeof body.cursor!=='string'||body.cursor.length>1000)throw Error('잘못된 페이지 정보입니다.');url+='&cursor='+encodeURIComponent(body.cursor);}
  return {kind,lookup_url:url};
 }
 function cacheTasks(tasks,saved,C){
  const map=new Map();
  for(const record of saved||[]){
   if(typeof record.response_json!=='string')continue;
   let row;try{row=JSON.parse(record.response_json);}catch{continue;}
   if(!row.valid)continue;
   const existing=map.get(row.persona_id);if(existing&&JSON.stringify(existing.answer)!==JSON.stringify(row.answer))throw Error('중복된 저장 응답이 다릅니다. 저장 기록을 확인하세요.');
   map.set(row.persona_id,row);
  }
  return tasks.map(task=>{const cached=map.get(task.persona.persona_id);if(cached&&cached.model===task.config.model&&cached.source_uuid===task.persona.source_uuid&&!C.validatePanel(cached.answer,task).length)return {...task,stored_response:cached};return task;});
 }
 function writes(result,request){
  const r=result.payload;if(!r||result.status>=400)return [];
  const write=(table,key,data)=>({table,filter:{type:'and',filters:[filter('row_key',key)]},data:{row_key:key,...data},returnData:false});
  if(r.status==='planned'){
   const p=r.plan;return [write('panel_runs',p.run_id,{run_id:p.run_id,pool_version:p.sampling.pool_version,model:p.model,status:'planned',plan_json:JSON.stringify(p),expected_count:p.expected_count})];
  }
  if(r.status==='batch_complete'){const items=r.responses.map(row=>write('panel_responses',r.run_id+':'+row.persona_id,{run_id:r.run_id,persona_id:row.persona_id,source_uuid:row.source_uuid,model:row.model,valid:!!row.valid,response_json:JSON.stringify(row),error_kind:row.error_kind||'',attempts:row.attempt_log?.length||0}));if(request?.plan)items.push(write('panel_runs',r.run_id,{run_id:r.run_id,pool_version:request.plan.sampling.pool_version,model:request.plan.model,status:'running',plan_json:JSON.stringify(request.plan),expected_count:request.plan.expected_count}));return items;}
  if(Array.isArray(r.responses)&&r.run_id){
   const items=[write('panel_reports',r.run_id,{run_id:r.run_id,model:r.model,pool_version:r.panel_version,status:r.status,report_json:JSON.stringify(r),valid_count:r.stats.n_valid})];
   if(request?.plan)items.push(write('panel_runs',r.run_id,{run_id:r.run_id,pool_version:request.plan.sampling.pool_version,model:request.plan.model,status:r.status,plan_json:JSON.stringify(request.plan),expected_count:request.plan.expected_count}));
   return items;
  }
  return [];
 }
 return {lookup,cacheTasks,writes};
})();
