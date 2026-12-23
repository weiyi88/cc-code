import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PLUGIN, tempProject, seedPrd, node, write, plan, INDEX, MODULE } from './helpers.mjs';

const HOOK = path.join(PLUGIN, 'hooks', 'chain.mjs');
const STATE = path.join(PLUGIN, 'scripts', 'state.mjs');
const STANDARDS_HEAD = '# 检测标准\n';

function hook(event, input) {
  const r = spawnSync('node', [HOOK, event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  assert.equal(r.status, 0, `钩子必须永远 exit 0：${r.stderr}`);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

const goodMvp = () => plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') } });
const debugPlan = () => plan({
  chain: 'plan-debug',
  exec: 'check-fix',
  extra: '## 修复方案\n\n| 项 | 内容 |\n| --- | --- |\n| 问题在哪 | a.ts:1 |\n',
  blocks: { 'prd/LG-登录.md': MODULE('LG', '登录', [['正常'], ['出错'], ['边界']]) },
});

function interrupted(d = tempProject()) {
  node('state.mjs', ['start', 'plan-mvp'], d);
  const draft = write(d, 'draft.md', goodMvp());
  fs.rmSync(path.join(d, '.cc-code/plans'), { recursive: true, force: true });
  write(d, '.cc-code/plans', 'not a directory\n');
  const failed = node('state.mjs', ['submit', draft], d);
  assert.notEqual(failed.code, 0, failed.out);
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s.stage, 'standards');
  assert.equal(s.approvalMode, 'single-v1');
  return { d, draft };
}

test('非 cc-code 项目、空闲阶段：所有事件都静默', () => {
  const bare = tempProject({ init: false });
  for (const e of ['session', 'prompt', 'plan-check', 'plan-approved', 'stop']) assert.equal(hook(e, { cwd: bare }), null);
  const d = tempProject();
  for (const e of ['session', 'prompt', 'stop']) assert.equal(hook(e, { cwd: d }), null);
  assert.equal(hook('plan-check', { cwd: d, tool_input: { plan: '随便' } }), null);
});

test('规划中：发消息注入阶段；草稿不完整或链路不一致被拒绝且状态保持规划中', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  assert.match(hook('prompt', { cwd: d }).hookSpecificOutput.additionalContext, /阶段：规划中/);
  const bad = hook('plan-check', { cwd: d, tool_input: { plan: plan({ chain: 'plan-mvp', exec: 'agent-mvp', logic: false, blocks: { 'prd/_index.md': INDEX() } }) } });
  assert.equal(bad.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(bad.hookSpecificOutput.permissionDecisionReason, /缺少「逻辑图」/);
  const other = hook('plan-check', { cwd: d, tool_input: { plan: plan({ blocks: { 'prd/LG-登录.md': MODULE('LG', '登录') } }) } });
  assert.match(other.hookSpecificOutput.permissionDecisionReason, /链路是 plan-feature，当前进行中的是 plan-mvp/);
  assert.equal(hook('plan-check', { cwd: d, tool_input: { plan: goodMvp() } }), null);
  const invalid = node('state.mjs', ['submit', write(d, 'invalid.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', logic: false, blocks: { 'prd/_index.md': INDEX() } }))], d);
  assert.notEqual(invalid.code, 0);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'planning');
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/pending-plan.md')), false);
});

