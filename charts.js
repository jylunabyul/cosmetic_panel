const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const colors = ['#278d78', '#19394f', '#6c9fae', '#a6cabd', '#d3a58b', '#8b8da6', '#c2cdd4'];
export const format = value => value == null ? '—' : Number(value).toLocaleString('ko-KR', { maximumFractionDigits: 2 });
export function chartSVG(result) {
  if (result.chart === 'table' || !result.summary.count) return '';
  const { series, metric_label, title } = result;
  const label = text => esc(String(text).slice(0, 18));
  let content = '';
  const width = 680, height = result.chart === 'pie' ? Math.max(360, series.length * 27 + 80) : 360;
  if (result.chart === 'pie') {
    const total = series.reduce((s, r) => s + (r.value || 0), 0);
    let angle = -Math.PI / 2;
    series.forEach((row, i) => {
      if (!row.value || !total) return;
      const next = angle + row.value / total * 2 * Math.PI;
      if (row.value === total) content += `<circle cx="220" cy="175" r="122" fill="${colors[i % colors.length]}"/>`;
      else content += `<path d="M220,175 L${220 + 122 * Math.cos(angle)},${175 + 122 * Math.sin(angle)} A122,122 0 ${next - angle > Math.PI ? 1 : 0},1 ${220 + 122 * Math.cos(next)},${175 + 122 * Math.sin(next)} Z" fill="${colors[i % colors.length]}"/>`;
      content += `<rect x="400" y="${45 + i * 27}" width="10" height="10" rx="2" fill="${colors[i % colors.length]}"/><text x="420" y="${55 + i * 27}" font-size="12">${label(row.label)} · ${format(row.value)}명 (${format(row.value / total * 100)}%)</text>`;
      angle = next;
    });
  } else if (result.chart === 'scatter') {
    const maxX = Math.max(1, ...result.points.map(p => p.x));
    content += '<path d="M70 25V290H650" fill="none" stroke="#dce5ea"/>';
    for (let score = 1; score <= 7; score++) content += `<text x="52" y="${294 - (score - 1) / 6 * 255}" font-size="11">${score}</text>`;
    result.points.forEach(p => content += `<circle cx="${70 + p.x / maxX * 565}" cy="${290 - (p.y - 1) / 6 * 255}" r="5" fill="#278d78" fill-opacity=".6"><title>${label(p.label)} · ${format(p.x)}원 · ${p.y}점</title></circle>`);
    content += `<text x="70" y="313" font-size="11">0원</text><text x="635" y="313" text-anchor="end" font-size="11">${format(maxX)}원</text><text x="340" y="343" text-anchor="middle" font-size="12">제안 가격 (원)</text><text x="70" y="17" font-size="11">구매의향 (1~7점)</text>`;
  } else {
    const max = result.metric === 'positive_rate' ? 100 : result.metric === 'mean_intent' ? 7 : Math.max(1, ...series.map(s => s.value || 0));
    const unit = result.metric === 'positive_rate' ? '%' : result.metric === 'median_price' ? '원' : result.metric === 'count' ? '명' : '점';
    const step = 565 / Math.max(1, series.length);
    const points = [];
    for (let i = 0; i <= 4; i++) { const y = 285 - i * 60; content += `<line x1="65" y1="${y}" x2="650" y2="${y}" stroke="#edf1f3"/><text x="55" y="${y + 4}" text-anchor="end" font-size="10">${format(max * i / 4)}</text>`; }
    series.forEach((row, i) => {
      const x = 75 + step * (i + .5), y = 285 - (row.value || 0) / max * 240;
      content += `<text x="${x}" y="310" text-anchor="middle" font-size="11">${label(row.label)}</text>`;
      if (row.value == null) { points.push(null); content += `<text x="${x}" y="275" text-anchor="middle" font-size="12">—</text>`; return; }
      if (result.chart === 'line') { points.push(`${x},${y}`); content += `<circle cx="${x}" cy="${y}" r="4" fill="#278d78"/>`; }
      else content += `<rect x="${x - step * .29}" y="${y}" width="${step * .58}" height="${285 - y}" rx="3" fill="${i % 2 ? '#6c9fae' : '#278d78'}"/>`;
      content += `<text x="${x}" y="${y - 9}" text-anchor="middle" font-size="11">${format(row.value)}</text>`;
    });
    if (result.chart === 'line') {
      const segments = [[]];
      for (const point of points) { if (point == null) segments.push([]); else segments.at(-1).push(point); }
      content += segments.filter(s => s.length).map(s => `<polyline points="${s.join(' ')}" fill="none" stroke="#278d78" stroke-width="2"/>`).join('');
    }
    content += `<text x="65" y="20" font-size="11">${esc(metric_label)} (${unit})</text>`;
  }
  const provenance = `${result.source === 'sample' ? 'SAMPLE' : 'IMPORTED'} · 유효 ${result.summary.count}명 · ${String(result.run_id).slice(0, 80)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="chart" role="img" aria-label="${esc(title)}" viewBox="0 0 ${width} ${height + 28}" style="font-family:sans-serif;fill:#69818f;background:white"><title>${esc(title)}</title>${content}<text x="65" y="${height + 17}" font-size="10" fill="#8d9ca4">${esc(provenance)}</text></svg>`;
}
