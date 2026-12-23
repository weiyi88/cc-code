import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, node, write, seedPrd, plan, INDEX, MODULE } from './helpers.mjs';

const STANDARDS_HEAD = '# 检测标准\n';
const mvp = () => plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') } });
const debugPlan = () => plan({
  chain: 'plan-debug',
  exec: 'check-fix',
  extra: '## 修复方案\n\n| 项 | 内容 |\n| --- | --- |\n| 问题在哪 | a.ts:1 |\n',
  blocks: { 'prd/LG-登录.md': MODULE('LG', '登录', [['正常'], ['出错'], ['边界']]) },
});

function submitOnce(d, text, name = 'draft.md') {
  return node('state.mjs', ['submit', write(d, name, text)], d);
}

function confirmedMvp() {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const r = submitOnce(d, mvp());
  assert.equal(r.code, 0, r.out);
  return d;
}

test('完整链路：一次确认 → 执行 → 检测 → 待 pr', () => {
  const d = tempProject();
  assert.match(node('state.mjs', ['line'], d).out, /无进行中的链路/);
  assert.match(node('state.mjs', ['start', 'plan-mvp'], d).out, /STATE=planning CHAIN=plan-mvp TASK=task-\d{8}-\d{6}-[0-9a-f]{8}/);
  const s0 = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s0.stage, 'planning');
  assert.match(s0.taskId, /^task-\d{8}-\d{6}-[0-9a-f]{8}$/);
  assert.match(s0.project, /^p-[0-9a-f]{12}$/);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：规划中/);

  const draftText = mvp();
  const draft = write(d, 'draft.md', draftText);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')), false);
  const first = node('state.mjs', ['submit', draft], d);
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /^SUBMIT=ok EXEC=agent-mvp ARCHIVE=\.cc-code\/plans\/.+-plan-mvp\.md$/m);
  assert.match(first.out, new RegExp(`^TASK=${s0.taskId}$`, 'm'));
  assert.match(first.out, /^EXEC=ok mode=mvp$/m);
  assert.match(first.out, /^ARGS=.+$/m);
  assert.doesNotMatch(first.out, /^STANDARDS=ready$/m);
  assert.match(first.out, /本轮立即调用 Workflow[\s\S]*检测员先.*检测脚本.*再运行.*spec\.mjs preflight/);
  assert.doesNotMatch(first.out, /先运行 node .*preflight|不调用 Workflow/);
  assert.match(first.out, /只有 PREFLIGHT=ok 才继续开发/);
  assert.match(first.out, /本轮立即调用 Workflow[\s\S]*^EXEC=ok mode=mvp\nARGS=\{/m);

  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')));
  const plans = path.join(d, '.cc-code/plans');
  assert.equal(fs.readdirSync(plans).filter(n => n.endsWith('.md')).length, 1);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/base.json')));

  const s1 = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s1.stage, 'executing');
  assert.equal(s1.exec, 'agent-mvp');
  assert.equal(s1.standardsReady, false);
  assert.equal(s1.pendingApplied, true);
  assert.equal(s1.approvalMode, 'single-v1');
  assert.equal(s1.pendingPlan, '.cc-code/.runtime/pending-plan.md');
  assert.equal(fs.readFileSync(path.join(d, s1.pendingPlan), 'utf8'), draftText);
  assert.equal(s1.standardsPath, '.cc-code/.runtime/standards.md');
  const standardsBody = fs.readFileSync(path.join(d, s1.standardsPath), 'utf8');
  assert.ok(standardsBody.startsWith(STANDARDS_HEAD), standardsBody.slice(0, 40));
  assert.match(standardsBody, /^<!-- cc-code:standards v1 /m);
  assert.match(standardsBody, /## 一、变更断言逐条标准/);
  assert.match(standardsBody, /## 三、空变更处理/);
  assert.equal(s1.standardsHash.length, 64);
  assert.match(s1.plan, /^\.cc-code\/plans\/.+-plan-mvp\.md$/);
  assert.equal(fs.readFileSync(path.join(d, s1.plan), 'utf8'), draftText);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：执行中.*PREFLIGHT=ok/);
  const readExecuting = node('state.mjs', ['standards'], d);
  assert.equal(readExecuting.code, 0, readExecuting.out);
  assert.equal(readExecuting.out, standardsBody);

  assert.equal(node('state.mjs', ['require', 'executing', '--exec', 'agent-mvp'], d).code, 0);
  assert.equal(node('state.mjs', ['require', 'executing', '--exec', 'agent-feature'], d).code, 1);
  assert.equal(node('state.mjs', ['require', 'checking'], d).code, 1);
  const replay = node('state.mjs', ['submit', draft], d);
  assert.equal(replay.code, 1);
  assert.match(replay.out, /STATE=refused/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'executing');
  assert.equal(fs.readdirSync(plans).filter(n => n.endsWith('.md')).length, 1);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：执行中.*PREFLIGHT=ok/);

  assert.match(node('state.mjs', ['advance', 'checking'], d).out, /STATE=checking/);
  assert.equal(node('state.mjs', ['require', 'checking'], d).code, 0);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：检测中.*3\/3.*HUMAN_REQUIRED/);
  const readChecking = node('state.mjs', ['standards'], d);
  assert.equal(readChecking.code, 0, readChecking.out);
  assert.equal(readChecking.out, standardsBody);
  assert.match(node('state.mjs', ['advance', 'done', '--note', '12/12 通过'], d).out, /STATE=refused/);
  const status = fs.readFileSync(path.join(d, '.cc-code/status.md'), 'utf8');
  assert.match(status, /\| 阶段 \| 检测中 \|/);
  assert.doesNotMatch(status, /12\/12 通过/);
  assert.match(status, /\| 确认包存档 \| \.cc-code\/plans\/.*-plan-mvp\.md \|/);
});

