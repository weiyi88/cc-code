#!/usr/bin/env node
/**
 * cc-code takeover — 多路取证合并（零 LLM、零 npm 依赖、只读）
 *
 * 用法: node takeover-merge.mjs <project_root> <out_dir>
 * 读:   files.json、facts-static.json、graph.json，可选 facts-runtime.json、facts-ux.json、accounts.json
 * 产出: <out_dir>/facts.json（唯一事实源，写入 active/ 与文档站都从它来）
 *
 * 合并规则：
 *   接口：以「方法 + 归一化路径」为键取并集。
 *     静态与运行时都有  → via='static+runtime'
 *     仅运行时          → via='runtime'（动态注册，静态漏掉；来源文件用静态 dynamic 就近补，没有则空）
 *     仅静态            → via='static'，note='当前配置下未注册（功能开关或死代码）'（仅当运行时成功取到时才加此注）
 *   框架自动路由（/docs /openapi.json /redoc /static）运行时取到的并入，标 auto=true，不进业务文档
 *   数据表：运行时（库实况）与静态（迁移/模型）按表名合并；列取运行时优先，补上静态的 ORM 模型名
 *   降级清单 meta.degraded：每一路失败/跳过都记原因，不静默
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || '.');
const out = path.resolve(process.argv[3] || path.join(root, '.cc-code/.takeover'));
const rd = (f, dflt = null) => { try { return JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')); } catch { return dflt; } };
const files = rd('files.json');
const st = rd('facts-static.json');
const graph = rd('graph.json', { nodes: [], edges: [], tableRefs: {}, endpointFiles: {}, cycles: [], modules: [] });
const rt = rd('facts-runtime.json');
const ux = rd('facts-ux.json');
const acc = rd('accounts.json');
const degraded = [];

const AUTO = /^\/(docs(\/oauth2-redirect)?|redoc|openapi\.json|static\/.*|_next\/.*)$/;
const norm = (p) => {
  let s = String(p).replace(/\{(\w+):[\w.]+\}/g, '{$1}').replace(/:(\w+)/g, '{$1}').replace(/\[\.\.\.(\w+)\]/g, '{$1}').replace(/\[(\w+)\]/g, '{$1}').replace(/\{(\w+):\w+\}/g, '{$1}').replace(/<(?:\w+:)?(\w+)>/g, '{$1}');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s || '/';
};

const ep = new Map();
const key = (m, p) => `${m.toUpperCase()} ${norm(p)}`;
for (const e of st.endpoints) {
  const k = key(e.method, e.path);
  ep.set(k, { ...e, method: e.method.toUpperCase(), path: norm(e.path), via: 'static', staticVia: e.via });
}

const rtOk = rt && Object.entries(rt.status || {}).some(([k, v]) => ['python', 'node'].includes(k) && v.ok);
if (rt) {
  for (const [k, v] of Object.entries(rt.status || {})) if (!v.ok) degraded.push({ item: `运行时取证·${k}`, why: v.why });
  for (const e of rt.endpoints || []) {
    const k = key(e.method, e.path);
    const cur = ep.get(k);
    const auto = AUTO.test(norm(e.path));
    if (cur) { cur.via = 'static+runtime'; cur.handler ||= e.handler; if (auto) cur.auto = true; }
    else ep.set(k, { method: e.method.toUpperCase(), path: norm(e.path), via: 'runtime', sources: [], handler: e.handler, framework: e.framework, auto, note: auto ? '框架自动注册' : '动态注册：静态扫描未发现，运行时取得' });
  }
  if (rtOk) for (const e of ep.values()) if (e.via === 'static' && !e.auto) e.note = (e.note ? e.note + '；' : '') + '当前配置下运行时未注册（功能开关或死代码）';
} else {
  const needs = st.endpoints.length > 0;
  if (needs) degraded.push({ item: '运行时取证', why: '未执行或无结果，接口仅来自静态扫描' });
}

const endpoints = [...ep.values()].sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method));

const tb = new Map();
for (const t of st.tables) tb.set(t.name.toLowerCase(), { ...t, via: 'static' });
for (const t of rt?.tables || []) {
  const k = t.name.toLowerCase();
  const cur = tb.get(k);
  if (cur) {
    const stCols = new Map(cur.columns.filter((c) => c.name).map((c) => [c.name, c]));
    tb.set(k, { ...t, columns: t.columns.map((c) => ({ ...stCols.get(c.name), ...c, ref: c.ref || stCols.get(c.name)?.ref })), model: cur.model, orm: cur.orm, via: 'static+runtime', sources: [...cur.sources, ...t.sources] });
  } else tb.set(k, { ...t, via: 'runtime' });
}
for (const t of tb.values()) {
  if (!t.foreignKeys) t.foreignKeys = [];
  for (const c of t.columns) {
    if (c.fk) t.foreignKeys.push({ col: c.fk.col, table: c.fk.table, ref: c.fk.ref });
    if (c.ref && c.name) { const [rt_, rc] = String(c.ref).includes('.') ? c.ref.split('.') : [c.ref, 'id']; if (!t.foreignKeys.some((f) => f.col === c.name)) t.foreignKeys.push({ col: c.name, table: rt_, ref: rc }); }
  }
  t.columns = t.columns.filter((c) => c.name);
}
const tables = [...tb.values()].sort((a, b) => a.name.localeCompare(b.name));

if (rt?.status?.sqlite && !rt.status.sqlite.ok) degraded.push({ item: '数据库内省', why: rt.status.sqlite.why });
if (!files.buckets.config?.length && !tables.length && st.tables.length === 0 && (rt?.tables || []).length === 0) { /* 无数据库的项目不算降级 */ }

