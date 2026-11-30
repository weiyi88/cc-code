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
  let running = 0;
  let peak = 0;
  const byLabel = {};
  async function agent(prompt, opts = {}) {
    running++;
    peak = Math.max(peak, running);
    const label = opts.label || '';
    byLabel[label] = (byLabel[label] || 0) + 1;
    calls.push({ label, prompt, start: calls.length });
    await new Promise(r => setTimeout(r, delay(label)));
    running--;
    calls.find(c => c.label === label && c.end === undefined).end = Date.now();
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
  return { agent, parallel, pipeline, calls, get peak() { return peak; }, byLabel };
}

const mod = (code, deps = [], common = false) => ({ code, name: code, deps, write: [`src/${code}/`], file: `.cc-code/prd/${code}-x.md`, asserts: [`A-${code}-1`], common });

test('build：按依赖顺序开发，dev 并发不超过上限，检测脚本与开发同时进行', async () => {
  const run = load('build.workflow.js');
  const order = [];
  const h = harness((label) => {
    if (label.startsWith('开发:')) { order.push(label.slice(3)); return { module: label.slice(3), files: ['f'], complete: true, questions: [] }; }
    return { module: label.slice(5), written: ['A-x-1'] };
  }, label => (label === '开发:COM' ? 30 : 10));
  const modules = [mod('COM', [], true), mod('A', ['COM']), mod('B', ['COM']), mod('C', ['COM']), mod('D', ['COM']), mod('E', ['A', 'B'])];
  const scriptWork = modules.map(m => ({ code: m.code, file: m.file, asserts: [{ id: `A-${m.code}-1`, kind: 'NEW' }] }));
  const res = await run({ modules, scriptWork, concurrency: 3, checkerConcurrency: 6, projectRoot: '/p', pluginRoot: '/plug' }, h.agent, h.parallel, h.pipeline, () => {}, () => {});
  assert.equal(order[0], 'COM');
  assert.ok(order.indexOf('E') > order.indexOf('A') && order.indexOf('E') > order.indexOf('B'));
  assert.deepEqual(res.done.sort(), ['A', 'B', 'C', 'D', 'COM', 'E'].sort());
  assert.equal(res.scriptReports.length, 6);
  const comStartedBeforeScriptsDone = h.calls.findIndex(c => c.label === '开发:COM') < h.calls.findIndex(c => c.label === '检测脚本:E');
  assert.ok(comStartedBeforeScriptsDone, '检测脚本应与开发同时进行');
  const devPrompt = h.calls.find(c => c.label === '开发:COM').prompt;
  assert.match(devPrompt, /「公共」模块/);
  assert.match(devPrompt, /只准写：src\/COM\//);
  assert.match(h.calls.find(c => c.label === '检测脚本:A').prompt, /bash \/plug\/scripts\/check-scope\.sh covers-write A/);
});

test('build：dev 并发上限生效', async () => {
  const run = load('build.workflow.js');
  let devRunning = 0;
  let devPeak = 0;
  const modules = ['A', 'B', 'C', 'D', 'E', 'F'].map(c => mod(c));
  const agent = async (prompt, opts) => {
    devRunning++;
    devPeak = Math.max(devPeak, devRunning);
    await new Promise(r => setTimeout(r, 10));
    devRunning--;
    return { module: opts.label.slice(3), files: [], complete: true };
  };
  await run({ modules, scriptWork: [], concurrency: 2 }, agent, null, null, () => {}, () => {});
  assert.equal(devPeak, 2);
});

test('build：有疑问或未完成的模块挂起，依赖它的模块一并挂起，其余照常；依赖不在本次集合里视为就绪', async () => {
  const run = load('build.workflow.js');
  const h = harness(label => {
    const code = label.slice(3);
    if (code === 'A') return { module: 'A', files: [], complete: true, questions: [{ question: '锁定多久？', recommend: '15 分钟' }] };
    if (code === 'C') return null;
    return { module: code, files: [], complete: true, questions: [] };
  });
  const res = await run({ modules: [mod('A', ['DONE']), mod('B', ['A']), mod('C'), mod('D')], scriptWork: [] }, h.agent, h.parallel, h.pipeline, () => {}, () => {});
  assert.deepEqual(res.done, ['D']);
  assert.deepEqual(res.suspended.sort(), ['A', 'B', 'C']);
  assert.equal(h.byLabel['开发:B'], undefined);
});

test('build：answers 会传给 dev', async () => {
  const run = load('build.workflow.js');
  const h = harness(() => ({ module: 'A', files: [], complete: true }));
  await run({ modules: [mod('A')], scriptWork: [], answers: '锁定 15 分钟' }, h.agent, h.parallel, h.pipeline, () => {}, () => {});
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
});

test('fix diagnose：只派检测员诊断，不派 dev', async () => {
  const run = load('fix.workflow.js');
  const h = harness(label => ({ module: label.slice(3), items: [{ id: 'x', cause: 'c', fix: 'f' }] }));
  const res = await run({ mode: 'diagnose', modules: [{ code: 'A', file: 'a.md', failures: [{ id: 'A-A-1', output: 'x' }] }] }, h.agent, h.parallel, h.pipeline, () => {}, () => {});
  assert.equal(res.mode, 'diagnose');
  assert.deepEqual(Object.keys(h.byLabel), ['诊断:A']);
});

test('工作流脚本不用 Date.now / Math.random / new Date()（会破坏续跑）', () => {
  for (const f of ['build.workflow.js', 'fix.workflow.js']) {
    const src = fs.readFileSync(path.join(PLUGIN, 'references', f), 'utf8');
    assert.doesNotMatch(src, /Date\.now\(|Math\.random\(|new Date\(\)/, f);
  }
});
