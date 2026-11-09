#!/usr/bin/env node
/**
 * cc-code ui-check — plan-uiux 视觉锁门预检（确定性、零 LLM、零 npm 依赖）
 *
 * 用法: node ui-check.mjs <project_root> [--design <design.md>] [--source <path>]... [--theme <path>]...
 *                        [--runtime-command <command>] [--mode draft|gate]
 *   --design 缺省取 <root>/.cc-code/active/design.md
 *   --source / --theme 可重复或逗号分隔；theme 路径（文件或目录）内的颜色字面量豁免 VH-02.03
 *   --runtime-command: 以 UI_CHECK_OUTPUT=<临时 json 路径> 执行外部命令（浏览器几何 / axe 等），
 *     解析其产出的 JSON 数组 [{rule,file,actual,allowed,passed}]，passed=false 归一为本脚本违规行。
 *     本脚本不启动浏览器、不下载依赖。
 * 查什么：VH-01.11 对比度、VH-01.03/01.02/01.04 色彩、VH-01.09 动效、VH-01.08 圆角阴影（design.md 数值）；
 *   VH-02.03 主题外颜色字面量、VH-02.04 transition all / z-index≥999 / 布局属性动画、
 *   VH-07.02 占位内容、VH-07.01 emoji 当图标（--source 源码静态扫描）。
 * 确定性边界（已知不判 / 可能漏判）：只判字面量，不解析变量求值、不算运行时面积占比（VH-01.04 的
 *   ">30% 视口" 只对 design.md 第2.1节 显式登记的页面背景 / 正文行判纯值）；注释一律剥离后再扫，
 *   字符串里的 TODO / 占位词仍会命中；oklch 只识别字面量不参与对比度计算；曲线只识别 linear / ease-in 字面词。
 * 输出: 每违规一行 `VIOLATION|WARNING <rule>|<file>:<line>|<actual>|<allowed>`；
 *   末行 `UI-LINT=ok|fail errors=N warnings=M`。退出码 0 ok / 1 fail / 2 用法或环境错误。
 *   draft 模式：内容违规与缺输入记 warning；gate 模式：一律 error；编码损坏（非法 UTF-8 / U+FFFD）两模式都 error。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
let mode = 'draft';
let root = null;
let designArg = null;
const sourceArgs = [];
const themeArgs = [];
let runtimeCmd = null;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--mode') mode = args[++i];
  else if (a === '--design') designArg = args[++i];
  else if (a === '--source') sourceArgs.push(args[++i]);
  else if (a === '--theme') themeArgs.push(args[++i]);
  else if (a === '--runtime-command') runtimeCmd = args[++i];
  else if (a === '--help' || a === '-h') { usage(); process.exit(0); }
  else if (!root && !a.startsWith('--')) root = a;
  else if (a.startsWith('--')) usageFail(`未知选项 ${a}`);
  else usageFail(`多余参数 ${a}`);
}
if (!root) usageFail('缺少 project root');
if (!['draft', 'gate'].includes(mode)) usageFail(`--mode 只许 draft|gate，得到 ${mode}`);
root = path.resolve(root);
if (!fs.existsSync(root)) usageFail(`project root 不存在: ${root}`);

function usage() {
  console.error('用法: node ui-check.mjs <project_root> [--design <design.md>] [--source <path>]... [--theme <path>]... [--runtime-command <cmd>] [--mode draft|gate]');
}
function usageFail(msg) {
  console.error(`USAGE-ERROR ${msg}`);
  usage();
  process.exit(2);
}

const errors = [];
const warnings = [];
const sev = () => (mode === 'gate' ? 'error' : 'warning');
function addV(rule, severity, file, line, actual, allowed) {
  const clean = (s) => String(s).replace(/\s+/g, ' ').slice(0, 160);
  const row = `${rule}|${file}:${line}|${clean(actual)}|${clean(allowed)}`;
  (severity === 'error' ? errors : warnings).push(`${severity === 'error' ? 'VIOLATION' : 'WARNING'} ${row}`);
}
function rel(fp) {
  const r = path.relative(root, fp);
  return r === '' ? path.basename(fp) : r;
}

function readStrict(fp) {
  if (!fs.existsSync(fp)) return null;
  let buf;
  try { buf = fs.readFileSync(fp); } catch { return { ioError: true }; }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return { text, lines: text.split('\n'), invalid: false, hasFFFD: text.includes('\uFFFD') };
  } catch { return { text: '', lines: [], invalid: true, hasFFFD: false }; }
}
function checkEncoding(d, file) {
  if (!d) return false;
  if (d.ioError) { addV('UI-ENC', 'error', file, 0, '文件不可读', '文件可读'); return false; }
  if (d.invalid) { addV('UI-ENC', 'error', file, 0, '字节序列不是合法 UTF-8', '全文件为合法 UTF-8'); return false; }
  if (d.hasFFFD) {
    const line = d.lines.findIndex((l) => l.includes('\uFFFD')) + 1;
    addV('UI-ENC', 'error', file, line, '出现 U+FFFD 替换字符', '不允许 U+FFFD（编码损坏痕迹）');
    return false;
  }
  return true;
}

function rgb(r, g, b, a) { return { r, g, b, a }; }
function hslToRgb(h, s, l, a) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const seg = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hp) % 6];
  const m = l - c / 2;
  return rgb(Math.round((seg[0] + m) * 255), Math.round((seg[1] + m) * 255), Math.round((seg[2] + m) * 255), a);
}
function toHsl({ r, g, b }) {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d > 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === R) h = 60 * (((G - B) / d) % 6);
    else if (max === G) h = 60 * ((B - R) / d + 2);
    else h = 60 * ((R - G) / d + 4);
  }
  return { h: ((h % 360) + 360) % 360, s, l };
}
function parseColor(str) {
  if (str == null) return null;
  const s = String(str).trim();
  let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (m) {
    const h = m[1];
    if (h.length <= 4) {
      const a = h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1;
      return rgb(parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), a);
    }
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return rgb(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), a);
  }
  m = s.match(/^rgba?\(\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/i);
  if (m) {
    const ch = (v) => (v.endsWith('%') ? Math.round(parseFloat(v) * 2.55) : parseFloat(v));
    const av = m[4] == null ? 1 : (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
    return rgb(ch(m[1]), ch(m[2]), ch(m[3]), av);
  }
  m = s.match(/^hsla?\(\s*(-?[\d.]+)(?:deg)?\s*[, ]\s*([\d.]+)%\s*[, ]\s*([\d.]+)%\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/i);
  if (m) {
    const av = m[4] == null ? 1 : (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
    return hslToRgb(parseFloat(m[1]), parseFloat(m[2]) / 100, parseFloat(m[3]) / 100, av);
  }
  return null;
}
const COLOR_LIT = /#[0-9a-fA-F]{3,8}\b|rgba?\([^()]*\)|hsla?\([^()]*\)|oklch\([^()]*\)/g;
function firstColor(text) {
  COLOR_LIT.lastIndex = 0;
  const m = COLOR_LIT.exec(String(text));
  if (!m) return null;
  return { raw: m[0], color: parseColor(m[0]) };
}
function allColors(text) {
  const rx = new RegExp(COLOR_LIT.source, 'g');
  const out = [];
  for (const m of String(text).matchAll(rx)) {
    const c = parseColor(m[0]);
    if (c) out.push({ raw: m[0], color: c });
  }
  return out;
}
function luminance({ r, g, b }) {
  const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(c1, c2) {
  const a = luminance(c1), b = luminance(c2);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function hueDist(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}
function hueSpan(hues) {
  if (hues.length < 2) return 0;
  const sorted = [...hues].sort((x, y) => x - y);
  let maxGap = 360 - sorted[sorted.length - 1] + sorted[0];
  for (let i = 1; i < sorted.length; i++) maxGap = Math.max(maxGap, sorted[i] - sorted[i - 1]);
  return 360 - maxGap;
}
function isPureBlack(c) { return c.r === 0 && c.g === 0 && c.b === 0; }
function isPureWhite(c) { return c.r === 255 && c.g === 255 && c.b === 255; }
function sameRgb(a, b) { return a.r === b.r && a.g === b.g && a.b === b.b; }

const filled = (v) => v != null && String(v).trim() !== '' && !/^\[待/.test(String(v).trim()) && !/^\[如 /.test(String(v).trim()) && !['—', '-'].includes(String(v).trim());
function cells(line) {
  const parts = line.split('|');
  parts.shift(); parts.pop();
  return parts.map((c) => c.trim());
}
const isSep = (cs) => cs.length > 0 && cs.every((c) => /^:?-+:?$/.test(c));

const designPath = designArg ? path.resolve(root, designArg) : path.join(root, '.cc-code', 'active', 'design.md');
const DESIGN = readStrict(designPath);
const designOk = DESIGN && checkEncoding(DESIGN, rel(designPath));

function headings(lines) {
  const out = [];
  lines.forEach((l, i) => {
    const m = l.match(/^#{2,4}\s+(.+?)\s*$/);
    if (m) out.push({ title: m[1], idx: i, line: i + 1 });
  });
  return out;
}
function findSection(hs, lines, numRe, nameRe) {
  const hit = hs.find((h) => numRe.test(h.title) && nameRe.test(h.title))
    || hs.find((h) => nameRe.test(h.title) && !hs.some((o) => numRe.test(o.title)));
  if (!hit) return null;
  const end = hs[hs.indexOf(hit) + 1] ? hs[hs.indexOf(hit) + 1].idx : lines.length;
  return { ...hit, end };
}
function tableRows(sec) {
  if (!sec) return [];
  const rows = [];
  for (let i = sec.idx; i < sec.end; i++) {
    if (/^\s*\|/.test(DESIGN.lines[i])) {
      const cs = cells(DESIGN.lines[i]);
      rows.push({ line: i + 1, cells: cs, sep: isSep(cs) });
    }
  }
  return rows.filter((r) => !r.sep).slice(1);
}

function checkDesign() {
  if (!DESIGN) {
    addV('UI-INPUT', sev(), rel(designPath), 0, 'design 文件不存在', `--design 或 ${path.join('.cc-code', 'active', 'design.md')}`);
    return;
  }
  if (!designOk) return;
  const lines = DESIGN.lines;
  const hs = headings(lines);
  const secs = {
    neutral: findSection(hs, lines, /(^|[\s#])2[.．]1/, /中性色阶/),
    accent: findSection(hs, lines, /(^|[\s#])2[.．]2/, /主色|强调/),
    semantic: findSection(hs, lines, /(^|[\s#])2[.．]3/, /语义/),
    pairs: findSection(hs, lines, /(^|[\s#])2[.．]6/, /配对/),
    radius: findSection(hs, lines, /(^|[\s#])5[.．]1/, /圆角/),
    shadow: findSection(hs, lines, /(^|[\s#])5[.．]2/, /阴影/),
    duration: findSection(hs, lines, /(^|[\s#])6[.．]1/, /时长/),
    curve: findSection(hs, lines, /(^|[\s#])6[.．]2/, /曲线/),
  };
  const f = rel(designPath);

  if (!secs.pairs) addV('VH-01.11', sev(), f, 0, '缺「文字与底色配对表」小节', 'design.md 第2.6节 配对表');
  else {
    for (const r of tableRows(secs.pairs)) {
      const [fgC, bgC, , , , tierC] = r.cells;
      const tier = String(tierC || '');
      if (/禁用|豁免/.test(tier)) continue;
      const fg = firstColor(fgC);
      const bg = firstColor(bgC);
      if (!fg || !fg.color || !bg || !bg.color) {
        addV('VH-01.11', sev(), f, r.line, `配对色值无法解析（前景「${fgC}」背景「${bgC}」）`, '名称 + 色值，可解析');
        continue;
      }
      const th = /大字|边界|图标/.test(tier) ? 3 : 4.5;
      const ratio = contrast(fg.color, bg.color);
      if (ratio < th) addV('VH-01.11', sev(), f, r.line, `对比度 ${ratio.toFixed(2)}:1（${fg.raw} × ${bg.raw}）`, `≥${th}:1（${/大字|边界|图标/.test(tier) ? '大字 / 边界图标' : '正文'}）`);
    }
  }

  const accentColors = secs.accent ? tableRows(secs.accent).flatMap((r) => allColors(`${r.cells[1] || ''} ${r.cells[2] || ''}`)) : [];
  const semanticColors = secs.semantic ? tableRows(secs.semantic).flatMap((r) => allColors(`${r.cells[1] || ''} ${r.cells[2] || ''}`)) : [];
  if (secs.accent) {
    for (const { raw, color } of accentColors) {
      const h = toHsl(color);
      if (h.s >= 0.8 && h.l >= 0.2 && h.l <= 0.8) {
        addV('VH-01.03', sev(), f, secs.accent.line, `${raw} 饱和度 ${(h.s * 100).toFixed(0)}% 亮度 ${(h.l * 100).toFixed(0)}%`, '饱和度 <80%，或亮度 <20% / >80%');
      }
    }
  }
  if (secs.accent) {
    const seeds = accentColors.filter((a) => !semanticColors.some((s) => sameRgb(s.color, a.color)));
    const sat = seeds.filter((a) => toHsl(a.color).s > 0.25);
    const clusters = [];
    for (const a of sat.sort((x, y) => toHsl(x.color).h - toHsl(y.color).h)) {
      const h = toHsl(a.color).h;
      const c = clusters.find((cl) => cl.some((m) => hueDist(toHsl(m.color).h, h) <= 15));
      if (c) c.push(a);
      else clusters.push([a]);
    }
    if (clusters.length > 1) {
      addV('VH-01.02', sev(), f, secs.accent.line, `强调色 ${clusters.length} 簇（${clusters.map((c) => c[0].raw).join(' / ')}）`, '扣语义色后 ≤1 簇（饱和度>25% 且色相差 ≤15° 记同簇）');
    }
  }

  if (secs.neutral) {
    const rows = tableRows(secs.neutral);
    for (const r of rows) {
      const name = r.cells[0] || '';
      for (const { raw, color } of allColors(`${r.cells[1] || ''} ${r.cells[2] || ''}`)) {
        if (!isPureBlack(color) && !isPureWhite(color)) continue;
        if (/背景|表面/.test(name) && color.a === 1) addV('VH-01.04', sev(), f, r.line, `${name} 用纯值 ${raw}`, '大面积底色不用纯黑 #000 / 纯白 #FFF（纸白 / 墨黑等非纯值合法）');
        if (/正文|文字/.test(name) && color.a === 1) addV('VH-01.04', sev(), f, r.line, `${name} 用纯值 ${raw}`, '正文色不用纯黑 #000 / 纯白 #FFF');
      }
    }
    const hues = rows.flatMap((r) => allColors(`${r.cells[1] || ''} ${r.cells[2] || ''}`))
      .map((c) => ({ ...c, hsl: toHsl(c.color) }))
      .filter((c) => c.hsl.s > 0.05)
      .map((c) => c.hsl.h);
    const span = hueSpan(hues);
    if (span > 30) addV('VH-01.04', sev(), f, secs.neutral.line, `中性色色相跨度 ${span.toFixed(0)}°（${hues.length} 个带色相值）`, '≤30°');
  }

  if (secs.radius) {
    const radii = new Set();
    for (const r of tableRows(secs.radius)) {
      for (const m of String(r.cells[1] || '').matchAll(/(\d+(?:\.\d+)?)px/g)) {
        if (parseFloat(m[1]) > 0) radii.add(m[1]);
      }
    }
    if (radii.size > 3) addV('VH-01.08', sev(), f, secs.radius.line, `非零圆角 ${radii.size} 档（${[...radii].join(' / ')}px）`, '≤3 档');
  }
  if (secs.shadow) {
    for (const r of tableRows(secs.shadow)) {
      for (const { raw, color } of allColors(r.cells[1] || '')) {
        if (isPureBlack(color) && color.a >= 0.2) {
          addV('VH-01.08', sev(), f, r.line, `纯黑阴影 ${raw}（不透明度 ${color.a.toFixed(2)}）`, '不透明度 <0.2 或非纯黑');
        }
      }
    }
  }

  if (secs.duration) {
    for (const r of tableRows(secs.duration)) {
      const tag = `${r.cells[0] || ''} ${r.cells[2] || ''}`;
      if (!/悬停|按下|hover|press/i.test(tag)) continue;
      const m = String(r.cells[1] || '').match(/(\d+(?:\.\d+)?)\s*(ms|毫秒|s|秒)/);
      if (!m) continue;
      const ms = /ms|毫秒/.test(m[2]) ? parseFloat(m[1]) : parseFloat(m[1]) * 1000;
      if (ms < 100 || ms > 300) addV('VH-01.09', sev(), f, r.line, `hover / 按下时长 ${ms}ms`, '100~300ms');
    }
  }
  if (secs.curve) {
    for (const r of tableRows(secs.curve)) {
      const tag = `${r.cells[0] || ''} ${r.cells[2] || ''}`;
      if (!/入场|滚动|出现|首屏/i.test(tag)) continue;
      const curve = String(r.cells[1] || '');
      const bad = /(^|[^\w-])linear([^\w-]|$)/.test(curve) || /(^|[^\w-])ease-in([^\w-]|$)/.test(curve);
      if (bad) addV('VH-01.09', sev(), f, r.line, `入场 / 滚动曲线「${curve}」`, '非 linear / ease-in');
    }
  }
}

const SRC_EXT = new Set(['.css', '.scss', '.less', '.wxss', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.vue', '.html', '.htm', '.svelte']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.cc-code']);
function walk(fp, out) {
  const st = fs.statSync(fp);
  if (st.isDirectory()) {
    if (SKIP_DIRS.has(path.basename(fp))) return;
    for (const e of fs.readdirSync(fp).sort()) walk(path.join(fp, e), out);
  } else if (SRC_EXT.has(path.extname(fp))) out.push(fp);
}
function collectPaths(list) {
  const out = [];
  for (const item of list) {
    for (const p of item.split(',').map((s) => s.trim()).filter(Boolean)) {
      const abs = path.resolve(root, p);
      if (!fs.existsSync(abs)) usageFail(`路径不存在: ${p}`);
      out.push(abs);
    }
  }
  return out;
}
function stripComments(text, ext) {
  let t = text;
  if (['.html', '.htm', '.vue', '.svelte'].includes(ext)) t = t.replace(/<!--[\s\S]*?-->/g, '');
  t = t.replace(/\/\*[\s\S]*?\*\//g, '');
  if (['.js', '.jsx', '.ts', '.tsx', '.mjs', '.vue', '.svelte'].includes(ext)) {
    t = t.replace(/(^|[^:"'`\w])\/\/[^\n]*/g, '$1');
  }
  return t;
}

