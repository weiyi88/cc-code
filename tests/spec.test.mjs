import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, seedPrd, node, write, INDEX, MODULE, plan } from './helpers.mjs';

test('lint 通过：标准两模块', () => {
  const d = tempProject();
  seedPrd(d);
  const r = node('spec.mjs', ['lint'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /LINT=ok modules=2 asserts=4/);
});

test('lint 拦截：缺正常场景、全是正常、未知场景、断言不在功能点下、重复断言', () => {
  const d = tempProject();
  seedPrd(d, {
    '_index.md': INDEX([['LG', '登录', '-', 'src/', '待开发'], ['US', '用户', '-', 'src/u/', '待开发'], ['OR', '订单', '-', 'src/o/', '待开发']]),
    'LG-登录.md': MODULE('LG', '登录', [['出错']]),
    'US-用户.md': MODULE('US', '用户', [['正常'], ['正常']]),
    'OR-订单.md': `# OR 订单\n\n| A-OR-9 | 正常 | a | b | c |\n\n### F-OR-1 下单\n\n| 断言 | 场景 | 前置 | 操作 | 期望 |\n| --- | --- | --- | --- | --- |\n| A-OR-1 | 正常 | a | b | c |\n| A-OR-1 | 随便 | a | b | c |\n`,
  });
  const r = node('spec.mjs', ['lint'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /F-LG-1 缺少「正常」场景/);
  assert.match(r.out, /US-用户\.md: 全部断言都是「正常」场景/);
  assert.match(r.out, /A-OR-9 不在任何功能点下/);
  assert.match(r.out, /场景「随便」/);
  assert.match(r.out, /断言 A-OR-1 重复/);
});

test('lint 拦截：依赖成环、未知依赖、缺模块文件、多余模块文件、非法模块码与状态', () => {
  const d = tempProject();
  seedPrd(d, {
    '_index.md': INDEX([['AA', '甲', 'BB', 'a/', '待开发'], ['BB', '乙', 'AA', 'b/', '待开发'], ['CC', '丙', 'ZZ', 'c/', '进行中'], ['lower', '丁', '-', 'd/', '待开发']]),
    'AA-甲.md': MODULE('AA', '甲'),
    'BB-乙.md': MODULE('BB', '乙'),
    'XX-多余.md': MODULE('XX', '多余'),
  });
  const r = node('spec.mjs', ['lint'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /依赖成环：AA → BB → AA/);
  assert.match(r.out, /依赖的 ZZ 不在模块表里/);
  assert.match(r.out, /状态「进行中」/);
  assert.match(r.out, /模块码「lower」/);
  assert.match(r.out, /模块 CC 缺少需求文件/);
  assert.match(r.out, /XX-多余\.md: 模块码 XX 不在模块表里/);
});

test('lint 拦截：页面没有原型图', () => {
  const d = tempProject();
  seedPrd(d, {
    '_index.md': INDEX([['LG', '登录', '-', 'src/', '待开发']]),
    'LG-登录.md': `${MODULE('LG', '登录')}\n## 三、页面\n\n### P-LG-1 登录页　路由：/login\n\n| 元素 | testid | 说明 |\n| --- | --- | --- |\n`,
  });
  const r = node('spec.mjs', ['lint'], d);
  assert.match(r.out, /页面 P-LG-1 没有原型图/);
});

test('check-plan：缺逻辑图 / 对比表 / 有前端缺原型 / 链路与执行不匹配', () => {
  const d = tempProject();
  seedPrd(d);
  const f = write(d, 'p.md', plan({ exec: 'agent-mvp', frontend: '有', logic: false, proto: false, table: false, blocks: { 'prd/LG-登录.md': MODULE('LG', '登录') } }));
  const r = node('spec.mjs', ['check-plan', f], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /「执行：」应为 agent-feature \/ agent-uiux/);
  assert.match(r.out, /缺少「逻辑图」/);
  assert.match(r.out, /缺少「原型图」/);
  assert.match(r.out, /缺少「修改对比表」/);
});

test('check-plan：文件块路径只允许 prd/*.md 与 design.md', () => {
  const d = tempProject();
  seedPrd(d);
  const f = write(d, 'p.md', plan({ blocks: { '../evil.md': 'x', 'src/app.ts': 'x' } }));
  const r = node('spec.mjs', ['check-plan', f], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /「\.\.\/evil\.md」不允许/);
  assert.match(r.out, /「src\/app\.ts」不允许/);
});

test('check-plan：改了模块需求，模块状态必须是待开发；改 design.md 时公共模块也要待开发', () => {
  const d = tempProject();
  seedPrd(d, {
    '_index.md': INDEX([['COM', '公共', '-', 'package.json', '已完成'], ['LG', '登录', 'COM', 'src/login/', '已完成']]),
    'COM-公共.md': MODULE('COM', '公共'),
    'LG-登录.md': MODULE('LG', '登录'),
  });
  const f = write(d, 'p.md', plan({ blocks: { 'prd/LG-登录.md': MODULE('LG', '登录', [['正常'], ['边界']]), 'design.md': '# 设计规格\n' } }));
  const r = node('spec.mjs', ['check-plan', f], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /模块 LG 的需求，模块表里它的状态应改为「待开发」/);
  assert.match(r.out, /「公共」模块 COM 要重新生成主题/);
});

test('check-plan：plan-debug 必须有修复方案', () => {
  const d = tempProject();
  seedPrd(d);
  const f = write(d, 'p.md', plan({ chain: 'plan-debug', exec: 'check-fix', blocks: { 'prd/LG-登录.md': MODULE('LG', '登录') } }));
  assert.match(node('spec.mjs', ['check-plan', f], d).out, /必须有「修复方案」/);
  const g = write(d, 'q.md', plan({ chain: 'plan-debug', exec: 'check-fix', extra: '## 修复方案\n\n| 项 | 内容 |\n| --- | --- |\n| 问题在哪 | a.ts:1 |\n', blocks: { 'prd/LG-登录.md': MODULE('LG', '登录') } }));
  assert.equal(node('spec.mjs', ['check-plan', g], d).code, 0);
});

test('check-plan：plan-mvp 必须含 _index.md，有前端还必须含 design.md', () => {
  const d = tempProject();
  const f = write(d, 'p.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', frontend: '有', blocks: { 'prd/LG-登录.md': MODULE('LG', '登录') } }));
  const r = node('spec.mjs', ['check-plan', f], d);
  assert.match(r.out, /必须包含 prd\/_index\.md/);
  assert.match(r.out, /必须包含 design\.md/);
});

test('apply-plan：写入文件、存档计划、输出执行命令；失败时不写任何文件', () => {
  const d = tempProject();
  const bad = write(d, 'bad.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: { 'prd/_index.md': INDEX() } }));
  assert.equal(node('spec.mjs', ['apply-plan', bad], d).code, 1);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/prd/_index.md')), false);
  const good = write(d, 'good.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') } }));
  const r = node('spec.mjs', ['apply-plan', good], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /EXEC=agent-mvp/);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')));
  assert.equal(fs.readdirSync(path.join(d, '.cc-code/plans')).length, 1);
  assert.equal(node('spec.mjs', ['lint'], d).code, 0);
});

