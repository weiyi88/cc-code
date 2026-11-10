#!/usr/bin/env node
/**
 * cc-code takeover — 后端运行时取证（零 LLM、零 npm 依赖、只读）
 *
 * 用法: node takeover-runtime.mjs <project_root> <out_dir> [timeout_sec=90]
 * 读:   <out_dir>/facts-static.json
 * 产出: <out_dir>/facts-runtime.json
 *
 * 做三件事，每件失败都带原因降级，绝不静默：
 *   ① 接口：只「加载」应用、读框架自己的路由表，不监听端口。Flask / FastAPI（Python）、Express / Koa / Fastify / Hono（Node）。
 *   ② OpenAPI：FastAPI 直接取 app.openapi()（含入参出参 schema）。
 *   ③ 数据库：SQLite 文件只读内省（node:sqlite，零驱动）。其他数据库不连，降级为静态。
 * 超时由本脚本实现（macOS 没有 timeout 命令）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || '.');
const out = path.resolve(process.argv[3] || path.join(root, '.cc-code/.takeover'));
const PROFILE_FILE = path.join(root, '.cc-code', '.runtime', 'profile.effective.json');
const PROFILE = (() => { try { return JSON.parse(fs.readFileSync(PROFILE_FILE, 'utf8')); } catch { return {}; } })();
const TK = (PROFILE.workflow && PROFILE.workflow.takeover) || {};
const TIMEOUT = (Number(process.argv[4]) || Number(TK.timeoutSeconds) || 90) * 1000;
const st = JSON.parse(fs.readFileSync(path.join(out, 'facts-static.json'), 'utf8'));
const files = JSON.parse(fs.readFileSync(path.join(out, 'files.json'), 'utf8'));
const fw = new Set(st.frameworks);

const res = { generatedFrom: 'runtime', status: {}, endpoints: [], openapi: null, tables: [], notes: [] };
const PROBES = path.join(path.dirname(new URL(import.meta.url).pathname), 'takeover-probes');

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', timeout: opts.timeout || TIMEOUT, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...opts.env } });
  if (r.error && r.error.code === 'ETIMEDOUT') return { ok: false, why: `超时 ${(opts.timeout || TIMEOUT) / 1000}s`, stdout: r.stdout || '', stderr: r.stderr || '' };
  if (r.error) return { ok: false, why: String(r.error.message), stdout: '', stderr: '' };
  return { ok: r.status === 0, why: r.status === 0 ? '' : `退出码 ${r.status}`, stdout: r.stdout, stderr: r.stderr };
}

function findPython() {
  for (const p of ['.venv/bin/python', 'venv/bin/python', 'env/bin/python', '.venv/Scripts/python.exe', 'venv/Scripts/python.exe'])
    if (fs.existsSync(path.join(root, p))) return path.join(root, p);
  return 'python3';
}
const lastLine = (s) => (s || '').trim().split('\n').filter(Boolean).slice(-1)[0] || '';

/* ───── ① Python：Flask / FastAPI ───── */
function pythonRoutes() {
  const hasFlask = fw.has('flask'), hasFast = fw.has('fastapi');
  if (!hasFlask && !hasFast) return;
  const py = findPython();
  const cands = [];
  for (const e of st.endpoints) for (const s of e.sources) if (s.file.endsWith('.py')) cands.push(s.file);
  const entryFiles = [...new Set(cands)];
  const mods = entryFiles.map((f) => f.replace(/\.py$/, '').replace(/\/__init__$/, '').replace(/\//g, '.'));
  const f = path.join(PROBES, 'py-routes.py');
  const r = run(py, [f, JSON.stringify(mods)]);
  const m = (r.stdout || '').split('@@RESULT@@')[1];
  if (!m) {
    const why = /ModuleNotFoundError: No module named '([^']+)'|LOADERR \S+ ModuleNotFoundError No module named '([^']+)'/.exec((r.stderr || '') + (r.stdout || ''));
    res.status.python = { ok: false, why: why ? `依赖未安装：${why[1] || why[2]}` : r.why || `加载失败：${lastLine(r.stderr)}`, interpreter: py };
    return;
  }
  const j = JSON.parse(m);
  if (!j.apps.length) {
    const dep = /No module named '([^']+)'/.exec(r.stderr || '');
    res.status.python = { ok: false, why: dep ? `依赖未安装：${dep[1]}（解释器 ${py}）` : `未找到应用实例（已尝试加载 ${mods.length} 个模块）：${lastLine(r.stderr)}`, interpreter: py };
    return;
  }
  res.status.python = { ok: true, apps: j.apps, interpreter: py, routes: j.rows.length };
  res.endpoints.push(...j.rows.map((x) => ({ ...x, via: 'runtime' })));
  if (j.openapi) res.openapi = j.openapi;
}