test('一次确认钩子：ExitPlanMode 一次成功直接写入 PRD 与执行参数，标准文件只读，二次批准被拒绝', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')), false);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/base.json')), false);
  const plansDir = path.join(d, '.cc-code/plans');
  assert.equal(fs.existsSync(plansDir) ? fs.readdirSync(plansDir).filter(n => n.endsWith('.md')).length : 0, 0);

  const first = hook('plan-approved', { cwd: d, tool_response: { plan: goodMvp(), filePath: '/tmp/x.md' } });
  const ctx1 = first.hookSpecificOutput.additionalContext;
  assert.match(ctx1, /^SUBMIT=ok EXEC=agent-mvp ARCHIVE=\S+/m);
  assert.match(ctx1, /本轮立即调用 Workflow[\s\S]*检测员先[\s\S]*检测脚本[\s\S]*视觉方案[\s\S]*spec\.mjs preflight[\s\S]*只有 PREFLIGHT=ok 才继续开发/);
  assert.doesNotMatch(ctx1, /先运行 node .*preflight|PREFLIGHT=ok 后立即调用|不调用 Workflow/);
  assert.match(ctx1, /^EXEC=ok mode=mvp$/m);
  const args = JSON.parse(ctx1.match(/^ARGS=(.*)$/m)[1]);
  assert.equal(args.chain, 'plan-mvp');
  assert.match(node('state.mjs', ['line'], d).out, /阶段：执行中/);

  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s.stage, 'executing');
  assert.equal(s.exec, 'agent-mvp');
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/_index.md')));
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')));
  assert.match(fs.readFileSync(path.join(d, '.cc-code/prd/LG-登录.md'), 'utf8'), /A-LG-1/);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/base.json')));
  assert.equal(fs.readFileSync(path.join(d, s.plan), 'utf8'), goodMvp());
  assert.equal(fs.readdirSync(plansDir).filter(n => n.endsWith('.md')).length, 1);
  const stdPath = path.join(d, '.cc-code/.runtime/standards.md');
  assert.ok(fs.existsSync(stdPath));
  assert.ok(fs.readFileSync(stdPath, 'utf8').startsWith(STANDARDS_HEAD));

  const deniedStd = hook('write-check', { cwd: d, agent_type: 'cc-code:dev', tool_input: { file_path: '.cc-code/.runtime/standards.md' } });
  assert.equal(deniedStd.hookSpecificOutput.permissionDecision, 'deny');

  assert.equal(hook('plan-approved', { cwd: d, tool_response: { plan: goodMvp() } }), null);
  assert.equal(hook('plan-check', { cwd: d, tool_response: { plan: goodMvp() } }), null);
  const after = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(after.taskId, s.taskId);
  assert.equal(after.plan, s.plan);
  assert.equal(fs.readdirSync(plansDir).filter(n => n.endsWith('.md')).length, 1);
  assert.notEqual(node('state.mjs', ['submit', write(d, 'again.md', goodMvp())], d).code, 0);

  assert.equal(hook('stop', { cwd: d, background_tasks: [] }).decision, 'block');
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'shell', status: 'running' }] }).decision, 'block');
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'workflow', status: 'running' }] }), null);
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'subagent', status: 'running' }] }), null);
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'workflow', status: 'completed' }] }).decision, 'block');
  assert.match(hook('session', { cwd: d }).hookSpecificOutput.additionalContext, /status\.md/);
});

test('plan-debug 一次确认后注入调用 check-fix；无实测证据不能直接完成或停下', () => {
  const d = tempProject();
  seedPrd(d);
  node('state.mjs', ['start', 'plan-debug'], d);
  const once = hook('plan-approved', { cwd: d, tool_response: { plan: debugPlan() } });
  const ctx = once.hookSpecificOutput.additionalContext;
  assert.match(ctx, /^SUBMIT=ok EXEC=check-fix ARCHIVE=\S+/m);
  assert.match(ctx, /本轮立即调用 Workflow[\s\S]*EXEC=ok mode=debug\nARGS=\{/);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：检测中/);
  assert.ok(fs.readFileSync(path.join(d, '.cc-code/.runtime/standards.md'), 'utf8').startsWith(STANDARDS_HEAD));
  const done = node('state.mjs', ['advance', 'done'], d);
  assert.notEqual(done.code, 0);
  assert.match(done.out, /STATE=refused/);
  assert.equal(hook('stop', { cwd: d, background_tasks: [] }).decision, 'block');
});

