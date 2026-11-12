#!/usr/bin/env node
/**
 * cc-code spec-index — 从 active/modules 与 active/pages 机械生成 active/INDEX.md（零 LLM、零依赖）
 *
 * 用法: node spec-index.mjs <project_root>
 *
 * 扫描:
 *   .cc-code/active/modules/<模块码>-<功能>/
 *   .cc-code/active/pages/<页码>-<页面名>/
 * 产物:
 *   .cc-code/active/INDEX.md（derived，每次整份覆盖；不删任何源文件）
 * 依赖/状态优先取 global/prd.md 模块清单表，取不到依赖再读 contract.md 的 `> 依赖模块：` 行。
 * 输出: `INDEX=<路径> modules=N pages=M`；用法或环境错误退出 2。
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.length !== 1 || args[0].startsWith('--')) usageFail('用法: node spec-index.mjs <project_root>');
const root = path.resolve(args[0]);
const ACTIVE = path.join(root, '.cc-code', 'active');
if (!fs.existsSync(ACTIVE)) usageFail(`不是 cc-code 项目（没有 ${ACTIVE}）`);

function usageFail(msg) {
  console.error(`USAGE-ERROR ${msg}`);
  process.exit(2);
}

const readText = (fp) => {
  try { return fs.readFileSync(fp, 'utf8'); } catch { return ''; }
};

const listDirs = (dir) => {
  if (!fs.existsSync(dir)) return [];
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  } catch { return []; }
};

function splitDirName(name) {
  const m = name.match(/^([A-Za-z0-9]+)[-‐—](.+)$/);
  if (m) return { code: m[1], label: m[2].trim() };
  return { code: name, label: name };
}

function cells(line) {
  const parts = line.split('|');
  parts.shift();
  parts.pop();
  return parts.map((c) => c.trim());
}
const isSep = (cs) => cs.length > 0 && cs.every((c) => /^:?-+:?$/.test(c));

function tablesOf(text) {
  const out = [];
  let cur = null;
  for (const ln of text.split('\n')) {
    if (/^\s*\|/.test(ln)) {
      if (!cur) cur = [];
      cur.push(ln);
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out.map((rows) => ({
    header: cells(rows[0]),
    rows: rows.slice(1).map(cells),
  }));
}

function cleanCell(v) {
  const s = String(v ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
  return s || '—';
}

function metaValue(text, label) {
  const re = new RegExp(`^\\s*>\\s*${label}\\s*[：:]\\s*(.*)$`);
  for (const ln of text.split('\n')) {
    const m = ln.match(re);
    if (m) return m[1].trim();
  }
  return null;
}

function topMetaValue(text, label) {
  const re = new RegExp(`^\\s*>\\s*${label}\\s*[：:]\\s*(.*)$`);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length && i < 40; i++) {
    if (/^##\s/.test(lines[i])) break;
    const m = lines[i].match(re);
    if (m) return m[1].trim();
  }
  return null;
}

const codeList = (v) => {
  if (!v) return [];
  return [...new Set(v.split(/[,，、/\s]+/).map((s) => s.trim()).filter((s) => s && s !== '—' && s !== '-' && s !== '无'))];
};

const API_RE = /\/api\/[A-Za-z0-9_{}$.,:/\\-]*/g;

function apiRefs(text) {
  const out = new Set();
  for (const m of text.matchAll(API_RE)) {
    const cleaned = m[0].replace(/[.,;:)\]}"'。，；：）】]+$/, '');
    if (cleaned.length > '/api/'.length) out.add(cleaned);
  }
  return [...out].sort();
}

const globalText = readText(path.join(ACTIVE, 'global', 'prd.md'));
const moduleTable = new Map();
const normHeader = (h) => String(h).replace(/[*`]/g, '').trim();
for (const t of tablesOf(globalText)) {
  const codeIdx = t.header.findIndex((h) => normHeader(h) === '模块码');
  if (codeIdx < 0) continue;
  const depIdx = t.header.findIndex((h) => normHeader(h).includes('依赖'));
  const stIdx = t.header.findIndex((h) => normHeader(h).includes('状态'));
  for (const r of t.rows) {
    if (isSep(r) || !r[codeIdx]) continue;
    const code = r[codeIdx].replace(/\*/g, '').replace(/`/g, '').trim();
    if (!code || code === '模块码') continue;
    moduleTable.set(code, {
      deps: depIdx >= 0 ? (r[depIdx] || '').trim() : '',
      status: stIdx >= 0 ? (r[stIdx] || '').trim() : '',
    });
  }
  break;
}

const moduleRows = [];
for (const name of listDirs(path.join(ACTIVE, 'modules'))) {
  const { code, label } = splitDirName(name);
  const dirText = readText(path.join(ACTIVE, 'modules', name, 'contract.md'));
  const prdText = readText(path.join(ACTIVE, 'modules', name, 'prd.md'));
  const meta = moduleTable.get(code) || {};
  const deps = meta.deps || metaValue(dirText, '依赖模块') || '—';
  const status = meta.status || '—';
  const ids = new Set();
  const re = new RegExp(`A-${escapeRe(code)}-(\\d+)`, 'g');
  for (const m of prdText.matchAll(re)) ids.add(m[1]);
  moduleRows.push({
    code,
    label,
    dir: `modules/${name}`,
    deps: cleanCell(deps),
    status: cleanCell(status),
    asserts: ids.size,
  });
}

const pageRows = [];
for (const name of listDirs(path.join(ACTIVE, 'pages'))) {
  const { code, label } = splitDirName(name);
  const uxFp = path.join(ACTIVE, 'pages', name, 'ux.md');
  const uxText = fs.existsSync(uxFp) ? readText(uxFp) : '';
  const declared = topMetaValue(uxText, '所属模块');
  const mods = codeList(declared);
  const refs = apiRefs(uxText);
  pageRows.push({
    code,
    label,
    dir: `pages/${name}`,
    modules: mods.length ? mods.join(', ') : '未声明',
    apis: refs.length ? refs.join(', ') : '—',
  });
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const md = [];
md.push('<!-- derived:true | 由 scripts/spec-index.mjs 生成，请勿手改 -->');
md.push('');
md.push('# active 规格索引 (INDEX.md)');
md.push('');
md.push('> 唯一入口。断言分布在各模块 prd.md，不设主表。');
md.push('');
md.push('## 模块表');
md.push('');
md.push('| 模块码 | 功能 | 目录 | 依赖 | 状态 | 断言数 |');
md.push('| :-- | :-- | :-- | :-- | :-- | :-- |');
for (const r of moduleRows) {
  md.push(`| ${cleanCell(r.code)} | ${cleanCell(r.label)} | ${cleanCell(r.dir)} | ${r.deps} | ${r.status} | ${r.asserts} |`);
}
if (!moduleRows.length) md.push('| — | — | — | — | — | 0 |');
md.push('');
md.push('## 页面表');
md.push('');
md.push('| 页码 | 页面 | 目录 | 所属模块 | 引用接口 |');
md.push('| :-- | :-- | :-- | :-- | :-- |');
for (const r of pageRows) {
  md.push(`| ${cleanCell(r.code)} | ${cleanCell(r.label)} | ${cleanCell(r.dir)} | ${cleanCell(r.modules)} | ${cleanCell(r.apis)} |`);
}
if (!pageRows.length) md.push('| — | — | — | — | — |');
md.push('');

const outPath = path.join(ACTIVE, 'INDEX.md');
fs.writeFileSync(outPath, md.join('\n'), 'utf8');
console.log(`INDEX=${outPath} modules=${moduleRows.length} pages=${pageRows.length}`);