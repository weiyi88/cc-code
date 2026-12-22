import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PLUGIN, tempProject, seedPrd, node, write, plan, INDEX, MODULE } from './helpers.mjs';

const HOOK = path.join(PLUGIN, 'hooks', 'chain.mjs');
const STANDARDS_HEAD = '# 确认检测标准并执行\n';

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

function frozenBody() {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const r = node('state.mjs', ['submit', write(d, 'draft.md', goodMvp())], d);
  assert.equal(r.code, 0, r.out);
  return r.out.slice(r.out.indexOf(STANDARDS_HEAD));
}

test('非 cc-code 项目、空闲阶段：所有事件都静默', () => {
  const bare = tempProject({ init: false });
  for (const e of ['session', 'prompt', 'plan-check', 'plan-approved', 'stop']) assert.equal(hook(e, { cwd: bare }), null);
  const d = tempProject();
  for (const e of ['session', 'prompt', 'stop']) assert.equal(hook(e, { cwd: d }), null);
  assert.equal(hook('plan-check', { cwd: d, tool_input: { plan: '随便' } }), null);
});

test('规划中：发消息注入阶段；草稿不完整或链路不一致被拒绝', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  assert.match(hook('prompt', { cwd: d }).hookSpecificOutput.additionalContext, /阶段：规划中/);
  const bad = hook('plan-check', { cwd: d, tool_input: { plan: plan({ chain: 'plan-mvp', exec: 'agent-mvp', logic: false, blocks: { 'prd/_index.md': INDEX() } }) } });
  assert.equal(bad.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(bad.hookSpecificOutput.permissionDecisionReason, /缺少「逻辑图」/);
  const other = hook('plan-check', { cwd: d, tool_input: { plan: plan({ blocks: { 'prd/LG-登录.md': MODULE('LG', '登录') } }) } });
  assert.match(other.hookSpecificOutput.permissionDecisionReason, /链路是 plan-feature，当前进行中的是 plan-mvp/);
  assert.equal(hook('plan-check', { cwd: d, tool_input: { plan: goodMvp() } }), null);
});

test('两次确认钩子：第一次只冻结并返回完整第二份，第二次原样确认才写入与生成 Workflow 参数', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const first = hook('plan-approved', { cwd: d, tool_response: { plan: goodMvp(), filePath: '/tmp/x.md' } });
  const ctx1 = first.hookSpecificOutput.additionalContext;
  assert.match(ctx1, /^STANDARDS=ready$/m);
  const at = ctx1.indexOf(STANDARDS_HEAD);
  assert.ok(at >= 0);
  const body = ctx1.slice(at);
  assert.match(body, /^<!-- cc-code:standards v1 /m);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')), false);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/base.json')), false);
  const plans = path.join(d, '.cc-code/plans');
  assert.equal(fs.existsSync(plans) ? fs.readdirSync(plans).filter(n => n.endsWith('.md')).length : 0, 0);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：检测标准确认中/);
  assert.match(hook('prompt', { cwd: d }).hookSpecificOutput.additionalContext, /阶段：检测标准确认中/);
  assert.equal(hook('plan-check', { cwd: d, tool_response: { plan: body } }), null);

  const second = hook('plan-approved', { cwd: d, tool_response: { plan: body } });
  const ctx2 = second.hookSpecificOutput.additionalContext;
  assert.match(ctx2, /^SUBMIT=ok EXEC=agent-mvp ARCHIVE=/m);
  assert.match(ctx2, /本轮立即调用 Workflow[\s\S]*检测员先.*检测脚本.*视觉方案.*再运行.*spec\.mjs preflight[\s\S]*只有 PREFLIGHT=ok 才继续开发/);
  assert.doesNotMatch(ctx2, /先运行 node .*preflight|PREFLIGHT=ok 后立即调用|不调用 Workflow/);
  assert.match(ctx2, /^EXEC=ok mode=mvp\nARGS=\{.*"chain":"plan-mvp"/m);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')));
  assert.match(node('state.mjs', ['line'], d).out, /阶段：执行中/);
  assert.equal(fs.readFileSync(path.join(d, JSON.parse(node('state.mjs', ['get'], d).out).plan), 'utf8'), goodMvp());

  assert.equal(hook('stop', { cwd: d, background_tasks: [] }).decision, 'block');
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'shell', status: 'running' }] }).decision, 'block');
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'workflow', status: 'running' }] }), null);
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'subagent', status: 'running' }] }), null);
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'workflow', status: 'completed' }] }).decision, 'block');
  assert.match(hook('session', { cwd: d }).hookSpecificOutput.additionalContext, /status\.md/);
  assert.equal(hook('plan-approved', { cwd: d, tool_response: { plan: body } }), null);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：执行中/);
});

