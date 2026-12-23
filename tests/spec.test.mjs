import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { applyConfirmed, tempProject, seedPrd, node, bash, write, INDEX, MODULE, plan } from './helpers.mjs';
import { applyGate } from '../scripts/lib/plan-gate.mjs';

test('applyGate 一次批准返回执行入口和存档，不把工作流模式当成执行命令', () => {
  const d = tempProject();
  seedPrd(d);
  assert.equal(node('state.mjs', ['start', 'plan-feature'], d).code, 0);
  const text = plan({ blocks: { 'prd/LG-登录.md': MODULE('LG', '登录', [['正常'], ['出错'], ['边界']]) } });
  const r = applyGate(d, text);
  assert.equal(r.ok, true, r.out);
  assert.equal(r.exec, 'agent-feature');
  assert.equal(fs.readFileSync(path.join(d, r.archive), 'utf8'), text);
  assert.match(r.entry, /^EXEC=ok mode=feature\nARGS=\{.*\}$/);
  assert.equal(applyGate(d, text).ok, false);
});

const SCENE9 = ['正常', '出错', '边界', '空数据', '权限', '正常', '出错', '边界', '正常'].map(x => [x]);

const git = (d, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: d, encoding: 'utf8' });

function feats(code, name, list) {
  return `# ${code} ${name}\n\n## 二、功能点与断言\n\n${list.map(([n, title, rows]) => `### F-${code}-${n} ${title}\n\n| 断言 | 场景 | 前置 | 操作 | 期望 |\n| --- | --- | --- | --- | --- |\n${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}\n`).join('\n')}`;
}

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
  const r = applyConfirmed(d, good, 'plan-mvp');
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

test('build-args：字段、契约、每 4 条一份的切分、状态与设计文件、答案', () => {
  const d = tempProject();
  seedPrd(d, {
    '_index.md': INDEX([['COM', '公共', '-', 'package.json', '已完成'], ['LG', '登录', 'COM', 'src/login/', '待开发'], ['OR', '订单', 'COM, LG', 'src/order/', '待开发']]),
    'COM-公共.md': MODULE('COM', '公共'),
    'LG-登录.md': MODULE('LG', '登录', SCENE9),
    'OR-订单.md': MODULE('OR', '订单'),
  });
  write(d, '.cc-code/.runtime/state.json', JSON.stringify({ chain: 'plan-feature', plan: '.cc-code/plans/x.md' }));
  write(d, '.cc-code/design.md', '# 设计规格\n');
  write(d, 'ans.txt', '答案一\n');
  const r = node('spec.mjs', ['build-args', '--answers', 'ans.txt'], d);
  assert.equal(r.code, 0, r.out);
  const a = JSON.parse(r.out);
  assert.deepEqual(Object.keys(a), ['projectRoot', 'pluginRoot', 'chain', 'planArchive', 'designFile', 'concurrency', 'waitMs', 'assertsPerTask', 'modules', 'scriptWork', 'answers', 'devAgentType', 'checkerAgentType']);
  assert.equal(a.projectRoot, fs.realpathSync(d));
  assert.ok(fs.existsSync(path.join(a.pluginRoot, 'scripts', 'spec.mjs')));
  assert.equal(a.chain, 'plan-feature');
  assert.equal(a.planArchive, '.cc-code/plans/x.md');
  assert.equal(a.designFile, path.join(a.projectRoot, '.cc-code', 'design.md'));
  assert.equal(a.concurrency, Math.min(16, Math.max(1, os.cpus().length - 2)));
  assert.equal(a.waitMs, 10000);
  assert.equal(a.assertsPerTask, 4);
  assert.equal(a.answers, '答案一\n');
  assert.equal(a.devAgentType, 'cc-code:dev');
  assert.equal(a.checkerAgentType, 'cc-code:checker');
  assert.deepEqual(a.modules.map(m => m.code), ['LG', 'OR']);
  const or = a.modules[1];
  assert.deepEqual(Object.keys(or), ['code', 'name', 'deps', 'write', 'file', 'asserts', 'common', 'contracts', 'pages', 'apis', 'assertRows']);
  assert.deepEqual(or.pages, []);
  assert.deepEqual(or.apis, []);
  assert.deepEqual(or.assertRows[0], { id: 'A-OR-1', scene: '正常', pre: '前置1', op: '操作1', expect: '期望1' });
  assert.equal(or.file, '.cc-code/prd/OR-订单.md');
  assert.deepEqual(or.contracts, ['.cc-code/prd/COM-公共.md', '.cc-code/prd/LG-登录.md']);
  assert.equal(or.common, false);
  const lg = a.scriptWork.filter(w => w.code === 'LG');
  assert.deepEqual(lg.map(w => [w.part, w.asserts.length]), [[1, 4], [2, 4], [3, 1]]);
  assert.deepEqual(lg[2].asserts, [{ id: 'A-LG-9', kind: 'NEW', scene: '正常', pre: '前置9', op: '操作9', expect: '期望9' }]);
  assert.equal(lg[0].file, '.cc-code/prd/LG-登录.md');
  assert.deepEqual(a.scriptWork.map(w => w.code), ['COM', 'LG', 'LG', 'LG', 'OR']);
});

