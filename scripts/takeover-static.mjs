#!/usr/bin/env node
/**
 * cc-code takeover — 静态取证（零 LLM、零 npm 依赖、只读）
 *
 * 用法: node takeover-static.mjs <project_root> <out_dir>
 * 读:   <out_dir>/files.json（takeover-buckets.mjs 产出）
 * 产出: <out_dir>/facts-static.json
 *
 * 每类事实两条独立路线，结果取并集：
 *   路一：认框架的规则提取（带前缀拼接）   → via: "rule"
 *   路二：不认框架的字面扫描（方法 + 路径字符串）→ via: "literal"
 * 两路都命中 via 标 "rule+literal"；仅一路命中照样收录。
 * 路径不是字面量（动态注册）→ dynamic[]，记 file:line 交 architect 读代码补全。
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || '.');
const out = path.resolve(process.argv[3] || path.join(root, '.cc-code/.takeover'));
const files = JSON.parse(fs.readFileSync(path.join(out, 'files.json'), 'utf8'));
const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;
const joinPath = (...p) => ('/' + p.map((s) => String(s || '').replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')) || '/';
const METHODS = ['get', 'post', 'put', 'delete', 'patch', 'head', 'options'];

const srcFiles = [...(files.buckets.source || [])];
const facts = { endpoints: [], pages: [], tables: [], designVars: [], env: [], commands: [], deps: [], dynamic: [], frameworks: [] };
const epKey = (m, p) => `${m.toUpperCase()} ${p}`;
const epMap = new Map();
function addEndpoint(method, p, file, line, via, extra = {}) {
  const k = epKey(method, p);
  const cur = epMap.get(k);
  if (cur) {
    if (!cur.via.includes(via)) cur.via = cur.via + '+' + via;
    if (!cur.sources.some((s) => s.file === file && s.line === line)) cur.sources.push({ file, line });
    Object.assign(cur, Object.fromEntries(Object.entries(extra).filter(([, v]) => v != null && cur[k] == null)));
    return;
  }
  epMap.set(k, { method: method.toUpperCase(), path: p, via, sources: [{ file, line }], ...extra });
}

/* ───────────── Python：FastAPI / Flask（Blueprint、APIRouter 前缀拼接） ───────────── */
function pyRouters() {
  const pyFiles = srcFiles.filter((f) => f.endsWith('.py'));
  const defs = {};
  const texts = {};
  for (const f of pyFiles) {
    const t = read(f);
    texts[f] = t;
    if (!/(fastapi|flask|APIRouter|Blueprint)/i.test(t)) continue;
    facts.frameworks.push(/fastapi/i.test(t) ? 'fastapi' : 'flask');
    for (const m of t.matchAll(/^(\w+)\s*=\s*(?:fastapi\.)?(APIRouter|FastAPI|Flask|Blueprint)\(([^)]*)\)/gm)) {
      const prefix = (m[3].match(/(?:prefix|url_prefix)\s*=\s*["']([^"']*)["']/) || [])[1] || '';
      defs[`${f}::${m[1]}`] = { file: f, var: m[1], kind: m[2], prefix, includes: [] };
    }
  }
  const byFileVar = (f, v) => defs[`${f}::${v}`];
  const importMap = {};
  for (const f of pyFiles) {
    const t = texts[f];
    for (const m of t.matchAll(/from\s+([\w.]+)\s+import\s+(\w+)(?:\s+as\s+(\w+))?/g)) {
      const mod = m[1].replace(/\./g, '/');
      const cand = [`${mod}.py`, `${mod}/__init__.py`].map((c) => pyFiles.find((x) => x === c || x.endsWith('/' + c)));
      const hit = cand.find(Boolean);
      if (hit) (importMap[f] ||= {})[m[3] || m[2]] = { file: hit, name: m[2] };
    }
  }
  for (const f of pyFiles) {
    const t = texts[f];
    for (const m of t.matchAll(/(\w+)\.(?:include_router|register_blueprint)\(\s*(\w+)(?:\.\w+)?([^)]*)\)/g)) {
      const parent = byFileVar(f, m[1]);
      const imp = (importMap[f] || {})[m[2]];
      const child = imp ? byFileVar(imp.file, imp.name) : byFileVar(f, m[2]);
      const extraPrefix = (m[3].match(/(?:prefix|url_prefix)\s*=\s*["']([^"']*)["']/) || [])[1] || '';
      if (parent && child) parent.includes.push({ child, extraPrefix });
    }
  }
  const resolved = (d, acc, seen = new Set()) => {
    const key = d.file + '::' + d.var;
    if (seen.has(key)) return;
    seen.add(key);
    acc.push(d);
    for (const inc of d.includes) {
      const c = inc.child;
      const merged = { ...c, prefix: joinPath(inc.extraPrefix, c.prefix) === '/' ? '' : joinPath(inc.extraPrefix, c.prefix) };
      resolved({ ...merged, includes: c.includes }, acc, seen);
      mergedPrefixes[c.file + '::' + c.var] = (d._abs || d.prefix || '') + merged.prefix;
    }
  };
  const mergedPrefixes = {};
  const absPrefix = (d, memo = new Map()) => {
    const key = d.file + '::' + d.var;
    if (memo.has(key)) return memo.get(key);
    let best = d.prefix || '';
    for (const p of Object.values(defs)) {
      for (const inc of p.includes) {
        if (inc.child === d) { best = joinPath(absPrefix(p, memo), inc.extraPrefix, d.prefix); break; }
      }
    }
    memo.set(key, best);
    return best;
  };
  for (const d of Object.values(defs)) {
    const ap = absPrefix(d);
    const t = texts[d.file];
    const re = new RegExp(`@${d.var}\\.(get|post|put|delete|patch|head|options|route)\\(\\s*(?:["']([^"']*)["']|(\\w+))([^)]*)\\)`, 'g');
    for (const m of t.matchAll(re)) {
      const line = lineOf(t, m.index);
      if (m[3] && !m[2]) { facts.dynamic.push({ file: d.file, line, why: `路径不是字面量: ${m[3]}` }); continue; }
      let methods = [m[1].toUpperCase()];
      if (m[1] === 'route') {
        const mm = m[4].match(/methods\s*=\s*\[([^\]]*)\]/);
        methods = mm ? [...mm[1].matchAll(/["'](\w+)["']/g)].map((x) => x[1].toUpperCase()) : ['GET'];
      }
      const summary = (m[4].match(/summary\s*=\s*["']([^"']*)["']/) || [])[1];
      const full = joinPath(ap, m[2]);
      const fastapiStyle = /fastapi/i.test(t);
      for (const meth of methods) addEndpoint(meth, fastapiStyle ? full : full.replace(/<(?:\w+:)?(\w+)>/g, '{$1}'), d.file, line, 'rule', { summary, raw: m[2], framework: fastapiStyle ? 'fastapi' : 'flask' });
    }
  }
  for (const f of pyFiles) {
    const t = texts[f];
    for (const m of t.matchAll(/@\w+\.(get|post|put|delete|patch)\(\s*["']([^"']+)["']/g)) {
      const line = lineOf(t, m.index);
      const hit = [...epMap.values()].some((e) => e.sources.some((s) => s.file === f && s.line === line));
      if (!hit) addEndpoint(m[1], joinPath(m[2]), f, line, 'literal', { note: '前缀未能拼接，路径仅为字面值' });
      else for (const e of epMap.values()) if (e.sources.some((s) => s.file === f && s.line === line) && !e.via.includes('literal')) e.via += '+literal';
    }
    for (const m of t.matchAll(/@\w+\.route\(\s*["']([^"']+)["']([^)]*)\)/g)) {
      const line = lineOf(t, m.index);
      const hit = [...epMap.values()].some((e) => e.sources.some((s) => s.file === f && s.line === line));
      if (!hit) {
        const mm = m[2].match(/methods\s*=\s*\[([^\]]*)\]/);
        const methods = mm ? [...mm[1].matchAll(/["'](\w+)["']/g)].map((x) => x[1]) : ['GET'];
        for (const meth of methods) addEndpoint(meth, joinPath(m[1]), f, line, 'literal', { note: '前缀未能拼接，路径仅为字面值' });
      } else for (const e of epMap.values()) if (e.sources.some((s) => s.file === f && s.line === line) && !e.via.includes('literal')) e.via += '+literal';
    }
    for (const m of t.matchAll(/\bpath\(\s*["']([^"']*)["']\s*,\s*([\w.]+)/g)) {
      facts.frameworks.push('django');
      addEndpoint('ANY', joinPath(m[1]), f, lineOf(t, m.index), 'rule', { handler: m[2], framework: 'django' });
    }
  }
}

/* ───────────── Next.js 文件路由（app router + pages router） ───────────── */
function nextRoutes() {
  const all = [...srcFiles, ...(files.buckets.markup || [])];
  const isNext = all.some((f) => /(^|\/)next\.config\.(js|mjs|ts|cjs)$/.test(f)) || (files.buckets.config || []).some((f) => /next\.config\./.test(f));
  if (!isNext) return;
  facts.frameworks.push('next');
  for (const f of srcFiles) {
    let m;
    if ((m = f.match(/(^|^.*?\/)app\/(.*?)\/?(page|route)\.(tsx|ts|jsx|js)$/))) {
      const rel = m[2].split('/').filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith('@')).join('/');
      const p = joinPath(rel);
      if (m[3] === 'page') facts.pages.push({ path: p, file: f, line: 1, via: 'rule', framework: 'next' });
      else {
        const t = read(f);
        const methods = new Set();
        for (const mm of t.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/g)) methods.add([mm[1], lineOf(t, mm.index)]);
        for (const mm of t.matchAll(/export\s+const\s+(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/g)) methods.add([mm[1], lineOf(t, mm.index)]);
        const seen = new Set();
        for (const [meth, line] of methods) { if (seen.has(meth)) continue; seen.add(meth); addEndpoint(meth, p, f, line, 'rule', { framework: 'next' }); }
        if (!seen.size) facts.dynamic.push({ file: f, line: 1, why: 'route 文件未找到可识别的 HTTP 方法导出' });
      }
    } else if ((m = f.match(/(^|^.*?\/)pages\/(.*?)\.(tsx|ts|jsx|js)$/)) && !/(^|\/)_(app|document|error)\./.test(f)) {
      const rel = m[2].replace(/\/index$/, '').replace(/^index$/, '');
      if (rel.startsWith('api/') || rel === 'api') addEndpoint('ANY', joinPath(rel), f, 1, 'rule', { framework: 'next-pages' });
      else facts.pages.push({ path: joinPath(rel), file: f, line: 1, via: 'rule', framework: 'next-pages' });
    }
  }
}

/* ───────────── Express / Koa / Fastify / Hono / NestJS ───────────── */
function nodeRoutes() {
  const jsFiles = srcFiles.filter((f) => /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(f) && !/(^|\/)app\/.*\/(page|route)\./.test(f));
  const routerDefs = {};
  const texts = {};
  for (const f of jsFiles) {
    const t = read(f);
    texts[f] = t;
    if (!/(express|koa|fastify|hono|@nestjs|Router\()/i.test(t)) continue;
    for (const fw of ['express', 'koa', 'fastify', 'hono']) if (new RegExp(`(?:from\\s+|require\\(\\s*)['"\`](?:${fw}|@koa/router|koa-router)['"\`]`).test(t)) facts.frameworks.push(fw);
    for (const m of t.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*(?:express\.Router\(|Router\(|new Hono\(|new Router\(|express\(|fastify\(|new Koa\()/g))
      routerDefs[`${f}::${m[1]}`] = { file: f, var: m[1], mounts: [] };
  }
  const nameToDef = (f, v) => routerDefs[`${f}::${v}`];
  const importOf = {};
  for (const f of jsFiles) {
    const t = texts[f];
    for (const m of t.matchAll(/(?:import\s+(\w+)\s+from|const\s+(\w+)\s*=\s*require\()\s*['"](\.[^'"]+)['"]/g)) {
      const name = m[1] || m[2];
      const base = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[3]));
      const hit = jsFiles.find((x) => x.replace(/\.(ts|tsx|js|jsx|mjs|cjs)$/, '') === base || x.replace(/\/index\.(ts|js|mjs)$/, '') === base);
      if (hit) (importOf[f] ||= {})[name] = hit;
    }
  }
  for (const f of jsFiles) {
    const t = texts[f];
    for (const m of t.matchAll(/(\w+)\.(?:use|route)\(\s*["'`]([^"'`]+)["'`]\s*,\s*(\w+)\s*\)/g)) {
      const parent = nameToDef(f, m[1]);
      const childFile = (importOf[f] || {})[m[3]];
      const child = childFile ? Object.values(routerDefs).find((d) => d.file === childFile) : nameToDef(f, m[3]);
      if (parent && child) parent.mounts.push({ child, prefix: m[2] });
    }
  }
  const absPrefix = (d, seen = new Set()) => {
    if (seen.has(d)) return '';
    seen.add(d);
    for (const p of Object.values(routerDefs)) for (const mt of p.mounts) if (mt.child === d) return joinPath(absPrefix(p, seen), mt.prefix);
    return '';
  };
  for (const d of Object.values(routerDefs)) {
    const ap = absPrefix(d);
    const t = texts[d.file];
    const re = new RegExp(`\\b${d.var}\\.(get|post|put|delete|patch|head|options|all)\\(\\s*(?:["'\`]([^"'\`]*)["'\`]|(\\w+))`, 'g');
    for (const m of t.matchAll(re)) {
      const line = lineOf(t, m.index);
      if (m[3] && !m[2]) { facts.dynamic.push({ file: d.file, line, why: `路径不是字面量: ${m[3]}` }); continue; }
      addEndpoint(m[1] === 'all' ? 'ANY' : m[1], joinPath(ap, m[2]), d.file, line, 'rule', { framework: 'node' });
    }
  }
  for (const f of jsFiles) {
    const t = texts[f];
    for (const m of t.matchAll(/@Controller\(\s*(?:["'`]([^"'`]*)["'`])?\s*\)/g)) {
      facts.frameworks.push('nestjs');
      const prefix = m[1] || '';
      const after = t.slice(m.index);
      const stop = after.indexOf('@Controller', 10);
      const body = stop > 0 ? after.slice(0, stop) : after;
      for (const mm of body.matchAll(/@(Get|Post|Put|Delete|Patch|Head|Options|All)\(\s*(?:["'`]([^"'`]*)["'`])?\s*\)/g)) {
        addEndpoint(mm[1] === 'All' ? 'ANY' : mm[1], joinPath(prefix, mm[2]), f, lineOf(t, m.index + mm.index), 'rule', { framework: 'nestjs' });
      }
    }
    for (const m of t.matchAll(/\b(?:app|router|server|api|fastify)\.(get|post|put|delete|patch)\(\s*["'`](\/[^"'`]*)["'`]/g)) {
      const line = lineOf(t, m.index);
      const k = [...epMap.values()].find((e) => e.method === m[1].toUpperCase() && e.sources.some((s) => s.file === f && s.line === line));
      if (k) { if (!k.via.includes('literal')) k.via += '+literal'; }
      else addEndpoint(m[1], joinPath(m[2]), f, line, 'literal', { note: '前缀未能拼接，路径仅为字面值' });
    }
  }
}

/* ───────────── Go：Gin / Echo / chi ───────────── */
function goRoutes() {
  for (const f of srcFiles.filter((x) => x.endsWith('.go'))) {
    const t = read(f);
    if (!/(gin-gonic|labstack\/echo|go-chi|gofiber|net\/http)/.test(t)) continue;
    facts.frameworks.push(/gin-gonic/.test(t) ? 'gin' : /echo/.test(t) ? 'echo' : 'go');
    const groups = {};
    for (const m of t.matchAll(/(\w+)\s*:?=\s*(\w+)\.Group\(\s*"([^"]*)"/g)) groups[m[1]] = { parent: m[2], prefix: m[3] };
    const full = (v, seen = new Set()) => (!groups[v] || seen.has(v) ? '' : joinPath(full(groups[v].parent, seen.add(v)), groups[v].prefix));
    for (const m of t.matchAll(/(\w+)\.(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS|Any|Get|Post|Put|Delete|Patch)\(\s*"([^"]*)"/g)) {
      addEndpoint(m[2].toUpperCase() === 'ANY' ? 'ANY' : m[2], joinPath(full(m[1]), m[3]), f, lineOf(t, m.index), 'rule', { framework: 'go' });
    }
    for (const m of t.matchAll(/http\.HandleFunc\(\s*"([^"]*)"/g)) addEndpoint('ANY', joinPath(m[1]), f, lineOf(t, m.index), 'rule', { framework: 'go-http' });
  }
}

/* ───────────── Java Spring ───────────── */
function springRoutes() {
  for (const f of srcFiles.filter((x) => x.endsWith('.java') || x.endsWith('.kt'))) {
    const t = read(f);
    if (!/@(Rest)?Controller/.test(t)) continue;
    facts.frameworks.push('spring');
    const base = (t.match(/@RequestMapping\(\s*(?:value\s*=\s*)?["']([^"']*)["']/) || [])[1] || '';
    for (const m of t.matchAll(/@(Get|Post|Put|Delete|Patch)Mapping\(\s*(?:value\s*=\s*|path\s*=\s*)?(?:\{?\s*)?["']([^"']*)["']?/g))
      addEndpoint(m[1], joinPath(base, m[2]), f, lineOf(t, m.index), 'rule', { framework: 'spring' });
    for (const m of t.matchAll(/@(Get|Post|Put|Delete|Patch)Mapping\s*(?!\()/g))
      addEndpoint(m[1], joinPath(base), f, lineOf(t, m.index), 'rule', { framework: 'spring' });
  }
}

/* ───────────── 数据表：SQL 迁移 / 建表语句 / ORM 模型 / Prisma / Drizzle ───────────── */
function tables() {
  const tmap = new Map();
  const add = (name, cols, file, line, via, extra = {}) => {
    const k = name.toLowerCase();
    if (tmap.has(k)) { const c = tmap.get(k); if (!c.via.includes(via)) c.via += '+' + via; if (cols.length > c.columns.length) c.columns = cols; c.sources.push({ file, line }); return; }
    tmap.set(k, { name, columns: cols, via, sources: [{ file, line }], ...extra });
  };
  const parseCols = (body) => {
    const cols = [];
    let depth = 0, cur = '';
    const parts = [];
    for (const ch of body) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch; }
    if (cur.trim()) parts.push(cur);
    for (const p of parts) {
      const s = p.trim();
      if (!s || /^(PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|KEY|INDEX|CHECK)\b/i.test(s)) {
        const fk = s.match(/FOREIGN KEY\s*\((\w+)\)\s*REFERENCES\s+(\w+)\s*\((\w+)\)/i);
        if (fk) cols.push({ fk: { col: fk[1], table: fk[2], ref: fk[3] } });
        continue;
      }
      const m = s.match(/^[`"\[]?(\w+)[`"\]]?\s+([A-Za-z]+(?:\([^)]*\))?)(.*)$/s);
      if (m) cols.push({ name: m[1], type: m[2], pk: /PRIMARY KEY/i.test(m[3]), notnull: /NOT NULL/i.test(m[3]), ref: (m[3].match(/REFERENCES\s+(\w+)\s*\((\w+)\)/i) || []).slice(1, 3).join('.') || undefined });
    }
    return cols;
  };
  const sqlLike = [...(files.buckets.source_unparsed || []), ...(files.buckets.config || []), ...srcFiles];
  for (const f of sqlLike) {
    const t = read(f);
    if (!/CREATE\s+TABLE/i.test(t)) continue;
    for (const m of t.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\{[^}]*\}|\$\{[^}]*\}|%s|\?|:\w+)\s*\(/gi))
      facts.dynamic.push({ file: f, line: lineOf(t, m.index), why: `表名不是字面量: ${m[1]}（交运行时内省或 architect 读代码补全）` });
    for (const m of t.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"\[]?(\w+)[`"\]]?\s*\(/gi)) {
      let i = m.index + m[0].length, depth = 1;
      while (i < t.length && depth > 0) { if (t[i] === '(') depth++; if (t[i] === ')') depth--; i++; }
      add(m[1], parseCols(t.slice(m.index + m[0].length, i - 1)), f, lineOf(t, m.index), 'rule');
    }
  }
  for (const f of srcFiles.filter((x) => x.endsWith('.py'))) {
    const t = read(f);
    for (const m of t.matchAll(/class\s+(\w+)\s*\([^)]*(?:Base|db\.Model|Model|DeclarativeBase)[^)]*\)\s*:([\s\S]*?)(?=\nclass\s|\n\S|$)/g)) {
      const tn = (m[2].match(/__tablename__\s*=\s*["'](\w+)["']/) || [])[1];
      if (!tn) continue;
      const body = m[2];
      const cols = [];
      for (const c of body.matchAll(/^[ \t]+(\w+)[ \t]*(?::[^=\n]+)?=[ \t]*(?:mapped_column|Column|db\.Column)\(/gm)) {
        let i = c.index + c[0].length, depth = 1;
        while (i < body.length && depth > 0) { const ch = body[i]; if (ch === '(') depth++; else if (ch === ')') depth--; i++; }
        const args = body.slice(c.index + c[0].length, i - 1);
        const ann = (body.slice(c.index, c.index + c[0].length).match(/:\s*Mapped\[([^\]=]+)\]/) || [])[1];
        cols.push({
          name: c[1],
          type: (args.match(/^\s*(\w+(?:\([^)]*\))?)/) || [])[1] || (ann || '').trim(),
          pk: /primary_key\s*=\s*True/.test(args),
          notnull: /nullable\s*=\s*False/.test(args) || /primary_key\s*=\s*True/.test(args),
          ref: (args.match(/ForeignKey\(\s*["']([\w.]+)["']/) || [])[1],
        });
      }
      add(tn, cols, f, lineOf(t, m.index), 'rule', { model: m[1] });
    }
  }
  for (const f of (files.buckets.config || []).concat(files.buckets.other || [])) {
    if (!/schema\.prisma$/.test(f)) continue;
    const t = read(f);
    for (const m of t.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
      const cols = [...m[2].matchAll(/^\s+(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/gm)].filter((c) => !c[0].trim().startsWith('@@')).map((c) => ({ name: c[1], type: c[2] + (c[3] || ''), pk: /@id/.test(c[5]) }));
      add(m[1], cols, f, lineOf(t, m.index), 'rule', { orm: 'prisma' });
    }
  }
  for (const f of srcFiles.filter((x) => /\.(ts|js|mjs)$/.test(x))) {
    const t = read(f);
    for (const m of t.matchAll(/(?:pgTable|mysqlTable|sqliteTable)\(\s*["'](\w+)["']\s*,\s*\{([\s\S]*?)\n\}\s*\)/g)) {
      const cols = [...m[2].matchAll(/^\s*(\w+)\s*:\s*(\w+)\(/gm)].map((c) => ({ name: c[1], type: c[2] }));
      add(m[1], cols, f, lineOf(t, m.index), 'rule', { orm: 'drizzle' });
    }
  }
  facts.tables = [...tmap.values()];
}

/* ───────────── 设计变量：CSS 变量 / tailwind 主题 ───────────── */
function designVars() {
  const seen = new Map();
  for (const f of [...(files.buckets.style || []), ...(files.buckets.markup || [])]) {
    const t = read(f);
    for (const m of t.matchAll(/(--[\w-]+)\s*:\s*([^;}\n]+)[;}\n]/g)) {
      const k = m[1];
      if (!seen.has(k)) seen.set(k, { name: k, value: m[2].trim(), file: f, line: lineOf(t, m.index), via: 'rule' });
    }
  }
  for (const f of (files.buckets.config || []).concat(srcFiles)) {
    if (!/tailwind\.config\./.test(f)) continue;
    const t = read(f);
    for (const m of t.matchAll(/["']?([\w-]+)["']?\s*:\s*["'](#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|hsl[a]?\([^)]*\)|[\d.]+(?:px|rem|em))["']/g))
      seen.set('tailwind.' + m[1], { name: 'tailwind.' + m[1], value: m[2], file: f, line: lineOf(t, m.index), via: 'rule' });
  }
  facts.designVars = [...seen.values()];
}

/* ───────────── 环境变量 / 命令 / 依赖 ───────────── */
function envCmdDeps() {
  const env = new Map();
  const add = (n, file, line, via, def) => { if (!env.has(n)) env.set(n, { name: n, sources: [], via, default: def }); env.get(n).sources.push({ file, line }); };
  for (const f of srcFiles) {
    const t = read(f);
    for (const m of t.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)|process\.env\[["']([A-Z][A-Z0-9_]*)["']\]|import\.meta\.env\.([A-Z][A-Z0-9_]*)|os\.environ(?:\.get)?\(?\[?["']([A-Z][A-Z0-9_]*)["']|os\.getenv\(\s*["']([A-Z][A-Z0-9_]*)["']|os\.Getenv\(\s*"([A-Z][A-Z0-9_]*)"/g))
      add(m[1] || m[2] || m[3] || m[4] || m[5] || m[6], f, lineOf(t, m.index), 'literal');
  }
  for (const f of (files.buckets.config || []).filter((x) => /(^|\/)\.env(\.[\w.]+)?$/.test(x) || /\.env\.example$/.test(x))) {
    const t = read(f);
    for (const m of t.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/gm)) add(m[1], f, lineOf(t, m.index), 'rule', /example|sample|template/.test(f) ? m[2].trim() : undefined);
  }
  facts.env = [...env.values()];
  const pj = (files.buckets.config || []).find((f) => f === 'package.json' || f.endsWith('/package.json'));
  if (pj) {
    try {
      const j = JSON.parse(read(pj));
      for (const [k, v] of Object.entries(j.scripts || {})) facts.commands.push({ name: k, cmd: v, file: pj, line: 1 });
      for (const [k, v] of Object.entries({ ...j.dependencies, ...j.devDependencies })) facts.deps.push({ name: k, version: v, file: pj, dev: !!(j.devDependencies || {})[k] });
    } catch { /* 容错：非法 json 不影响其他取证 */ }
  }
  for (const f of files.buckets.config || []) {
    if (/requirements[\w-]*\.txt$/.test(f)) for (const l of read(f).split('\n')) { const m = l.match(/^([A-Za-z0-9_.\-\[\]]+)\s*([=<>~!]=?.*)?$/); if (m && !l.startsWith('#')) facts.deps.push({ name: m[1], version: (m[2] || '').trim(), file: f }); }
    if (/(^|\/)Makefile$/.test(f)) for (const m of read(f).matchAll(/^([\w.-]+):/gm)) facts.commands.push({ name: m[1], cmd: `make ${m[1]}`, file: f, line: lineOf(read(f), m.index) });
  }
}

/* ───────────── 前端页面：纯 HTML / SPA 路由表 / 小程序之外的 Web ───────────── */
function otherPages() {
  const STATIC_ROOTS = /^(public|static|www|dist|build|site|docs|web|html|wwwroot)\//;
  for (const f of files.buckets.markup || []) if (/\.html?$/.test(f)) {
    const served = f.replace(STATIC_ROOTS, '');
    facts.pages.push({ path: joinPath(served.replace(/(^|\/)index\.html?$/, '')), file: f, line: 1, via: 'rule', framework: 'html' });
  }
  for (const f of srcFiles.filter((x) => /\.(tsx|jsx|ts|js|vue)$/.test(x))) {
    const t = read(f);
    for (const m of t.matchAll(/<Route\s+[^>]*path=["']([^"']+)["']/g)) facts.pages.push({ path: joinPath(m[1]), file: f, line: lineOf(t, m.index), via: 'rule', framework: 'react-router' });
    if (/createRouter|createBrowserRouter|new VueRouter/.test(t))
      for (const m of t.matchAll(/\bpath\s*:\s*["']([^"']+)["']/g)) facts.pages.push({ path: m[1].startsWith('/') ? m[1] : joinPath(m[1]), file: f, line: lineOf(t, m.index), via: 'rule', framework: 'spa-router' });
  }
}

pyRouters();
nextRoutes();
nodeRoutes();
goRoutes();
springRoutes();
tables();
designVars();
envCmdDeps();
otherPages();

facts.endpoints = [...epMap.values()].sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method));
facts.pages = [...new Map(facts.pages.map((p) => [p.path + '|' + p.file, p])).values()].sort((a, b) => a.path.localeCompare(b.path));
facts.frameworks = [...new Set(facts.frameworks)];
const result = { generatedFrom: 'static', counts: Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, Array.isArray(v) ? v.length : v])), ...facts };
fs.writeFileSync(path.join(out, 'facts-static.json'), JSON.stringify(result, null, 2));
console.log(`STATIC ${Object.entries(result.counts).filter(([k]) => k !== 'frameworks').map(([k, v]) => `${k}=${v}`).join(' ')} frameworks=[${facts.frameworks.join(',')}]`);
