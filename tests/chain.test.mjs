import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN } from './helpers.mjs';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const src = fs.readFileSync(path.join(PLUGIN, 'references', 'chain.workflow.js'), 'utf8');
const body = src.replace(/^export const meta =/, 'const meta =');
const chain = new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', 'workflow', body);

const MODS_JSON = JSON.stringify([{ code: 'TD', file: '.cc-code/prd/TD-x.md', write: ['src/td/'] }, { code: 'COM', file: '.cc-code/prd/COM-x.md', write: ['src/'] }]);

function scriptOK(a) {
  const list = (Array.isArray(a.scriptWork) ? a.scriptWork : []).filter(w => Array.isArray(w.ids) && w.ids.length);
  return { done: [], suspended: [], devReports: [], scriptReports: list.map(w => ({ module: w.code, part: w.part, written: w.ids, blocked: [] })) };
}

function defaultBuild(a) {
  if (Array.isArray(a.scriptWork) && a.scriptWork.length) return scriptOK(a);
  return { done: ['TD'], suspended: [], devReports: [{ module: 'TD', files: ['f'], complete: true, questions: [] }], scriptReports: [] };
}

function devOnly(fn) {
  return (a, stage) => (stage === 'script' ? scriptOK(a) : fn(a));
}

function harness({ gates = [], build, fix = () => ({ mode: 'round', results: [] }), diag = () => ({ mode: 'diagnose', results: [{ module: 'TD', items: [{ id: 'A-TD-2', cause: 'c', fix: 'f' }] }] }), green, owners = [], preflight = ['PREFLIGHT=ok'], events = [] } = {}) {
  const cmds = [];
  const agents = [];
  const flows = [];
  let g = 0;
  async function agent(prompt, opts = {}) {
    agents.push({ prompt, opts });
    if (opts.agentType === 'cc-code:runner') {
      const cmd = prompt.split('\n').pop();
      cmds.push(cmd);
      if (cmd.includes(' preflight')) { events.push('preflight'); return { out: [...preflight, 'EXIT=0'].join("\n") }; }
      if (cmd.includes(' gate-start')) { events.push('gate-start'); return { out: ['MODULES=TD,COM', 'ESCALATE=no', 'SUSPENDED=', `MODULES_JSON=${MODS_JSON}`, ...(gates[g++] || ['GATE=pass 1/1']), 'EXIT=0'].join("\n") }; }
      if (cmd.includes(' modules')) return { out: [MODS_JSON, 'EXIT=0'].join("\n") };
      if (cmd.includes(' regress')) return { out: ['MODULES=TD,COM', 'ESCALATE=no', 'SUSPENDED=', 'EXIT=0'].join("\n") };
      if (cmd.includes('gate --stage')) { events.push('gate-stage'); return { out: [...(gates[g++] || ['GATE=pass 1/1']), 'EXIT=0'].join("\n") }; }
      if (cmd.includes('OWNER')) return { out: [...owners, 'EXIT=0'].join("\n") };
      if (cmd.includes(' finish pass')) return { out: ['FINISH=pass report=.cc-code/.runtime/report.json', 'EXIT=0'].join("\n") };
      if (cmd.includes(' finish fail')) return { out: ['FINISH=fail report=.cc-code/.runtime/report.json', 'EXIT=1'].join("\n") };
      return { out: ['EXIT=0'].join("\n") };
    }
    events.push(`agent:${opts.label || ''}`);
    if (opts.label === '诊断:GREEN') return green ? green() : { items: [] };
    return { files: ['x'] };
  }
  async function workflow(ref, a) {
    flows.push({ ref: ref.scriptPath, args: a });
    if (ref.scriptPath.endsWith('build.workflow.js')) {
      const stage = (!Array.isArray(a.modules) || !a.modules.length) && Array.isArray(a.scriptWork) && a.scriptWork.length ? 'script' : 'dev';
      events.push(`build:${stage}`);
      return build ? build(a, stage) : defaultBuild(a);
    }
    return a.mode === 'diagnose' ? diag(a) : fix(a);
  }
  const parallel = thunks => Promise.all(thunks.map(t => t().catch(() => null)));
  return { agent, workflow, parallel, cmds, agents, flows, events };
}

