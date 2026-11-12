#!/usr/bin/env node
/**
 * hook 强制层自测 — H1 注入 / H2 并发改写 / H3 收工对账 / hooks.json 注册（零依赖）
 * 用法: node tests/hooks.test.mjs   全过打印 PASS，任一失败非零退出。
 * 不依赖真实 harness：直接 spawn 各 hook 脚本，喂构造好的 stdin JSON，断言 stdout JSON。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOKS = {
  inject: path.join(ROOT, 'hooks', 'profile-inject.mjs'),
  rewrite: path.join(ROOT, 'hooks', 'concurrency-rewrite.mjs'),
  reconcile: path.join(ROOT, 'hooks', 'stop-reconcile.mjs'),
  json: path.join(ROOT, 'hooks', 'hooks.json')
};

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(actual, expected, msg) {
  assert(actual === expected, `${msg || 'eq'}: 实际 ${JSON.stringify(actual)} 期望 ${JSON.stringify(expected)}`);
}
function same(actual, expected, msg) {
  eq(JSON.stringify(actual), JSON.stringify(expected), msg || 'deep-eq');
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-'));
const HOME = path.join(TMP, 'home');
fs.mkdirSync(HOME, { recursive: true });
let n = 0;

function project() {
  const root = path.join(TMP, `p${++n}`);
  fs.mkdirSync(root, { recursive: true });
  return root;
}
function put(root, rel, content) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}
function sha(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}
function ledger(root, records) {
  put(root, '.cc-code/.runtime/spec-write/ledger.jsonl',
    records.map((r) => JSON.stringify({
      time: new Date().toISOString(),
      role: 'architect',
      action: 'replace-section',
      ...r
    })).join('\n') + '\n');
}
function runHook(script, input, root, { raw = null } = {}) {
  const payload = raw === null ? JSON.stringify(input) : raw;
  const r = spawnSync(process.execPath, [script], {
    input: payload,
    encoding: 'utf8',
    timeout: 20000,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: root,
      CC_CODE_HOME: path.join(HOME, '.cc-code')
    }
  });
  let json = null;
  let parseError = '';
  try { json = JSON.parse((r.stdout || '').trim()); } catch (e) { parseError = e.message; }
  return { r, json, parseError, stdout: r.stdout || '', stderr: r.stderr || '' };
}
function okJson(res, label) {
  eq(res.r.status, 0, `${label} exit`);
  assert(res.json !== null, `${label} stdout 不是合法 JSON：${JSON.stringify(res.stdout)} ${res.parseError}`);
  return res.json;
}

/* ---------- H2 并发改写 ---------- */

test('H2 Workflow 输入 concurrency=10、档案 7 → 改为 7 且其它字段保留', () => {
  const root = project();
  put(root, '.cc-code/.runtime/profile.env', "CC_CODE_CONCURRENCY='7'\n");
  const input = {
    hook_event_name: 'PreToolUse',
    tool_name: 'Workflow',
    tool_input: {
      workflowId: 'w-1',
      extra: { a: 1 },
      args: { concurrency: 10, modules: ['m1', 'm2'], name: 'run' }
    }
  };
  const json = okJson(runHook(HOOKS.rewrite, input, root), 'H2 rewrite');
  eq(json.hookSpecificOutput.hookEventName, 'PreToolUse', 'hookEventName');
  eq(json.hookSpecificOutput.updatedInput.args.concurrency, 7, 'concurrency');
  same(json.hookSpecificOutput.updatedInput.args.modules, ['m1', 'm2'], 'args.modules 保留');
  eq(json.hookSpecificOutput.updatedInput.args.name, 'run', 'args.name 保留');
  eq(json.hookSpecificOutput.updatedInput.workflowId, 'w-1', '顶层 workflowId 保留');
  same(json.hookSpecificOutput.updatedInput.extra, { a: 1 }, '顶层 extra 保留');
  eq(json.hookSpecificOutput.permissionDecision, undefined, '不附带 permissionDecision');
});

