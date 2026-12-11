import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN, tempProject, seedPrd, node, bash, write, INDEX, MODULE, plan } from './helpers.mjs';

const TD = `# TD 待办

## 二、功能点与断言

### F-TD-1 新增

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
| A-TD-1 | 正常 | 无 | 在 todo-input 填「写周报」后点 todo-add | 返回 201 |
| A-TD-2 | 出错 | 无 | 标题为空点 todo-add | todo-error 显示「标题不能为空」 |

## 三、页面

### P-TD-1 列表页　路由：/todos

\`\`\`
[ 输入 ][ 添加 ]
\`\`\`

| 元素 | testid | 说明 |
| --- | --- | --- |
| 输入框 | todo-input | |
| 添加按钮 | todo-add | 点击新增 |

## 四、接口

| 方法 | 路径 | 用途 | 关键入参 | 关键出参 |
| --- | --- | --- | --- | --- |
| POST | /api/todos | 新增 | title | todo |
`;

function seed(d) {
  seedPrd(d, {
    '_index.md': INDEX([['COM', '公共', '-', 'package.json, src/styles/', '待开发'], ['TD', '待办', 'COM', 'src/todo/', '待开发']]),
    'COM-公共.md': MODULE('COM', '公共'),
    'TD-待办.md': TD,
  });
}

const ARGS_FILE = '.cc-code/.runtime/build-args.json';
const readArgs = d => JSON.parse(fs.readFileSync(path.join(d, ARGS_FILE), 'utf8'));

test('exec-args：完整对象写入 build-args.json，stdout 只有一行精简 JSON', () => {
  const d = tempProject();
  seed(d);
  write(d, '.cc-code/.runtime/state.json', JSON.stringify({ chain: 'plan-mvp', plan: '.cc-code/plans/p.md' }));
  write(d, '.cc-code/design.md', '# 设计规格\n');
  write(d, 'ans.txt', '按推荐做\n');
  const r = node('spec.mjs', ['exec-args', '--answers', 'ans.txt'], d);
  for (const n of ['chain', 'build', 'fix']) assert.equal(fs.readFileSync(path.join(d, `.cc-code/.runtime/workflows/${n}.workflow.js`), 'utf8'), fs.readFileSync(path.join(PLUGIN, 'references', `${n}.workflow.js`), 'utf8'));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out.trimEnd().split('\n').length, 1);
  const s = JSON.parse(r.out);
  assert.deepEqual(Object.keys(s), ['projectRoot', 'pluginRoot', 'chain', 'planArchive', 'designFile', 'concurrency', 'waitMs', 'assertsPerTask', 'devAgentType', 'checkerAgentType', 'runnerAgentType', 'answers', 'modules', 'scriptWork']);
  assert.equal(s.runnerAgentType, 'cc-code:runner');
  assert.equal(s.answers, '按推荐做\n');
  assert.equal(s.chain, 'plan-mvp');
  assert.deepEqual(s.modules, [
    { code: 'COM', name: '公共', deps: [], common: true, write: ['package.json', 'src/styles/'], file: '.cc-code/prd/COM-公共.md' },
    { code: 'TD', name: '待办', deps: ['COM'], common: false, write: ['src/todo/'], file: '.cc-code/prd/TD-待办.md' },
  ]);
  assert.deepEqual(s.scriptWork, [{ code: 'COM', part: 1, ids: ['A-COM-1', 'A-COM-2'] }, { code: 'TD', part: 1, ids: ['A-TD-1', 'A-TD-2'] }]);
  for (const k of ['assertRows', 'pages', 'apis', 'asserts', 'contracts', 'elements']) assert.equal(r.out.includes(`"${k}"`), false, `stdout 不应含 ${k}`);
  const full = readArgs(d);
  assert.deepEqual(full, JSON.parse(node('spec.mjs', ['build-args', '--answers', 'ans.txt'], d).out));
  assert.equal(fs.readFileSync(path.join(d, ARGS_FILE), 'utf8'), `${JSON.stringify(full, null, 2)}\n`);
  assert.deepEqual(fs.readdirSync(path.join(d, '.cc-code/.runtime')).filter(n => n.includes('.tmp')), []);
  const none = JSON.parse(node('spec.mjs', ['exec-args', '--scripts-only'], d).out);
  assert.equal(none.answers, '');
  assert.deepEqual(none.modules, []);
  assert.deepEqual(readArgs(d).modules, []);
});