const base = { projectRoot: '/p', pluginRoot: '/plug', modules: [{ code: 'TD', name: '待办', deps: ['COM'], write: ['src/td/'], file: '.cc-code/prd/TD-x.md' }], scriptWork: [{ code: 'TD', part: 1, ids: ['A-TD-9'] }], concurrency: 4, waitMs: 10000 };
const go = (h, extra = {}) => chain({ ...base, mode: 'feature', ...extra }, h.agent, h.parallel, null, () => {}, () => {}, h.workflow);

test('chain：先写脚本并 preflight，再开发 → 推进阶段 → gate 两段 → 通过 → finish pass 只标本次开发的模块；返回小对象', async () => {
  const h = harness({ gates: [['GATE=prepared 3'], ['GATE=pass 3/3']] });
  const r = await go(h);
  assert.equal(r.status, 'pass');
  assert.equal(r.report, '.cc-code/.runtime/report.json');
  const builds = h.flows.filter(f => f.ref.endsWith('build.workflow.js'));
  assert.equal(builds.length, 2);
  assert.deepEqual(builds[0].args.modules, []);
  assert.deepEqual(builds[0].args.scriptWork, base.scriptWork);
  assert.deepEqual(builds[1].args.scriptWork, []);
  assert.deepEqual(builds[1].args.modules, base.modules);
  assert.match(h.cmds[0], /spec\.mjs" preflight 2>/);
  assert.match(h.cmds[1], /spec\.mjs" gate-start --advance 2>/);
  const order = ['build:script', 'preflight', 'build:dev', 'gate-start', 'gate-stage'];
  assert.deepEqual(h.events.filter(e => order.includes(e)), order);
  const gates = h.cmds.filter(c => c.includes('gate --stage'));
  assert.equal(gates.length, 1);
  assert.match(gates[0], /gate --stage run TD COM 2>/);
  assert.equal(h.agents.filter(x => x.opts.agentType === 'cc-code:runner').length, 4);
  assert.match(h.cmds.find(c => c.includes('finish')), /finish pass --scope ".+" --note "检测全部通过" --modules "TD"/);
  assert.ok(JSON.stringify(r).length < 600);
  for (const a of h.agents.filter(x => x.opts.agentType === 'cc-code:runner')) assert.equal(a.opts.effort, 'low');
});

test('chain：受管任务部分或全部交接后，预检与回归仍覆盖全任务，收尾不局限于续派模块', async () => {
  for (const modules of [base.modules, []]) {
    const h = harness({ gates: [['GATE=prepared 3'], ['GATE=pass 3/3']] });
    const r = await go(h, { taskId: 'task-20261223-111111-1234abcd', modules, scriptWork: [] });
    assert.equal(r.status, 'pass');
    assert.deepEqual(h.events, ['preflight', ...(modules.length ? ['build:dev'] : []), 'gate-start', 'gate-stage']);
    assert.ok(h.cmds.some(c => c.includes('gate-start --advance')));
    assert.ok(h.cmds.some(c => c.includes('gate --stage run TD COM')));
    assert.doesNotMatch(h.cmds.find(c => c.includes('finish pass')), /--modules/);
  }
});

test('chain：dev 有没实现的疑问 → 提前返回 questions，不进检测', async () => {
  const h = harness({ build: devOnly(() => ({ done: [], suspended: ['TD'], devReports: [{ module: 'TD', files: [], complete: false, questions: [{ question: 'q', recommend: 'r', implemented: false }, { question: 'q2', recommend: 'r2', implemented: true }] }], scriptReports: [] })) });
  const r = await go(h);
  assert.equal(r.status, 'questions');
  assert.equal(r.questions.length, 1);
  assert.equal(r.decided.length, 1);
  assert.ok(!h.cmds.some(c => c.includes('gate')));
});

test('chain：失败 → fix；失败集合相同 → 先诊断再修（带方案与应用地址）；轮数用完 → finish fail', async () => {
  const fail = next => ['FAIL A-TD-2 期望 200，实际 404', `NEXT=${next}`, ...(next.startsWith('stop') ? [] : ['CC_BASE_URL=http://localhost:9']), 'GATE=fail 1/3'];
  const h = harness({ gates: [['GATE=prepared 3'], fail('fix 1/2'), ['GATE=prepared 3'], fail('diagnose 2/2'), ['GATE=prepared 3'], fail('stop 2/2')] });
  const r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /HUMAN_REQUIRED NEXT=stop 2\/2.*A-TD-2/);
  const fx = h.flows.filter(f => f.ref.endsWith('fix.workflow.js'));
  assert.deepEqual(fx.map(f => f.args.mode), ['round', 'diagnose', 'round']);
  assert.equal(fx[0].args.baseUrl, 'http://localhost:9');
  assert.deepEqual(fx[0].args.modules, [{ code: 'TD', file: '.cc-code/prd/TD-x.md', write: ['src/td/'], failures: [{ id: 'A-TD-2', output: 'FAIL A-TD-2 期望 200，实际 404' }], plan: [] }]);
  assert.deepEqual(fx[2].args.modules[0].plan, [{ id: 'A-TD-2', cause: 'c', fix: 'f' }]);
  assert.match(h.cmds.find(c => c.includes('finish')), /finish fail /);
});

test('chain：脚本不合格 → 重写；用完 → 排除该模块继续，最终 fail 并列出排除的模块', async () => {
  const h = harness({ gates: [['VACUOUS A-TD-1', 'NEXT=rewrite 1/2', 'GATE=scripts'], ['VACUOUS A-TD-1', 'NEXT=exclude', 'GATE=scripts'], ['GATE=prepared 1'], ['GATE=pass 1/1']] });
  const r = await go(h);
  const fx = h.flows.filter(f => f.ref.endsWith('fix.workflow.js'));
  assert.equal(fx.length, 1);
  assert.equal(fx[0].args.modules[0].failures[0].output, 'VACUOUS A-TD-1');
  assert.match(h.cmds.filter(c => c.includes('gate --stage prepare')).pop(), /prepare COM 2>/);
  assert.deepEqual(r.excluded, ['TD']);
  assert.equal(r.status, 'fail');
});

test('chain：有注释 → 按 gate.json 的归属模块交修复', async () => {
  const h = harness({ gates: [['COMMENT src/td/a.js:3 x // y', 'NEXT=fix 1/1', 'GATE=comments 1'], ['GATE=prepared 2'], ['GATE=pass 2/2']], owners: ['OWNER src/td/a.js:3 TD'] });
  const r = await go(h);
  assert.equal(r.status, 'pass');
  const fx = h.flows.find(f => f.ref.endsWith('fix.workflow.js'));
  assert.deepEqual(fx.args.modules[0].failures, [{ id: 'src/td/a.js:3', output: 'COMMENT src/td/a.js:3 x // y' }]);
  assert.equal(fx.args.modules[0].code, 'TD');
});

test('chain：GREEN 脚本太松 → 收紧重写一次；仍 GREEN → fail；旧版本已具备 → 列出但不替代验收', async () => {
  let h = harness({ gates: [['GATE=prepared 2'], ['RED A-TD-1', 'GREEN A-TD-2', 'GATE=green 1'], ['GATE=prepared 2'], ['GREEN A-TD-2', 'GATE=green 1']], green: () => ({ items: [{ id: 'A-TD-2', verdict: 'loose' }] }) });
  let r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /校验不住.*A-TD-2/);
  assert.match(h.flows.find(f => f.ref.endsWith('fix.workflow.js')).args.modules[0].failures[0].output, /^WEAK A-TD-2/);
  h = harness({ gates: [['GATE=prepared 2'], ['GREEN A-TD-2', 'GATE=green 1']], green: () => ({ items: [{ id: 'A-TD-2', verdict: 'existed' }] }) });
  r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /HUMAN_REQUIRED.*旧版本已具备/);
  assert.deepEqual(r.existed, ['A-TD-2']);
});

