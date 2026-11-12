#!/usr/bin/env node
/**
 * cc-code spec-lint — active 规格文件的确定性体检（零 LLM、零 npm 依赖、只读）
 *
 * 用法: node spec-lint.mjs <project_root> [--mode draft|gate] [--only prd,ux,design,status,tasks,encoding]
 *   draft: 模板占位 / 未填内容记 warning；gate: 一律 error。
 * 只查「形态与结构」：编码、必需文件、编号格式、五态齐全、testid 唯一、视觉字面量越界、
 *   status↔design 状态映射、增量残留、任务号格式、全局 F 号水位一致。
 * 不判断业务合理性 / 美学（那是人 / agent 的事）。
 * tasks 的深度检查直接调用 scripts/tasks-lint.sh 并转发其结果，不重复实现。
 * 输出: 每问题一行 `VIOLATION <file>:<line> observed=… expected=…` / `WARNING …`；
 *   末行 `LINT=ok|fail errors=N warnings=M`。退出码 0 ok / 1 fail / 2 用法或环境错误。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
let mode = 'draft';
let only = null;
let root = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--mode') mode = args[++i];
  else if (args[i] === '--only') only = args[++i];
  else if (!root) root = args[i];
  else usageFail(`多余参数 ${args[i]}`);
}
if (!root) usageFail('缺少 project root');
if (!['draft', 'gate'].includes(mode)) usageFail(`--mode 只许 draft|gate，得到 ${mode}`);
const ONLY_SET = new Set(['prd', 'ux', 'design', 'status', 'tasks', 'encoding']);
if (only) {
  for (const k of only.split(',')) if (!ONLY_SET.has(k.trim())) usageFail(`--only 未知类别 ${k}`);
}
root = path.resolve(root);
const ACTIVE = path.join(root, '.cc-code', 'active');
if (!fs.existsSync(ACTIVE)) usageFail(`不是 cc-code 项目（没有 ${ACTIVE}）`);
if (only) only = new Set(only.split(',').map((s) => s.trim()));

// 目录化规格（active/modules/ 存在）时：结构问题归 scripts/spec-check.mjs，本工具只按
// 现有单文件规则检查仍然存在的文件，旧单文件缺失不算违规。
const GLOBAL = path.join(ACTIVE, 'global');
const HAS_MODULES = fs.existsSync(path.join(ACTIVE, 'modules'));

function usageFail(msg) {
  console.error(`USAGE-ERROR ${msg}`);
  process.exit(2);
}

const want = (k) => !only || only.has(k);

const FILES = ['prd.md', 'ux.md', 'design.md', 'status.md', 'tasks.md', 'project.md'];
const PLACEHOLDER = /\[待填写[^\]]*\]|\[如 [^\]]*\]/;
const PLACEHOLDER_G = /\[待填写[^\]]*\]|\[如 [^\]]*\]/g;
const BANNED_FONTS = ['Arial', 'Times New Roman', 'Calibri', 'Comic Sans MS', 'Impact', '宋体', 'SimSun', '微软雅黑', 'Microsoft YaHei', '苹方'];
const DESIGN_STATUS = ['草稿', '已锁定', '改版待实现', '不适用（无前端）'];
const STYLE_MAP = { 草稿: '未锁', 已锁定: '已锁', 改版待实现: '已定未实现', '不适用（无前端）': '无前端' };
const STYLE_ALLOWED = ['未锁', '已锁', '已定未实现', '无前端', '未锁（冷启动豁免）'];

const errors = [];
const warnings = [];
function add(sev, file, line, observed, expected) {
  const obs = String(observed).replace(/\s+/g, ' ').slice(0, 160);
  const exp = String(expected).replace(/\s+/g, ' ').slice(0, 160);
  (sev === 'error' ? errors : warnings).push(`${sev === 'error' ? 'VIOLATION' : 'WARNING'} ${file}:${line} observed="${obs}" expected="${exp}"`);
}

function readStrict(fp) {
  if (!fs.existsSync(fp)) return null;
  let buf;
  try { buf = fs.readFileSync(fp); } catch { return { ioError: true }; }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return { text, lines: text.split('\n'), invalid: false, hasFFFD: text.includes('\uFFFD') };
  } catch { return { invalid: true, text: '', lines: [], hasFFFD: false }; }
}

const DOC = {};
function readDoc(f) {
  const primary = path.join(ACTIVE, f);
  if (fs.existsSync(primary)) return readStrict(primary);
  const alt = path.join(GLOBAL, f);
  if (fs.existsSync(alt)) return readStrict(alt);
  return null;
}
for (const f of FILES) DOC[f] = readDoc(f);

const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function cnNum(s) {
  if (/^\d+$/.test(s)) return +s;
  if (s === '十') return 10;
  const m = s.match(/^十([一二三四五六七八九])$/) || s.match(/^([一二三四五六七八九])十$/);
  if (m) return 10 + CN_NUM[m[1]];
  const m2 = s.match(/^([一二三四五六七八九])十([一二三四五六七八九])$/);
  if (m2) return CN_NUM[m2[1]] * 10 + CN_NUM[m2[2]];
  return CN_NUM[s] ?? null;
}

function cells(line) {
  const parts = line.split('|');
  parts.shift(); parts.pop();
  return parts.map((c) => c.trim());
}
const isSep = (cs) => cs.length > 0 && cs.every((c) => /^:?-+:?$/.test(c));
const unfilled = (v) => !v || v === '—' || v === '-' || PLACEHOLDER.test(v);

function tablesOf(doc) {
  const out = [];
  let cur = null;
  doc.lines.forEach((ln, i) => {
    if (/^\s*\|/.test(ln)) {
      if (!cur) cur = { start: i + 1, rows: [] };
      cur.rows.push({ line: i + 1, cells: cells(ln), raw: ln.trim() });
    } else if (cur) { out.push(cur); cur = null; }
  });
  if (cur) out.push(cur);
  return out.map((t) => ({ ...t, header: t.rows[0].cells }));
}

function sectionRange(doc, startPattern, endPattern) {
  const s = doc.lines.findIndex((l) => startPattern.test(l));
  if (s < 0) return null;
  let e = doc.lines.length;
  for (let i = s + 1; i < doc.lines.length; i++) if (endPattern.test(doc.lines[i])) { e = i; break; }
  return { start: s, end: e, line: s + 1 };
}

function countPlaceholders(doc) {
  let n = 0, first = 0;
  doc.lines.forEach((l, i) => {
    const m = l.match(PLACEHOLDER_G);
    if (m && !first) first = i + 1;
    n += m ? m.length : 0;
  });
  return { n, first };
}

function checkEncoding() {
  for (const f of FILES) {
    const d = DOC[f];
    if (!d) continue;
    if (d.ioError) { add('error', f, 0, '文件不可读', '文件可读'); continue; }
    if (d.invalid) { add('error', f, 0, '字节序列不是合法 UTF-8', '全文件为合法 UTF-8'); continue; }
    if (d.hasFFFD) {
      const line = d.lines.findIndex((l) => l.includes('\uFFFD')) + 1;
      add('error', f, line, '出现 U+FFFD 替换字符', '不允许 U+FFFD（编码损坏痕迹）');
    }
  }
}

function checkPlaceholders(f, required) {
  const d = DOC[f];
  if (!d) {
    if (HAS_MODULES) return;
    add(mode === 'gate' ? 'error' : 'warning', f, 0, '文件不存在', required ? `${f} 必须存在` : `${f} 建议存在`);
    return;
  }
  const { n, first } = countPlaceholders(d);
  if (n > 0) add(mode === 'gate' ? 'error' : 'warning', f, first, `模板占位 ${n} 处`, mode === 'gate' ? '占位必须全部替换' : '交付前应替换为真实内容');
}

function checkResidue(f) {
  const d = DOC[f];
  if (!d || d.invalid) return;
  d.lines.forEach((l, i) => {
    if (/^#{1,6}\s/.test(l) && /增量/.test(l)) add('error', f, i + 1, `增量残留标题「${l.trim()}」`, '⛔ 禁新开「增量 F-n」章节，就地改写');
    if (/~~\S/.test(l)) add('error', f, i + 1, '出现删除线（~~）', '过期内容整段搬 backup/retired/，不留尸体');
  });
}

function parseMatrix(chapterLines) {
  const rows = [];
  let inTable = false;
  chapterLines.forEach((ln, i) => {
    if (!/^\s*\|/.test(ln)) { inTable = false; return; }
    const cs = cells(ln);
    if (cs.some((c) => c.includes('U 编号'))) { inTable = true; return; }
    if (!inTable || isSep(cs)) return;
    rows.push({ line: i + 1, cells: cs });
  });
  return rows;
}

function checkUx() {
  checkPlaceholders('ux.md', false);
  checkResidue('ux.md');
  const d = DOC['ux.md'];
  if (!d || d.invalid) return;
  const lines = d.lines;

  let pageListChapters = [];
  for (const t of tablesOf(d)) {
    if (!t.header.includes('页章号')) continue;
    for (const r of t.rows.slice(1)) {
      if (isSep(r.cells) || unfilled(r.cells[0])) continue;
      const n = cnNum(String(r.cells[0]).replace(/§|第|章|#/g, '').trim());
      if (n) pageListChapters.push(n);
    }
  }

  const chapters = [];
  lines.forEach((l, i) => {
    const m = l.match(/^##\s+(.+?)\s*$/);
    if (!m) return;
    const title = m[1];
    if (!title.includes('页面：') || title.includes('跨页流转')) return;
    const numM = title.match(/^([0-9一二三四五六七八九十]+)/);
    chapters.push({ num: numM ? cnNum(numM[1]) : null, title, start: i, line: i + 1 });
  });
  for (let ci = 0; ci < chapters.length; ci++) {
    const ch = chapters[ci];
    const end = ci + 1 < chapters.length ? chapters[ci + 1].start : lines.length;
    const sub = new Set();
    for (let i = ch.start + 1; i < end; i++) {
      const m = lines[i].match(/^###\s+(.+)$/);
      if (!m) continue;
      const sm = m[1].match(/([0-9一二三四五六七八九十]+)[.．]\s*(\d+)/);
      if (sm) sub.add(+sm[2]);
    }
    for (let s = 1; s <= 6; s++) if (!sub.has(s)) add('error', 'ux.md', ch.line, `页面「${ch.title}」缺 2.${s} 等价小节`, '每页必须有布局原型/组件/五态矩阵/元素清单/断点/边界 六小节（编号变体可接受）');
  }
  const bodyChapters = chapters.map((c) => c.num).filter((n) => n);
  if (pageListChapters.length && JSON.stringify(pageListChapters) !== JSON.stringify(bodyChapters)) {
    add('error', 'ux.md', 0, `页面清单页章 [${pageListChapters}] 与正文页章 [${bodyChapters}] 不一致`, '两处一一对应');
  }

  const matrixAll = [];
  chapters.forEach((ch, ci) => {
    const end = ci + 1 < chapters.length ? chapters[ci + 1].start : lines.length;
    const seg = lines.slice(ch.start, end);
    const offset = ch.start;
    const rows = parseMatrix(seg).map((r) => ({ ...r, line: r.line + offset }));
    const elemSeqs = new Set();
    for (const r of rows) {
      const id = (r.cells[0] || '').trim();
      const mNew = id.match(/^U-([A-Z]{2,3})\.(\d+)\.([ilsem])$/);
      const mOld = id.match(/^U(\d+)\.(\d+)\.([ilsem])$/);
      if (!mNew && !mOld) {
        if (id) add('error', 'ux.md', r.line, `U 编号「${id}」格式非法`, 'U-<页码>.<元素序号>.<态>（新页）或 U<页章号>.<元素序号>.<态>（存量，原样保留）');
        continue;
      }
      const pageKey = mNew ? mNew[1] : 'L' + mOld[1];
      const seq = +(mNew ? mNew[2] : mOld[2]);
      const st = (mNew ? mNew[3] : mOld[3]);
      elemSeqs.add(seq);
      matrixAll.push({ pageKey, seq, st, line: r.line, cells: r.cells });
      for (let k = 3; k <= 5; k++) {
        const c = r.cells[k] ?? '';
        if (!c) add(mode === 'gate' ? 'error' : 'warning', 'ux.md', r.line, `「${id}」${r.cells[2] || ''}列缺失`, '五态不许留空');
      }
      const node = r.cells[2] || '';
      if (/N\/A|不适用/.test(node + (r.cells[3] || '')) && (r.cells[3] || '').replace(/N\/A|不适用/g, '').trim().length < 4) {
        add('error', 'ux.md', r.line, `「${id}」标 N/A 未写原因`, 'N/A 必须附原因');
      }
    }
    let listSeqs = [];
    const subTables = tablesOf({ lines: seg });
    for (const t of subTables) {
      if (!(t.header.includes('testid'))) continue;
      for (const r of t.rows.slice(1)) {
        if (isSep(r.cells)) continue;
        const n = parseInt(r.cells[0], 10);
        if (n) listSeqs.push(n);
      }
    }
    const mSet = [...elemSeqs].sort((a, b) => a - b);
    const lSet = [...new Set(listSeqs)].sort((a, b) => a - b);
    if (mSet.length && lSet.length && mSet.join(',') !== lSet.join(',')) {
      add('error', 'ux.md', ch.line, `五态矩阵元素序号 [${mSet}] 与元素清单 [${lSet}] 不一致`, '两表一一对应');
    }
  });

  const stateByKey = new Map();
  for (const r of matrixAll) {
    const k = r.pageKey + '.' + r.seq;
    if (!stateByKey.has(k)) stateByKey.set(k, { states: new Set(), line: r.line });
    stateByKey.get(k).states.add(r.st);
  }
  for (const [k, v] of stateByKey) {
    const missing = ['i', 'l', 's', 'e', 'm'].filter((s) => !v.states.has(s));
    if (missing.length) add('error', 'ux.md', v.line, `元素 ${k} 缺态 ${missing.join('/')}`, '五态 i/l/s/e/m 必须齐全（不适用写 N/A+原因）');
  }

  // 目录化后页面分散在 pages/*/ux.md，单文件已无法证明全项目唯一：交给 spec-check。
  if (!HAS_MODULES) {
    const seen = new Map();
    for (const t of tablesOf(d)) {
      if (!t.header.includes('testid')) continue;
      const ti = t.header.indexOf('testid');
      for (const r of t.rows.slice(1)) {
        if (isSep(r.cells)) continue;
        const tid = (r.cells[ti] || '').replace(/`/g, '').trim();
        if (!tid || unfilled(tid)) continue;
        if (seen.has(tid)) add('error', 'ux.md', r.line, `testid「${tid}」与第 ${seen.get(tid)} 行重复`, 'testid 全项目唯一');
        else seen.set(tid, r.line);
      }
    }
  }

  let inFence = false;
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) { inFence = !inFence; return; }
    if (inFence) return;
    const m = l.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|\b\d+(?:\.\d+)?px\b/);
    if (m) add('error', 'ux.md', i + 1, `视觉字面量「${m[0]}」`, '色值/字号/圆角等数值只写 design.md，ux 不出现');
  });
}

function designStatus(doc) {
  const start = doc.lines.findIndex((l) => /^##\s*0[.、\s]/.test(l));
  if (start < 0) return null;
  for (let i = start; i < doc.lines.length; i++) {
    if (i > start && /^##\s/.test(doc.lines[i])) break;
    const m = doc.lines[i].match(/^\s*\|\s*\**状态\**\s*\|\s*(.*?)\s*\|/);
    if (m) return { value: m[1], line: i + 1 };
  }
  return null;
}

function checkDesign() {
  checkPlaceholders('design.md', false);
  checkResidue('design.md');
  const d = DOC['design.md'];
  if (!d || d.invalid) return;
  const lines = d.lines;

  const st = designStatus({ lines });
  let stVal = null;
  if (!st) add('error', 'design.md', 0, '没有第0章状态行（| **状态** | … |）', 'design.md 第0章必须有唯一状态行');
  else {
    stVal = DESIGN_STATUS.find((s) => st.value.startsWith(s)) || null;
    if (!st.value.startsWith('[') && !stVal) add('error', 'design.md', st.line, `状态值「${st.value}」非法`, `只许 ${DESIGN_STATUS.join(' / ')}`);
  }

  let sigRows = [];
  lines.forEach((l, i) => {
    const m = l.match(/^\s*\|\s*\**签名一招\**\s*\|\s*(.*?)\s*\|/);
    if (m) sigRows.push({ value: m[1], line: i + 1 });
  });
  if (sigRows.length !== 1) add('error', 'design.md', sigRows[0]?.line || 0, `签名一招行数=${sigRows.length}`, '全项目有且只有 1 个签名一招（1 行）');
  else if (unfilled(sigRows[0].value)) add(mode === 'gate' ? 'error' : 'warning', 'design.md', sigRows[0].line, '签名一招未填', '必须填且只有 1 招');

  const weights = new Set();
  let weightFilled = false;
  for (const t of tablesOf(d)) {
    const wi = t.header.indexOf('字重');
    if (wi < 0) continue;
    for (const r of t.rows.slice(1)) {
      if (isSep(r.cells)) continue;
      const v = r.cells[wi] || '';
      const m = v.match(/\b([1-9]00)\b/);
      if (m) { weights.add(m[1]); weightFilled = true; }
      else if (/[常见中粗黑细]体|light|bold|regular|medium/i.test(v)) { weightFilled = true; weights.add(v.trim()); }
    }
  }
  if (weightFilled && weights.size < 3) add('error', 'design.md', 0, `字重级数=${weights.size}（${[...weights].join('、')}）`, '至少 3 级字重');

  const radii = new Set();
  let radiusFilled = false;
  const sec5 = sectionRange({ lines }, /^##\s*五[、.\s]/, /^##\s+(?!五[、.\s])/);
  if (sec5) {
    let inRadii = false;
    for (let i = sec5.start; i < sec5.end; i++) {
      const l = lines[i];
      if (/^#{2,6}\s/.test(l)) { inRadii = /圆角/.test(l); continue; }
      if (!inRadii || !/^\s*\|/.test(l)) continue;
      const cs = cells(l);
      if (cs.length < 2 || isSep(cs)) continue;
      for (const m of cs[1].matchAll(/(\d+(?:\.\d+)?)\s*px|(?<![\d.])(\d+(?:\.\d+)?)(?![\d.%])/g)) {
        const v = +(m[1] ?? m[2]);
        if (v > 0) { radii.add(v); radiusFilled = true; }
      }
    }
  }
  if (radiusFilled && radii.size > 3) add('error', 'design.md', sec5?.line || 0, `圆角值 ${radii.size} 个（${[...radii].join('/')}）`, '非零圆角 ≤ 3 档');

  const secB = sectionRange({ lines }, /^##\s*附录\s*B/, /^##\s+(?!附录\s*B)/);
  let appBRows = 0, appBText = '';
  if (secB) {
    appBText = lines.slice(secB.start, secB.end).join('\n');
    for (let i = secB.start; i < secB.end; i++) {
      if (!/^\s*\|/.test(lines[i])) continue;
      const cs = cells(lines[i]);
      if (isSep(cs)) continue;
      if (cs.some((c) => unfilled(c))) continue;
      if (cs.length >= 2) appBRows++;
    }
  }

  const sec3 = sectionRange({ lines }, /^##\s*三[、.\s]/, /^##\s+(?!三[、.\s])/);
  if (sec3) {
    for (let i = sec3.start; i < sec3.end; i++) {
      for (const bf of BANNED_FONTS) {
        if (lines[i].includes(bf) && !(appBText.includes(bf))) {
          add('error', 'design.md', i + 1, `出现禁用字体「${bf}」`, `商业/系统默认字体需在附录 B 登记放行后才能使用`);
        }
      }
    }
  }

  if (formLangCNGlobal) {
    for (const key of ['中文标题', '中文正文']) {
      let found = false;
      for (const t of tablesOf(d)) {
        if (!t.header.some((h) => h.includes('字族'))) continue;
        for (const r of t.rows.slice(1)) {
          if (isSep(r.cells)) continue;
          if ((r.cells[0] || '').replace(/\*/g, '').includes(key)) { found = true; if (unfilled(r.cells[1])) add(mode === 'gate' ? 'error' : 'warning', 'design.md', r.line, `${key}字族未填`, '界面语言为中文时中文字族必须声明'); }
        }
      }
      if (!found) add('error', 'design.md', sec3?.line || 0, `字族表缺「${key}」行`, '界面语言为中文时中文字族必须声明');
    }
  }

  if (formDarkGlobal) {
    const polRow = lines.findIndex((l) => l.replace(/\*/g, '').includes('暗色模式策略'));
    if (polRow < 0) add(mode === 'gate' ? 'error' : 'warning', 'design.md', 0, '缺「暗色模式策略」行', 'ux 声明暗色时必须写策略');
    else {
      const v = (lines[polRow].split('|')[2] || '').trim();
      if (unfilled(v)) add(mode === 'gate' ? 'error' : 'warning', 'design.md', polRow + 1, '暗色模式策略未填', '跟随系统 / 手动切换 / 不做');
      else if (/不做/.test(v) && appBRows < 1) add('error', 'design.md', polRow + 1, '暗色「不做」但附录 B 无放行登记', '不做暗色必须在附录 B 登记放行');
    }
  }
}

function checkStatus() {
  checkPlaceholders('status.md', true);
  checkResidue('status.md');
  const d = DOC['status.md'];
  if (!d || d.invalid) return;
  let styleVal = null, styleLine = 0;
  d.lines.forEach((l, i) => {
    const m = l.match(/^\s*\*\s+\*\*(.+?)：?\*\*\s*(.*)$/);
    if (!m) return;
    const label = m[1].trim(), value = m[2].trim();
    if (label === '风格') {
      styleVal = value.replace(/（[^）]*）/g, '').trim(); styleLine = i + 1;
      const raw = value.replace(/（[^）]*）/, '').trim();
      if (!value.startsWith('[') && !STYLE_ALLOWED.some((s) => value.startsWith(s.split('（')[0])) && !STYLE_ALLOWED.includes(raw)) {
        add('error', 'status.md', styleLine, `风格值「${value}」非法`, `只许 ${STYLE_ALLOWED.join(' / ')}`);
      }
    }
    if (label === '开发' && value && !/^(进行中|完成|待填写|\[)/.test(value)) add('error', 'status.md', i + 1, `开发行「${value.slice(0, 20)}」非法`, '进行中 · <范围> / 完成 · <范围> · <日期>');
    if (label === '检测' && value && !/^(未检测|符合|不符合|过期|\[)/.test(value)) add('error', 'status.md', i + 1, `检测行「${value.slice(0, 20)}」非法`, '未检测 / 符合 · … / 不符合（n 项）/ 过期');
  });

  const dsg = DOC['design.md'];
  if (dsg && !dsg.invalid) {
    const st = designStatus({ lines: dsg.lines });
    if (st && styleVal && !styleVal.startsWith('[')) {
      const dVal = DESIGN_STATUS.find((s) => st.value.startsWith(s));
      const expected = STYLE_MAP[dVal];
      if (expected && styleVal !== expected && !(styleVal === '未锁（冷启动豁免）' && expected === '未锁')) {
        add('error', 'status.md', styleLine, `风格「${styleVal}」与 design 第0章「${dVal}」不对应`, `design ${dVal} ↔ status ${expected}`);
      }
    }
  }
}

function maxF(text) {
  let max = 0;
  for (const m of text.matchAll(/F-(\d+)/g)) max = Math.max(max, +m[1]);
  return max;
}

function checkTasks() {
  checkPlaceholders('tasks.md', true);
  checkResidue('tasks.md');
  const d = DOC['tasks.md'];
  if (!d || d.invalid) return;
  let taskMaxF = 0, taskMaxFLine = 0;
  for (const t of tablesOf(d)) {
    if (!t.header.includes('任务号')) continue;
    const fi = t.header.indexOf('功能');
    for (const r of t.rows.slice(1)) {
      if (isSep(r.cells)) continue;
      const id = (r.cells[0] || '').replace(/`/g, '').trim();
      if (id && !/^T-\S+-\d+$/.test(id) && !/^T\d+$/.test(id)) add('error', 'tasks.md', r.line, `任务号「${id}」格式非法`, 'T-<模块码>-<序>（新）或 T1..Tn（存量，原样保留）');
      const fm = (r.cells[fi] || '').match(/F-(\d+)/);
      if (fm && +fm[1] > taskMaxF) { taskMaxF = +fm[1]; taskMaxFLine = r.line; }
    }
  }
  const log = readStrict(path.join(root, '.cc-code', 'backup', 'change-log.md'));
  if (taskMaxF > 0 && log && !log.invalid) {
    const logMax = maxF(log.text);
    if (taskMaxF > logMax) add('error', 'tasks.md', taskMaxFLine, `任务引用 ${'F-' + taskMaxF} 但 change-log 全局最大只到 F-${logMax}`, '增量批次必须先在 backup/change-log.md 留痕（全局 F 号，不分层）');
  }

  const lintPath = path.join(PLUGIN_DIR, 'tasks-lint.sh');
  if (!fs.existsSync(lintPath)) { add('warning', 'tasks.md', 0, 'tasks-lint.sh 不存在', '深度任务体检被跳过'); return; }
  const tasksDir = fs.existsSync(path.join(ACTIVE, 'tasks.md')) ? ACTIVE : GLOBAL;
  const r = spawnSync('bash', [lintPath, tasksDir], { encoding: 'utf8' });
  if (r.status === 2) { add('warning', 'tasks.md', 0, 'tasks-lint 找不到 tasks.md', '—'); return; }
  for (const l of (r.stdout || '').split('\n')) {
    if (l.startsWith('ERROR')) add('error', 'tasks.md', 0, l.replace(/^ERROR\s*/, ''), '见 scripts/tasks-lint.sh 检查规则');
  }
}

