import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
const pool = JSON.parse(scripts.find(s => s[1].includes('panel-data'))[2]);
const core = scripts.filter(s => !s[1].includes('panel-data')).map(s => s[2]).join('\n').split("'use strict';")[0];
const { C, D } = vm.runInNewContext(core + '\n({C:Cosmetics,D:PanelDomain})');
const context = (target = '전체', seed = 'test-seed', count = 50) => C.parseInput(JSON.stringify({ product: '테스트 선크림', category: '선케어', price: 24000, target }), { model: 'test', context_token_limit: 128000, sample_size: count }, seed);

test('pool contains 1,000 unique NVIDIA identities and no procedurally generated source profiles', () => {
  assert.equal(pool.panels.length, 1000);
  assert.equal(new Set(pool.panels.map(p => p.persona_id)).size, 1000);
  assert.equal(new Set(pool.panels.map(p => p.source_uuid)).size, 1000);
  assert.equal(pool.panels.filter(p => p.provenance.kind === 'nvidia_source').length, 1000);
  assert.equal(pool.panels.filter(p => p.provenance.kind === 'additional_synthetic').length, 0);
});
test('targeted sampling draws only matching candidates without replacement and replays with the same seed', () => {
  const ctx = context('20대 여성');
  const a = C.samplePanel(ctx, pool), b = C.samplePanel(ctx, pool);
  assert.equal(a.selected.length, 50);
  assert.equal(new Set(a.selected.map(p => p.persona_id)).size, 50);
  assert.ok(a.selected.every(p => p.source_profile.sex === '여자' && p.source_profile.age >= 20 && p.source_profile.age <= 29));
  assert.equal(JSON.stringify(a.sampling), JSON.stringify(b.sampling));
  const other = C.samplePanel(context('20대 여성', 'different-seed'), pool);
  assert.notEqual(JSON.stringify(a.sampling.selected_ids), JSON.stringify(other.sampling.selected_ids));
  assert.ok(a.sampling.eligible_count > 50);
});
test('small candidate groups are not padded, and invalid/empty targets never produce unrelated tasks', () => {
  const small = C.samplePanel(context('20세 여성 서울'), pool);
  assert.ok(small.selected.length > 0 && small.selected.length < 50);
  assert.equal(small.selected.length, small.sampling.eligible_count);
  assert.ok(small.selected.every(p => p.source_profile.age === 20 && p.source_profile.sex === '여자' && p.source_profile.region === '서울'));
  assert.throws(() => C.tasks(context('100세'), pool), /조건에 맞는 소비자/);
  assert.throws(() => C.tasks(context('20대 프리미엄 선호자'), pool), /완전히/);
  assert.throws(() => C.tasks(context('전체', 'test', 1001), pool), /정수/);
});
test('sampling record governs normalization, missing counts and tamper detection', () => {
  const report = D.demo({ product: '테스트 선크림', category: '선케어', price: 24000, target: '20대 여성', sample_size: 20 }, pool, 'sample-test');
  assert.equal(report.responses.length, 20);
  assert.equal(report.sampling.selected_count, 20);
  const normalized = D.normalize(report, pool);
  assert.equal(normalized.expected_count, 20);
  assert.equal(normalized.stats.n_valid, 20);
  const partial = JSON.parse(JSON.stringify(report));
  partial.responses.pop();
  assert.equal(D.normalize(partial, pool).missing_ids.length, 1);
  const forged = JSON.parse(JSON.stringify(report));
  forged.sampling.selected_ids.reverse();
  assert.throws(() => D.normalize(forged, pool), /추출 기록/);
});
test('legacy fixed-50 reports remain readable with original IDs/UUIDs', () => {
  const legacyPool = { ...pool, panels: pool.legacy_panels || pool.panels.slice(0, 50), panel_version: 'ko-cosmetics-50-v1' };
  const legacy = JSON.parse(JSON.stringify(D.demo({ product: '기존 제품', category: '선케어', price: 24000, target: '전체' }, legacyPool, 'legacy-test')));
  delete legacy.sampling;
  const normalized = D.normalize(legacy, pool);
  assert.equal(normalized.stats.n_valid, 50);
  assert.equal(normalized.panel_version, 'ko-cosmetics-50-v1');
  assert.equal(normalized.sampling, null);
});

test('category control exposes an etc option with an optional detail input', () => {
  assert.match(html, /data-category="기타"[^>]*>기타</);
  assert.match(html, /id="category-detail-field"[^>]*hidden/);
  assert.match(html, /id="category-detail"[^>]*maxlength="40"/);
});

test('etc category accepts any cosmetics type with an optional detail and keeps existing categories intact', () => {
  const parse = (category, extra = {}) => C.parseInput(JSON.stringify({ product: '테스트 제품', category, price: 24000, target: '전체', ...extra }), { model: 'test', context_token_limit: 128000, sample_size: 50 }, 'etc-seed');
  for (const category of ['스킨케어', '색조', '선케어', '기타']) {
    const parsed = parse(category);
    assert.equal(parsed.valid, true);
    assert.equal(parsed.product.category, category);
    assert.ok(parsed.product.category_question.length > 0);
    assert.ok(!('category_detail' in parsed.product));
  }
  assert.ok(parse('스킨케어').product.category_question.includes('보습'));
  assert.ok(parse('색조').product.category_question.includes('색상'));
  assert.ok(parse('선케어').product.category_question.includes('SPF/PA'));
  assert.ok(parse('기타').product.category_question.startsWith('사용 목적'));
  const bodyCare = parse('기타', { category_detail: '바디케어' });
  assert.equal(bodyCare.valid, true);
  assert.equal(bodyCare.product.category, '기타');
  assert.equal(bodyCare.product.category_detail, '바디케어');
  assert.equal(bodyCare.product.category_question, '바디케어 제품으로서 사용 목적·사용 편의·차별성·가격 대비 가치·신뢰와 필요한 정보를 평가하세요.');
  assert.equal(parse('기타', { category_detail: '립케어' }).product.category, '기타');
  assert.equal(parse('색조', { category_detail: '바디케어' }).product.category_detail, undefined);
  assert.equal(parse('기타', { category_detail: '가'.repeat(41) }).valid, false);
  const demo = D.demo({ product: '테스트 향수', category: '기타', category_detail: '향수', price: 39000, target: '전체', sample_size: 3 }, pool, 'etc-demo');
  assert.ok(demo.responses.every(r => r.answer.category_evaluation.includes('향수')));
});