test('跳步与漂移：规划中提交第二份、检测标准确认中提交改写正文都被拒绝，状态与冻结原文保留', () => {
  const body = frozenBody();
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const skipCheck = hook('plan-check', { cwd: d, tool_response: { plan: body } });
  assert.equal(skipCheck.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(skipCheck.hookSpecificOutput.permissionDecisionReason, /拒绝跳过/);
  const skipApproved = hook('plan-approved', { cwd: d, tool_response: { plan: body } });
  assert.match(skipApproved.hookSpecificOutput.additionalContext, /冻结草案失败，阶段仍是「规划中」/);
  assert.match(skipApproved.hookSpecificOutput.additionalContext, /拒绝跳过/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'planning');
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/pending-plan.md')), false);

  const d2 = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d2);
  const ok = hook('plan-approved', { cwd: d2, tool_response: { plan: goodMvp() } });
  const goodBody = ok.hookSpecificOutput.additionalContext.slice(ok.hookSpecificOutput.additionalContext.indexOf(STANDARDS_HEAD));
  const drift = goodBody.replace('通过条件：', '通过条件: ');
  const check = hook('plan-check', { cwd: d2, tool_response: { plan: drift } });
  assert.equal(check.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(check.hookSpecificOutput.permissionDecisionReason, /第二份检测标准没通过核对/);
  assert.match(check.hookSpecificOutput.permissionDecisionReason, /漂移/);
  const out = hook('plan-approved', { cwd: d2, tool_response: { plan: drift } });
  assert.match(out.hookSpecificOutput.additionalContext, /第二次确认未通过，阶段仍是「检测标准确认中」/);
  assert.match(out.hookSpecificOutput.additionalContext, /漂移/);
  assert.match(out.hookSpecificOutput.additionalContext, /state\.mjs standards/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d2).out).stage, 'standards');
  assert.equal(fs.existsSync(path.join(d2, '.cc-code/prd/LG-登录.md')), false);
  assert.equal(fs.readFileSync(path.join(d2, '.cc-code/.runtime/pending-plan.md'), 'utf8'), goodMvp());

  const good = hook('plan-approved', { cwd: d2, tool_response: { plan: goodBody } });
  assert.match(good.hookSpecificOutput.additionalContext, /SUBMIT=ok EXEC=agent-mvp/);
  assert.ok(fs.existsSync(path.join(d2, '.cc-code/prd/LG-登录.md')));
});

test('第一份写入失败保持规划中；第二次写入失败保持检测标准确认中且冻结草案保留', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const bad = hook('plan-approved', { cwd: d, tool_response: { plan: plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: { 'prd/_index.md': INDEX() } }) } });
  assert.match(bad.hookSpecificOutput.additionalContext, /冻结草案失败，阶段仍是「规划中」/);
  assert.match(bad.hookSpecificOutput.additionalContext, /缺少/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'planning');
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/pending-plan.md')), false);

  const d2 = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d2);
  const first = node('state.mjs', ['submit', write(d2, 'draft.md', goodMvp())], d2);
  assert.equal(first.code, 0, first.out);
  const body = first.out.slice(first.out.indexOf(STANDARDS_HEAD));
  fs.rmSync(path.join(d2, '.cc-code/plans'), { recursive: true, force: true });
  write(d2, '.cc-code/plans', 'not a directory\n');
  const out = hook('plan-approved', { cwd: d2, tool_response: { plan: body } });
  assert.match(out.hookSpecificOutput.additionalContext, /第二次确认核对通过，但需求写入失败，阶段仍是「检测标准确认中」/);
  const s = JSON.parse(node('state.mjs', ['get'], d2).out);
  assert.equal(s.stage, 'standards');
  assert.equal(s.exec, '');
  assert.equal(s.plan, '');
  assert.equal(fs.readFileSync(path.join(d2, '.cc-code/.runtime/pending-plan.md'), 'utf8'), goodMvp());
});