test('H2 非 Workflow 工具 → {}', () => {
  const root = project();
  put(root, '.cc-code/.runtime/profile.env', 'CC_CODE_CONCURRENCY=7\n');
  const json = okJson(runHook(HOOKS.rewrite, {
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'ls', concurrency: 10 }
  }, root), 'H2 bash');
  same(json, {}, '非 Workflow 放行');
});

test('H2 tool_input 无 args → {}', () => {
  const root = project();
  const json = okJson(runHook(HOOKS.rewrite, {
    hook_event_name: 'PreToolUse',
    tool_name: 'Workflow',
    tool_input: { workflowId: 'w' }
  }, root), 'H2 no args');
  same(json, {}, '无 args 放行');
});

test('H2 args 非对象 → {}', () => {
  const root = project();
  const json = okJson(runHook(HOOKS.rewrite, {
    hook_event_name: 'PreToolUse',
    tool_name: 'Workflow',
    tool_input: { args: ['x'] }
  }, root), 'H2 args array');
  same(json, {}, 'args 非对象放行');
});

test('H2 档案缺失 → concurrency 回退 3', () => {
  const root = project();
  const json = okJson(runHook(HOOKS.rewrite, {
    hook_event_name: 'PreToolUse',
    tool_name: 'Workflow',
    tool_input: { args: { concurrency: 10 } }
  }, root), 'H2 fallback');
  eq(json.hookSpecificOutput.updatedInput.args.concurrency, 3, '回退并发');
});

/* ---------- H3 收工对账 ---------- */

function stopInput(extra = {}) {
  return {
    hook_event_name: 'SubagentStop',
    agent_type: 'cc-code:dev',
    agent_id: 'agent-a',
    stop_hook_active: false,
    ...extra
  };
}

test('H3 active 文件被直接改（当前哈希 ≠ 台账最后 after）→ decision=block', () => {
  const root = project();
  put(root, '.cc-code/active/prd.md', '# 新内容\n');
  ledger(root, [
    { file: '.cc-code/active/prd.md', before: sha('# 原始\n'), after: sha('# 旧内容\n') }
  ]);
  const json = okJson(runHook(HOOKS.reconcile, stopInput(), root), 'H3 bypass');
  eq(json.decision, 'block', 'decision');
  assert(typeof json.reason === 'string' && json.reason.includes('prd.md'), `reason 指向文件：${json.reason}`);
  assert(json.reason.length <= 500, `reason ≤500，实际 ${json.reason.length}`);
});

test('H3 stop_hook_active=true → {}', () => {
  const root = project();
  put(root, '.cc-code/active/prd.md', '# 新内容\n');
  ledger(root, [
    { file: '.cc-code/active/prd.md', before: sha('a'), after: sha('# 旧内容\n') }
  ]);
  const json = okJson(runHook(HOOKS.reconcile, stopInput({ stop_hook_active: true }), root), 'H3 active');
  same(json, {}, '被打回后放行');
});

test('H3 台账与 active 一致 → {}', () => {
  const root = project();
  const body = '# 一致\n';
  put(root, '.cc-code/active/prd.md', body);
  ledger(root, [
    { file: '.cc-code/active/prd.md', before: sha('a'), after: sha(body) }
  ]);
  const json = okJson(runHook(HOOKS.reconcile, stopInput(), root), 'H3 pass');
  same(json, {}, '一致放行');
});

test('H3 同一 agent_id 只拦一次，第二次放行', () => {
  const root = project();
  put(root, '.cc-code/active/prd.md', 'changed\n');
  ledger(root, [
    { file: '.cc-code/active/prd.md', before: sha('a'), after: sha('b') }
  ]);
  const first = okJson(runHook(HOOKS.reconcile, stopInput({ agent_id: 'agent-once' }), root), 'H3 first');
  eq(first.decision, 'block', '第一次拦截');
  const second = okJson(runHook(HOOKS.reconcile, stopInput({ agent_id: 'agent-once' }), root), 'H3 second');
  same(second, {}, '第二次放行');
});

