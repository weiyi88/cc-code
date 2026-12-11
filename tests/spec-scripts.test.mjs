import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tempProject, seedPrd, node, write, INDEX, MODULE, plan } from './helpers.mjs';

const TD = `# TD 待办

## 二、功能点与断言

### F-TD-1 新增

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
| A-TD-1 | 正常 | 无 | 在 todo-input 填「写周报」后点 todo-add | 返回 201，列表出现「写周报」 |
| A-TD-2 | 出错 | 无 | 标题为空点 todo-add，再点 save 按钮 | 返回 400 或 422 与错误码 TITLE_REQUIRED，todo-error 显示「标题不能为空」 |
| A-TD-3 | 边界 | 已有 3 条 | 用 POST 接口提交超过 200 字的标题，HTTP 请求带 JSON | 标题截断为 200 字，状态码 201 |
| A-TD-4 | 空数据 | 无待办 | 打开 /todos | 显示 empty 文案，NOT_FOUND 不出现，DONE 标记不显示 |

## 三、页面

### P-TD-1 列表页　路由：/todos

\`\`\`
[ 输入 ][ 添加 ]
\`\`\`

| 元素 | testid | 说明 |
| --- | --- | --- |
| 输入框 | todo-input | |
| 添加按钮 | todo-add | 点击新增 |
| 错误提示 | \`todo-error\` | 默认隐藏 |

## 四、接口

| 方法 | 路径 | 用途 | 关键入参 | 关键出参 |
| --- | --- | --- | --- | --- |
| POST | /api/todos | 新增 | title | todo |
`;

function seedTd(d) {
  seedPrd(d, { '_index.md': INDEX([['TD', '待办', '-', 'src/', '待开发']]), 'TD-待办.md': TD });
}

const script = (d, id, body) => write(d, `.cc-code/test/check/TD/${id}.mjs`, body);

test('lint-scripts：MISSING / WEAK / LINT=ok 与退出码', () => {
  const d = tempProject();
  seedTd(d);
  let r = node('spec.mjs', ['lint-scripts'], d);
  assert.equal(r.code, 1);
  for (const id of ['A-TD-1', 'A-TD-2', 'A-TD-3', 'A-TD-4']) assert.match(r.out, new RegExp(`^MISSING ${id}$`, 'm'));

  script(d, 'A-TD-1', `import { api, page, expect, run } from '../check-lib.mjs'\nrun(async () => {\n  const p = await page('/todos')\n  await p.getByTestId('todo-input').fill('写周报')\n  await p.getByTestId('todo-add').click()\n})\n`);
  script(d, 'A-TD-2', `// todo-add todo-error 400 422 TITLE_REQUIRED 「标题不能为空」\n/* 标题不能为空 */\nrun(async () => {})\n`);
  r = node('spec.mjs', ['lint-scripts', 'TD'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /^WEAK A-TD-1 缺少：201$/m);
  assert.match(r.out, /^WEAK A-TD-2 缺少：todo-add、todo-error、标题不能为空、TITLE_REQUIRED、400、422$/m, '注释里的记号不算');

  script(d, 'A-TD-1', `import { api, page, expect, run } from '../check-lib.mjs'\nrun(async () => {\n  const r = await api('POST', '/api/todos', { title: '写周报' })\n  expect(r.status === 201, '返回 201', r.status)\n  const p = await page('/todos')\n  await p.getByTestId('todo-input').fill('写周报')\n  await p.getByTestId('todo-add').click()\n})\n`);
  script(d, 'A-TD-2', `run(async () => {\n  const r = await api('POST', '/api/todos', { title: '' })\n  expect([400, 422].includes(r.status) && r.body.code === 'TITLE_REQUIRED', '400', r.status)\n  const p = await page('/todos')\n  await p.getByTestId('todo-add').click()\n  expect(await p.getByTestId('todo-error').textContent() === '标题不能为空', 'x', 'y')\n})\n`);
  script(d, 'A-TD-3', `run(async () => {\n  const r = await api('POST', '/api/todos', { title: 'a'.repeat(201) })\n  expect(r.status === 201, '201', r.status)\n})\n`);
  script(d, 'A-TD-4', `run(async () => {\n  const r = await api('GET', '/api/x')\n  expect(r.body.code !== 'NOT_FOUND' && !r.body.DONE, 'ok', 'no')\n})\n`);
  write(d, '.cc-code/test/check/check-lib.mjs', 'export const BASE = 1\n');
  r = node('spec.mjs', ['lint-scripts'], d);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out, 'LINT=ok\n', '根目录的 check-lib.mjs 不当脚本');
});

