#!/usr/bin/env node
// cc-code 需求与确认包工具（零 LLM）。项目根 = 当前目录，需求目录 = .cc-code/prd/。
//
//   check-plan <计划文件>        检查确认包：头部三行、逻辑图、原型图（有前端改动时）、修改对比表、需求明细；
//                                把需求明细叠加到需求目录的临时副本上整体体检。通过 PLAN=ok，否则 PLAN=fail + 原因，退出码 1
//   apply-plan <计划文件>        先 check-plan，再把需求明细逐文件写入 .cc-code/，计划原文存档到 .cc-code/plans/
//   lint                         体检整个需求目录（模块表、模块文件、功能点、断言）
//   modules [--status 状态] [--codes A,B]   输出模块 JSON（给工作流用）：码 / 名称 / 依赖 / 写入路径 / 文件 / 断言 / 状态
//   owners [文件...]             改动文件 → 模块（参数或标准输入；兼容 changed.list 的「类型<TAB>路径」行）
//   set-status <模块码> <状态>   改模块表状态列（待开发 / 已完成 / 挂起）
//   asserts <模块码>             列出该模块全部断言号
//   meta <计划文件>              只读头部三行：CHAIN= / EXEC= / FRONTEND=

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const CC = path.join(ROOT, '.cc-code');
const PRD = path.join(CC, 'prd');
const INDEX = '_index.md';

const STATUSES = ['待开发', '已完成', '挂起'];
const SCENES = ['正常', '空数据', '出错', '边界', '权限'];
const CHAINS = { 'plan-mvp': ['agent-mvp'], 'plan-feature': ['agent-feature', 'agent-uiux'], 'plan-debug': ['check-fix'] };
const CODE_RE = /^[A-Z][A-Z0-9]{1,5}$/;
const COMMON_NAMES = new Set(['公共']);

function fail(msg, code = 2) {
  process.stderr.write(`${msg}\n`);
  process.exit(code);
}

