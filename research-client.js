const abortError = signal => signal?.reason || new DOMException('Aborted', 'AbortError');
const wait = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(abortError(signal));
  const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
  const abort = () => { clearTimeout(timer); reject(abortError(signal)); };
  signal?.addEventListener('abort', abort, { once: true });
});

export async function runResearchJob({ product, request, signal, progress = () => {}, store = () => {}, resume = null, onStoreError = () => {} }) {
  if (![100, 500, 1000].includes(product.sample_size)) throw Error('100명, 500명, 1,000명 중 선택해주세요.');
  const persist = job => { try { store(job); } catch { onStoreError(); } };
  const send = async body => {
    if (signal?.aborted) throw abortError(signal);
    const controller = new AbortController();
    const abort = () => controller.abort(abortError(signal));
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(() => controller.abort(new Error('현재 구간의 응답 시간이 초과됐습니다. 이어하기로 다시 시도할 수 있습니다.')), 180000);
    try { return await request(body, controller.signal); }
    finally { clearTimeout(timeout); signal?.removeEventListener('abort', abort); }
  };
  let job;
  if (resume) {
    if (resume.version !== 1 || JSON.stringify(resume.client_product) !== JSON.stringify(product)) throw Error('진행 기록의 제품 정보가 다릅니다.');
    if (resume.retry_not_before > Date.now()) throw Error(`요청 한도 대기 중입니다. 약 ${Math.ceil((resume.retry_not_before-Date.now())/1000)}초 후 이어서 분석해주세요.`);
    job = JSON.parse(JSON.stringify(resume));
  } else {
    progress({ title: '분석 대상을 추출하고 있습니다', description: '선택한 타깃 조건으로 소비자 풀에서 무작위 추출합니다.', percent: 2, completed: 0 });
    const result = await send({ action: 'plan', product });
    const plan = result.plan;
    if (!plan || ![10, 50].includes(plan.batch_size) || !Number.isInteger(plan.expected_count) || plan.expected_count < 1 || plan.expected_count > product.sample_size || plan.sampling?.selected_ids?.length !== plan.expected_count || new Set(plan.sampling.selected_ids).size !== plan.expected_count) throw Error('서버의 추출 계획을 확인해주세요.');
    job = { version: 1, client_product: product, plan, responses: [], next_offset: 0 };
    persist(job);
  }
  const { plan } = job, ids = plan.sampling.selected_ids;
  if (![10, 50].includes(plan.batch_size) || !Number.isInteger(job.next_offset) || job.next_offset < 0 || job.next_offset % plan.batch_size || job.next_offset > Math.ceil(plan.expected_count / plan.batch_size) * plan.batch_size) throw Error('진행 기록의 분석 위치를 확인해주세요.');
  const responses = new Map(job.responses.map(r => [r.persona_id, r]));
  if (responses.size !== job.responses.length || [...responses.keys()].some(id => !ids.includes(id))) throw Error('진행 기록에 잘못된 소비자 ID가 있습니다.');
  const save = offset => { job.responses = ids.filter(id => responses.has(id)).map(id => responses.get(id)); job.next_offset = offset; persist(job); };
  for (let offset = job.next_offset; offset < plan.expected_count; offset += plan.batch_size) {
    if (signal?.aborted) throw abortError(signal);
    const batchIds = ids.slice(offset, offset + plan.batch_size);
    let pending = batchIds.filter(id => !responses.get(id)?.valid);
    for (let attempt = 0; pending.length && attempt < 3; attempt++) {
      const valid = [...responses.values()].filter(r => r.valid).length;
      progress({ title: attempt ? '응답을 다시 확인하고 있습니다' : '소비자 반응을 모으고 있습니다', description: `평가 ${Math.min(offset, plan.expected_count)}/${plan.expected_count}명 · 유효 응답 ${valid}명`, percent: 5 + offset / plan.expected_count * 85, completed: offset, total: plan.expected_count, valid });
      const body = { action: 'batch', plan, offset };
      if (pending.length !== batchIds.length || attempt) body.retry_ids = pending;
      const result = await send(body);
      if (result.status !== 'batch_complete' || result.run_id !== plan.run_id || result.offset !== offset || !Array.isArray(result.responses) || result.responses.length !== pending.length || new Set(result.responses.map(r => r.persona_id)).size !== pending.length || result.responses.some(r => !pending.includes(r.persona_id))) throw Error('서버 응답이 현재 분석 구간과 일치하지 않습니다.');
      for (const row of result.responses) {
        const previous = responses.get(row.persona_id);
        const logs = [...(previous?.attempt_log || []), ...(row.attempt_log || [])].slice(-6).map((log, i) => ({ ...log, attempt: i + 1 }));
        const usage = Object.fromEntries(['prompt_tokens', 'completion_tokens', 'total_tokens'].map(k => [k, (previous?.usage?.[k] || 0) + (row.usage?.[k] || 0)]));
        responses.set(row.persona_id, { ...row, usage, attempt_log: logs });
      }
      const retryDelay = Math.max(2, result.retry_delay_seconds || 2);
      job.retry_not_before = result.responses.some(r => !r.valid && r.error_kind === 'rate_limit') ? Date.now() + retryDelay * 1000 : 0;
      save(offset);
      if (result.responses.every(r => !r.valid && ['authentication', 'authorization', 'invalid_request', 'not_found'].includes(r.error_kind))) throw Error('모델 연결 설정에 문제가 있습니다. 관리자에게 문의해주세요. 진행 기록은 유지됩니다.');
      pending = batchIds.filter(id => { const r = responses.get(id); return !r?.valid && ['rate_limit', 'connection', 'server', 'output_validation'].includes(r?.error_kind); });
      if (pending.length && attempt < 2) {
        if (retryDelay > 60) throw Error(`서버가 ${retryDelay}초 대기를 요청했습니다. 진행 기록을 유지했으니 대기 후 이어서 분석해주세요.`);
        await wait(retryDelay * 1000, signal);
      }
    }
    if (batchIds.some(id => responses.get(id)?.error_kind === 'rate_limit' && !responses.get(id)?.valid)) throw Error('Gemini 사용량 한도에 도달했습니다. 진행 기록은 유지됩니다. 한도 회복 후 이어서 분석해주세요.');
    if (batchIds.every(id => !responses.get(id)?.valid)) throw Error('현재 구간에서 유효 응답을 받지 못했습니다. 연결 상태를 확인한 뒤 이어서 분석해주세요.');
    save(offset + plan.batch_size);
    progress({ title: '소비자 반응을 모으고 있습니다', description: `평가 ${Math.min(offset + plan.batch_size, plan.expected_count)}/${plan.expected_count}명 · 유효 응답 ${[...responses.values()].filter(r => r.valid).length}명`, percent: 5 + Math.min(offset + plan.batch_size, plan.expected_count) / plan.expected_count * 85, completed: Math.min(offset + plan.batch_size, plan.expected_count), total: plan.expected_count });
  }
  progress({ title: '통계와 전략 리포트를 생성하고 있습니다', description: `${plan.expected_count}명의 응답을 집계합니다.`, percent: 94, completed: plan.expected_count, total: plan.expected_count });
  const result = await send({ action: 'finalize', plan, responses: ids.map(id => responses.get(id)) });
  if (result.run_id !== plan.run_id || result.expected_count !== plan.expected_count || !Array.isArray(result.responses) || result.responses.length !== plan.expected_count) throw Error('완료 리포트의 인원이 분석 계획과 다릅니다.');
  return result;
}
