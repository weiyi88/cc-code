#!/usr/bin/env node
/**
 * cc-code takeover — 文件分桶与恒等式自检（零 LLM、零 npm 依赖、只读）
 *
 * 用法: node takeover-buckets.mjs <project_root> <out_dir>
 * 产出: <out_dir>/files.json  { total, buckets:{name:[files]}, identity:{sum,total,ok}, unparsed:[...] }
 *
 * 保证：项目文件（git ls-files + 未跟踪且未忽略的文件）每个必入且仅入一个桶；
 *       各桶之和 ≠ 总数 → 退出码 3（脚本自身缺陷，不出产物）。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || '.');
const out = path.resolve(process.argv[3] || path.join(root, '.cc-code/.takeover'));
fs.mkdirSync(out, { recursive: true });

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}
function listFiles() {
  let raw;
  try {
    raw = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  } catch {
    const acc = [];
    (function walk(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name === '.git' || e.name === 'node_modules') continue;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else acc.push(path.relative(root, p));
      }
    })(root);
    return acc.sort();
  }
  const set = new Set(raw.split('\0').filter(Boolean));
  return [...set].filter((f) => fs.existsSync(path.join(root, f)) && !fs.lstatSync(path.join(root, f)).isDirectory()).sort();
}

const PARSEABLE = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte',
  '.py', '.go', '.java', '.kt', '.rb', '.php', '.rs', '.cs', '.swift', '.c', '.cc', '.cpp', '.h', '.hpp',
]);
const UNPARSEABLE_SRC = new Set([
  '.scala', '.dart', '.lua', '.ex', '.exs', '.erl', '.hs', '.clj', '.pl', '.r', '.groovy', '.m', '.mm', '.sh', '.bash', '.zsh', '.ps1', '.sql',
]);
const CONFIG_EXT = new Set(['.json', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.conf', '.env', '.properties', '.lock', '.xml', '.gradle', '.mod', '.sum']);
const CONFIG_NAME = /^(Dockerfile|Makefile|Procfile|\.gitignore|\.gitattributes|\.editorconfig|\.npmrc|\.nvmrc|\.prettierrc.*|\.eslintrc.*|\.babelrc.*|LICENSE.*|CODEOWNERS|Gemfile|Rakefile|\.env.*|.*\.config\.(js|ts|mjs|cjs))$/;
const DOC_EXT = new Set(['.md', '.mdx', '.rst', '.txt', '.adoc']);
const ASSET_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.ico', '.bmp', '.avif', '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.mp4', '.wav', '.mov', '.webm', '.pdf', '.zip', '.tar', '.gz', '.xlsx', '.xls', '.pptx', '.docx', '.csv', '.db', '.sqlite', '.sqlite3',
]);
const STYLE_EXT = new Set(['.css', '.scss', '.sass', '.less', '.styl']);
const MARKUP_EXT = new Set(['.html', '.htm', '.ejs', '.hbs', '.pug', '.jinja', '.jinja2', '.twig', '.erb', '.wxml', '.wxss']);
const TEST_RE = /(^|\/)(__tests__|tests?|spec|e2e|cypress|__mocks__)(\/|$)|\.(test|spec)\.[a-z0-9]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$|(^|\/)conftest\.py$/i;
const GENERATED_RE = /(^|\/)(dist|build|out|\.next|\.nuxt|coverage|target|__pycache__|\.turbo|\.output|generated|gen)(\/|$)|\.min\.(js|css)$|\.map$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|Cargo\.lock|composer\.lock|Gemfile\.lock|bun\.lockb?)$/i;
const VENDORED_RE = /(^|\/)(node_modules|vendor|venv|\.venv|site-packages|bower_components|Pods)(\/|$)/i;

function bucketOf(f) {
  const base = path.basename(f);
  const ext = path.extname(f).toLowerCase();
  if (VENDORED_RE.test(f)) return 'vendored';
  if (GENERATED_RE.test(f)) return 'generated';
  if (TEST_RE.test(f) && (PARSEABLE.has(ext) || UNPARSEABLE_SRC.has(ext))) return 'test';
  if (PARSEABLE.has(ext)) return 'source';
  if (UNPARSEABLE_SRC.has(ext)) return 'source_unparsed';
  if (MARKUP_EXT.has(ext)) return 'markup';
  if (STYLE_EXT.has(ext)) return 'style';
  if (CONFIG_NAME.test(base) || CONFIG_EXT.has(ext)) return 'config';
  if (DOC_EXT.has(ext)) return 'doc';
  if (ASSET_EXT.has(ext)) return 'asset';
  return 'other';
}

const files = listFiles();
const buckets = {};
for (const f of files) {
  const b = bucketOf(f);
  (buckets[b] ||= []).push(f);
}
const sum = Object.values(buckets).reduce((n, a) => n + a.length, 0);
const dup = files.length - new Set(files).size;
const identity = { sum, total: files.length, duplicates: dup, ok: sum === files.length && dup === 0 };

if (!identity.ok) {
  console.error(`IDENTITY_FAIL sum=${sum} total=${files.length} dup=${dup}`);
  process.exit(3);
}

const result = {
  root,
  total: files.length,
  buckets,
  counts: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length])),
  identity,
  unparsed: buckets.source_unparsed || [],
  other: buckets.other || [],
};
fs.writeFileSync(path.join(out, 'files.json'), JSON.stringify(result, null, 2));
console.log(`BUCKETS total=${files.length} identity=ok ${Object.entries(result.counts).map(([k, v]) => `${k}=${v}`).join(' ')}`);