test('plan-debug 一次确认后进入检测中并生成 check-fix 参数', () => {
  const d = tempProject();
  seedPrd(d);
  node('state.mjs', ['start', 'plan-debug'], d);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：规划中/);
  const r = submitOnce(d, debugPlan());
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^SUBMIT=ok EXEC=check-fix ARCHIVE=\.cc-code\/plans\/.+-plan-debug\.md$/m);
  assert.match(r.out, /^TASK=/m);
  assert.match(r.out, /^EXEC=ok mode=debug$/m);
  assert.match(r.out, /^ARGS=.+$/m);
  assert.match(r.out, /本轮立即调用 Workflow[\s\S]*检测员先.*检测脚本.*再运行.*spec\.mjs preflight/);
  assert.match(r.out, /本轮立即调用 Workflow[\s\S]*^EXEC=ok mode=debug\nARGS=\{/m);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：检测中/);
  assert.equal(node('state.mjs', ['require', 'checking'], d).code, 0);
  assert.equal(node('state.mjs', ['require', 'executing'], d).code, 1);
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s.stage, 'checking');
  assert.equal(s.exec, 'check-fix');
  assert.equal(s.chain, 'plan-debug');
  assert.equal(s.approvalMode, 'single-v1');
  assert.equal(s.pendingApplied, true);
  assert.equal(s.standardsReady, false);
  assert.ok(s.plan.endsWith('-plan-debug.md'));
});

test('确认包存档名带任务标题：时间-链路-标题（去掉标点，最多 20 字）', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const titled = mvp().replace(/^# 确认包.*$/m, '# 确认包：做一个「待办」应用 / 带登录与筛选，还要导出 CSV 文件');
  const r = submitOnce(d, titled);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^SUBMIT=ok EXEC=agent-mvp ARCHIVE=\.cc-code\/plans\/\d{8}-\d{6}-plan-mvp-做一个-待办-应用-带登录与筛选-还要导\.md$/m);
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(fs.readFileSync(path.join(d, s.plan), 'utf8'), titled);
});

test('submit：错误阶段、缺文件、草稿不完整、链路不一致都拒绝且不写任何东西', () => {
  const d = tempProject();
  const good = write(d, 'good.md', mvp());
  let r = node('state.mjs', ['submit', good], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /STATE=refused/);
  assert.match(r.out, /规划中/);
  assert.equal(node('state.mjs', ['submit'], d).code, 2);
  node('state.mjs', ['start', 'plan-mvp'], d);
  const bad = write(d, 'bad.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', logic: false, blocks: { 'prd/_index.md': INDEX() } }));
  r = node('state.mjs', ['submit', bad], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /SUBMIT=fail/);
  assert.match(r.out, /逻辑图/);
  const other = write(d, 'other.md', plan({ blocks: { 'prd/LG-登录.md': MODULE('LG', '登录') } }));
  r = node('state.mjs', ['submit', other], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /SUBMIT=fail/);
  assert.match(r.out, /链路/);
  assert.equal(node('state.mjs', ['submit', path.join(d, 'none.md')], d).code, 1);
  const empty = write(d, 'empty.md', '  \n');
  r = node('state.mjs', ['submit', empty], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /SUBMIT=fail/);
  assert.match(r.out, /空的/);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/prd/_index.md')), false);
  const plans = path.join(d, '.cc-code/plans');
  assert.equal(fs.existsSync(plans) ? fs.readdirSync(plans).filter(n => n.endsWith('.md')).length : 0, 0);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/base.json')), false);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/pending-plan.md')), false);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/standards.md')), false);
  assert.match(node('state.mjs', ['line'], d).out, /阶段：规划中/);
});

test('错误项目：项目标识不一致时拒绝提交且不冻结', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const sf = path.join(d, '.cc-code/.runtime/state.json');
  const s = JSON.parse(fs.readFileSync(sf, 'utf8'));
  fs.writeFileSync(sf, JSON.stringify({ ...s, project: 'p-000000000000' }, null, 2));
  const r = submitOnce(d, mvp());
  assert.equal(r.code, 1);
  assert.match(r.out, /错误项目/);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/pending-plan.md')), false);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/standards.md')), false);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'planning');
  assert.equal(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')), false);
});