test('chain：plan-debug 的修复断言 GREEN → 模块挂起、fail，不派诊断', async () => {
  const h = harness({ gates: [['GATE=prepared 2'], ['GREEN A-TD-2', 'GATE=green 1']] });
  const r = await go(h, { mode: 'debug', planArchive: '.cc-code/plans/x.md' });
  assert.equal(r.status, 'fail');
  assert.ok(h.cmds.some(c => c.includes('set-status TD 挂起')));
  assert.ok(!h.agents.some(a => a.opts.label === '诊断:GREEN'));
});

test('chain：debug / check 模式不跑开发；debug 先脚本与 preflight 再按方案修；不推进阶段', async () => {
  const h = harness({ gates: [['GATE=prepared 1'], ['GATE=pass 1/1']] });
  const r = await go(h, { mode: 'debug', planArchive: '.cc-code/plans/x.md' });
  assert.equal(r.status, 'pass');
  const b = h.flows.find(f => f.ref.endsWith('build.workflow.js'));
  assert.equal(h.flows.filter(f => f.ref.endsWith('build.workflow.js')).length, 1);
  assert.deepEqual(b.args.modules, []);
  assert.ok(h.agents.some(a => a.opts.label === '修复:确认包方案' && a.prompt.includes('/p/.cc-code/plans/x.md')));
  const order = ['build:script', 'preflight', 'agent:修复:确认包方案', 'gate-start', 'gate-stage'];
  assert.deepEqual(h.events.filter(e => order.includes(e)), order);
  assert.ok(!h.cmds.some(c => c.includes('advance checking')));
  const h2 = harness({ gates: [['GATE=prepared 1'], ['GATE=pass 1/1']] });
  const r2 = await go(h2, { mode: 'check', scriptWork: [] });
  assert.equal(r2.status, 'pass');
  assert.equal(h2.flows.length, 0);
  assert.ok(h2.cmds.some(c => c.includes(' preflight')));
  assert.deepEqual(h2.events.filter(e => ['preflight', 'gate-start', 'gate-stage'].includes(e)), ['preflight', 'gate-start', 'gate-stage']);
});