/* ───── ① Node：Express / Koa / Fastify / Hono ───── */
function nodeRoutes() {
  const names = ['express', 'koa', 'fastify', 'hono'].filter((x) => fw.has(x));
  if (!names.length) return;
  const nm = path.join(root, 'node_modules');
  if (!fs.existsSync(nm)) { res.status.node = { ok: false, why: '依赖未安装：node_modules 不存在' }; return; }
  const cands = [...new Set(st.endpoints.flatMap((e) => e.sources.map((s) => s.file)).filter((f) => /\.(js|mjs|cjs|ts)$/.test(f)))];
  const appFiles = [...new Set(cands)].filter((f) => !/\.ts$/.test(f));
  if (!appFiles.length) { res.status.node = { ok: false, why: names.includes('hono') || cands.some((f) => f.endsWith('.ts')) ? 'TypeScript 入口需要构建后才能加载，降级为静态' : '未找到可加载的入口' }; return; }
  const f = path.join(PROBES, 'node-routes.cjs');
  const r = run('node', [f, JSON.stringify(appFiles.map((x) => path.join(root, x)))], { env: { NODE_ENV: 'development' } });
  const m = (r.stdout || '').split('@@RESULT@@')[1];
  if (!m) { res.status.node = { ok: false, why: r.why || lastLine(r.stderr) }; return; }
  const rows = JSON.parse(m);
  if (!rows.length) { res.status.node = { ok: false, why: `应用已加载但路由表为空或结构不识别：${lastLine(r.stderr)}` }; return; }
  res.status.node = { ok: true, routes: rows.length };
  res.endpoints.push(...rows.map((x) => ({ ...x, via: 'runtime' })));
}

/* ───── ③ SQLite 只读内省 ───── */
async function sqliteIntrospect() {
  const dbFiles = [...(files.buckets.asset || []), ...(files.buckets.config || []), ...(files.buckets.other || [])].filter((f) => /\.(db|sqlite|sqlite3)$/.test(f));
  const untracked = [];
  try {
    for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isFile() && /\.(db|sqlite|sqlite3)$/.test(e.name) && !dbFiles.includes(e.name)) untracked.push(e.name);
    for (const sub of ['data', 'db', 'instance', 'var', 'storage'])
      if (fs.existsSync(path.join(root, sub)) && fs.statSync(path.join(root, sub)).isDirectory())
        for (const e of fs.readdirSync(path.join(root, sub), { withFileTypes: true })) if (e.isFile() && /\.(db|sqlite|sqlite3)$/.test(e.name)) untracked.push(path.posix.join(sub, e.name));
  } catch { /* 目录不可读不影响主流程 */ }
  const all = [...new Set([...dbFiles, ...untracked])];
  if (!all.length) return;
  let sqlite;
  try { sqlite = await import('node:sqlite'); } catch { res.status.sqlite = { ok: false, why: 'node:sqlite 不可用（需要 Node 22.5 以上），降级为迁移文件与模型的静态结果' }; return; }
  res.status.sqlite = { ok: true, files: [] };
  for (const f of all) {
    try {
      const head = fs.readFileSync(path.join(root, f)).subarray(0, 16).toString('latin1');
      if (!head.startsWith('SQLite format 3')) continue;
      const db = new sqlite.DatabaseSync(path.join(root, f), { readOnly: true });
      const tabs = db.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name").all();
      for (const { name } of tabs) {
        const q = name.replace(/"/g, '""');
        const cols = db.prepare(`pragma table_info("${q}")`).all().map((c) => ({ name: c.name, type: c.type, pk: !!c.pk, notnull: !!c.notnull, default: c.dflt_value }));
        const fks = db.prepare(`pragma foreign_key_list("${q}")`).all().map((x) => ({ col: x.from, table: x.table, ref: x.to }));
        const idx = db.prepare(`pragma index_list("${q}")`).all().map((x) => ({ name: x.name, unique: !!x.unique }));
        res.tables.push({ name, columns: cols, foreignKeys: fks, indexes: idx, via: 'runtime', sources: [{ file: f, line: 0 }] });
      }
      db.close();
      res.status.sqlite.files.push({ file: f, tables: tabs.length });
    } catch (e) { res.notes.push(`SQLite 内省失败 ${f}：${String(e.message).slice(0, 120)}`); }
  }
}

pythonRoutes();
nodeRoutes();
await sqliteIntrospect();

const FILE_ROUTED = new Set(['next', 'next-pages', 'nestjs', 'gin', 'echo', 'go', 'spring', 'django']);
const needRuntime = st.endpoints.length > 0 && !Object.keys(res.status).some((k) => ['python', 'node'].includes(k));
if (needRuntime) {
  const onlyFileRouted = st.frameworks.length > 0 && st.frameworks.every((x) => FILE_ROUTED.has(x));
  res.status.endpoints = onlyFileRouted
    ? { ok: true, why: `${st.frameworks.join('/')} 的接口由文件结构或注解直接确定，静态结果即完整，无需运行时` }
    : { ok: false, why: `${st.frameworks.join('/') || '未识别框架'} 暂无运行时适配，接口使用静态结果` };
}
fs.writeFileSync(path.join(out, 'facts-runtime.json'), JSON.stringify(res, null, 2));
const sum = Object.entries(res.status).map(([k, v]) => `${k}:${v.ok ? 'ok' : 'FAIL(' + v.why + ')'}`).join(' ');
console.log(`RUNTIME endpoints=${res.endpoints.length} tables=${res.tables.length} openapi=${res.openapi ? 'yes' : 'no'} ${sum}`);
