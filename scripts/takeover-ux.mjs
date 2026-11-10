#!/usr/bin/env node
/**
 * cc-code takeover — 前端运行时取证（零 LLM、零 npm 依赖）
 *
 * 用法: node takeover-ux.mjs <root> <out_dir> [--base URL] [--budget 150] [--browser PATH]
 * 读:   <out_dir>/facts-static.json、可选 <out_dir>/accounts.json
 * 产出: <out_dir>/facts-ux.json、<out_dir>/ux/*.jpg
 *
 * 浏览器：只驱动开发者机器已有的 Chrome / Edge（CDP + Node 全局 WebSocket，Node≥22），不下载任何东西。
 * 安全：所有 POST/PUT/PATCH/DELETE 请求在 Fetch 域被拦截并返回模拟 200 {}，真实后端零改动。
 * 降级：Chrome 不存在 / Node<22 / 项目起不来 / 超时，都写 degraded 原因并退出码 0，不崩。
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const pos = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--') && !['--help'].includes(argv[i - 1]) ? true : false));
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const root = path.resolve(pos[0] || '.');
const out = path.resolve(pos[1] || path.join(root, '.cc-code/.takeover'));
const PROFILE_FILE = path.join(root, '.cc-code', '.runtime', 'profile.effective.json');
const PROFILE = (() => { try { return JSON.parse(fs.readFileSync(PROFILE_FILE, 'utf8')); } catch { return {}; } })();
const TK = (PROFILE.workflow && PROFILE.workflow.takeover) || {};
const BUDGET = (Number(opt('budget', String(Number(TK.budgetSeconds) || 150))) || 150) * 1000;
const T0 = Date.now();
const left = () => BUDGET - (Date.now() - T0);
const BREAKPOINTS = [390, 768, 1280];
const MAX_PAGES = Number(TK.maxPages) || 30;
const MAX_DEPTH = Number(TK.maxDepth) || 2;
const CONCURRENCY = Number(TK.concurrency) || 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')); } catch { return null; } };

const result = { ok: false, degraded: [], browser: null, base: null, elapsedMs: 0, pages: [], links: [], designTokens: null };
const degrade = (item, why) => result.degraded.push({ item, why });
const children = new Set();

function finish() {
  result.elapsedMs = Date.now() - T0;
  result.ok = result.pages.some((p) => p.shots && Object.keys(p.shots).length);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'facts-ux.json'), JSON.stringify(result, null, 2));
  console.log(`UX pages=${result.pages.length} shots=${result.pages.reduce((n, p) => n + Object.keys(p.shots || {}).length + Object.values(p.states || {}).filter((s) => s && s.shot).length, 0)} elapsed=${result.elapsedMs}ms${result.degraded.length ? ' degraded=' + result.degraded.map((d) => `${d.item}:${d.why}`).join('|').slice(0, 300) : ''}`);
}
function killAll() {
  for (const c of children) { try { process.kill(-c.pid, 'SIGKILL'); } catch { try { c.kill('SIGKILL'); } catch { /* 已退出 */ } } }
  children.clear();
}
let finished = false;
function bye(code = 0) { if (finished) return; finished = true; killAll(); finish(); process.exit(code); }
process.on('SIGINT', () => bye(0));
process.on('SIGTERM', () => bye(0));
process.on('uncaughtException', (e) => { degrade('内部异常', String(e && e.message || e).slice(0, 200)); bye(0); });
process.on('unhandledRejection', (e) => { degrade('内部异常', String(e && e.message || e).slice(0, 200)); });