test('chain：构建失败 → dev 按日志修（计入轮数）；端口被占 → 直接 fail', async () => {
  let h = harness({ gates: [['NEXT=fix 1/3', 'GATE=build-failed', 'boom: x'], ['GATE=prepared 1'], ['GATE=pass 1/1']] });
  let r = await go(h);
  assert.equal(r.status, 'pass');
  assert.ok(h.agents.some(a => a.opts.label === '修复:build-failed' && a.prompt.includes('boom: x')));
  h = harness({ gates: [['GATE=prepared 1'], ['GATE=port-busy 3101']] });
  r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /端口被占用（3101）/);
});

test('chain：收尾参数做 shell 转义，说明里的引号与 $ 不会被 bash 展开', async () => {
  const h = harness({ gates: [['GATE=prepared 1'], ['GATE=pass 1/1']] });
  await go(h, { scope: '加 "搜索" $(rm -rf /) `x`' });
  const f = h.cmds.find(c => c.includes('finish'));
  assert.ok(!/\$\(|`/.test(f.split('--scope')[1]), f);
});

test('chain：skipBuild → 仍先写脚本并 preflight，不开发，直接推进阶段进检测', async () => {
  const h = harness({ gates: [['GATE=prepared 1'], ['GATE=pass 1/1']] });
  const r = await go(h, { skipBuild: true });
  assert.equal(r.status, 'pass');
  const builds = h.flows.filter(f => f.ref.endsWith('build.workflow.js'));
  assert.equal(builds.length, 1);
  assert.deepEqual(builds[0].args.modules, []);
  assert.deepEqual(builds[0].args.scriptWork, base.scriptWork);
  assert.ok(!h.events.includes('build:dev'));
  assert.deepEqual(h.events.filter(e => ['build:script', 'preflight', 'gate-start'].includes(e)), ['build:script', 'preflight', 'gate-start']);
  assert.ok(h.cmds.some(c => c.includes('gate-start --advance')));
  const h2 = harness({ gates: [['GATE=prepared 1'], ['GATE=pass 1/1']] });
  const r2 = await go(h2, { skipBuild: true, scriptWork: [] });
  assert.equal(r2.status, 'pass');
  assert.equal(h2.flows.length, 0);
  assert.ok(h2.cmds.some(c => c.includes(' preflight')));
  assert.ok(h2.cmds.some(c => c.includes('gate-start --advance')));
});

test('chain：返回只带非空字段，文字截短；pass 只剩 status / report / reason', async () => {
  let h = harness({ gates: [['GATE=prepared 1'], ['GATE=pass 1/1']] });
  let r = await go(h);
  assert.deepEqual(Object.keys(r), ['status', 'report', 'reason']);
  const long = '很长的疑问'.repeat(60);
  h = harness({ build: devOnly(() => ({ done: [], suspended: ['TD'], devReports: [{ module: 'TD', files: [], complete: false, questions: [{ question: long, recommend: long, implemented: false }, { question: long, recommend: long, implemented: true }], outOfScope: [{ file: 'a/'.repeat(50), reason: long }] }], scriptReports: [] })) });
  r = await go(h);
  assert.equal(r.status, 'questions');
  assert.ok(r.questions[0].question.length <= 141 && r.questions[0].recommend.length <= 91);
  assert.equal(typeof r.decided[0], 'string');
  assert.equal(typeof r.outOfScope[0], 'string');
  assert.ok(JSON.stringify(r).length < 600, String(JSON.stringify(r).length));
});

test('chain：模块没做完却没有疑问（要改写入路径外的文件）→ 挂起它、照常检测，收尾 fail 并写明原因', async () => {
  const h = harness({ gates: [['GATE=prepared 1'], ['GATE=pass 1/1']], build: devOnly(() => ({ done: [], suspended: ['TD'], devReports: [{ module: 'TD', files: ['a'], complete: false, questions: [], outOfScope: [{ file: 'server.js', reason: '属于公共模块' }] }], scriptReports: [] })) });
  const r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /TD 没做完已挂起.*server\.js/);
  assert.ok(h.cmds.some(c => c.includes('gate-start --advance --suspend TD')));
  assert.ok(h.cmds.some(c => c.includes('gate-start --advance')));
  assert.match(h.cmds.find(c => c.includes('finish')), /finish fail /);
});

test('chain：主会话挂起模块后带 suspended 用 skipBuild 续跑 → 回归通过也收尾 fail', async () => {
  const h = harness({ gates: [['GATE=prepared 1'], ['GATE=pass 1/1']] });
  const r = await go(h, { skipBuild: true, modules: [], suspended: ['TD'] });
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /TD 没做完已挂起/);
  assert.deepEqual(r.suspended, ['TD']);
});

test('chain：有断言连续两轮失败 → 只对 PREMISE 列出的断言先攻前提，诊断带上一轮的判定与修复；前提不成立 → 方案带要改回的地方', async () => {
  const fail = (next, extra = []) => ['FAIL A-TD-2 期望 200，实际 404', 'FAIL A-TD-3 期望 1，实际 2', `NEXT=${next}`, ...extra, 'CC_BASE_URL=http://localhost:9', 'GATE=fail 2/3'];
  const h = harness({
    gates: [['GATE=prepared 3'], fail('fix 1/3'), ['GATE=prepared 3'], fail('diagnose 2/3', ['PREMISE A-TD-2']), ['GATE=prepared 3'], ['GATE=pass 3/3']],
    fix: a => ({ mode: 'round', results: a.modules.map(m => ({ module: m.code, triage: m.failures.map(f => ({ id: f.id, verdict: 'code', expected: 'e', actual: 'a', evidence: 'ev' })), fix: { files: ['src/td/a.js'], note: '改了过滤' } })) }),
    diag: () => ({ mode: 'diagnose', results: [{ module: 'TD', items: [{ id: 'A-TD-2', premiseHolds: 'no', cause: '真正原因', fix: '新修法', wrongChanges: ['src/td/a.js 的过滤'] }] }] }),
  });
  const r = await go(h);
  assert.equal(r.status, 'pass');
  const fx = h.flows.filter(f => f.ref.endsWith('fix.workflow.js'));
  assert.deepEqual(fx.map(f => f.args.mode), ['round', 'diagnose', 'round']);
  assert.deepEqual(fx[1].args.modules.map(m => m.failures.map(f => f.id)), [['A-TD-2']]);
  assert.deepEqual(fx[1].args.modules[0].last, [{ id: 'A-TD-2', verdict: 'code', expected: 'e', actual: 'a', evidence: 'ev', files: ['src/td/a.js'], note: '改了过滤' }]);
  assert.deepEqual(fx[2].args.modules[0].failures.map(f => f.id), ['A-TD-2', 'A-TD-3']);
  assert.deepEqual(fx[2].args.modules[0].plan[0].wrongChanges, ['src/td/a.js 的过滤']);
});

test('chain：先攻前提判定需求矛盾 → 不再消耗修复轮数，停应用并 finish fail 写明要改需求', async () => {
  const fail = next => ['FAIL A-TD-2 期望 200，实际 404', `NEXT=${next}`, 'PREMISE A-TD-2', 'CC_BASE_URL=http://localhost:9', 'GATE=fail 1/3'];
  const h = harness({
    gates: [['GATE=prepared 3'], fail('fix 1/3'), ['GATE=prepared 3'], fail('diagnose 2/3')],
    diag: () => ({ mode: 'diagnose', results: [{ module: 'TD', items: [{ id: 'A-TD-2', premiseHolds: 'spec', cause: '与 A-TD-5 冲突', fix: '改需求' }] }] }),
  });
  const r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /需求矛盾.*A-TD-2.*A-TD-5/);
  const fx = h.flows.filter(f => f.ref.endsWith('fix.workflow.js'));
  assert.deepEqual(fx.map(f => f.args.mode), ['round', 'diagnose']);
  assert.ok(h.cmds.some(c => c.includes('check-scope.sh" stop')));
});

test('chain：收尾输出带报告正文 → report 是排好的四段，第二段填入挂起与越界，返回不再重复这些字段', async () => {
  const REPORT = ['## 一、结果：没通过', '', 'x', '', '## 二、没通过或需要你定的', '', '%%EXTRA%%', '', '## 三、怎么看效果', '', '- 启动', '', '## 四、下一步', '', '- y'];
  const h = harness({ gates: [['GATE=prepared 1'], ['GATE=pass 1/1']], build: devOnly(() => ({ done: [], suspended: ['TD'], devReports: [{ module: 'TD', files: [], complete: false, questions: [], outOfScope: [{ file: 'server.js', reason: '要加路由' }] }], scriptReports: [] })) });
  const orig = h.agent;
  h.agent = async (prompt, opts = {}) => {
    if (opts.agentType === 'cc-code:runner' && prompt.includes(' finish ')) { h.cmds.push(prompt.split('\n').pop()); return { out: ['FINISH=fail report=.cc-code/.runtime/report.json', ...REPORT, 'EXIT=0'].join('\n') }; }
    return orig(prompt, opts);
  };
  const r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.report, /^## 一、结果/);
  assert.match(r.report, /- 挂起的模块：TD\n- 越界：TD 要改 server\.js（要加路由）/);
  assert.ok(!r.report.includes('%%EXTRA%%'));
  assert.equal(r.outOfScope, undefined);
  assert.match(h.cmds.find(c => c.includes(' finish ')), /spec\.mjs" report-text/);
});
