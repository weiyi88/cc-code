#!/usr/bin/env node
// 隐藏验收执行器：node bench/hidden/run-hidden.mjs <项目目录> <用例文件>
// 启动被测应用（PORT=空闲端口；启动命令取 .cc-code/prd/_index.md「项目命令」的「启动」行，缺省 npm start），
// 逐条跑用例文件导出的 cases（每条独立浏览器 context、20 秒超时），stdout 逐条 PASS/FAIL，最后一行 JSON 汇总。
// playwright 先从项目 node_modules 解析，再找 BENCH_PLAYWRIGHT（已安装 playwright 的目录）；浏览器用系统 Chrome，
// ⛔ playwright install。
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const CASE_TIMEOUT = 20000;
const START_TIMEOUT = 60000;
const PAGE_TIMEOUT = 6000;

const [projArg, caseArg] = process.argv.slice(2);
if (!projArg || !caseArg) {
  console.error('用法: node bench/hidden/run-hidden.mjs <项目目录> <用例文件>');
  process.exit(2);
}
const proj = path.resolve(projArg);
const caseFile = path.resolve(caseArg);

const oneLine = s => {
  const t = String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '').replace(/\s*\n\s*/g, ' ').trim();
  return t.length > 300 ? `${t.slice(0, 300)}…` : t;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function startCommand() {
  const f = path.join(proj, '.cc-code', 'prd', '_index.md');
  if (!fs.existsSync(f)) return 'npm start';
  let inSection = false;
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (/^#{1,6}\s/.test(line)) {
      inSection = line.includes('项目命令');
      continue;
    }
    if (!inSection || !line.trim().startsWith('|')) continue;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
    if (cells[0] !== '启动') continue;
    const cmd = (cells[1] || '').replace(/^`+|`+$/g, '').trim();
    if (cmd && cmd !== '-' && cmd !== '无') return cmd;
  }
  return 'npm start';
}

