import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { PLUGIN, tempProject, seedPrd, node, write, plan, INDEX, MODULE } from './helpers.mjs';

const HOOK = path.join(PLUGIN, 'hooks', 'chain.mjs');
const DISPATCH = path.join(PLUGIN, 'scripts', 'lib', 'dispatch.mjs');
const STANDARDS_HEAD = '# 检测标准\n';
const CHAIN_SCRIPT = '.cc-code/.runtime/workflows/chain.workflow.js';

function hook(event, input) {
  const r = spawnSync('node', [HOOK, event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  assert.equal(r.status, 0, `钩子必须永远 exit 0：${r.stderr}`);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

function hookAsync(event, input) {
  return new Promise((resolve, reject) => {
    const p = spawn('node', [HOOK, event], { env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
    let out = '';
    let err = '';
    p.stdout.on('data', c => { out += c; });
    p.stderr.on('data', c => { err += c; });
    p.on('error', reject);
    p.on('close', code => {
      try {
        assert.equal(code, 0, `钩子必须永远 exit 0：${err}`);
        resolve(out ? JSON.parse(out) : null);
      } catch (e) {
        reject(e);
      }
    });
    p.stdin.end(JSON.stringify(input));
  });
}

function cli(args) {
  return spawnSync('node', [DISPATCH, ...args], { encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
}

function confirmed() {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-feature'], d);
  const content = plan({
    chain: 'plan-feature',
    exec: 'agent-feature',
    blocks: {
      'prd/_index.md': INDEX(),
      'prd/COM-公共.md': MODULE('COM', '公共'),
      'prd/LG-登录.md': MODULE('LG', '登录'),
    },
  });
  const once = node('state.mjs', ['submit', write(d, 'draft.md', content)], d);
  assert.equal(once.code, 0, once.out);
  assert.match(once.out, /^SUBMIT=ok EXEC=agent-feature ARCHIVE=\S+/m);
  const standards = fs.readFileSync(path.join(d, '.cc-code/.runtime/standards.md'), 'utf8');
  assert.ok(standards.startsWith(STANDARDS_HEAD));
  const m = once.out.match(/^EXEC=ok mode=(\S+)\nARGS=(\{.*\})$/m);
  assert.ok(m, once.out);
  return {
    d,
    mode: m[1],
    args: JSON.parse(m[2]),
    state: JSON.parse(node('state.mjs', ['get'], d).out),
  };
}

function confirmedDebug() {
  const d = tempProject();
  seedPrd(d);
  node('state.mjs', ['start', 'plan-debug'], d);
  const content = plan({
    chain: 'plan-debug',
    exec: 'check-fix',
    extra: '## 修复方案\n\n| 项 | 内容 |\n| --- | --- |\n| 问题在哪 | a.ts:1 |\n',
    blocks: {
      'prd/_index.md': INDEX(),
      'prd/LG-登录.md': MODULE('LG', '登录', [['正常'], ['出错'], ['边界']]),
    },
  });
  const once = node('state.mjs', ['submit', write(d, 'draft.md', content)], d);
  assert.equal(once.code, 0, once.out);
  assert.match(once.out, /^SUBMIT=ok EXEC=check-fix ARCHIVE=\S+/m);
  const standards = fs.readFileSync(path.join(d, '.cc-code/.runtime/standards.md'), 'utf8');
  assert.ok(standards.startsWith(STANDARDS_HEAD));
  const m = once.out.match(/^EXEC=ok mode=(\S+)\nARGS=(\{.*\})$/m);
  assert.ok(m, once.out);
  return {
    d,
    mode: m[1],
    args: JSON.parse(m[2]),
    state: JSON.parse(node('state.mjs', ['get'], d).out),
  };
}

function dispatchInput(d, args, { session = 'sess-a', mode = 'feature', scriptPath = CHAIN_SCRIPT, scope = '验证范围', stringify = false } = {}) {
  const packed = { ...args, mode, scope };
  return {
    session_id: session,
    cwd: d,
    tool_name: 'Workflow',
    tool_input: {
      scriptPath,
      args: stringify ? JSON.stringify(packed) : packed,
    },
  };
}

test('普通开发进入检测后只允许 check-fix 续验，不能重复派发开发', () => {
  const { d, args } = confirmed();
  assert.equal(node('state.mjs', ['advance', 'checking'], d).code, 0);
  const entry = node('spec.mjs', ['exec-entry', 'check-fix'], d);
  assert.match(entry.out, /^EXEC=ok mode=check\nARGS=/);
  const current = JSON.parse(entry.out.split('\n')[1].slice(5));
  assert.deepEqual(current.modules, []);
  assert.equal(hook('workflow-dispatch', dispatchInput(d, current, { mode: 'check' })), null);
  assert.match(denyReason(hook('workflow-dispatch', dispatchInput(d, args))), /mode/);
});

function claimFiles(d) {
  const dir = path.join(d, '.cc-code', '.runtime', 'dispatch');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => n.endsWith('.json')).map(n => path.join(dir, n)) : [];
}

function denyReason(out) {
  assert.ok(out, '应当返回拒绝 JSON');
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  return out.hookSpecificOutput.permissionDecisionReason;
}

test('Workflow PreToolUse：已批准任务原子独占领取，同会话幂等，其他会话禁止重复派发', () => {
  const { d, args, state } = confirmed();
  const allow = hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-a' }));
  assert.equal(allow, null, '放行必须静默（不得输出 allow 绕过权限）');
  const files = claimFiles(d);
  assert.equal(files.length, 1);
  const claim = JSON.parse(fs.readFileSync(files[0], 'utf8'));
  assert.equal(claim.version, 1);
  assert.equal(claim.taskId, state.taskId);
  assert.equal(claim.project, state.project);
  assert.equal(claim.sessionId, 'sess-a');
  assert.equal(claim.mode, 'feature');
  assert.ok(claim.claimedAt);
  assert.equal('expiresAt' in claim, false, '不得使用固定超时自动抢占');

  assert.equal(hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-a', stringify: true })), null);
  assert.deepEqual(JSON.parse(fs.readFileSync(files[0], 'utf8')), claim, '同会话重复派发不得改写领取记录');

  const other = hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-b' }));
  const reason = denyReason(other);
  assert.match(reason, new RegExp(state.taskId));
  assert.match(reason, /sess-a/);
  assert.match(reason, /原子独占领取/);
  assert.match(reason, /不会按时间自动抢占/);
  assert.match(reason, /dispatch\.mjs.*release/);
  assert.equal(claimFiles(d).length, 1);
});

test('未批准、应用写入失败待续核、第三轮锁定与状态漂移：拒绝派发且不写领取记录', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-feature'], d);
  const unapproved = hook('workflow-dispatch', dispatchInput(d, { mode: 'feature' }, { session: 'sess-a' }));
  const unapprovedReason = denyReason(unapproved);
  assert.match(unapprovedReason, /当前阶段 planning/);
  assert.match(unapprovedReason, /一次确认|未批准|确认包/);
  assert.equal(claimFiles(d).length, 0);

  const content = plan({
    chain: 'plan-feature',
    exec: 'agent-feature',
    blocks: { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') },
  });
  const dStd = tempProject();
  node('state.mjs', ['start', 'plan-feature'], dStd);
  fs.rmSync(path.join(dStd, '.cc-code/plans'), { recursive: true, force: true });
  write(dStd, '.cc-code/plans', 'not a directory\n');
  const failed = node('state.mjs', ['submit', write(dStd, 'draft.md', content)], dStd);
  assert.notEqual(failed.code, 0);
  const pending = JSON.parse(node('state.mjs', ['get'], dStd).out);
  assert.equal(pending.stage, 'standards');
  assert.equal(pending.approvalMode, 'single-v1');
  const standards = hook('workflow-dispatch', dispatchInput(dStd, { mode: 'feature' }, { session: 'sess-a' }));
  assert.match(denyReason(standards), /当前阶段 standards/);
  assert.equal(claimFiles(dStd).length, 0);

  const { d: d2, args, state } = confirmed();
  write(d2, '.cc-code/.runtime/gate-failures.json', `${JSON.stringify({ version: 1, tasks: { [`task:${state.taskId}`]: { failureRound: 3, max: 3 } } }, null, 2)}\n`);
  const locked = hook('workflow-dispatch', dispatchInput(d2, args, { session: 'sess-a' }));
  const reason = denyReason(locked);
  assert.match(reason, /HUMAN_REQUIRED/);
  assert.match(reason, /第三轮/);
  assert.equal(claimFiles(d2).length, 0);

  fs.rmSync(path.join(d2, '.cc-code/.runtime/gate-failures.json'));
  fs.appendFileSync(path.join(d2, '.cc-code/prd/LG-登录.md'), '\n漂移\n');
  const drift = hook('workflow-dispatch', dispatchInput(d2, args, { session: 'sess-a' }));
  assert.match(denyReason(drift), /漂移/);
  assert.equal(claimFiles(d2).length, 0);
});

test('应用写入失败修复后纯 resume 续核成功，生成的执行参数才允许派发', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-feature'], d);
  const content = plan({
    chain: 'plan-feature',
    exec: 'agent-feature',
    blocks: { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') },
  });
  fs.rmSync(path.join(d, '.cc-code/plans'), { recursive: true, force: true });
  write(d, '.cc-code/plans', 'not a directory\n');
  const failed = node('state.mjs', ['submit', write(d, 'draft.md', content)], d);
  assert.notEqual(failed.code, 0);
  const pending = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(pending.stage, 'standards');
  assert.equal(pending.approvalMode, 'single-v1');
  assert.match(denyReason(hook('workflow-dispatch', dispatchInput(d, { mode: 'feature' }, { session: 'sess-a' }))), /当前阶段 standards/);
  const resumeCmd = `node "${path.join(PLUGIN, 'scripts', 'state.mjs')}" resume`;
  const concat = hook('submission', { cwd: d, session_id: 'sess-a', tool_input: { command: `${resumeCmd} && echo pwned` } });
  assert.equal(concat?.hookSpecificOutput?.permissionDecision, 'deny');
  assert.notEqual(node('state.mjs', ['resume'], d).code, 0);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'standards');

  fs.rmSync(path.join(d, '.cc-code/plans'), { force: true });
  const resumed = node('state.mjs', ['resume'], d);
  assert.equal(resumed.code, 0, resumed.out);
  assert.match(resumed.out, /^SUBMIT=ok EXEC=agent-feature ARCHIVE=\S+/m);
  const m = resumed.out.match(/^EXEC=ok mode=(\S+)\nARGS=(\{.*\})$/m);
  assert.ok(m, resumed.out);
  const args = JSON.parse(m[2]);
  assert.equal(hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-a' })), null);
  assert.equal(claimFiles(d).length, 1);
});

test('实际 Workflow 参数、mode 与执行凭据必须匹配当前批准任务', () => {
  const { d, args } = confirmed();
  const badMode = hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-a', mode: 'check' }));
  assert.match(denyReason(badMode), /mode=.*check.*mode=feature/);
  assert.equal(claimFiles(d).length, 0);

  const badArgs = hook('workflow-dispatch', dispatchInput(d, { ...args, modules: [] }, { session: 'sess-a' }));
  assert.match(denyReason(badArgs), /实际参数与当前批准任务不一致/);
  assert.equal(claimFiles(d).length, 0);

  for (const change of [{ taskId: undefined }, { skipBuild: true },
    { modules: args.modules.map(m => ({ ...m, assertRows: [] })) },
    { scriptWork: args.scriptWork.map(w => ({ ...w, asserts: [] })) }]) {
    const bad = hook('workflow-dispatch', dispatchInput(d, { ...args, ...change }));
    assert.match(denyReason(bad), /实际参数与当前批准任务不一致/);
    assert.equal(claimFiles(d).length, 0);
  }

  const badVisual = hook('workflow-dispatch', dispatchInput(d, { ...args, visualPlan: 'visual-other.json' }, { session: 'sess-a' }));
  assert.match(denyReason(badVisual), /visualPlan/);
  assert.equal(claimFiles(d).length, 0);

  const noArgs = hook('workflow-dispatch', { session_id: 'sess-a', cwd: d, tool_name: 'Workflow', tool_input: { scriptPath: CHAIN_SCRIPT } });
  assert.match(denyReason(noArgs), /缺少 args/);
  assert.equal(claimFiles(d).length, 0);

  const missingSession = hook('workflow-dispatch', dispatchInput(d, args, { session: '' }));
  assert.match(denyReason(missingSession), /缺少 session_id/);
  assert.equal(claimFiles(d).length, 0);

  const final = hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-a' }));
  assert.equal(final, null);
  fs.appendFileSync(path.join(d, '.cc-code/.runtime/build-args.json'), ' ');
  const tampered = hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-a' }));
  assert.match(denyReason(tampered), /执行参数.*(过期|改动)/);
});

test('只保护本插件 chain.workflow.js：其他 Workflow 脚本、非 Workflow 工具、非 cc-code 项目均不干涉', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-feature'], d);
  assert.equal(hook('workflow-dispatch', { session_id: 'sess-a', cwd: d, tool_name: 'Workflow', tool_input: { scriptPath: '.cc-code/.runtime/workflows/build.workflow.js', args: { anything: true } } }), null);
  assert.equal(hook('workflow-dispatch', { session_id: 'sess-a', cwd: d, tool_name: 'Workflow', tool_input: { scriptPath: 'other/project.workflow.js', args: {} } }), null);
  assert.equal(hook('workflow-dispatch', { session_id: 'sess-a', cwd: d, tool_name: 'Bash', tool_input: { scriptPath: CHAIN_SCRIPT, args: {} } }), null);
  assert.equal(claimFiles(d).length, 0);

  const bare = tempProject({ init: false });
  assert.equal(hook('workflow-dispatch', { session_id: 'sess-a', cwd: bare, tool_name: 'Workflow', tool_input: { scriptPath: CHAIN_SCRIPT, args: { mode: 'feature' } } }), null);
  assert.equal(hook('session-end', { session_id: 'sess-a', cwd: bare }), null);
});

test('SessionEnd 释放本人占用，正常换会话恢复；异常遗留只能人工核对并安全释放', () => {
  const { d, args, state } = confirmed();
  assert.equal(hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-a' })), null);
  assert.equal(claimFiles(d).length, 1);

  assert.equal(hook('session-end', { session_id: 'sess-a', cwd: d }), null);
  assert.equal(claimFiles(d).length, 0);

  assert.equal(hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-b' })), null);
  assert.equal(claimFiles(d).length, 1);

  assert.equal(hook('session-end', { session_id: 'sess-a', cwd: d }), null);
  assert.equal(claimFiles(d).length, 1, '其他会话的 SessionEnd 不得释放 B 的占用');

  const file = claimFiles(d)[0];
  const claim = JSON.parse(fs.readFileSync(file, 'utf8'));
  claim.claimedAt = '2000-01-01T00:00:00.000Z';
  fs.writeFileSync(file, `${JSON.stringify(claim, null, 2)}\n`);
  const oldButAlive = hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-c' }));
  assert.match(denyReason(oldButAlive), /不会按时间自动抢占/);
  assert.equal(claimFiles(d).length, 1);

  const inspect = cli(['inspect', '--root', d]);
  assert.equal(inspect.status, 0, inspect.stderr);
  const snapshot = JSON.parse(inspect.stdout);
  assert.equal(snapshot.taskId, state.taskId);
  assert.equal(snapshot.claims.length, 1);
  assert.equal(snapshot.claims[0].claim.sessionId, 'sess-b');

  const wrong = cli(['release', '--root', d, '--task', state.taskId, '--session', 'sess-c']);
  assert.notEqual(wrong.status, 0);
  assert.match(wrong.stderr, /不匹配/);
  assert.equal(claimFiles(d).length, 1);

  const right = cli(['release', '--root', d, '--task', state.taskId, '--session', 'sess-b']);
  assert.equal(right.status, 0, right.stderr);
  assert.match(right.stdout, /RELEASED=/);
  assert.equal(claimFiles(d).length, 0);

  assert.equal(hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-c' })), null);
  assert.equal(claimFiles(d).length, 1);
});

test('check-fix（检测中）换会话：SessionEnd 后同一 taskId 可由新会话独占领取', () => {
  const { d, args, state } = confirmedDebug();
  assert.equal(state.stage, 'checking');
  assert.equal(hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-a', mode: 'debug' })), null);
  assert.equal(claimFiles(d).length, 1);

  const dup = hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-b', mode: 'debug' }));
  assert.match(denyReason(dup), /sess-a/);

  assert.equal(hook('session-end', { session_id: 'sess-a', cwd: d }), null);
  assert.equal(hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-b', mode: 'debug' })), null);
  const file = claimFiles(d)[0];
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).taskId, state.taskId);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).sessionId, 'sess-b');
  assert.equal(hook('session-end', { session_id: 'sess-b', cwd: d }), null);
  assert.equal(claimFiles(d).length, 0);
});

test('完成或阻塞后下一次钩子观察自动清理旧占用；损坏记录保守拒绝并交人', () => {
  const { d, args, state } = confirmed();
  assert.equal(hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-a' })), null);
  assert.equal(claimFiles(d).length, 1);
  const blocked = node('state.mjs', ['advance', 'blocked', '--note', '测试结束'], d);
  assert.equal(blocked.code, 0, blocked.out);
  const afterDone = hook('workflow-dispatch', dispatchInput(d, args, { session: 'sess-b' }));
  assert.match(denyReason(afterDone), /当前阶段 blocked/);
  assert.equal(claimFiles(d).length, 0, '阻塞态回收旧领取记录');

  const { d: d2, args: a2, state: s2 } = confirmed();
  assert.equal(hook('workflow-dispatch', dispatchInput(d2, a2, { session: 'sess-a' })), null);
  const file = claimFiles(d2)[0];
  fs.writeFileSync(file, '{坏记录');
  const broken = hook('workflow-dispatch', dispatchInput(d2, a2, { session: 'sess-b' }));
  assert.match(denyReason(broken), /损坏/);
  assert.ok(fs.existsSync(file), '损坏记录不得被自动覆盖');
  const refused = cli(['release', '--root', d2, '--task', s2.taskId, '--session', 'sess-a']);
  assert.notEqual(refused.status, 0);
  assert.ok(fs.existsSync(file));
  fs.rmSync(file);
  assert.equal(hook('workflow-dispatch', dispatchInput(d2, a2, { session: 'sess-b' })), null);
  assert.equal(claimFiles(d2).length, 1);
});

test('并发同时派发同一任务：原子领取保证只有一个会话成功', async () => {
  const { d, args, state } = confirmed();
  const sessions = ['race-a', 'race-b', 'race-c', 'race-d'];
  const results = await Promise.all(sessions.map(session => hookAsync('workflow-dispatch', dispatchInput(d, args, { session }))));
  const allowed = results.map((r, i) => (r === null ? sessions[i] : null)).filter(Boolean);
  const denied = results.filter(r => r !== null);
  assert.equal(allowed.length, 1, `只能有一个会话成功：${JSON.stringify(results)}`);
  assert.equal(denied.length, sessions.length - 1);
  for (const r of denied) denyReason(r);
  const files = claimFiles(d);
  assert.equal(files.length, 1);
  const claim = JSON.parse(fs.readFileSync(files[0], 'utf8'));
  assert.equal(claim.sessionId, allowed[0]);
  assert.equal(claim.taskId, state.taskId);
});
