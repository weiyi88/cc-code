#!/usr/bin/env node
/**
 * cc-code spec-check — active 分目录规格的合一 lint（零 LLM、零依赖、只读）
 *
 * 用法: node spec-check.mjs <project_root>
 *
 * 检查项（逐项一行，末行汇总）:
 *   1 编号唯一     A-<模块码>-n / U-<页码>.<序号>.<态> 不得重复；退役编号不得重现
 *   2 断言归属     断言前缀/页码必须等于所在目录码
 *   3 依赖引用     contract.md / prd.md 引用的模块码必须存在
 *   4 追溯链       页面所属模块存在；页面接口能在对应 api.md 找到；api 字段能在 data.md 找到
 *   5 断言可测性   断言不得含模糊词；数值类断言必须有阈值数字
 *   6 契约卡       modules/<码>/contract.md 及其三行元数据
 *   7 页面元数据   pages/<页>/ux.md 顶部必须有 `> 所属模块：`
 *
 * 输出: `CHECK <项> <ok|fail> <说明>`；末行 `SPECCHECK=ok|fail items=N failed=M`。
 * 退出码 0 ok / 1 fail / 2 用法或环境错误。
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.length !== 1 || args[0].startsWith('--')) usageFail('用法: node spec-check.mjs <project_root>');
const root = path.resolve(args[0]);
const ACTIVE = path.join(root, '.cc-code', 'active');
if (!fs.existsSync(ACTIVE)) usageFail(`不是 cc-code 项目（没有 ${ACTIVE}）`);

function usageFail(msg) {
  console.error(`USAGE-ERROR ${msg}`);
  process.exit(2);
}

const MODULES_DIR = path.join(ACTIVE, 'modules');
const PAGES_DIR = path.join(ACTIVE, 'pages');
const hasModules = fs.existsSync(MODULES_DIR);
const hasPages = fs.existsSync(PAGES_DIR);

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

function walkMd(dir) {
  const out = [];
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const fp = path.join(d, e.name);
      if (e.isDirectory()) walk(fp);
      else if (e.isFile() && e.name.endsWith('.md')) out.push(fp);
    }
  };
  walk(dir);
  return out.sort();
}

const moduleDirs = listDirs(MODULES_DIR).map((name) => ({ name, ...splitDirName(name), dir: path.join(MODULES_DIR, name) }));
const pageDirs = listDirs(PAGES_DIR).map((name) => ({ name, ...splitDirName(name), dir: path.join(PAGES_DIR, name) }));
const moduleCodes = new Set(moduleDirs.map((d) => d.code));
const pageCodes = new Set(pageDirs.map((d) => d.code));
const moduleByCode = new Map(moduleDirs.map((d) => [d.code, d]));

function structureProblem() {
  const missing = [];
  if (!hasModules) missing.push('modules/ 目录不存在');
  if (!hasPages) missing.push('pages/ 目录不存在');
  if (!missing.length) return null;
  return `${missing.join('；')}（存量单文件结构，尚未迁移到分目录）`;
}

function fmt(problems, limit = 8) {
  const shown = problems.slice(0, limit);
  const more = problems.length > limit ? ` …另 ${problems.length - limit} 处` : '';
  return shown.join('; ') + more;
}

function linesOf(file) {
  return readText(file).split('\n');
}

const A_RE = /A-([A-Za-z0-9]+)-(\d+)/g;
const U_RE = /U-([A-Za-z0-9]+)\.(\d+)\.([ilsem])/g;
const API_RE = /\/api\/[A-Za-z0-9_{}$.,:/\\-]*/g;

function apiRefs(text) {
  const out = new Set();
  for (const m of text.matchAll(API_RE)) {
    const cleaned = m[0].replace(/[.,;:)\]}"'。，；：）】]+$/, '');
    if (cleaned.length > '/api/'.length) out.add(cleaned);
  }
  return [...out].sort();
}

function topMeta(text, label) {
  const re = new RegExp(`^\\s*>\\s*${label}\\s*[：:]\\s*(.*)$`);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length && i < 40; i++) {
    if (/^##\s/.test(lines[i])) break;
    const m = lines[i].match(re);
    if (m) return m[1].trim();
  }
  return null;
}

function anyMeta(text, label) {
  const re = new RegExp(`^\\s*>\\s*${label}\\s*[：:]\\s*(.*)$`);
  for (const ln of text.split('\n')) {
    const m = ln.match(re);
    if (m) return m[1].trim();
  }
  return null;
}