test('modules / owners / set-status / asserts', () => {
  const d = tempProject();
  seedPrd(d);
  const mods = JSON.parse(node('spec.mjs', ['modules', '--status', '待开发'], d).out);
  assert.deepEqual(mods.map(m => [m.code, m.common, m.asserts.length]), [['COM', true, 2], ['LG', false, 2]]);
  assert.deepEqual(JSON.parse(node('spec.mjs', ['modules', '--codes', 'LG'], d).out).map(m => m.code), ['LG']);

  let r = node('spec.mjs', ['owners'], d, 'M\tsrc/login/page.tsx\nA\tsrc/login/api.ts\n');
  assert.match(r.out, /MODULES=LG\nESCALATE=no/);
  r = node('spec.mjs', ['owners', 'src/styles/a.css'], d);
  assert.match(r.out, /MODULES=COM,LG\nESCALATE=yes/);
  r = node('spec.mjs', ['owners', 'lib/x.ts', 'README.md', '.cc-code/prd/_index.md'], d);
  assert.match(r.out, /ESCALATE=yes\nUNOWNED=lib\/x\.ts\n?$/);
  r = node('spec.mjs', ['owners', 'src/loginx/a.ts'], d);
  assert.match(r.out, /UNOWNED=src\/loginx\/a\.ts/);

  assert.equal(node('spec.mjs', ['set-status', 'LG', '已完成'], d).code, 0);
  assert.match(fs.readFileSync(path.join(d, '.cc-code/prd/_index.md'), 'utf8'), /\| LG \| 登录 \| COM \| src\/login\/ \| 已完成 \|/);
  assert.equal(node('spec.mjs', ['set-status', 'LG', '乱写'], d).code, 2);
  assert.equal(node('spec.mjs', ['asserts', 'LG'], d).out.trim(), 'A-LG-1\nA-LG-2');
});
