import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { STANDARDS_REL, inputHash, projectId, sha256 } from './standards.mjs';
import { taskLocked } from './gate-ledger.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SELF = path.join(HERE, 'dispatch.mjs');
const RUNTIME_REL = '.cc-code/.runtime';
const WORKFLOW_REL = '.cc-code/.runtime/workflows/chain.workflow.js';
const DISPATCH_REL = '.cc-code/.runtime/dispatch';
const STATE_REL = '.cc-code/.runtime/state.json';
const CONTRACT_REL = '.cc-code/.runtime/approved.json';
const BASE_REL = '.cc-code/.runtime/base.json';
const BUILD_ARGS_REL = '.cc-code/.runtime/build-args.json';
const MODES = {
  'agent-mvp': 'mvp',
  'agent-feature': 'feature',
  'agent-uiux': 'uiux',
};

function read(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

function parseJson(text) {
  if (typeof text !== 'string') return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function runtimeOf(root) {
  return path.join(root, RUNTIME_REL);
}

function dispatchDir(root) {
  return path.join(root, DISPATCH_REL);
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function samePath(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  if (ra === rb) return true;
  try { return fs.realpathSync(ra) === fs.realpathSync(rb); } catch { return false; }
}

function samePathValue(a, b) {
  const sa = typeof a === 'string' ? a : '';
  const sb = typeof b === 'string' ? b : '';
  if (!sa || !sb) return sa === sb;
  return samePath(sa, sb);
}

function stateLocked(runtime, state) {
  try {
    return !!(state && (state.humanRequired === true || taskLocked(runtime, state)));
  } catch {
    return true;
  }
}

function expectedMode(state) {
  if (state.stage === 'checking') return state.chain === 'plan-debug' ? 'debug' : 'check';
  return state.stage === 'executing' ? MODES[state.exec] || '' : '';
}

// 生成与校验共用同一份精简任务单，禁止夹带会切换工作流模式的内联断言或页面。
export function compactWork(full) {
  return {
    modules: full.modules.map(m => ({ code: m.code, name: m.name, deps: m.deps, common: m.common, write: m.write, file: m.file })),
    scriptWork: full.scriptWork.map(w => ({ code: w.code, part: w.part, ids: w.asserts.map(a => a.id) })),
  };
}

function diffArgs(actual, full) {
  const bad = [];
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)) return ['args'];
  if (!samePathValue(actual.projectRoot, full.projectRoot)) bad.push('projectRoot');
  if (!samePathValue(actual.pluginRoot, full.pluginRoot)) bad.push('pluginRoot');
  if (!samePathValue(actual.designFile, full.designFile)) bad.push('designFile');
  for (const key of ['taskId', 'chain', 'planArchive', 'visualPlan', 'concurrency', 'waitMs', 'assertsPerTask', 'devAgentType', 'checkerAgentType', 'answers']) {
    if (actual[key] !== full[key]) bad.push(key);
  }
  if (actual.runnerAgentType !== 'cc-code:runner') bad.push('runnerAgentType');
  const expected = compactWork(full);
  if (actual.skipBuild && expected.modules.length) bad.push('skipBuild');
  if (!isDeepStrictEqual(actual.modules, expected.modules)) bad.push('modules');
  if (!isDeepStrictEqual(actual.scriptWork, expected.scriptWork)) bad.push('scriptWork');
  return bad;
}

function parseToolArgs(toolInput) {
  if (!toolInput || typeof toolInput !== 'object' || Array.isArray(toolInput)) return { ok: false, reason: '缺少 tool_input' };
  const raw = toolInput.args;
  if (raw === undefined || raw === null) return { ok: false, reason: '缺少 args 执行参数' };
  if (typeof raw === 'string') {
    if (!raw.trim()) return { ok: false, reason: 'args 执行参数为空' };
    const args = parseJson(raw);
    if (!args) return { ok: false, reason: 'args 执行参数不是有效 JSON 对象' };
    return { ok: true, args };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'args 执行参数不是对象' };
  return { ok: true, args: raw };
}

function validateApproved(root, state, args) {
  const fail = reason => ({ ok: false, reason });
  if (!state || typeof state !== 'object' || Array.isArray(state)) return fail('cc-code 拒绝派发：任务状态不可读，未批准禁止调用 Workflow。');
  const runtime = runtimeOf(root);
  let locked = false;
  let lockError = '';
  try { locked = taskLocked(runtime, state); } catch (e) { lockError = String(e && e.message ? e.message : e); }
  if (lockError) return fail(`cc-code 拒绝派发：失败轮次账本损坏（${lockError}），保守拒绝并交人处理。`);
  if (locked || state.humanRequired === true) {
    const why = state.humanReason ? `：${String(state.humanReason).replace(/\s+/g, ' ').slice(0, 200)}` : '';
    return fail(`cc-code 拒绝派发：HUMAN_REQUIRED 当前任务已锁定（第三轮失败或人工处理）${why}；请人工核对失败证据，处理后运行 state.mjs reset 再重新开始。`);
  }
  if (!['executing', 'checking'].includes(state.stage) || !state.pendingApplied) {
    return fail(`cc-code 拒绝派发：当前阶段 ${state.stage || 'unknown'}（pendingApplied=${state.pendingApplied === true}），只有已完成需求确认与标准核定并应用确认包的任务才允许调用 Workflow。`);
  }
  if (!state.taskId) return fail('cc-code 拒绝派发：缺少 taskId，未批准禁止调用 Workflow。');
  if (state.project !== projectId(root)) return fail('cc-code 拒绝派发：任务不属于当前项目，禁止调用 Workflow。');
  const contractRaw = read(path.join(runtime, 'approved.json'));
  if (contractRaw === null || !state.contractHash || sha256(contractRaw) !== state.contractHash) {
    return fail('cc-code 拒绝派发：已批准的契约（approved.json）缺失或发生漂移，禁止调用 Workflow。');
  }
  const contract = parseJson(contractRaw);
  if (!contract) return fail('cc-code 拒绝派发：已批准契约不可读，禁止调用 Workflow。');
  if (contract.taskId !== state.taskId || contract.chain !== state.chain || contract.exec !== state.exec || contract.plan !== state.plan) {
    return fail('cc-code 拒绝派发：已批准契约与当前任务不一致，禁止调用 Workflow。');
  }
  const baseRaw = read(path.join(runtime, 'base.json'));
  if (baseRaw === null || !contract.baseHash || contract.baseHash !== sha256(baseRaw)) {
    return fail('cc-code 拒绝派发：已确认基线（base.json）缺失或发生漂移，禁止调用 Workflow。');
  }
  if (contract.inputHash !== inputHash(root)) {
    return fail('cc-code 拒绝派发：已确认需求或设计发生漂移，禁止调用 Workflow；请重新完成需求确认与标准核定。');
  }
  const planRaw = read(path.resolve(root, String(state.plan || '')));
  if (planRaw === null || !state.pendingHash || sha256(planRaw) !== state.pendingHash) {
    return fail('cc-code 拒绝派发：已确认的需求存档缺失或发生漂移，禁止调用 Workflow。');
  }
  const standardsRaw = read(path.join(root, STANDARDS_REL));
  if (standardsRaw === null || !state.standardsHash || sha256(standardsRaw) !== state.standardsHash) {
    return fail('cc-code 拒绝派发：已确认的检测标准缺失或发生漂移，禁止调用 Workflow。');
  }
  const mode = expectedMode(state);
  if (!mode) return fail(`cc-code 拒绝派发：未知执行入口 ${state.exec || '-'}，禁止调用 Workflow。`);
  if (args.mode !== mode) {
    return fail(`cc-code 拒绝派发：Workflow 的 mode=${JSON.stringify(args.mode)} 与当前任务要求 mode=${mode} 不一致，禁止派发。`);
  }
  if (args.taskId !== undefined && args.taskId !== state.taskId) return fail('cc-code 拒绝派发：Workflow 参数里的 taskId 与当前任务不一致。');
  if (args.standardsHash !== undefined && args.standardsHash !== state.standardsHash) return fail('cc-code 拒绝派发：Workflow 参数里的 standardsHash 与当前任务不一致。');
  const buildRaw = read(path.join(root, BUILD_ARGS_REL));
  if (buildRaw === null) return fail('cc-code 拒绝派发：执行参数（build-args.json）缺失，请重新运行执行入口 spec.mjs exec-entry。');
  const buildSha = read(path.join(root, `${BUILD_ARGS_REL}.sha256`));
  if (buildSha === null || buildSha.trim() !== sha256(buildRaw)) {
    return fail('cc-code 拒绝派发：执行参数已过期或被改动，禁止派发；请重新运行执行入口 spec.mjs exec-entry。');
  }
  const full = parseJson(buildRaw);
  if (!full) return fail('cc-code 拒绝派发：执行参数不可读，禁止派发。');
  if (full.taskId !== state.taskId || full.chain !== state.chain || full.planArchive !== state.plan ||
      !samePath(full.projectRoot, root) || full.standardsHash !== state.standardsHash) {
    return fail('cc-code 拒绝派发：执行参数与当前批准任务不一致，禁止派发；请重新运行执行入口。');
  }
  const bad = diffArgs(args, full);
  if (bad.length) {
    return fail(`cc-code 拒绝派发：Workflow 实际参数与当前批准任务不一致（${[...new Set(bad)].join('、')}），禁止派发；请使用入口输出的 ARGS 原样调用并加 mode / scope。`);
  }
  return { ok: true, mode, full, contract };
}

export function isChainWorkflow(root, input) {
  if (!root || !input || typeof input !== 'object') return false;
  if (typeof input.tool_name === 'string' && input.tool_name && input.tool_name !== 'Workflow') return false;
  const ti = input.tool_input;
  if (!ti || typeof ti !== 'object' || Array.isArray(ti)) return false;
  const raw = ti.scriptPath;
  if (typeof raw !== 'string' || !raw.trim()) return false;
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : root;
  const actual = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(cwd, raw);
  const expected = path.resolve(root, WORKFLOW_REL);
  return samePath(actual, expected);
}

export function claimFile(root, taskId) {
  return path.join(dispatchDir(root), `${sha256(String(taskId || '')).slice(0, 32)}.json`);
}

function readClaim(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return { exists: false, file }; }
  return { exists: true, file, claim: parseJson(raw) };
}