if (!ux) degraded.push({ item: '前端取证', why: '未执行或无结果：页面仅来自静态扫描，无截图与实际样式' });
else for (const d of ux.degraded || []) degraded.push({ item: `前端取证·${d.item}`, why: d.why });
if (acc && acc.ok === false && acc.why) degraded.push({ item: '测试账号', why: `${acc.why}；登录后的页面未取证` });
for (const d of st.dynamic) degraded.push({ item: '动态写法', why: `${d.file}:${d.line} ${d.why}`, dynamic: true });
if (files.unparsed?.length) degraded.push({ item: '文件级收录', why: `${files.unparsed.length} 个源码文件的语言暂无符号解析，仅按文件级收录` });
if (files.buckets.other?.length) degraded.push({ item: '兜底桶', why: `${files.buckets.other.length} 个文件无法归类，已列入文件清单：${files.buckets.other.slice(0, 5).join(', ')}${files.buckets.other.length > 5 ? ' …' : ''}` });

let projectName = path.basename(root);
for (const f of ['package.json']) { try { const j = JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); if (j.name) projectName = j.name; } catch { /* 无 package.json 用目录名 */ } }

function normTokens(t) {
  if (!t) return null;
  const merge = (groups) => {
    const m = new Map();
    for (const g of groups) for (const x of g || []) m.set(x.value, (m.get(x.value) || 0) + x.count);
    return [...m].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count);
  };
  const colors = Array.isArray(t.colors) ? t.colors : merge(Object.values(t.colors || {}));
  return {
    colors,
    colorsByRole: Array.isArray(t.colors) ? null : t.colors,
    fonts: t.fonts || t.fontFamilies || [],
    sizes: t.sizes || t.fontSizes || [],
    radii: t.radii || [],
    shadows: t.shadows || [],
    spacing: t.spacing || [],
    cssVariables: t.cssVariables || {},
    keyElements: t.keyElements || {},
  };
}

const facts = {
  meta: { root, projectName, generatedAt: new Date().toISOString(), degraded, frameworks: st.frameworks, accounts: acc ? { ok: acc.ok, roles: (acc.accounts || []).map((a) => a.role) } : null },
  files: { total: files.total, counts: files.counts, unparsed: files.unparsed || [], other: files.buckets.other || [] },
  endpoints,
  openapi: rt?.openapi || null,
  pages: st.pages,
  tables,
  designVars: st.designVars,
  env: st.env,
  commands: st.commands,
  deps: st.deps,
  dynamic: st.dynamic,
  modules: graph.modules,
  ux: ux ? { pages: ux.pages, links: ux.links || [], designTokens: normTokens(ux.designTokens) } : null,
};
fs.writeFileSync(path.join(out, 'facts.json'), JSON.stringify(facts, null, 2));
const only = (v) => endpoints.filter((e) => e.via === v).length;
console.log(`MERGE endpoints=${endpoints.length}(runtime-only=${only('runtime')} static-only=${only('static')}) tables=${tables.length} pages=${facts.pages.length} degraded=${degraded.length}`);