test('build-args：并发数与等待上限来自 .cc-code/profile.json，非法值回退默认', () => {
  const d = tempProject();
  seedPrd(d);
  write(d, '.cc-code/profile.json', JSON.stringify({ workflow: { concurrency: 3 }, check: { waitMs: 25000 } }));
  const a = JSON.parse(node('spec.mjs', ['build-args'], d).out);
  assert.equal(a.concurrency, 3);
  assert.equal(a.waitMs, 25000);
  write(d, '.cc-code/profile.json', JSON.stringify({ workflow: { concurrency: 99 } }));
  const b = JSON.parse(node('spec.mjs', ['build-args'], d).out);
  assert.equal(b.concurrency, Math.min(16, Math.max(1, os.cpus().length - 2)));
  assert.equal(b.waitMs, 10000);
});

test('build-args：STALE / REUSE 识别、--scripts-only、--codes、体检不过退出码 1', () => {
  const d = tempProject();
  seedPrd(d);
  write(d, '.cc-code/test/check/LG/a1.sh', 'true\n');
  write(d, '.cc-code/test/check/LG/a2.sh', 'true\n');
  assert.equal(bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/a1.sh'], d).code, 0);
  assert.equal(bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-2', '.cc-code/test/check/LG/a2.sh'], d).code, 0);
  write(d, '.cc-code/prd/LG-登录.md', MODULE('LG', '登录').replace('期望1', '期望一'));
  let a = JSON.parse(node('spec.mjs', ['build-args', '--scripts-only'], d).out);
  assert.deepEqual(a.modules, []);
  assert.deepEqual(a.scriptWork.find(w => w.code === 'LG').asserts, [{ id: 'A-LG-1', kind: 'STALE', scene: '正常', pre: '前置1', op: '操作1', expect: '期望一' }]);
  assert.equal(a.answers, '');
  assert.equal(a.chain, '');
  assert.equal(a.designFile, '');
  a = JSON.parse(node('spec.mjs', ['build-args', '--codes', 'LG'], d).out);
  assert.deepEqual(a.modules.map(m => m.code), ['LG']);
  assert.deepEqual(a.scriptWork.map(w => w.code), ['LG']);
  assert.equal(node('spec.mjs', ['build-args', '--codes', 'ZZ'], d).code, 1);
  write(d, '.cc-code/prd/LG-登录.md', MODULE('LG', '登录', [['出错']]));
  const r = node('spec.mjs', ['build-args'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /LINT=fail/);
});

test('regress：无远端时断言取全部；无主代码升级为全部；挂起模块排除', () => {
  const d = tempProject();
  seedPrd(d, {
    '_index.md': INDEX([['COM', '公共', '-', 'src/styles/', '已完成'], ['LG', '登录', 'COM', 'src/login/', '已完成'], ['OR', '订单', 'COM', 'src/order/', '挂起']]),
    'COM-公共.md': MODULE('COM', '公共'),
    'LG-登录.md': MODULE('LG', '登录'),
    'OR-订单.md': MODULE('OR', '订单'),
  });
  assert.equal(bash('check-scope.sh', ['pass'], d).code, 0);
  write(d, 'src/login/a.ts', 'export const a = 1\n');
  let r = node('spec.mjs', ['regress'], d);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out, 'MODULES=COM,LG\nESCALATE=no\nSUSPENDED=OR\n');
  write(d, 'lib/x.ts', 'export const x = 1\n');
  r = node('spec.mjs', ['regress'], d);
  assert.equal(r.out, 'MODULES=COM,LG\nESCALATE=yes\nSUSPENDED=OR\n');
});

test('regress：有远端时 = owners(改动) ∪ 本次断言模块；改到公共升级', () => {
  const d = tempProject();
  seedPrd(d, {
    '_index.md': INDEX([['COM', '公共', '-', 'src/styles/', '已完成'], ['LG', '登录', 'COM', 'src/login/', '已完成'], ['OR', '订单', 'COM', 'src/order/', '已完成'], ['PY', '支付', 'COM', 'src/pay/', '挂起']]),
    'COM-公共.md': MODULE('COM', '公共'),
    'LG-登录.md': MODULE('LG', '登录'),
    'OR-订单.md': MODULE('OR', '订单'),
    'PY-支付.md': MODULE('PY', '支付'),
  });
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-remote-'));
  execFileSync('git', ['init', '-q', '--bare', bare]);
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'seed');
  git(d, 'remote', 'add', 'origin', bare);
  git(d, 'push', '-q', 'origin', 'HEAD:main');
  git(d, 'fetch', '-q', 'origin');
  write(d, 'src/login/a.ts', 'export const a = 1\n');
  write(d, '.cc-code/prd/OR-订单.md', MODULE('OR', '订单', [['正常'], ['出错'], ['边界']]));
  write(d, '.cc-code/prd/PY-支付.md', MODULE('PY', '支付', [['正常'], ['出错'], ['边界']]));
  let r = node('spec.mjs', ['regress'], d);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out, 'MODULES=LG,OR\nESCALATE=no\nSUSPENDED=PY\n');
  write(d, 'src/styles/a.css', 'a{}\n');
  r = node('spec.mjs', ['regress'], d);
  assert.equal(r.out, 'MODULES=COM,LG,OR\nESCALATE=yes\nSUSPENDED=PY\n');
});

