import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN } from './helpers.mjs';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function load(name) {
  const src = fs.readFileSync(path.join(PLUGIN, 'references', name), 'utf8');
  assert.match(src, /^export const meta = \{/);
  const body = src.replace(/^export const meta =/, 'const meta =');
  return new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', body);
}

function harness(answer, delay = () => 5) {
  const calls = [];
  const events = [];
  let running = 0;
  let peak = 0;
  const byLabel = {};
  async function agent(prompt, opts = {}) {
    running++;
    peak = Math.max(peak, running);
    const label = opts.label || '';
    byLabel[label] = (byLabel[label] || 0) + 1;
    const call = { label, prompt, opts, start: calls.length, running };
    calls.push(call);
    events.push(`start:${label}`);
    await new Promise(r => setTimeout(r, delay(label)));
    running--;
    call.ended = true;
    events.push(`end:${label}`);
    return answer(label, prompt, opts);
  }
  const parallel = thunks => Promise.all(thunks.map(t => t().catch(() => null)));
  const pipeline = (items, ...stages) => Promise.all(items.map(async (it, i) => {
    let prev = it;
    for (const s of stages) {
      try { prev = await s(prev, it, i); } catch { return null; }
    }
    return prev;
  }));
  return { agent, parallel, pipeline, calls, events, get peak() { return peak; }, byLabel };
}

const mod = (code, deps = [], common = false, contracts = []) => ({ code, name: code, deps, write: [`src/${code}/`], file: `.cc-code/prd/${code}-x.md`, asserts: [`A-${code}-1`], common, contracts });
const part = (code, n, ids) => ({ code, file: `.cc-code/prd/${code}-x.md`, part: n, asserts: ids.map(id => ({ id, kind: 'NEW' })) });
const okAnswer = label => (label.startsWith('开发:')
  ? { module: label.slice(3), files: ['f'], complete: true, questions: [] }
  : { module: label.slice(5), written: ['x'] });
const noop = () => {};

test('build：只为已完成且无待答问题的受管模块保存交接点', async () => {
  const run = load('build.workflow.js');
  const h = harness(label => {
    if (label.startsWith('交接:')) return { out: 'CHECKPOINT=ok A' };
    if (label === '开发:B') return { module: 'B', complete: false, files: [] };
    if (label === '开发:C') return { ...okAnswer(label), questions: [{ implemented: false }] };
    return okAnswer(label);
  });
  const modules = ['A', 'B', 'C'].map(c => mod(c));
  const taskId = 'task-20261223-111111-1234abcd';
  const r = await run({ modules, taskId }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.deepEqual(r.done, ['A']);
  const receipts = h.calls.filter(c => c.opts.agentType === 'cc-code:runner');
  assert.equal(receipts.length, 1);
  assert.ok(receipts[0].prompt.includes(`checkpoint ${taskId} A`));
  assert.ok(h.events.indexOf('end:开发:A') < h.events.indexOf('start:交接:A'));
});

test('build：契约先行，所有模块不等依赖同时开工', async () => {
  const run = load('build.workflow.js');
  const h = harness(okAnswer, () => 20);
  const modules = [mod('COM', [], true), mod('A', ['COM']), mod('B', ['A']), mod('E', ['A', 'B'])];
  const res = await run({ modules, scriptWork: [], concurrency: 6, projectRoot: '/p' }, h.agent, h.parallel, h.pipeline, noop, noop);
  const firstEnd = h.events.findIndex(e => e.startsWith('end:'));
  const devStarts = h.events.slice(0, firstEnd).filter(e => e.startsWith('start:开发:'));
  assert.equal(devStarts.length, 4, '4 个模块应在任何一个完成前全部开工');
  assert.deepEqual(res.done, ['COM', 'A', 'B', 'E']);
  assert.deepEqual(res.suspended, []);
});

test('build：dev 与检测员共用槽位，总并发不超过 concurrency，旧参数 checkerConcurrency 忽略', async () => {
  const run = load('build.workflow.js');
  const h = harness(okAnswer, label => (label.startsWith('开发:') ? 30 : 10));
  const modules = [mod('A'), mod('B'), mod('C')];
  const scriptWork = [part('A', 1, ['A-A-1']), part('B', 1, ['A-B-1']), part('C', 1, ['A-C-1']), part('C', 2, ['A-C-2'])];
  const res = await run({ modules, scriptWork, concurrency: 3, checkerConcurrency: 10 }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.equal(h.peak, 3);
  assert.equal(res.scriptReports.length, 4);
  assert.equal(res.devReports.length, 3);
});

test('build：缺省总槽位是 6', async () => {
  const run = load('build.workflow.js');
  const h = harness(okAnswer, () => 10);
  const modules = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(c => mod(c));
  await run({ modules, scriptWork: [] }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.equal(h.peak, 6);
});

test('build：dev 优先，没有 dev 可派了才派检测员，两类任务同时在飞', async () => {
  const run = load('build.workflow.js');
  const h = harness(okAnswer, label => (label.startsWith('开发:') ? 20 : 10));
  const modules = [mod('A'), mod('B'), mod('C')];
  const scriptWork = [part('A', 1, ['A-A-1']), part('B', 1, ['A-B-1']), part('C', 1, ['A-C-1']), part('C', 2, ['A-C-2'])];
  await run({ modules, scriptWork, concurrency: 2 }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.ok(h.calls[0].label.startsWith('开发:') && h.calls[1].label.startsWith('开发:'), '前两个开工的必须都是 dev');
  assert.ok(h.calls[2].label.startsWith('开发:'), '还有 dev 没开工时不派检测员');
  assert.ok(h.calls.slice(3).every(c => c.label.startsWith('检测脚本:')));
  const firstChecker = h.calls.findIndex(c => c.label.startsWith('检测脚本:'));
  assert.equal(h.calls[firstChecker].running, 2, '检测员开工时应有 dev 仍在飞');
});

test('build：每份 scriptWork 一个检测员，label 带份号，写脚本调用 effort=low，dev 不设 effort', async () => {
  const run = load('build.workflow.js');
  const h = harness(okAnswer);
  const scriptWork = [part('TD', 1, ['A-TD-1', 'A-TD-2', 'A-TD-3', 'A-TD-4']), part('TD', 2, ['A-TD-5']), part('UX', 1, ['A-UX-1']), { code: 'Z', file: 'z.md', part: 1, asserts: [] }];
  const res = await run({ modules: [mod('TD')], scriptWork, concurrency: 6, projectRoot: '/p', pluginRoot: '/plug' }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.equal(h.byLabel['检测脚本:TD#1'], 1);
  assert.equal(h.byLabel['检测脚本:TD#2'], 1);
  assert.equal(h.byLabel['检测脚本:UX#1'], 1);
  assert.equal(h.byLabel['检测脚本:Z#1'], undefined);
  assert.equal(res.scriptReports.length, 3);
  for (const c of h.calls) {
    if (c.label.startsWith('检测脚本:')) assert.equal(c.opts.effort, 'low', c.label);
    else assert.equal(c.opts.effort, undefined, c.label);
  }
  assert.match(h.calls.find(c => c.label === '检测脚本:TD#2').prompt, /A-TD-5/);
  assert.doesNotMatch(h.calls.find(c => c.label === '检测脚本:TD#2').prompt, /A-TD-1/);
});

test('build：有未实现的疑问、未完成或返回 null 的模块挂起；已按推荐实现的疑问不挂起；不级联', async () => {
  const run = load('build.workflow.js');
  const h = harness(label => {
    const code = label.slice(3);
    if (code === 'A') return { module: 'A', files: [], complete: true, questions: [{ question: '锁定多久？', recommend: '15 分钟' }] };
    if (code === 'C') return null;
    if (code === 'D') return { module: 'D', files: [], complete: false, questions: [] };
    if (code === 'F') return { module: 'F', files: [], complete: true, questions: [{ question: '空筛选显示什么？', recommend: '还没有待办', implemented: true }] };
    return { module: code, files: [], complete: true, questions: [] };
  });
  const res = await run({ modules: [mod('A', ['DONE']), mod('B', ['A']), mod('C'), mod('D'), mod('E', ['C', 'D']), mod('F')], scriptWork: [] }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.deepEqual(res.done, ['B', 'E', 'F']);
  assert.deepEqual(res.suspended, ['A', 'C', 'D']);
  assert.equal(h.byLabel['开发:B'], 1);
  assert.equal(h.byLabel['开发:E'], 1);
  assert.equal(res.devReports.length, 6);
  assert.equal(res.devReports[2].complete, false);
});

test('build：dev 提示词含纪律与 contracts 路径；检测员提示词含 check-lib、等待超时，不再登记与查语法', async () => {
  const run = load('build.workflow.js');
  const h = harness(okAnswer);
  const modules = [mod('COM', [], true), mod('A', ['COM'], false, ['.cc-code/prd/COM-x.md'])];
  await run({ modules, scriptWork: [part('A', 1, ['A-A-1'])], projectRoot: '/p', pluginRoot: '/plug' }, h.agent, h.parallel, h.pipeline, noop, noop);
  const com = h.calls.find(c => c.label === '开发:COM').prompt;
  const a = h.calls.find(c => c.label === '开发:A').prompt;
  for (const p of [com, a]) {
    assert.match(p, /⛔ 运行任何安装命令/);
    assert.match(p, /playwright install/);
    assert.match(p, /⛔ 启动服务/);
    assert.match(p, /⛔ 跑任何检查或测试/);
  }
  assert.match(com, /「公共」模块/);
  assert.match(com, /只准写：src\/COM\//);
  assert.doesNotMatch(com, /能跑通/);
  assert.match(com, /写对依赖声明/);
  assert.match(a, /\/p\/\.cc-code\/prd\/COM-x\.md/);
  assert.match(a, /⛔ 等待/);
  assert.doesNotMatch(com, /依赖模块的需求文件/);
  const chk = h.calls.find(c => c.label === '检测脚本:A#1').prompt;
  assert.match(chk, /最多 10 秒/);
  assert.match(chk, /⛔ 无限等待/);
  assert.match(chk, /⛔ 断言依赖全局状态/);
  assert.match(chk, /⛔ 运行 playwright install/);
  assert.match(chk, /data-testid/);
  assert.match(chk, /零注释/);
  assert.match(chk, /from '\.\.\/check-lib\.mjs'/);
  assert.match(chk, /\/p\/\.cc-code\/test\/check\/A\/<断言号>\.mjs/);
  assert.doesNotMatch(chk, /covers-write/);
  assert.doesNotMatch(chk, /node --check/);
  assert.doesNotMatch(chk, /chromium\.launch/);
});

const rowPart = (code, n, rows) => ({ code, file: `.cc-code/prd/${code}-x.md`, part: n, asserts: rows, pages: [{ code: `P-${code}-1`, name: '列表页', route: '/todos', elements: [{ name: '添加按钮', testid: 'todo-add', desc: '点击新增' }] }], apis: [{ method: 'POST', path: '/api/todos', desc: '新增', input: 'title', output: 'todo' }] });

test('build：检测员提示直接给断言五列原文、页面元素表与接口，⛔ 再读需求，⛔ 运行与登记', async () => {
  const run = load('build.workflow.js');
  const h = harness(okAnswer);
  const rows = [
    { id: 'A-A-1', kind: 'NEW', scene: '正常', pre: '已登录', op: '点 todo-add', expect: '返回 201，出现「写周报」' },
    { id: 'A-A-2', kind: 'STALE', scene: '出错', pre: '无', op: '提交 a|b', expect: '错误码 TITLE_REQUIRED' },
  ];
  await run({ modules: [], scriptWork: [rowPart('A', 1, rows)], projectRoot: '/p', pluginRoot: '/plug' }, h.agent, h.parallel, h.pipeline, noop, noop);
  const chk = h.calls.find(c => c.label === '检测脚本:A#1').prompt;
  assert.match(chk, /\| A-A-1 \| 新写 \| 正常 \| 已登录 \| 点 todo-add \| 返回 201，出现「写周报」 \|/);
  assert.match(chk, /\| A-A-2 \| 原文改了，重写已有脚本 \| 出错 \| 无 \| 提交 a／b \| 错误码 TITLE_REQUIRED \|/);
  assert.match(chk, /P-A-1 列表页　路由：\/todos/);
  assert.match(chk, /\| 添加按钮 \| todo-add \| 点击新增 \|/);
  assert.match(chk, /\| POST \| \/api\/todos \|/);
  assert.match(chk, /⛔ 再去读需求文件或业务代码/);
  assert.match(chk, /⛔ 运行脚本/);
  assert.match(chk, /一个脚本只判一条断言/);
  assert.match(chk, /freshApp/);
  assert.match(chk, /一轮把全部脚本写完/);
  assert.match(chk, /中文、120 字以内/);
  assert.doesNotMatch(chk, /需求文件：/);
});

test('build：dev 提示直接给本模块断言原文与页面元素表；两个 schema 的 note 限 120 字', async () => {
  const run = load('build.workflow.js');
  const h = harness(okAnswer);
  const m = { ...mod('A'), pages: rowPart('A', 1, []).pages, apis: rowPart('A', 1, []).apis, assertRows: [{ id: 'A-A-1', scene: '正常', pre: '已登录', op: '点 todo-add', expect: '返回 201' }] };
  await run({ modules: [m], scriptWork: [part('A', 1, ['A-A-1'])], projectRoot: '/p' }, h.agent, h.parallel, h.pipeline, noop, noop);
  const dev = h.calls.find(c => c.label === '开发:A');
  assert.match(dev.prompt, /\| A-A-1 \| 正常 \| 已登录 \| 点 todo-add \| 返回 201 \|/);
  assert.match(dev.prompt, /\| 添加按钮 \| todo-add \| 点击新增 \|/);
  assert.match(dev.prompt, /\| POST \| \/api\/todos \|/);
  assert.match(dev.prompt, /\/p\/\.cc-code\/prd\/A-x\.md/);
  assert.match(dev.prompt, /中文、120 字以内/);
  assert.equal(dev.opts.schema.properties.note.maxLength, 120);
  const chk = h.calls.find(c => c.label === '检测脚本:A#1');
  assert.equal(chk.opts.schema.properties.note.maxLength, 120);
});

test('build：answers 会传给 dev', async () => {
  const run = load('build.workflow.js');
  const h = harness(() => ({ module: 'A', files: [], complete: true }));
  await run({ modules: [mod('A')], scriptWork: [], answers: '锁定 15 分钟' }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.match(h.calls[0].prompt, /锁定 15 分钟/);
});

test('fix round：每个模块先判定，只有代码错才派 dev；脚本错与需求矛盾不派 dev', async () => {
  const run = load('fix.workflow.js');
  const h = harness((label) => {
    if (label === '判定:A') return { module: 'A', items: [{ id: 'A-A-1', verdict: 'code', expected: 'x', actual: 'y' }] };
    if (label === '判定:B') return { module: 'B', items: [{ id: 'A-B-1', verdict: 'script' }, { id: 'A-B-2', verdict: 'spec' }] };
    return { module: label.slice(3), files: ['f'], fixed: ['A-A-1'] };
  });
  const modules = [
    { code: 'A', file: 'a.md', write: ['src/a/'], failures: [{ id: 'A-A-1', output: 'FAIL' }], plan: [{ id: 'A-A-1', cause: '少判断', fix: '加判断' }] },
    { code: 'B', file: 'b.md', write: ['src/b/'], failures: [{ id: 'A-B-1', output: 'FAIL' }, { id: 'A-B-2', output: 'FAIL' }] },
    { code: 'C', file: 'c.md', failures: [] },
  ];
  const res = await run({ mode: 'round', round: 2, modules }, h.agent, h.parallel, h.pipeline, () => {}, () => {});
  assert.equal(res.results.length, 2);
  assert.equal(h.byLabel['修复:A'], 1);
  assert.equal(h.byLabel['修复:B'], undefined);
  assert.equal(h.byLabel['判定:C'], undefined);
  const fixPrompt = h.calls.find(c => c.label === '修复:A').prompt;
  assert.match(fixPrompt, /原因 少判断；方案 加判断/);
  assert.match(fixPrompt, /只准写：src\/a\//);
  assert.match(h.calls.find(c => c.label === '判定:B').prompt, /⛔ 放宽断言原文/);
  assert.match(fixPrompt, /⛔ 运行任何安装命令/);
  assert.match(fixPrompt, /⛔ 启动服务/);
  assert.match(fixPrompt, /⛔ 跑任何检查或测试/);
  const triage = h.calls.find(c => c.label === '判定:A').prompt;
  assert.match(triage, /CC_BASE_URL/);
  assert.match(triage, /CC_BROWSER_CHANNEL/);
  assert.match(triage, /⛔ 运行 playwright install/);
  assert.match(triage, /from '\.\.\/check-lib\.mjs'/);
  assert.match(triage, /一个脚本只判一条断言/);
  assert.doesNotMatch(triage, /covers-write/);
  assert.doesNotMatch(triage, /lint-scripts/, '没有体检失败时不提体检');
  assert.match(triage, /中文、120 字以内/);
  assert.match(fixPrompt, /中文、120 字以内/);
  assert.equal(h.calls.find(c => c.label === '判定:A').opts.schema.properties.note.maxLength, 120);
  assert.equal(h.calls.find(c => c.label === '修复:A').opts.schema.properties.note.maxLength, 120);
});

test('build / fix：等待上限与每份断言数来自 args（waitMs / assertsPerTask），缺省 10 秒、4 条', async () => {
  const build = load('build.workflow.js');
  const h = harness(okAnswer);
  const logs = [];
  await build({ modules: [], scriptWork: [part('A', 1, ['A-A-1', 'A-A-2'])], waitMs: 20000, assertsPerTask: 6, projectRoot: '/p' }, h.agent, h.parallel, h.pipeline, noop, m => logs.push(m));
  const chk = h.calls.find(c => c.label === '检测脚本:A#1').prompt;
  assert.match(chk, /最多 20 秒（用 WAIT）/);
  assert.doesNotMatch(chk, /最多 10 秒/);
  assert.match(chk, /本份 2 条断言（每份最多 6 条）/);
  assert.match(logs.join('\n'), /每份最多 6 条/);
  const h0 = harness(okAnswer);
  await build({ modules: [], scriptWork: [part('A', 1, ['A-A-1'])] }, h0.agent, h0.parallel, h0.pipeline, noop, noop);
  assert.match(h0.calls[0].prompt, /最多 10 秒（用 WAIT）/);
  assert.match(h0.calls[0].prompt, /每份最多 4 条/);
  const fix = load('fix.workflow.js');
  const hf = harness(() => ({ module: 'A', items: [] }));
  await fix({ mode: 'round', waitMs: 15000, modules: [{ code: 'A', file: 'a.md', failures: [{ id: 'A-A-1', output: 'FAIL' }] }] }, hf.agent, hf.parallel, hf.pipeline, noop, noop);
  assert.match(hf.calls[0].prompt, /每次等待最多 15 秒（WAIT）/);
  const src = fs.readFileSync(path.join(PLUGIN, 'references/build.workflow.js'), 'utf8');
  assert.doesNotMatch(src.slice(0, src.indexOf('}\n') + 2), /≤\d/, 'meta 不写死每份条数');
});

test('fix round：lint-scripts 的 WEAK / MISSING 按脚本问题处理，补真实校验，⛔ 塞无效字符串', async () => {
  const run = load('fix.workflow.js');
  const h = harness(label => ({ module: label.slice(3), items: [{ id: 'A-A-1', verdict: 'script' }] }));
  const modules = [{ code: 'A', file: 'a.md', write: ['src/a/'], failures: [{ id: 'A-A-1', output: 'WEAK A-A-1 缺少：todo-add、201' }, { id: 'A-A-2', output: 'MISSING A-A-2' }] }];
  await run({ mode: 'round', modules }, h.agent, h.parallel, h.pipeline, () => {}, () => {});
  const triage = h.calls.find(c => c.label === '判定:A').prompt;
  assert.match(triage, /WEAK A-A-1 缺少：todo-add、201/);
  assert.match(triage, /spec\.mjs lint-scripts/);
  assert.match(triage, /一律判 script/);
  assert.match(triage, /MISSING 就按断言原文新写脚本/);
  assert.match(triage, /真实校验/);
  assert.match(triage, /⛔ 为了过体检往注释、无用字符串/);
  assert.equal(h.byLabel['修复:A'], undefined);
  const h2 = harness(label => ({ module: label.slice(3), items: [] }));
  await run({ mode: 'round', modules: [{ code: 'B', file: 'b.md', failures: [{ id: 'A-B-1', output: 'SYNTAX A-B-1 Unexpected token' }] }] }, h2.agent, h2.parallel, h2.pipeline, () => {}, () => {});
  const t2 = h2.calls.find(c => c.label === '判定:B').prompt;
  assert.match(t2, /SYNTAX 就修好语法/);
  assert.match(t2, /VACUOUS 就让脚本真的请求被测应用/);
});

test('fix diagnose：只派检测员诊断，不派 dev', async () => {
  const run = load('fix.workflow.js');
  const h = harness(label => ({ module: label.slice(3), items: [{ id: 'x', cause: 'c', fix: 'f' }] }));
  const res = await run({ mode: 'diagnose', modules: [{ code: 'A', file: 'a.md', failures: [{ id: 'A-A-1', output: 'x' }] }] }, h.agent, h.parallel, h.pipeline, () => {}, () => {});
  assert.equal(res.mode, 'diagnose');
  assert.deepEqual(Object.keys(h.byLabel), ['诊断:A']);
});

test('build：检测员未返回、漏报或 blocked 都落进 scriptReports.blocked，原因不丢', async () => {
  const run = load('build.workflow.js');
  const scriptWork = [part('A', 1, ['A-A-1', 'A-A-2', 'A-A-3'])];
  let h = harness(label => (label.startsWith('检测脚本:') ? null : okAnswer(label)));
  let res = await run({ modules: [], scriptWork }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.deepEqual(res.scriptReports[0].written, []);
  assert.deepEqual(res.scriptReports[0].blocked.map(b => b.id), ['A-A-1', 'A-A-2', 'A-A-3']);
  assert.ok(res.scriptReports[0].blocked.every(b => /没有返回结果/.test(b.reason)));

  h = harness(label => (label.startsWith('检测脚本:')
    ? { module: 'A', written: ['A-A-1', 'A-A-1', 'OTHER', '', null], blocked: [{ id: 'A-A-2', reason: '写不成：缺路由' }] }
    : okAnswer(label)));
  res = await run({ modules: [], scriptWork }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.deepEqual(res.scriptReports[0].written, ['A-A-1', 'OTHER']);
  assert.deepEqual(res.scriptReports[0].blocked.map(b => b.id), ['A-A-2', 'A-A-3']);
  assert.equal(res.scriptReports[0].blocked[0].reason, '写不成：缺路由');
  assert.match(res.scriptReports[0].blocked[1].reason, /漏报/);

  h = harness(label => (label.startsWith('检测脚本:')
    ? { module: 'A', written: [], blocked: ['A-A-1', 'A-A-2', 'A-A-3'] }
    : okAnswer(label)));
  res = await run({ modules: [], scriptWork }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.deepEqual(res.scriptReports[0].blocked.map(b => b.id), ['A-A-1', 'A-A-2', 'A-A-3']);
  assert.ok(res.scriptReports[0].blocked.every(b => /写不成/.test(b.reason)));
});

test('build：检测员返回非对象或报告缺字段时按漏报补齐 blocked，不丢预期断言', async () => {
  const run = load('build.workflow.js');
  const scriptWork = [part('A', 1, ['A-A-1']), part('A', 2, ['A-A-2'])];
  const h = harness(label => (label.startsWith('检测脚本:')
    ? (label.includes('#1') ? ['bad'] : { module: 'A' })
    : okAnswer(label)));
  const res = await run({ modules: [], scriptWork }, h.agent, h.parallel, h.pipeline, noop, noop);
  assert.deepEqual(res.scriptReports.map(r => r.part), [1, 2]);
  assert.deepEqual(res.scriptReports[0].blocked.map(b => b.id), ['A-A-1']);
  assert.match(res.scriptReports[0].blocked[0].reason, /没有返回结果/);
  assert.deepEqual(res.scriptReports[1].blocked.map(b => b.id), ['A-A-2']);
  assert.match(res.scriptReports[1].blocked[0].reason, /漏报/);
});

test('工作流脚本不用 Date.now / Math.random / new Date()（会破坏续跑）', () => {
  for (const f of ['build.workflow.js', 'fix.workflow.js']) {
    const src = fs.readFileSync(path.join(PLUGIN, 'references', f), 'utf8');
    assert.doesNotMatch(src, /Date\.now\(|Math\.random\(|new Date\(\)/, f);
  }
});
