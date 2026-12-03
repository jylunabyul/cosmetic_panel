import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const equal = (a, b) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function createApp(env = process.env) {
  const webhook = env.N8N_WEBHOOK_URL ? new URL(env.N8N_WEBHOOK_URL) : null;
  if (webhook && (webhook.protocol !== 'https:' || webhook.username || webhook.password)) {
    throw new Error('N8N_WEBHOOK_URL must be an HTTPS URL without credentials.');
  }
  if (env.NODE_ENV === 'production' && !env.APP_PASSWORD) {
    throw new Error('APP_PASSWORD is required in production.');
  }
  const auth = 'Basic ' + Buffer.from(`${env.APP_USERNAME || 'panel'}:${env.APP_PASSWORD}`).toString('base64');
  const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };
  return http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    const path = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && path === '/healthz') return json(res, 200, { status: 'ok' });
    if (env.APP_PASSWORD && !equal(req.headers.authorization || '', auth)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Panel Lab", charset="UTF-8"');
      return json(res, 401, { message: '로그인이 필요합니다.' });
    }
    try {
      if (req.method === 'GET' && path === '/api/config') {
        return json(res, 200, { analysis_available: Boolean(webhook) });
      }
      if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.end(await readFile(new URL('./public/index.html', import.meta.url)));
      }
      if (path !== '/api/panel-runs') return json(res, 404, { message: 'Not found' });
      if (req.method !== 'POST') return json(res, 405, { message: 'Method not allowed' });
      if (req.headers.origin && req.headers.origin !== `https://${req.headers.host}` && req.headers.origin !== `http://${req.headers.host}`) {
        return json(res, 403, { message: '허용되지 않은 요청입니다.' });
      }
      if (!webhook) return json(res, 503, { message: '분석 서버가 아직 설정되지 않았습니다.' });
      if (!req.headers['content-type']?.startsWith('application/json')) return json(res, 415, { message: 'JSON 요청이 필요합니다.' });
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 32768) { json(res, 413, { message: '요청 크기를 줄여주세요.' }); return; }
        chunks.push(chunk);
      }
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(res, 400, { message: 'JSON 형식을 확인하세요.' }); }
      if (!input?.product || typeof input.product.product !== 'string' || !input.product.product.trim()) {
        return json(res, 400, { message: '제품 설명이 필요합니다.' });
      }
      const headers = { 'Content-Type': 'application/json' };
      if (env.N8N_WEBHOOK_TOKEN) headers['X-Panel-Token'] = env.N8N_WEBHOOK_TOKEN;
      const upstream = await fetch(webhook, {
        method: 'POST', headers, body: JSON.stringify(input), redirect: 'error',
        signal: AbortSignal.timeout(590000)
      });
      if (!upstream.ok) return json(res, 502, { message: '분석 서버 실행에 실패했습니다. n8n 실행 기록을 확인하세요.' });
      const reader = upstream.body.getReader();
      let output = '', length = 0;
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > 5 * 1024 * 1024) { await reader.cancel(); throw new Error('Response too large'); }
        output += decoder.decode(value, { stream: true });
      }
      output += decoder.decode();
      const data = JSON.parse(output);
      if (!Array.isArray(data.responses) && !Array.isArray(data.result?.responses)) {
        return json(res, 502, { message: 'n8n 응답 형식이 맞지 않습니다. 완료 결과 JSON이 필요합니다.' });
      }
      return json(res, 200, data);
    } catch {
      return json(res, 502, { message: '분석 서버 연결을 확인하세요.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createApp();
  server.requestTimeout = 600000;
  server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('Panel Lab server started'));
}