test('summary：新增 / 修改 / 删除 / 不变 的识别与计数，执行预估与最长依赖链；计划非法退出码 1', () => {
  const d = tempProject();
  seedPrd(d, {
    '_index.md': INDEX([['COM', '公共', '-', 'src/styles/', '已完成'], ['LG', '登录', 'COM', 'src/login/', '已完成']]),
    'COM-公共.md': MODULE('COM', '公共'),
    'LG-登录.md': feats('LG', '登录', [
      [1, '登录', [['A-LG-1', '正常', 'a', 'b', 'c'], ['A-LG-2', '出错', 'a', 'b', 'c'], ['A-LG-3', '边界', 'a', 'b', 'c']]],
      [2, '记住我', [['A-LG-4', '正常', 'a', 'b', 'c']]],
      [3, '退出', [['A-LG-5', '正常', 'a', 'b', 'c']]],
    ]),
  });
  const next = {
    'prd/_index.md': INDEX([['COM', '公共', '-', 'src/styles/', '已完成'], ['LG', '登录', 'COM', 'src/login/', '待开发'], ['OR', '订单', 'LG', 'src/order/', '待开发']]),
    'prd/LG-登录.md': feats('LG', '登录', [
      [1, '登录', [['A-LG-1', '正常', 'a', 'b', 'c'], ['A-LG-2', '出错', 'a', 'b', '改了'], ['A-LG-6', '空数据', 'a', 'b', 'c']]],
      [3, '退出', [['A-LG-5', '正常', 'a', 'b', 'c']]],
      [4, '找回密码', [['A-LG-7', '正常', 'a', 'b', 'c'], ['A-LG-8', '权限', 'a', 'b', 'c']]],
    ]),
    'prd/OR-订单.md': MODULE('OR', '订单'),
  };
  const f = write(d, 'p.md', plan({ table: false, blocks: next }));
  const r = node('spec.mjs', ['summary', f], d);
  assert.equal(r.code, 0, r.out);
  const row = id => r.out.split('\n').find(l => l.includes(`| ${id} `));
  assert.equal(row('F-LG-1'), '| LG 登录 | F-LG-1 登录 | 已有（3 条断言） | 修改（3 条断言） | 新增 A-LG-6；修改 A-LG-2；删除 A-LG-3 |');
  assert.equal(row('F-LG-2'), '| LG 登录 | F-LG-2 记住我 | 已有（1 条断言） | 删除（1 条断言） | 删除 A-LG-4 |');
  assert.equal(row('F-LG-3'), '| LG 登录 | F-LG-3 退出 | 已有（1 条断言） | 不变（1 条断言） | — |');
  assert.equal(row('F-LG-4'), '| LG 登录 | F-LG-4 找回密码 | 无 | 新增（2 条断言） | 新增 A-LG-7、A-LG-8 |');
  assert.equal(row('F-OR-1'), '| OR 订单 | F-OR-1 主功能 | 无 | 新增（2 条断言） | 新增 A-OR-1、A-OR-2 |');
  assert.equal(row('F-COM-1'), undefined);
  assert.match(r.out, /\| 开发模块 \| LG、OR \|/);
  assert.match(r.out, /\| 新增断言数 \| 5 \|/);
  assert.match(r.out, /\| 修改断言数 \| 1 \|/);
  assert.match(r.out, /\| 删除断言数 \| 2 \|/);
  assert.match(r.out, /\| 最长依赖链 \| LG → OR \|/);
  const g = write(d, 'q.md', plan({ blocks: { 'prd/LG-登录.md': MODULE('LG', '登录', [['出错']]) } }));
  const bad = node('spec.mjs', ['summary', g], d);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /SUMMARY=fail/);
  assert.equal(node('spec.mjs', ['summary', path.join(d, 'none.md')], d).code, 1);
});

test('check-plan 原型去重：原型图一节或页面原型满足其一即可，都没有则失败', () => {
  const d = tempProject();
  seedPrd(d);
  const page = `${MODULE('LG', '登录')}\n## 三、页面\n\n### P-LG-1 登录页\n\n\`\`\`\n[ 账号 ]\n[ 登录 ]\n\`\`\`\n`;
  const viaPage = write(d, 'a.md', plan({ frontend: '有', proto: false, blocks: { 'prd/LG-登录.md': page } }));
  let r = node('spec.mjs', ['check-plan', viaPage], d);
  assert.equal(r.code, 0, r.out);
  const viaSection = write(d, 'b.md', plan({ frontend: '有', proto: true, blocks: { 'prd/LG-登录.md': MODULE('LG', '登录') } }));
  r = node('spec.mjs', ['check-plan', viaSection], d);
  assert.equal(r.code, 0, r.out);
  const none = write(d, 'c.md', plan({ frontend: '有', proto: false, blocks: { 'prd/LG-登录.md': MODULE('LG', '登录') } }));
  r = node('spec.mjs', ['check-plan', none], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /缺少「原型图」/);
  assert.match(r.out, /### P-…/);
});
