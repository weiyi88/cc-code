#!/usr/bin/env node
// cc-code 需求与确认包工具（零 LLM）。项目根 = 当前目录，需求目录 = .cc-code/prd/。
//
//   check-plan <计划文件>        检查确认包：头部三行、逻辑图、原型图（有前端改动时，含 agent-uiux：「原型图」一节有代码块，
//                                或需求明细里至少一个页面 ### P-… 带原型代码块）、修改对比表、需求明细；
//                                把需求明细叠加到需求目录的临时副本上整体体检。通过 PLAN=ok，否则 PLAN=fail + 原因，退出码 1
//   apply-plan <计划文件>        受管任务须 --verified-standards 并从标准输入重算核对全文；体检后写需求并存档；
//                                同时写 .runtime/base.json：{ commit: 写入前的 HEAD（无则 null）, asserts: 本次新增或改动的断言号 }
//   summary <计划文件> [--write] 由脚本生成确认包的「修改对比表」与「执行预估」（markdown）；计划非法退出码 1。
//                                --write：再把它写进计划（替换「脚本生成区」那行或上次写入的块；都没有就插在「待确认」前），
//                                接着跑 check-plan：SUMMARY=written + PLAN=ok | PLAN=fail 与原因（退出码 1）
//   plan-pack <mvp|feature|debug> [1|2] 只读规划资料，不启动任务。1 = chain.md + assertions.md，
//                                2 = 其余模板 + context + 项目文件与 .gitignore；不给段号输出全部。没有 .cc-code/ → PACK=no-project；
//                                否则 PACK=ok + 写作要用的规则与模板全文 + context（feature / debug 带 --diff）；永远退出码 0
//   draft <plan-feature|plan-debug> <模块码...> --out <计划文件>
//                                写确认包草稿：头部、各节骨架、脚本生成区，需求明细带 _index.md（所列模块状态改为待开发）与所列模块需求文件的当前全文；
//                                主会话 Read 一次后只 Edit 改动处，省去整份重写；未知模块退出码 1
//                                --print：同时把这些文件的当前全文打到 stdout，配合 assemble 用，省掉 Read 草稿那一轮
//   assemble <plan-feature|plan-debug> <模块码...> --patch <补丁文件> --out <计划文件>
//                                补丁 = 标题、头部「执行 / 前端改动」、逻辑图 / 原型图 / 待确认 / 修复方案各节，加改动的需求：
//                                <!-- cc-code:edit prd/<文件> --> 里放若干「<<<<<<< 原文 … ======= … >>>>>>> 改后」段（原文须在当前全文里恰好出现一次），
//                                新文件或整份替换用 <!-- cc-code:file … -->；脚本按 draft 的草稿拼装、写计划文件，再跑 summary --write。
//                                补丁有问题一次列全：ASSEMBLE=fail + 原因、退出码 1、不写文件
//   preflight                   核对批准范围和断言脚本；通过才允许签发开发任务单
//   verify-scope                对比批准时的工作区清单，拒绝越界改动
//   exec-entry <命令名>          agent-* / check-fix 显式调用：state.mjs require 对应阶段 + exec-args（check-fix 加 --scripts-only，
//                                agent-uiux 自动带「只改视觉」的回答）；EXEC=ok mode=<mode> + ARGS=<精简 JSON>，不通过 EXEC=refused 原因；永远退出码 0
//   lint                         体检整个需求目录（模块表、模块文件、功能点、断言）
//   modules [--status 状态] [--codes A,B]   输出模块 JSON（给工作流用）：码 / 名称 / 依赖 / 写入路径 / 文件 / 断言 / 状态
//   build-args [--codes A,B] [--scripts-only] [--answers <文件>]
//                                输出 build.workflow.js 的完整 args（JSON）：待开发模块 + 契约文件 + 页面元素表 + 接口表、
//                                按模块每 4 条切分的 NEW / STALE 断言脚本任务（带断言五列原文、页面、接口）、链路与确认包存档、
//                                并发数（profile 的 workflow.concurrency）、每次等待上限 waitMs（check.waitMs）、每份断言数 assertsPerTask；
//                                需求体检不过输出 LINT=fail，退出码 1；断言已有检测脚本 = covers.list 已登记，或 test/check/<模块码>/<断言号>.mjs
//                                存在且非空（未登记的不再派活，登记由 gate 统一做）；STALE 只看已登记且指纹不符
//   exec-args [--codes A,B] [--scripts-only] [--answers <文件>]
//                                与 build-args 同参：完整对象原子写入 .cc-code/.runtime/build-args.json，stdout 只给一行精简 JSON
//                                （链路、并发、agent 类型、answers、modules: 码 / 名称 / 依赖 / 公共 / 写入路径 / 文件，
//                                scriptWork: 码 / 份 / 断言号），主会话原样交给工作流；同时把 chain / build / fix 三个工作流脚本复制到 .cc-code/.runtime/workflows/
//                                （项目内路径，普通权限模式下 Workflow 才读得到）
//   task dev <模块码>            从 build-args.json 输出 dev 任务单（Markdown）：需求文件、总览、视觉数值、约定、只准写、公共模块说明、
//                                断言五列、页面元素 testid、接口、主会话的回答；缺文件或模块输出 TASK=missing …，退出码 1
//   task script <模块码> <part>  输出检测员任务单：脚本目录、断言六列（含写法 NEW / STALE）、页面元素 testid、接口；缺则 TASK=missing，退出码 1
//   contrast [design.md]         按 WCAG 2.x 检查 design.md「色彩」表的前景 / 背景配对（亮色、暗色列）：不足 4.5:1 输出
//                                LOW <前景>/<背景> <比值>:1 <亮色|暗色>，结尾 CONTRAST=ok | low <n> | skip；永远退出码 0
//                                （summary 在有 design.md 时也追加「### 对比度」一段）
//   lint-scripts [模块码|断言号...] 核对检测脚本（给断言号只查这几条，检测员写完自查用） test/check/<模块码>/<断言号>.mjs 是否包含断言「操作」「期望」里的记号：
//                                页面元素表声明过的 testid、「」文案、错误码（带下划线，或 ≥4 位全大写）、HTTP 状态码（前面有返回 / 状态 / 响应等字样）；
//                                缺记号 WEAK <断言号> 缺少：x、y，缺脚本 MISSING <断言号>，全部通过 LINT=ok；有问题退出码 1
//   owners [文件...]             改动文件 → 模块（参数或标准输入；兼容 changed.list 的「类型<TAB>路径」行）
//   regress                      跑 check-scope scope + assertions，算回归模块：owners(改动文件) ∪ 本次断言所属模块，
//                                去掉挂起；改到「公共」或无主代码时 = 全部非挂起模块。输出 MODULES= / ESCALATE= / SUSPENDED=
//   set-status <模块码> <状态>   改模块表状态列（待开发 / 已完成 / 挂起）
//   asserts <模块码>             列出该模块全部断言号
//   context [模块码...] [--diff] [--full] 规划时一次拿全资料（紧凑 Markdown）：需求摘要一行、需求体检结果、模块表（含断言数与检测脚本
//                                已有 / 缺）、项目命令；指定模块码时再展开该模块的功能点与断言五列原文、页面元素表（testid）、
//                                接口表、规则与边界原文、缺哪些检测脚本（不指定只给模块表，不展开断言）；--diff 附最近一次提交
//                                改动的文件、增删行数与归属模块（非 git 或无提交时省略）；--full 改为原样输出 _index.md 与所列模块的需求文件全文
//                                （整份改写时用，省得再逐个读文件）；最后一行是确认包模板路径
//   gate-start [--advance] [--suspend A,B]  执行工作流进检测时一次跑完（省掉多次派执行员）：先把 --suspend 的模块改为挂起、
//                                --advance 时推进阶段到 checking（STATE=），再 regress（MODULES= / ESCALATE= / SUSPENDED=），
//                                modules 压成一行 MODULES_JSON=，最后对回归模块跑 check-scope.sh gate --stage prepare，原样附上它的结果行；永远退出码 0
//   report-text                  把 .runtime/report.json 与「项目命令」排成最终报告四段（中文 Markdown）；第二段留一行 %%EXTRA%%
//                                给工作流填疑问、越界、挂起等；没有 report.json 输出 REPORT=missing；永远退出码 0
//   meta <计划文件>              只读头部三行：CHAIN= / EXEC= / FRONTEND=

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadProfile } from './lib/profile.mjs';
import { sha256, projectId, inputHash, verifyPendingPlan, verifyStandards, STANDARDS_REL } from './lib/standards.mjs';
import { affected, manifestChanges } from './lib/impact.mjs';
import { compactWork } from './lib/dispatch.mjs';
import { resolveEntry, taskLocked } from './lib/gate-ledger.mjs';
import { visualCases, runVisual, verifyVisual } from './lib/visual.mjs';