test('plan-debug 两次确认后注入调用 check-fix；无实测证据不能直接完成或停下', () => {
  const d = tempProject();
  seedPrd(d);
  node('state.mjs', ['start', 'plan-debug'], d);
  const first = hook('plan-approved', { cwd: d, tool_response: { plan: debugPlan() } });
  const body = first.hookSpecificOutput.additionalContext.slice(first.hookSpecificOutput.additionalContext.indexOf(STANDARDS_HEAD));
  const second = hook('plan-approved', { cwd: d, tool_response: { plan: body } });
  assert.match(second.hookSpecificOutput.additionalContext, /本轮立即调用 Workflow[\s\S]*EXEC=ok mode=debug\nARGS=\{/);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：检测中/);
  const done = node('state.mjs', ['advance', 'done'], d);
  assert.notEqual(done.code, 0);
  assert.match(done.out, /STATE=refused/);
  assert.equal(hook('stop', { cwd: d, background_tasks: [] }).decision, 'block');
});

test('坏输入不报错', () => {
  const r = spawnSync('node', [HOOK, 'stop'], { input: '不是 JSON', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  assert.equal(r.status, 0);
  const bare = tempProject({ init: false });
  const r2 = spawnSync('node', [HOOK, 'unknown'], { input: JSON.stringify({ cwd: bare }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  assert.equal(r2.status, 0);
  assert.equal(r2.stdout, '');
});

test('回退确认只认同一会话、同一任务和当前稿件的明确人工回复', () => {
  const cwd = tempProject();
  const session_id = 'one';
  const prompt = text => hook('prompt', { cwd, session_id, prompt: text });
  const submit = (file, session = session_id) => hook('submission', { cwd, session_id: session, tool_input: { command: `node "$P/scripts/state.mjs" submit "${file}"` } });
  const denied = v => assert.equal(v?.hookSpecificOutput?.permissionDecision, 'deny');
  node('state.mjs', ['start', 'plan-mvp'], cwd);
  const draft = write(cwd, '.cc-code/.runtime/plan-mvp.md', goodMvp());
  denied(submit(draft));
  prompt('请不要确认需求');
  denied(submit(draft));
  prompt('确认需求');
  denied(submit(draft, 'other'));
  assert.equal(submit(draft), null);
  fs.appendFileSync(draft, '\n');
  denied(submit(draft));
  prompt('需求没问题');
  assert.equal(submit(draft), null);
  const first = node('state.mjs', ['submit', draft], cwd);
  assert.equal(first.code, 0, first.out);
  const second = write(cwd, '.cc-code/.runtime/plan-mvp-standards.md', first.out.slice(first.out.indexOf(STANDARDS_HEAD)));
  denied(submit(second));
  prompt('批准');
  denied(submit(second));
  prompt('确认检测标准并执行');
  assert.equal(submit(second), null);
  denied(submit(draft));
  prompt('等一下');
  denied(submit(second));
});

test('写入工具按阶段、角色、断言和批准路径拦截；预检前不写业务', () => {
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
  assert.equal(state('submit', draft).code, 0);
  denied(target(draft));
  denied(target('.cc-code/.runtime/standards.md'));
  denied(target(script, checker));
  assert.equal(state('submit', '.cc-code/.runtime/standards.md').code, 0);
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
  assert.match(cfg.description, /两次确认/);
  assert.match(cfg.description, /原子独占领取/);
  for (const list of Object.values(cfg.hooks)) for (const item of list) for (const h of item.hooks) assert.match(h.command, /hooks\/chain\.mjs" (session|prompt|plan-check|plan-approved|workflow-dispatch|write-check|submission|session-end|stop)$/);
});
