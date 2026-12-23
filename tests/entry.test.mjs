import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, seedPrd, node, write, INDEX, MODULE, plan, PLUGIN as PLUGIN_DIR } from './helpers.mjs';

const stage = d => JSON.parse(fs.readFileSync(path.join(d, '.cc-code/.runtime/state.json'), 'utf8'));

function confirmPlan(d, text) {
  const r = node('state.mjs', ['submit', write(d, 'plan.md', text)], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^SUBMIT=ok EXEC=\S+ ARCHIVE=\S+$/m);
  assert.match(r.out, /^EXEC=ok mode=\S+$/m);
  assert.match(r.out, /^ARGS=\{.*\}$/m);
  assert.doesNotMatch(r.out, /^STANDARDS=ready$/m);
  assert.match(fs.readFileSync(path.join(d, '.cc-code/.runtime/standards.md'), 'utf8'), /^# 检测标准\n/);
  assert.ok(['executing', 'checking'].includes(stage(d).stage));
  assert.equal(stage(d).pendingApplied, true);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/_index.md')));
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')));
  return r;
}

const featureBlocks = () => ({
  'prd/_index.md': INDEX(),
  'prd/COM-公共.md': MODULE('COM', '公共'),
  'prd/LG-登录.md': MODULE('LG', '登录')
});

test('summary --write：替换脚本生成区那行并自查；再跑一次只替换上次写入的块；都没有时插在「待确认」前', () => {
  const d = tempProject();
  seedPrd(d);
  const blocks = { 'prd/_index.md': INDEX(), 'prd/LG-登录.md': MODULE('LG', '登录', [['正常'], ['出错'], ['边界']]) };
  const f = write(d, 'p.md', plan({ table: false, blocks, extra: '<!-- 脚本生成区：运行 summary --write -->\n\n## 三、待确认\n' }));
  let r = node('spec.mjs', ['summary', f, '--write'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /SUMMARY=written\nPLAN=ok/);
  let t = fs.readFileSync(f, 'utf8');
  assert.ok(!t.includes('脚本生成区'));
  assert.equal(t.split('<!-- cc-code:summary -->').length, 2);
  assert.match(t, /## 修改对比表[\s\S]*## 执行预估[\s\S]*<!-- cc-code:summary-end -->\n\n## 三、待确认/);
  r = node('spec.mjs', ['summary', f, '--write'], d);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(f, 'utf8'), t, '重复写入结果不变');
  const g = write(d, 'q.md', plan({ table: false, blocks, extra: '## 三、待确认\n' }));
  r = node('spec.mjs', ['summary', g, '--write'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(fs.readFileSync(g, 'utf8'), /<!-- cc-code:summary-end -->\n\n## 三、待确认/);
  const h = write(d, 'h.md', plan({ table: false, blocks }));
  r = node('spec.mjs', ['summary', h, '--write'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /SUMMARY=fail/);
});

test('plan-pack：只注入只读资料；没有 .cc-code → no-project；不启动链路、不改状态；有活动任务也不拒绝；永远退出 0', () => {
  const bare = tempProject({ init: false });
  let r = node('spec.mjs', ['plan-pack', 'mvp'], bare);
  assert.equal(r.code, 0);
  assert.match(r.out, /^PACK=no-project/);
  assert.ok(!fs.existsSync(path.join(bare, '.cc-code')));
  const d = tempProject();
  const statePath = path.join(d, '.cc-code/.runtime/state.json');
  r = node('spec.mjs', ['plan-pack', 'mvp'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^PACK=ok/);
  assert.ok(!fs.existsSync(statePath), 'plan-pack 不创建任务状态');
  for (const k of ['===== references/chain.md', '===== references/frontend.md', '===== templates/plan.md', '===== templates/design.md', '===== spec.mjs context =====']) assert.ok(r.out.includes(k), k);
  seedPrd(d);
  assert.equal(node('state.mjs', ['start', 'plan-feature'], d).code, 0);
  const before = stage(d);
  r = node('spec.mjs', ['plan-pack', 'feature'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^PACK=ok/);
  assert.ok(r.out.includes('===== spec.mjs context --diff ====='));
  assert.ok(!r.out.includes('===== references/frontend.md'));
  assert.deepEqual(stage(d), before, 'plan-pack 不改活动任务状态');
  r = node('spec.mjs', ['plan-pack', 'debug'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^PACK=ok/);
  assert.deepEqual(stage(d), before, '活动任务存在时 plan-pack 也不拒绝、不改状态');
});

test('exec-entry：未确认或阶段不符 → refused；一次需求确认并内部核定后 → EXEC=ok mode + ARGS 一行 JSON，复制工作流；check-fix 按链路给 debug / check；uiux 自带只改视觉的回答', () => {
  const d = tempProject();
  let r = node('spec.mjs', ['exec-entry', 'agent-feature'], d);
  assert.equal(r.code, 0);
  assert.match(r.out, /^EXEC=refused STATE=refused/);
  node('state.mjs', ['start', 'plan-feature'], d);
  assert.match(node('spec.mjs', ['exec-entry', 'agent-feature'], d).out, /^EXEC=refused STATE=refused .*规划中/);
  const before = node('spec.mjs', ['exec-entry', 'agent-feature'], d);
  assert.match(before.out, /^EXEC=refused/);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')), false, '需求确认前不得生成执行参数');
  confirmPlan(d, plan({ blocks: featureBlocks() }));
  assert.match(node('spec.mjs', ['exec-entry', 'agent-mvp'], d).out, /^EXEC=refused .*不是 agent-mvp/);
  assert.notEqual(node('state.mjs', ['submit', '.cc-code/.runtime/standards.md'], d).code, 0, '执行后不得重提检测标准');
  r = node('spec.mjs', ['exec-entry', 'agent-feature'], d);
  assert.equal(r.code, 0, r.out);
  const [head, args] = r.out.trim().split('\n');
  assert.equal(head, 'EXEC=ok mode=feature');
  const a = JSON.parse(args.replace(/^ARGS=/, ''));
  assert.deepEqual(a.modules.map(m => m.code), ['COM', 'LG']);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/workflows/chain.workflow.js')));
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')));
  node('state.mjs', ['reset'], d);
  node('state.mjs', ['start', 'plan-feature'], d);
  const design = fs.readFileSync(path.join(PLUGIN_DIR, 'templates/design.md'), 'utf8');
  confirmPlan(d, plan({ exec: 'agent-uiux', frontend: '有', blocks: { ...featureBlocks(), 'design.md': design } }));
  r = node('spec.mjs', ['exec-entry', 'agent-uiux'], d);
  assert.match(r.out, /^EXEC=ok mode=uiux/);
  assert.match(JSON.parse(r.out.split('\n')[1].slice(5)).answers, /只改视觉/);
  for (const [chain, mode] of [['plan-debug', 'debug'], ['plan-feature', 'check']]) {
    node('state.mjs', ['reset'], d);
    node('state.mjs', ['start', chain], d);
    if (chain === 'plan-debug') {
      confirmPlan(d, plan({ chain: 'plan-debug', exec: 'check-fix', extra: '## 修复方案\n\n| 项 | 内容 |\n| --- | --- |\n| 问题在哪 | a.ts:1 |\n', blocks: { 'prd/_index.md': INDEX(), 'prd/LG-登录.md': MODULE('LG', '登录') } }));
    } else {
      confirmPlan(d, plan({ blocks: featureBlocks() }));
      assert.equal(node('state.mjs', ['advance', 'checking'], d).code, 0);
    }
    r = node('spec.mjs', ['exec-entry', 'check-fix'], d);
    assert.equal(r.out.split('\n')[0], `EXEC=ok mode=${mode}`, r.out);
    assert.deepEqual(JSON.parse(r.out.split('\n')[1].slice(5)).modules, [], '--scripts-only');
  }
  write(d, '.cc-code/prd/LG-登录.md', MODULE('LG', '登录', [['出错']]));
  r = node('spec.mjs', ['exec-entry', 'check-fix'], d);
  assert.equal(r.code, 0);
  assert.match(r.out, /^EXEC=refused 取执行参数失败：.*漂移/);
});

test('plan-pack 分两段（单条注入输出上限约 3 万字）：1 = chain + assertions；2 = 模板 + context + 项目文件；只读且各段都在 2.5 万字以内', () => {
  const d = tempProject();
  write(d, 'src/中文.js', 'x\n');
  const a = node('spec.mjs', ['plan-pack', 'mvp', '1'], d);
  assert.match(a.out, /^PACK=ok/);
  assert.ok(!fs.existsSync(path.join(d, '.cc-code/.runtime/state.json')), 'plan-pack 1 不启动任务');
  assert.ok(a.out.includes('===== references/chain.md') && !a.out.includes('===== templates/plan.md') && !a.out.includes('===== spec.mjs context'));
  const b = node('spec.mjs', ['plan-pack', 'mvp', '2'], d);
  assert.ok(!b.out.startsWith('PACK='));
  for (const k of ['===== templates/plan.md', '===== spec.mjs context =====', '===== 项目文件', 'src/中文.js', 'package.json']) assert.ok(b.out.includes(k), k);
  assert.ok(!/\n\.cc-code\//.test(b.out.split('===== 项目文件')[1].split('.gitignore：')[0]), '项目文件不列 .cc-code/');
  for (const k of ['mvp', 'feature', 'debug']) for (const p of ['1', '2']) assert.ok(node('spec.mjs', ['plan-pack', k, p], d).out.length < 25000, `${k} ${p}`);
});

test('check-plan：只改视觉也要原型图，不能虚填无前端改动', () => {
  const d = tempProject();
  seedPrd(d);
  const blocks = { 'prd/_index.md': INDEX(), 'prd/LG-登录.md': MODULE('LG', '登录') };
  const design = fs.readFileSync(path.join(PLUGIN_DIR, 'templates/design.md'), 'utf8');
  const ui = write(d, 'ui.md', plan({ exec: 'agent-uiux', frontend: '有', proto: false, blocks: { ...blocks, 'design.md': design } }));
  const noProto = node('spec.mjs', ['check-plan', ui], d);
  assert.equal(noProto.code, 1);
  assert.match(noProto.out, /缺少「原型图」/);
  const hidden = write(d, 'hidden.md', plan({ exec: 'agent-uiux', frontend: '无', blocks: { ...blocks, 'design.md': design } }));
  assert.equal(node('spec.mjs', ['check-plan', hidden], d).code, 1);
  const ft = write(d, 'ft.md', plan({ exec: 'agent-feature', frontend: '有', proto: false, blocks }));
  const r = node('spec.mjs', ['check-plan', ft], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /缺少「原型图」/);
});

test('draft：草稿带头部、骨架、脚本生成区，需求明细 = _index.md（所列模块改待开发）+ 所列模块需求全文；补完后 summary --write 通过；未知模块退出 1', () => {
  const d = tempProject();
  seedPrd(d, { '_index.md': INDEX([['COM', '公共', '-', 'package.json', '已完成'], ['LG', '登录', 'COM', 'src/login/', '已完成']]), 'COM-公共.md': MODULE('COM', '公共'), 'LG-登录.md': MODULE('LG', '登录') });
  const f = path.join(d, 'p.md');
  let r = node('spec.mjs', ['draft', 'plan-debug', 'LG', '--out', f], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^DRAFT=.*模块 LG/);
  let t = fs.readFileSync(f, 'utf8');
  assert.match(t, /链路：plan-debug\n执行：check-fix\n前端改动：无/);
  assert.match(t, /## 修复方案/);
  assert.match(t, /<!-- cc-code:file prd\/_index\.md -->[\s\S]*\| LG \| 登录 \| COM \| src\/login\/ \| 待开发 \|/);
  assert.match(t, /\| COM \| 公共 \| - \| package\.json \| 已完成 \|/);
  assert.match(t, /<!-- cc-code:file prd\/LG-登录\.md -->\n# LG 登录/);
  assert.ok(!t.includes('cc-code:file prd/COM-公共.md'));
  assert.equal(node('spec.mjs', ['check-plan', f], d).code, 1, '骨架没填，自查不过');
  t = t.replace('（在这里写 ASCII 逻辑图，放进代码块）', '```\nA → B\n```').replace('| A-LG-2 | 出错 | 前置2 | 操作2 | 期望2 |', '| A-LG-2 | 出错 | 前置2 | 操作2 | 期望2 |\n| A-LG-3 | 边界 | 前置3 | 操作3 | 期望3 |');
  fs.writeFileSync(f, t);
  r = node('spec.mjs', ['summary', f, '--write'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /新增 A-LG-3/);
  assert.equal(node('spec.mjs', ['draft', 'plan-feature', 'ZZ', '--out', f], d).code, 1);
  assert.notEqual(node('spec.mjs', ['draft', 'plan-mvp', 'LG', '--out', f], d).code, 0);
});