const ROOT = process.cwd();
const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK_SCOPE = path.join(PLUGIN, 'scripts', 'check-scope.sh');
const RUNTIME = path.join(ROOT, '.cc-code', '.runtime');
const CHECK_DIR = path.join(RUNTIME, 'check');
const PART_SIZE = 4;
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
  const apis = [];
  let current = null;
  let page = null;
  let inFence = false;
  let apiSec = false;
  let apiCols = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {
      inFence = !inFence;
      if (page && inFence) page.hasProto = true;
      continue;
    }
    if (inFence) continue;
    if (/^##\s/.test(l)) { current = null; page = null; apiSec = /接口/.test(l); apiCols = null; continue; }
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
      const title = pm[2].trim();
      const rm = title.match(/^(.*?)\s*路由[：:]\s*(\S+)/);
      page = { id: pm[1], title, name: rm ? rm[1].trim() : title, route: rm ? rm[2] : '', elements: [], cols: null, hasProto: false, line: i + 1 };
      if (!pm[1].startsWith(`P-${code}-`)) errors.push(`第 ${i + 1} 行页面 ${pm[1]} 的模块码应为 ${code}`);
      pages.push(page);
      current = null;
      continue;
    }
    if (/^###\s/.test(l)) { current = null; page = null; continue; }
    const c = cells(l);
    const isAssert = !!c && /^A-[A-Za-z0-9]+-\d+$/.test(c[0] || '');
    if (c && !isAssert && page && !isSeparator(c)) {
      if (!page.cols) {
        const t = c.findIndex(h => /testid/i.test(h));
        if (t >= 0) page.cols = { name: Math.max(0, c.findIndex(h => h.includes('元素'))), testid: t, desc: c.findIndex(h => h.includes('说明')) };
      } else {
        page.elements.push({ name: c[page.cols.name] || '', testid: (c[page.cols.testid] || '').replace(/`/g, ''), desc: page.cols.desc >= 0 ? c[page.cols.desc] || '' : '' });
      }
      continue;
    }
    if (c && !isAssert && apiSec && !current && !isSeparator(c)) {
      if (!apiCols) {
        const m = c.findIndex(h => h.includes('方法'));
        const p = c.findIndex(h => h.includes('路径'));
        if (m >= 0 && p >= 0) apiCols = { method: m, path: p, desc: c.findIndex(h => h.includes('用途')), input: c.findIndex(h => h.includes('入参')), output: c.findIndex(h => h.includes('出参')) };
      } else {
        const v = k => (apiCols[k] >= 0 ? (c[apiCols[k]] || '').replace(/`/g, '') : '');
        apis.push({ method: v('method'), path: v('path'), desc: v('desc'), input: v('input'), output: v('output') });
      }
      continue;
    }
    if (!isAssert) continue;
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
  return { features, asserts, pages, apis, errors };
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
    out.push({ ...m, file: `prd/${files[0]}`, asserts: pm.asserts.map(a => a.id), features: pm.features.map(f => f.id), rows: pm.asserts, pages: pm.pages, apis: pm.apis });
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

function blockErrors(plan) {
  const errors = [];
  if (plan.unclosed) errors.push('需求明细里有文件块没有用 <!-- cc-code:end --> 收尾');
  if (!plan.files.length) errors.push('需求明细里没有任何文件块（<!-- cc-code:file prd/... --> … <!-- cc-code:end -->）');
  const seen = new Set();
  for (const f of plan.files) {
    if (!safeTarget(f.path)) errors.push(`文件块路径「${f.path}」不允许，只能是 prd/<文件>.md 或 design.md`);
    if (seen.has(f.path)) errors.push(`文件块「${f.path}」出现了两次`);
    seen.add(f.path);
  }
  return { errors, seen };
}

function withOverlay(plan, fn) {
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
    return fn(tdir);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function planHasPageProto(plan) {
  return plan.files.some(f => {
    const name = path.basename(f.path);
    if (!f.path.startsWith('prd/') || name === INDEX) return false;
    return parseModule(f.content, name.split('-')[0]).pages.some(p => p.hasProto);
  });
}

function checkPlan(file, text = read(file)) {
  if (text === null) return { ok: false, errors: [`读不到计划文件：${file}`] };
  const plan = parsePlan(text);
  const errors = [];
  const { chain, exec, frontend } = plan.meta;
  if (!CHAINS[chain]) errors.push(`头部缺少或写错「链路：」，应为 ${Object.keys(CHAINS).join(' / ')}`);
  else if (!CHAINS[chain].includes(exec)) errors.push(`「执行：」应为 ${CHAINS[chain].join(' / ')}（${chain}）`);
  if (!['有', '无'].includes(frontend)) errors.push('头部缺少「前端改动：有 / 无」');
  if (!hasFence(section(plan, '逻辑图'))) errors.push('缺少「逻辑图」一节，或该节没有 ASCII 图（代码块）');
  if (exec === 'agent-uiux' && frontend !== '有') errors.push('只改视觉也必须标注「前端改动：有」');
  if (frontend === '有' && !hasFence(section(plan, '原型图')) && !planHasPageProto(plan)) errors.push('前端改动为「有」，但缺少「原型图」：「原型图」一节没有 ASCII 原型（代码块），需求明细里也没有任何页面（### P-…）带原型代码块');
  if (!hasTable(section(plan, '修改对比表'))) errors.push('缺少「修改对比表」一节，或该节没有表格');
  if (!section(plan, '需求明细')) errors.push('缺少「需求明细」一节');
  const be = blockErrors(plan);
  errors.push(...be.errors);
  const seen = be.seen;
  if (chain === 'plan-mvp' && !seen.has(`prd/${INDEX}`)) errors.push(`plan-mvp 的需求明细必须包含 prd/${INDEX}`);
  if (chain === 'plan-mvp' && frontend === '有' && !seen.has('design.md') && read(path.join(CC, 'design.md')) === null) errors.push('有前端的 plan-mvp 必须包含 design.md（视觉数值）');
  if (exec === 'agent-uiux' && !seen.has('design.md')) errors.push('执行 agent-uiux 时需求明细必须包含 design.md');
  if (chain === 'plan-debug' && !section(plan, '修复方案')) errors.push('plan-debug 必须有「修复方案」一节：问题在哪（文件:行，期望 X，实际 Y）、原因、改法、影响范围');
  if (!be.errors.length) {
    withOverlay(plan, tdir => {
      const r = lintDir(tdir);
      errors.push(...r.errors);
      if (r.errors.length) return;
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
    });
  }
  return { ok: !errors.length, errors, plan };
}

function moduleDetail(dir) {
  const out = new Map();
  const idxText = read(path.join(dir, INDEX));
  const mods = idxText === null ? [] : parseIndex(idxText).modules;
  for (const m of mods) {
    const files = fileForCode(dir, m.code);
    const pm = files.length === 1 ? parseModule(read(path.join(dir, files[0])), m.code) : { features: [], asserts: [] };
    out.set(m.code, { ...m, file: files[0] || '', features: pm.features, asserts: pm.asserts });
  }
  return out;
}

function assertText(a) {
  return [a.scene, a.pre, a.act, a.expect].join('|');
}

function longestChain(mods) {
  const byCode = new Map(mods.map(m => [m.code, m]));
  const memo = new Map();
  function walk(c) {
    if (memo.has(c)) return memo.get(c);
    let best = [];
    for (const d of byCode.get(c).deps) {
      if (!byCode.has(d)) continue;
      const p = walk(d);
      if (p.length > best.length) best = p;
    }
    const r = [...best, c];
    memo.set(c, r);
    return r;
  }
  let best = [];
  for (const m of mods) {
    const p = walk(m.code);
    if (p.length > best.length) best = p;
  }
  return best;
}

const EMPTY_MODULE = { features: [], asserts: [] };

function comparePlan(plan) {
  const errors = blockErrors(plan).errors;
  if (errors.length) return { ok: false, errors };
  const before = moduleDetail(PRD);
  let after = null;
  withOverlay(plan, tdir => {
    const r = lintDir(tdir);
    errors.push(...r.errors);
    if (!r.errors.length) after = moduleDetail(tdir);
  });
  if (errors.length) return { ok: false, errors };
  const touched = new Set(plan.files.filter(f => f.path.startsWith('prd/') && path.basename(f.path) !== INDEX).map(f => path.basename(f.path).split('-')[0]));
  const diffs = new Map();
  for (const [code, am] of after) {
    if (!touched.has(code)) continue;
    const bm = before.get(code) || EMPTY_MODULE;
    const oldA = new Map(bm.asserts.map(a => [a.id, a]));
    const newA = new Map(am.asserts.map(a => [a.id, a]));
    diffs.set(code, {
      added: new Set(am.asserts.filter(a => !oldA.has(a.id)).map(a => a.id)),
      changed: new Set(am.asserts.filter(a => oldA.has(a.id) && assertText(oldA.get(a.id)) !== assertText(a)).map(a => a.id)),
      removed: new Set(bm.asserts.filter(a => !newA.has(a.id)).map(a => a.id)),
    });
  }
  return { ok: true, before, after, diffs };
}

function summarize(file) {
  const text = read(file);
  if (text === null) return { ok: false, errors: [`读不到计划文件：${file}`] };
  const plan = parsePlan(text);
  const cmp = comparePlan(plan);
  if (!cmp.ok) return cmp;
  const { before, after, diffs } = cmp;
  const rows = [];
  let nAdd = 0;
  let nMod = 0;
  let nDel = 0;
  for (const [code, am] of after) {
    if (!diffs.has(code)) continue;
    const bm = before.get(code) || EMPTY_MODULE;
    const { added, changed, removed } = diffs.get(code);
    nAdd += added.size;
    nMod += changed.size;
    nDel += removed.size;
    const oldF = new Map(bm.features.map(f => [f.id, f]));
    const newF = new Map(am.features.map(f => [f.id, f]));
    const fids = [...am.features.map(f => f.id), ...bm.features.filter(f => !newF.has(f.id)).map(f => f.id)];
    for (const fid of fids) {
      const of = oldF.get(fid);
      const nf = newF.get(fid);
      const ids = [...new Set([...(nf ? nf.asserts.map(a => a.id) : []), ...(of ? of.asserts.map(a => a.id) : [])])];
      const marks = [
        ['新增', ids.filter(id => added.has(id))],
        ['修改', ids.filter(id => changed.has(id))],
        ['删除', ids.filter(id => removed.has(id))],
      ].filter(([, l]) => l.length).map(([k, l]) => `${k} ${l.join('、')}`);
      const beforeCell = of ? `已有（${of.asserts.length} 条断言）` : '无';
      let afterCell;
      if (!of) afterCell = `新增（${nf.asserts.length} 条断言）`;
      else if (!nf) afterCell = `删除（${of.asserts.length} 条断言）`;
      else {
        const same = of.title === nf.title && of.asserts.length === nf.asserts.length && of.asserts.every((a, i) => a.id === nf.asserts[i].id && assertText(a) === assertText(nf.asserts[i]));
        afterCell = `${same ? '不变' : '修改'}（${nf.asserts.length} 条断言）`;
      }
      rows.push([`${code} ${am.name}`, `${fid} ${(nf || of).title}`.trim(), beforeCell, afterCell, marks.join('；') || '—']);
    }
  }
  const dev = [...after.values()].filter(m => m.status === '待开发');
  const chain = longestChain(dev);
  const md = [
    '## 修改对比表',
    '',
    '| 模块 | 功能点 | 改前 | 改后 | 断言 |',
    '| --- | --- | --- | --- | --- |',
    ...(rows.length ? rows : [['—', '—', '—', '—', '—']]).map(r => `| ${r.join(' | ')} |`),
    '',
    '## 执行预估',
    '',
    '| 项 | 内容 |',
    '| --- | --- |',
    `| 开发模块 | ${dev.map(m => m.code).join('、') || '—'} |`,
    `| 新增断言数 | ${nAdd} |`,
    `| 修改断言数 | ${nMod} |`,
    `| 删除断言数 | ${nDel} |`,
    `| 最长依赖链 | ${chain.join(' → ') || '—'} |`,
    '',
  ];
  const designBlock = plan.files.find(f => f.path === 'design.md');
  const designText = designBlock ? designBlock.content : read(path.join(CC, 'design.md'));
  const low = designText === null ? null : contrastLow(designText);
  if (low) md.push('### 对比度', '', ...(low.length ? low.map(l => `- ${l}`) : ['全部达标（≥4.5:1）']), '');
  return { ok: true, md: md.join('\n') };
}

function headCommit() {
  const r = spawnSync('git', ['rev-parse', '--verify', '-q', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

function baseOf(plan) {
  const cmp = comparePlan(plan);
  const asserts = [];
  if (cmp.ok) {
    for (const [code, am] of cmp.after) {
      const d = cmp.diffs.get(code);
      if (d) asserts.push(...am.asserts.map(a => a.id).filter(id => d.added.has(id) || d.changed.has(id)));
    }
  }
  return { commit: headCommit(), asserts };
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

function fileLines(lines) {
  return lines.map(l => l.includes('\t') ? l.split('\t').slice(-1)[0] : l).map(s => s.trim()).filter(Boolean);
}

function readFileArgs(args) {
  let input = args;
  if (!args.length) {
    try { input = fs.readFileSync(0, 'utf8').split(/\r?\n/); } catch { input = []; }
  }
  return fileLines(input);
}

function matchPrefix(file, prefix) {
  const p = prefix.replace(/^\.\//, '');
  if (p.endsWith('/')) return file.startsWith(p);
  return file === p || file.startsWith(`${p}/`);
}

function codeFiles(files) {
  return files.filter(f => !f.startsWith('.cc-code/') && !f.startsWith('.claude/') && !/\.md$/i.test(f));
}

function ownersOfFile(modules, f) {
  return modules.filter(m => m.write.some(p => matchPrefix(f, p)));
}

function ownersOf(modules, files) {
  const hit = new Set();
  let escalate = false;
  const unowned = [];
  for (const f of codeFiles(files)) {
    const owners = ownersOfFile(modules, f);
    if (!owners.length) { unowned.push(f); escalate = true; continue; }
    for (const m of owners) {
      hit.add(m.code);
      if (COMMON_NAMES.has(m.name)) escalate = true;
    }
  }
  return { hit, escalate, unowned };
}

function loadIndex() {
  const idxText = read(path.join(PRD, INDEX));
  if (idxText === null) fail(`缺少 .cc-code/prd/${INDEX}`, 1);
  return parseIndex(idxText);
}

function checkScope(sub) {
  const r = spawnSync('bash', [CHECK_SCOPE, sub], { cwd: ROOT, encoding: 'utf8' });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  if (r.status !== 0) fail(`check-scope.sh ${sub} 失败（退出码 ${r.status}）：\n${out}`, 1);
  return out;
}

function readList(name) {
  return (read(path.join(CHECK_DIR, name)) || '').split(/\r?\n/);
}

function argValue(args, flag) {
  const i = args.indexOf(flag);
  if (i < 0) return null;
  const v = args[i + 1];
  if (!v || v.startsWith('--')) fail(`${flag} 后面缺少值`);
  return v;
}

function rowOf(a, noId) {
  const row = { scene: a.scene, pre: a.pre, op: a.act, expect: a.expect };
  return noId ? row : { id: a.id, ...row };
}

function pagesOf(m) {
  return m.pages.map(p => ({ code: p.id, name: p.name, route: p.route, elements: p.elements }));
}

function hasScriptFile(id) {
  const code = id.split('-')[1];
  const text = read(path.join(CC, 'test', 'check', code, `${id}.mjs`));
  return text !== null && text.trim() !== '';
}

function taskState() {
  const text = read(path.join(RUNTIME, 'state.json'));
  if (text === null) return {};
  const state = JSON.parse(text);
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('任务状态损坏');
  return state;
}

const CONTRACT = path.join(RUNTIME, 'approved.json');
const PROOF = path.join(RUNTIME, 'preflight.json');

function approved(state, delivery = false) {
  if (taskLocked(RUNTIME, state)) throw new Error('HUMAN_REQUIRED 当前任务已锁定，禁止继续派发');
  const validStage = delivery ? state.stage === 'done' : ['executing', 'checking'].includes(state.stage);
  if (!validStage || !state.pendingApplied || !state.taskId || state.project !== projectId(ROOT)) {
    throw new Error('没有当前项目已完成需求确认与标准核定且允许执行的任务');
  }
  const body = read(CONTRACT);
  if (!body || state.contractHash !== sha256(body)) throw new Error('已批准的执行范围缺失或发生漂移');
  const contract = JSON.parse(body);
  if (contract.taskId !== state.taskId || contract.chain !== state.chain || contract.exec !== state.exec || contract.plan !== state.plan ||
      contract.baseHash !== sha256(read(path.join(RUNTIME, 'base.json'))) ||
      contract.inputHash !== inputHash(ROOT) || sha256(read(path.resolve(ROOT, state.plan))) !== state.pendingHash ||
      sha256(read(path.join(ROOT, STANDARDS_REL))) !== state.standardsHash) throw new Error('已确认需求、检测标准、存档或任务发生漂移');
  return contract;
}

function snapshot() {
  checkScope('scope');
  const text = read(path.join(CHECK_DIR, 'manifest.now'));
  if (text === null) throw new Error('无法读取当前工作区清单');
  return text;
}

function scriptHash(ids) {
  if (!Array.isArray(ids) || !ids.length) throw new Error('缺少测试预检断言');
  const entries = ids.map(id => {
    const code = /^A-([A-Z0-9]+)-\d+$/.exec(id)?.[1];
    if (!code) throw new Error('测试预检断言编号无效');
    return [id, read(path.join(CC, 'test', 'check', code, `${id}.mjs`))];
  });
  const { visualPlan } = JSON.parse(read(CONTRACT) || '{}');
  if (visualPlan) entries.push([visualPlan, read(path.join(RUNTIME, visualPlan))]);
  return sha256(JSON.stringify(entries));
}

function verifyScripts(taskId) {
  const proof = JSON.parse(read(PROOF) || '{}');
  if (proof.taskId !== taskId) throw new Error('先通过测试预检');
  if (proof.hash !== scriptHash(proof.ids)) throw new Error('检测脚本已变化，请重新预检');
  return proof;
}

function checkWrite(file, role) {
  const state = taskState();
  if (!state.taskId || !['planning', 'standards', 'executing', 'checking', 'blocked'].includes(state.stage)) return;
  if (!file) throw new Error('未提供写入路径');
  const rel = path.relative(ROOT, path.resolve(ROOT, file));
  if (rel === '..' || rel.startsWith('../')) {
    if (role?.startsWith('cc-code:')) throw new Error('子任务禁止写入项目外');
    return;
  }
  let parent = ROOT;
  for (const part of rel.split('/')) {
    parent = path.join(parent, part);
    if (fs.lstatSync(parent, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('受管任务不经符号链接写入');
  }
  if (role === 'cc-code:runner' || state.stage === 'blocked') throw new Error('当前角色或阶段禁止写入');
  if (state.stage === 'standards') throw new Error('检测标准核定中，冻结稿与标准只读，禁止写入');
  if (state.stage === 'planning') {
    const name = state.chain;
    const plans = [`${name}.md`, `${name.replace(/^plan-/, 'patch-')}.md`];
    if (plans.some(p => rel === `.cc-code/.runtime/${p}`) || /^\.claude\/plans\/[^/]+\.md$/.test(rel)) return;
    throw new Error('需求确认前只能写当前阶段的计划稿，不能写业务或测试');
  }
  const contract = approved(state);
  if (contract.visualPlan && rel === '.cc-code/.runtime/' + contract.visualPlan && role === 'cc-code:checker' &&
      JSON.parse(read(PROOF) || '{}').taskId !== state.taskId) return;
  const script = /^\.cc-code\/test\/check\/([A-Z0-9]+)\/(A-\1-\d+)\.mjs$/.exec(rel);
  if (script && role !== 'cc-code:dev' && contract.regression.includes(script[1]) &&
      lintDir(PRD).modules.some(m => m.code === script[1] && m.asserts.includes(script[2]))) return;
  if (rel.startsWith('.cc-code/') || role === 'cc-code:checker' || !contract.write.some(p => matchPrefix(rel, p))) {
    throw new Error('不属于批准的业务路径或当前角色可写的断言脚本');
  }
  verifyScripts(state.taskId);
}

function verifyScope(state, beforeDev = false, manifest = snapshot(), delivery = false) {
  const contract = approved(state, delivery);
  const changed = manifestChanges(contract.manifest, manifest);
  const outside = changed.filter(f => !contract.write.some(p => matchPrefix(f, p)));
  if (outside.length) throw new Error(`超出批准范围：${outside.join('、')}`);
  const proof = JSON.parse(read(PROOF) || '{}');
  if (proof.taskId !== state.taskId) {
    if (!beforeDev) throw new Error('未通过本次任务的测试预检');
    if (changed.length) throw new Error(`测试预检前业务文件已变化：${changed.join('、')}`);
  }
  if (!beforeDev) verifyScripts(state.taskId);
  return contract;
}

function verifyRegistration(modules, sync) {
  const root = path.join(CC, 'test', 'check');
  const template = name => fs.readFileSync(path.join(PLUGIN, 'templates', name), 'utf8');
  if (read(path.join(root, 'check-lib.mjs')) !== template('check-lib.mjs')) throw new Error('检测公共库已变化');
  const runner = template('run.sh');
  for (const { code, asserts } of modules) {
    const dir = path.join(root, code);
    if (read(path.join(dir, 'run.sh')) !== runner) throw new Error(`${code} 检测运行器已变化`);
    const file = path.join(dir, 'covers.list');
    const body = read(file) || '';
    const missing = new Set(asserts);
    const current = [];
    for (const line of body.split('\n').filter(Boolean)) {
      const [id, fp, script, extra] = line.split('\t');
      if (sync && !asserts.includes(id)) continue;
      if (!missing.delete(id) || !fp || extra !== undefined || script !== `.cc-code/test/check/${code}/${id}.mjs`) {
        throw new Error(`${code} 检测清单与批准断言不符`);
      }
      current.push(line);
    }
    if (missing.size) throw new Error(`检测清单缺少：${[...missing].join('、')}`);
    const normalized = current.join('\n') + '\n';
    if (sync && body !== normalized) writeAtomic(file, normalized);
  }
}

function gateProof(phase, chain, codes) {
  const state = taskState();
  if (['planning', 'standards'].includes(state.stage)) throw new Error('尚未完成需求确认与标准核定');
  const delivery = phase === 'delivery';
  if (!state.taskId || (!state.project && !state.pendingApplied && !state.contractHash)) {
    if (fs.existsSync(CONTRACT) || fs.existsSync(path.join(RUNTIME, 'gate.json.sha256'))) throw new Error('受管任务的状态缺失');
    return 'unmanaged';
  }
  if (delivery ? state.stage !== 'done' : state.stage !== 'checking') throw new Error(delivery ? '任务尚未完成' : '不在检测阶段');
  const file = path.join(RUNTIME, 'gate.json');
  const body = read(file) || '{}';
  const gate = JSON.parse(body);
  const finish = delivery || phase === 'pass' || phase === 'done' || phase === 'review';
  if (phase === 'prepare' && resolveEntry(RUNTIME, state, gate).entry.failureRound) {
    const proof = JSON.parse(read(PROOF) || '{}');
    if (proof.taskId === state.taskId && proof.hash !== scriptHash(proof.ids)) {
      const problems = preflight();
      if (problems.length) throw new Error(problems.join('；'));
    }
  }
  const manifest = snapshot();
  const contract = verifyScope(state, false, manifest, delivery);
  const modules = (finish ? gate.modules || [] : codes.split(' ').filter(Boolean)).sort();
  if ((finish ? gate.chain : chain) !== state.chain || !modules.length) throw new Error('验收链路或范围不匹配');
  if (phase === 'prepare' && regress().list.some(code => !modules.includes(code))) throw new Error('验收范围缺少应回归模块');
  const idx = lintDir(PRD);
  const selected = idx.modules.filter(m => modules.includes(m.code));
  if (idx.errors.length || selected.length !== modules.length || selected.some(m => m.status === '挂起')) throw new Error('检测模块不可用');
  const ids = selected.flatMap(m => m.asserts);
  if (phase !== 'prepare') verifyRegistration(selected, phase === 'registered');
  const profile = loadProfile(ROOT);
  if (profile.errors.length) throw new Error('验收配置有误');
  const hash = sha256(JSON.stringify({ task: state.taskId, plan: state.plan, standards: state.standardsHash,
    modules, scripts: scriptHash(ids), business: manifest.split('\n').filter(l => !l.includes('\tSPEC:')),
    templates: ['check-lib.mjs', 'run.sh'].map(f => fs.readFileSync(path.join(PLUGIN, 'templates', f), 'utf8')),
    profile: profile.values, profileFile: read(path.join(CC, 'profile.json')), start: process.env.CC_START_CMD || '', node: process.version }));
  if (phase === 'run' || finish) {
    if (read(`${file}.sha256`) !== sha256(body) || gate.inputHash !== hash || gate.taskId !== state.taskId || gate.plan !== state.plan ||
        gate.result !== (finish ? 'pass' : 'prepared') || gate.total !== ids.length || gate.humanRequired ||
        (finish && (gate.measured !== ids.length || gate.passed !== ids.length || gate.failed?.length || !['ok', 'skip'].includes(gate.redgreen?.status)))) {
      throw new Error('验收证据缺失、过期或与本任务不匹配');
    }
  }
  if (finish && contract.regression.some(c => !modules.includes(c))) throw new Error('批准的模块未全部验收');
  if (finish && contract.visualPlan) {
    const receipt = phase === 'review' ? chain : gate.visual?.reviewed;
    verifyVisual(RUNTIME, gate, receipt);
    if (phase === 'review') {
      gate.visual.reviewed = receipt;
      const reviewed = JSON.stringify(gate, null, 2) + '\n';
      writeAtomic(file, reviewed);
      writeAtomic(file + '.sha256', sha256(reviewed));
    }
  }
  if (phase === 'done' || delivery) {
    if (selected.some(m => m.status === '待开发')) throw new Error('仍有未收尾模块');
    if (!delivery) checkScope('verify-manifest');
  }
  return hash;
}

// 交接只去重开发派单，不改模块状态、验收范围或测试证据。
const checkpointFile = code => path.join(RUNTIME, `checkpoint-${code}.json`);

function progressManifest() {
  const r = spawnSync('bash', [CHECK_SCOPE, 'checkpoint-manifest'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('无法核对交接范围');
  return r.stdout;
}

function checkpointBody(state, m, text, proof, answers) {
  const scope = text.split('\n').filter(line => line && m.write.some(p => matchPrefix(line.split('\t')[1], p))).sort();
  return JSON.stringify({ taskId: state.taskId, module: m.code, contract: state.contractHash,
    tests: proof.hash, files: sha256(JSON.stringify(scope)), answers: sha256(answers) });
}

function checkpoint(taskId, code) {
  const state = taskState();
  const args = loadBuildArgs();
  const m = args.modules.find(m => m.code === code);
  if (!taskId || taskId !== state.taskId || state.stage !== 'executing' || !m) throw new Error('任务或模块与待交接清单不一致');
  const text = progressManifest();
  verifyScope(state, false, text);
  writeAtomic(checkpointFile(code), checkpointBody(state, m, text, JSON.parse(read(PROOF)), args.answers));
}

function pendingModules(state, modules, answers) {
  if (state.stage !== 'executing' || !state.taskId || !modules.some(m => fs.existsSync(checkpointFile(m.code)))) return modules;
  try {
    const text = progressManifest();
    verifyScope(state, false, text);
    const proof = JSON.parse(read(PROOF));
    return modules.filter(m => read(checkpointFile(m.code)) !== checkpointBody(state, m, text, proof, answers));
  } catch { return modules; }
}

function buildArgs(args) {
  const state = taskState();
  const managed = !!state.taskId || ['planning', 'standards'].includes(state.stage);
  const contract = managed ? approved(state) : null;
  if (managed && args.includes('--codes')) fail('不允许改写已批准任务的模块范围', 1);
  const r = lintDir(PRD);
  if (r.errors.length) { printErrors('LINT=fail', r.errors); process.exit(1); }
  const all = r.modules;
  const byCode = new Map(all.map(m => [m.code, m]));
  const codesArg = argValue(args, '--codes');
  const want = codesArg ? new Set(splitList(codesArg)) : null;
  if (want) {
    const unknown = [...want].filter(c => !byCode.has(c));
    if (unknown.length) fail(`模块表里没有：${unknown.join('、')}`, 1);
  }
  const answersFile = argValue(args, '--answers');
  let answers = '';
  if (answersFile) {
    answers = read(path.resolve(ROOT, answersFile));
    if (answers === null) fail(`读不到 --answers 文件：${answersFile}`, 1);
  }
  const scriptsOnly = args.includes('--scripts-only');
  const inScope = m => contract ? contract.regression.includes(m.code) : (!want || want.has(m.code));
  const prdPath = m => `.cc-code/${m.file}`;
  const needDev = !scriptsOnly || (managed && state.stage === 'executing');
  const candidates = needDev ? all.filter(m => want ? want.has(m.code) : m.status === '待开发') : [];
  const remaining = pendingModules(state, candidates, answers);
  if (managed && scriptsOnly && remaining.length) fail('还有未交接的开发模块，不能跳过开发', 1);
  const modules = remaining.map(m => ({
    code: m.code,
    name: m.name,
    deps: m.deps,
    write: m.write,
    file: prdPath(m),
    asserts: m.asserts,
    common: COMMON_NAMES.has(m.name),
    contracts: m.deps.filter(d => byCode.has(d)).map(d => prdPath(byCode.get(d))),
    pages: pagesOf(m),
    apis: m.apis,
    assertRows: m.rows.map(a => rowOf(a)),
  }));
  if (contract) {
    const ids = all.filter(inScope).flatMap(m => m.asserts);
    writeAtomic(path.join(CHECK_DIR, 'assertions.list'), `${ids.join('\n')}\n`);
  } else checkScope('assertions');
  const kinds = new Map();
  for (const l of checkScope('covers').split(/\r?\n/)) {
    const mm = l.match(/^(NEW|STALE)\s+(A-[A-Za-z0-9]+-\d+)/);
    if (mm) kinds.set(mm[2], mm[1]);
  }
  // gate 登记前，已按新标准改写并通过本任务预检的脚本仍会被 covers 列为 STALE。
  let verified = new Set();
  if (contract && [...kinds.values()].includes('STALE')) {
    try { verified = new Set(verifyScripts(state.taskId).ids); } catch {}
  }
  for (const [id, kind] of kinds) {
    if (kind === 'NEW' ? hasScriptFile(id) : verified.has(id)) kinds.delete(id);
  }
  const scriptWork = [];
  const allPages = all.flatMap(pagesOf);
  for (const m of all) {
    if (!inScope(m)) continue;
    const list = m.rows.filter(a => kinds.has(a.id)).map(a => ({ id: a.id, kind: kinds.get(a.id), ...rowOf(a, true) }));
    for (let i = 0; i < list.length; i += PART_SIZE) {
      scriptWork.push({ code: m.code, file: prdPath(m), part: i / PART_SIZE + 1, asserts: list.slice(i, i + PART_SIZE), pages: m.pages.length ? pagesOf(m) : allPages, apis: m.apis });
    }
  }
  const design = path.join(CC, 'design.md');
  const profile = loadProfile(ROOT).values;
  return {
    ...(contract ? { taskId: state.taskId, standardsHash: state.standardsHash, regression: contract.regression, visualPlan: contract.visualPlan } : {}),
    projectRoot: ROOT,
    pluginRoot: PLUGIN,
    chain: state.chain || '',
    planArchive: state.plan || '',
    designFile: fs.existsSync(design) ? design : '',
    concurrency: profile['workflow.concurrency'],
    waitMs: profile['check.waitMs'],
    assertsPerTask: PART_SIZE,
    modules,
    scriptWork,
    answers,
    devAgentType: 'cc-code:dev',
    checkerAgentType: 'cc-code:checker',
  };
}

const BUILD_ARGS = path.join(RUNTIME, 'build-args.json');

function execArgs(args) {
  const full = buildArgs(args);
  const body = `${JSON.stringify(full, null, 2)}\n`;
  writeAtomic(BUILD_ARGS, body);
  if (full.taskId) writeAtomic(`${BUILD_ARGS}.sha256`, sha256(body));
  const wfDir = path.join(RUNTIME, 'workflows');
  fs.mkdirSync(wfDir, { recursive: true });
  for (const n of ['chain', 'build', 'fix']) fs.copyFileSync(path.join(PLUGIN, 'references', `${n}.workflow.js`), path.join(wfDir, `${n}.workflow.js`));
  return {
    taskId: full.taskId,
    projectRoot: full.projectRoot,
    pluginRoot: full.pluginRoot,
    chain: full.chain,
    planArchive: full.planArchive,
    designFile: full.designFile,
    visualPlan: full.visualPlan,
    concurrency: full.concurrency,
    waitMs: full.waitMs,
    assertsPerTask: full.assertsPerTask,
    devAgentType: full.devAgentType,
    checkerAgentType: full.checkerAgentType,
    runnerAgentType: 'cc-code:runner',
    answers: full.answers || '',
    ...compactWork(full),
  };
}

const cell = v => String(v === undefined || v === null ? '' : v).replace(/\|/g, '／').replace(/\s*\n\s*/g, ' ');

function assertTable(rows, withKind) {
  if (!rows.length) return '';
  const head = withKind ? '| 断言 | 写法 | 场景 | 前置 | 操作 | 期望 |\n| --- | --- | --- | --- | --- | --- |' : '| 断言 | 场景 | 前置 | 操作 | 期望 |\n| --- | --- | --- | --- | --- |';
  const line = a => `| ${[a.id, ...(withKind ? [a.kind === 'STALE' ? '原文改了，重写已有脚本' : '新写'] : []), a.scene, a.pre, a.op, a.expect].map(cell).join(' | ')} |`;
  return `${head}\n${rows.map(line).join('\n')}`;
}

function pagesText(pages) {
  if (!Array.isArray(pages) || !pages.length) return '（本模块没有页面）';
  return pages.map(p => {
    const els = Array.isArray(p.elements) ? p.elements : [];
    const table = els.length ? `\n| 元素 | testid | 说明 |\n| --- | --- | --- |\n${els.map(e => `| ${cell(e.name)} | ${cell(e.testid)} | ${cell(e.desc)} |`).join('\n')}` : '\n（没有元素表）';
    return `${p.code} ${p.name}${p.route ? `　路由：${p.route}` : ''}${table}`;
  }).join('\n\n');
}

function apisText(apis) {
  if (!Array.isArray(apis) || !apis.length) return '（本模块没有接口表）';
  return `| 方法 | 路径 | 用途 | 关键入参 | 关键出参 |\n| --- | --- | --- | --- | --- |\n${apis.map(a => `| ${[a.method, a.path, a.desc, a.input, a.output].map(cell).join(' | ')} |`).join('\n')}`;
}

function taskMissing(what) {
  console.log(`TASK=missing ${what}`);
  process.exit(1);
}

function loadBuildArgs() {
  const text = read(BUILD_ARGS);
  let a = null;
  if (text !== null) {
    try { a = JSON.parse(text); } catch { a = null; }
  }
  if (!a || typeof a !== 'object') throw new Error('先运行 spec.mjs exec-args');
  const state = taskState();
  if (state.taskId || a.taskId) {
    approved(state);
    if (a.taskId !== state.taskId || a.chain !== state.chain || a.planArchive !== state.plan || a.projectRoot !== ROOT ||
        a.standardsHash !== state.standardsHash || read(`${BUILD_ARGS}.sha256`) !== sha256(text)) throw new Error('任务单过期或已改动，重新取执行参数');
  }
  return a;
}

function devTask(a, m) {
  const root = a.projectRoot || ROOT;
  const P = a.pluginRoot || PLUGIN;
  const design = a.designFile || '';
  const rel = f => `${root}/${String(f || '').replace(/^\.\//, '')}`;
  const out = [`# 任务单：${m.code} ${m.name}`, '', `需求文件：${rel(m.file)}（规则与边界、原型图在里面）`, `总览：${root}/.cc-code/prd/${INDEX}`];
  if (design) out.push(`视觉数值：${design}`);
  const contracts = (Array.isArray(m.contracts) ? m.contracts : []).map(c => {
    if (typeof c === 'string') return rel(c);
    if (c && c.file) return `${c.code ? `${c.code} ` : ''}${rel(c.file)}`;
    return '';
  }).filter(Boolean);
  if (contracts.length) out.push(`依赖模块的需求文件（约定）：${contracts.join('、')}。它们是约定，按约定写（路由、接口方法与路径、数据字段照约定用）；对方可能正在同时开发，⛔ 等待对方完成、⛔ 改它的文件。`);
  out.push(`只准写：${(m.write || []).join('、')}`);
  if (m.common) {
    out.push('公共模块：是');
    out.push(`本模块是「公共」模块：负责脚手架、依赖声明、全局布局、路由注册${design ? `、按 ${design} 第九章生成各端主题文件（只放令牌，页面只引用它）` : ''}，以及检测依赖（有前端时把 npm 包 playwright 写进开发依赖）；写对依赖声明与 _index.md「项目命令」里安装 / 构建 / 启动 / 检测依赖命令需要的脚本配置。有中后台端时，用 bash ${P}/scripts/admin-base.sh <后台目录> 取 shadcn-admin 基座，规则见 ${P}/references/frontend.md 第三节。`);
  }
  const rows = Array.isArray(m.assertRows) ? m.assertRows : [];
  const ids = Array.isArray(m.asserts) ? m.asserts : [];
  if (rows.length) out.push('', '## 要实现的断言', '', assertTable(rows, false));
  else if (ids.length) out.push('', '## 要实现的断言', '', ids.join('、'));
  if (Array.isArray(m.pages) && m.pages.length) out.push('', '## 页面与元素 testid', '', pagesText(m.pages));
  if (Array.isArray(m.apis) && m.apis.length) out.push('', '## 接口', '', apisText(m.apis));
  if (a.answers) out.push('', '## 主会话的回答', '', String(a.answers).trimEnd());
  return `${out.join('\n')}\n`;
}

function mustTokensText(rows, pages) {
  const testids = [...new Set((Array.isArray(pages) ? pages : []).flatMap(p => (Array.isArray(p.elements) ? p.elements : []).map(e => e.testid)).filter(Boolean))];
  const toks = rows.map(a => [a.id, assertTokens({ act: a.op || '', expect: a.expect || '' }, testids).map(t => t.value)]);
  if (!toks.some(([, t]) => t.length)) return '';
  const lines = toks.map(([id, t]) => `| ${cell(id)} | ${t.length ? t.map(cell).join('、') : '（无）'} |`);
  return [
    '脚本体检会逐字查找下列记号，必须原样写在脚本源码里并真的参与判定。随机后缀接在记号后面（如 `U-Milk-${sfx}`），⛔ 把记号拆成变量拼接（如 `${U}-Milk`）——拆开后体检找不到，会被判脚本不合格。',
    '',
    '| 断言 | 必须原样出现 |',
    '| --- | --- |',
    ...lines,
  ].join('\n');
}

function scriptTask(a, w) {
  const root = a.projectRoot || ROOT;
  const per = a.assertsPerTask || PART_SIZE;
  const rows = Array.isArray(w.asserts) ? w.asserts : [];
  return [
    `# 检测脚本任务：${w.code}#${w.part}（本份 ${rows.length} 条，每份最多 ${per} 条）`,
    '',
    `脚本目录：${root}/.cc-code/test/check/${w.code}/`,
    '',
    '## 要写的断言',
    '',
    assertTable(rows, true),
    '',
    ...(mustTokensText(rows, w.pages) ? ['## 必须原样出现的记号', '', mustTokensText(rows, w.pages), ''] : []),
    '## 页面与元素 testid',
    '',
    pagesText(w.pages),
    '',
    '## 接口',
    '',
    apisText(w.apis),
    '',
  ].join('\n');
}

function taskCmd(args) {
  const [kind, code, part] = args;
  if (!['dev', 'script'].includes(kind) || !code || (kind === 'script' && !part)) fail('用法: spec.mjs task dev <模块码> | task script <模块码> <part>');
  let a;
  try {
    a = loadBuildArgs();
    if (kind === 'dev' && a.taskId) verifyScripts(a.taskId);
  } catch (e) { taskMissing(e.message); }
  if (kind === 'dev') {
    const m = (Array.isArray(a.modules) ? a.modules : []).find(x => x.code === code);
    if (!m) taskMissing(code);
    return devTask(a, m);
  }
  const w = (Array.isArray(a.scriptWork) ? a.scriptWork : []).find(x => x.code === code && String(x.part) === String(part));
  if (!w) taskMissing(`${code} ${part}`);
  return scriptTask(a, w);
}

const CONTRAST_PAIRS = [
  ['foreground', 'background'],
  ['primary-foreground', 'primary'],
  ['muted-foreground', 'background'],
  ['muted-foreground', 'muted'],
  ['danger', 'background'],
  ['secondary-foreground', 'secondary'],
  ['accent-foreground', 'accent'],
  ['destructive-foreground', 'destructive'],
];
const CONTRAST_MIN = 4.5;

function hexColor(v) {
  const m = String(v || '').match(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-fA-F])/);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1];
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}

function luminance(rgb) {
  const [r, g, b] = rgb.map(c => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function colorThemes(text) {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(l => /^#{2,3}\s/.test(l) && l.includes('色彩'));
  if (at < 0) return null;
  const t = tableAfter(lines, at + 1);
  if (!t) return null;
  const tokenCol = Math.max(0, t.header.findIndex(h => h.includes('令牌')));
  const dark = t.header.findIndex(h => h.includes('暗色'));
  let light = t.header.findIndex(h => h.includes('亮色'));
  if (light < 0) light = t.header.findIndex((h, i) => i !== tokenCol && i !== dark);
  return [['亮色', light], ['暗色', dark]].filter(([, col]) => col >= 0).map(([label, col]) => {
    const colors = new Map();
    for (const r of t.rows) {
      const token = (r.cells[tokenCol] || '').replace(/`/g, '').trim().replace(/^-+/, '').toLowerCase();
      const rgb = hexColor(r.cells[col]);
      if (token && rgb) colors.set(token, rgb);
    }
    return { label, colors };
  });
}

function contrastLow(text) {
  const themes = colorThemes(text);
  if (!themes) return null;
  const low = [];
  for (const { label, colors } of themes) {
    for (const [fg, bg] of CONTRAST_PAIRS) {
      if (!colors.has(fg) || !colors.has(bg)) continue;
      const ratio = contrastRatio(colors.get(fg), colors.get(bg));
      if (ratio < CONTRAST_MIN) low.push(`LOW ${fg}/${bg} ${ratio.toFixed(1)}:1 ${label}`);
    }
  }
  return low;
}

const CAPS_STOP = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'HTTP', 'HTTPS', 'JSON', 'HTML', 'CSS', 'URL', 'URI', 'API', 'UUID', 'ASCII', 'UTF8', 'TRUE', 'FALSE', 'NULL', 'TODO']);
const STATUS_HINT = /(返回|状态|响应|http|status|code)/i;
const WORDCH = 'A-Za-z0-9_-';

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWord(text, word) {
  return new RegExp(`(^|[^${WORDCH}])${escapeRe(word)}($|[^${WORDCH}])`).test(text);
}

function statusCodes(text) {
  const out = [];
  const re = /(?<![\d.])([2-5]\d\d)(?![\d.])/g;
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 10), m.index).split(/[，。；;,\n]/).pop();
    if (STATUS_HINT.test(before) || /[2-5]\d\d\s*(或|、|\/|和|与)\s*$/.test(before)) out.push(m[1]);
  }
  return out;
}

function errorCodes(text) {
  const out = [];
  for (const m of text.matchAll(/(?<![A-Za-z0-9_])[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*(?![A-Za-z0-9_])/g)) {
    const w = m[0];
    if (w.includes('_') ? /[A-Z]/.test(w) : (w.length >= 4 && /^[A-Z]+$/.test(w) && !CAPS_STOP.has(w))) out.push(w);
  }
  return out;
}

function assertTokens(a, testids) {
  const text = `${a.act}\n${a.expect}`;
  const list = [];
  for (const t of testids) if (hasWord(text, t)) list.push({ kind: 'testid', value: t });
  for (const m of a.expect.matchAll(/「([^」]+)」/g)) list.push({ kind: 'text', value: m[1] });
  for (const c of errorCodes(text)) list.push({ kind: 'code', value: c });
  for (const c of statusCodes(text)) list.push({ kind: 'status', value: c });
  const seen = new Set();
  return list.filter(t => !seen.has(t.value) && seen.add(t.value));
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function tokenIn(src, t) {
  if (t.kind === 'status') return new RegExp(`(?<![\\d.])${t.value}(?![\\d.])`).test(src);
  if (t.kind === 'text') return src.includes(t.value);
  return hasWord(src, t.value);
}

function lintScripts(args, strict = false) {
  const r = lintDir(PRD);
  if (r.errors.length) { printErrors('LINT=fail', r.errors); process.exit(1); }
  const all = args.flatMap(splitList);
  const ids = new Set(all.filter(x => /^A-/.test(x)));
  const codes = all.filter(x => !/^A-/.test(x));
  const want = codes.length ? new Set(codes) : null;
  if (want) {
    const unknown = [...want].filter(c => !r.modules.some(m => m.code === c));
    if (unknown.length) fail(`模块表里没有：${unknown.join('、')}`, 1);
  }
  if (ids.size) {
    const known = new Set(r.modules.flatMap(m => m.rows.map(a => a.id)));
    const unknown = [...ids].filter(i => !known.has(i));
    if (unknown.length) fail(`需求里没有这些断言：${unknown.join('、')}`, 1);
  }
  const problems = [];
  for (const m of r.modules) {
    if (want && !want.has(m.code)) continue;
    const testids = [...new Set(m.pages.flatMap(p => p.elements.map(e => e.testid)).filter(Boolean))];
    for (const a of m.rows) {
      if (ids.size && !ids.has(a.id)) continue;
      const src = read(path.join(CC, 'test', 'check', m.code, `${a.id}.mjs`));
      if (src === null) { problems.push(`MISSING ${a.id}`); continue; }
      const body = stripComments(src);
      if (strict) {
        if (!body.trim()) { problems.push(`EMPTY ${a.id}`); continue; }
        const syntax = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: src, encoding: 'utf8' });
        if (syntax.status !== 0) { problems.push(`SYNTAX ${a.id}`); continue; }
        if (!/from\s*['"]\.\.\/check-lib\.mjs['"]/.test(body) || !/\brun\s*\(/.test(body) || !/\b(?:api|page|freshApp)\s*\(/.test(body) || !/\bexpect\s*\(/.test(body)) {
          problems.push(`WEAK ${a.id} 需要 check-lib、run、应用访问与 expect 判定`);
        }
      }
      const lack = assertTokens(a, testids).filter(t => !tokenIn(body, t)).map(t => t.value);
      if (lack.length) problems.push(`WEAK ${a.id} 缺少：${lack.join('、')}`);
    }
  }
  return problems;
}

function preflight() {
  const state = taskState();
  const contract = verifyScope(state, true);
  const args = loadBuildArgs();
  if (!contract.regression.length || !args.taskId) throw new Error('没有已批准的检测任务');
  const r = lintDir(PRD);
  if (r.errors.length) return r.errors;
  const ids = r.modules.filter(m => contract.regression.includes(m.code)).flatMap(m => m.asserts);
  if (!ids.length) return ['没有可执行断言'];
  const hash = scriptHash(ids);
  const problems = lintScripts(ids, true);
  if (contract.visualPlan) {
    try {
      const cases = visualCases(read(path.join(RUNTIME, contract.visualPlan)));
      const paths = new Set(cases.map(c => c.path.split(/[?#]/)[0]));
      const routes = r.modules.filter(m => contract.regression.includes(m.code)).flatMap(m => m.pages.map(p => p.route));
      for (const route of new Set(routes)) {
        if (/^\/[\p{L}\p{N}_./%-]*$/u.test(route) && !paths.has(route)) problems.push('VISUAL 缺少页面：' + route);
      }
    }
    catch (e) { problems.push('VISUAL ' + e.message); }
    const old = JSON.parse(read(PROOF) || '{}');
    if (old.taskId === state.taskId && old.visualHash !== sha256(read(path.join(RUNTIME, contract.visualPlan)))) problems.push('已预检的视觉方案发生漂移');
  }
  for (const [file, hash] of Object.entries(contract.stale)) {
    if (hash === sha256(read(path.join(CC, file)))) problems.push(`STALE ${path.basename(file, '.mjs')} 标准已变更，测试未更新`);
  }
  if (hash !== scriptHash(ids)) problems.push('预检过程中检测脚本已变化');
  if (!problems.length) writeAtomic(PROOF, JSON.stringify({ taskId: state.taskId, ids, hash,
    visualHash: contract.visualPlan ? sha256(read(path.join(RUNTIME, contract.visualPlan))) : undefined }));
  return problems;
}

function regress(required = []) {
  const idx = loadIndex();
  if (idx.errors.length) { printErrors('LINT=fail', idx.errors); process.exit(1); }
  const modules = idx.modules;
  checkScope('scope');
  checkScope('assertions');
  const o = ownersOf(modules, fileLines(readList('changed.list')));
  const codes = new Set(modules.map(m => m.code));
  const asserted = new Set();
  for (const id of readList('assertions.list')) {
    const mm = id.trim().match(/^A-([A-Za-z0-9]+)-\d+$/);
    if (mm && codes.has(mm[1])) asserted.add(mm[1]);
  }
  const state = taskState();
  if (state.taskId && state.pendingApplied && ['executing', 'checking'].includes(state.stage)) {
    const contract = JSON.parse(read(CONTRACT) || '{}');
    if (contract.taskId !== state.taskId) fail('已批准范围缺失', 1);
    required = contract.regression;
  }
  return affected(modules, [...o.hit, ...asserted, ...required], o.escalate);
}

function oneLine(v) {
  return String(v ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '｜').trim();
}

function mdTable(head, rows) {
  if (!rows.length) return [];
  return [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map(r => `| ${r.map(c => oneLine(c) || '-').join(' | ')} |`)];
}

function sectionLines(text, word) {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(l => /^##\s/.test(l) && l.includes(word));
  if (at < 0) return [];
  const out = [];
  let fence = false;
  for (let i = at + 1; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) fence = !fence;
    if (!fence && /^##\s/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out;
}

function summaryLine(text) {
  const body = sectionLines(text, '需求摘要').map(l => l.trim()).filter(l => l && !l.startsWith('>') && !l.startsWith('|'));
  return body.join(' ') || '（无）';
}

function scriptState(code, ids) {
  const missing = ids.filter(id => !fs.existsSync(path.join(CC, 'test', 'check', code, `${id}.mjs`)));
  return { have: ids.length - missing.length, missing };
}

function lastCommit(modules) {
  const head = spawnSync('git', ['log', '-1', '--format=%h %s'], { cwd: ROOT, encoding: 'utf8' });
  if (head.status !== 0 || !head.stdout.trim()) return null;
  const r = spawnSync('git', ['-c', 'core.quotepath=off', 'show', '--numstat', '--no-renames', '--format=', 'HEAD'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return null;
  const files = [];
  for (const l of r.stdout.split(/\r?\n/)) {
    const m = l.match(/^(\S+)\t(\S+)\t(.+)$/);
    if (m) files.push({ add: m[1], del: m[2], file: m[3] });
  }
  const owner = f => {
    if (f.startsWith('.cc-code/test/check/')) return '检测脚本';
    if (f.startsWith('.cc-code/') || f.startsWith('.claude/') || /\.md$/i.test(f)) return '需求 / 文档';
    const o = ownersOfFile(modules, f);
    return o.length ? o.map(m => `${m.code}${COMMON_NAMES.has(m.name) ? '（公共）' : ''}`).join('、') : '无主';
  };
  return { head: head.stdout.trim(), files: files.map(x => ({ ...x, owner: owner(x.file) })), owners: ownersOf(modules, files.map(x => x.file)) };
}

const CONTEXT_FILE_CAP = 60;

function contextMd(args) {
  const diff = args.includes('--diff');
  const full = args.includes('--full');
  const want = args.filter(a => !a.startsWith('--')).flatMap(splitList);
  const out = ['# 规划资料', ''];
  const idxText = read(path.join(PRD, INDEX));
  let modules = [];
  if (idxText === null) {
    out.push(`需求目录还没有 prd/${INDEX}（首次规划：模块表由确认包写入）。`);
    if (want.length) fail(`模块表里没有：${want.join('、')}`, 1);
  } else {
    const idx = parseIndex(idxText);
    modules = idx.modules;
    const unknown = want.filter(c => !modules.some(m => m.code === c));
    if (unknown.length) fail(`模块表里没有：${unknown.join('、')}`, 1);
    const lint = lintDir(PRD);
    out.push(`需求摘要：${summaryLine(idxText)}`);
    out.push(lint.errors.length ? `需求体检：${lint.errors.length} 个问题（运行 spec.mjs lint 查看）` : '需求体检：LINT=ok', '');
    const detail = new Map();
    for (const m of modules) {
      const files = fileForCode(PRD, m.code);
      const text = files.length === 1 ? read(path.join(PRD, files[0])) : null;
      const pm = text === null ? { features: [], asserts: [], pages: [], apis: [] } : parseModule(text, m.code);
      detail.set(m.code, { file: files.length === 1 ? `prd/${files[0]}` : '', text, pm, scripts: scriptState(m.code, pm.asserts.map(a => a.id)) });
    }
    out.push('## 模块表', '');
    out.push(...mdTable(['码', '名称', '依赖', '写入路径', '状态', '断言', '检测脚本'], modules.map(m => {
      const d = detail.get(m.code);
      return [m.code, m.name, m.deps.join('、'), m.write.join(', '), m.status, String(d.pm.asserts.length), `已有 ${d.scripts.have} / 缺 ${d.scripts.missing.length}`];
    })));
    const cmds = sectionLines(idxText, '项目命令').map(cells).filter(Boolean).filter(r => !isSeparator(r));
    if (cmds.length > 1) out.push('', '## 项目命令', '', ...mdTable(cmds[0], cmds.slice(1)));
    if (full) out.push('', `## 原文 .cc-code/prd/${INDEX}`, '', '````markdown', idxText.trimEnd(), '````');
    for (const code of want) {
      const m = modules.find(x => x.code === code);
      const d = detail.get(code);
      out.push('', `## ${m.code} ${m.name}（${d.file ? `.cc-code/${d.file}` : '缺需求文件'}）`);
      if (!d.file) continue;
      if (full) {
        out.push('', '````markdown', d.text.trimEnd(), '````', '', `检测脚本：已有 ${d.scripts.have} / 缺 ${d.scripts.missing.length}${d.scripts.missing.length ? `（缺 ${d.scripts.missing.join('、')}）` : ''}`);
        continue;
      }
      for (const f of d.pm.features) {
        out.push('', `### ${f.id} ${f.title}`.trimEnd(), '', ...mdTable(['断言', '场景', '前置', '操作', '期望'], f.asserts.map(a => [a.id, a.scene, a.pre, a.act, a.expect])));
      }
      const els = d.pm.pages.flatMap(p => p.elements.map(e => [`${p.id} ${p.name}`, p.route, e.name, e.testid, e.desc]));
      if (d.pm.pages.length) out.push('', '### 页面元素', '', ...(els.length ? mdTable(['页面', '路由', '元素', 'testid', '说明'], els) : d.pm.pages.map(p => `- ${p.id} ${p.name} ${p.route}（无元素表）`)));
      if (d.pm.apis.length) out.push('', '### 接口', '', ...mdTable(['方法', '路径', '用途', '入参', '出参'], d.pm.apis.map(a => [a.method, a.path, a.desc, a.input, a.output])));
      const rules = sectionLines(d.text, '规则').filter(l => l.trim() && !l.trim().startsWith('>'));
      if (rules.length) out.push('', '### 规则与边界', '', ...rules);
      out.push('', `检测脚本：已有 ${d.scripts.have} / 缺 ${d.scripts.missing.length}${d.scripts.missing.length ? `（缺 ${d.scripts.missing.join('、')}）` : ''}`);
    }
  }
  if (diff) {
    const c = lastCommit(modules);
    if (c) {
      out.push('', `## 最近提交 ${c.head}`, '');
      out.push(...mdTable(['文件', '增', '删', '归属模块'], c.files.slice(0, CONTEXT_FILE_CAP).map(x => [x.file, x.add, x.del, x.owner])));
      if (c.files.length > CONTEXT_FILE_CAP) out.push(`…另有 ${c.files.length - CONTEXT_FILE_CAP} 个文件`);
      if (!c.files.length) out.push('（该提交没有文件改动）');
      if (modules.length) out.push('', `回归范围：MODULES=${(c.owners.escalate ? modules.map(m => m.code) : [...c.owners.hit]).join(',')} ESCALATE=${c.owners.escalate ? 'yes' : 'no'}`);
    }
  }
  out.push('', `确认包模板：${path.join(PLUGIN, 'templates', 'plan.md')}`, '');
  return out.join('\n');
}

const PACK = {
  mvp: [['references/chain.md', 'references/assertions.md'], ['references/plan-rules.md', 'references/frontend.md', 'templates/plan.md', 'templates/prd-index.md', 'templates/prd-module.md', 'templates/design.md']],
  feature: [['references/chain.md', 'references/assertions.md'], ['references/plan-rules.md', 'templates/plan.md', 'templates/prd-module.md']],
  debug: [['references/chain.md', 'references/assertions.md'], ['references/plan-rules.md', 'templates/plan.md', 'templates/prd-module.md']],
};
const PACK_FILES_CAP = 80;

function projectFiles() {
  const r = spawnSync('git', ['-c', 'core.quotepath=off', 'ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) return [];
  const all = r.stdout.split('\n').filter(Boolean).filter(f => !f.startsWith('.cc-code/'));
  return all.length > PACK_FILES_CAP ? [...all.slice(0, PACK_FILES_CAP), `…另有 ${all.length - PACK_FILES_CAP} 个`] : all;
}

function runState(args) {
  const r = spawnSync(process.execPath, [path.join(PLUGIN, 'scripts', 'state.mjs'), ...args], { cwd: ROOT, encoding: 'utf8' });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}

const RG_TEXT = { ok: null, green: null, skip: '跳过', unverified: '旧版无法核实', missing: '旧版检测脚本缺失', 'old-app-down': '旧版起不来' };

function filesBrief(files) {
  const list = (Array.isArray(files) ? files : []).filter(f => !f.startsWith('.cc-code/'));
  const spec = (Array.isArray(files) ? files : []).length - list.length;
  const tail = spec ? `；另有需求与检测脚本 ${spec} 个（.cc-code/）` : '';
  if (list.length <= 10) return `${list.length ? list.map(f => `\`${f}\``).join('、') : '无'}${tail}`;
  const dirs = new Map();
  for (const f of list) { const d = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : './'; dirs.set(d, (dirs.get(d) || 0) + 1); }
  return `${list.length} 个：${[...dirs].map(([d, n]) => `\`${d}\` ${n}`).join('、')}${tail}`;
}

function reportText() {
  const j = (() => { try { return JSON.parse(read(path.join(RUNTIME, 'report.json')) || 'null'); } catch { return null; } })();
  if (!j) return 'REPORT=missing 没有 .cc-code/.runtime/report.json\n';
  const rg = j.redgreen || {};
  const red = Array.isArray(rg.red) ? rg.red.length : 0;
  const green = Array.isArray(rg.green) ? rg.green.length : 0;
  const rgWhy = rg.status === 'skip' ? (j.chain === 'plan-mvp' ? '（plan-mvp 没有旧版本）' : j.result !== 'pass' ? '（检测没全过）' : '（没有新增断言）') : '';
  const rgLine = RG_TEXT[rg.status] ? `${RG_TEXT[rg.status]}${rgWhy}${rg.status === 'old-app-down' ? `（RED ${red}）` : ''}` : `RED ${red} / GREEN ${green}`;
  const existed = (String(j.note || '').match(/旧版本已具备：([^；]+)/) || [])[1] || '';
  const rows = [
    ['断言', `通过 ${j.passed ?? 0} / 共 ${j.total ?? 0}`],
    ['累计失败轮数', String(j.failureRound ?? j.fixRound ?? 0)],
    ['先红后绿', rgLine],
  ];
  const shadow = j.shadow;
  const prediction = !shadow ? '未获得预测对照' : shadow.mismatch ? '预测与实测不一致，已失效' : shadow.predicted ? '预测通过，实测通过' : '无历史命中';
  const measured = j.measured > 0 && j.measured === j.total ? `实测 ${j.measured}` : '未实测或实测不完整';
  rows.push(['验收证据', `${measured}，复用 0；${prediction}`]);
  if (j.visual) rows.push(['视觉验收', (j.visual.reviewed ? '实测及独立复核通过' : '未通过或未复核') + '，' + j.visual.count + ' 张截图：.cc-code/.runtime/' + j.visual.folder]);
  if (/^[a-f0-9]{64}$/.test(j.inputHash)) rows.push(['验收指纹', j.inputHash.slice(0, 12)]);
  if (Array.isArray(j.failureHistory) && j.failureHistory.length) {
    rows.push(['失败记录', j.failureHistory.map(h => `第 ${h.round} 轮 ${h.result} → ${h.next}`).join('；')]);
  }
  if (j.humanRequired) rows.push(['人工接管', 'HUMAN_REQUIRED，停止自动派发']);
  if (existed) rows.push(['旧版本已具备', existed]);
  if (Array.isArray(j.flaky) && j.flaky.length) rows.push(['重试才通过（不稳定）', j.flaky.join('、')]);
  if (j.commentStatus === 'warn' && Array.isArray(j.comments) && j.comments.length) rows.push(['注释警告', j.comments.slice(0, 5).join('、')]);
  rows.push(['改动文件', filesBrief(j.changedFiles)]);
  const idxText = read(path.join(PRD, INDEX)) || '';
  const cmds = sectionLines(idxText, '项目命令').map(cells).filter(Boolean).filter(r => !isSeparator(r));
  const cmd = k => { const r = cmds.find(c => (c[0] || '').trim() === k); return r ? (r[1] || '').trim() : ''; };
  const start = cmd('启动');
  const url = cmd('地址');
  const failed = Array.isArray(j.failed) ? j.failed : [];
  const pass = j.result === 'pass';
  const out = [
    `## 一、结果：${pass ? '通过' : '没通过'}`,
    '',
    `${j.scope || ''}。${j.note || ''}`,
    '',
    '| 项 | 内容 |',
    '| --- | --- |',
    ...rows.map(([a, b]) => `| ${a} | ${cell(b)} |`),
    '',
    '## 二、没通过或需要你定的',
    '',
    ...(failed.length ? [`- 修不好的断言：${failed.join('、')}`] : []),
    '%%EXTRA%%',
    '',
    '## 三、怎么看效果',
    '',
    `- 启动：${start ? `\`${start}\`` : '见 .cc-code/prd/_index.md「项目命令」'}${url ? `，打开 ${url}` : ''}`,
    '',
    '## 四、下一步',
    '',
    pass ? '- 全部通过：由你决定是否运行 `/cc-code:pr`' : j.humanRequired ? '- 已停止自动处理。请人工核对失败证据和检测标准，不要重开任务重置轮数。' : '- 有没通过的：改需求用 `/cc-code:plan-feature`，继续修用 `/cc-code:plan-debug`',
  ];
  return `${out.join('\n')}\n`;
}

function selfRun(args) {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { cwd: ROOT, encoding: 'utf8' });
  return { ok: r.status === 0, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function gateStart(args) {
  const out = [];
  try {
    const state = taskState();
    if (state.taskId || ['planning', 'standards'].includes(state.stage)) verifyScope(state);
  } catch (e) { return `STATE=fail ${e.message}\n`; }
  const si = args.indexOf('--suspend');
  for (const c of si >= 0 ? splitList(args[si + 1]) : []) {
    const r = selfRun(['set-status', c, '挂起']);
    out.push(r.ok ? `SUSPEND=${c}` : `SUSPEND_FAIL=${c} ${r.stderr.trim().split(/\r?\n/)[0] || ''}`);
  }
  if (out.some(line => line.startsWith('SUSPEND_FAIL='))) return `${out.join('\n')}\n`;
  if (args.includes('--advance')) {
    const st = runState(['advance', 'checking']);
    out.push(st.ok ? 'STATE=checking' : `STATE=fail ${st.out.split(/\r?\n/)[0] || ''}`);
    if (!st.ok) return `${out.join('\n')}\n`;
  }
  const rg = selfRun(['regress']);
  if (!rg.ok) {
    out.push(...rg.stdout.trim().split(/\r?\n/).filter(Boolean), `REGRESS=fail ${rg.stderr.trim().split(/\r?\n/)[0] || ''}`);
    return `${out.join('\n')}\n`;
  }
  out.push(...rg.stdout.trim().split(/\r?\n/).filter(Boolean));
  const md = selfRun(['modules']);
  if (md.ok) {
    try { out.push(`MODULES_JSON=${JSON.stringify(JSON.parse(md.stdout))}`); } catch {}
  }
  const line = out.find(l => l.startsWith('MODULES=')) || 'MODULES=';
  const mods = line.slice(8).split(',').filter(Boolean);
  if (!mods.length) return `${out.join('\n')}\n`;
  const g = spawnSync('bash', [CHECK_SCOPE, 'gate', '--stage', 'prepare', ...mods], { cwd: ROOT, encoding: 'utf8' });
  out.push(...(g.stdout || '').trim().split(/\r?\n/).filter(Boolean));
  return `${out.join('\n')}\n`;
}

function planPack(kind, part) {
  const parts = PACK[kind];
  if (!parts) return `PACK=unknown ${kind}\n`;
  const which = part === '1' ? [0] : part === '2' ? [1] : [0, 1];
  if (!fs.existsSync(CC)) return which.includes(0) ? 'PACK=no-project 还没有 .cc-code/：告诉开发者先运行 /cc-code:init，结束\n' : '';
  const out = [];
  if (which.includes(0)) {
    out.push(`PACK=ok CHAIN=plan-${kind}（只读，未启动任务）`, `插件根：${PLUGIN}（下文路径都相对它）`);
  }
  for (const i of which) {
    for (const f of parts[i]) {
      const t = read(path.join(PLUGIN, f));
      if (t !== null) out.push('', `===== ${f} =====`, '', t.trimEnd());
    }
  }
  if (which.includes(1)) {
    const args = kind === 'mvp' ? [] : ['--diff'];
    let ctx;
    try { ctx = contextMd(args); } catch (e) { ctx = `context 失败：${e.message}`; }
    out.push('', `===== spec.mjs context${args.length ? ' --diff' : ''} =====`, '', ctx.trimEnd());
    if (kind === 'debug') {
      const g = spawnSync('git', ['-c', 'core.quotepath=off', 'show', '--format=%h %s', '--no-color', '--unified=2', 'HEAD', '--', '.', ':(exclude).cc-code', ':(exclude)package-lock.json', ':(exclude)pnpm-lock.yaml', ':(exclude)yarn.lock'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      const t = g.status === 0 ? (g.stdout || '').trimEnd() : '';
      if (t) out.push('', '===== 最近一次提交的改动（git show HEAD，不含 .cc-code 与锁文件；bug 常出在这里，⛔ 再跑 git show） =====', '', '```diff', t.length > 6000 ? `${t.slice(0, 6000)}\n…（超过 6000 字已截断，需要时再看具体文件）` : t, '```');
    }
    const designNow = kind === 'mvp' ? null : read(path.join(CC, 'design.md'));
    if (designNow !== null) out.push('', '===== .cc-code/design.md（当前全文，只改视觉时直接按它写 edit 补丁） =====', '', designNow.trimEnd());
    const files = projectFiles();
    const ignore = read(path.join(ROOT, '.gitignore'));
    out.push('', '===== 项目文件（git 跟踪与未忽略，不含 .cc-code/） =====', '', files.length ? files.join('\n') : '（没有文件）');
    if (ignore !== null) out.push('', '.gitignore：', '', ignore.trimEnd());
    out.push('', `检测公共库：.cc-code/test/check/check-lib.mjs（init 已放好；接口见 assertions.md 与检测员说明，⛔ 规划时去读它）`);
  }
  out.push('');
  return out.join('\n');
}

const SUMMARY_RE = /<!-- cc-code:summary -->[\s\S]*?<!-- cc-code:summary-end -->/;
const SUMMARY_SLOT = /^<!-- 脚本生成区.*-->[ \t]*$/m;

function writeSummary(file, md) {
  const abs = path.resolve(ROOT, file);
  const text = read(abs);
  const block = `<!-- cc-code:summary -->\n${md.trimEnd()}\n<!-- cc-code:summary-end -->`;
  let next = null;
  if (SUMMARY_RE.test(text)) next = text.replace(SUMMARY_RE, () => block);
  else if (SUMMARY_SLOT.test(text)) next = text.replace(SUMMARY_SLOT, () => block);
  else {
    const at = text.search(/^## [^\n]*待确认/m);
    if (at < 0) return false;
    next = `${text.slice(0, at)}${block}\n\n${text.slice(at)}`;
  }
  writeAtomic(abs, next);
  return true;
}

const DRAFT_CHAINS = { 'plan-feature': 'agent-feature', 'plan-debug': 'check-fix' };

function draftBlocks(codes) {
  const idxText = read(path.join(PRD, INDEX));
  if (idxText === null) fail(`缺少 .cc-code/prd/${INDEX}`, 1);
  const idx = parseIndex(idxText);
  if (idx.errors.length) { printErrors('LINT=fail', idx.errors); process.exit(1); }
  const unknown = codes.filter(c => !idx.modules.some(m => m.code === c));
  if (unknown.length) fail(`模块表里没有：${unknown.join('、')}`, 1);
  const lines = [...idx.lines];
  for (const m of idx.modules) {
    if (!codes.includes(m.code)) continue;
    const row = cells(lines[m.line - 1]);
    row[idx.ci.status] = '待开发';
    lines[m.line - 1] = `| ${row.join(' | ')} |`;
  }
  const blocks = new Map([[`prd/${INDEX}`, lines.join('\n').trimEnd()]]);
  for (const c of codes) {
    const files = fileForCode(PRD, c);
    if (files.length !== 1) fail(`模块 ${c} 的需求文件应恰好一个，实际 ${files.length} 个`, 1);
    blocks.set(`prd/${files[0]}`, read(path.join(PRD, files[0])).trimEnd());
  }
  return blocks;
}

const FIX_SKELETON = '| 项 | 内容 |\n| --- | --- |\n| 问题在哪 | |\n| 原因 | |\n| 改法 | |\n| 影响范围 | |\n| 回归断言 | |';
const CONFIRM_SKELETON = '| 我替你定了 | 依据 | 想改就说 |\n| --- | --- | --- |';

function renderDraft(chain, p) {
  const blocks = [...p.blocks].map(([f, c]) => `<!-- cc-code:file ${f} -->\n${c.trimEnd()}\n<!-- cc-code:end -->`);
  return [
    p.title || '# 确认包：（一句话标题）', '', `链路：${chain}`, `执行：${p.exec || DRAFT_CHAINS[chain]}`, `前端改动：${p.frontend || '无'}`, '',
    '## 一、逻辑图', '', p.logic || '（在这里写 ASCII 逻辑图，放进代码块）', '',
    '## 二、原型图', '', p.proto || '（前端改动为「有」时：改动页面的原型写在下面模块文件的 P 编号下；只改视觉也要给出受影响页面的 ASCII 原型或改前/改后示意）', '',
    '<!-- 脚本生成区：改完需求明细后运行 spec.mjs summary <计划文件> --write，替换本行 -->', '',
    '## 三、待确认', '', p.confirm || CONFIRM_SKELETON, '',
    ...(chain === 'plan-debug' ? ['## 修复方案', '', p.fix || FIX_SKELETON, ''] : []),
    '## 四、需求明细', '', p.note || '> 下面是受影响文件的当前全文，模块状态已改为「待开发」。', '',
    blocks.join('\n\n'), '',
  ].join('\n');
}

function draftCodes(args) {
  return args.slice(1).filter((a, i, all) => !a.startsWith('--') && !['--out', '--patch'].includes(all[i - 1])).flatMap(splitList);
}

function draftPlan(args) {
  const chain = args[0];
  const out = argValue(args, '--out');
  if (!DRAFT_CHAINS[chain] || !out) fail('用法: spec.mjs draft <plan-feature|plan-debug> <模块码...> --out <计划文件> [--print]');
  const codes = draftCodes(args);
  const blocks = draftBlocks(codes);
  const text = renderDraft(chain, { blocks, note: '> 下面是受影响文件的当前全文，模块状态已改为「待开发」。只用 Edit 改要改的行，⛔ 整份重写；用不到的模块文件块整块删掉。' });
  writeAtomic(path.resolve(ROOT, out), text);
  const head = `DRAFT=${out} 模块 ${codes.join('、') || '（只有总览）'}：状态已改为待开发`;
  if (!args.includes('--print')) return `${head}；Read 一次后只 Edit 改动处（标题、逻辑图、待确认${chain === 'plan-debug' ? '、修复方案' : ''}、需求行），再跑 summary --write\n`;
  const body = [...blocks].map(([f, c]) => `===== ${f}（当前全文）=====\n\n${c}`).join('\n\n');
  return `${head}。下面是这些文件的当前全文；不用 Read 草稿，按「补丁」写法只写改动处，再跑 assemble（它会拼装、写对比表并自查）\n\n${body}\n`;
}

const HUNK_RE = /<{7}[^\n]*\n([\s\S]*?)\n={7}[^\n]*\n([\s\S]*?)\n?>{7}[^\n]*/g;

function parsePatch(text) {
  const edits = [];
  const files = [];
  const errors = [];
  let rest = text.replace(/<!--\s*cc-code:edit\s+(\S+)\s*-->\r?\n([\s\S]*?)<!--\s*cc-code:end\s*-->/g, (_, f, body) => {
    const hunks = [...body.matchAll(HUNK_RE)].map(m => ({ old: m[1], new: m[2] }));
    if (!hunks.length) errors.push(`${f} 的 edit 块里没有「<<<<<<< 原文 / ======= / >>>>>>> 改后」段`);
    edits.push({ path: f, hunks });
    return '';
  });
  rest = rest.replace(/<!--\s*cc-code:file\s+(\S+)\s*-->\r?\n([\s\S]*?)<!--\s*cc-code:end\s*-->/g, (_, f, body) => {
    files.push({ path: f, content: body.replace(/\s+$/, '') });
    return '';
  });
  if (/<!--\s*cc-code:(edit|file)\s/.test(rest)) errors.push('补丁里有没闭合的 <!-- cc-code:edit / file --> 块（缺 <!-- cc-code:end -->）');
  const title = (rest.match(/^# 确认包[：:].*$/m) || [])[0] || '';
  const exec = (rest.match(/^执行[：:]\s*(\S+)/m) || [])[1] || '';
  const frontend = (rest.match(/^前端改动[：:]\s*(\S+)/m) || [])[1] || '';
  const secs = {};
  const lines = rest.split(/\r?\n/);
  let cur = null;
  for (const l of lines) {
    const h = l.match(/^##\s+(.*)$/);
    if (h) {
      const key = ['逻辑图', '原型图', '待确认', '修复方案'].find(k => h[1].includes(k)) || null;
      cur = key;
      if (key) secs[key] = [];
      continue;
    }
    if (cur) secs[cur].push(l);
  }
  const body = k => (secs[k] ? secs[k].join('\n').trim() : '');
  return { title, exec, frontend, logic: body('逻辑图'), proto: body('原型图'), confirm: body('待确认'), fix: body('修复方案'), edits, files, errors };
}

function countOf(text, sub) {
  let n = 0;
  for (let i = text.indexOf(sub); i >= 0; i = text.indexOf(sub, i + sub.length)) n++;
  return n;
}

function assemblePlan(args) {
  const chain = args[0];
  const out = argValue(args, '--out');
  const patchFile = argValue(args, '--patch');
  if (!DRAFT_CHAINS[chain] || !out || !patchFile) fail('用法: spec.mjs assemble <plan-feature|plan-debug> <模块码...> --patch <补丁文件> --out <计划文件>');
  const patchText = read(path.resolve(ROOT, patchFile));
  if (patchText === null) fail(`ASSEMBLE=fail 读不到补丁文件：${patchFile}`, 1);
  const p = parsePatch(patchText);
  const idx0 = parseIndex(read(path.join(PRD, INDEX)) || '');
  const known = new Set((idx0.modules || []).map(m => m.code));
  const touched = [...p.edits, ...p.files].map(x => x.path);
  const extra = touched.map(f => (f.match(/^prd\/([A-Z][A-Z0-9]{1,5})-/) || [])[1]).filter(c => c && known.has(c));
  const design = touched.includes('design.md');
  const common = design ? (idx0.modules || []).filter(m => COMMON_NAMES.has(m.name)).map(m => m.code) : [];
  const codes = [...new Set([...draftCodes(args), ...extra, ...common])];
  const blocks = draftBlocks(codes);
  if (p.edits.some(e => e.path === 'design.md')) {
    const t = read(path.join(CC, 'design.md'));
    if (t !== null) blocks.set('design.md', t.trimEnd());
  }
  const errors = [...p.errors];
  for (const e of p.edits) {
    if (!blocks.has(e.path)) { errors.push(`edit 的 ${e.path} 不是已有文件：只能 edit prd/${INDEX}、已有模块文件与 design.md；新文件用 cc-code:file 整块写`); continue; }
    let t = blocks.get(e.path);
    for (const h of e.hunks) {
      const n = countOf(t, h.old);
      if (n !== 1) { errors.push(`${e.path}：原文段${n ? `出现了 ${n} 次，要多带一行上下文使它唯一` : '找不到，要从当前全文原样复制（含空格与标点）'}：「${cut1(h.old)}」`); continue; }
      t = t.replace(h.old, () => h.new);
    }
    blocks.set(e.path, t);
  }
  for (const f of p.files) blocks.set(f.path, f.content);
  if (errors.length) {
    printErrors('ASSEMBLE=fail', errors);
    console.log('（以上是补丁的全部问题，一次改完再跑；计划文件没有写）');
    process.exit(1);
  }
  writeAtomic(path.resolve(ROOT, out), renderDraft(chain, { ...p, blocks, note: '> 下面是本次改动后的需求文件全文。' }));
  console.log(`ASSEMBLE=ok ${out}`);
  const r = selfRun(['summary', out, '--write']);
  process.stdout.write(r.stdout);
  process.exit(r.ok ? 0 : 1);
}

function cut1(s) {
  const v = String(s).replace(/\s+/g, ' ').trim();
  return v.length > 60 ? `${v.slice(0, 60)}…` : v;
}

function planSlug(text) {
  const m = String(text || '').match(/^#\s*确认包\s*[：:]\s*(.+)$/m);
  if (!m) return '';
  const t = [...m[1].replace(/[\\/:*?"<>|`'#%&{}$!@=+^~\[\]()（）【】「」『』《》，。、；：？！“”‘’,.;\s]+/g, '-').replace(/^-+|-+$/g, '')].slice(0, 20).join('').replace(/-+$/, '');
  return t ? `-${t}` : '';
}

const ENTRY = { 'agent-mvp': ['executing', 'mvp'], 'agent-feature': ['executing', 'feature'], 'agent-uiux': ['executing', 'uiux'], 'check-fix': ['checking', ''] };

function execEntry(name) {
  const e = ENTRY[name];
  if (!e) return `EXEC=refused 未知命令 ${name}\n`;
  const st = runState(['require', e[0], ...(e[0] === 'executing' ? ['--exec', name] : [])]);
  if (!st.ok) return `EXEC=refused ${st.out}\n`;
  let mode = e[1];
  const args = [];
  if (name === 'check-fix') {
    args.push('--scripts-only');
    let s = {};
    try { s = JSON.parse(read(path.join(RUNTIME, 'state.json')) || '{}'); } catch { s = {}; }
    mode = s.chain === 'plan-debug' ? 'debug' : 'check';
  }
  if (name === 'agent-uiux') {
    const f = path.join(RUNTIME, 'answers-uiux.md');
    writeAtomic(f, '本次只改视觉，功能与 testid 不变\n');
    args.push('--answers', f);
  }
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'exec-args', ...args], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) return `EXEC=refused 取执行参数失败：${`${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(0, 12).join('；')}\n`;
  return `EXEC=ok mode=${mode}\nARGS=${r.stdout.trim()}\n`;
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
    const state = taskState();
    const text = read(rest[0]);
    if (state.taskId || state.stage) {
      const v = verifyPendingPlan(ROOT, text, state);
      if (!v.ok || !['--verified-standards', '--confirmed-standards'].includes(rest[1])) {
        printErrors('APPLY=fail', [...v.reasons, '必须由状态脚本核定完整检测标准']);
        process.exit(1);
      }
      const check = verifyStandards(ROOT, fs.readFileSync(0, 'utf8'), state);
      if (!check.ok) { printErrors('APPLY=fail', check.reasons); process.exit(1); }
    }
    const r = checkPlan(rest[0], text);
    if (!r.ok) { printErrors('APPLY=fail', r.errors); process.exit(1); }
    const base = baseOf(r.plan);
    const manifest = state.taskId ? snapshot() : null;
    // 在覆盖需求基线前确认存档目录可用，目录异常时可在修复后续核。
    fs.mkdirSync(path.join(CC, 'plans'), { recursive: true });
    for (const f of r.plan.files) writeAtomic(path.join(CC, f.path), f.content);
    writeAtomic(path.join(RUNTIME, 'base.json'), `${JSON.stringify(base, null, 2)}\n`);
    const stem = path.join(CC, 'plans', `${stamp()}-${r.plan.meta.chain}${planSlug(text)}`);
    let archived = `${stem}.md`;
    for (let n = 2; fs.existsSync(archived); n++) archived = `${stem}-${n}.md`;
    writeAtomic(archived, text);
    if (state.taskId) {
      const all = lintDir(PRD).modules;
      const targets = all.filter(m => m.status === '待开发');
      const required = targets.some(m => COMMON_NAMES.has(m.name)) || !targets.length ? all : targets;
      const regression = regress(required.map(m => m.code)).list;
      const ids = all.filter(m => regression.includes(m.code)).flatMap(m => m.asserts);
      writeAtomic(path.join(CHECK_DIR, 'assertions.list'), `${ids.join('\n')}\n`);
      const stale = {};
      for (const line of checkScope('covers').split('\n')) {
        const m = line.match(/^STALE (A-([A-Z0-9]+)-\d+) /);
        if (!m) continue;
        const file = `test/check/${m[2]}/${m[1]}.mjs`;
        stale[file] = sha256(read(path.join(CC, file)));
      }
      writeAtomic(CONTRACT, JSON.stringify({ taskId: state.taskId, chain: state.chain, exec: r.plan.meta.exec,
        plan: path.relative(ROOT, archived), inputHash: inputHash(ROOT), baseHash: sha256(read(path.join(RUNTIME, 'base.json'))),
        visualPlan: r.plan.meta.frontend === '有' ? 'visual-' + state.taskId + '.json' : undefined,
        write: targets.flatMap(m => m.write), regression, stale, manifest }));
    }
    console.log(`APPLY=ok files=${r.plan.files.length}`);
    console.log(`CHAIN=${r.plan.meta.chain}`);
    console.log(`EXEC=${r.plan.meta.exec}`);
    console.log(`FRONTEND=${r.plan.meta.frontend}`);
    console.log(`ARCHIVE=${path.relative(ROOT, archived)}`);
    console.log(`BASE=${base.commit || 'null'}`);
    console.log(`BASE_ASSERTS=${base.asserts.join(',')}`);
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
    const { modules } = loadIndex();
    const o = ownersOf(modules, readFileArgs(rest));
    const list = o.escalate ? modules.map(m => m.code) : [...o.hit];
    console.log(`MODULES=${list.join(',')}`);
    console.log(`ESCALATE=${o.escalate ? 'yes' : 'no'}`);
    for (const u of o.unowned) console.log(`UNOWNED=${u}`);
    process.exit(0);
  }
  case 'regress': {
    const r = regress();
    console.log(`MODULES=${r.list.join(',')}`);
    console.log(`ESCALATE=${r.escalate ? 'yes' : 'no'}`);
    console.log(`SUSPENDED=${r.suspended.join(',')}`);
    process.exit(0);
  }
  case 'build-args':
  case 'exec-args': {
    try {
      console.log(cmd === 'build-args' ? JSON.stringify(buildArgs(rest), null, 2) : JSON.stringify(execArgs(rest)));
    } catch (e) { fail(e.message, 1); }
    break;
  }
  case 'checkpoint': {
    try {
      checkpoint(rest[0], rest[1]);
      console.log(`CHECKPOINT=ok ${rest[1]}`);
    } catch (e) { fail(`CHECKPOINT=refused ${e.message}`, 1); }
    break;
  }
  case 'task': {
    process.stdout.write(taskCmd(rest));
    process.exit(0);
  }
  case 'contrast': {
    const file = rest[0] ? path.resolve(ROOT, rest[0]) : path.join(CC, 'design.md');
    const text = read(file);
    const low = text === null ? null : contrastLow(text);
    if (!low) { console.log('CONTRAST=skip'); process.exit(0); }
    for (const l of low) console.log(l);
    console.log(low.length ? `CONTRAST=low ${low.length}` : 'CONTRAST=ok');
    process.exit(0);
  }
  case 'visual-run': {
    try {
      const state = taskState();
      const { visualPlan } = approved(state);
      if (visualPlan) {
        verifyScripts(state.taskId);
        await runVisual(RUNTIME, read(path.join(RUNTIME, visualPlan)), rest[0], rest[1]);
      }
    } catch (e) { fail('视觉实测失败：' + e.message, 1); }
    break;
  }
  case 'gate-proof': {
    try { console.log(gateProof(...rest)); } catch (e) { fail(`验收核对失败：${e.message}`, 1); }
    break;
  }
  case 'check-write': {
    try { checkWrite(...rest); } catch (e) { fail(e.message, 1); }
    break;
  }
  case 'verify-scope': {
    try {
      const state = taskState();
      if (state.taskId || ['planning', 'standards'].includes(state.stage)) verifyScope(state);
      console.log(`SCOPE=${state.taskId ? 'ok' : 'unmanaged'}`);
    } catch (e) { fail(`SCOPE=fail ${e.message}`, 1); }
    break;
  }
  case 'preflight': {
    let problems;
    try { problems = preflight(); } catch (e) { problems = [e.message]; }
    if (problems.length) {
      const prior = JSON.parse(read(PROOF) || '{}');
      if (prior.visualHash) writeAtomic(PROOF, JSON.stringify({ ...prior, hash: null }));
      else fs.rmSync(PROOF, { force: true });
      printErrors('PREFLIGHT=fail', problems);
      process.exit(1);
    }
    console.log('PREFLIGHT=ok');
    break;
  }
  case 'lint-scripts': {
    const problems = lintScripts(rest);
    if (!problems.length) { console.log('LINT=ok'); process.exit(0); }
    for (const l of problems) console.log(l);
    console.log(`LINT=fail weak=${problems.filter(l => l.startsWith('WEAK')).length} missing=${problems.filter(l => l.startsWith('MISSING')).length}`);
    process.exit(1);
  }
  case 'summary': {
    if (!rest[0]) fail('用法: spec.mjs summary <计划文件> [--write]');
    const r = summarize(rest[0]);
    if (!r.ok) {
      const c = read(rest[0]) === null ? { errors: [] } : checkPlan(rest[0]);
      printErrors('SUMMARY=fail', [...new Set([...r.errors, ...(c.errors || []).filter(e => !e.includes('修改对比表'))])]);
      console.log('（以上是这份确认包的全部问题，一次改完再跑）');
      process.exit(1);
    }
    process.stdout.write(r.md);
    if (!rest.includes('--write')) process.exit(0);
    if (!writeSummary(rest[0], r.md)) { console.log('\nSUMMARY=fail 计划里找不到脚本生成区，也没有「待确认」一节，写不进去'); process.exit(1); }
    const c = checkPlan(rest[0]);
    if (c.ok) { console.log('\nSUMMARY=written\nPLAN=ok'); process.exit(0); }
    console.log('\nSUMMARY=written');
    printErrors('PLAN=fail', c.errors);
    process.exit(1);
  }
  case 'plan-pack': {
    process.stdout.write(planPack(rest[0], rest[1]));
    process.exit(0);
  }
  case 'draft': {
    process.stdout.write(draftPlan(rest));
    process.exit(0);
  }
  case 'assemble': {
    assemblePlan(rest);
    break;
  }
  case 'report-text': {
    process.stdout.write(reportText());
    process.exit(0);
  }
  case 'gate-start': {
    process.stdout.write(gateStart(rest));
    process.exit(0);
  }
  case 'exec-entry': {
    process.stdout.write(execEntry(rest[0]));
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
    const state = taskState();
    let contract;
    if (state.taskId) {
      try {
        contract = approved(state);
        if (status === '已完成') gateProof('pass');
      } catch (e) { fail(e.message, 1); }
      if (m.status !== status && (m.status !== '待开发' || !contract.regression.includes(code))) fail('不能改写批准范围外的模块状态', 1);
    }
    const lines = idx.lines;
    const row = cells(lines[m.line - 1]);
    row[idx.ci.status] = status;
    lines[m.line - 1] = `| ${row.join(' | ')} |`;
    writeAtomic(file, lines.join('\n'));
    if (contract) {
      const body = JSON.stringify({ ...contract, inputHash: inputHash(ROOT) });
      writeAtomic(CONTRACT, body);
      writeAtomic(path.join(RUNTIME, 'state.json'), `${JSON.stringify({ ...state, contractHash: sha256(body) }, null, 2)}\n`);
    }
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
  case 'context': {
    process.stdout.write(contextMd(rest));
    process.exit(0);
  }
  default:
    fail('用法: spec.mjs context [模块码...] [--diff] [--full] | check-plan|summary|meta <计划文件> | apply-plan <计划文件> [--verified-standards] | preflight | verify-scope | lint | modules [--status 状态] [--codes A,B] | build-args [--codes A,B] [--scripts-only] [--answers <文件>] | exec-args [--codes A,B] [--scripts-only] [--answers <文件>] | task dev <模块码> | task script <模块码> <part> | contrast [design.md] | lint-scripts [模块码...] | owners [文件...] | regress | set-status <模块码> <状态> | asserts <模块码>');
}
