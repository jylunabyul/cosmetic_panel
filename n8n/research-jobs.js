// Pure job protocol. Embedded in n8n Code nodes; never evaluates client code.
const ResearchJobs = ((C) => {
  const sizes = [100, 500, 1000], batchSize = 50;
  const config = count => ({ model:'gemini-3.1-flash-lite',context_token_limit:128000,panel_max_completion_tokens:2048,analysis_max_completion_tokens:8192,smoke_test_count:50,sample_size:count,validation_source:'live' });
  function context(product, id, count) {
    if(!product?.product || JSON.stringify(product).length>16000)throw Error('제품 입력을 확인하세요.');
    const ctx=C.parseInput(JSON.stringify(product),config(count),id);
    if(!ctx.valid)throw Error(ctx.output);
    return ctx;
  }
  function replay(plan,pool) {
    if(plan?.model!==config(1000).model)throw Error('분석 모델이 변경되었습니다. 기존 응답은 보관하고 Gemini 3.1로 새 분석을 시작해주세요.');
    if(!plan || typeof plan.run_id!=='string' || plan.run_id.length>200 || !plan.run_id.startsWith('n8n-plan-') || !sizes.includes(plan.product?.sample_size))throw Error('분석 계획을 확인하세요.');
    if(plan.sampling?.seed!==plan.run_id || plan.sampling?.requested_count!==plan.product.sample_size || plan.sampling?.pool_version!==pool.panel_version)throw Error('추출 기록과 소비자 풀 버전이 다릅니다. 새 분석을 시작하세요.');
    const ctx=context(plan.product,plan.run_id,plan.product.sample_size);
    ctx.sampling=plan.sampling;
    if(typeof plan.started_at!=='string'||!Number.isFinite(Date.parse(plan.started_at)))throw Error('분석 시작 기록을 확인하세요.');
    ctx.started_at=plan.started_at;
    const tasks=C.tasks(ctx,pool);
    if(tasks.length!==plan.expected_count)throw Error('추출 인원이 일치하지 않습니다.');
    return tasks;
  }
  function pack(row) {
    return {model:row.config?.model||row.model,persona_id:row.persona.persona_id,source_uuid:row.persona.source_uuid,valid:!!row.valid,answer:row.valid?row.answer:null,error:row.last_error||null,error_kind:row.error_kind||null,usage:row.usage,attempt_log:row.attempt_log||[],delay_seconds:row.delay_seconds||0};
  }
  function compact(task) {
    const all=task.analysis_input.responses;
    const count=Math.min(40,all.length);
    task.analysis_input={...task.analysis_input,responses:Array.from({length:count},(_,i)=>{
      const row=all[Math.floor(i*all.length/count)];
      return {...row,profile:{age:row.profile.age,sex:row.profile.sex,region:row.profile.region}};
    }),n_total_valid:all.length,evidence_sample_count:count,evidence_note:'수치·판정은 전체 유효 응답으로 계산했습니다. 전략 서술의 근거는 일부 응답을 사용하며 전체 서술을 읽었다고 표현하지 마세요.'};
    task.strategy_evidence_count=count;
    return task;
  }
  function prepare(input,id,pool) {
    if(!input||typeof input!=='object'||JSON.stringify(input).length>5*1024*1024)throw Error('요청 형식 또는 크기를 확인하세요.');
    if(input.action==='status')return {kind:'response',ready:false,status:200,payload:{analysis_available:true,readiness:'workflow-reachable',max_sample_size:1000,sample_sizes:sizes,job_protocol:'client-batched-v1'}};
    if(input.action==='plan') {
      const count=input.product?.sample_size??1000;
      if(!sizes.includes(count))throw Error('평가 인원은 100명, 500명, 1,000명 중 선택하세요.');
      const ctx=context(input.product,'n8n-plan-'+id,count),tasks=C.tasks(ctx,pool);
      const plan={model:ctx.config.model,run_id:ctx.run_id,started_at:ctx.started_at,product:ctx.product,sampling:tasks[0].sampling,expected_count:tasks.length,batch_size:batchSize};
      return {kind:'response',ready:false,status:202,payload:{status:'planned',plan}};
    }
    if(input.action==='batch') {
      const tasks=replay(input.plan,pool),offset=input.offset;
      if(!Number.isInteger(offset)||offset<0||offset>=tasks.length||offset%batchSize)throw Error('분석 진행 위치를 확인하세요.');
      let selected=tasks.slice(offset,offset+batchSize);
      if(input.retry_ids!=null){
        if(!Array.isArray(input.retry_ids)||!input.retry_ids.length||new Set(input.retry_ids).size!==input.retry_ids.length||input.retry_ids.some(id=>!selected.some(t=>t.persona.persona_id===id)))throw Error('재시도 대상이 현재 분석 구간에 없습니다.');
        selected=selected.filter(t=>input.retry_ids.includes(t.persona.persona_id));
      }
      return {kind:'research',mode:'batch',offset,tasks:selected};
    }
    if(input.action==='finalize') {
      const tasks=replay(input.plan,pool),map=new Map(tasks.map(t=>[t.persona.persona_id,t])),seen=new Set();
      if(!Array.isArray(input.responses)||input.responses.length!==tasks.length)throw Error('모든 평가 구간이 끝난 뒤 리포트를 생성할 수 있습니다.');
      const rows=input.responses.map(row=>{
        const task=map.get(row?.persona_id);
        if(row.model&&row.model!==input.plan.model)throw Error('서로 다른 모델의 응답을 합칠 수 없습니다.');
        if(!task||seen.has(row.persona_id)||row.source_uuid!==task.persona.source_uuid)throw Error('중복되거나 일치하지 않는 소비자 응답입니다.');
        seen.add(row.persona_id);
        if(row.valid&&C.validatePanel(row.answer,task).length)throw Error('소비자 응답 형식을 확인하세요.');
        const usage=Object.fromEntries(['prompt_tokens','completion_tokens','total_tokens'].map(k=>[k,Number.isFinite(row.usage?.[k])&&row.usage[k]>=0?Math.min(row.usage[k],1e9):0]));
        const logs=Array.isArray(row.attempt_log)?row.attempt_log.slice(0,3).map((log,i)=>({attempt:i+1,status:Number(log.status)||0,elapsed_ms:Math.max(0,Number(log.elapsed_ms)||0),error:log.error?C.safeMessage(log.error):null})):[];
        return {run_id:task.run_id,persona:task.persona,valid:row.valid===true,answer:row.valid?row.answer:null,last_error:row.valid?null:C.safeMessage(row.error||'응답 누락'),error_kind:row.error_kind?C.safeMessage(row.error_kind):null,usage,attempt_log:logs};
      });
      return {kind:'completion',ready:rows.some(r=>r.valid),task:compact(C.aggregate(rows,tasks))};
    }
    // Keep existing <=50 requests compatible during frontend rollout.
    const count=input.product?.sample_size??50;
    if(!Number.isInteger(count)||count<1||count>50)throw Error('대규모 분석은 계획 생성 후 나누어 실행해주세요.');
    return {kind:'research',mode:'legacy',tasks:C.tasks(context(input.product,'n8n-'+id,count),pool)};
  }
  return {prepare,replay,pack,compact,batchSize};
})(Cosmetics);