test('应用写入失败才留检测标准核定中与 single-v1，冻结原稿保留且拒绝二次确认', () => {
  const { d } = interrupted();
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s.stage, 'standards');
  assert.equal(s.approvalMode, 'single-v1');
  assert.equal(s.exec, '');
  assert.equal(s.plan, '');
  assert.match(node('state.mjs', ['line'], d).out, /阶段：检测标准核定中/);
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/.runtime/pending-plan.md'), 'utf8'), goodMvp());
  const stdPath = path.join(d, '.cc-code/.runtime/standards.md');
  assert.ok(fs.existsSync(stdPath));
  const standards = fs.readFileSync(stdPath, 'utf8');
  assert.ok(standards.startsWith(STANDARDS_HEAD));

  const deniedStd = hook('write-check', { cwd: d, agent_type: 'cc-code:dev', tool_input: { file_path: '.cc-code/.runtime/standards.md' } });
  assert.equal(deniedStd.hookSpecificOutput.permissionDecision, 'deny');

  const check = hook('plan-check', { cwd: d, tool_response: { plan: standards } });
  assert.equal(check.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(check.hookSpecificOutput.permissionDecisionReason, /resume|核定中|不允许|拒绝/);
  const approved = hook('plan-approved', { cwd: d, tool_response: { plan: standards } });
  if (approved) assert.doesNotMatch(JSON.stringify(approved), /SUBMIT=ok/);
  const again = node('state.mjs', ['submit', write(d, 'std.md', standards)], d);
  assert.notEqual(again.code, 0);
  const after = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(after.stage, 'standards');
  assert.equal(after.exec, '');
  assert.equal(after.plan, '');
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/.runtime/pending-plan.md'), 'utf8'), goodMvp());
});

test('中断续核只允许纯 resume：未授权、无标记提示 reset、拼接命令与漂移全部拒绝，修复后一次成功', () => {
  const resumeCmd = `node "${STATE}" resume`;
  const deniedReason = v => {
    assert.ok(v, '应当返回拒绝 JSON');
    assert.equal(v.hookSpecificOutput.permissionDecision, 'deny');
    return v.hookSpecificOutput.permissionDecisionReason;
  };

  const p = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], p);
  assert.match(deniedReason(hook('submission', { cwd: p, session_id: 's1', tool_input: { command: resumeCmd } })), /resume|核定中|未授权|不允许|拒绝/);
  assert.notEqual(node('state.mjs', ['resume'], p).code, 0);
  assert.equal(JSON.parse(node('state.mjs', ['get'], p).out).stage, 'planning');

  const bare = interrupted().d;
  const sjPath = path.join(bare, '.cc-code/.runtime/state.json');
  const sj = JSON.parse(fs.readFileSync(sjPath, 'utf8'));
  delete sj.approvalMode;
  fs.writeFileSync(sjPath, `${JSON.stringify(sj, null, 2)}\n`);
  assert.match(deniedReason(hook('submission', { cwd: bare, session_id: 's1', tool_input: { command: resumeCmd } })), /reset/i);
  const noMarkCli = node('state.mjs', ['resume'], bare);
  assert.notEqual(noMarkCli.code, 0);
  assert.match(noMarkCli.out, /reset/i);
  const bareStandards = fs.readFileSync(path.join(bare, '.cc-code/.runtime/standards.md'), 'utf8');
  assert.match(deniedReason(hook('plan-check', { cwd: bare, tool_response: { plan: bareStandards } })), /reset|核定中|不允许|拒绝/);

  const { d } = interrupted();
  assert.equal(hook('submission', { cwd: d, session_id: 's1', tool_input: { command: resumeCmd } }), null);
  for (const cmd of [
    `${resumeCmd} && echo pwned`,
    `${resumeCmd}; echo pwned`,
    `${resumeCmd} | cat`,
    `${resumeCmd} --force`,
    `echo pre && ${resumeCmd}`,
    `sh -c "${resumeCmd}"`,
  ]) {
    assert.match(deniedReason(hook('submission', { cwd: d, session_id: 's1', tool_input: { command: cmd } })), /纯|拼接|只允许|拒绝|resume/);
  }
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'standards');

  const pendingPath = path.join(d, '.cc-code/.runtime/pending-plan.md');
  const pending = fs.readFileSync(pendingPath, 'utf8');
  fs.appendFileSync(pendingPath, '\n漂移\n');
  const driftPending = node('state.mjs', ['resume'], d);
  assert.notEqual(driftPending.code, 0);
  assert.match(driftPending.out, /漂移|改动|不一致/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'standards');
  write(d, '.cc-code/.runtime/pending-plan.md', pending);

  const stdPath = path.join(d, '.cc-code/.runtime/standards.md');
  const std = fs.readFileSync(stdPath, 'utf8');
  fs.appendFileSync(stdPath, '\n改动\n');
  const driftStd = node('state.mjs', ['resume'], d);
  assert.notEqual(driftStd.code, 0);
  assert.match(driftStd.out, /漂移|改动|不一致|摘要/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'standards');
  write(d, '.cc-code/.runtime/standards.md', std);

  const extra = write(d, '.cc-code/prd/DRIFT-漂移.md', '# 漂移\n');
  const driftPrd = node('state.mjs', ['resume'], d);
  assert.notEqual(driftPrd.code, 0);
  assert.match(driftPrd.out, /漂移/);
  fs.rmSync(extra);

  fs.rmSync(path.join(d, '.cc-code/plans'), { force: true });
  const ok = node('state.mjs', ['resume'], d);
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /^SUBMIT=ok EXEC=agent-mvp ARCHIVE=\S+/m);
  assert.match(ok.out, /^EXEC=ok mode=mvp$/m);
  assert.equal(JSON.parse(ok.out.match(/^ARGS=(.*)$/m)[1]).chain, 'plan-mvp');
  const after = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(after.stage, 'executing');
  assert.equal(after.exec, 'agent-mvp');
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')));
  assert.ok(fs.existsSync(path.join(d, after.plan)));
  assert.equal(fs.readFileSync(stdPath, 'utf8'), std);

  assert.notEqual(node('state.mjs', ['resume'], d).code, 0);
  assert.match(deniedReason(hook('submission', { cwd: d, session_id: 's1', tool_input: { command: resumeCmd } })), /拒绝|resume|阶段/);
});

