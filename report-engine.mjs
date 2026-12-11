import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Evaluate only the repository's bundled pure domain code, never user/model code.
const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
const panel = JSON.parse(scripts.find(s => s[1].includes('panel-data'))[2]);
const core = scripts.filter(s => !s[1].includes('panel-data')).map(s => s[2]).join('\n').split("'use strict';")[0];
const domain = vm.runInNewContext(core + '\n({ domain: PanelDomain, panel })', { panel }, { timeout: 2000 });

export const sampleReport = () => domain.domain.demo({
  product: '에어리 데일리 선크림', category: '선케어', price: 24000,
  volume: '50ml', features: '가벼운 데일리 선크림', target: '전체', copy: '', evidence: ''
}, panel, 'sample-chat');

export function validateReport(value) {
  const report = domain.domain.normalize(value, panel, 'import');
  const rows = report.ui_aggregate.rows.filter(r => r.valid).map(r => ({
    id: r.persona.persona_id,
    age_band: r.persona.selection.age_band + '대',
    sex: r.persona.source_profile.sex,
    region: r.persona.source_profile.region,
    intent: r.answer.intent,
    decision: r.answer.decision,
    fair_price: r.answer.fair_price_krw
  }));
  return {
    report: { product: report.product, sampling: report.sampling, expected_count: report.expected_count, panel_version: report.panel_version }, rows,
    source: report.ui_source === 'demo' ? 'sample' : 'import',
    run_id: report.run_id,
    excluded: report.responses.length - rows.length,
    missing: (report.expected_count || report.responses.length) - report.responses.length
  };
}