test('H3 台账缺失 → {}（无法判定）', () => {
  const root = project();
  put(root, '.cc-code/active/prd.md', 'anything\n');
  const json = okJson(runHook(HOOKS.reconcile, stopInput(), root), 'H3 no ledger');
  same(json, {}, '无台账放行');
});

test('H3 非目标角色 → {}', () => {
  const root = project();
  put(root, '.cc-code/active/prd.md', 'changed\n');
  ledger(root, [
    { file: '.cc-code/active/prd.md', before: sha('a'), after: sha('b') }
  ]);
  const json = okJson(runHook(HOOKS.reconcile, stopInput({ agent_type: 'general-purpose' }), root), 'H3 role');
  same(json, {}, '非目标角色放行');
});

test('H3 哈希链断裂 → decision=block', () => {
  const root = project();
  const body = '# final\n';
  put(root, '.cc-code/active/data.md', body);
  ledger(root, [
    { file: '.cc-code/active/data.md', before: sha('start'), after: sha('mid') },
    { file: '.cc-code/active/data.md', before: sha('someone-else'), after: sha(body) }
  ]);
  const json = okJson(runHook(HOOKS.reconcile, stopInput({ agent_id: 'agent-chain' }), root), 'H3 chain');
  eq(json.decision, 'block', '链断拦截');
  assert(json.reason.includes('哈希链断裂'), `reason 说明链断：${json.reason}`);
});

test('H3 直接写者 tasks.md 不在核对范围 → {}', () => {
  const root = project();
  put(root, '.cc-code/active/tasks.md', '| 任务号 |\n| T1 | 完成 |\n');
  ledger(root, [
    { file: '.cc-code/active/tasks.md', before: sha('a'), after: sha('b') }
  ]);
  const json = okJson(runHook(HOOKS.reconcile, stopInput({ agent_id: 'agent-tasks' }), root), 'H3 tasks');
  same(json, {}, 'tasks-plan 直接改状态列不误拦');
});

/* ---------- H1 档案注入 ---------- */

test('H1 agent_type=dev 且有 dev 节 → additionalContext 含并发值', () => {
  const root = project();
  put(root, '.cc-code/.runtime/profile.env', "CC_CODE_CONCURRENCY='9'\n");
  put(root, '.cc-code/.runtime/profile.effective.md', [
    '# 场域档案（本次生效值）',
    '',
    '## dev',
    '',
    '| 键 | 生效值 |',
    '| :--- | :--- |',
    '| paths.testRoot | .cc-code/test |',
    '',
    '## checker',
    '',
    '| 键 | 生效值 |',
    '| :--- | :--- |',
    '| paths.testRoot | test/ |',
    ''
  ].join('\n'));
  const json = okJson(runHook(HOOKS.inject, {
    hook_event_name: 'SubagentStart',
    agent_type: 'cc-code:dev',
    agent_id: 'h1'
  }, root), 'H1 dev');
  eq(json.hookSpecificOutput.hookEventName, 'SubagentStart', 'hookEventName');
  const context = json.hookSpecificOutput.additionalContext;
  assert(typeof context === 'string' && context.includes('9'), `含并发值：${context}`);
  assert(context.includes('dev'), `含角色名：${context}`);
  assert(!context.includes('| test/ |'), '不混入其它角色节');
  assert(context.length <= 800, `≤800 字符，实际 ${context.length}`);
});