test('坏输入不报错', () => {
  const r = spawnSync('node', [HOOK, 'stop'], { input: '不是 JSON', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  assert.equal(r.status, 0);
  const bare = tempProject({ init: false });
  const r2 = spawnSync('node', [HOOK, 'unknown'], { input: JSON.stringify({ cwd: bare }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  assert.equal(r2.status, 0);
  assert.equal(r2.stdout, '');
});

test('回退确认只接受「确认需求」「需求没问题」，纯 submit 才执行一次确认，二次提交与拼接命令被拒绝', () => {
  const cwd = tempProject();
  const session_id = 'one';
  const prompt = text => hook('prompt', { cwd, session_id, prompt: text });
  const submitCmd = file => `node "$P/scripts/state.mjs" submit "${file}"`;
  const submit = (file, session = session_id) => hook('submission', { cwd, session_id: session, tool_input: { command: submitCmd(file) } });
  const denied = v => {
    assert.equal(v?.hookSpecificOutput?.permissionDecision, 'deny');
    return v.hookSpecificOutput.permissionDecisionReason;
  };
  node('state.mjs', ['start', 'plan-mvp'], cwd);
  const draft = write(cwd, '.cc-code/.runtime/plan-mvp.md', goodMvp());
  denied(submit(draft));
  prompt('请不要确认需求');
  denied(submit(draft));
  prompt('确认检测标准并执行');
  denied(submit(draft));
  prompt('批准');
  denied(submit(draft));
  prompt('确认需求');
  denied(submit(draft, 'other'));
  assert.equal(submit(draft), null);
  for (const cmd of [
    `node "$P/scripts/state.mjs" submit "${draft}" && echo pwned`,
    `node "$P/scripts/state.mjs" submit "${draft}"; echo pwned`,
    `node "$P/scripts/state.mjs" submit "${draft}" | cat`,
    `echo pre && node "$P/scripts/state.mjs" submit "${draft}"`,
  ]) denied(hook('submission', { cwd, session_id, tool_input: { command: cmd } }));
  fs.appendFileSync(draft, '\n');
  denied(submit(draft));
  prompt('需求没问题');
  assert.equal(submit(draft), null);
  prompt('等一下');
  denied(submit(draft));
  prompt('需求没问题');
  assert.equal(submit(draft), null);
  const first = node('state.mjs', ['submit', draft], cwd);
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /^SUBMIT=ok EXEC=agent-mvp ARCHIVE=\S+/m);
  assert.match(first.out, /^EXEC=ok mode=mvp$/m);
  assert.match(first.out, /^ARGS=/m);
  const standardsText = fs.readFileSync(path.join(cwd, '.cc-code/.runtime/standards.md'), 'utf8');
  assert.ok(standardsText.startsWith(STANDARDS_HEAD));
  const second = write(cwd, '.cc-code/.runtime/plan-mvp-standards.md', standardsText);
  prompt('确认检测标准并执行');
  denied(submit(second));
  assert.notEqual(node('state.mjs', ['submit', second], cwd).code, 0);
  assert.match(node('state.mjs', ['line'], cwd).out, /阶段：执行中/);
});

test('写入工具按阶段、角色、断言和批准路径拦截；预检前不写业务，标准文件只读', () => {
  const cwd = tempProject();
  const state = (...a) => node('state.mjs', a, cwd);
  const target = (file_path, agent_type) => hook('write-check', { cwd, agent_type, tool_input: { file_path } });
  const denied = v => assert.equal(v?.hookSpecificOutput?.permissionDecision, 'deny');
  const script = '.cc-code/test/check/LG/A-LG-1.mjs';
  const source = 'src/lg/new.js';
  const checker = 'cc-code:checker';
  const dev = 'cc-code:dev';
  const draft = write(cwd, '.cc-code/.runtime/plan-mvp.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: {
    'prd/_index.md': INDEX([['LG', '登录', '-', 'src/lg/', '待开发']]), 'prd/LG-登录.md': MODULE('LG', '登录'),
  } }));
  assert.equal(target(source), null);
  state('start', 'plan-mvp');
  assert.equal(target(draft), null);
  denied(target(source));
  denied(target(script, checker));
  denied(target('.cc-code/.runtime/standards.md'));
  assert.equal(state('submit', draft).code, 0);
  assert.ok(fs.readFileSync(path.join(cwd, '.cc-code/.runtime/standards.md'), 'utf8').startsWith(STANDARDS_HEAD));
  denied(target(draft));
  denied(target('.cc-code/.runtime/standards.md'));
  denied(target('.cc-code/.runtime/standards.md', checker));
  assert.notEqual(state('submit', '.cc-code/.runtime/standards.md').code, 0);
  denied(target(source, dev));
  denied(target(script, dev));
  denied(target('.cc-code/test/check/LG/A-LG-999.mjs', checker));
  assert.equal(target(script, checker), null);
  const body = "import { api, expect, run } from '../check-lib.mjs';\nrun(async () => { const r = await api('GET', '/health'); expect(r.status === 200, 200, r.status); });\n";
  for (const n of [1, 2]) write(cwd, `.cc-code/test/check/LG/A-LG-${n}.mjs`, body);
  const result = node('spec.mjs', ['preflight'], cwd);
  assert.equal(result.code, 0, result.out);
  assert.equal(target(source, dev), null);
  denied(target('src/lg/../other.js', dev));
  denied(target(source, checker));
  denied(target(source, 'cc-code:runner'));
  denied(target('.cc-code/prd/_index.md', dev));
  fs.mkdirSync(path.join(cwd, 'src/lg'), { recursive: true });
  fs.symlinkSync(cwd, path.join(cwd, 'src/lg/link'), 'dir');
  denied(target('src/lg/link/other.js', dev));
  write(cwd, script, body + '\n');
  denied(target(source, dev));
});

test('hooks.json 注册确认、派发与写入边界，且都指向 chain.mjs', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(cfg.hooks).sort(), ['PostToolUse', 'PreToolUse', 'SessionEnd', 'SessionStart', 'Stop', 'UserPromptSubmit']);
  assert.equal(cfg.hooks.PreToolUse[0].matcher, 'ExitPlanMode');
  assert.equal(cfg.hooks.PreToolUse[1].matcher, 'Workflow');
  assert.equal(cfg.hooks.PreToolUse[2].matcher, 'Write|Edit|NotebookEdit');
  assert.equal(cfg.hooks.PreToolUse[3].matcher, 'Bash');
  assert.equal(cfg.hooks.PostToolUse[0].matcher, 'ExitPlanMode');
  assert.match(cfg.description, /一次确认需求/);
  assert.match(cfg.description, /原子独占领取/);
  for (const list of Object.values(cfg.hooks)) for (const item of list) for (const h of item.hooks) assert.match(h.command, /hooks\/chain\.mjs" (session|prompt|plan-check|plan-approved|workflow-dispatch|write-check|submission|session-end|stop)$/);
});