function checkSources() {
  const sourceFiles = [];
  for (const p of collectPaths(sourceArgs)) walk(p, sourceFiles);
  const themePaths = collectPaths(themeArgs);
  const isTheme = (fp) => themePaths.some((tp) => fp === tp || fp.startsWith(tp + path.sep));
  const seen = new Set(sourceFiles.map((x) => x).sort());
  for (const fp of sourceFiles) {
    if (!seen.has(fp)) continue;
    seen.delete(fp);
    const d = readStrict(fp);
    if (!checkEncoding(d, rel(fp))) continue;
    const ext = path.extname(fp);
    const text = stripComments(d.text, ext);
    const rf = rel(fp);
    text.split('\n').forEach((ln, i) => {
      const rx = new RegExp(COLOR_LIT.source, 'g');
      for (const m of ln.matchAll(rx)) {
        if (!parseColor(m[0]) && !/^oklch/i.test(m[0])) continue;
        if (!isTheme(fp)) { addV('VH-02.03', sev(), rf, i + 1, `颜色字面量 ${m[0]}`, '主题入口（--theme）内或主题变量引用'); break; }
      }
      if (/transition[^;:{}]*:[^;]*\ball\b/.test(ln)) addV('VH-02.04', sev(), rf, i + 1, 'transition 写 all', '列出具体过渡属性');
      const zm = ln.match(/z-index\s*:\s*(\d+)/);
      if (zm && parseInt(zm[1], 10) >= 999) addV('VH-02.04', sev(), rf, i + 1, `z-index ${zm[1]}`, '<999 且不超出 project.md 层级表');
      if (/transition[^;:{}]*:[^;]*\b(width|height|top|left|margin|padding|border-width)\b/.test(ln)) addV('VH-02.04', sev(), rf, i + 1, '过渡布局属性', '只过渡 transform / opacity / 颜色');
      if (/\blorem\b/i.test(ln)) addV('VH-07.02', sev(), rf, i + 1, '占位内容 Lorem', '真实内容');
      if (/john\s*doe/i.test(ln)) addV('VH-07.02', sev(), rf, i + 1, '占位人名 John Doe', '真实内容');
      if (/\bacme\b/i.test(ln)) addV('VH-07.02', sev(), rf, i + 1, '占位品牌 Acme', '真实内容');
      if (/\bTODO\b/.test(ln)) addV('VH-07.02', sev(), rf, i + 1, '模板标签 TODO', '真实内容或已登记放行');
      const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.exec(ln);
      if (emoji && /icon/i.test(ln)) addV('VH-07.01', sev(), rf, i + 1, `emoji「${emoji[0]}」出现在图标语境（icon 标记同行）`, '图标家族图标，不用 emoji');
    });
    const kf = /@keyframes[\s\S]*?\{([\s\S]*?)\n\}/g;
    for (const m of text.matchAll(kf)) {
      const startLine = text.slice(0, m.index).split('\n').length;
      m[1].split('\n').forEach((ln, i) => {
        const dm = ln.match(/(?:^|[;{])\s*(width|height|top|left|margin|padding|border-width)\s*:/);
        if (dm) addV('VH-02.04', sev(), rf, startLine + i, `动画改布局属性 ${dm[1]}`, '只动画 transform / opacity / 颜色');
      });
    }
  }
}

function checkRuntime() {
  if (!runtimeCmd) return;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-check-'));
  const outPath = path.join(tmpDir, 'runtime.json');
  let res;
  try {
    res = spawnSync(runtimeCmd, {
      shell: true,
      cwd: root,
      encoding: 'utf8',
      timeout: 300000,
      env: { ...process.env, UI_CHECK_OUTPUT: outPath },
    });
  } catch (e) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.error(`USAGE-ERROR runtime 命令无法启动: ${e.message}`);
    process.exit(2);
  }
  if (res.error) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.error(`USAGE-ERROR runtime 命令无法启动: ${res.error.message}`);
    process.exit(2);
  }
  if (!fs.existsSync(outPath)) {
    addV('RUNTIME', 'error', '(runtime)', 0, `命令退出码 ${res.status ?? 'null'} 且未产出 UI_CHECK_OUTPUT 结果文件`, '命令把 JSON 数组写到 $UI_CHECK_OUTPUT 路径');
    fs.rmSync(tmpDir, { recursive: true, force: true });
    return;
  }
  const raw = fs.readFileSync(outPath, 'utf8');
  fs.rmSync(tmpDir, { recursive: true, force: true });
  let arr;
  try {
    arr = JSON.parse(raw);
  } catch {
    addV('RUNTIME', 'error', '(runtime)', 0, 'UI_CHECK_OUTPUT 结果不是合法 JSON', 'JSON 数组 [{rule,file,actual,allowed,passed}]');
    return;
  }
  if (!Array.isArray(arr)) {
    addV('RUNTIME', 'error', '(runtime)', 0, 'UI_CHECK_OUTPUT 结果不是 JSON 数组', 'JSON 数组 [{rule,file,actual,allowed,passed}]');
    return;
  }
  for (const e of arr) {
    if (!e || typeof e !== 'object') continue;
    if (e.passed === true) continue;
    const fm = String(e.file || '(runtime)').match(/^(.*?)(?::(\d+))?$/);
    addV(String(e.rule || 'RUNTIME'), sev(), fm[1], fm[2] ? +fm[2] : 0, e.actual ?? '未通过', e.allowed ?? 'passed=true');
  }
}

checkDesign();
checkSources();
checkRuntime();

for (const l of errors) console.log(l);
for (const l of warnings) console.log(l);
console.log(`UI-LINT=${errors.length ? 'fail' : 'ok'} errors=${errors.length} warnings=${warnings.length}`);
process.exit(errors.length ? 1 : 0);