test('exec-args：体检不过与未知模块码退出码 1', () => {
  const d = tempProject();
  seed(d);
  assert.equal(node('spec.mjs', ['exec-args', '--codes', 'ZZ'], d).code, 1);
  write(d, '.cc-code/prd/TD-待办.md', MODULE('TD', '待办', [['出错']]));
  const r = node('spec.mjs', ['exec-args'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /LINT=fail/);
});

test('task：没有 build-args.json 或读不懂 → TASK=missing，模块 / 份不存在也 missing', () => {
  const d = tempProject();
  seed(d);
  let r = node('spec.mjs', ['task', 'dev', 'TD'], d);
  assert.equal(r.code, 1);
  assert.equal(r.out, 'TASK=missing 先运行 spec.mjs exec-args\n');
  write(d, ARGS_FILE, '{坏的');
  assert.equal(node('spec.mjs', ['task', 'script', 'TD', '1'], d).out, 'TASK=missing 先运行 spec.mjs exec-args\n');
  assert.equal(node('spec.mjs', ['exec-args'], d).code, 0);
  r = node('spec.mjs', ['task', 'dev', 'ZZ'], d);
  assert.equal(r.code, 1);
  assert.equal(r.out, 'TASK=missing ZZ\n');
  r = node('spec.mjs', ['task', 'script', 'TD', '9'], d);
  assert.equal(r.code, 1);
  assert.equal(r.out, 'TASK=missing TD 9\n');
  assert.equal(node('spec.mjs', ['task', 'script', 'TD'], d).code, 2);
  assert.equal(node('spec.mjs', ['task', 'x', 'TD'], d).code, 2);
});

test('task dev：各段按顺序，与原提示词的数据一致', () => {
  const d = tempProject();
  seed(d);
  write(d, '.cc-code/design.md', '# 设计规格\n');
  write(d, 'ans.txt', '一、按推荐\n');
  assert.equal(node('spec.mjs', ['exec-args', '--answers', 'ans.txt'], d).code, 0);
  const a = readArgs(d);
  const root = a.projectRoot;
  const r = node('spec.mjs', ['task', 'dev', 'TD'], d);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out, `# 任务单：TD 待办

需求文件：${root}/.cc-code/prd/TD-待办.md（规则与边界、原型图在里面）
总览：${root}/.cc-code/prd/_index.md
视觉数值：${root}/.cc-code/design.md
依赖模块的需求文件（约定）：${root}/.cc-code/prd/COM-公共.md。它们是约定，按约定写（路由、接口方法与路径、数据字段照约定用）；对方可能正在同时开发，⛔ 等待对方完成、⛔ 改它的文件。
只准写：src/todo/

## 要实现的断言

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
| A-TD-1 | 正常 | 无 | 在 todo-input 填「写周报」后点 todo-add | 返回 201 |
| A-TD-2 | 出错 | 无 | 标题为空点 todo-add | todo-error 显示「标题不能为空」 |

## 页面与元素 testid

P-TD-1 列表页　路由：/todos
| 元素 | testid | 说明 |
| --- | --- | --- |
| 输入框 | todo-input |  |
| 添加按钮 | todo-add | 点击新增 |

## 接口

| 方法 | 路径 | 用途 | 关键入参 | 关键出参 |
| --- | --- | --- | --- | --- |
| POST | /api/todos | 新增 | title | todo |

## 主会话的回答

一、按推荐
`);
  const c = node('spec.mjs', ['task', 'dev', 'COM'], d).out;
  assert.match(c, /^只准写：package\.json、src\/styles\/\n公共模块：是\n本模块是「公共」模块：/m);
  assert.ok(c.includes(`、按 ${root}/.cc-code/design.md 第九章生成各端主题文件`));
  assert.ok(c.includes(`bash ${a.pluginRoot}/scripts/admin-base.sh <后台目录>`));
  assert.ok(c.includes(`规则见 ${a.pluginRoot}/references/frontend.md 第三节`));
  assert.doesNotMatch(c, /依赖模块的需求文件/);
  assert.doesNotMatch(c, /## 页面与元素 testid/, '没有页面的段省略');
  assert.doesNotMatch(c, /## 接口/, '没有接口的段省略');
  assert.doesNotMatch(r.out, /公共模块：是/);
});

test('task dev：没有 designFile / answers 时省略；没有 assertRows 时列断言号；单元格 | 与换行照 cell() 处理', () => {
  const d = tempProject();
  write(d, ARGS_FILE, JSON.stringify({
    projectRoot: '/p', pluginRoot: '/plug', designFile: '', answers: '', assertsPerTask: 4,
    modules: [
      { code: 'AA', name: '甲', deps: [], write: ['src/a/'], file: '.cc-code/prd/AA-甲.md', asserts: ['A-AA-1', 'A-AA-2'], common: false, contracts: [], pages: [], apis: [] },
      { code: 'BB', name: '乙', deps: [], write: ['src/b/'], file: './x.md', asserts: [], common: false, contracts: [], pages: [{ code: 'P-BB-1', name: '页', route: '', elements: [] }], apis: [{ method: 'GET', path: '/a|b', desc: '一\n  二', input: '', output: '' }], assertRows: [{ id: 'A-BB-1', scene: '正常', pre: 'x | y', op: '多\n行', expect: 'z' }] },
    ],
    scriptWork: [{ code: 'BB', part: 2, asserts: [{ id: 'A-BB-1', kind: 'STALE', scene: '正常', pre: 'p', op: 'o', expect: 'e' }, { id: 'A-BB-2', kind: 'NEW', scene: '出错', pre: 'p', op: 'o', expect: 'e' }], pages: [], apis: [] }],
  }));
  const a = node('spec.mjs', ['task', 'dev', 'AA'], d);
  assert.equal(a.code, 0, a.out);
  assert.equal(a.out, '# 任务单：AA 甲\n\n需求文件：/p/.cc-code/prd/AA-甲.md（规则与边界、原型图在里面）\n总览：/p/.cc-code/prd/_index.md\n只准写：src/a/\n\n## 要实现的断言\n\nA-AA-1、A-AA-2\n');
  const b = node('spec.mjs', ['task', 'dev', 'BB'], d).out;
  assert.ok(b.includes('需求文件：/p/x.md'));
  assert.ok(b.includes('| A-BB-1 | 正常 | x ／ y | 多 行 | z |'));
  assert.ok(b.includes('P-BB-1 页\n（没有元素表）'));
  assert.ok(b.includes('| GET | /a／b | 一 二 |  |  |'));
  const s = node('spec.mjs', ['task', 'script', 'BB', '2'], d);
  assert.equal(s.code, 0, s.out);
  assert.equal(s.out, `# 检测脚本任务：BB#2（本份 2 条，每份最多 4 条）

脚本目录：/p/.cc-code/test/check/BB/

## 要写的断言

| 断言 | 写法 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- | --- |
| A-BB-1 | 原文改了，重写已有脚本 | 正常 | p | o | e |
| A-BB-2 | 新写 | 出错 | p | o | e |

## 页面与元素 testid

（本模块没有页面）

## 接口

（本模块没有接口表）
`);
});

test('task script：六列断言、页面与接口来自 build-args 的 scriptWork', () => {
  const d = tempProject();
  seed(d);
  assert.equal(node('spec.mjs', ['exec-args', '--codes', 'TD'], d).code, 0);
  const root = readArgs(d).projectRoot;
  const r = node('spec.mjs', ['task', 'script', 'TD', '1'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^# 检测脚本任务：TD#1（本份 2 条，每份最多 4 条）\n\n/);
  assert.ok(r.out.includes(`脚本目录：${root}/.cc-code/test/check/TD/\n`));
  assert.ok(r.out.includes('| A-TD-1 | 新写 | 正常 | 无 | 在 todo-input 填「写周报」后点 todo-add | 返回 201 |'));
  assert.ok(r.out.includes('## 页面与元素 testid\n\nP-TD-1 列表页　路由：/todos\n| 元素 | testid | 说明 |'));
  assert.ok(r.out.includes('## 接口\n\n| 方法 | 路径 | 用途 | 关键入参 | 关键出参 |\n| --- | --- | --- | --- | --- |\n| POST | /api/todos | 新增 | title | todo |'));
});

test('Q5：已有非空 <断言号>.mjs 未登记也不进 scriptWork；空文件仍算缺；STALE 只看已登记', () => {
  const d = tempProject();
  seedPrd(d, { '_index.md': INDEX([['LG', '登录', '-', 'src/login/', '已完成']]), 'LG-登录.md': MODULE('LG', '登录', [['正常'], ['出错'], ['边界'], ['权限']]) });
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', 'run(async () => {})\n');
  write(d, '.cc-code/test/check/LG/A-LG-2.mjs', '  \n');
  write(d, '.cc-code/test/check/LG/A-LG-3.mjs', 'run(async () => {})\n');
  assert.equal(bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-3', '.cc-code/test/check/LG/A-LG-3.mjs'], d).code, 0);
  write(d, '.cc-code/prd/LG-登录.md', MODULE('LG', '登录', [['正常'], ['出错'], ['边界'], ['权限']]).replace('期望3', '期望三'));
  const a = JSON.parse(node('spec.mjs', ['build-args', '--scripts-only'], d).out);
  assert.deepEqual(a.scriptWork.flatMap(w => w.asserts.map(x => [x.id, x.kind])), [['A-LG-2', 'NEW'], ['A-LG-3', 'STALE'], ['A-LG-4', 'NEW']]);
  const s = JSON.parse(node('spec.mjs', ['exec-args', '--scripts-only'], d).out);
  assert.deepEqual(s.scriptWork, [{ code: 'LG', part: 1, ids: ['A-LG-2', 'A-LG-3', 'A-LG-4'] }]);
});

const DESIGN = (rows, head = '| 令牌 | 亮色 | 暗色 | 用在哪 |\n| --- | --- | --- | --- |') => `# 设计规格\n\n## 二、色彩\n\n${head}\n${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}\n\n## 三、字体\n\n| 项 | 取值 |\n| --- | --- |\n| primary | #FFFFFF |\n`;

test('contrast：WCAG 对比度，LOW 行与 CONTRAST 结果，永远退出码 0', () => {
  const d = tempProject();
  let r = node('spec.mjs', ['contrast'], d);
  assert.equal(r.code, 0);
  assert.equal(r.out, 'CONTRAST=skip\n');
  write(d, '.cc-code/design.md', DESIGN([
    ['background', '#FFF', '#0B0B0C', '底'],
    ['foreground', '`#0b0b0c`', '#EDEDED', '字'],
    ['primary', '#2563EB', '#3B82F6', '主'],
    ['primary-foreground', '#FFFFFF', '#FFFFFF', '主上字'],
    ['danger', '#16A34A', '#EF4444', '危险'],
    ['muted-foreground', '#71717A', '', '次级字'],
  ]));
  r = node('spec.mjs', ['contrast'], d);
  assert.equal(r.code, 0);
  assert.equal(r.out, 'LOW danger/background 3.3:1 亮色\nLOW primary-foreground/primary 3.7:1 暗色\nCONTRAST=low 2\n');
  write(d, 'ok.md', DESIGN([['background', '#FFFFFF'], ['primary', '#2563EB'], ['primary-foreground', '#fff'], ['secondary', '#F4F4F5']], '| 令牌 | 亮色 |\n| --- | --- |'));
  r = node('spec.mjs', ['contrast', 'ok.md'], d);
  assert.equal(r.code, 0);
  assert.equal(r.out, 'CONTRAST=ok\n', '#2563EB 上白字约 5.2:1 不报；缺 secondary-foreground 的配对跳过');
  write(d, 'none.md', '# 设计规格\n\n## 三、字体\n');
  assert.equal(node('spec.mjs', ['contrast', 'none.md'], d).out, 'CONTRAST=skip\n');
  assert.equal(node('spec.mjs', ['contrast', 'missing.md'], d).out, 'CONTRAST=skip\n');
});

test('summary：计划里有 design.md 或项目已有 design.md 时追加「### 对比度」', () => {
  const d = tempProject();
  seedPrd(d);
  const blocks = { 'prd/LG-登录.md': MODULE('LG', '登录', [['正常'], ['出错'], ['边界']]) };
  let r = node('spec.mjs', ['summary', write(d, 'a.md', plan({ blocks }))], d);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /对比度/);
  write(d, '.cc-code/design.md', DESIGN([['background', '#FFFFFF', '#000000', ''], ['foreground', '#111111', '#FFFFFF', '']]));
  r = node('spec.mjs', ['summary', write(d, 'b.md', plan({ blocks }))], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\| 最长依赖链 \| [^\n]*\|\n\n### 对比度\n\n全部达标（≥4\.5:1）\n$/);
  const low = DESIGN([['background', '#FFFFFF', '#000000', ''], ['danger', '#16A34A', '#EF4444', '']]);
  r = node('spec.mjs', ['summary', write(d, 'c.md', plan({ blocks: { ...blocks, 'design.md': low } }))], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /### 对比度\n\n- LOW danger\/background 3\.3:1 亮色\n$/);
});