test('lint-scripts：testid 只认页面元素表声明过的；HTTP 方法、普通英文与非状态码数字不算记号', () => {
  const d = tempProject();
  seedTd(d);
  for (const id of ['A-TD-1', 'A-TD-2', 'A-TD-4']) script(d, id, 'x\n');
  script(d, 'A-TD-3', 'run(async () => {})\n');
  const r = node('spec.mjs', ['lint-scripts', 'TD'], d);
  assert.equal(r.code, 1);
  const line = id => r.out.split('\n').find(l => l.startsWith(`WEAK ${id} `)) || '';
  assert.doesNotMatch(line('A-TD-2'), /save/, '未声明的英文词不算 testid');
  assert.match(line('A-TD-3'), /^WEAK A-TD-3 缺少：201$/, '200 字不是状态码，POST / HTTP / JSON 不是错误码');
  assert.match(line('A-TD-4'), /^WEAK A-TD-4 缺少：NOT_FOUND、DONE$/, 'empty 未声明不算 testid；≥4 位全大写算错误码');
});

test('lint-scripts：未知模块码与需求体检不过退出码 1', () => {
  const d = tempProject();
  seedTd(d);
  assert.equal(node('spec.mjs', ['lint-scripts', 'ZZ'], d).code, 1);
  write(d, '.cc-code/prd/TD-待办.md', MODULE('TD', '待办', [['出错']]));
  const r = node('spec.mjs', ['lint-scripts'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /LINT=fail/);
});

test('build-args：pages 解析 P- 小节与元素表，scriptWork 带断言五列原文、页面与接口', () => {
  const d = tempProject();
  seedTd(d);
  const a = JSON.parse(node('spec.mjs', ['build-args'], d).out);
  const m = a.modules[0];
  assert.deepEqual(m.pages, [{ code: 'P-TD-1', name: '列表页', route: '/todos', elements: [
    { name: '输入框', testid: 'todo-input', desc: '' },
    { name: '添加按钮', testid: 'todo-add', desc: '点击新增' },
    { name: '错误提示', testid: 'todo-error', desc: '默认隐藏' },
  ] }]);
  assert.deepEqual(m.apis, [{ method: 'POST', path: '/api/todos', desc: '新增', input: 'title', output: 'todo' }]);
  assert.equal(m.assertRows.length, 4);
  const w = a.scriptWork[0];
  assert.deepEqual(w.asserts[0], { id: 'A-TD-1', kind: 'NEW', scene: '正常', pre: '无', op: '在 todo-input 填「写周报」后点 todo-add', expect: '返回 201，列表出现「写周报」' });
  assert.deepEqual(w.pages, m.pages);
  assert.deepEqual(w.apis, m.apis);
  const s = JSON.parse(node('spec.mjs', ['build-args', '--scripts-only'], d).out);
  assert.deepEqual(s.modules, []);
  assert.deepEqual(s.scriptWork[0].pages, m.pages, '--scripts-only 时检测员仍拿得到页面元素表');
});

test('lint-scripts：操作里的「」是要点的按钮或输入，不算必须校验的记号；期望里的才算', () => {
  const d = tempProject();
  const td = TD.replace('| A-TD-1 | 正常 | 无 | 在 todo-input 填「写周报」后点 todo-add | 返回 201，列表出现「写周报」 |', '| A-TD-1 | 正常 | 无 | 点 todo-add「添加」 | 返回 201 |');
  seedPrd(d, { '_index.md': INDEX([['TD', '待办', '-', 'src/', '待开发']]), 'TD-待办.md': td });
  script(d, 'A-TD-1', `run(async () => {\n  const p = await page('/todos')\n  await p.getByTestId('todo-add').click()\n  expect(201 === 201, 'x', 'y')\n})\n`);
  const r = node('spec.mjs', ['lint-scripts', 'TD'], d);
  assert.doesNotMatch(r.out, /WEAK A-TD-1/, r.out);
});

test('build-args：模块自己没有页面（如公共）时，检测员任务单带上全部模块的页面元素表', () => {
  const d = tempProject();
  seedPrd(d, { '_index.md': INDEX([['COM', '公共', '-', 'package.json', '待开发'], ['TD', '待办', 'COM', 'src/', '待开发']]), 'COM-公共.md': MODULE('COM', '公共'), 'TD-待办.md': TD });
  const a = JSON.parse(node('spec.mjs', ['build-args'], d).out);
  const td = a.modules.find(m => m.code === 'TD');
  assert.deepEqual(a.scriptWork.find(w => w.code === 'COM').pages, td.pages);
  assert.deepEqual(a.scriptWork.find(w => w.code === 'TD').pages, td.pages);
});

const base = d => JSON.parse(fs.readFileSync(path.join(d, '.cc-code/.runtime/base.json'), 'utf8'));

test('apply-plan 写 base.json：commit 为写入前 HEAD，asserts 为新增与改动的断言；失败不写', () => {
  const d = tempProject();
  seedPrd(d);
  execFileSync('git', ['add', '-A'], { cwd: d });
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'prd'], { cwd: d });
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: d, encoding: 'utf8' }).trim();
  const bad = write(d, 'bad.md', plan({ blocks: { 'prd/LG-登录.md': MODULE('LG', '登录', [['出错']]) } }));
  assert.equal(node('spec.mjs', ['apply-plan', bad], d).code, 1);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/base.json')), false);
  const next = MODULE('LG', '登录', [['正常'], ['出错'], ['边界']]).replace('期望1', '期望一');
  const good = write(d, 'good.md', plan({ blocks: { 'prd/LG-登录.md': next } }));
  const r = node('spec.mjs', ['apply-plan', good], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, new RegExp(`^BASE=${head}$`, 'm'));
  assert.match(r.out, /^BASE_ASSERTS=A-LG-1,A-LG-3$/m);
  assert.deepEqual(base(d), { commit: head, asserts: ['A-LG-1', 'A-LG-3'] });
});

