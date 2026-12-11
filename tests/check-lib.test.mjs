import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { PLUGIN } from './helpers.mjs';

const SERVER = `const http = require('node:http');
const port = Number(process.env.PORT || 3000);
http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true })); return; }
  if (req.url === '/page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<html><body><h1 id="t">你好</h1></body></html>'); return; }
  if (req.url === '/slow') return;
  if (req.method === 'POST' && req.url === '/echo') {
    let b = '';
    req.on('data', c => { b += c; });
    req.on('end', () => { res.writeHead(201, { 'content-type': 'application/json' }); res.end(JSON.stringify({ got: JSON.parse(b), ct: req.headers['content-type'] })); });
    return;
  }
  res.writeHead(404); res.end('not found');
}).listen(port);
`;

function project() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-lib-'));
  fs.writeFileSync(path.join(d, 'package.json'), '{}\n');
  fs.writeFileSync(path.join(d, 'server.js'), SERVER);
  fs.mkdirSync(path.join(d, '.cc-code/test/check/T'), { recursive: true });
  fs.copyFileSync(path.join(PLUGIN, 'templates/check-lib.mjs'), path.join(d, '.cc-code/test/check/check-lib.mjs'));
  return d;
}

function script(d, name, body) {
  const f = path.join(d, '.cc-code/test/check/T', name);
  fs.writeFileSync(f, `import { BASE, WAIT, api, page, freshApp, expect, run } from '../check-lib.mjs';\n${body}\n`);
  return f;
}

function exec(d, file, env = {}) {
  const start = Date.now();
  const r = spawnSync('node', [file], { cwd: d, encoding: 'utf8', env: { ...process.env, CC_CHECK_TIMEOUT: '110', ...env }, timeout: 120000 });
  const lines = (r.stdout || '').trim().split('\n');
  return { code: r.status, last: lines[lines.length - 1], out: `${r.stdout}${r.stderr}`, ms: Date.now() - start };
}

