import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PLUGIN, tempProject, seedPrd, node, plan, INDEX, MODULE } from './helpers.mjs';

const HOOK = path.join(PLUGIN, 'hooks', 'chain.mjs');

function hook(event, input) {
  const r = spawnSync('node', [HOOK, event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  assert.equal(r.status, 0, `钩子必须永远 exit 0：${r.stderr}`);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

const goodMvp = () => plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') } });

test('非 cc-code 项目、空闲阶段：所有事件都静默', () => {
  const bare = tempProject({ init: false });
  for (const e of ['session', 'prompt', 'plan-check', 'plan-approved', 'stop']) assert.equal(hook(e, { cwd: bare }), null);
  const d = tempProject();
  for (const e of ['session', 'prompt', 'stop']) assert.equal(hook(e, { cwd: d }), null);
  assert.equal(hook('plan-check', { cwd: d, tool_input: { plan: '随便' } }), null);
});

test('规划中：发消息注入阶段；确认包不完整被拒绝并给出原因；链路不一致也拒绝', () => {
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

test('批准后：写入需求、存档、阶段变执行中、注入下一步；停下被拦，有工作流在跑时放行', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const out = hook('plan-approved', { cwd: d, tool_response: { plan: goodMvp(), filePath: '/tmp/x.md' } });
  assert.match(out.hookSpecificOutput.additionalContext, /本轮立即调用 Workflow.*chain\.workflow\.js/);
  assert.match(out.hookSpecificOutput.additionalContext, /^EXEC=ok mode=mvp\nARGS=\{.*"chain":"plan-mvp"/m);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')));
  assert.match(node('state.mjs', ['line'], d).out, /阶段：执行中/);
  assert.equal(hook('stop', { cwd: d, background_tasks: [] }).decision, 'block');
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'shell', status: 'running' }] }).decision, 'block');
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'workflow', status: 'running' }] }), null);
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'subagent', status: 'running' }] }), null);
  assert.equal(hook('stop', { cwd: d, background_tasks: [{ type: 'workflow', status: 'completed' }] }).decision, 'block');
  assert.match(hook('session', { cwd: d }).hookSpecificOutput.additionalContext, /status\.md/);
});

test('批准的计划写入失败：阶段保持规划中并提示原因', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const out = hook('plan-approved', { cwd: d, tool_response: { plan: plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: { 'prd/_index.md': INDEX() } }) } });
  assert.match(out.hookSpecificOutput.additionalContext, /写入失败，阶段仍是「规划中」/);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：规划中/);
});

test('plan-debug 批准后注入调用 check-fix；待 pr 阶段停下放行', () => {
  const d = tempProject();
  seedPrd(d);
  node('state.mjs', ['start', 'plan-debug'], d);
  const p = plan({ chain: 'plan-debug', exec: 'check-fix', extra: '## 修复方案\n\n| 项 | 内容 |\n| --- | --- |\n| 问题在哪 | a.ts:1 |\n', blocks: { 'prd/LG-登录.md': MODULE('LG', '登录', [['正常'], ['出错'], ['边界']]) } });
  assert.match(hook('plan-approved', { cwd: d, tool_response: { plan: p } }).hookSpecificOutput.additionalContext, /本轮立即调用 Workflow[\s\S]*EXEC=ok mode=debug\nARGS=\{/);
  node('state.mjs', ['advance', 'done'], d);
  assert.equal(hook('stop', { cwd: d, background_tasks: [] }), null);
});

test('坏输入不报错', () => {
  const r = spawnSync('node', [HOOK, 'stop'], { input: '不是 JSON', encoding: 'utf8' });
  assert.equal(r.status, 0);
  const r2 = spawnSync('node', [HOOK, 'unknown'], { input: '{}', encoding: 'utf8' });
  assert.equal(r2.status, 0);
  assert.equal(r2.stdout, '');
});

test('hooks.json 注册了五个事件，且都指向 chain.mjs', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(cfg.hooks).sort(), ['PostToolUse', 'PreToolUse', 'SessionStart', 'Stop', 'UserPromptSubmit']);
  assert.equal(cfg.hooks.PreToolUse[0].matcher, 'ExitPlanMode');
  assert.equal(cfg.hooks.PostToolUse[0].matcher, 'ExitPlanMode');
  for (const list of Object.values(cfg.hooks)) for (const h of list[0].hooks) assert.match(h.command, /hooks\/chain\.mjs" (session|prompt|plan-check|plan-approved|stop)$/);
});