function createClaimAtomic(file, claim) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(claim, null, 2)}\n`, { flag: 'wx' });
  try {
    fs.linkSync(tmp, file);
    return true;
  } catch (e) {
    if (e && e.code === 'EEXIST') return false;
    throw e;
  } finally {
    try { fs.unlinkSync(tmp); } catch {}
  }
}

function removeOwnClaim(file, sessionId) {
  const rec = readClaim(file);
  if (rec.exists && rec.claim && rec.claim.sessionId === sessionId) {
    try { fs.unlinkSync(file); } catch {}
  }
}

function ownerDeny(root, state, claim, sessionId) {
  const cmd = `node ${shellQuote(SELF)} release --root ${shellQuote(root)} --task ${shellQuote(state.taskId)} --session ${shellQuote(claim.sessionId)}`;
  const inspect = `node ${shellQuote(SELF)} inspect --root ${shellQuote(root)}`;
  return `cc-code 拒绝派发：任务 ${state.taskId} 已由会话 ${claim.sessionId} 于 ${claim.claimedAt || '未知时间'} 原子独占领取，当前会话 ${sessionId} 禁止重复派发。\n` +
    '不会按时间自动抢占活任务。若原会话仍存活，请回到原会话继续；若确认原会话已异常结束且没有该任务的工作流在运行（例如进程崩溃未触发 SessionEnd），先运行 ' +
    `${inspect} 核对，再执行：\n${cmd}\n` +
    '释放后重新派发；若原会话正常结束，SessionEnd 会自动释放，无需人工处理。';
}

function existingDecision(root, state, rec, sessionId) {
  const deny = reason => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
  if (!rec.claim) {
    return deny(`cc-code 拒绝派发：任务 ${state.taskId} 的独占领取记录损坏（${rec.file}），不会自动覆盖。请人工核对没有工作流在运行后，先运行 node ${shellQuote(SELF)} inspect --root ${shellQuote(root)}，再手动移除该记录文件后重试。`);
  }
  const claim = rec.claim;
  if (claim.version !== 1 || claim.taskId !== state.taskId || claim.project !== projectId(root) || typeof claim.sessionId !== 'string' || !claim.sessionId.trim()) {
    return deny(`cc-code 拒绝派发：任务 ${state.taskId} 的独占领取记录与当前任务不匹配（${rec.file}），需人工核对后清理。`);
  }
  if (claim.sessionId.trim() === sessionId) return null;
  return deny(ownerDeny(root, state, claim, sessionId));
}

export function preToolUse(root, input, state) {
  const deny = reason => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
  const sessionRaw = input && input.session_id;
  const sessionId = typeof sessionRaw === 'string' ? sessionRaw.trim() : '';
  if (!sessionId) return deny('cc-code 拒绝派发：缺少 session_id，无法对同一任务做原子独占领取，保守拒绝调用本插件 Workflow。');
  const ti = input && input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
  const parsed = parseToolArgs(ti);
  if (!parsed.ok) return deny(`cc-code 拒绝派发：${parsed.reason}，无法核对当前批准任务。`);
  const valid = validateApproved(root, state, parsed.args);
  if (!valid.ok) return deny(valid.reason);

  const file = claimFile(root, state.taskId);
  const existing = readClaim(file);
  if (existing.exists) {
    return existingDecision(root, state, existing, sessionId);
  }

  const claim = {
    version: 1,
    project: projectId(root),
    taskId: state.taskId,
    plan: state.plan,
    chain: state.chain,
    exec: state.exec,
    mode: valid.mode,
    sessionId,
    claimedAt: new Date().toISOString(),
    pid: process.pid,
  };
  let created = false;
  try {
    created = createClaimAtomic(file, claim);
  } catch (e) {
    return deny(`cc-code 拒绝派发：无法写入独占领取记录（${e && e.message ? e.message : e}），保守拒绝。`);
  }
  if (!created) {
    const again = readClaim(file);
    if (again.exists) return existingDecision(root, state, again, sessionId);
    return deny('cc-code 拒绝派发：同一任务已被其他会话原子独占领取，禁止重复派发。');
  }

  const latest = parseJson(read(path.join(root, STATE_REL)));
  const revalidated = latest ? validateApproved(root, latest, parsed.args) : { ok: false, reason: '任务状态不可读' };
  if (!revalidated.ok || latest.taskId !== state.taskId || latest.plan !== state.plan) {
    removeOwnClaim(file, sessionId);
    return deny(`cc-code 拒绝派发：领取期间任务状态或确认凭据已变化（结束、切换、锁定或漂移），已撤销本次领取。${revalidated.ok ? '' : revalidated.reason}`);
  }
  return null;
}

export function reconcile(root, state) {
  const dir = dispatchDir(root);
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => n.endsWith('.json')); } catch { return; }
  if (!names.length) return;
  const runtime = runtimeOf(root);
  const locked = !state || stateLocked(runtime, state);
  const active = !!(state && state.taskId && state.pendingApplied === true && ['executing', 'checking'].includes(state.stage) && !locked);
  for (const name of names) {
    const file = path.join(dir, name);
    const rec = readClaim(file);
    if (!rec.exists || !rec.claim) continue;
    const sameTask = !!(state && state.taskId && rec.claim.taskId === state.taskId);
    if (!active || !sameTask) {
      try { fs.unlinkSync(file); } catch {}
    }
  }
}

export function releaseSession(root, sessionId) {
  const sid = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!sid) return 0;
  const dir = dispatchDir(root);
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => n.endsWith('.json')); } catch { return 0; }
  let released = 0;
  for (const name of names) {
    const file = path.join(dir, name);
    const rec = readClaim(file);
    if (rec.exists && rec.claim && typeof rec.claim.sessionId === 'string' && rec.claim.sessionId.trim() === sid) {
      try { fs.unlinkSync(file); released++; } catch {}
    }
  }
  return released;
}

function option(args, name) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : '';
}

function cli(args) {
  const cmd = args[0] || '';
  const root = path.resolve(option(args, '--root') || process.cwd());
  if (cmd === 'inspect' || cmd === 'status') {
    const state = parseJson(read(path.join(root, STATE_REL))) || {};
    const dir = dispatchDir(root);
    let names = [];
    try { names = fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort(); } catch {}
    const claims = names.map(n => {
      const file = path.join(dir, n);
      const rec = readClaim(file);
      return { file, valid: !!rec.claim, claim: rec.claim || null };
    });
    console.log(JSON.stringify({
      root,
      taskId: typeof state.taskId === 'string' ? state.taskId : '',
      stage: typeof state.stage === 'string' ? state.stage : '',
      humanRequired: state.humanRequired === true,
      locked: stateLocked(runtimeOf(root), state),
      claims,
    }, null, 2));
    return 0;
  }
  if (cmd === 'release') {
    const task = option(args, '--task');
    const session = option(args, '--session');
    if (!task || !session) {
      console.error('用法: node scripts/lib/dispatch.mjs release --root <项目根> --task <taskId> --session <占用会话 session_id>');
      return 2;
    }
    const file = claimFile(root, task);
    const rec = readClaim(file);
    if (!rec.exists) {
      console.log('RELEASED=none');
      return 0;
    }
    if (!rec.claim) {
      console.error(`释放失败：占用记录损坏，请先 inspect 并人工核对后移除：${file}`);
      return 1;
    }
    if (rec.claim.taskId !== task || rec.claim.sessionId !== session) {
      console.error('释放失败：占用记录的任务或会话不匹配，未删除。请用 inspect 核对后再试。');
      return 1;
    }
    fs.unlinkSync(file);
    console.log(`RELEASED=${file}`);
    return 0;
  }
  console.error('用法: node scripts/lib/dispatch.mjs inspect --root <项目根> | release --root <项目根> --task <taskId> --session <session_id>');
  return cmd === '--help' || cmd === '' ? 0 : 2;
}

function isMain() {
  const arg = process.argv[1] || '';
  if (!arg) return false;
  try { return fs.realpathSync(arg) === fs.realpathSync(SELF); } catch { return path.resolve(arg) === SELF; }
}

if (isMain()) {
  try {
    process.exit(cli(process.argv.slice(2)));
  } catch (e) {
    console.error(String(e && e.message ? e.message : e));
    process.exit(1);
  }
}