const codeList = (v) => {
  if (!v) return [];
  return [...new Set(v.split(/[,，、/\s]+/).map((s) => s.trim()).filter((s) => s && s !== '—' && s !== '-' && s !== '无'))];
};

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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

function checkUnique() {
  const sp = structureProblem();
  if (sp) return { ok: false, detail: sp };
  const problems = [];
  const occ = new Map();

  const record = (id, fp, line) => {
    if (!occ.has(id)) occ.set(id, []);
    occ.get(id).push(`${path.relative(ACTIVE, fp)}:${line}`);
  };

  for (const d of moduleDirs) {
    const fp = path.join(d.dir, 'prd.md');
    if (!fs.existsSync(fp)) continue;
    linesOf(fp).forEach((ln, i) => {
      for (const m of ln.matchAll(A_RE)) record(`A-${m[1]}-${m[2]}`, fp, i + 1);
    });
  }
  for (const d of pageDirs) {
    const fp = path.join(d.dir, 'ux.md');
    if (!fs.existsSync(fp)) continue;
    linesOf(fp).forEach((ln, i) => {
      for (const m of ln.matchAll(U_RE)) record(`U-${m[1]}.${m[2]}.${m[3]}`, fp, i + 1);
    });
  }
  for (const [id, at] of occ) {
    if (at.length > 1) problems.push(`${id} 重复 ${at.length} 次：${[...new Set(at)].join(' / ')}`);
  }

  const mDup = new Map();
  for (const d of moduleDirs) {
    if (!mDup.has(d.code)) mDup.set(d.code, []);
    mDup.get(d.code).push(d.name);
  }
  for (const [code, names] of mDup) if (names.length > 1) problems.push(`模块码 ${code} 目录重复：${names.join(' / ')}`);
  const pDup = new Map();
  for (const d of pageDirs) {
    if (!pDup.has(d.code)) pDup.set(d.code, []);
    pDup.get(d.code).push(d.name);
  }
  for (const [code, names] of pDup) if (names.length > 1) problems.push(`页码 ${code} 目录重复：${names.join(' / ')}`);

  const retired = new Set();
  const retiredDir = path.join(ACTIVE, '..', 'backup', 'retired');
  for (const fp of walkMd(retiredDir)) {
    const text = readText(fp);
    for (const m of text.matchAll(A_RE)) retired.add(`A-${m[1]}-${m[2]}`);
    for (const m of text.matchAll(U_RE)) retired.add(`U-${m[1]}.${m[2]}.${m[3]}`);
  }
  for (const id of retired) if (occ.has(id)) problems.push(`已退役编号 ${id} 在 active 重现（${occ.get(id)[0]}）`);

  const total = [...occ.keys()].length;
  return problems.length
    ? { ok: false, detail: `失败 ${problems.length} 处：${fmt(problems)}` }
    : { ok: true, detail: `扫描 ${moduleDirs.length} 模块 / ${pageDirs.length} 页面，${total} 个编号，无重复` };
}

function checkOwnership() {
  const sp = structureProblem();
  if (sp) return { ok: false, detail: sp };
  const problems = [];
  let count = 0;
  for (const d of moduleDirs) {
    const fp = path.join(d.dir, 'prd.md');
    if (!fs.existsSync(fp)) continue;
    linesOf(fp).forEach((ln, i) => {
      for (const m of ln.matchAll(A_RE)) {
        count++;
        if (m[1] !== d.code) problems.push(`${path.relative(ACTIVE, fp)}:${i + 1} ${`A-${m[1]}-${m[2]}`} 前缀≠目录模块码 ${d.code}`);
      }
    });
  }
  for (const d of pageDirs) {
    const fp = path.join(d.dir, 'ux.md');
    if (!fs.existsSync(fp)) continue;
    linesOf(fp).forEach((ln, i) => {
      for (const m of ln.matchAll(U_RE)) {
        count++;
        if (m[1] !== d.code) problems.push(`${path.relative(ACTIVE, fp)}:${i + 1} U-${m[1]}.${m[2]}.${m[3]} 页码≠目录页码 ${d.code}`);
      }
    });
  }
  return problems.length
    ? { ok: false, detail: `失败 ${problems.length} 处：${fmt(problems)}` }
    : { ok: true, detail: `${count} 条断言归属正确` };
}