function freePort() {
  return new Promise(resolve => {
    const s = net.createServer();
    s.listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

async function startServer(d) {
  const port = await freePort();
  const p = spawn('node', ['server.js'], { cwd: d, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) {
    try { await fetch(`${base}/health`); return { base, stop: () => p.kill('SIGKILL') }; } catch { await new Promise(r => setTimeout(r, 50)); }
  }
  p.kill('SIGKILL');
  throw new Error('server not up');
}

const tag = name => `cc-lib-${name}-${process.pid}-${Date.now() % 100000}`;
const alive = t => spawnSync('pgrep', ['-f', t], { encoding: 'utf8' }).stdout.trim();
const reap = t => { if (alive(t)) spawnSync('pkill', ['-KILL', '-f', t]); };

test('check-lib 零注释，导出约定的 7 个名字', async () => {
  const src = fs.readFileSync(path.join(PLUGIN, 'templates/check-lib.mjs'), 'utf8');
  assert.doesNotMatch(src, /^\s*\/\//m);
  assert.doesNotMatch(src, /\/\*/);
  const m = await import(path.join(PLUGIN, 'templates/check-lib.mjs'));
  assert.deepEqual(Object.keys(m).sort(), ['BASE', 'WAIT', 'api', 'expect', 'freshApp', 'page', 'run']);
  assert.equal(m.WAIT, 10000);
});

test('WAIT 取 CC_WAIT_MS（合法正整数才用），否则 10000', () => {
  const lib = path.join(PLUGIN, 'templates/check-lib.mjs');
  const wait = env => spawnSync('node', ['--input-type=module', '-e', `const m = await import(${JSON.stringify(lib)}); console.log(m.WAIT);`], { encoding: 'utf8', env: { ...process.env, ...env } }).stdout.trim();
  assert.equal(wait({ CC_WAIT_MS: '25000' }), '25000');
  for (const v of ['', 'abc', '0', '-5', '1.5', '10s']) assert.equal(wait({ CC_WAIT_MS: v }), '10000', v);
});

test('api + expect + run：通过打印「通过」退出 0；JSON 请求与响应自动处理', async () => {
  const d = project();
  const s = await startServer(d);
  try {
    const f = script(d, 'A-T-1.mjs', `run(async () => {
  const h = await api('GET', '/health');
  expect(h.status === 200 && h.body.ok === true, '200 ok', h.status);
  expect(h.headers['content-type'] === 'application/json', 'json', h.headers['content-type']);
  const e = await api('post', '/echo', { a: 1 });
  expect(e.status === 201 && e.body.got.a === 1 && e.body.ct === 'application/json', '回显', e.body);
  const n = await api('GET', '/nope');
  expect(n.body === 'not found', 'not found', n.body);
  expect(BASE === process.env.CC_BASE_URL, 'BASE 取环境变量', BASE);
});`);
    const r = exec(d, f, { CC_BASE_URL: s.base });
    assert.equal(r.code, 0, r.out);
    assert.equal(r.last, '通过');
  } finally { s.stop(); }
});

test('run：expect 失败打印「期望 …，实际 …」退出 1；其它异常打印「期望 操作成功，实际 …」', async () => {
  const d = project();
  const s = await startServer(d);
  try {
    let f = script(d, 'A-T-2.mjs', `run(async () => {
  const r = await api('GET', '/nope');
  expect(r.status === 200, 200, r.status);
});`);
    let r = exec(d, f, { CC_BASE_URL: s.base });
    assert.equal(r.code, 1);
    assert.equal(r.last, '期望 200，实际 404');
    f = script(d, 'A-T-3.mjs', `run(async () => { throw new Error('坏了\\n第二行'); });`);
    r = exec(d, f, { CC_BASE_URL: s.base });
    assert.equal(r.code, 1);
    assert.equal(r.last, '期望 操作成功，实际 坏了');
    f = script(d, 'A-T-4.mjs', `run(async () => { await api('GET', '/health'); });`);
    r = exec(d, f, { CC_BASE_URL: 'http://127.0.0.1:1' });
    assert.equal(r.code, 1);
    assert.match(r.last, /^期望 操作成功，实际 /);
  } finally { s.stop(); }
});

test('freshApp：空闲端口起全新实例，结束后整个进程组被清掉', () => {
  const d = project();
  const t = tag('fresh');
  const f = script(d, 'A-T-5.mjs', `run(async () => {
  const a = await freshApp();
  const b = await freshApp();
  expect(a.base !== b.base && a.base !== BASE, '两个不同的新地址', a.base + ' ' + b.base);
  const r = await api('GET', '/health', null, { base: a.base });
  expect(r.status === 200, 200, r.status);
});`);
  try {
    const r = exec(d, f, { CC_START_CMD: `node server.js ${t}` });
    assert.equal(r.code, 0, r.out);
    assert.equal(r.last, '通过');
    assert.equal(alive(t), '');
  } finally { reap(t); }
});

test('freshApp：可指定端口与环境变量（null = 不设）；端口被占直接失败', async () => {
  const d = project();
  const tg = tag('freshenv');
  const port = await freePort();
  const f = script(d, 'A-T-9.mjs', `run(async () => {
  const a = await freshApp({ env: { PORT: '${port}', CC_X: null } });
  expect(a.base === 'http://localhost:${port}', '指定端口', a.base);
  const r = await api('GET', '/health', null, { base: a.base });
  expect(r.status === 200, 200, r.status);
  let msg = '';
  try { await freshApp({ port: ${port} }); } catch (e) { msg = e.message; }
  expect(/已被占用/.test(msg), '端口被占失败', msg);
});`);
  try {
    const r = exec(d, f, { CC_START_CMD: `node server.js ${tg}`, CC_X: '1' });
    assert.equal(r.code, 0, r.out);
    assert.equal(alive(tg), '');
  } finally { reap(tg); }
});

test('freshApp：启动命令直接退出 → 失败而不是干等', () => {
  const d = project();
  const f = script(d, 'A-T-6.mjs', `run(async () => { await freshApp(); });`);
  const r = exec(d, f, { CC_START_CMD: 'echo 端口被占用 >&2; exit 3' });
  assert.equal(r.code, 1);
  assert.match(r.last, /^期望 新实例启动成功，实际 启动命令退出：端口被占用/);
  assert.ok(r.ms < 8000, `${r.ms}ms`);
});

test('run：自身总超时 = CC_CHECK_TIMEOUT - 5 秒，到时判失败并清理新实例', () => {
  const d = project();
  const t = tag('timeout');
  const f = script(d, 'A-T-7.mjs', `run(async () => {
  const a = await freshApp();
  await api('GET', '/slow', null, { base: a.base });
});`);
  try {
    const r = exec(d, f, { CC_CHECK_TIMEOUT: '7', CC_START_CMD: `node server.js ${t}` });
    assert.equal(r.code, 1);
    assert.equal(r.last, '期望 2 秒内完成，实际 超时');
    assert.ok(r.ms < 7000, `${r.ms}ms`);
    assert.equal(alive(t), '');
  } finally { reap(t); }
});

test('被看门狗 SIGTERM 杀掉时也清掉新实例', async () => {
  const d = project();
  const t = tag('term');
  const f = script(d, 'A-T-8.mjs', `run(async () => {
  await freshApp();
  console.log('READY');
  await new Promise(() => setInterval(() => {}, 1000));
});`);
  try {
    const p = spawn('node', [f], { cwd: d, env: { ...process.env, CC_START_CMD: `node server.js ${t}` } });
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('no READY')), 15000);
      p.stdout.on('data', c => { if (String(c).includes('READY')) { clearTimeout(to); resolve(); } });
    });
    assert.notEqual(alive(t), '');
    p.kill('SIGTERM');
    const code = await new Promise(r => p.on('close', r));
    assert.equal(code, 1);
    assert.equal(alive(t), '');
  } finally { reap(t); }
});

function findPlaywright() {
  const cands = [];
  if (process.env.CC_TEST_NODE_MODULES) cands.push(process.env.CC_TEST_NODE_MODULES);
  try { cands.push(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()); } catch {}
  const npx = path.join(os.homedir(), '.npm/_npx');
  if (fs.existsSync(npx)) for (const h of fs.readdirSync(npx)) cands.push(path.join(npx, h, 'node_modules'));
  return cands.find(c => fs.existsSync(path.join(c, 'playwright')) || fs.existsSync(path.join(c, 'playwright-core'))) || null;
}

const CHROME = fs.existsSync('/Applications/Google Chrome.app');
const PW = CHROME ? findPlaywright() : null;

test('page：系统 Chrome 打开页面，浏览器由 run 关闭', { skip: !CHROME ? '本机没有系统 Chrome' : !PW ? '找不到 playwright 包' : false }, async () => {
  const d = project();
  fs.symlinkSync(PW, path.join(d, 'node_modules'));
  const s = await startServer(d);
  try {
    const f = script(d, 'A-T-9.mjs', `run(async () => {
  const p = await page('/page');
  const t = await p.textContent('#t');
  expect(t === '你好', '你好', t);
  const q = await page('/page');
  await q.click('#missing', { timeout: 500 });
});`);
    const r = exec(d, f, { CC_BASE_URL: s.base, CC_BROWSER_CHANNEL: 'chrome', PLAYWRIGHT_SKIP_BROWSER_GC: '1' });
    assert.equal(r.code, 1, r.out);
    assert.match(r.last, /^期望 操作成功，实际 .*Timeout 500ms/);
    const ok = script(d, 'A-T-10.mjs', `run(async () => {
  const p = await page('/page');
  expect((await p.textContent('#t')) === '你好', '你好', 'x');
});`);
    const r2 = exec(d, ok, { CC_BASE_URL: s.base, CC_BROWSER_CHANNEL: 'chrome', PLAYWRIGHT_SKIP_BROWSER_GC: '1' });
    assert.equal(r2.code, 0, r2.out);
    assert.equal(r2.last, '通过');
  } finally { s.stop(); }
});
