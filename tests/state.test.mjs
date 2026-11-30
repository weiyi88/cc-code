import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, node } from './helpers.mjs';

test('完整链路：规划 → 执行 → 检测 → 待 pr', () => {
  const d = tempProject();
  assert.match(node('state.mjs', ['line'], d).out, /无进行中的链路/);
  assert.match(node('state.mjs', ['start', 'plan-feature'], d).out, /STATE=planning/);
  assert.match(node('state.mjs', ['approve', 'agent-feature', 'plans/x.md'], d).out, /STATE=executing/);
  assert.equal(node('state.mjs', ['require', 'executing', '--exec', 'agent-feature'], d).code, 0);
  assert.equal(node('state.mjs', ['require', 'executing', '--exec', 'agent-mvp'], d).code, 1);
  assert.equal(node('state.mjs', ['require', 'checking'], d).code, 1);
  assert.match(node('state.mjs', ['advance', 'checking'], d).out, /STATE=checking/);
  assert.match(node('state.mjs', ['advance', 'done', '--note', '12/12 通过'], d).out, /STATE=done/);
  const status = fs.readFileSync(path.join(d, '.cc-code/status.md'), 'utf8');
  assert.match(status, /\| 阶段 \| 待 pr \|/);
  assert.match(status, /\| 最近结果 \| 12\/12 通过 \|/);
  assert.match(status, /\| 确认包存档 \| plans\/x\.md \|/);
});

test('plan-debug 批准后直接进入检测中', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-debug'], d);
  assert.match(node('state.mjs', ['approve', 'check-fix'], d).out, /STATE=checking EXEC=check-fix/);
  assert.equal(node('state.mjs', ['require', 'checking'], d).code, 0);
});

test('非法迁移一律拒绝', () => {
  const d = tempProject();
  assert.equal(node('state.mjs', ['approve', 'agent-mvp'], d).code, 1);
  assert.equal(node('state.mjs', ['advance', 'checking'], d).code, 1);
  node('state.mjs', ['start', 'plan-mvp'], d);
  assert.equal(node('state.mjs', ['advance', 'done'], d).code, 1);
  node('state.mjs', ['approve', 'agent-mvp'], d);
  assert.equal(node('state.mjs', ['advance', 'done'], d).code, 1);
  assert.match(node('state.mjs', ['start', 'plan-feature'], d).out, /还在执行中/);
  assert.equal(node('state.mjs', ['start', 'plan-feature', '--force'], d).code, 0);
  assert.equal(node('state.mjs', ['approve', 'agent-unknown'], d).code, 2);
  assert.equal(node('state.mjs', ['start', 'plan-x'], d).code, 2);
});

test('执行中可以直接变为待处理；reset 回到空闲；规划中可以重新开始', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  assert.equal(node('state.mjs', ['start', 'plan-feature'], d).code, 0);
  node('state.mjs', ['approve', 'agent-feature'], d);
  assert.match(node('state.mjs', ['advance', 'blocked', '--note', '工作流失败'], d).out, /STATE=blocked/);
  assert.equal(node('state.mjs', ['start', 'plan-debug'], d).code, 0);
  assert.match(node('state.mjs', ['reset'], d).out, /STATE=idle/);
});

test('没有 .cc-code 时退出码 4', () => {
  const d = tempProject({ init: false });
  assert.equal(node('state.mjs', ['line'], d).code, 4);
});