function needsInstall() {
  if (fs.existsSync(path.join(proj, 'node_modules'))) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(proj, 'package.json'), 'utf8'));
    return Object.keys(pkg.dependencies || {}).length + Object.keys(pkg.devDependencies || {}).length > 0;
  } catch {
    return false;
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

let app = null;
let appExited = false;
function stopApp() {
  if (!app || appExited) return;
  try {
    process.kill(-app.pid, 'SIGTERM');
  } catch {}
}
async function stopAppAndWait() {
  if (!app || appExited) return;
  stopApp();
  for (let i = 0; i < 30 && !appExited; i++) await sleep(100);
  if (!appExited) {
    try {
      process.kill(-app.pid, 'SIGKILL');
    } catch {}
  }
}
process.on('exit', () => {
  if (app && !appExited) {
    try {
      process.kill(-app.pid, 'SIGKILL');
    } catch {}
  }
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));

async function reachable(base) {
  try {
    await fetch(`${base}/`, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

async function waitUp(port) {
  const deadline = Date.now() + START_TIMEOUT;
  while (Date.now() < deadline && !appExited) {
    for (const host of ['127.0.0.1', 'localhost']) {
      const base = `http://${host}:${port}`;
      if (await reachable(base)) return base;
    }
    await sleep(300);
  }
  return null;
}

function tail(file, n = 3) {
  try {
    return fs.readFileSync(file, 'utf8').trim().split('\n').slice(-n).join(' | ');
  } catch {
    return '';
  }
}

async function importFrom(file) {
  return import(pathToFileURL(file).href);
}

function playwrightRoots() {
  const roots = [proj];
  const env = process.env.BENCH_PLAYWRIGHT;
  if (env) roots.push(path.resolve(env));
  return roots;
}

async function loadChromium() {
  const tried = [];
  for (const root of playwrightRoots()) {
    for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
      let file = null;
      const own = path.join(root, 'package.json');
      try {
        const pkg = JSON.parse(fs.readFileSync(own, 'utf8'));
        if (pkg.name === name) file = createRequire(own).resolve(root);
      } catch {}
      if (!file) {
        try {
          file = createRequire(path.join(root, 'noop.js')).resolve(name);
        } catch {
          continue;
        }
      }
      try {
        const m = await importFrom(file);
        const chromium = m.chromium || (m.default && m.default.chromium);
        if (chromium) return chromium;
      } catch (e) {
        tried.push(`${file}: ${oneLine(e.message)}`);
      }
    }
  }
  throw new Error(`找不到 playwright（项目 node_modules 与 BENCH_PLAYWRIGHT 都没有）${tried.length ? `：${tried.join('; ')}` : ''}`);
}

let browserPromise = null;
function browser() {
  if (!browserPromise) {
    browserPromise = (async () => {
      const chromium = await loadChromium();
      return chromium.launch({ channel: process.env.BENCH_BROWSER_CHANNEL || 'chrome' });
    })();
    browserPromise.catch(() => {});
  }
  return browserPromise;
}

function print(line) {
  process.stdout.write(`${line}\n`);
}

async function main() {
  const mod = await importFrom(caseFile);
  const cases = mod.cases || (mod.default && mod.default.cases) || [];
  if (!Array.isArray(cases) || cases.length === 0) throw new Error(`用例文件没有导出 cases：${caseFile}`);

  const failed = [];
  let passed = 0;
  const finish = () => {
    print(JSON.stringify({ total: cases.length, passed, failed }));
  };

  if (needsInstall()) {
    spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: proj, stdio: ['ignore', 'ignore', 'ignore'], timeout: 600000 });
  }

  const port = await freePort();
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bench-hidden-')), 'app.log');
  const fd = fs.openSync(log, 'a');
  const cmd = startCommand();
  app = spawn('bash', ['-c', cmd], {
    cwd: proj,
    detached: true,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', fd, fd],
  });
  app.on('exit', () => {
    appExited = true;
  });
  app.on('error', () => {
    appExited = true;
  });
  fs.closeSync(fd);

  const base = await waitUp(port);
  if (!base) {
    const why = oneLine(`应用没有启动（${cmd}，PORT=${port}${appExited ? '，进程已退出' : '，60 秒内不可访问'}）${tail(log) ? `：${tail(log)}` : ''}`);
    for (const c of cases) {
      failed.push(c.id);
      print(`FAIL ${c.id} ${why}`);
    }
    await stopAppAndWait();
    finish();
    return 1;
  }

  async function api(method, p, body) {
    const headers = {};
    let payload;
    if (body !== undefined) {
      payload = typeof body === 'string' ? body : JSON.stringify(body);
      headers['content-type'] = 'application/json';
    }
    const res = await fetch(`${base}${p}`, { method: method.toUpperCase(), headers, body: payload, signal: AbortSignal.timeout(8000) });
    const text = await res.text();
    let parsed = text;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {}
    } else {
      parsed = null;
    }
    return { status: res.status, body: parsed };
  }

  for (const c of cases) {
    const contexts = [];
    const page = async (p = '/') => {
      const b = await browser();
      const ctx = await b.newContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.setDefaultTimeout(PAGE_TIMEOUT);
      pg.setDefaultNavigationTimeout(15000);
      await pg.goto(`${base}${p}`, { waitUntil: 'load' });
      return pg;
    };
    let timer;
    try {
      await Promise.race([
        Promise.resolve().then(() => c.run({ base, api, page })),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`超时（${CASE_TIMEOUT / 1000} 秒）`)), CASE_TIMEOUT);
        }),
      ]);
      passed++;
      print(`PASS ${c.id}`);
    } catch (e) {
      failed.push(c.id);
      print(`FAIL ${c.id} ${oneLine((e && e.message) || e)}`);
    } finally {
      clearTimeout(timer);
      await Promise.all(contexts.map(ctx => ctx.close().catch(() => {})));
    }
  }

  if (browserPromise) {
    try {
      await (await browserPromise).close();
    } catch {}
  }
  await stopAppAndWait();
  finish();
  return failed.length ? 1 : 0;
}

main().then(
  code => process.exit(code),
  async e => {
    console.error(oneLine((e && e.stack) || e));
    await stopAppAndWait();
    process.exit(2);
  },
);