function checkDeps() {
  const sp = structureProblem();
  if (sp) return { ok: false, detail: sp };
  const problems = [];
  const CODE = /^[A-Z][A-Z0-9]{1,7}$/;
  for (const d of moduleDirs) {
    for (const file of ['contract.md', 'prd.md']) {
      const fp = path.join(d.dir, file);
      if (!fs.existsSync(fp)) continue;
      linesOf(fp).forEach((ln, i) => {
        const m = ln.match(/依赖(?:模块)?\s*[：:]\s*(.+)$/);
        if (!m) return;
        for (const token of codeList(m[1])) {
          if (!CODE.test(token)) continue;
          if (!moduleCodes.has(token)) problems.push(`${path.relative(ACTIVE, fp)}:${i + 1} 引用不存在的模块 ${token}`);
        }
      });
    }
  }
  return problems.length
    ? { ok: false, detail: `失败 ${problems.length} 处：${fmt(problems)}` }
    : { ok: true, detail: `依赖引用均可解析（${moduleCodes.size} 个模块）` };
}

const FIELD_STOP = new Set([
  'get', 'post', 'put', 'delete', 'patch', 'head', 'options',
  'http', 'https', 'json', 'utf', 'utf8', 'uuid', 'text', 'string',
  'number', 'boolean', 'object', 'array', 'null', 'true', 'false',
  'ok', 'error', 'type', 'name', 'data', 'code', 'msg', 'message',
]);