function checkPrd() {
  checkPlaceholders('prd.md', true);
  checkResidue('prd.md');
  const d = DOC['prd.md'];
  if (!d || d.invalid) return;
  const hasMods = tablesOf(d).some((t) => t.header.includes('模块码') && t.header.some((h) => h.includes('优先级')));
  if (!hasMods) add(mode === 'gate' ? 'error' : 'warning', 'prd.md', 0, '没有「模块清单」表（| 模块码 | 模块 | 优先级 | … |）', 'prd.md 必须有模块清单表');
}

let formLangCNGlobal = false;
let formDarkGlobal = false;
function preScanUxForm() {
  const d = DOC['ux.md'];
  if (!d || d.invalid) return;
  for (const t of tablesOf(d)) {
    const li = t.header.findIndex((h) => h === '界面语言');
    const di = t.header.findIndex((h) => h === '明暗');
    if (li < 0 && di < 0) continue;
    for (const r of t.rows.slice(1)) {
      if (isSep(r.cells)) continue;
      if (li >= 0 && (r.cells[li] || '').includes('中文')) formLangCNGlobal = true;
      if (di >= 0 && /(暗|亮暗)/.test(r.cells[di] || '')) formDarkGlobal = true;
    }
  }
}

preScanUxForm();
if (want('encoding')) checkEncoding();
if (want('prd')) checkPrd();
if (want('ux')) checkUx();
if (want('design')) checkDesign();
if (want('status')) checkStatus();
if (want('tasks')) checkTasks();

if (HAS_MODULES) {
  console.log('INFO 检测到目录结构（active/modules/）：分目录规格的完整结构检查请跑 scripts/spec-check.mjs；本工具只按单文件规则检查存在的文件，跨文件唯一性（testid）交由 spec-check，不做重复判定');
}
for (const l of [...errors, ...warnings]) console.log(l);
console.log(`LINT=${errors.length ? 'fail' : 'ok'} errors=${errors.length} warnings=${warnings.length} mode=${mode}`);
process.exit(errors.length ? 1 : 0);