/* ───────────── 浏览器探测 ───────────── */
function findBrowser() {
  const given = opt('browser', '');
  if (given) return fs.existsSync(given) ? given : null;
  const cands = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/microsoft-edge', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ];
  for (const c of cands) if (fs.existsSync(c)) return c;
  return null;
}
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const httpGet = (port, p) => new Promise((res, rej) => { http.get({ host: '127.0.0.1', port, path: p, timeout: 3000 }, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

/* ───────────── 启动被测项目 ───────────── */
function detectStart(st) {
  const pj = path.join(root, 'package.json');
  if (fs.existsSync(pj)) {
    try {
      const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
      const s = j.scripts || {};
      const pm = fs.existsSync(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(root, 'yarn.lock')) ? 'yarn' : 'npm';
      if (!fs.existsSync(path.join(root, 'node_modules'))) return { fail: '依赖未安装：node_modules 不存在，无法启动前端项目' };
      const name = s.dev ? 'dev' : s.start ? 'start' : null;
      if (name) return { cmd: pm, args: ['run', name], env: (port) => ({ PORT: String(port), HOST: '127.0.0.1' }), portArg: /next|vite|astro|nuxt|remix/.test(s[name] || '') ? ['--', '--port'] : null, label: `${pm} run ${name}` };
    } catch { /* package.json 非法：继续尝试其他方式 */ }
  }
  const py = ['.venv/bin/python', 'venv/bin/python'].map((p) => path.join(root, p)).find((p) => fs.existsSync(p)) || 'python3';
  if (st && (st.frameworks || []).includes('flask')) {
    const ep = (st.endpoints || []).find((e) => e.framework === 'flask');
    const f = ep && ep.sources[0].file;
    if (f) return { cmd: py, args: ['-c', `import sys;sys.path.insert(0,".");import importlib,os;m=importlib.import_module("${f.replace(/\.py$/, '').replace(/\//g, '.')}");a=[v for v in vars(m).values() if type(v).__name__=="Flask"][0];a.run(host="127.0.0.1",port=int(os.environ["PORT"]),debug=False,use_reloader=False)`], env: (port) => ({ PORT: String(port) }), label: 'flask app.run' };
  }
  if (st && (st.frameworks || []).includes('fastapi')) {
    const ep = (st.endpoints || []).find((e) => e.framework === 'fastapi');
    const f = ep && ep.sources[0].file;
    const m = f && f.replace(/\.py$/, '').replace(/\/__init__$/, '').replace(/\//g, '.');
    const mod = m && fs.existsSync(path.join(root, 'app/main.py')) ? 'app.main' : m;
    if (mod) return { cmd: py, args: ['-m', 'uvicorn', `${mod}:app`, '--host', '127.0.0.1'], env: () => ({}), portArg: ['--port'], label: 'uvicorn' };
  }
  const html = ['index.html', 'public/index.html', 'dist/index.html', 'build/index.html', 'site/index.html'].find((f) => fs.existsSync(path.join(root, f)));
  if (html) return { staticDir: path.join(root, path.dirname(html)) };
  return { fail: '未识别到启动方式（没有 dev/start 脚本、Flask/FastAPI 入口或静态 index.html）' };
}
function startStatic(dir, port) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(dir, p);
    if (!f.startsWith(dir)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); res.end(b); });
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r(srv)));
}
async function waitReady(base, ms, child) {
  const end = Date.now() + ms;
  while (Date.now() < end && left() > 0) {
    if (child && child.__exited !== undefined) return { ok: false, why: `启动命令已退出（${child.__exited}），应用没有起来` };
    try { const r = await fetch(base + '/', { signal: AbortSignal.timeout(2500), redirect: 'manual' }); if (r.status > 0) return { ok: true }; } catch { /* 还没就绪 */ }
    await sleep(500);
  }
  return { ok: false, why: `${Math.round(ms / 1000)} 秒内没有就绪` };
}