function fieldCandidates(apiText) {
  const out = new Set();
  for (const fence of apiText.matchAll(/```[A-Za-z]*\n([\s\S]*?)```/g)) {
    for (const m of fence[1].matchAll(/"([A-Za-z_][A-Za-z0-9_]*)"\s*:/g)) out.add(m[1]);
  }
  for (const t of tablesOf(apiText)) {
    if (!t.header.some((h) => /字段|参数|入参|出参|返回/.test(h))) continue;
    for (const r of t.rows) {
      if (isSep(r)) continue;
      const v = (r[0] || '').replace(/`/g, '').trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(v)) out.add(v);
    }
  }
  for (const ln of apiText.split('\n')) {
    if (!/字段|参数|入参|出参/.test(ln)) continue;
    for (const m of ln.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)) out.add(m[1]);
  }
  for (const k of [...out]) if (FIELD_STOP.has(k.toLowerCase())) out.delete(k);
  return [...out];
}

function checkTrace() {
  const sp = structureProblem();
  if (sp) return { ok: false, detail: sp };
  const problems = [];
  let pagesChecked = 0;

  for (const d of pageDirs) {
    const fp = path.join(d.dir, 'ux.md');
    if (!fs.existsSync(fp)) continue;
    pagesChecked++;
    const text = readText(fp);
    const declaredRaw = topMeta(text, '所属模块');
    const mods = codeList(declaredRaw);
    for (const code of mods) {
      if (!moduleCodes.has(code)) problems.push(`${path.relative(ACTIVE, fp)} 所属模块 ${code} 不存在`);
    }
    const refs = apiRefs(text);
    if (!refs.length) continue;
    if (!mods.length) {
      problems.push(`${path.relative(ACTIVE, fp)} 引用接口但未声明所属模块：${refs.join(', ')}`);
      continue;
    }
    const apiTexts = mods.filter((c) => moduleCodes.has(c)).map((c) => ({
      code: c,
      text: readText(path.join(moduleByCode.get(c).dir, 'api.md')),
    }));
    if (!apiTexts.some((a) => a.text)) problems.push(`${path.relative(ACTIVE, fp)} 所属模块缺 api.md，无法校验接口`);
    for (const ref of refs) {
      if (!apiTexts.some((a) => a.text.includes(ref))) problems.push(`${path.relative(ACTIVE, fp)} 接口 ${ref} 未在 ${mods.join('/')} 的 api.md 找到`);
    }
  }

  let modulesChecked = 0;
  for (const d of moduleDirs) {
    const apiFp = path.join(d.dir, 'api.md');
    if (!fs.existsSync(apiFp)) continue;
    modulesChecked++;
    const apiText = readText(apiFp);
    const fields = fieldCandidates(apiText);
    if (!fields.length) continue;
    const dataFp = path.join(d.dir, 'data.md');
    if (!fs.existsSync(dataFp)) {
      problems.push(`modules/${d.name}/api.md 有字段候选但缺 data.md`);
      continue;
    }
    const dataText = readText(dataFp);
    for (const f of fields) {
      const hit = new RegExp(`(^|[^A-Za-z0-9_])${escapeRe(f)}([^A-Za-z0-9_]|$)`);
      if (!hit.test(dataText)) problems.push(`modules/${d.name}/api.md 字段 ${f} 未在 data.md 出现`);
    }
  }

  return problems.length
    ? { ok: false, detail: `失败 ${problems.length} 处：${fmt(problems)}` }
    : { ok: true, detail: `追溯链闭合（${pagesChecked} 页面 / ${modulesChecked} 模块 api）` };
}

const VAGUE = ['正确', '合理', '友好', '及时', '尽快', '适当'];
const NUMERIC_HINT = /数量|个数|条数|长度|时长|次数|阈值|上限|下限|最多|最少|不超过|不低于|超过|大于|小于|毫秒|分钟|小时|秒|%/;

function checkTestable() {
  const sp = structureProblem();
  if (sp) return { ok: false, detail: sp };
  const problems = [];
  let count = 0;
  for (const d of moduleDirs) {
    const fp = path.join(d.dir, 'prd.md');
    if (!fs.existsSync(fp)) continue;
    linesOf(fp).forEach((ln, i) => {
      const idm = ln.match(/A-[A-Za-z0-9]+-\d+/);
      if (!idm) return;
      count++;
      const text = ln.replace(/A-[A-Za-z0-9]+-\d+/g, '');
      for (const w of VAGUE) {
        if (text.includes(w)) problems.push(`${path.relative(ACTIVE, fp)}:${i + 1} ${idm[0]} 含模糊词「${w}」`);
      }
      if (NUMERIC_HINT.test(text) && !/\d/.test(text)) {
        problems.push(`${path.relative(ACTIVE, fp)}:${i + 1} ${idm[0]} 数值类断言无阈值数字`);
      }
    });
  }
  return problems.length
    ? { ok: false, detail: `失败 ${problems.length} 处：${fmt(problems)}` }
    : { ok: true, detail: `${count} 条断言均可判定` };
}

function checkContracts() {
  const sp = structureProblem();
  if (sp) return { ok: false, detail: sp };
  const problems = [];
  const LABELS = ['职责', '对外提供', '依赖模块'];
  for (const d of moduleDirs) {
    const fp = path.join(d.dir, 'contract.md');
    if (!fs.existsSync(fp)) {
      problems.push(`modules/${d.name} 缺 contract.md`);
      continue;
    }
    const text = readText(fp);
    for (const label of LABELS) {
      const v = anyMeta(text, label);
      if (v === null) problems.push(`modules/${d.name}/contract.md 缺「> ${label}：」`);
      else if (!v) problems.push(`modules/${d.name}/contract.md「${label}」未填`);
    }
  }
  return problems.length
    ? { ok: false, detail: `失败 ${problems.length} 处：${fmt(problems)}` }
    : { ok: true, detail: `${moduleDirs.length} 张契约卡完整` };
}

function checkPageMeta() {
  const sp = structureProblem();
  if (sp) return { ok: false, detail: sp };
  const problems = [];
  for (const d of pageDirs) {
    const fp = path.join(d.dir, 'ux.md');
    if (!fs.existsSync(fp)) {
      problems.push(`pages/${d.name} 缺 ux.md`);
      continue;
    }
    const v = topMeta(readText(fp), '所属模块');
    if (v === null) problems.push(`pages/${d.name}/ux.md 顶部缺「> 所属模块：」`);
    else if (!v) problems.push(`pages/${d.name}/ux.md「> 所属模块：」未填`);
  }
  return problems.length
    ? { ok: false, detail: `失败 ${problems.length} 处：${fmt(problems)}` }
    : { ok: true, detail: `${pageDirs.length} 个页面元数据齐全` };
}

const results = [
  { name: '编号唯一', ...checkUnique() },
  { name: '断言归属', ...checkOwnership() },
  { name: '依赖引用', ...checkDeps() },
  { name: '追溯链', ...checkTrace() },
  { name: '断言可测性', ...checkTestable() },
  { name: '契约卡', ...checkContracts() },
  { name: '页面元数据', ...checkPageMeta() },
];

for (const r of results) {
  console.log(`CHECK ${r.name} ${r.ok ? 'ok' : 'fail'} ${String(r.detail).replace(/\s+/g, ' ').slice(0, 900)}`);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`SPECCHECK=${failed ? 'fail' : 'ok'} items=${results.length} failed=${failed}`);
process.exit(failed ? 1 : 0);