test('apply-plan 写 base.json：非 git 仓库与无提交时 commit 为 null，新项目断言全部算新增', () => {
  const blocks = { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') };
  const d = tempProject({ git: false });
  const f = write(d, 'p.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks }));
  let r = node('spec.mjs', ['apply-plan', f], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^BASE=null$/m);
  assert.deepEqual(base(d), { commit: null, asserts: ['A-COM-1', 'A-COM-2', 'A-LG-1', 'A-LG-2'] });

  const e = tempProject({ git: false });
  execFileSync('git', ['init', '-q'], { cwd: e });
  const g = write(e, 'p.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks }));
  r = node('spec.mjs', ['apply-plan', g], e);
  assert.equal(r.code, 0, r.out);
  assert.equal(base(e).commit, null);
});

test('context：不指定模块只给摘要、模块表（断言数、检测脚本）、项目命令与模板路径，不展开断言', () => {
  const d = tempProject();
  seedTd(d);
  script(d, 'A-TD-1', 'x\n');
  const r = node('spec.mjs', ['context'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^需求摘要：登录。$/m);
  assert.match(r.out, /^需求体检：LINT=ok$/m);
  assert.match(r.out, /^\| TD \| 待办 \| - \| src\/ \| 待开发 \| 4 \| 已有 1 \/ 缺 3 \|$/m);
  assert.match(r.out, /^\| 地址 \| http:\/\/localhost:3000 \|$/m);
  assert.match(r.out, /确认包模板：.*templates\/plan\.md\n$/);
  assert.doesNotMatch(r.out, /A-TD-1|todo-input|\/api\/todos/);
  assert.doesNotMatch(r.out, /最近提交/);
});

test('context <模块码> --full：原样输出 _index.md 与模块需求文件全文，不再重复拆表', () => {
  const d = tempProject();
  const td = `${TD}\n## 五、规则与边界\n\n- 标题最长 200 字\n`;
  seedPrd(d, { '_index.md': INDEX([['TD', '待办', '-', 'src/', '待开发']]), 'TD-待办.md': td });
  const r = node('spec.mjs', ['context', 'TD', '--full'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^## 原文 \.cc-code\/prd\/_index\.md$/m);
  assert.ok(r.out.includes(td.trimEnd()), r.out);
  assert.equal(r.out.split('| A-TD-2 |').length, 2);
  assert.match(r.out, /^检测脚本：已有 0 \/ 缺 4/m);
});

test('context <模块码>：展开断言五列原文、页面元素表、接口、规则与边界、缺哪些检测脚本；未知模块退出码 1', () => {
  const d = tempProject();
  seedPrd(d, { '_index.md': INDEX([['TD', '待办', '-', 'src/', '待开发']]), 'TD-待办.md': `${TD}\n## 五、规则与边界\n\n- 标题最长 200 字\n` });
  script(d, 'A-TD-1', 'x\n');
  const r = node('spec.mjs', ['context', 'TD'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^## TD 待办（\.cc-code\/prd\/TD-待办\.md）$/m);
  assert.match(r.out, /^### F-TD-1 新增$/m);
  assert.match(r.out, /^\| A-TD-2 \| 出错 \| 无 \| 标题为空点 todo-add，再点 save 按钮 \| 返回 400 或 422 与错误码 TITLE_REQUIRED，todo-error 显示「标题不能为空」 \|$/m);
  assert.match(r.out, /^\| P-TD-1 列表页 \| \/todos \| 错误提示 \| todo-error \| 默认隐藏 \|$/m);
  assert.match(r.out, /^\| POST \| \/api\/todos \| 新增 \| title \| todo \|$/m);
  assert.match(r.out, /^- 标题最长 200 字$/m);
  assert.match(r.out, /^检测脚本：已有 1 \/ 缺 3（缺 A-TD-2、A-TD-3、A-TD-4）$/m);
  const z = node('spec.mjs', ['context', 'ZZ'], d);
  assert.equal(z.code, 1);
  assert.match(z.out, /模块表里没有：ZZ/);
});

test('context --diff：列出最近一次提交的文件与归属模块；非 git 时省略；没有模块表也能用', () => {
  const d = tempProject();
  seedPrd(d);
  write(d, 'src/login/a.ts', 'a\n');
  write(d, 'src/styles/t.css', 'b\n');
  write(d, 'lib/x.ts', 'c\n');
  execFileSync('git', ['add', '-A'], { cwd: d });
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', '加登录'], { cwd: d });
  const r = node('spec.mjs', ['context', '--diff'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^## 最近提交 [0-9a-f]+ 加登录$/m);
  assert.match(r.out, /^\| src\/login\/a\.ts \| 1 \| 0 \| LG \|$/m);
  assert.match(r.out, /^\| src\/styles\/t\.css \| 1 \| 0 \| COM（公共） \|$/m);
  assert.match(r.out, /^\| lib\/x\.ts \| 1 \| 0 \| 无主 \|$/m);
  assert.match(r.out, /^\| \.cc-code\/prd\/LG-登录\.md \| \d+ \| 0 \| 需求 \/ 文档 \|$/m);
  assert.match(r.out, /^回归范围：MODULES=COM,LG ESCALATE=yes$/m);
  assert.doesNotMatch(r.out, /A-LG-1 \|/);

  const n = tempProject({ git: false });
  const nr = node('spec.mjs', ['context', '--diff'], n);
  assert.equal(nr.code, 0, nr.out);
  assert.match(nr.out, /还没有 prd\/_index\.md/);
  assert.doesNotMatch(nr.out, /最近提交/);
  assert.match(nr.out, /确认包模板：/);
});
