#!/usr/bin/env node
/**
 * cc-code takeover — 静态文档站生成器（零 LLM、零 npm 依赖、零第三方库）
 *
 * 用法: node takeover-docs-build.mjs <out_dir> <site_dir>
 * 读:   <out_dir>/facts.json  <out_dir>/graph.json  <out_dir>/ux/*.jpg（可选）
 * 产出: <site_dir>/{index,architecture,er,sequence,api,ux}.html + <site_dir>/ux/*.jpg
 *
 * 每个 html 自包含：CSS / JS / 数据全部内联，断网可用，file:// 双击可开（不 fetch 任何本地文件）。
 */
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] || '.');
const site = path.resolve(process.argv[3] || path.join(out, 'docs-site'));
const here = path.dirname(new URL(import.meta.url).pathname);
const tpl = path.join(here, '..', 'templates', 'docs-site');

const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } };
const facts = readJson(path.join(out, 'facts.json'), null);
if (!facts) { console.error(`DOCS_FAIL 缺少 ${path.join(out, 'facts.json')}`); process.exit(2); }
const graph = readJson(path.join(out, 'graph.json'), { nodes: [], edges: [], tableRefs: {}, endpointFiles: {}, cycles: [] });
const rd = (n) => fs.readFileSync(path.join(tpl, n), 'utf8');

const css = rd('base.css');
const baseJs = rd('base.js');

const data = { ...facts, graph };
data.meta = { ...(facts.meta || {}) };
if (!data.meta.baseUrlGuess) {
  const port = (facts.env || []).find((e) => /^(PORT|SERVER_PORT|APP_PORT)$/.test(e.name));
  const dv = port && port.default && /^\d+$/.test(String(port.default)) ? port.default : null;
  const fw = (facts.meta && facts.meta.frameworks) || [];
  const guess = dv || (fw.includes('fastapi') ? 8000 : fw.includes('flask') ? 5000 : fw.includes('next') ? 3000 : fw.includes('django') ? 8000 : fw.includes('spring') ? 8080 : fw.includes('gin') || fw.includes('echo') ? 8080 : 3000);
  data.meta.baseUrlGuess = `http://127.0.0.1:${guess}`;
}

const inlineJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/<\/script/gi, '<\\/script').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const pages = [
  ['index', '概览'], ['architecture', '架构图'], ['er', 'ER 图'], ['sequence', '时序图'], ['api', '接口文档'], ['ux', 'UX 截图墙'],
];

fs.mkdirSync(site, { recursive: true });
const written = [];
for (const [name, title] of pages) {
  const js = rd(`${name}.js`);
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · ${String((facts.meta && facts.meta.projectName) || '项目').replace(/[<&>]/g, '')}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 16 16%27%3E%3Crect width=%2716%27 height=%2716%27 rx=%273%27 fill=%27%232f6df6%27/%3E%3C/svg%3E">
<style>${css}</style></head>
<body><main id="root"></main>
<script>window.__DATA__=${inlineJson(data)};</script>
<script>${baseJs}</script>
<script>${js}</script>
</body></html>
`;
  fs.writeFileSync(path.join(site, `${name}.html`), html);
  written.push(`${name}.html=${(html.length / 1024).toFixed(0)}KB`);
}

const uxSrc = path.join(out, 'ux');
if (fs.existsSync(uxSrc) && fs.statSync(uxSrc).isDirectory()) {
  const uxDst = path.join(site, 'ux');
  fs.rmSync(uxDst, { recursive: true, force: true });
  fs.cpSync(uxSrc, uxDst, { recursive: true });
}
console.log(`DOCS site=${site} ${written.join(' ')}`);
