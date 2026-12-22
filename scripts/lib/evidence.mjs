import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadProfile } from './profile.mjs';

export const MAX_ENTRIES = 64;
export const CACHE_REL = '.cc-code/.runtime/evidence-cache.json';

const FORMAT = 'cc-evidence-v1';
const SKIP_DIRS = new Set([
  '.git',
  '.cc-code',
  '.codegraph',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.venv',
  '__pycache__',
  'coverage',
  'target',
]);
const VOLATILE_ENV = new Set([
  '_',
  'PWD',
  'OLDPWD',
  'SHLVL',
  'RANDOM',
  'SECONDS',
  'LINENO',
  'PPID',
  'BASHPID',
  'COLUMNS',
  'LINES',
  'TERM_SESSION_ID',
  'ITERM_SESSION_ID',
  'TMUX_PANE',
]);
const LOCK_NAMES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
  'deno.lock',
  'Pipfile.lock',
  'poetry.lock',
  'uv.lock',
  'requirements.txt',
  'Cargo.lock',
  'go.sum',
  'go.mod',
  'composer.lock',
  'Gemfile.lock',
];
const TEMPLATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates');
const KEY_RE = /^[a-f0-9]{64}$/;

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256Text(text) {
  return sha256Buffer(Buffer.from(String(text), 'utf8'));
}

function readBuffer(file) {
  return fs.readFileSync(file);
}

function fileDigest(file) {
  return sha256Buffer(readBuffer(file));
}