/* ───────────── CDP 连接 ───────────── */
class Cdp {
  constructor(url) { this.ws = new WebSocket(url); this.id = 0; this.pend = new Map(); this.handlers = new Map(); this.closed = false; }
  async open() {
    await new Promise((res, rej) => { this.ws.addEventListener('open', res); this.ws.addEventListener('error', () => rej(new Error('ws error'))); });
    this.ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pend.has(m.id)) { const { res, rej } = this.pend.get(m.id); this.pend.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
      else if (m.method) { const hs = this.handlers.get(m.method); if (hs) for (const h of hs) h(m.params, m.sessionId); }
    });
    this.ws.addEventListener('close', () => { this.closed = true; for (const { rej } of this.pend.values()) rej(new Error('cdp closed')); this.pend.clear(); });
  }
  send(method, params = {}, sessionId) {
    return new Promise((res, rej) => {
      if (this.closed) return rej(new Error('cdp closed'));
      const id = ++this.id;
      const t = setTimeout(() => { this.pend.delete(id); rej(new Error(`cdp timeout ${method}`)); }, 30000);
      this.pend.set(id, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  on(method, h) { if (!this.handlers.has(method)) this.handlers.set(method, []); this.handlers.get(method).push(h); }
  close() { try { this.ws.close(); } catch { /* 已关闭 */ } }
}

/* ───────────── 页面内取证脚本 ───────────── */
const EXTRACT_JS = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const txt = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\\s+/g, ' ').slice(0, 60);
  const headings = [...document.querySelectorAll('h1,h2,h3')].filter(vis).slice(0, 30).map((h) => ({ tag: h.tagName.toLowerCase(), text: txt(h) }));
  const landmarks = [...document.querySelectorAll('header,nav,main,aside,footer,[role=banner],[role=navigation],[role=main],[role=complementary],[role=contentinfo],[role=search]')].slice(0, 20).map((e) => e.getAttribute('role') || e.tagName.toLowerCase());
  const controls = [...document.querySelectorAll('a[href],button,input,select,textarea,[role=button],[role=tab],[role=switch],[role=checkbox]')].filter(vis).slice(0, 120).map((e) => ({
    tag: e.tagName.toLowerCase(), text: txt(e), disabled: !!e.disabled || e.getAttribute('aria-disabled') === 'true',
    type: e.getAttribute('type') || undefined, href: e.getAttribute('href') || undefined, name: e.getAttribute('name') || undefined, placeholder: e.getAttribute('placeholder') || undefined, role: e.getAttribute('role') || undefined }));
  const forms = [...document.forms].slice(0, 20).map((f) => ({ action: f.getAttribute('action') || '', method: (f.getAttribute('method') || 'get').toLowerCase(), fields: [...f.elements].filter((x) => x.name || x.id).slice(0, 30).map((x) => ({ name: x.name || x.id, type: x.type || x.tagName.toLowerCase(), required: !!x.required })) }));
  const links = [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: txt(a) })).filter((l) => l.href.startsWith(location.origin)).slice(0, 200);
  const disabled = [...document.querySelectorAll('[disabled],[aria-disabled=true]')].filter(vis).slice(0, 30).map((e) => ({ tag: e.tagName.toLowerCase(), text: txt(e) }));
  const body = (document.body && document.body.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 240);
  return { title: document.title, headings, landmarks, controls, forms, links, disabled, text: body };
})()`;

const TOKENS_JS = `(() => {
  const toHex = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); if (p.length > 3 && p[3] === 0) return null; return '#' + p.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, '0')).join(''); };
  const cnt = { color: {}, background: {}, border: {}, fontFamily: {}, fontSize: {}, radius: {}, shadow: {}, spacing: {} };
  const add = (k, v) => { if (!v || v === 'none' || v === 'normal' || v === '0px') return; cnt[k][v] = (cnt[k][v] || 0) + 1; };
  const els = [...document.querySelectorAll('body *')].slice(0, 3000);
  for (const el of els) {
    const s = getComputedStyle(el);
    if (!el.getBoundingClientRect().width) continue;
    add('color', toHex(s.color)); add('background', toHex(s.backgroundColor));
    if (parseFloat(s.borderTopWidth) > 0) add('border', toHex(s.borderTopColor));
    add('fontFamily', s.fontFamily.split(',')[0].replace(/["']/g, '').trim()); add('fontSize', s.fontSize);
    add('radius', s.borderTopLeftRadius); add('shadow', s.boxShadow);
    for (const p of ['paddingTop', 'paddingLeft', 'marginTop', 'marginLeft', 'rowGap', 'columnGap']) add('spacing', s[p]);
  }
  const key = (el, props) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; for (const p of props) o[p] = s[p]; return o; };
  const P = ['color', 'backgroundColor', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'borderRadius', 'padding', 'boxShadow'];
  const root = getComputedStyle(document.documentElement);
  const cssVars = {};
  for (const sheet of document.styleSheets) { try { for (const r of sheet.cssRules) { if (r.style) for (const n of r.style) if (n.startsWith('--')) cssVars[n] = r.style.getPropertyValue(n).trim(); } } catch (e) { /* 跨域样式表不可读 */ } }
  return { cnt, cssVars, key: { body: key(document.body, P), h1: key(document.querySelector('h1'), P), button: key(document.querySelector('button'), P), a: key(document.querySelector('a'), P), input: key(document.querySelector('input'), P) }, rootFont: root.fontFamily };
})()`;

/* ───────────── 单个 Tab 会话 ───────────── */
async function newTab(cdp, role, session) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => cdp.send(m, p, sessionId);
  await S('Page.enable'); await S('Runtime.enable'); await S('Network.enable');
  if (session && session.cookies && session.cookies.length) {
    for (const c of session.cookies) { try { await S('Network.setCookie', { name: c.name, value: c.value, url: result.base }); } catch { /* 个别 cookie 不可设 */ } }
  }
  const tab = { targetId, sessionId, S, role, mode: 'normal', token: session && session.token, requests: new Map(), loadingHold: 0 };
  const onSess = (method, h) => cdp.on(method, (p, sid) => { if (sid === sessionId) h(p); });
  await S('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  onSess('Fetch.requestPaused', async (p) => {
    const { requestId, request } = p;
    const method = request.method.toUpperCase();
    const u = (() => { try { return new URL(request.url); } catch { return null; } })();
    const sameOrigin = u && u.origin === new URL(result.base).origin;
    const isApi = sameOrigin && (p.resourceType === 'XHR' || p.resourceType === 'Fetch');
    try {
      if (isApi) tab.requests.set(method + ' ' + u.pathname, { method, path: u.pathname });
      if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
        return await S('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'application/json' }, { name: 'access-control-allow-origin', value: '*' }], body: Buffer.from('{}').toString('base64') });
      }
      const STATIC_TYPES = ['Stylesheet', 'Font', 'Image', 'Script', 'Media', 'Document', 'Other'];
      if (u && !sameOrigin && u.protocol.startsWith('http') && !/localhost|127\.0\.0\.1/.test(u.hostname) && !STATIC_TYPES.includes(p.resourceType)) {
        return await S('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      }
      if (isApi && tab.mode === 'error') return await S('Fetch.fulfillRequest', { requestId, responseCode: 500, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from('{"error":"simulated"}').toString('base64') });
      if (isApi && tab.mode === 'loading') { tab.heldCount = (tab.heldCount || 0) + 1; await sleep(tab.loadingHold || 4000); }
      if (isApi && tab.mode === 'empty') {
        const shape = tab.shapes && tab.shapes.get(u.pathname);
        const body = shape === 'object' ? '{}' : '[]';
        return await S('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'application/json' }, { name: 'access-control-allow-origin', value: '*' }], body: Buffer.from(body).toString('base64') });
      }
      const headers = request.headers || {};
      if (tab.token && isApi && !Object.keys(headers).some((h) => h.toLowerCase() === 'authorization')) {
        return await S('Fetch.continueRequest', { requestId, headers: [...Object.entries(headers).map(([name, value]) => ({ name, value: String(value) })), { name: 'Authorization', value: 'Bearer ' + tab.token }] });
      }
      await S('Fetch.continueRequest', { requestId });
    } catch { /* tab 已关闭或请求已取消 */ }
  });
  onSess('Page.loadEventFired', () => { if (tab._load) tab._load(); });
  onSess('Network.responseReceived', (p) => {
    if (p.type !== 'XHR' && p.type !== 'Fetch') return;
    try {
      const u = new URL(p.response.url);
      if (p.response.mimeType && /json/.test(p.response.mimeType)) { tab.shapes ||= new Map(); }
    } catch { /* 非法 url */ }
  });
  return tab;
}
async function closeTab(cdp, tab) { try { await cdp.send('Target.closeTarget', { targetId: tab.targetId }); } catch { /* 已关闭 */ } }

async function nav(tab, url, wait = 8000) {
  const done = new Promise((res) => {
    const t = setTimeout(res, wait);
    tab._load = () => { clearTimeout(t); res(); };
  });
  await tab.S('Page.navigate', { url });
  await done;
  tab._load = null;
  await sleep(300);
}
async function setViewport(tab, w) {
  await tab.S('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 600 });
}
async function shot(tab, file) {
  const { data } = await tab.S('Page.captureScreenshot', { format: 'jpeg', quality: 70, captureBeyondViewport: false });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  return data.length * 0.75;
}
async function evalJs(tab, expr) {
  const r = await tab.S('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'eval error');
  return r.result.value;
}

const slug = (p, role) => ((role || 'anonymous') + '__' + (p === '/' ? 'root' : p.replace(/^\/+|\/+$/g, '').replace(/[^\w]+/g, '_'))).slice(0, 80);

/* ───────────── 单页完整取证 ───────────── */
async function capturePage(cdp, pagePath, role, session, uxDir) {
  const entry = { path: pagePath, url: result.base + pagePath, role: role || 'anonymous', title: '', shots: {}, structure: null, links: [], requests: [], states: {}, degraded: [] };
  const pageDeadline = Date.now() + Math.min(40000, Math.max(8000, left() - 3000));
  const tab = await newTab(cdp, role, session);
  const fileBase = path.join(uxDir, slug(pagePath, role));
  try {
    tab.mode = 'normal';
    await setViewport(tab, 1280);
    await nav(tab, entry.url);
    if (entry.url !== (await evalJs(tab, 'location.href')) && !(await evalJs(tab, 'location.origin')).startsWith(new URL(result.base).origin)) { entry.degraded.push('页面跳转到了其他站点，已中止'); return entry; }
    entry.finalUrl = await evalJs(tab, 'location.pathname');
    const info = await evalJs(tab, EXTRACT_JS);
    entry.title = info.title;
    entry.structure = { headings: info.headings, landmarks: info.landmarks, controls: info.controls, forms: info.forms };
    entry.links = info.links.map((l) => ({ from: pagePath, to: new URL(l.href).pathname, text: l.text }));
    entry.states.disabled = info.disabled.length ? { elements: info.disabled } : { elements: [] };
    entry.textNormal = info.text;
    if (session && session.token) { try { await evalJs(tab, `localStorage.setItem('tok', ${JSON.stringify(session.token)})`); } catch { /* 无 storage 权限 */ } }
    const tk = await evalJs(tab, TOKENS_JS);
    entry.tokens = tk;
    entry.shapes = null;

    /* 三个断点各一张（normal） */
    for (const w of BREAKPOINTS) {
      if (Date.now() > pageDeadline) { entry.degraded.push(`断点 ${w} 因预算不足跳过`); continue; }
      await setViewport(tab, w); await sleep(250);
      const f = `${fileBase}__${w}.jpg`;
      await shot(tab, f);
      entry.shots[w] = path.relative(out, f);
    }
    entry.states.normal = { shot: entry.shots[1280], text: info.text };
    entry.requests = [...tab.requests.values()];

    /* 五态：只在 1280 宽度；需要有 API 请求才有 loading / empty / error 可言 */
    if (entry.requests.some((r) => r.method === 'GET')) {
      await setViewport(tab, 1280);
      const probes = [];
      try {
        const sh = await evalJs(tab, `(async()=>{const o={};for(const p of ${JSON.stringify(entry.requests.filter((r) => r.method === 'GET').map((r) => r.path))}){try{const r=await fetch(p,{headers:{accept:'application/json'}});const j=await r.json();o[p]=Array.isArray(j)?'array':'object'}catch(e){o[p]='array'}}return o})()`);
        tab.shapes = new Map(Object.entries(sh));
      } catch { tab.shapes = new Map(); }
      for (const mode of ['loading', 'empty', 'error']) {
        if (Date.now() > pageDeadline) { entry.states[mode] = null; entry.degraded.push(`${mode} 态因预算不足跳过`); continue; }
        tab.mode = mode; tab.loadingHold = mode === 'loading' ? 4000 : 0;
        if (mode === 'loading') {
          tab.heldCount = 0;
          await tab.S('Page.navigate', { url: entry.url });
          const t0 = Date.now();
          while (tab.heldCount === 0 && Date.now() - t0 < 3000) await sleep(50);
          await sleep(700);
        } else {
          await nav(tab, entry.url, 6000);
        }
        const f = `${fileBase}__${mode}.jpg`;
        await shot(tab, f);
        const txt = await evalJs(tab, `(document.body&&document.body.innerText||'').trim().replace(/\\s+/g,' ').slice(0,240)`).catch(() => '');
        entry.states[mode] = { shot: path.relative(out, f), text: txt, differsFromNormal: txt !== info.text };
      }
      tab.mode = 'normal';
    } else {
      for (const m of ['loading', 'empty', 'error']) entry.states[m] = null;
      entry.degraded.push('该页面没有触发 GET 接口请求，loading / empty / error 态不适用');
    }
    entry.states.success = null;
    entry.states.successWhy = '需业务操作触发，未模拟';
  } catch (e) {
    entry.degraded.push(`取证中断：${String(e.message).slice(0, 120)}`);
  } finally {
    entry.requests = entry.requests.length ? entry.requests : [...tab.requests.values()];
    await closeTab(cdp, tab);
  }
  return entry;
}

/* ───────────── 页面发现 ───────────── */
const isConcrete = (p) => !/[\[\]{}:*]|\(\.\.\.\)/.test(p);
async function discover(cdp, session, st) {
  const known = new Map();
  for (const p of (st && st.pages) || []) {
    let pp = p.path;
    if (p.framework === 'html') continue;
    if (!isConcrete(pp)) { degrade(`页面 ${pp}`, '动态路由，DOM 链接里没有具体值前不取证'); continue; }
    known.set(pp, 0);
  }
  if (!known.has('/')) known.set('/', 0);
  const tab = await newTab(cdp, 'anonymous', session);
  const origin = new URL(result.base).origin;
  const queue = [...known.keys()].map((p) => [p, 0]);
  const allLinks = [];
  try {
    await setViewport(tab, 1280);
    let qi = 0;
    while (qi < queue.length && known.size < MAX_PAGES && left() > 8000) {
      const [p, depth] = queue[qi++];
      if (depth >= MAX_DEPTH) continue;
      await nav(tab, origin + p, 6000);
      let info;
      try { info = await evalJs(tab, `[...document.querySelectorAll('a[href]')].map(a=>a.href)`); } catch { continue; }
      for (const h of info) {
        let u; try { u = new URL(h); } catch { continue; }
        if (u.origin !== origin) continue;
        if (/\.(png|jpe?g|gif|svg|ico|css|js|pdf|zip|woff2?)$/i.test(u.pathname)) continue;
        const np = u.pathname.replace(/(.)\/+$/, '$1');
        allLinks.push({ from: p, to: np });
        if (!known.has(np) && known.size < MAX_PAGES) { known.set(np, depth + 1); queue.push([np, depth + 1]); }
      }
    }
  } finally { await closeTab(cdp, tab); }
  return [...known.keys()];
}

/* ───────────── 并发池 ───────────── */
async function pool(items, n, fn) {
  const results = [];
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const my = i++;
      if (left() < 6000) { results[my] = null; continue; }
      try { results[my] = await fn(items[my]); } catch (e) { results[my] = null; degrade(`页面 ${items[my].page}`, String(e.message).slice(0, 100)); }
    }
  });
  await Promise.all(workers);
  return results;
}

/* ───────────── 设计变量聚合 ───────────── */
function aggregateTokens(entries) {
  const sum = { color: {}, background: {}, border: {}, fontFamily: {}, fontSize: {}, radius: {}, shadow: {}, spacing: {} };
  const cssVars = {};
  const key = {};
  for (const e of entries) {
    if (!e.tokens) continue;
    for (const k of Object.keys(sum)) for (const [v, n] of Object.entries(e.tokens.cnt[k] || {})) sum[k][v] = (sum[k][v] || 0) + n;
    Object.assign(cssVars, e.tokens.cssVars || {});
    for (const [el, st] of Object.entries(e.tokens.key || {})) if (st && !key[el]) key[el] = st;
    delete e.tokens;
  }
  const top = (o, n = 12) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([value, count]) => ({ value, count }));
  return { colors: { text: top(sum.color), background: top(sum.background), border: top(sum.border) }, fontFamilies: top(sum.fontFamily, 6), fontSizes: top(sum.fontSize), radii: top(sum.radius, 8), shadows: top(sum.shadow, 8), spacing: top(sum.spacing, 12), cssVariables: cssVars, keyElements: key };
}

/* ───────────── 主流程 ───────────── */
async function main() {
  fs.mkdirSync(out, { recursive: true });
  const uxDir = path.join(out, 'ux');
  fs.rmSync(uxDir, { recursive: true, force: true });
  fs.mkdirSync(uxDir, { recursive: true });
  const st = readJson('facts-static.json');
  const acc = readJson('accounts.json');

  result.pages = ((st && st.pages) || []).filter((p) => isConcrete(p.path)).map((p) => ({ path: p.path, url: null, role: 'anonymous', title: '', shots: {}, structure: null, links: [], requests: [], states: {}, staticOnly: true }));

  if (typeof WebSocket === 'undefined') { degrade('前端取证', `当前 Node ${process.versions.node} 没有内置 WebSocket（需要 Node 22 以上），只保留静态页面清单`); return bye(0); }
  const browser = findBrowser();
  if (!browser) { degrade('前端取证', opt('browser', '') ? `指定的浏览器不存在：${opt('browser', '')}` : '没有找到 Chrome / Edge，不出截图和实际样式，页面清单仍来自静态扫描'); return bye(0); }
  result.browser = browser;

  let base = opt('base', '');
  let staticSrv = null;
  if (!base) {
    const plan = detectStart(st);
    if (plan.fail) { degrade('启动项目', plan.fail); return bye(0); }
    const port = await freePort();
    if (plan.staticDir) { staticSrv = await startStatic(plan.staticDir, port); }
    else {
      const args = [...plan.args, ...(plan.portArg ? [...plan.portArg, String(port)] : [])];
      const child = spawn(plan.cmd, args, { cwd: root, detached: true, stdio: 'ignore', env: { ...process.env, ...plan.env(port), NODE_ENV: 'development', BROWSER: 'none', CI: '1' } });
      children.add(child);
      plan.__child = child;
      child.on('exit', (c) => { child.__exited = c === null ? '被信号终止' : '退出码 ' + c; });
      child.on('error', (e) => { child.__exited = '无法启动：' + e.message; });
    }
    base = `http://127.0.0.1:${port}`;
    const ready = await waitReady(base, Math.min(90000, Math.max(5000, left() - 20000)), plan.__child);
    if (!ready.ok) { degrade('启动项目', `${plan.label || '静态服务'}：${ready.why}，只保留静态页面清单`); if (staticSrv) staticSrv.close(); return bye(0); }
  } else {
    try { await fetch(base + '/', { signal: AbortSignal.timeout(5000) }); } catch { degrade('启动项目', `指定的地址 ${base} 无法访问`); return bye(0); }
  }
  result.base = base.replace(/\/+$/, '');

  /* 起 Chrome */
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ux-'));
  const cport = await freePort();
  const chrome = spawn(browser, ['--headless=new', `--remote-debugging-port=${cport}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--disable-extensions', '--disable-background-networking', 'about:blank'], { detached: true, stdio: 'ignore' });
  children.add(chrome);
  let ver = null;
  for (let i = 0; i < 60; i++) { try { ver = await httpGet(cport, '/json/version'); break; } catch { await sleep(150); } }
  if (!ver) { degrade('前端取证', 'Chrome 启动后 9 秒内没有响应调试端口'); try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* 已退出 */ } await sleep(300); try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* 忽略 */ } return bye(0); }
  const cdp = new Cdp(ver.webSocketDebuggerUrl);
  await cdp.open();

  let acc2 = acc;
  if (!acc2 && !process.argv.includes('--no-accounts')) {
    const r = spawnSync('node', [path.join(path.dirname(new URL(import.meta.url).pathname), 'takeover-accounts.mjs'), root, out, base], { encoding: 'utf8', timeout: 30000 });
    acc2 = readJson('accounts.json');
    if (!acc2) degrade('登录后页面', `测试账号脚本未产出结果：${(r.stderr || r.error?.message || '').slice(0, 120)}`);
  }
  const sessions = [];
  if (acc2 && acc2.ok && acc2.accounts.length) for (const a of acc2.accounts) sessions.push({ role: a.role, token: a.token, cookies: a.cookies });
  else if (acc2 && !acc2.ok) degrade('登录后页面', acc2.why);
  else if (!acc2) degrade('登录后页面', '没有测试账号，只取证未登录可见的页面');
  if (!sessions.length) sessions.push({ role: 'anonymous' });

  const pagePaths = await discover(cdp, sessions[0].role === 'anonymous' ? null : null, st);
  const jobs = [];
  for (const s of sessions) for (const p of pagePaths) jobs.push({ page: p, session: s });

  const captured = await pool(jobs, CONCURRENCY, (j) => capturePage(cdp, j.page, j.session.role, j.session, uxDir));
  result.pages = captured.filter(Boolean);
  const done = new Set(result.pages.map((p) => p.role + '|' + p.path));
  for (const j of jobs) if (!done.has(j.session.role + '|' + j.page)) degrade(`页面 ${j.page} (${j.session.role})`, '总预算用尽，未取证');

  for (const p of result.pages) for (const l of p.links) result.links.push(l);
  const seenL = new Set();
  result.links = result.links.filter((l) => { const k = l.from + '>' + l.to; if (seenL.has(k)) return false; seenL.add(k); return true; });
  result.designTokens = aggregateTokens(result.pages);
  for (const p of result.pages) { delete p.shapes; if (p.degraded && !p.degraded.length) delete p.degraded; }

  cdp.close();
  try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* 已退出 */ }
  children.delete(chrome);
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* 临时目录残留不影响结果 */ }
  if (staticSrv) staticSrv.close();
  bye(0);
}

const hardStop = setTimeout(() => { degrade('总预算', `超过 ${BUDGET / 1000} 秒，已强制结束，已完成的页面照常保留`); bye(0); }, BUDGET + 4000);
hardStop.unref();
main().catch((e) => { degrade('前端取证', String(e && e.message || e).slice(0, 200)); bye(0); });
