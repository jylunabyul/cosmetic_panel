import { chartSVG, format } from './charts.js?v=e1b77e485782';
import { backendJSON, pagesMode, productionMode, getChatURL, setConnection } from './backend.js?v=e1b77e485782';

const $ = s => document.querySelector(s);
const state = { report: null, meta: null, questions: [], busy: false, available: false };
const node = (tag, text, className) => { const el = document.createElement(tag); if (text != null) el.textContent = text; if (className) el.className = className; return el; };
function error(message = '') { $('#error').textContent = message; $('#error').hidden = !message; }
async function json(url, options = {}) {
  return backendJSON(url, options);
}
const post = (url, body, signal) => json(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
function setBusy(value) {
  state.busy = value;
  $('#send').disabled = value || !state.available || !state.report;
  $('#question').disabled = value;
  for (const id of ['use-dashboard', 'upload-report', 'use-sample', 'clear-chat']) $('#' + id).disabled = value;
}
function resetMessages() { state.questions = []; $('#messages').replaceChildren(); }
async function loadReport(report) {
  const meta = await post('/api/report-check', { report });
  if (productionMode && meta.source === 'sample') throw new Error('운영 화면에서는 샘플을 분석하지 않습니다. 대시보드에서 실제 분석을 실행하거나 완료 결과를 불러오세요.');
  state.report = report; state.meta = meta; resetMessages();
  $('#source-badge').textContent = meta.source === 'sample' ? 'SAMPLE' : 'IMPORTED';
  $('#source-badge').classList.toggle('live', meta.source !== 'sample');
  $('#product-title').textContent = meta.product;
  $('#source-meta').textContent = `유효 ${meta.valid}명 · 제외 ${meta.excluded}명 · 누락 ${meta.missing}명 · ${meta.run_id}`;
  message('assistant', meta.source === 'sample' ? '샘플 리포트를 선택했습니다. 실제 조사 결과가 아닌 예시 응답으로 분석합니다.' : '리포트를 불러왔습니다. 이 결과의 수치를 기준으로 질문해주세요.');
  const suggestions = node('div', null, 'suggestions');
  for (const question of ['연령별 평균 구매의향을 막대그래프로 보여줘', '성별 긍정 비율을 비교해줘', '구매의향 점수별 인원을 원그래프로 보여줘', '제안 가격과 구매의향을 산점도로 보여줘']) {
    const button = node('button', question); button.dataset.question = question; suggestions.append(button);
  }
  $('#messages').append(suggestions); setBusy(false); error();
}
function message(role, text) {
  const article = node('article', null, 'message ' + role);
  article.append(node('div', role === 'user' ? 'YOU' : 'PANEL LAB', 'message-label'));
  const bubble = node('div', text, 'bubble'); article.append(bubble); $('#messages').append(article); return bubble;
}
function table(result) {
  const wrap = node('div', null, 'table-scroll'), t = node('table'), head = node('thead'), row = node('tr');
  const headers = result.chart === 'scatter' ? ['패널', '제안 가격 (원)', '구매의향 (점)'] : [result.dimension_label, '유효 응답', result.metric_label, '가격 유효 응답'];
  for (const label of headers) { const th = node('th', label); th.scope = 'col'; row.append(th); } head.append(row); t.append(head);
  const body = node('tbody');
  const rows = result.chart === 'scatter' ? result.points.map(p => [p.label, format(p.x), format(p.y)]) : result.series.map(r => [r.label, format(r.count), format(r.value), format(r.price_n)]);
  for (const values of rows) { const tr = node('tr'); for (const v of values) tr.append(node('td', v)); body.append(tr); } t.append(body); wrap.append(t); return wrap;
}
function download(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type })); const a = node('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function renderResult(result, bubble) {
  if (!result.supported) { bubble.textContent = result.message; return; }
  bubble.textContent = '';
  const card = node('section', null, 'result-card');
  card.append(node('h3', result.title), node('p', `${result.source === 'sample' ? 'SAMPLE · ' : '불러온 리포트 · '}유효 ${result.summary.count}명 · 제외 ${result.excluded}명 · 누락 ${result.missing}명`, 'result-meta'));
  if (result.sampling) card.append(node('p', `소비자 풀 ${result.sampling.pool_size.toLocaleString()}명 · 조건 일치 ${result.sampling.eligible_count}명 중 ${result.sampling.selected_count}명 무작위 추출`, 'filter-note'));
  const filterText = Object.entries(result.filters).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${({ age_band: '연령', sex: '성별', region: '지역', min_intent: '최소 구매의향', max_intent: '최대 구매의향' })[k]}: ${v}`).join(' · ');
  if (filterText) card.append(node('p', filterText, 'filter-note'));
  const stats = node('div', null, 'stat-grid');
  for (const [label, value] of [['평균 구매의향 / 7', format(result.summary.mean_intent)], ['긍정 비율 · 5~7점', format(result.summary.positive_rate) + (result.summary.positive_rate == null ? '' : '%')], ['제안 가격 중앙값', format(result.summary.median_price) + (result.summary.median_price == null ? '' : '원')]]) { const stat = node('div', null, 'stat'); stat.append(node('small', label), node('strong', value)); stats.append(stat); } card.append(stats);
  if (result.summary.count) {
    const svg = chartSVG(result);
    // The renderer escapes all labels and emits only fixed SVG primitives, never model code.
    if (svg) { const graph = node('div'); graph.innerHTML = svg; card.append(graph); }
    card.append(node('p', result.chart === 'scatter' ? '산점도는 상관관계를 시각화하며 인과관계를 입증하지 않습니다.' : `집단별 ${result.metric_label} · 긍정 비율은 각 집단의 유효 응답을 분모로 계산합니다.`, 'chart-description'));
    if (result.chart === 'table') card.append(table(result));
    else { const detail = node('details'); detail.append(node('summary', '수치 표 보기'), table(result)); card.append(detail); }
    const exports = node('div', null, 'exports');
    const csvButton = node('button', 'CSV 저장');
    csvButton.addEventListener('click', () => {
      const rows = result.chart === 'scatter' ? [['패널', '제안 가격', '구매의향'], ...result.points.map(p => [p.label, p.x, p.y])] : [[result.dimension_label, '유효 응답', result.metric_label, '가격 유효 응답'], ...result.series.map(r => [r.label, r.count, r.value, r.price_n])];
      const cell = x => '"' + String(x ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""') + '"';
      const annotated = rows.map((r, i) => i === 0 ? [...r, '출처', '실행 ID', '필터'] : [...r, result.source === 'sample' ? 'SAMPLE' : 'IMPORTED', result.run_id, filterText || '전체']);
      download('\uFEFF' + annotated.map(r => r.map(cell).join(',')).join('\r\n'), `panel-statistics-${result.source}.csv`, 'text/csv;charset=utf-8');
    }); exports.append(csvButton);
    if (svg) { const button = node('button', '그래프 SVG 저장'); button.addEventListener('click', () => download(svg, `panel-chart-${result.source}.svg`, 'image/svg+xml')); exports.append(button); }
    card.append(exports);
  } else card.append(node('p', '선택한 조건에 맞는 유효 응답이 없습니다.', 'empty-result'));
  const notes = node('ul', null, 'notes');
  for (const note of [...result.notes, '표준편차는 표본 표준편차입니다. 가격이 없는 응답은 가격 통계에서 제외합니다.']) notes.append(node('li', note));
  card.append(notes); bubble.append(card);
}
$('#chat-form').addEventListener('submit', async event => {
  event.preventDefault(); const question = $('#question').value.trim();
  if (state.busy || !question) return;
  if (!state.report) return error('분석할 리포트를 먼저 선택해주세요.');
  error(); setBusy(true); message('user', question); $('#question').value = '';
  const bubble = message('assistant', '리포트에서 분석 조건을 구성하고 있습니다…');
  try { const result = await post('/api/report-chat', { question, report: state.report, history: state.questions }, AbortSignal.timeout(55000)); renderResult(result, bubble); state.questions.push(question); }
  catch (e) { bubble.textContent = '답변을 완료하지 못했습니다.'; error(e.name === 'TimeoutError' ? '응답 시간이 초과됐습니다. 다시 시도해주세요.' : e.message); $('#question').value = question; }
  finally { setBusy(false); bubble.scrollIntoView({ behavior: 'smooth', block: 'start' }); $('#question').focus({ preventScroll: true }); }
});
$('#messages').addEventListener('click', event => { const button = event.target.closest('[data-question]'); if (!button || state.busy) return; $('#question').value = button.dataset.question; $('#question').focus(); });
$('#question').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('#chat-form').requestSubmit(); } });
$('#clear-chat').addEventListener('click', () => { if (state.busy) return; resetMessages(); message('assistant', '대화를 지웠습니다. 같은 리포트로 새 질문을 입력하세요.'); error(); });
$('#upload-report').addEventListener('click', () => $('#report-file').click());
$('#report-file').addEventListener('change', async () => {
  const file = $('#report-file').files[0]; if (!file) return;
  setBusy(true);
  try { if (file.size > 5*1024*1024) throw new Error('5MB 이하의 완료 결과 JSON을 선택해주세요.'); await loadReport(JSON.parse(await file.text())); }
  catch (e) { error(e instanceof SyntaxError ? 'JSON 파일 형식을 확인해주세요.' : e.message); }
  finally { $('#report-file').value = ''; setBusy(false); }
});
$('#use-dashboard').addEventListener('click', async () => {
  setBusy(true);
  try { const saved = sessionStorage.getItem('panel-lab-report'); if (!saved) throw new Error('이 탭의 대시보드에서 결과를 생성하거나 JSON을 불러온 뒤 이동해주세요.'); await loadReport(JSON.parse(saved)); } catch (e) { error(e.message); } finally { setBusy(false); }
});
$('#use-sample').addEventListener('click', async () => { setBusy(true); try { await loadReport(await json('/api/sample-report')); } catch (e) { error(e.message); } finally { setBusy(false); } });
setBusy(false);
if (pagesMode) {
  $('#backend-settings').hidden = false;
  $('#backend-url').value = getChatURL();
  $('#backend-form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      setConnection($('#backend-url').value.trim(), $('#backend-token').value);
      const config = await json('/api/config');
      state.available = config.chat_available === true;
      $('#connection-status').textContent = state.available ? 'n8n 연결됨 · 리포트 기반 통계' : 'n8n의 Gemini 설정을 확인해주세요.';
      error();
    } catch (e) { state.available = false; error(e.message); }
    finally { setBusy(false); }
  });
}
if (productionMode) {
  $('#use-sample').hidden = true;
  $('#backend-url').hidden = true;
  document.querySelector('label[for="backend-url"]').hidden = true;
  document.querySelector('label[for="backend-token"]').textContent = '분석 접속 코드';
  $('#backend-settings summary').textContent = '분석 서버 연결';
  $('#connection-status').textContent = '분석 접속 코드를 연결해주세요.';
} else {
  try { const config = await json('/api/config'); state.available = config.chat_available; $('#connection-status').textContent = state.available ? 'Gemini 설정됨 · 리포트 기반 통계' : '서버에 GEMINI_API 설정이 필요합니다.'; } catch { $('#connection-status').textContent = '분석 서버 연결을 확인해주세요.'; }
}
try { const saved = sessionStorage.getItem('panel-lab-report'); if (saved) {const report=JSON.parse(saved);if(!productionMode||report.validation_source!=='mock')await loadReport(report);} } catch { error('저장된 리포트를 불러오지 못했습니다. JSON을 다시 선택해주세요.'); }
setBusy(false);