function isDirectory(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function walkDir(absDir, relDir, skipDirs) {
  const out = [];
  const visit = (abs, rel) => {
    const entries = fs.readdirSync(abs, { withFileTypes: true });
    for (const entry of entries) {
      const name = entry.name;
      const childRel = rel ? `${rel}/${name}` : name;
      const childAbs = path.join(abs, name);
      if (entry.isDirectory()) {
        if (skipDirs.has(name)) continue;
        visit(childAbs, childRel);
      } else if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(childAbs);
        out.push({ rel: childRel, hash: sha256Text(`symlink\0${target}`) });
      } else if (entry.isFile()) {
        out.push({ rel: childRel, hash: fileDigest(childAbs) });
      } else {
        const st = fs.lstatSync(childAbs);
        if (st.isFile()) out.push({ rel: childRel, hash: fileDigest(childAbs) });
        else if (st.isSymbolicLink()) {
          const target = fs.readlinkSync(childAbs);
          out.push({ rel: childRel, hash: sha256Text(`symlink\0${target}`) });
        }
      }
    }
  };
  visit(absDir, relDir || '');
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

function optionalTree(absDir, skipDirs) {
  let st;
  try {
    st = fs.statSync(absDir);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
  if (!st.isDirectory()) throw new Error('检测目录不是目录');
  return walkDir(absDir, '', skipDirs);
}

function validRel(rel) {
  if (typeof rel !== 'string' || !rel) return false;
  if (/[\x00-\x1f\x7f]/.test(rel)) return false;
  if (rel.includes('\\') || rel.startsWith('/')) return false;
  if (/^[A-Za-z]:/.test(rel)) return false;
  const parts = rel.split('/');
  return parts.every(p => p && p !== '.' && p !== '..');
}

function manifestHashMatches(expected, buf) {
  const sha = sha256Buffer(buf);
  if (sha.startsWith(expected)) return true;
  const header = Buffer.from(`blob ${buf.length}\0`, 'utf8');
  const gitHash = crypto.createHash('sha1').update(header).update(buf).digest('hex');
  return gitHash.startsWith(expected);
}

function readManifest(root, manifestPath) {
  let text;
  try {
    text = fs.readFileSync(manifestPath, 'utf8');
  } catch {
    throw new Error('无法读取 manifest.now');
  }
  if (text.includes('\0')) throw new Error('manifest.now 已损坏');
  const rawLines = text === '' ? [] : (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n');
  const entries = [];
  const seen = new Set();
  for (const line of rawLines) {
    if (!line || line.includes('\r')) throw new Error('manifest.now 行格式无效');
    const parts = line.split('\t');
    if (parts.length !== 2) throw new Error('manifest.now 行格式无效');
    const [hash, second] = parts;
    if (!/^[a-f0-9]{7,64}$/.test(hash)) throw new Error('manifest.now 哈希格式无效');
    let type = 'business';
    let rel = second;
    if (second.startsWith('SPEC:')) {
      type = 'spec';
      rel = second.slice(5);
      if (!(rel === '.cc-code/design.md' || /^\.cc-code\/prd\/[^/]+\.md$/.test(rel))) {
        throw new Error('manifest.now 需求路径无效');
      }
    } else if (rel.startsWith('.cc-code/')) {
      throw new Error('manifest.now 业务路径无效');
    }
    if (!validRel(rel)) throw new Error('manifest.now 路径无效');
    const key = `${type}:${rel}`;
    if (seen.has(key)) throw new Error('manifest.now 路径重复');
    seen.add(key);
    const abs = path.resolve(root, rel);
    const base = root.endsWith(path.sep) ? root : root + path.sep;
    if (!abs.startsWith(base)) throw new Error('manifest.now 路径越界');
    let buf;
    try {
      if (!fs.statSync(abs).isFile()) throw new Error('not file');
      buf = fs.readFileSync(abs);
    } catch {
      throw new Error('manifest.now 指向的文件不可读');
    }
    if (!manifestHashMatches(hash, buf)) throw new Error('manifest.now 与当前文件内容不一致');
    entries.push({ type, rel, hash: sha256Buffer(buf), manifestHash: hash });
  }
  entries.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return entries;
}

function normalizeStandards(text) {
  return String(text)
    .replace(/\r\n/g, '\n')
    .replace(/^\| 任务 \| .* \|$/gm, '| 任务 | * |')
    .replace(/\btaskId=[^\s]+/g, 'taskId=*')
    .replace(/\bdigest=[a-f0-9]+/g, 'digest=*');
}

function readSpecInputs(root) {
  const parts = [];
  const prdDir = path.join(root, '.cc-code', 'prd');
  let names = null;
  try {
    names = fs.readdirSync(prdDir, { withFileTypes: true })
      .filter(e => e.isFile() && e.name.endsWith('.md'))
      .map(e => e.name)
      .sort();
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw new Error('无法读取需求目录');
  }
  if (names === null) parts.push('prd:absent');
  else {
    if (!names.length) parts.push('prd:empty');
    for (const name of names) {
      parts.push(`prd:${name}:${fileDigest(path.join(prdDir, name))}`);
    }
  }
  const design = path.join(root, '.cc-code', 'design.md');
  parts.push(isFile(design) ? `design:${fileDigest(design)}` : 'design:absent');
  const standards = path.join(root, '.cc-code', '.runtime', 'standards.md');
  if (isFile(standards)) {
    let text;
    try {
      text = fs.readFileSync(standards, 'utf8');
    } catch {
      throw new Error('无法读取检测标准');
    }
    parts.push(`standards:${sha256Text(normalizeStandards(text))}`);
  } else {
    parts.push('standards:absent');
  }
  const pending = path.join(root, '.cc-code', '.runtime', 'pending-plan.md');
  parts.push(isFile(pending) ? `pending:${fileDigest(pending)}` : 'pending:absent');
  return parts;
}

function readCheckInputs(root) {
  const parts = [];
  const checkDir = path.join(root, '.cc-code', 'test', 'check');
  const tree = optionalTree(checkDir, new Set());
  if (tree === null) parts.push('checks:absent');
  else {
    if (!tree.length) parts.push('checks:empty');
    for (const item of tree) parts.push(`check:${item.rel}:${item.hash}`);
  }
  for (const name of ['run.sh', 'check-lib.mjs']) {
    const file = path.join(TEMPLATE_DIR, name);
    parts.push(isFile(file) ? `template:${name}:${fileDigest(file)}` : `template:${name}:absent`);
  }
  return parts;
}

function readLocks(root) {
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    throw new Error('无法读取项目根目录');
  }
  const names = new Set(LOCK_NAMES);
  for (const e of entries) {
    if (!e.isFile()) continue;
    if (/lock(\.json|\.ya?ml|b)?$/i.test(e.name) || e.name === 'go.sum') names.add(e.name);
  }
  const parts = [];
  for (const name of [...names].sort()) {
    const file = path.join(root, name);
    if (!isFile(file)) continue;
    parts.push(`${name}:${fileDigest(file)}`);
  }
  return parts;
}

function readEnv(root) {
  const profile = loadProfile(root);
  if (profile.errors.length) throw new Error('有效配置存在错误');
  const env = {};
  for (const key of Object.keys(process.env).sort()) {
    if (VOLATILE_ENV.has(key)) continue;
    const value = process.env[key];
    if (value === undefined) continue;
    env[key] = value;
  }
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    profile: profile.values,
    sources: profile.sources,
    env,
  };
}

function parseModules(raw) {
  const tokens = String(raw).split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    if (!validRel(token) || token.includes('/')) throw new Error('模块码无效');
  }
  return [...new Set(tokens)].sort();
}

