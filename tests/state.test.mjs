import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, node, write, seedPrd, plan, INDEX, MODULE } from './helpers.mjs';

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

const mvp = () => plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') } });

test('submit：不在规划中拒绝；确认包不完整或链路不一致退出 1 且不改任何东西', () => {
  const d = tempProject();
  const good = write(d, 'good.md', mvp());
  let r = node('state.mjs', ['submit', good], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /STATE=refused 只有「规划中」才能提交确认包/);
  assert.equal(node('state.mjs', ['submit'], d).code, 2);
  node('state.mjs', ['start', 'plan-mvp'], d);
  const bad = write(d, 'bad.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', logic: false, blocks: { 'prd/_index.md': INDEX() } }));
  r = node('state.mjs', ['submit', bad], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /SUBMIT=fail/);
  assert.match(r.out, /- 缺少「逻辑图」/);
  const other = write(d, 'other.md', plan({ blocks: { 'prd/LG-登录.md': MODULE('LG', '登录') } }));
  assert.match(node('state.mjs', ['submit', other], d).out, /链路是 plan-feature，当前进行中的是 plan-mvp/);
  assert.equal(node('state.mjs', ['submit', path.join(d, 'none.md')], d).code, 1);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/prd/_index.md')), false);
  const plans = path.join(d, '.cc-code/plans');
  assert.equal(fs.existsSync(plans) ? fs.readdirSync(plans).filter(n => n.endsWith('.md')).length : 0, 0);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/base.json')), false);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：规划中/);
});

test('submit：通过后写需求、存档、base.json，阶段变执行中，输出与钩子相同的下一步', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const r = node('state.mjs', ['submit', write(d, 'good.md', mvp())], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^SUBMIT=ok EXEC=agent-mvp ARCHIVE=\.cc-code\/plans\/.+-plan-mvp\.md$/m);
  assert.match(r.out, /⛔ 再调用 \/cc-code:agent-mvp，不要等开发者再输入/);
  assert.match(r.out, /本轮立即调用 Workflow[\s\S]*^EXEC=ok mode=mvp\nARGS=\{/m);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')));
  assert.equal(fs.readdirSync(path.join(d, '.cc-code/plans')).length, 1);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/base.json')));
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s.stage, 'executing');
  assert.equal(s.exec, 'agent-mvp');
  assert.match(s.plan, /^\.cc-code\/plans\/.+-plan-mvp\.md$/);
  assert.equal(node('state.mjs', ['submit', path.join(d, 'good.md')], d).code, 1, '已批准后不能再提交');
});

test('确认包存档名带任务标题：时间-链路-标题（去掉标点，最多 20 字）', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const r = node('state.mjs', ['submit', write(d, 'good.md', mvp().replace(/^# 确认包.*$/m, '# 确认包：做一个「待办」应用 / 带登录与筛选，还要导出 CSV 文件'))], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^SUBMIT=ok EXEC=agent-mvp ARCHIVE=\.cc-code\/plans\/\d{8}-\d{6}-plan-mvp-做一个-待办-应用-带登录与筛选-还要导\.md$/m);
});

test('submit：plan-debug 批准后进入检测中并提示调用 check-fix；规划中的下一步提示 submit', () => {
  const d = tempProject();
  seedPrd(d);
  node('state.mjs', ['start', 'plan-debug'], d);
  assert.match(node('state.mjs', ['line'], d).out, /state\.mjs submit <确认包文件>/);
  const p = plan({ chain: 'plan-debug', exec: 'check-fix', extra: '## 修复方案\n\n| 项 | 内容 |\n| --- | --- |\n| 问题在哪 | a.ts:1 |\n', blocks: { 'prd/LG-登录.md': MODULE('LG', '登录', [['正常'], ['出错'], ['边界']]) } });
  const r = node('state.mjs', ['submit', write(d, 'debug.md', p)], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /本轮立即调用 Workflow[\s\S]*^EXEC=ok mode=debug\nARGS=\{/m);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：检测中/);
});
