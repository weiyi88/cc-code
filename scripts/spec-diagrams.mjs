#!/usr/bin/env node
/**
 * cc-code spec-diagrams — 从规划文档机械生成 ER 图 / 接口文档站（零 LLM、零 npm 依赖、只读 active、不改任何规格）
 *
 * 用法: node spec-diagrams.mjs <project_root> [--out <目录>]
 *   读: <root>/.cc-code/active/data.md（interface 代码块）与 api.md（方法 路径 表）
 *   写: <out>/facts.json（缺省 <root>/.cc-code/.runtime/diagrams/）与 <out>/site/{er,api}.html
 *       复用 scripts/takeover-docs-build.mjs 与 templates/docs-site 渲染 ER / 接口两页，不重写页面；
 *       架构 / 时序 / UX 三页依赖源码依赖图，规格阶段没有数据，生成后删除，只留 er.html / api.html / index.html。
 *
 * 只做「确定的部分」：
 *   - ER：interface 名 = 表名；字段名 / 类型 / 主键（名为 id，或 *_id 且与表名同前缀不算）；
 *         外键 = 字段名 X_id 且存在表 X / Xs / Xes / Xies（保守，推不出就不画线，绝不猜）。
 *   - 接口：api.md 中表头含「方法」「路径」的表，每行一个接口，所属模块取最近的小节标题。
 * 不做（由 architect 写在 project.md 固定章节）：架构图、时序图。
 * 输出末行：DIAGRAMS tables=N edges=N endpoints=N modules=N（失败 DIAGRAMS_FAIL 原因，退出码 1）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const rootArg = argv.shift();
if (!rootArg) { console.error('DIAGRAMS_FAIL 缺少 project root'); process.exit(2); }
const root = path.resolve(rootArg);
const oi = argv.indexOf('--out');
const outDir = oi >= 0 ? path.resolve(argv[oi + 1]) : path.join(root, '.cc-code', '.runtime', 'diagrams');
const ACTIVE = path.join(root, '.cc-code', 'active');

function readStrict(fp) {
  if (!fs.existsSync(fp)) return null;
  const buf = fs.readFileSync(fp);
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { console.error(`DIAGRAMS_FAIL ${fp} 不是合法 UTF-8`); process.exit(1); }
  if (text.includes('\uFFFD')) { console.error(`DIAGRAMS_FAIL ${fp} 含 U+FFFD`); process.exit(1); }
  return text;
}

/* ---------- data.md → tables ---------- */