function computeEvidence(rootArg, manifestArg, modulesArg) {
  if (!path.isAbsolute(rootArg) || !path.isAbsolute(manifestArg)) throw new Error('路径必须为绝对路径');
  const root = path.resolve(rootArg);
  if (!isDirectory(root)) throw new Error('项目根目录不可用');
  if (!isFile(manifestArg)) throw new Error('manifest.now 不可用');
  const modules = parseModules(modulesArg);
  const entries = readManifest(root, manifestArg);
  const tree = walkDir(root, '', SKIP_DIRS);
  const spec = readSpecInputs(root);
  const checks = readCheckInputs(root);
  const locks = readLocks(root);
  const env = readEnv(root);

  const h = crypto.createHash('sha256');
  const add = (name, value) => {
    h.update(name);
    h.update('\0');
    h.update(value);
    h.update('\0');
  };
  add('format', FORMAT);
  add('modules', JSON.stringify(modules));
  add('manifest', JSON.stringify(entries.map(e => [e.type, e.rel, e.hash, e.manifestHash])));
  add('tree', JSON.stringify(tree.map(e => [e.rel, e.hash])));
  add('spec', JSON.stringify(spec));
  add('checks', JSON.stringify(checks));
  add('locks', JSON.stringify(locks));
  add('env', JSON.stringify(env));
  return h.digest('hex');
}

function cachePathOf(root) {
  return path.join(root, CACHE_REL);
}

function loadCache(root) {
  const file = cachePathOf(root);
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return [];
    throw new Error('证据缓存不可读');
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('证据缓存已损坏');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('证据缓存已损坏');
  const keys = Object.keys(data).sort();
  if (keys.length !== 2 || keys[0] !== 'keys' || keys[1] !== 'version') throw new Error('证据缓存已损坏');
  if (data.version !== 1 || !Array.isArray(data.keys)) throw new Error('证据缓存已损坏');
  if (data.keys.length > MAX_ENTRIES) throw new Error('证据缓存已损坏');
  const seen = new Set();
  for (const key of data.keys) {
    if (typeof key !== 'string' || !KEY_RE.test(key) || seen.has(key)) throw new Error('证据缓存已损坏');
    seen.add(key);
  }
  return data.keys.slice();
}

function saveCache(root, keys) {
  const file = cachePathOf(root);
  const dir = path.dirname(file);
  let tmp = '';
  try {
    fs.mkdirSync(dir, { recursive: true });
    tmp = path.join(dir, `.evidence-${process.pid}-${crypto.randomBytes(8).toString('hex')}.tmp`);
    fs.writeFileSync(tmp, `${JSON.stringify({ version: 1, keys })}\n`);
    fs.renameSync(tmp, file);
    tmp = '';
  } catch {
    if (tmp) {
      try {
        fs.unlinkSync(tmp);
      } catch {}
    }
    throw new Error('证据缓存写入失败');
  }
}

function readStdinKey() {
  let raw;
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    throw new Error('无法读取标准输入');
  }
  const text = raw.trim();
  if (!KEY_RE.test(text)) throw new Error('标准输入证据 key 无效');
  return text;
}

function main(argv) {
  if (argv.length !== 4) throw new Error('用法：evidence.mjs <项目根绝对路径> <manifest.now 绝对路径> <模块码> <predict|pass|fail>');
  const [rootArg, manifestArg, modulesArg, mode] = argv;
  if (!['predict', 'pass', 'fail'].includes(mode)) throw new Error('模式无效');
  const key = computeEvidence(rootArg, manifestArg, modulesArg);
  const cache = loadCache(path.resolve(rootArg));
  if (mode === 'predict') {
    process.stdout.write(`${key}\n`);
    return;
  }
  const given = readStdinKey();
  if (given !== key) throw new Error('输入漂移或证据 key 不一致');
  const predicted = cache.includes(key);
  let next = cache.filter(k => k !== key);
  let mismatch = false;
  if (mode === 'pass') {
    next.push(key);
    if (next.length > MAX_ENTRIES) next = next.slice(next.length - MAX_ENTRIES);
    saveCache(path.resolve(rootArg), next);
  } else {
    mismatch = predicted;
    if (predicted) saveCache(path.resolve(rootArg), next);
  }
  process.stdout.write(`${JSON.stringify({ key, predicted, actual: mode, mismatch })}\n`);
}

const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (IS_MAIN) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`evidence: ${err && err.message ? err.message : '未知错误'}\n`);
    process.exitCode = 1;
  }
}
