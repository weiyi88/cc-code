#!/usr/bin/env bash
set -u
export PLAYWRIGHT_SKIP_BROWSER_GC=1
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../../../.." && pwd)"
LIST="$DIR/covers.list"
cd "$ROOT" || exit 2
[ -f "$LIST" ] || { echo "TOTAL=0 FAILED=0"; exit 0; }
exec node --input-type=module - "$DIR" "$ROOT" "$LIST" <<'NODE'
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const dir = process.argv[2];
const root = process.argv[3];
const listFile = process.argv[4];

function parseLimit(raw) {
  if (typeof raw !== 'string' || !/^[0-9]+$/.test(raw)) return 60;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 60;
}

function parseParallel(raw) {
  if (typeof raw !== 'string' || !/^[0-9]+$/.test(raw)) return 1;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 2 || n > 16) return 1;
  return n;
}

const limitSec = parseLimit(process.env.CC_CHECK_TIMEOUT);
const parallel = parseParallel(process.env.CC_CHECK_PARALLELISM);
const moduleBase = path.basename(dir);
const moduleName = moduleBase && moduleBase !== '.' && moduleBase !== '..' && /^[A-Za-z0-9._-]+$/.test(moduleBase)
  ? moduleBase
  : crypto.createHash('sha256').update(moduleBase || 'module').digest('hex').slice(0, 16);
const histDir = path.join(root, '.cc-code', '.runtime', 'check-times');
const histFile = path.join(histDir, moduleName + '.json');
let workRoot = '';
let abortSignal = '';
const activeChildren = new Set();

const keyOf = script => crypto.createHash('sha256').update(script).digest('hex');

function loadHistory() {
  const hist = Object.create(null);
  let raw;
  try { raw = fs.readFileSync(histFile, 'utf8'); } catch { return hist; }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return hist; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return hist;
  for (const k of Object.keys(parsed)) {
    const v = parsed[k];
    if (/^[a-f0-9]{16,64}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) hist[k] = v;
  }
  return hist;
}

function saveHistory(measured) {
  if (!measured.size) return;
  const obj = {};
  for (const [script, ms] of measured) {
    obj[keyOf(script)] = Math.max(0, Math.round(ms));
  }
  let tmp = '';
  try {
    fs.mkdirSync(histDir, { recursive: true });
    tmp = path.join(histDir, '.' + moduleName + '.' + process.pid + '.' + crypto.randomBytes(6).toString('hex') + '.tmp');
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, histFile);
  } catch {
    if (tmp) { try { fs.unlinkSync(tmp); } catch {} }
  }
}

function isIsolated(script) {
  let fd = -1;
  try {
    fd = fs.openSync(path.resolve(root, script), 'r');
    const buf = Buffer.alloc(4096);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const first = buf.subarray(0, n).toString('utf8').split('\n', 1)[0].replace(/\r$/, '');
    return first === 'export const isolated = true;' || first === 'export const isolated = true';
  } catch {
    return false;
  } finally {
    if (fd >= 0) { try { fs.closeSync(fd); } catch {} }
  }
}

function readEntries() {
  const text = fs.readFileSync(listFile, 'utf8');
  const entries = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    const parts = line.split('\t');
    const id = parts[0];
    if (!id) continue;
    const script = parts.length > 2 ? parts.slice(2).join('\t') : '';
    let exists = false;
    let isolated = false;
    if (script) {
      try { exists = fs.statSync(path.resolve(root, script)).isFile(); } catch {}
      if (exists) isolated = isIsolated(script);
    }
    entries.push({ index: entries.length, id, script, missing: !exists, isolated });
  }
  return entries;
}

function commandFor(script) {
  if (script.endsWith('.mjs') || script.endsWith('.js') || script.endsWith('.cjs')) return ['node', [script]];
  if (script.endsWith('.ts')) return ['npx', ['--no-install', 'tsx', script]];
  if (script.endsWith('.py')) return ['python3', [script]];
  if (script.endsWith('.sh')) return ['bash', [script]];
  return null;
}

