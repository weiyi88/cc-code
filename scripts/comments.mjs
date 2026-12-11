#!/usr/bin/env node
// 零注释扫描 CLI（零 LLM）。宪法第四条的机器判定。
//   node scripts/comments.mjs [--root <目录>] [--base <提交>] [文件...]
//   给文件：只扫这些文件全文；给 --base：已跟踪文件只报新增行上的注释 + 未跟踪文件全文；都不给：git ls-files + 未跟踪非忽略文件全文
//   不是 git 仓库时退回递归遍历。输出每处一行 `COMMENT <相对路径>:<行号> <该行文本>`，最后一行 COMMENTS=ok 或 COMMENTS=<处数>
//   有注释退出码 1，否则 0。项目根下能解析到 typescript 时用它精确解析 JS 家族。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { scanRanges, supported } from './lib/comments.mjs';

const SKIP_DIRS = new Set(['node_modules', '.git', '.claude', 'dist', 'build', '.next', 'coverage']);
const LOCKS = new Set(['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb', 'Gemfile.lock', 'poetry.lock', 'Pipfile.lock', 'Cargo.lock', 'composer.lock', 'uv.lock']);
const MAX_BYTES = 2 * 1024 * 1024;

function parseArgs(argv) {
  const a = { root: null, base: null, files: [] };
  for (let k = 0; k < argv.length; k++) {
    const v = argv[k];
    if (v === '--root') a.root = argv[++k];
    else if (v.startsWith('--root=')) a.root = v.slice(7);
    else if (v === '--base') a.base = argv[++k];
    else if (v.startsWith('--base=')) a.base = v.slice(7);
    else a.files.push(v);
  }
  return a;
}

function skipPath(rel) {
  const segs = rel.split('/').filter(Boolean);
  if (!segs.length) return true;
  if (segs.some(s => SKIP_DIRS.has(s))) return true;
  if (segs[0] === '.cc-code' && segs[1] !== 'test') return true;
  const base = segs[segs.length - 1];
  if (LOCKS.has(base) || /\.lock$/.test(base)) return true;
  if (/\.min\.[cm]?js$/i.test(base) || /\.map$/i.test(base)) return true;
  if (/\.d\.[cm]?ts$/i.test(base)) return true;
  return false;
}

const extOf = rel => path.extname(rel).slice(1).toLowerCase();

function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

function isRepo(root) {
  try { return git(root, ['rev-parse', '--is-inside-work-tree']).trim() === 'true'; } catch { return false; }
}

const zlist = s => s.split('\0').filter(Boolean);

function untracked(root) {
  return zlist(git(root, ['ls-files', '-z', '--others', '--exclude-standard']));
}

function walk(root) {
  const out = [];
  const rec = rel => {
    let ents;
    try { ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        if (r.startsWith('.cc-code/') && r !== '.cc-code/test' && !r.startsWith('.cc-code/test/')) continue;
        rec(r);
      } else if (e.isFile()) out.push(r);
    }
  };
  rec('');
  return out;
}

function allFiles(root) {
  if (!isRepo(root)) return walk(root);
  try {
    return [...new Set([...zlist(git(root, ['ls-files', '-z'])), ...untracked(root)])];
  } catch (e) {
    process.stderr.write(`comments: git ls-files 失败，改为遍历目录：${String(e.stderr || e.message).trim()}\n`);
    return walk(root);
  }
}

function unquote(p) {
  if (!p.startsWith('"')) return p;
  try { return JSON.parse(p); } catch { return p.slice(1, -1); }
}

function addedLines(root, base) {
  const diff = git(root, ['-c', 'core.quotePath=false', 'diff', '-U0', '--no-color', '--no-ext-diff', '--relative', '--src-prefix=a/', '--dst-prefix=b/', base, '--']);
  const map = new Map();
  let file = null;
  let header = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) { header = true; file = null; continue; }
    if (header && line.startsWith('+++ ')) {
      const p = unquote(line.slice(4).replace(/\t$/, ''));
      file = p === '/dev/null' ? null : p.replace(/^b\//, '');
      if (file && !map.has(file)) map.set(file, new Set());
      continue;
    }
    if (line.startsWith('@@')) {
      header = false;
      const m = /\+(\d+)(?:,(\d+))?/.exec(line);
      if (!file || !m) continue;
      const start = Number(m[1]);
      const count = m[2] === undefined ? 1 : Number(m[2]);
      for (let k = 0; k < count; k++) map.get(file).add(start + k);
    }
  }
  return map;
}

function loadTs(root) {
  try { return createRequire(path.join(root, 'package.json'))('typescript'); } catch { return null; }
}

function read(abs) {
  try {
    const st = fs.statSync(abs);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    const buf = fs.readFileSync(abs);
    if (buf.includes(0)) return null;
    return buf.toString('utf8');
  } catch { return null; }
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  const root = path.resolve(a.root || process.env.CC_ROOT || process.cwd());
  const ts = loadTs(root);
  const opts = ts ? { ts } : {};
  const jobs = [];
  if (a.files.length) {
    for (const f of a.files) {
      const abs = path.resolve(root, f);
      jobs.push({ rel: path.relative(root, abs).split(path.sep).join('/'), lines: null });
    }
  } else {
    let done = false;
    if (a.base) {
      try {
        const map = addedLines(root, a.base);
        for (const [rel, set] of map) jobs.push({ rel, lines: set });
        for (const rel of untracked(root)) if (!map.has(rel)) jobs.push({ rel, lines: null });
        done = true;
      } catch (e) {
        process.stderr.write(`comments: git diff ${a.base} 失败，改为扫描全部文件：${String(e.stderr || e.message).trim()}\n`);
      }
    }
    if (!done) for (const rel of allFiles(root)) jobs.push({ rel, lines: null });
  }
  const hits = [];
  const seen = new Set();
  for (const job of jobs) {
    if (seen.has(job.rel)) continue;
    seen.add(job.rel);
    if (job.lines && !job.lines.size) continue;
    if (skipPath(job.rel) || !supported(extOf(job.rel))) continue;
    const text = read(path.join(root, job.rel));
    if (text === null) continue;
    for (const r of scanRanges(text, extOf(job.rel), opts)) {
      if (job.lines) {
        let hit = false;
        for (let k = r.line; k <= r.endLine && !hit; k++) hit = job.lines.has(k);
        if (!hit) continue;
      }
      hits.push({ rel: job.rel, line: r.line, text: r.text });
    }
  }
  hits.sort((x, y) => (x.rel < y.rel ? -1 : x.rel > y.rel ? 1 : x.line - y.line));
  const out = hits.map(h => `COMMENT ${h.rel}:${h.line} ${h.text}`);
  out.push(`COMMENTS=${hits.length ? hits.length : 'ok'}`);
  process.stdout.write(`${out.join('\n')}\n`);
  process.exitCode = hits.length ? 1 : 0;
}

main();
