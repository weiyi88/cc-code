#!/usr/bin/env node
/**
 * cc-code takeover — 依赖图与模块聚类（零 LLM、零 npm 依赖、只读）
 *
 * 用法: node takeover-graph.mjs <project_root> <out_dir>
 * 读:   files.json、facts-static.json
 * 产出: <out_dir>/graph.json
 *   { nodes:[{id,dir,module,bucket,in,out}], edges:[[from,to]], tableRefs:{file:[table]},
 *     endpointFiles:{"METHOD path":file}, cycles:[[file...]], modules:[{name,dir,files,dependsOn}] }
 *
 * 解析口径：只认「内部文件」之间的 import / require / from-import / Go 内部包 / Java 同包。
 * 无法解析成内部文件的（第三方包、动态 import）不入边，不影响文件总数恒等式。
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || '.');
const out = path.resolve(process.argv[3] || path.join(root, '.cc-code/.takeover'));
const files = JSON.parse(fs.readFileSync(path.join(out, 'files.json'), 'utf8'));
const st = JSON.parse(fs.readFileSync(path.join(out, 'facts-static.json'), 'utf8'));
const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };

const srcFiles = [...(files.buckets.source || []), ...(files.buckets.source_unparsed || [])];
const bucketOf = new Map();
for (const [b, list] of Object.entries(files.buckets)) for (const f of list) bucketOf.set(f, b);
const all = new Set(srcFiles);

const stripExt = (f) => f.replace(/\.(tsx?|jsx?|mjs|cjs|vue|svelte|py|go|java|kt|rb|php|rs)$/, '');
const index = new Map();
for (const f of srcFiles) {
  index.set(stripExt(f), f);
  index.set(f, f);
  const idx = f.replace(/\/(index|__init__)\.(tsx?|jsx?|mjs|cjs|py)$/, '');
  if (idx !== f) index.set(idx, f);
}

const tsconfigPaths = {};
for (const cf of (files.buckets.config || []).filter((x) => /(^|\/)(tsconfig|jsconfig)[\w.-]*\.json$/.test(x))) {
  try {
    const j = JSON.parse(read(cf).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ''));
    const base = path.posix.join(path.posix.dirname(cf), j.compilerOptions?.baseUrl || '.');
    for (const [k, v] of Object.entries(j.compilerOptions?.paths || {})) tsconfigPaths[k.replace(/\*$/, '')] = path.posix.normalize(path.posix.join(base, String(v[0]).replace(/\*$/, '')));
  } catch { /* tsconfig 解析失败只影响别名解析，不影响其他 */ }
}

function resolveJs(from, spec) {
  if (spec.startsWith('.')) return index.get(path.posix.normalize(path.posix.join(path.posix.dirname(from), spec)));
  for (const [alias, target] of Object.entries(tsconfigPaths)) if (alias && spec.startsWith(alias)) return index.get(path.posix.normalize(target + spec.slice(alias.length)));
  if (spec.startsWith('@/') || spec.startsWith('~/')) {
    for (const base of ['src', '.', 'app']) { const r = index.get(path.posix.normalize(path.posix.join(base, spec.slice(2)))); if (r) return r; }
  }
  return null;
}
function resolvePy(from, mod, level) {
  const parts = mod.split('.').filter(Boolean);
  const bases = [];
  if (level > 0) {
    let d = path.posix.dirname(from);
    for (let i = 1; i < level; i++) d = path.posix.dirname(d);
    bases.push(d);
  } else bases.push('', ...[...new Set(srcFiles.map((f) => f.split('/')[0]))].filter((x) => !x.includes('.')).map((_, i) => ''));
  for (const b of bases) {
    const cand = path.posix.join(b, ...parts);
    const r = index.get(cand);
    if (r) return r;
  }
  for (const f of srcFiles) { const s = stripExt(f); if (s === parts.join('/') || s.endsWith('/' + parts.join('/'))) return f; }
  return null;
}

const edges = new Set();
const addEdge = (a, b) => { if (b && a !== b && all.has(b)) edges.add(a + '\0' + b); };

let goModule = '';
const gomod = (files.buckets.config || []).find((f) => f === 'go.mod');
if (gomod) goModule = (read(gomod).match(/^module\s+(\S+)/m) || [])[1] || '';