function lastLine(text) {
  if (!text) return '';
  let t = text;
  if (t.endsWith('\n')) t = t.slice(0, -1);
  const i = t.lastIndexOf('\n');
  return i >= 0 ? t.slice(i + 1) : t;
}

function killGroup(pid, sig) {
  try { process.kill(-pid, sig); } catch {}
}

function groupAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function ensureGroupDead(pid, graceMs) {
  if (!groupAlive(pid)) return;
  killGroup(pid, 'SIGTERM');
  const deadline = Date.now() + graceMs;
  while (Date.now() < deadline) {
    if (!groupAlive(pid)) return;
    await sleep(50);
  }
  killGroup(pid, 'SIGKILL');
  const end = Date.now() + 500;
  while (Date.now() < end) {
    if (!groupAlive(pid)) return;
    await sleep(50);
  }
}

function runOnce(entry) {
  const started = Date.now();
  const spec = commandFor(entry.script);
  if (!spec) return Promise.resolve({ ok: false, reason: '不认识的脚本类型：' + entry.script, elapsed: 0 });
  const attemptDir = fs.mkdtempSync(path.join(workRoot, 't-'));
  const outFile = path.join(attemptDir, 'out.log');
  let fd;
  try {
    fd = fs.openSync(outFile, 'w');
  } catch (err) {
    try { fs.rmSync(attemptDir, { recursive: true, force: true }); } catch {}
    return Promise.resolve({ ok: false, reason: '无法创建输出文件：' + err.message, elapsed: Date.now() - started });
  }
  let env = process.env;
  if (parallel > 1) {
    const tmpDir = path.join(attemptDir, 'tmp');
    fs.mkdirSync(tmpDir);
    env = { ...process.env, TMPDIR: tmpDir, TMP: tmpDir, TEMP: tmpDir };
  }
  let child;
  try {
    child = spawn(spec[0], spec[1], { cwd: root, detached: true, stdio: ['ignore', fd, fd], env });
  } catch (err) {
    try { fs.closeSync(fd); } catch {}
    try { fs.rmSync(attemptDir, { recursive: true, force: true }); } catch {}
    return Promise.resolve({ ok: false, reason: '无法启动：' + err.message, elapsed: Date.now() - started });
  }
  try { fs.closeSync(fd); } catch {}
  activeChildren.add(child);
  return new Promise(resolve => {
    let done = false;
    let timedOut = false;
    let spawnError = null;
    let exitCode = null;
    let exitSignal = null;
    let timer = null;
    let killTimer = null;
    const pid = child.pid;
    const finalize = async () => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      activeChildren.delete(child);
      if (killTimer) { clearTimeout(killTimer); killTimer = null; }
      if (timedOut && pid) await ensureGroupDead(pid, 2000);
      let content = '';
      try { content = fs.readFileSync(outFile, 'utf8'); } catch {}
      try { fs.rmSync(attemptDir, { recursive: true, force: true }); } catch {}
      const elapsed = Date.now() - started;
      if (timedOut) { resolve({ ok: false, reason: '超时（>' + limitSec + ' 秒）', elapsed }); return; }
      if (spawnError) { resolve({ ok: false, reason: '无法启动：' + spawnError.message, elapsed }); return; }
      if (exitCode === 0 && !exitSignal) { resolve({ ok: true, reason: '', elapsed }); return; }
      resolve({ ok: false, reason: lastLine(content), elapsed });
    };
    child.on('error', err => {
      spawnError = err;
      if (!pid) {
        child.removeAllListeners('close');
        finalize();
      }
    });
    child.on('close', (code, signal) => {
      exitCode = code;
      exitSignal = signal;
      finalize();
    });
    if (pid) {
      timer = setTimeout(() => {
        if (done) return;
        timedOut = true;
        killGroup(pid, 'SIGTERM');
        killTimer = setTimeout(() => killGroup(pid, 'SIGKILL'), 2000);
      }, Math.min(Math.max(1, limitSec) * 1000, 2147483647));
    }
  });
}

