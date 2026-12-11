// 零注释扫描（纯函数，零依赖）。宪法第四条：生成项目的源码与测试代码不写注释；shebang 与工具指令不算。
//   scanText(text, ext, opts?)    → [{ line, text }]           line 从 1 起；text 为该行去首尾空白、截断 80 字符
//   scanRanges(text, ext, opts?)  → [{ line, endLine, text }]  同上，多给注释结束行（--base 模式按新增行过滤用）
//   opts.ts                       TypeScript 模块对象；给了就用它精确解析 JS 家族（含 html/vue/svelte 里的 <script>）
// 原则：准确优先，宁可漏报也不误报（误报会让修复流程卡死）。判断不了的地方一律不报。

export const JS_EXT = new Set(['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'mts', 'cts']);
export const CSS_EXT = new Set(['css', 'scss', 'less']);
export const HTML_EXT = new Set(['html', 'htm', 'vue', 'svelte']);
export const HASH_EXT = new Set(['sh', 'bash', 'zsh', 'py', 'rb', 'yml', 'yaml']);
const JSX_EXT = new Set(['js', 'mjs', 'cjs', 'jsx', 'tsx']);

export function supported(ext) {
  const e = String(ext || '').replace(/^\./, '').toLowerCase();
  return JS_EXT.has(e) || CSS_EXT.has(e) || HTML_EXT.has(e) || HASH_EXT.has(e);
}

const PREFIXES = [
  'eslint-', 'eslint ', '@ts-', 'prettier-ignore', 'biome-ignore', 'deno-lint-ignore', 'deno-fmt-ignore', 'oxlint-',
  'istanbul ignore', 'c8 ignore', 'v8 ignore', '@vite-ignore', 'webpackchunkname', 'webpackignore',
  '@jsx', '@refresh', '@vitest-environment', '@jest-environment', 'tslint:', 'stylelint-', 'svelte-ignore',
  '__pure__', '@__pure__', '__no_side_effects__', '@__no_side_effects__',
  'sourcemappingurl=', '@ sourcemappingurl=', 'sourceurl=', '@ sourceurl=', 'go:',
  'type:', 'noqa', 'pylint:', 'mypy:', 'pyright:', 'ruff:', 'pragma', 'fmt:', 'isort:',
  'shellcheck ', 'yamllint ', 'rubocop:', 'frozen_string_literal:', 'encoding:', 'coding:', 'coding=', '-*-', 'vim:',
];
const DIRECTIVE_RES = [/^\/\s*<(reference|amd-module|amd-dependency)\b/i, /^webpack[A-Z]\w*\s*:/];

export function isDirective(body) {
  const s = String(body).replace(/^[\s*#]+/, '');
  const low = s.toLowerCase();
  if (PREFIXES.some(p => low.startsWith(p))) return true;
  return DIRECTIVE_RES.some(re => re.test(s));
}

const KEYWORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const ID_START = /[A-Za-z_$\u0080-￿]/;
const ID_PART = /[\w$\u0080-￿]/;

function eol(t, i, to) {
  const j = t.indexOf('\n', i);
  return j < 0 || j > to ? to : j;
}

function readRegex(t, i, to) {
  let j = i + 1;
  let cls = false;
  while (j < to) {
    const ch = t[j];
    if (ch === '\n' || ch === '\r') return -1;
    if (ch === '\\') { j += 2; continue; }
    if (cls) { if (ch === ']') cls = false; }
    else if (ch === '[') cls = true;
    else if (ch === '/') {
      j++;
      while (j < to && /[a-z]/i.test(t[j])) j++;
      return j;
    }
    j++;
  }
  return -1;
}

function jsxName(t, i, to) {
  if (!/[A-Za-z_$]/.test(t[i] || '')) return -1;
  let j = i + 1;
  while (j < to && /[\w$.:\-]/.test(t[j])) j++;
  return j;
}

function jsxStarts(t, i, to) {
  if (t[i + 1] === '>') return true;
  const j = jsxName(t, i + 1, to);
  if (j < 0) return false;
  let k = j;
  while (k < to && /[ \t\r\n]/.test(t[k])) k++;
  const nc = t[k];
  if (nc === ',') return false;
  if (t.startsWith('extends', k) && !ID_PART.test(t[k + 7] || '')) return false;
  return nc === '>' || nc === '/' || nc === '{' || /[A-Za-z_$]/.test(nc || '');
}

export function jsRanges(t, from = 0, to = t.length, jsx = false) {
  const out = [];
  const stack = [{ k: 'code', depth: 0, close: false }];
  let i = from;
  let prev = 'start';
  let dot = false;
  let ambFrom = -1;
  let ambTo = -1;
  if (from === 0 && t.startsWith('#!')) i = eol(t, 0, to);
  const regexOk = () => prev === 'start' || prev === 'op' || prev === 'kw';
  const comment = (start, end, body) => out.push({ start, end, body, suppress: start >= ambFrom && start < ambTo });
  const lineComment = s => { const e = eol(t, s, to); comment(s, e, t.slice(s + 2, e)); return e; };
  const blockComment = s => {
    const k = t.indexOf('*/', s + 2);
    const e = k < 0 || k + 2 > to ? to : k + 2;
    comment(s, e, t.slice(s + 2, k < 0 || k + 2 > to ? to : k));
    return e;
  };
  const finishElement = () => { if (stack[stack.length - 1].k === 'code') { prev = 'expr'; dot = false; } };
  while (i < to) {
    const top = stack[stack.length - 1];
    const c = t[i];
    if (top.k === 'tpl') {
      if (c === '\\') i += 2;
      else if (c === '`') { stack.pop(); i++; prev = 'expr'; dot = false; }
      else if (c === '$' && t[i + 1] === '{') { stack.push({ k: 'code', depth: 0, close: true }); i += 2; prev = 'start'; }
      else i++;
      continue;
    }
    if (top.k === 'jsxTag') {
      if (c === '/' && t[i + 1] === '>') { stack.pop(); i += 2; finishElement(); }
      else if (c === '/' && t[i + 1] === '/') i = lineComment(i);
      else if (c === '/' && t[i + 1] === '*') i = blockComment(i);
      else if (c === '>') { stack[stack.length - 1] = { k: 'jsxKids' }; i++; }
      else if (c === '"' || c === '\'') { const k = t.indexOf(c, i + 1); i = k < 0 || k >= to ? to : k + 1; }
      else if (c === '{') { stack.push({ k: 'code', depth: 0, close: true }); i++; prev = 'start'; }
      else i++;
      continue;
    }
    if (top.k === 'jsxKids') {
      if (c === '{') { stack.push({ k: 'code', depth: 0, close: true }); i++; prev = 'start'; }
      else if (c === '<' && t[i + 1] === '/') {
        const k = t.indexOf('>', i);
        i = k < 0 || k >= to ? to : k + 1;
        stack.pop();
        finishElement();
      } else if (c === '<' && t[i + 1] === '>') { stack.push({ k: 'jsxKids' }); i += 2; }
      else if (c === '<' && jsxName(t, i + 1, to) > 0) { stack.push({ k: 'jsxTag' }); i = jsxName(t, i + 1, to); }
      else i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === ' ' || c === '﻿' || c === ' ' || c === ' ') { i++; continue; }
    if (c === '/') {
      if (t[i + 1] === '/') { i = lineComment(i); continue; }
      if (t[i + 1] === '*') { i = blockComment(i); continue; }
      if (regexOk()) {
        const e = readRegex(t, i, to);
        if (e > 0) { i = e; prev = 'expr'; dot = false; continue; }
      } else if (prev === 'amb') {
        const e = readRegex(t, i, to);
        if (e > 0) { ambFrom = i; ambTo = e; }
      }
      i++; prev = 'op'; dot = false;
      continue;
    }
    if (c === '\'' || c === '"') {
      let j = i + 1;
      while (j < to) {
        const ch = t[j];
        if (ch === '\\') j += 2;
        else if (ch === c) { j++; break; }
        else if (ch === '\n') break;
        else j++;
      }
      i = Math.min(j, to); prev = 'expr'; dot = false;
      continue;
    }
    if (c === '`') { stack.push({ k: 'tpl' }); i++; continue; }
    if (c === '{') { top.depth++; i++; prev = 'op'; dot = false; continue; }
    if (c === '}') {
      i++;
      if (top.depth > 0) { top.depth--; prev = 'amb'; }
      else if (top.close) stack.pop();
      else prev = 'amb';
      dot = false;
      continue;
    }
    if (c === ')') { i++; prev = 'amb'; dot = false; continue; }
    if (c === ']') { i++; prev = 'expr'; dot = false; continue; }
    if ((c === '+' || c === '-') && t[i + 1] === c) { i += 2; prev = 'amb'; dot = false; continue; }
    if (c === '<' && jsx && regexOk() && jsxStarts(t, i, to)) {
      if (t[i + 1] === '>') { stack.push({ k: 'jsxKids' }); i += 2; }
      else { stack.push({ k: 'jsxTag' }); i = jsxName(t, i + 1, to); }
      continue;
    }
    if (c === '.' && !/[0-9]/.test(t[i + 1] || '')) { i++; prev = 'op'; dot = true; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i + 1;
      while (j < to && /[\w.]/.test(t[j])) j++;
      i = j; prev = 'expr'; dot = false;
      continue;
    }
    if (ID_START.test(c) || c === '#' || c === '\\') {
      let j = i + 1;
      while (j < to && ID_PART.test(t[j])) j++;
      const word = t.slice(i, j);
      prev = !dot && KEYWORDS.has(word) ? 'kw' : 'expr';
      dot = false; i = j;
      continue;
    }
    i++; prev = 'op'; dot = false;
  }
  return out;
}

const TS_KIND = { js: 'JS', mjs: 'JS', cjs: 'JS', jsx: 'JSX', ts: 'TS', mts: 'TS', cts: 'TS', tsx: 'TSX' };

export function tsRanges(ts, t, ext, from = 0, to = t.length) {
  const src = t.slice(from, to);
  const kind = ts.ScriptKind[TS_KIND[ext] || 'TS'];
  const sf = ts.createSourceFile(`x.${ext}`, src, ts.ScriptTarget.Latest, true, kind);
  const found = new Map();
  const jsxText = [];
  const firstDoc = ts.SyntaxKind.FirstJSDocNode;
  const lastDoc = ts.SyntaxKind.LastJSDocNode;
  const add = list => {
    for (const r of list || []) if (!found.has(r.pos)) found.set(r.pos, r);
  };
  const visit = n => {
    if (n.kind >= firstDoc && n.kind <= lastDoc) return;
    if (n.kind === ts.SyntaxKind.JsxText) { jsxText.push([n.pos, n.end]); return; }
    add(ts.getLeadingCommentRanges(src, n.pos));
    add(ts.getTrailingCommentRanges(src, n.end));
    for (const ch of n.getChildren(sf)) visit(ch);
  };
  visit(sf);
  const ranges = [...found.values()]
    .filter(r => !jsxText.some(([a, b]) => r.pos >= a && r.pos < b))
    .sort((a, b) => a.pos - b.pos);
  const out = [];
  let reach = -1;
  for (const r of ranges) {
    if (r.pos < reach) continue;
    reach = r.end;
    const line = r.kind === ts.SyntaxKind.SingleLineCommentTrivia;
    out.push({ start: from + r.pos, end: from + r.end, body: src.slice(r.pos + 2, line ? r.end : r.end - 2), suppress: false });
  }
  return out;
}

function codeRanges(t, ext, opts, from = 0, to = t.length) {
  if (opts && opts.ts) {
    try { return tsRanges(opts.ts, t, ext, from, to); } catch {}
  }
  return jsRanges(t, from, to, JSX_EXT.has(ext));
}

export function cssRanges(t, from = 0, to = t.length, lineComments = false) {
  const out = [];
  let i = from;
  while (i < to) {
    const c = t[i];
    if (c === '/' && t[i + 1] === '*') {
      const k = t.indexOf('*/', i + 2);
      const e = k < 0 || k + 2 > to ? to : k + 2;
      out.push({ start: i, end: e, body: t.slice(i + 2, k < 0 || k + 2 > to ? to : k), suppress: false });
      i = e;
    } else if (lineComments && c === '/' && t[i + 1] === '/') {
      const e = eol(t, i, to);
      out.push({ start: i, end: e, body: t.slice(i + 2, e), suppress: false });
      i = e;
    } else if (c === '"' || c === '\'') {
      let j = i + 1;
      while (j < to && t[j] !== c && t[j] !== '\n') j += t[j] === '\\' ? 2 : 1;
      i = Math.min(j + 1, to);
    } else if ((c === 'u' || c === 'U') && /^url\(/i.test(t.slice(i, i + 4)) && !/[\w-]/.test(t[i - 1] || '')) {
      let j = i + 4;
      while (j < to && /[ \t]/.test(t[j])) j++;
      if (t[j] === '"' || t[j] === '\'') i = j;
      else {
        while (j < to && t[j] !== ')' && t[j] !== '\n') j += t[j] === '\\' ? 2 : 1;
        i = Math.min(j + 1, to);
      }
    } else i++;
  }
  return out;
}

const SCRIPT_TYPES = new Set(['', 'module', 'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript', 'text/babel', 'text/jsx', 'text/typescript', 'text/tsx']);

function attr(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]).trim().toLowerCase() : null;
}

function tagEnd(t, i) {
  let q = null;
  let depth = 0;
  for (let j = i; j < t.length; j++) {
    const ch = t[j];
    if (q) { if (ch === q) q = null; }
    else if (ch === '"' || ch === '\'') q = ch;
    else if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === '>' && depth === 0) return j + 1;
  }
  return t.length;
}

export function htmlRanges(t, opts) {
  const out = [];
  const n = t.length;
  let i = 0;
  while (i < n) {
    if (t.startsWith('<!--', i)) {
      const k = t.indexOf('-->', i + 4);
      const e = k < 0 ? n : k + 3;
      out.push({ start: i, end: e, body: t.slice(i + 4, k < 0 ? n : k), suppress: false });
      i = e;
    } else if (t[i] === '<' && t[i + 1] === '!') {
      const k = t.indexOf('>', i);
      i = k < 0 ? n : k + 1;
    } else if (t[i] === '<' && /[A-Za-z]/.test(t[i + 1] || '')) {
      const m = /^<([A-Za-z][\w:-]*)/.exec(t.slice(i, i + 64));
      const name = m[1].toLowerCase();
      const e = tagEnd(t, i + m[0].length);
      const tag = t.slice(i, e);
      i = e;
      if ((name !== 'script' && name !== 'style') || /\/\s*>$/.test(tag)) continue;
      const close = t.slice(e).search(new RegExp(`</${name}\\b`, 'i'));
      const stop = close < 0 ? n : e + close;
      const lang = attr(tag, 'lang');
      const type = attr(tag, 'type');
      if (name === 'style') {
        const lc = lang === 'scss' || lang === 'less' || lang === 'sass';
        out.push(...cssRanges(t, e, stop, lc));
      } else if (type === null || SCRIPT_TYPES.has(type)) {
        let ext = 'js';
        let jsx = false;
        if (lang === 'ts' || lang === 'typescript' || type === 'text/typescript') ext = 'ts';
        if (lang === 'tsx' || type === 'text/tsx') { ext = 'tsx'; jsx = true; }
        if (lang === 'jsx' || type === 'text/babel' || type === 'text/jsx') { ext = 'jsx'; jsx = true; }
        if (opts && opts.ts) {
          try { out.push(...tsRanges(opts.ts, t, ext, e, stop)); i = stop; continue; } catch {}
        }
        out.push(...jsRanges(t, e, stop, jsx));
      }
      i = stop;
    } else i++;
  }
  return out;
}

const HEREDOC = {
  sh: /^<<(-?)[ \t]*(['"]?)([A-Za-z_][\w]*)\2/,
  rb: /^<<([~-]?)(['"`]?)([A-Za-z_]\w*)\2/,
};

export function hashRanges(t, ext) {
  const mode = ext === 'py' ? 'py' : ext === 'rb' ? 'rb' : ext === 'yml' || ext === 'yaml' ? 'yml' : 'sh';
  const out = [];
  const n = t.length;
  let i = 0;
  let lineStart = 0;
  let lineComment = -1;
  let pending = [];
  let block = -1;
  const indentOf = s => /^[ \t]*/.exec(t.slice(s, eol(t, s, n)))[0].length;
  if (t.startsWith('#!')) i = eol(t, 0, n);
  const atLine = () => {
    while (i < n) {
      if (block >= 0) {
        const e = eol(t, i, n);
        const ln = t.slice(i, e);
        if (ln.trim() === '' || indentOf(i) > block) { i = e + 1; continue; }
        block = -1;
      }
      if (mode === 'rb' && t.startsWith('=begin', i) && /[\s]/.test(t[i + 6] || '\n')) {
        const k = t.indexOf('\n=end', i);
        const e = k < 0 ? n : eol(t, k + 1, n);
        out.push({ start: i, end: e, body: t.slice(i + 6, k < 0 ? n : k), suppress: false });
        i = Math.min(e + 1, n);
        continue;
      }
      break;
    }
    lineStart = i;
    lineComment = -1;
  };
  const endLine = () => {
    if (mode === 'yml') {
      const text = t.slice(lineStart, lineComment >= 0 ? lineComment : i);
      if (/(^|\s)[|>][-+1-9]{0,2}\s*$/.test(text)) block = indentOf(lineStart);
    }
    i++;
    for (const h of pending) {
      while (i < n) {
        const e = eol(t, i, n);
        const ln = t.slice(i, e).replace(/\r$/, '');
        i = Math.min(e + 1, n);
        const cmp = h.strip === '-' && mode === 'sh' ? ln.replace(/^\t+/, '') : h.strip ? ln.trim() : ln;
        if (cmp === h.delim) break;
      }
    }
    pending = [];
    atLine();
  };
  const skipQuoted = (q, escapes, multi) => {
    let j = i + 1;
    while (j < n) {
      const ch = t[j];
      if (escapes && ch === '\\') { j += 2; continue; }
      if (ch === q) {
        if (mode === 'yml' && q === '\'' && t[j + 1] === '\'') { j += 2; continue; }
        return j + 1;
      }
      if (ch === '\n' && !multi) return j;
      j++;
    }
    return n;
  };
  atLine();
  while (i < n) {
    const c = t[i];
    if (c === '\n') { endLine(); continue; }
    if (c === '#') {
      const before = t[i - 1];
      const ok = mode === 'py' || i === lineStart || before === ' ' || before === '\t';
      if (ok) {
        const e = eol(t, i, n);
        out.push({ start: i, end: e, body: t.slice(i + 1, e), suppress: false });
        lineComment = i;
        i = e;
        continue;
      }
      i++;
      continue;
    }
    if (c === '\\' && mode !== 'yml') { i += t[i + 1] === '\n' ? 1 : 2; continue; }
    if (mode === 'py' && (t.startsWith('"""', i) || t.startsWith('\'\'\'', i))) {
      const q = t.slice(i, i + 3);
      let j = i + 3;
      while (j < n && !t.startsWith(q, j)) j += t[j] === '\\' ? 2 : 1;
      i = Math.min(j + 3, n);
      continue;
    }
    if (c === '\'' || c === '"' || (c === '`' && (mode === 'sh' || mode === 'rb'))) {
      if (mode === 'yml') {
        let k = i - 1;
        while (k >= lineStart && (t[k] === ' ' || t[k] === '\t')) k--;
        if (k >= lineStart && !':-[{,?'.includes(t[k])) { i++; continue; }
      }
      const escapes = !(mode === 'sh' && c === '\'') || t[i - 1] === '$';
      i = skipQuoted(c, escapes, mode !== 'py');
      continue;
    }
    if (c === '<' && (mode === 'sh' || mode === 'rb') && t[i + 1] === '<' && t[i + 2] !== '<') {
      const m = HEREDOC[mode].exec(t.slice(i, i + 80));
      if (m) { pending.push({ strip: m[1], delim: m[3] }); i += m[0].length; continue; }
      i += 2;
      continue;
    }
    i++;
  }
  return out;
}

function rawRanges(text, ext, opts) {
  if (JS_EXT.has(ext)) return codeRanges(text, ext, opts);
  if (CSS_EXT.has(ext)) return cssRanges(text, 0, text.length, ext !== 'css');
  if (HTML_EXT.has(ext)) return htmlRanges(text, opts);
  if (HASH_EXT.has(ext)) return hashRanges(text, ext);
  return [];
}

export function scanRanges(text, ext, opts = {}) {
  const e = String(ext || '').replace(/^\./, '').toLowerCase();
  const t = String(text ?? '');
  const ranges = rawRanges(t, e, opts || {});
  if (!ranges.length) return [];
  const starts = [0];
  for (let k = 0; k < t.length; k++) if (t[k] === '\n') starts.push(k + 1);
  const lineOf = off => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= off) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
  const lines = t.split('\n');
  const seen = new Map();
  for (const r of ranges.sort((a, b) => a.start - b.start)) {
    if (r.suppress || isDirective(r.body)) continue;
    const line = lineOf(r.start);
    const endLine = Math.max(line, lineOf(Math.max(r.start, r.end - 1)));
    const old = seen.get(line);
    if (old) { old.endLine = Math.max(old.endLine, endLine); continue; }
    seen.set(line, { line, endLine, text: lines[line - 1].trim().slice(0, 80) });
  }
  return [...seen.values()];
}

export function scanText(text, ext, opts = {}) {
  return scanRanges(text, ext, opts).map(({ line, text: s }) => ({ line, text: s }));
}
