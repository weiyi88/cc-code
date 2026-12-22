import { spawn } from 'node:child_process';
import net from 'node:net';

export const BASE = process.env.CC_BASE_URL || 'http://localhost:3000';
export const WAIT = /^\d+$/.test(process.env.CC_WAIT_MS || '') && Number(process.env.CC_WAIT_MS) > 0 ? Number(process.env.CC_WAIT_MS) : 10000;

class CheckError extends Error {}
class AssertionFailure extends CheckError {}

const apps = [];
let browser = null;

function show(v) {
  if (typeof v === 'string') return v;
  if (v === undefined) return 'undefined';
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function oneLine(s) {
  const t = String(s).replace(/\s*\n\s*/g, ' ').trim();
  return t.length > 300 ? `${t.slice(0, 300)}…` : t;
}

function url(path, base) {
  if (/^https?:\/\//.test(path)) return path;
  const b = (base || BASE).replace(/\/+$/, '');
  return `${b}${path.startsWith('/') ? '' : '/'}${path}`;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

export function expect(cond, want, got) {
  if (!cond) throw new AssertionFailure(oneLine(`期望 ${show(want)}，实际 ${show(got)}`));
}

export async function api(method, path, body, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  let payload;
  if (body !== undefined && body !== null) {
    if (typeof body === 'string' || body instanceof Uint8Array || body instanceof URLSearchParams || (typeof FormData !== 'undefined' && body instanceof FormData)) {
      payload = body;
    } else {
      payload = JSON.stringify(body);
      if (!Object.keys(headers).some(k => k.toLowerCase() === 'content-type')) headers['content-type'] = 'application/json';
    }
  }
  const res = await fetch(url(path, opts.base), { method: method.toUpperCase(), headers, body: payload, redirect: opts.redirect || 'follow', signal: AbortSignal.timeout(WAIT) });
  const text = await res.text();
  let parsed = text;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, body: parsed, headers: Object.fromEntries(res.headers) };
}

async function loadChromium() {
  for (const name of ['playwright', '@playwright/test', 'playwright-core']) {
    try {
      const m = await import(name);
      const chromium = m.chromium || (m.default && m.default.chromium);
      if (chromium) return chromium;
    } catch {}
  }
  throw new CheckError('期望 项目已安装 playwright，实际 找不到 playwright');
}

export async function page(path = '/', opts = {}) {
  if (!browser) {
    const chromium = await loadChromium();
    browser = await chromium.launch({ channel: process.env.CC_BROWSER_CHANNEL || undefined });
  }
  const p = await browser.newPage(opts.viewport ? { viewport: opts.viewport } : {});
  p.setDefaultTimeout(WAIT);
  p.setDefaultNavigationTimeout(WAIT);
  await p.goto(url(path, opts.base));
  return p;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function reachable(base) {
  try {
    await fetch(base, { signal: AbortSignal.timeout(1000), redirect: 'manual' });
    return true;
  } catch {
    return false;
  }
}

function killGroup(pid, sig) {
  try {
    process.kill(-pid, sig);
  } catch {}
}

export async function freshApp(opts = {}) {
  const extra = opts.env || {};
  const port = Number(opts.port || extra.PORT) || await freePort();
  const base = `http://localhost:${port}`;
  if (await reachable(base)) throw new CheckError(`期望 端口 ${port} 空闲以启动新实例，实际 已被占用`);
  const env = { ...process.env, PORT: String(port), ...extra };
  for (const k of Object.keys(env)) if (env[k] === null || env[k] === undefined) delete env[k];
  const cmd = process.env.CC_START_CMD || 'npm start';
  const child = spawn(cmd, { shell: true, detached: true, cwd: process.env.CC_APP_DIR || process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] });
  const app = { pid: child.pid, exited: false, tail: '' };
  apps.push(app);
  const keep = chunk => {
    const lines = `${app.tail}${chunk}`.split('\n').filter(l => l.trim());
    app.tail = lines.slice(-1).join('');
  };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  child.on('exit', () => {
    app.exited = true;
  });
  child.on('error', () => {
    app.exited = true;
  });
  const end = Date.now() + WAIT;
  while (Date.now() < end) {
    if (app.exited) throw new CheckError(oneLine(`期望 新实例启动成功，实际 启动命令退出：${app.tail || cmd}`));
    if (await reachable(base)) return { base };
    await sleep(200);
  }
  throw new CheckError(`期望 新实例 ${WAIT / 1000} 秒内可访问，实际 不可访问`);
}

function killAllSync() {
  for (const a of apps) killGroup(a.pid, 'SIGKILL');
}

async function cleanup() {
  const b = browser;
  browser = null;
  if (b) await Promise.race([b.close().catch(() => {}), sleep(3000)]);
  for (const a of apps) killGroup(a.pid, 'SIGTERM');
  const end = Date.now() + 2000;
  while (apps.some(a => !a.exited) && Date.now() < end) await sleep(50);
  killAllSync();
  apps.length = 0;
}

process.on('exit', killAllSync);
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  process.on(sig, () => {
    killAllSync();
    process.exit(1);
  });
}

export async function run(fn) {
  const total = Number.parseInt(process.env.CC_CHECK_TIMEOUT, 10);
  const secs = Math.max(1, (total > 0 ? total : 60) - 5);
  let timer;
  let fail;
  const failed = new Promise((_, reject) => {
    fail = reject;
    timer = setTimeout(() => reject(new CheckError(`期望 ${secs} 秒内完成，实际 超时`)), secs * 1000);
  });
  failed.catch(() => {});
  const onAsync = e => fail(e);
  process.on('unhandledRejection', onAsync);
  process.on('uncaughtException', onAsync);
  let code = 0;
  let line = '通过';
  try {
    await Promise.race([Promise.resolve().then(fn), failed]);
  } catch (e) {
    code = process.env.CC_VERIFY_RED === '1' && e instanceof AssertionFailure ? 42 : 1;
    line = e instanceof CheckError ? e.message : oneLine(`期望 操作成功，实际 ${String((e && e.message) || e).split('\n')[0]}`);
  }
  clearTimeout(timer);
  await cleanup();
  console.log(line);
  process.exit(code);
}
