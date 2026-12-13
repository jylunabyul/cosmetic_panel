import { readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises';
import { sampleReport } from '../report-engine.mjs';
import { createHash } from 'node:crypto';

const out = new URL('../dist/pages/', import.meta.url);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const read = file => readFile(new URL('../public/' + file, import.meta.url), 'utf8');
const dashboard = await read('index.html');
const assetSources = await Promise.all(['chat.html', 'chat.js', 'chat.css', 'charts.js', 'backend.js', 'research-client.js'].map(read));
const buildVersion = createHash('sha256').update(dashboard + assetSources.join('\n') + await readFile(new URL(import.meta.url), 'utf8')).digest('hex').slice(0, 12);
const scripts = [...dashboard.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
const panel = scripts.find(s => s[1].includes('panel-data'))[2];
const core = scripts.filter(s => !s[1].includes('panel-data')).map(s => s[2]).join('\n').split("'use strict';")[0];
await writeFile(new URL('report-domain.js', out), `const panel=${panel};\n${core}\nexport { panel, Cosmetics, PanelDomain };\n`);
const base = 'https://n8n-production-3e2d1.up.railway.app/webhook/';
const endpointStem = JSON.parse(panel).source === 'nvidia/Nemotron-Personas-Korea' ? 'panel-lab-v3' : 'panel-lab';
const config = { mode: 'pages', chatURL: base + endpointStem + '-report', analysisURL: base + endpointStem + '-runs', production: true, model: 'gemini-3.1-flash-lite', poolVersion: JSON.parse(panel).panel_version, buildVersion };
// Production uses public n8n Webhooks; all model credentials stay server-side.
await writeFile(new URL('runtime-config.js', out), 'window.PANEL_CONFIG = ' + JSON.stringify(config) + ';\n');
const relative = s => s.replaceAll('href="/dashboard"', 'href="./index.html"').replaceAll('href="/chat"', 'href="./chat.html"').replaceAll('href="/chat.css"', 'href="./chat.css"').replaceAll('src="/chat.js"', 'src="./chat.js"').replaceAll("from '/charts.js'", "from './charts.js'");
let index = relative(dashboard).replace('</head>', '<script src="./runtime-config.js"></script></head>');
index = index.replace('id="server-url" type="text"', 'id="server-url" type="url"');
index = index.replace('placeholder="/api/panel-runs"', `placeholder="${base}${endpointStem}-runs"`);
index = index.replace("new URL(value||'/api/panel-runs',location.origin)", 'new URL(value)');
index = index.replace("if(!['https:','http:'].includes(url.protocol)", "if(url.protocol!=='https:'");
index = index.replace(/fetch\('\/api\/config',[\s\S]*?\.catch\(\(\)=>\{\}\);/, "// Static Pages: no Node API or server-side configuration fetch.\n");
await writeFile(new URL('index.html', out), index);
await writeFile(new URL('chat.html', out), relative(await read('chat.html')));
await writeFile(new URL('chat.js', out), relative(await read('chat.js')));
for (const file of ['chat.css', 'charts.js', 'backend.js', 'research-client.js']) await copyFile(new URL('../public/' + file, import.meta.url), new URL(file, out));
await writeFile(new URL('sample-report.json', out), JSON.stringify(sampleReport()));
await writeFile(new URL('.nojekyll', out), '');
// Keep cached prototype JS/config from mixing with a new production HTML page.
for (const file of ['index.html', 'chat.html', 'chat.js', 'backend.js']) {
  let text = await readFile(new URL(file, out), 'utf8');
  for (const asset of ['runtime-config.js', 'chat.css', 'chat.js', 'charts.js', 'backend.js', 'research-client.js', 'report-domain.js']) {
    for (const quote of ['"', "'"]) text = text.replaceAll('./' + asset + quote, './' + asset + '?v=' + buildVersion + quote);
  }
  await writeFile(new URL(file, out), text);
}
console.log('Built static GitHub Pages assets in dist/pages (no keys, no Node server required).');