async function runCase(entry) {
  let firstReason = '';
  let elapsedTotal = 0;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const r = await runOnce(entry);
    elapsedTotal += r.elapsed;
    if (r.ok) {
      if (attempt === 1) return { state: 'pass', elapsed: elapsedTotal };
      return { state: 'flaky', first: firstReason, elapsed: elapsedTotal };
    }
    if (attempt === 1) firstReason = r.reason;
    if (attempt === 2) return { state: 'fail', reason: r.reason, elapsed: elapsedTotal };
  }
  return { state: 'fail', reason: '未知错误', elapsed: elapsedTotal };
}

function onSignal(name) {
  if (abortSignal) return;
  abortSignal = name;
  for (const child of activeChildren) {
    if (child && child.pid) killGroup(child.pid, 'SIGTERM');
  }
  setTimeout(() => {
    for (const child of activeChildren) {
      if (child && child.pid) killGroup(child.pid, 'SIGKILL');
    }
    if (workRoot) { try { fs.rmSync(workRoot, { recursive: true, force: true }); } catch {} }
    process.exit(name === 'SIGINT' ? 130 : name === 'SIGTERM' ? 143 : 129);
  }, 1500);
}

async function main() {
  process.on('SIGINT', () => onSignal('SIGINT'));
  process.on('SIGTERM', () => onSignal('SIGTERM'));
  process.on('SIGHUP', () => onSignal('SIGHUP'));
  const entries = readEntries();
  const history = loadHistory();
  const results = new Array(entries.length);
  const runnable = [];
  let failed = 0;
  for (const e of entries) {
    if (e.missing) {
      results[e.index] = { state: 'fail', reason: '脚本不存在：' + e.script };
      failed++;
    } else {
      runnable.push(e);
    }
  }
  const measured = new Map();
  if (runnable.length) {
    workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-check-'));
    try {
      const runPool = async (schedule, count) => {
        let cursor = 0;
        const worker = async () => {
          for (;;) {
            if (abortSignal) return;
            const i = cursor;
            cursor++;
            if (i >= schedule.length) return;
            const entry = schedule[i];
            const out = await runCase(entry);
            results[entry.index] = out;
            if (out.state === 'fail') failed++;
            measured.set(entry.script, out.elapsed);
          }
        };
        const n = Math.min(count, schedule.length);
        await Promise.all(Array.from({ length: n }, () => worker()));
      };
      if (parallel > 1) {
        const isolated = runnable
          .filter(e => e.isolated)
          .sort((a, b) => {
            const da = history[keyOf(a.script)] || 0;
            const db = history[keyOf(b.script)] || 0;
            return db !== da ? db - da : a.index - b.index;
          });
        const exclusive = runnable.filter(e => !e.isolated);
        if (isolated.length) await runPool(isolated, parallel);
        if (!abortSignal && exclusive.length) await runPool(exclusive, 1);
      } else {
        await runPool(runnable.slice(), 1);
      }
    } finally {
      try { fs.rmSync(workRoot, { recursive: true, force: true }); } catch {}
      workRoot = '';
    }
  }
  if (abortSignal) return 1;
  saveHistory(measured);
  let text = '';
  for (let i = 0; i < entries.length; i++) {
    const r = results[i];
    if (!r) continue;
    if (r.state === 'flaky') text += 'FLAKY ' + entries[i].id + ' 第一次失败、重试通过：' + r.first + '\n';
    else if (r.state === 'fail') text += 'FAIL ' + entries[i].id + ' ' + r.reason + '\n';
  }
  text += 'TOTAL=' + entries.length + ' FAILED=' + failed + '\n';
  process.stdout.write(text);
  return failed === 0 ? 0 : 1;
}

main().then(code => {
  process.exitCode = code;
}).catch(err => {
  process.stderr.write(String(err && err.stack || err) + '\n');
  process.exitCode = 2;
});
NODE