for (const f of srcFiles) {
  const t = read(f);
  const ext = path.extname(f);
  if (/\.(tsx?|jsx?|mjs|cjs|vue|svelte)$/.test(ext)) {
    for (const m of t.matchAll(/(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"`]([^'"`]+)['"`]|require\(\s*['"`]([^'"`]+)['"`]\s*\)|import\(\s*['"`]([^'"`]+)['"`]\s*\)/g))
      addEdge(f, resolveJs(f, m[1] || m[2] || m[3]));
  } else if (ext === '.py') {
    for (const m of t.matchAll(/^\s*from\s+(\.*)([\w.]*)\s+import\s+([\w, *()]+)/gm)) {
      const base = resolvePy(f, m[2], m[1].length);
      if (base) addEdge(f, base);
      for (const n of m[3].split(',').map((x) => x.trim().replace(/[()]/g, '').split(' as ')[0]).filter(Boolean)) {
        const sub = resolvePy(f, (m[2] ? m[2] + '.' : '') + n, m[1].length);
        if (sub) addEdge(f, sub);
      }
    }
    for (const m of t.matchAll(/^\s*import\s+([\w.]+)/gm)) addEdge(f, resolvePy(f, m[1], 0));
  } else if (ext === '.go') {
    for (const m of t.matchAll(/"([^"]+)"/g)) {
      if (goModule && m[1].startsWith(goModule + '/')) {
        const dir = m[1].slice(goModule.length + 1);
        for (const g of srcFiles) if (g.endsWith('.go') && path.posix.dirname(g) === dir) addEdge(f, g);
      }
    }
  } else if (ext === '.java' || ext === '.kt') {
    for (const m of t.matchAll(/^import\s+([\w.]+);?/gm)) {
      const p = m[1].replace(/\./g, '/');
      const hit = srcFiles.find((g) => stripExt(g).endsWith(p));
      if (hit) addEdge(f, hit);
    }
  }
}

const inDeg = new Map(), outDeg = new Map();
const edgeList = [...edges].map((e) => e.split('\0'));
for (const [a, b] of edgeList) { outDeg.set(a, (outDeg.get(a) || 0) + 1); inDeg.set(b, (inDeg.get(b) || 0) + 1); }

/* 模块 = 一级业务目录（跳过 src/app/lib 这类容器目录，向下取一层）；根目录文件归 "(root)" */
const CONTAINERS = new Set(['src', 'app', 'lib', 'packages', 'apps', 'internal', 'cmd', 'pkg', 'server', 'backend', 'frontend', 'main', 'java', 'python']);
function moduleOf(f) {
  const parts = f.split('/');
  if (parts.length === 1) return '(root)';
  let i = 0;
  while (i < parts.length - 2 && CONTAINERS.has(parts[i])) i++;
  return parts.slice(0, i + 1).join('/');
}
const nodes = srcFiles.map((f) => ({ id: f, dir: path.posix.dirname(f), module: moduleOf(f), bucket: bucketOf.get(f), in: inDeg.get(f) || 0, out: outDeg.get(f) || 0 }));

const modMap = new Map();
for (const n of nodes) { if (!modMap.has(n.module)) modMap.set(n.module, { name: n.module, dir: n.module, files: 0, dependsOn: new Set() }); modMap.get(n.module).files++; }
const nodeById = new Map(nodes.map((n) => [n.id, n]));
for (const [a, b] of edgeList) { const ma = nodeById.get(a).module, mb = nodeById.get(b).module; if (ma !== mb) modMap.get(ma).dependsOn.add(mb); }
const modules = [...modMap.values()].map((m) => ({ ...m, dependsOn: [...m.dependsOn].sort() })).sort((x, y) => y.files - x.files);

/* 循环依赖：Tarjan 强连通分量（迭代版，防深递归爆栈） */
function cyclesOf() {
  const adj = new Map();
  for (const [a, b] of edgeList) (adj.get(a) || adj.set(a, []).get(a)).push(b);
  let idx = 0; const stack = [], on = new Set(), ix = new Map(), low = new Map(), res = [];
  for (const start of adj.keys()) {
    if (ix.has(start)) continue;
    const work = [[start, 0]];
    while (work.length) {
      const [v, i] = work[work.length - 1];
      if (i === 0) { ix.set(v, idx); low.set(v, idx); idx++; stack.push(v); on.add(v); }
      const ns = adj.get(v) || [];
      if (i < ns.length) {
        work[work.length - 1][1]++;
        const w = ns[i];
        if (!ix.has(w)) work.push([w, 0]);
        else if (on.has(w)) low.set(v, Math.min(low.get(v), ix.get(w)));
      } else {
        work.pop();
        if (work.length) { const u = work[work.length - 1][0]; low.set(u, Math.min(low.get(u), low.get(v))); }
        if (low.get(v) === ix.get(v)) { const comp = []; let w; do { w = stack.pop(); on.delete(w); comp.push(w); } while (w !== v); if (comp.length > 1) res.push(comp.sort()); }
      }
    }
  }
  return res;
}
const cycles = cyclesOf();

/* 表被哪些代码引用：表名作为独立词出现在 SQL 关键字附近或 ORM 调用中 */
const tableRefs = {};
const tnames = st.tables.map((t) => t.name);
if (tnames.length) {
  const defFiles = new Set(st.tables.flatMap((t) => t.sources.map((s) => s.file)));
  for (const f of srcFiles) {
    if (defFiles.has(f) && !/\.(py|ts|js)$/.test(f)) continue;
    const t = read(f);
    for (const n of tnames) {
      const re = new RegExp(`(?:FROM|JOIN|INTO|UPDATE|TABLE)\\s+[\`"'\\[]?${n}\\b|\\b${n}\\.(?:query|objects|find\\w*|create|insert|select|update|delete)\\b|(?:prisma|db|tx|sql)\\.${n}\\b|["'\`]${n}["'\`]`, 'i');
      if (re.test(t)) (tableRefs[f] ||= []).push(n);
    }
  }
}

const endpointFiles = {};
for (const e of st.endpoints) endpointFiles[`${e.method} ${e.path}`] = e.sources[0]?.file;

const graph = { nodes, edges: edgeList, tableRefs, endpointFiles, cycles, modules };
fs.writeFileSync(path.join(out, 'graph.json'), JSON.stringify(graph));
console.log(`GRAPH nodes=${nodes.length} edges=${edgeList.length} modules=${modules.length} cycles=${cycles.length} tableRefFiles=${Object.keys(tableRefs).length}`);