test('H1 角色节缺失（curator）→ 通用摘要含并发 / 轮数 / 注释', () => {
  const root = project();
  put(root, '.cc-code/.runtime/profile.effective.md', '# 场域档案\n\n## dev\n\n| 键 | 生效值 |\n');
  put(root, '.cc-code/.runtime/profile.env', [
    "CC_CODE_CONCURRENCY='6'",
    "CC_CODE_ROUNDS_CHECKFIX='4'",
    "CC_CODE_ROUNDS_UIUX='5'",
    "CC_CODE_ROUNDS_REVIEW='2'",
    "CC_CODE_COMMENTS='off'"
  ].join('\n') + '\n');
  const json = okJson(runHook(HOOKS.inject, {
    hook_event_name: 'SubagentStart',
    agent_type: 'cc-code:curator',
    agent_id: 'h1-cur'
  }, root), 'H1 curator');
  const context = json.hookSpecificOutput.additionalContext;
  assert(context.includes('并发上限：6'), `通用摘要并发：${context}`);
  assert(context.includes('checkfix 4'), `通用摘要轮数：${context}`);
  assert(context.includes('注释：off'), `通用摘要注释：${context}`);
});

test('H1 SessionStart → 通用摘要注入', () => {
  const root = project();
  put(root, '.cc-code/.runtime/profile.effective.md', '# 场域档案\n\n## dev\n\n| 键 | 生效值 |\n');
  put(root, '.cc-code/.runtime/profile.env', 'CC_CODE_CONCURRENCY=4\n');
  const json = okJson(runHook(HOOKS.inject, {
    hook_event_name: 'SessionStart',
    source: 'startup'
  }, root), 'H1 session');
  eq(json.hookSpecificOutput.hookEventName, 'SessionStart', 'hookEventName');
  assert(json.hookSpecificOutput.additionalContext.includes('并发上限：4'), '含并发');
});

test('H1 effective.md 缺失且非 cc-code 项目 → {} 且 exit 0', () => {
  const root = project();
  const res = runHook(HOOKS.inject, {
    hook_event_name: 'SubagentStart',
    agent_type: 'cc-code:dev',
    agent_id: 'h1-missing'
  }, root);
  const json = okJson(res, 'H1 missing');
  same(json, {}, '缺失放行');
});

test('H1 非法 stdin → {} 且 exit 0', () => {
  const root = project();
  const res = runHook(HOOKS.inject, null, root, { raw: 'not json' });
  const json = okJson(res, 'H1 bad stdin');
  same(json, {}, '异常兜底');
});

/* ---------- hooks.json 注册 ---------- */

test('hooks.json 合法且原 Stop 项仍在，新事件已注册', () => {
  const raw = fs.readFileSync(HOOKS.json, 'utf8');
  const config = JSON.parse(raw);
  assert(config.hooks && typeof config.hooks === 'object', '有 hooks');
  assert(Array.isArray(config.hooks.Stop) && config.hooks.Stop.length === 1, '原 Stop 项保留');
  const stopCommand = config.hooks.Stop[0].hooks[0].command;
  eq(stopCommand, 'bash "${CLAUDE_PLUGIN_ROOT}/hooks/curator-reminder.sh"', 'Stop 命令未改');
  for (const event of ['SessionStart', 'SubagentStart', 'PreToolUse', 'SubagentStop']) {
    assert(Array.isArray(config.hooks[event]) && config.hooks[event].length > 0, `${event} 已注册`);
  }
  eq(config.hooks.PreToolUse[0].matcher, 'Workflow', 'PreToolUse matcher');
  const commands = Object.values(config.hooks).flat()
    .flatMap((group) => group.hooks || [])
    .map((h) => h.command);
  const files = commands.map((cmd) => {
    const m = cmd.match(/hooks\/([A-Za-z0-9_-]+\.(?:mjs|sh))/);
    return m ? m[1] : '';
  }).filter(Boolean);
  for (const name of ['profile-inject.mjs', 'concurrency-rewrite.mjs', 'stop-reconcile.mjs', 'curator-reminder.sh']) {
    assert(files.includes(name), `${name} 已挂载`);
    assert(fs.existsSync(path.join(ROOT, 'hooks', name)), `${name} 文件存在`);
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);