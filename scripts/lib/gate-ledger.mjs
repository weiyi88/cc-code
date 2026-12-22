import fs from 'node:fs';
import path from 'node:path';

const LOCK_WAIT_MS = 25;
const LOCK_TRIES = 240;
const LOCK_STALE_MS = 60000;

function runtimeDirOf(runtimeDir) {
  return runtimeDir;
}

function ledgerPath(runtimeDir) {
  return path.join(runtimeDirOf(runtimeDir), 'gate-failures.json');
}

function lockPath(runtimeDir) {
  return `${ledgerPath(runtimeDir)}.lock`;
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function withLock(runtimeDir, fn) {
  fs.mkdirSync(runtimeDir, { recursive: true });
  const lp = lockPath(runtimeDir);
  let locked = false;
  for (let i = 0; i < LOCK_TRIES; i++) {
    try {
      fs.mkdirSync(lp);
      locked = true;
      break;
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
      try {
        const st = fs.statSync(lp);
        if (Date.now() - st.mtimeMs > LOCK_STALE_MS) fs.rmSync(lp, { recursive: true, force: true });
      } catch {}
      sleepSync(LOCK_WAIT_MS);
    }
  }
  if (!locked) throw new Error('gate ledger busy');
  try {
    return fn();
  } finally {
    fs.rmSync(lp, { recursive: true, force: true });
  }
}

export function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

export function taskKey(state) {
  const s = state && typeof state === 'object' ? state : {};
  const taskId = typeof s.taskId === 'string' ? s.taskId.trim() : '';
  if (taskId) return `task:${taskId}`;
  const plan = typeof s.plan === 'string' ? s.plan.trim() : '';
  if (plan) return `plan:${plan}`;
  return 'default';
}

export function readState(runtimeDir) {
  const state = readJson(path.join(runtimeDir, 'state.json'));
  return state && typeof state === 'object' && !Array.isArray(state) ? state : {};
}

export function readLedger(runtimeDir) {
  const file = ledgerPath(runtimeDir);
  if (!fs.existsSync(file)) return { version: 1, tasks: {} };
  const raw = readJson(file);
  if (!raw?.tasks || typeof raw.tasks !== 'object' || Array.isArray(raw.tasks)) throw new Error('任务失败账本损坏，需人工核对');
  return { version: 1, tasks: raw.tasks };
}

function normalizeEntry(raw) {
  const e = raw && typeof raw === 'object' ? raw : {};
  const num = v => (Number.isInteger(v) && v >= 0 ? v : 0);
  return {
    failureRound: num(e.failureRound),
    history: Array.isArray(e.history) ? e.history.slice(-3) : [],
    humanRequired: e.humanRequired === true || num(e.failureRound) >= Math.min(3, num(e.max) || 3),
    max: num(e.max),
    lastFailed: Array.isArray(e.lastFailed) ? e.lastFailed.map(String).filter(Boolean) : [],
    diagnosed: typeof e.diagnosed === 'string' ? e.diagnosed : '',
    lastResult: typeof e.lastResult === 'string' ? e.lastResult : '',
    scriptRound: num(e.scriptRound),
    commentTries: num(e.commentTries),
    updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : '',
  };
}

function legacyEntry(state, gate) {
  if (!gate || typeof gate !== 'object') return null;
  if ((state.taskId || '') !== (gate.taskId || '')) return null;
  if ((gate.plan || '') !== (state.plan || '')) return null;
  const hasRound = Number.isInteger(gate.failureRound) || Number.isInteger(gate.fixRound);
  if (!hasRound && gate.humanRequired !== true) return null;
  return normalizeEntry({
    failureRound: Number.isInteger(gate.failureRound) ? gate.failureRound : gate.fixRound,
    humanRequired: gate.humanRequired === true,
    max: Number.isInteger(gate.maxFailureRounds) ? gate.maxFailureRounds : 0,
    lastFailed: Array.isArray(gate.lastFailed) ? gate.lastFailed : [],
    diagnosed: typeof gate.diagnosed === 'string' ? gate.diagnosed : '',
    lastResult: typeof gate.result === 'string' ? gate.result : '',
  });
}

export function resolveEntry(runtimeDir, state, gate) {
  const key = taskKey(state);
  const ledger = readLedger(runtimeDir);
  if (Object.prototype.hasOwnProperty.call(ledger.tasks, key)) {
    return { key, entry: normalizeEntry(ledger.tasks[key]), stored: true };
  }
  const legacy = legacyEntry(state || {}, gate);
  if (legacy) return { key, entry: legacy, stored: false };
  return { key, entry: normalizeEntry({}), stored: false };
}

export function taskLocked(runtimeDir, state) {
  if (!state.taskId && !state.plan) return false;
  const gate = readJson(path.join(runtimeDir, 'gate.json'));
  return state.humanRequired === true || resolveEntry(runtimeDir, state, gate).entry.humanRequired;
}

export function writeLedger(runtimeDir, ledger) {
  const file = ledgerPath(runtimeDir);
  fs.mkdirSync(runtimeDir, { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

function writeLines(file, lines) {
  fs.writeFileSync(file, lines.length ? lines.join('\n') + '\n' : '');
}

function loadCommand(runtimeDir, w, carry) {
  const state = readState(runtimeDir);
  const gate = readJson(path.join(runtimeDir, 'gate.json'));
  const { entry, key } = resolveEntry(runtimeDir, state, gate);
  fs.mkdirSync(w, { recursive: true });
  writeLines(path.join(w, 'lastfailed'), entry.lastFailed);
  fs.writeFileSync(path.join(w, 'diagnosed'), entry.diagnosed);
  if (carry === '1' && gate && typeof gate === 'object') {
    const arr = k => (Array.isArray(gate[k]) ? gate[k].map(String) : []);
    const comments = arr('comments');
    if (comments.length) {
      const mods = arr('commentModules');
      fs.writeFileSync(path.join(w, 'comments'), comments.join('\n') + '\n');
      fs.writeFileSync(path.join(w, 'commentmods'), comments.map((_, i) => mods[i] || '-').join('\n') + '\n');
    }
    fs.writeFileSync(path.join(w, 'cstat'), typeof gate.commentStatus === 'string' && gate.commentStatus ? gate.commentStatus : 'ok');
  }
  const val = v => (typeof v === 'string' && v ? v : '-');
  console.log([val(state.plan), val(state.chain), entry.failureRound, entry.humanRequired ? 1 : 0, entry.max, key].join(' '));
}

function recordCommand(runtimeDir, roundRaw, humanRaw, maxRaw, result, failedFile, diagnosedRaw, action, hash) {
  const round = Number(roundRaw);
  const max = Number(maxRaw);
  const human = humanRaw === '1' || humanRaw === 'true';
  if (!Number.isInteger(round) || round < 1) throw new Error('bad failure round');
  if (!Number.isInteger(max) || max < 1) throw new Error('bad max rounds');
  const diagnosed = typeof diagnosedRaw === 'string' ? diagnosedRaw : '';
  return withLock(runtimeDir, () => {
    const state = readState(runtimeDir);
    const gate = readJson(path.join(runtimeDir, 'gate.json'));
    const key = taskKey(state);
    const ledger = readLedger(runtimeDir);
    const prev = resolveEntry(runtimeDir, state, gate).entry;
    if (prev.humanRequired || round !== Math.min(prev.failureRound + 1, max) || max > 3) throw new Error('任务预算已锁定或发生并发变更');
    let lastFailed = prev.lastFailed;
    if (result === 'fail') {
      let lines = [];
      try {
        lines = fs.readFileSync(failedFile, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
      } catch {}
      lastFailed = lines;
    }
    const ids = new Set();
    for (const name of ['failed', 'syntax', 'weak', 'missing', 'vacuous', 'green']) {
      const file = path.join(path.dirname(failedFile), name);
      if (!fs.existsSync(file)) continue;
      for (const id of fs.readFileSync(file, 'utf8').split(/\r?\n/)) if (/^A-[A-Z0-9]+-\d+$/.test(id)) ids.add(id);
    }
    const next = ['stop', 'diagnose', 'rewrite', 'fix'].includes(action) ? action : '';
    const updatedAt = new Date().toISOString();
    const inputHash = /^[a-f0-9]{64}$/.test(hash) ? hash : '';
    const entry = normalizeEntry({
      ...prev,
      history: [...prev.history, { round, result, next, ids: [...ids], inputHash, updatedAt }],
      failureRound: round,
      humanRequired: human,
      max,
      lastFailed,
      diagnosed,
      lastResult: result,
      scriptRound: round,
      commentTries: round,
      updatedAt,
    });
    ledger.tasks[key] = entry;
    writeLedger(runtimeDir, ledger);
    console.log([entry.failureRound, entry.humanRequired ? 1 : 0, entry.max].join(' '));
  });
}

function rejectVisual(runtimeDir) {
  return withLock(runtimeDir, () => {
    const state = readState(runtimeDir);
    const gate = readJson(path.join(runtimeDir, 'gate.json'));
    const contract = readJson(path.join(runtimeDir, 'approved.json'));
    if (!state.taskId || state.stage !== 'checking' || contract?.taskId !== state.taskId || !contract.visualPlan ||
        gate?.taskId !== state.taskId || gate.plan !== state.plan || gate.result !== 'pass' || !gate.visual?.passed ||
        gate.visual.reviewed || !/^[a-f0-9]{64}$/.test(gate.visual.digest)) throw new Error('没有待复核的本任务视觉证据');
    const { key, entry } = resolveEntry(runtimeDir, state, gate);
    if (entry.history.some(h => h.visualDigest === gate.visual.digest)) return;
    if (entry.humanRequired || gate.failureRound !== entry.failureRound) throw new Error('任务预算已锁定或发生并发变更');
    const round = entry.failureRound + 1;
    const updatedAt = new Date().toISOString();
    const result = 'visual-rejected';
    const event = { round, result, next: 'stop', ids: [], inputHash: gate.inputHash, visualDigest: gate.visual.digest, updatedAt };
    const ledger = readLedger(runtimeDir);
    ledger.tasks[key] = normalizeEntry({ ...entry, failureRound: round, lastResult: result, humanRequired: true,
      max: entry.max || 3, history: [...entry.history, event], updatedAt });
    writeLedger(runtimeDir, ledger);
  });
}

function humanCommand(runtimeDir) {
  const state = readState(runtimeDir);
  const gate = readJson(path.join(runtimeDir, 'gate.json'));
  const { entry } = resolveEntry(runtimeDir, state, gate);
  console.log([entry.humanRequired ? 1 : 0, entry.failureRound, entry.max].join(' '));
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || '';
  const runtimeDir = args[1] || '';
  if (!runtimeDir) {
    console.error('usage: gate-ledger.mjs load|record|human|reject-visual ...');
    process.exit(2);
  }
  if (cmd === 'load') {
    loadCommand(runtimeDir, args[2], args[3] || '0');
    return;
  }
  if (cmd === 'record') {
    recordCommand(runtimeDir, ...args.slice(2));
    return;
  }
  if (cmd === 'reject-visual') return rejectVisual(runtimeDir);
  if (cmd === 'human') {
    humanCommand(runtimeDir);
    return;
  }
  console.error('usage: gate-ledger.mjs load|record|human|reject-visual ...');
  process.exit(2);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('gate-ledger.mjs')) {
  main().catch(err => {
    console.error(String(err && err.message ? err.message : err));
    process.exit(1);
  });
}
