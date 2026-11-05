const path = require('path');
const files = JSON.parse(process.argv[2]);
const rows = [];
const seen = new Set();
const captured = [];
require('net').Server.prototype.listen = function () { return this; };
(function hookExpress() {
  try {
    const Module = require('module');
    const origLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      const mod = origLoad.apply(this, arguments);
      if (request === 'express' && typeof mod === 'function' && !mod.__ccHooked) {
        const wrapped = function () { const app = mod.apply(this, arguments); captured.push(app); return app; };
        Object.setPrototypeOf(wrapped, mod);
        for (const k of Object.getOwnPropertyNames(mod)) { try { wrapped[k] = mod[k]; } catch (e) { /* 只读属性跳过 */ } }
        wrapped.__ccHooked = true;
        Module._cache && Object.keys(Module._cache).forEach((k) => { if (Module._cache[k].exports === mod) Module._cache[k].exports = wrapped; });
        return wrapped;
      }
      return mod;
    };
  } catch (e) { console.error('HOOKERR', e.message); }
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
for (const f of files) {
  let mod;
  try { mod = require(f); } catch (e) { console.error('LOADERR', f, e.code || e.name, String(e.message).slice(0, 160)); continue; }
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
