const config = window.PANEL_CONFIG || { mode: 'node' };
export const pagesMode = config.mode === 'pages';
export const productionMode = pagesMode && config.production !== false;
let accessToken = '';
export const getChatURL = () => productionMode ? config.chatURL || '' : sessionStorage.getItem('panel-lab-chat-url') || config.chatURL || '';
export function setConnection(url, token) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('인증정보·쿼리 문자열 없는 HTTPS Webhook URL을 입력하세요.');
  if (productionMode && parsed.href !== new URL(config.chatURL).href) throw new Error('운영 분석 서버 주소를 변경할 수 없습니다.');
  if (!productionMode) sessionStorage.setItem('panel-lab-chat-url', parsed.href);
  accessToken = token.trim();
}
export async function backendJSON(url, options = {}) {
  if (pagesMode && ['/api/report-check', '/api/sample-report'].includes(url)) {
    const { PanelDomain, panel } = await import('./report-domain.js?v=2799965fcbdb');
    if (url === '/api/sample-report') return PanelDomain.demo({ product: '에어리 데일리 선크림', category: '선케어', price: 24000, target: '전체' }, panel, 'sample-pages');
    const report = PanelDomain.normalize(JSON.parse(options.body).report, panel, 'import');
    return { run_id: report.run_id, source: report.ui_source === 'demo' ? 'sample' : 'import', valid: report.stats.n_valid, excluded: report.responses.length - report.stats.n_valid, missing: (report.expected_count || report.responses.length) - report.responses.length, product: report.product.product };
  }
  let target = url;
  if (pagesMode) {
    target = getChatURL();
    if (!target) throw new Error('n8n Webhook 연결을 설정해주세요.');
    const headers = { 'Content-Type': 'application/json' };
    if (!productionMode && accessToken) headers['X-Panel-Token'] = accessToken;
    options = { ...options, method: 'POST', credentials: 'omit', headers, body: url === '/api/config' ? JSON.stringify({ action: 'status' }) : options.body };
  }
  const response = await fetch(target, { cache: 'no-store', credentials: 'same-origin', ...options });
  if ([401, 403].includes(response.status)) throw new Error('분석 서버가 요청을 거부했습니다. 서버 설정을 확인해주세요.');
  if (response.status === 404) throw new Error('분석 서비스가 활성화되지 않았습니다. 관리자에게 문의해주세요.');
  let body;
  try { body = await response.json(); } catch { throw new Error('n8n이 JSON을 반환하지 않았습니다. Production Webhook URL을 확인하세요.'); }
  if (!response.ok) throw new Error(body.message || `연결 실패 (${response.status}). n8n 활성화·CORS 설정을 확인하세요.`);
  return body;
}