function splitTopLevel(body) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of body) {
    if ('{[('.includes(ch)) depth++;
    else if ('}])'.includes(ch)) depth--;
    if (ch === ';' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

function parseTables(md) {
  const tables = [];
  const codeBlocks = [...md.matchAll(/```[a-zA-Z]*\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const block of codeBlocks) {
    const re = /(?:export\s+)?interface\s+(\w+)\s*\{/g;
    let m;
    while ((m = re.exec(block))) {
      let i = re.lastIndex, depth = 1;
      while (i < block.length && depth > 0) {
        if (block[i] === '{') depth++;
        else if (block[i] === '}') depth--;
        i++;
      }
      const body = block.slice(re.lastIndex, i - 1);
      const columns = [];
      for (const f of splitTopLevel(body.replace(/\/\/.*$/gm, ''))) {
        const fm = f.match(/^(\w+)(\?)?\s*:\s*([\s\S]+)$/);
        if (!fm) continue;
        columns.push({ name: fm[1], type: fm[3].replace(/\s+/g, ' ').trim(), nullable: !!fm[2], pk: fm[1] === 'id' });
      }
      tables.push({ name: m[1], via: 'data.md', columns, foreignKeys: [] });
      re.lastIndex = i;
    }
  }
  return tables;
}

function linkForeignKeys(tables) {
  const names = new Set(tables.map((t) => t.name));
  let edges = 0;
  for (const t of tables) {
    for (const c of t.columns) {
      if (!c.name.endsWith('_id') || c.name === 'id') continue;
      const base = c.name.slice(0, -3);
      const cands = [base, `${base}s`, `${base}es`, base.endsWith('y') ? `${base.slice(0, -1)}ies` : null].filter(Boolean);
      const hit = cands.find((n) => names.has(n) && n !== t.name);
      if (hit) { t.foreignKeys.push({ col: c.name, table: hit }); c.ref = hit; edges++; }
    }
  }
  return edges;
}

/* ---------- api.md → endpoints ---------- */

const cellsOf = (ln) => { const p = ln.split('|'); p.shift(); p.pop(); return p.map((c) => c.trim()); };

function parseEndpoints(md) {
  const endpoints = [];
  const lines = md.split('\n');
  let section = '', header = null;
  for (const ln of lines) {
    const h = ln.match(/^#{2,4}\s+(.*)$/);
    if (h) { section = h[1].trim(); header = null; continue; }
    if (!/^\s*\|/.test(ln)) { header = null; continue; }
    const cs = cellsOf(ln);
    if (cs.some((c) => c === '方法') && cs.some((c) => c === '路径')) { header = cs; continue; }
    if (!header || cs.every((c) => /^:?-+:?$/.test(c))) continue;
    const get = (k) => cs[header.indexOf(k)] ?? '';
    const method = get('方法').replace(/`/g, '').toUpperCase();
    const p = get('路径').replace(/`/g, '');
    if (!/^(GET|POST|PUT|PATCH|DELETE)$/.test(method) || !p) continue;
    endpoints.push({
      method, path: p,
      summary: get('用途'),
      note: [get('鉴权') && `鉴权：${get('鉴权')}`, get('错误') && `错误：${get('错误')}`, get('断言') && `断言：${get('断言')}`].filter(Boolean).join('；'),
      sources: [{ file: 'api.md', module: section }],
      module: section,
    });
  }
  return endpoints;
}

/* ---------- main ---------- */

const dataMd = readStrict(path.join(ACTIVE, 'data.md'));
const apiMd = readStrict(path.join(ACTIVE, 'api.md'));
if (dataMd === null && apiMd === null) { console.error(`DIAGRAMS_FAIL 没有 data.md 与 api.md（${ACTIVE}）`); process.exit(1); }

const tables = dataMd ? parseTables(dataMd) : [];
const edges = linkForeignKeys(tables);
const endpoints = apiMd ? parseEndpoints(apiMd) : [];
const modules = new Set(endpoints.map((e) => e.module));

const facts = {
  meta: { projectName: path.basename(root), generatedFrom: 'spec-diagrams（data.md / api.md）', baseUrlGuess: 'http://127.0.0.1:3000' },
  tables, endpoints, pages: [], env: [],
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'facts.json'), JSON.stringify(facts, null, 2) + '\n');
fs.writeFileSync(path.join(outDir, 'graph.json'), JSON.stringify({ nodes: [], edges: [], tableRefs: {}, endpointFiles: {}, cycles: [] }) + '\n');

const site = path.join(outDir, 'site');
const r = spawnSync(process.execPath, [path.join(HERE, 'takeover-docs-build.mjs'), outDir, site], { encoding: 'utf8' });
if (r.status !== 0) { console.error(`DIAGRAMS_FAIL 文档站生成失败：${(r.stderr || r.stdout).trim().split('\n').pop()}`); process.exit(1); }

const KEEP = new Set(['er.html', 'api.html']);
for (const f of fs.readdirSync(site)) if (f.endsWith('.html') && !KEEP.has(f)) fs.rmSync(path.join(site, f));
const ux = path.join(site, 'ux');
if (fs.existsSync(ux)) fs.rmSync(ux, { recursive: true, force: true });

const nav = '<nav style="margin:12px 20px;font:14px system-ui"><a href="er.html">ER 图</a> · <a href="api.html">接口文档</a></nav>';
fs.writeFileSync(path.join(site, 'index.html'),
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${path.basename(root)} · 规格图</title></head><body>${nav}` +
  `<main style="margin:20px;font:15px/1.7 system-ui"><h1>规格图</h1>` +
  `<p>从 data.md 与 api.md 机械生成：${tables.length} 张表、${edges} 条外键、${endpoints.length} 个接口、${modules.size} 个模块。</p>` +
  `<p>架构图、时序图不在这里：它们需要判断「谁调谁、先后顺序」，由 architect 写在 project.md 的固定章节。</p></main></body></html>\n`);

console.log(`DIAGRAMS tables=${tables.length} edges=${edges} endpoints=${endpoints.length} modules=${modules.size} site=${path.relative(root, site)}`);
