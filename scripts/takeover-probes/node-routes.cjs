const path = require('path');
const files = JSON.parse(process.argv[2]);
const rows = [];
const seen = new Set();
const captured = [];
require('net').Server.prototype.listen = function () { return this; };
(function hookExpress() {
  const roots = [process.cwd(), path.dirname(files[0] || process.cwd())];
  for (const base of roots) {
    try {
      const expressPath = require.resolve('express', { paths: [base] });
      const express = require(expressPath);
      const proto = express.application;
      if (proto && !proto.__ccHooked) {
        const origInit = proto.init;
        proto.init = function () { captured.push(this); return origInit.apply(this, arguments); };
        proto.__ccHooked = true;
      }
      return;
    } catch (e) { /* 该根目录下没有 express，换下一个 */ }
  }
})();

function mountPath(l) {
  if (l.regexp && l.regexp.fast_slash) return '';
  const src = l.regexp ? l.regexp.source : '';
  let p = src.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\(\?:\\\/\(\?=\$\)\)\?$/, '');
  p = p.replace(/\\\//g, '/').replace(/\\(.)/g, '$1');
  if (l.keys && l.keys.length) {
    let i = 0;
    p = p.replace(/\((?:\?:)?\[\^\/\]\+\?\)/g, () => ':' + (l.keys[i] ? l.keys[i++].name : 'p'));
  }
  return /^[\w\-\/.:~%@+]*$/.test(p) ? p : '';
}
function walkExpress(stack, prefix, ident) {
  for (const l of stack) {
    if (l.route) {
      for (const m of Object.keys(l.route.methods)) rows.push({ method: m.toUpperCase(), path: (prefix + l.route.path) || '/', app: ident, framework: 'express' });
    } else if (l.name === 'router' && l.handle && l.handle.stack) {
      walkExpress(l.handle.stack, prefix + mountPath(l), ident);
    }
  }
}
async function loadModule(f) {
  try { return require(f); }
  catch (e) {
    if (e && (e.code === 'ERR_REQUIRE_ESM' || e.code === 'ERR_REQUIRE_ASYNC_MODULE' || /Cannot use import statement|Unexpected token 'export'|import\.meta/.test(String(e.message)))) {
      return await import(require('url').pathToFileURL(f).href);
    }
    throw e;
  }
}
(async function main() {
for (const f of files) {
  let mod;
  try { mod = await loadModule(f); } catch (e) { console.error('LOADERR', f, e.code || e.name, String(e.message).slice(0, 160)); continue; }
  const cand = [mod, mod && mod.default, mod && mod.app].filter(Boolean);
  for (const a of cand) {
    if (seen.has(a)) continue;
    seen.add(a);
    if (a._router && a._router.stack) walkExpress(a._router.stack, '', path.basename(f));
    else if (Array.isArray(a.stack) && typeof a.get === 'function') walkExpress(a.stack, '', path.basename(f));
    else if (typeof a.routes === 'function') {
      try { for (const r of a.routes()) rows.push({ method: r.method, path: r.path, app: path.basename(f), framework: 'koa-router' }); } catch (e) { console.error('KOAERR', e.message); }
    } else if (Array.isArray(a.routes)) {
      for (const r of a.routes) rows.push({ method: r.method, path: r.path, app: path.basename(f), framework: 'hono' });
    }
  }
}
for (const a of captured) {
  if (seen.has(a)) continue;
  seen.add(a);
  if (a._router && a._router.stack) walkExpress(a._router.stack, '', 'captured');
}
const norm = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p) || '/';
const uniq = new Map();
const useRows = captured.length ? rows.filter((r) => r.app === 'captured') : rows;
for (const r of useRows) { r.path = norm(r.path); uniq.set(r.method + ' ' + r.path, r); }
rows.length = 0;
rows.push(...uniq.values());
console.log('@@RESULT@@' + JSON.stringify(rows));
process.exit(0);
})().catch((e) => { console.error('FATAL', e && e.message); process.exit(1); });