test('非法迁移、重置、强制开始与无 .cc-code', () => {
  const d = tempProject();
  assert.equal(node('state.mjs', ['approve', 'agent-mvp'], d).code, 1);
  assert.equal(node('state.mjs', ['advance', 'checking'], d).code, 1);
  assert.equal(node('state.mjs', ['start', 'plan-x'], d).code, 2);
  node('state.mjs', ['start', 'plan-mvp'], d);
  assert.equal(node('state.mjs', ['advance', 'done'], d).code, 1);
  assert.equal(node('state.mjs', ['require', 'executing'], d).code, 1);
  assert.equal(node('state.mjs', ['approve', 'agent-unknown'], d).code, 2);
  assert.equal(node('state.mjs', ['approve', 'agent-mvp'], d).code, 1);
  const t1 = JSON.parse(node('state.mjs', ['get'], d).out).taskId;
  assert.equal(node('state.mjs', ['start', 'plan-feature'], d).code, 0);
  const s2 = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s2.chain, 'plan-feature');
  assert.notEqual(s2.taskId, t1);

  const feature = submitOnce(d, plan({ chain: 'plan-feature', exec: 'agent-feature', blocks: { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') } }));
  assert.equal(feature.code, 0, feature.out);
  assert.equal(node('state.mjs', ['start', 'plan-mvp'], d).code, 1);
  const r = node('state.mjs', ['start', 'plan-mvp', '--force'], d);
  assert.equal(r.code, 0);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/pending-plan.md')), false);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/standards.md')), false);
  assert.equal(node('state.mjs', ['standards'], d).code, 1);

  assert.equal(node('state.mjs', ['advance', 'checking'], d).code, 1);
  assert.match(node('state.mjs', ['reset'], d).out, /STATE=idle/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'idle');
  assert.ok(JSON.parse(node('state.mjs', ['get'], d).out).history.length > 1);

  const bare = tempProject({ init: false });
  assert.equal(node('state.mjs', ['line'], bare).code, 4);
});

test('全局失败与 HUMAN_REQUIRED：第三次失败挂起，不自动重来；非人工待处理可重新开始', () => {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  assert.equal(submitOnce(d, mvp()).code, 0);
  node('state.mjs', ['advance', 'checking'], d);
  const r = node('state.mjs', ['advance', 'blocked', '--note', '第 3 次失败：NEXT=stop 3/3'], d);
  assert.match(r.out, /STATE=blocked HUMAN_REQUIRED/);
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s.humanRequired, true);
  assert.match(s.humanReason, /NEXT=stop 3\/3/);
  assert.match(node('state.mjs', ['line'], d).out, /人工处理：HUMAN_REQUIRED/);
  assert.match(fs.readFileSync(path.join(d, '.cc-code/status.md'), 'utf8'), /\| 人工处理 \| HUMAN_REQUIRED/);
  const again = node('state.mjs', ['start', 'plan-feature'], d);
  assert.equal(again.code, 1);
  assert.match(again.out, /HUMAN_REQUIRED.*不会自动重来/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'blocked');
  assert.equal(node('state.mjs', ['start', 'plan-feature', '--force'], d).code, 0);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).humanRequired, false);

  const d2 = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d2);
  assert.equal(submitOnce(d2, mvp()).code, 0);
  node('state.mjs', ['advance', 'blocked', '--note', '工作流失败'], d2);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d2).out).humanRequired, false);
  assert.equal(node('state.mjs', ['start', 'plan-debug'], d2).code, 0);

  const d3 = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d3);
  assert.equal(submitOnce(d3, mvp()).code, 0);
  node('state.mjs', ['advance', 'checking'], d3);
  node('state.mjs', ['advance', 'blocked', '--note', '预期先红 RED，等待修复'], d3);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d3).out).humanRequired, false);
  assert.match(node('state.mjs', ['note', '第3次失败'], d3).out, /NOTE=ok/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d3).out).humanRequired, true);
});

test('require 拒绝伪造执行入口：阶段不符或存档不存在都退出 1', () => {
  const d = confirmedMvp();
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  fs.rmSync(path.join(d, s.plan));
  const r = node('state.mjs', ['require', 'executing', '--exec', 'agent-mvp'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /确认包存档不存在/);
  assert.equal(node('state.mjs', ['require', 'checking'], d).code, 1);

  const sf = path.join(d, '.cc-code/.runtime/state.json');
  const raw = JSON.parse(fs.readFileSync(sf, 'utf8'));
  fs.writeFileSync(sf, JSON.stringify({ ...raw, plan: '' }, null, 2));
  const r2 = node('state.mjs', ['require', 'executing', '--exec', 'agent-mvp'], d);
  assert.equal(r2.code, 1);
  assert.match(r2.out, /缺少已写入的确认包存档/);
});