function read(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

function cells(line) {
  const t = line.trim();
  if (!t.startsWith('|')) return null;
  return t.replace(/^\|/, '').replace(/\|$/, '').split('|').map(s => s.trim());
}

function isSeparator(row) {
  return row.every(c => /^:?-{2,}:?$/.test(c));
}

function tableAfter(lines, start) {
  let i = start;
  while (i < lines.length && !lines[i].trim().startsWith('|')) {
    if (/^#{1,3}\s/.test(lines[i]) && i > start) return null;
    i++;
  }
  if (i >= lines.length) return null;
  const header = cells(lines[i]);
  const rows = [];
  let j = i + 1;
  if (j < lines.length && cells(lines[j]) && isSeparator(cells(lines[j]))) j++;
  for (; j < lines.length; j++) {
    const c = cells(lines[j]);
    if (!c) break;
    rows.push({ cells: c, line: j + 1 });
  }
  return { header, rows };
}

function splitList(v) {
  if (!v || v === '-' || v === '—' || v === '无') return [];
  return v.split(/[,，、\s]+/).map(s => s.trim()).filter(Boolean);
}

function parseIndex(text) {
  const errors = [];
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(l => /^##\s.*模块表/.test(l));
  if (at < 0) return { modules: [], errors: ['缺少「模块表」一节'] };
  const t = tableAfter(lines, at + 1);
  if (!t) return { modules: [], errors: ['「模块表」下没有表格'] };
  const col = name => t.header.findIndex(h => h.includes(name));
  const ci = { code: col('模块码'), name: col('名称'), deps: col('依赖'), write: col('写入路径'), status: col('状态') };
  for (const [k, v] of Object.entries(ci)) if (v < 0) errors.push(`模块表缺少列：${{ code: '模块码', name: '名称', deps: '依赖', write: '写入路径', status: '状态' }[k]}`);
  if (errors.length) return { modules: [], errors };
  const modules = t.rows.map(r => ({
    code: r.cells[ci.code] || '',
    name: r.cells[ci.name] || '',
    deps: splitList(r.cells[ci.deps]),
    write: splitList(r.cells[ci.write]),
    status: r.cells[ci.status] || '',
    line: r.line,
  }));
  return { modules, errors, table: t, ci, lines, at };
}

function moduleFiles(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter(n => n.endsWith('.md') && n !== INDEX);
}

function fileForCode(dir, code) {
  return moduleFiles(dir).filter(n => n.startsWith(`${code}-`));
}

function parseModule(text, code) {
  const errors = [];
  const lines = text.split(/\r?\n/);
  if (!new RegExp(`^#\\s+${code}(\\s|$)`).test(lines[0] || '')) errors.push(`第一行应为「# ${code} 模块名称」`);
  const features = [];
  const asserts = [];
  const pages = [];
  let current = null;
  let page = null;
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {
      inFence = !inFence;
      if (page && inFence) page.hasProto = true;
      continue;
    }
    if (inFence) continue;
    if (/^##\s/.test(l)) { current = null; page = null; continue; }
    const fm = l.match(/^###\s+(F-[A-Za-z0-9]+-\d+)\s*(.*)$/);
    if (fm) {
      current = { id: fm[1], title: fm[2].trim(), asserts: [], line: i + 1 };
      if (!fm[1].startsWith(`F-${code}-`)) errors.push(`第 ${i + 1} 行功能点 ${fm[1]} 的模块码应为 ${code}`);
      features.push(current);
      page = null;
      continue;
    }
    const pm = l.match(/^###\s+(P-[A-Za-z0-9]+-\d+)\s*(.*)$/);
    if (pm) {
      page = { id: pm[1], title: pm[2].trim(), hasProto: false, line: i + 1 };
      if (!pm[1].startsWith(`P-${code}-`)) errors.push(`第 ${i + 1} 行页面 ${pm[1]} 的模块码应为 ${code}`);
      pages.push(page);
      current = null;
      continue;
    }
    if (/^###\s/.test(l)) { current = null; page = null; continue; }
    const c = cells(l);
    if (!c || !/^A-[A-Za-z0-9]+-\d+$/.test(c[0] || '')) continue;
    const a = { id: c[0], scene: c[1] || '', pre: c[2] || '', act: c[3] || '', expect: c[4] || '', line: i + 1, feature: current && current.id };
    asserts.push(a);
    if (!a.id.startsWith(`A-${code}-`)) errors.push(`第 ${i + 1} 行断言 ${a.id} 的模块码应为 ${code}`);
    if (!current) { errors.push(`第 ${i + 1} 行断言 ${a.id} 不在任何功能点下`); continue; }
    current.asserts.push(a);
    if (c.length < 5 || !a.pre || !a.act || !a.expect) errors.push(`第 ${i + 1} 行断言 ${a.id} 需要五列：断言 / 场景 / 前置 / 操作 / 期望，且都不为空`);
    if (!SCENES.includes(a.scene)) errors.push(`第 ${i + 1} 行断言 ${a.id} 的场景「${a.scene}」不在 ${SCENES.join(' / ')} 之内`);
  }
  const seenF = new Set();
  for (const f of features) {
    if (seenF.has(f.id)) errors.push(`功能点 ${f.id} 重复`);
    seenF.add(f.id);
    if (!f.asserts.length) errors.push(`功能点 ${f.id} 没有断言`);
    else if (!f.asserts.some(a => a.scene === '正常')) errors.push(`功能点 ${f.id} 缺少「正常」场景的断言`);
  }
  const seenA = new Set();
  for (const a of asserts) {
    if (seenA.has(a.id)) errors.push(`断言 ${a.id} 重复`);
    seenA.add(a.id);
  }
  if (!features.length) errors.push('没有任何功能点（### F-模块码-序号 标题）');
  if (asserts.length && !asserts.some(a => a.scene !== '正常')) errors.push('全部断言都是「正常」场景，至少要有一条空数据 / 出错 / 边界 / 权限');
  for (const p of pages) if (!p.hasProto) errors.push(`页面 ${p.id} 没有原型图（代码块）`);
  return { features, asserts, pages, errors };
}

function findCycle(mods) {
  const byCode = new Map(mods.map(m => [m.code, m]));
  const color = new Map();
  const stack = [];
  let found = null;
  function visit(c) {
    if (found) return;
    color.set(c, 1);
    stack.push(c);
    for (const d of (byCode.get(c) || { deps: [] }).deps) {
      if (!byCode.has(d)) continue;
      if (color.get(d) === 1) { found = [...stack.slice(stack.indexOf(d)), d]; return; }
      if (!color.get(d)) visit(d);
      if (found) return;
    }
    stack.pop();
    color.set(c, 2);
  }
  for (const m of mods) if (!color.get(m.code)) visit(m.code);
  return found;
}

function lintDir(dir) {
  const errors = [];
  const idxText = read(path.join(dir, INDEX));
  if (idxText === null) return { errors: [`缺少 prd/${INDEX}`], modules: [] };
  const idx = parseIndex(idxText);
  errors.push(...idx.errors.map(e => `prd/${INDEX}: ${e}`));
  const mods = idx.modules;
  if (!idx.errors.length && !mods.length) errors.push(`prd/${INDEX}: 模块表没有任何模块`);
  const codes = new Set();
  for (const m of mods) {
    const at = `prd/${INDEX} 第 ${m.line} 行`;
    if (!CODE_RE.test(m.code)) errors.push(`${at}: 模块码「${m.code}」应为 2~6 位大写字母或数字，以字母开头`);
    if (codes.has(m.code)) errors.push(`${at}: 模块码 ${m.code} 重复`);
    codes.add(m.code);
    if (!m.name) errors.push(`${at}: 名称为空`);
    if (!m.write.length) errors.push(`${at}: 写入路径为空`);
    if (!STATUSES.includes(m.status)) errors.push(`${at}: 状态「${m.status}」应为 ${STATUSES.join(' / ')}`);
  }
  for (const m of mods) {
    for (const d of m.deps) {
      if (d === m.code) errors.push(`prd/${INDEX}: 模块 ${m.code} 依赖了自己`);
      else if (!codes.has(d)) errors.push(`prd/${INDEX}: 模块 ${m.code} 依赖的 ${d} 不在模块表里`);
    }
  }
  const cyc = findCycle(mods);
  if (cyc) errors.push(`prd/${INDEX}: 模块依赖成环：${cyc.join(' → ')}`);
  const out = [];
  for (const m of mods) {
    const files = fileForCode(dir, m.code);
    if (files.length === 0) { errors.push(`模块 ${m.code} 缺少需求文件 prd/${m.code}-${m.name || '名称'}.md`); continue; }
    if (files.length > 1) { errors.push(`模块 ${m.code} 有多个需求文件：${files.join('、')}`); continue; }
    const pm = parseModule(read(path.join(dir, files[0])), m.code);
    errors.push(...pm.errors.map(e => `prd/${files[0]}: ${e}`));
    out.push({ ...m, file: `prd/${files[0]}`, asserts: pm.asserts.map(a => a.id), features: pm.features.map(f => f.id) });
  }
  for (const f of moduleFiles(dir)) {
    const code = f.split('-')[0];
    if (!codes.has(code)) errors.push(`prd/${f}: 模块码 ${code} 不在模块表里`);
  }
  return { errors, modules: out };
}

function parsePlan(text) {
  const meta = {};
  for (const [key, re] of [['chain', /^链路[：:]\s*(\S+)/m], ['exec', /^执行[：:]\s*(\S+)/m], ['frontend', /^前端改动[：:]\s*(\S+)/m]]) {
    const m = text.match(re);
    meta[key] = m ? m[1] : '';
  }
  const lines = text.split(/\r?\n/);
  const sections = [];
  let cur = null;
  for (const l of lines) {
    const h = l.match(/^##\s+(.*)$/);
    if (h) { cur = { title: h[1], body: [] }; sections.push(cur); continue; }
    if (cur) cur.body.push(l);
  }
  const files = [];
  const re = /<!--\s*cc-code:file\s+(\S+)\s*-->\r?\n([\s\S]*?)<!--\s*cc-code:end\s*-->/g;
  let m;
  while ((m = re.exec(text))) files.push({ path: m[1], content: m[2].replace(/\s+$/, '') + '\n' });
  const openCount = (text.match(/<!--\s*cc-code:file\s/g) || []).length;
  return { meta, sections, files, unclosed: openCount !== files.length };
}

function section(plan, word) {
  return plan.sections.find(s => s.title.includes(word));
}

function hasFence(sec) {
  return !!sec && sec.body.some(l => /^\s*```/.test(l)) && sec.body.join('\n').replace(/```[^\n]*\n?/g, '').trim().length > 0;
}

function hasTable(sec) {
  if (!sec) return false;
  const rows = sec.body.map(cells).filter(Boolean).filter(r => !isSeparator(r));
  return rows.length >= 2;
}

function safeTarget(p) {
  if (p.includes('..') || path.isAbsolute(p)) return false;
  return /^prd\/[^/]+\.md$/.test(p) || p === 'design.md';
}

function checkPlan(file) {
  const text = read(file);
  if (text === null) return { ok: false, errors: [`读不到计划文件：${file}`] };
  const plan = parsePlan(text);
  const errors = [];
  const { chain, exec, frontend } = plan.meta;
  if (!CHAINS[chain]) errors.push(`头部缺少或写错「链路：」，应为 ${Object.keys(CHAINS).join(' / ')}`);
  else if (!CHAINS[chain].includes(exec)) errors.push(`「执行：」应为 ${CHAINS[chain].join(' / ')}（${chain}）`);
  if (!['有', '无'].includes(frontend)) errors.push('头部缺少「前端改动：有 / 无」');
  if (!hasFence(section(plan, '逻辑图'))) errors.push('缺少「逻辑图」一节，或该节没有 ASCII 图（代码块）');
  if (frontend === '有' && !hasFence(section(plan, '原型图'))) errors.push('前端改动为「有」，但缺少「原型图」一节或该节没有 ASCII 原型（代码块）');
  if (!hasTable(section(plan, '修改对比表'))) errors.push('缺少「修改对比表」一节，或该节没有表格');
  if (!section(plan, '需求明细')) errors.push('缺少「需求明细」一节');
  if (plan.unclosed) errors.push('需求明细里有文件块没有用 <!-- cc-code:end --> 收尾');
  if (!plan.files.length) errors.push('需求明细里没有任何文件块（<!-- cc-code:file prd/... --> … <!-- cc-code:end -->）');
  const seen = new Set();
  for (const f of plan.files) {
    if (!safeTarget(f.path)) errors.push(`文件块路径「${f.path}」不允许，只能是 prd/<文件>.md 或 design.md`);
    if (seen.has(f.path)) errors.push(`文件块「${f.path}」出现了两次`);
    seen.add(f.path);
  }
  if (chain === 'plan-mvp' && !seen.has(`prd/${INDEX}`)) errors.push(`plan-mvp 的需求明细必须包含 prd/${INDEX}`);
  if (chain === 'plan-mvp' && frontend === '有' && !seen.has('design.md') && read(path.join(CC, 'design.md')) === null) errors.push('有前端的 plan-mvp 必须包含 design.md（视觉数值）');
  if (exec === 'agent-uiux' && !seen.has('design.md')) errors.push('执行 agent-uiux 时需求明细必须包含 design.md');
  if (chain === 'plan-debug' && !section(plan, '修复方案')) errors.push('plan-debug 必须有「修复方案」一节：问题在哪（文件:行，期望 X，实际 Y）、原因、改法、影响范围');
  if (!errors.length) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-plan-'));
    try {
      const tdir = path.join(tmp, 'prd');
      fs.mkdirSync(tdir, { recursive: true });
      for (const n of (fs.existsSync(PRD) ? fs.readdirSync(PRD) : [])) {
        if (n.endsWith('.md')) fs.copyFileSync(path.join(PRD, n), path.join(tdir, n));
      }
      for (const f of plan.files) {
        if (f.path.startsWith('prd/')) fs.writeFileSync(path.join(tmp, f.path), f.content);
      }
      const r = lintDir(tdir);
      errors.push(...r.errors);
      if (!r.errors.length) {
        const byCode = new Map(r.modules.map(m => [m.code, m]));
        for (const f of plan.files) {
          const name = path.basename(f.path);
          if (!f.path.startsWith('prd/') || name === INDEX) continue;
          const m = byCode.get(name.split('-')[0]);
          if (m && m.status !== '待开发') errors.push(`确认包改了模块 ${m.code} 的需求，模块表里它的状态应改为「待开发」（现在是「${m.status}」）`);
        }
        if (seen.has('design.md')) {
          for (const m of r.modules) {
            if (COMMON_NAMES.has(m.name) && m.status !== '待开发') errors.push(`确认包改了 design.md，「公共」模块 ${m.code} 要重新生成主题，状态应改为「待开发」`);
          }
        }
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  return { ok: !errors.length, errors, plan };
}

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function writeAtomic(target, content) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, target);
}

function printErrors(head, errors) {
  console.log(head);
  for (const e of errors) console.log(`- ${e}`);
}

function readFileArgs(args) {
  let input = args;
  if (!args.length) {
    try { input = fs.readFileSync(0, 'utf8').split(/\r?\n/); } catch { input = []; }
  }
  return input.map(l => l.includes('\t') ? l.split('\t').slice(-1)[0] : l).map(s => s.trim()).filter(Boolean);
}

function matchPrefix(file, prefix) {
  const p = prefix.replace(/^\.\//, '');
  if (p.endsWith('/')) return file.startsWith(p);
  return file === p || file.startsWith(`${p}/`);
}

const [cmd, ...rest] = process.argv.slice(2);

switch (cmd) {
  case 'check-plan': {
    if (!rest[0]) fail('用法: spec.mjs check-plan <计划文件>');
    const r = checkPlan(rest[0]);
    if (r.ok) { console.log('PLAN=ok'); process.exit(0); }
    printErrors('PLAN=fail', r.errors);
    process.exit(1);
  }
  case 'apply-plan': {
    if (!rest[0]) fail('用法: spec.mjs apply-plan <计划文件>');
    const r = checkPlan(rest[0]);
    if (!r.ok) { printErrors('APPLY=fail', r.errors); process.exit(1); }
    for (const f of r.plan.files) writeAtomic(path.join(CC, f.path), f.content);
    const archived = path.join(CC, 'plans', `${stamp()}-${r.plan.meta.chain}.md`);
    writeAtomic(archived, read(rest[0]));
    console.log(`APPLY=ok files=${r.plan.files.length}`);
    console.log(`CHAIN=${r.plan.meta.chain}`);
    console.log(`EXEC=${r.plan.meta.exec}`);
    console.log(`FRONTEND=${r.plan.meta.frontend}`);
    console.log(`ARCHIVE=${path.relative(ROOT, archived)}`);
    for (const f of r.plan.files) console.log(`WROTE=.cc-code/${f.path}`);
    process.exit(0);
  }
  case 'meta': {
    if (!rest[0]) fail('用法: spec.mjs meta <计划文件>');
    const text = read(rest[0]);
    if (text === null) fail(`读不到计划文件：${rest[0]}`, 1);
    const { meta } = parsePlan(text);
    console.log(`CHAIN=${meta.chain}`);
    console.log(`EXEC=${meta.exec}`);
    console.log(`FRONTEND=${meta.frontend}`);
    process.exit(0);
  }
  case 'lint': {
    const r = lintDir(PRD);
    if (!r.errors.length) { console.log(`LINT=ok modules=${r.modules.length} asserts=${r.modules.reduce((n, m) => n + m.asserts.length, 0)}`); process.exit(0); }
    printErrors('LINT=fail', r.errors);
    process.exit(1);
  }
  case 'modules': {
    const r = lintDir(PRD);
    if (r.errors.length) { printErrors('LINT=fail', r.errors); process.exit(1); }
    let mods = r.modules;
    const si = rest.indexOf('--status');
    const ci = rest.indexOf('--codes');
    if (ci >= 0) {
      const want = new Set(splitList(rest[ci + 1]));
      const unknown = [...want].filter(c => !mods.some(m => m.code === c));
      if (unknown.length) fail(`模块表里没有：${unknown.join('、')}`, 1);
      mods = mods.filter(m => want.has(m.code));
    } else if (si >= 0) {
      mods = mods.filter(m => m.status === rest[si + 1]);
    }
    const out = mods.map(m => ({ code: m.code, name: m.name, deps: m.deps, write: m.write, file: `.cc-code/${m.file}`, asserts: m.asserts, status: m.status, common: COMMON_NAMES.has(m.name) }));
    console.log(JSON.stringify(out, null, 2));
    process.exit(0);
  }
  case 'owners': {
    const idxText = read(path.join(PRD, INDEX));
    if (idxText === null) fail(`缺少 .cc-code/prd/${INDEX}`, 1);
    const { modules } = parseIndex(idxText);
    const files = readFileArgs(rest).filter(f => !f.startsWith('.cc-code/') && !f.startsWith('.claude/') && !/\.md$/i.test(f));
    const hit = new Set();
    let escalate = false;
    const unowned = [];
    for (const f of files) {
      const owners = modules.filter(m => m.write.some(p => matchPrefix(f, p)));
      if (!owners.length) { unowned.push(f); escalate = true; continue; }
      for (const m of owners) {
        hit.add(m.code);
        if (COMMON_NAMES.has(m.name)) escalate = true;
      }
    }
    const list = escalate ? modules.map(m => m.code) : [...hit];
    console.log(`MODULES=${list.join(',')}`);
    console.log(`ESCALATE=${escalate ? 'yes' : 'no'}`);
    for (const u of unowned) console.log(`UNOWNED=${u}`);
    process.exit(0);
  }
  case 'set-status': {
    const [code, status] = rest;
    if (!code || !STATUSES.includes(status)) fail(`用法: spec.mjs set-status <模块码> <${STATUSES.join('|')}>`);
    const file = path.join(PRD, INDEX);
    const text = read(file);
    if (text === null) fail(`缺少 .cc-code/prd/${INDEX}`, 1);
    const idx = parseIndex(text);
    if (idx.errors.length) { printErrors('LINT=fail', idx.errors); process.exit(1); }
    const m = idx.modules.find(x => x.code === code);
    if (!m) fail(`模块表里没有 ${code}`, 1);
    const lines = idx.lines;
    const row = cells(lines[m.line - 1]);
    row[idx.ci.status] = status;
    lines[m.line - 1] = `| ${row.join(' | ')} |`;
    writeAtomic(file, lines.join('\n'));
    console.log(`STATUS ${code}=${status}`);
    process.exit(0);
  }
  case 'asserts': {
    const code = rest[0];
    if (!code) fail('用法: spec.mjs asserts <模块码>');
    const files = fileForCode(PRD, code);
    if (files.length !== 1) fail(`模块 ${code} 的需求文件应恰好一个，实际 ${files.length} 个`, 1);
    const pm = parseModule(read(path.join(PRD, files[0])), code);
    for (const a of pm.asserts) console.log(a.id);
    process.exit(0);
  }
  default:
    fail('用法: spec.mjs check-plan|apply-plan|meta <计划文件> | lint | modules [--status 状态] [--codes A,B] | owners [文件...] | set-status <模块码> <状态> | asserts <模块码>');
}
