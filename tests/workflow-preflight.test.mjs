import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN } from './helpers.mjs';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const src = fs.readFileSync(path.join(PLUGIN, 'references', 'chain.workflow.js'), 'utf8');
const body = src.replace(/^export const meta =/, 'const meta =');
const chain = new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', 'workflow', body);

const MODS_JSON = JSON.stringify([{ code: 'TD', file: '.cc-code/prd/TD-x.md', write: ['src/td/'] }]);
const base = { projectRoot: '/p', pluginRoot: '/plug', modules: [{ code: 'TD', name: '待办', deps: [], write: ['src/td/'], file: '.cc-code/prd/TD-x.md' }], scriptWork: [{ code: 'TD', part: 1, ids: ['A-TD-9'] }], concurrency: 4, waitMs: 10000 };

function scriptOK(a) {
  const list = (Array.isArray(a.scriptWork) ? a.scriptWork : []).filter(w => Array.isArray(w.ids) && w.ids.length);
  return { done: [], suspended: [], devReports: [], scriptReports: list.map(w => ({ module: w.code, part: w.part, written: w.ids, blocked: [] })) };
}

function devOK() {
  return { done: ['TD'], suspended: [], devReports: [{ module: 'TD', files: ['f'], complete: true, questions: [] }], scriptReports: [] };
}

function harness({ preflight = ['PREFLIGHT=ok'], start, runs = [['GATE=pass 1/1']], build, green, visual, events = [] } = {}) {
  const cmds = [];
  const agents = [];
  const flows = [];
  let ri = 0;
  const startLines = start || ['MODULES=TD', 'ESCALATE=no', 'SUSPENDED=', `MODULES_JSON=${MODS_JSON}`, 'GATE=prepared 1'];
  async function agent(prompt, opts = {}) {
    agents.push({ prompt, opts });
    if (opts.agentType === 'cc-code:runner') {
      const cmd = prompt.split('\n').pop();
      cmds.push(cmd);
      if (cmd.includes(' preflight')) { events.push('preflight'); return { out: [...preflight, 'EXIT=0'].join('\n') }; }
      if (cmd.includes(' gate-start')) { events.push('gate-start'); return { out: [...startLines, 'EXIT=0'].join('\n') }; }
      if (cmd.includes('gate --stage prepare')) { events.push('gate-stage'); return { out: ['GATE=prepared 1', 'EXIT=0'].join('\n') }; }
      if (cmd.includes('gate --stage run')) { events.push('gate-stage'); return { out: [...(runs[ri++] || ['GATE=pass 1/1']), 'EXIT=0'].join('\n') }; }
      if (cmd.includes(' finish pass')) return { out: ['FINISH=pass report=.cc-code/.runtime/report.json', 'EXIT=0'].join('\n') };
      if (cmd.includes(' finish fail')) return { out: ['FINISH=fail report=.cc-code/.runtime/report.json', 'EXIT=1'].join('\n') };
      if (cmd.includes('OWNER')) return { out: ['EXIT=0'].join('\n') };
      return { out: ['EXIT=0'].join('\n') };
    }
    events.push(`agent:${opts.label || ''}`);
    if (opts.label === '视觉:制定') return { ready: true };
    if (opts.label === '视觉:独立验收') return visual;
    if (opts.label === '诊断:GREEN') return green ? green() : { items: [] };
    if (opts.label === '修复:确认包方案') return { files: ['x'], outOfScope: [] };
    return { files: ['x'] };
  }
  async function workflow(ref, a) {
    flows.push({ ref: ref.scriptPath, args: a });
    if (ref.scriptPath.endsWith('build.workflow.js')) {
      const stage = (!Array.isArray(a.modules) || !a.modules.length) && Array.isArray(a.scriptWork) && a.scriptWork.length ? 'script' : 'dev';
      events.push(`build:${stage}`);
      if (build) return build(a, stage);
      return stage === 'script' ? scriptOK(a) : devOK();
    }
    return { mode: a.mode, results: [] };
  }
  const parallel = thunks => Promise.all(thunks.map(t => t().catch(() => null)));
  return { agent, workflow, parallel, cmds, agents, flows, events };
}

const go = (h, extra = {}) => chain({ ...base, mode: 'feature', ...extra }, h.agent, h.parallel, null, () => {}, () => {}, h.workflow);

test('前端先制定视觉检测，功能通过后须独立复核；缺图或缺回执均不得交付', async () => {
  const receipt = 'a'.repeat(64);
  const args = { visualPlan: 'visual-task-1.json' };
  const runs = [['VISUAL=visual.Abc123', 'GATE=pass 1/1']];
  for (const options of [{}, { runs }, { runs, visual: { pass: false, receipt, reason: '遮挡' } }]) {
    const h = harness(options);
    assert.equal((await go(h, args)).status, 'fail');
    assert.ok(!h.cmds.some(c => c.includes(' finish pass')));
  }
  const h = harness({ runs, visual: { pass: true, receipt, reason: '实测相符' } });
  assert.equal((await go(h, args)).status, 'pass');
  const events = h.events;
  assert.ok(events.indexOf('agent:视觉:制定') >= 0 && events.indexOf('agent:视觉:制定') < events.indexOf('preflight'));
  assert.ok(events.indexOf('agent:视觉:独立验收') > events.indexOf('gate-stage'));
  assert.ok(h.cmds.some(c => c.includes(` finish pass --visual ${receipt}`)));
  assert.ok(h.agents.filter(a => a.opts.label.startsWith('视觉:')).every(a => a.opts.agentType === 'cc-code:checker'));
});

test('workflow preflight：脚本阶段只传 modules: [] 与原 scriptWork，开发阶段只传 scriptWork: [] 与原 modules，保留并发等待参数', async () => {
  const h = harness();
  const r = await go(h);
  assert.equal(r.status, 'pass');
  const builds = h.flows.filter(f => f.ref.endsWith('build.workflow.js'));
  assert.equal(builds.length, 2);
  assert.deepEqual(builds[0].args.modules, []);
  assert.deepEqual(builds[0].args.scriptWork, base.scriptWork);
  assert.deepEqual(builds[1].args.scriptWork, []);
  assert.deepEqual(builds[1].args.modules, base.modules);
  for (const b of builds) {
    assert.equal(b.args.concurrency, 4);
    assert.equal(b.args.waitMs, 10000);
    assert.equal(b.args.projectRoot, '/p');
  }
  assert.deepEqual(h.events, ['build:script', 'preflight', 'build:dev', 'gate-start', 'gate-stage']);
  assert.match(h.cmds[0], /spec\.mjs" preflight/);
  assert.match(h.cmds[1], /gate-start --advance/);
});

test('workflow preflight：PREFLIGHT=fail 带缺口 → 不开发、不 gate-start，finish fail 交人并保留 preflightErrors', async () => {
  const h = harness({ preflight: ['PREFLIGHT=fail', 'GAP A-TD-9 脚本缺失', 'GAP A-TD-8 断言未覆盖'] });
  const r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /^HUMAN_REQUIRED 检测脚本预检未通过/);
  assert.match(r.reason, /A-TD-9/);
  assert.deepEqual(r.preflightErrors, ['PREFLIGHT=fail', 'GAP A-TD-9 脚本缺失', 'GAP A-TD-8 断言未覆盖']);
  assert.equal(h.flows.filter(f => f.ref.endsWith('build.workflow.js')).length, 1);
  assert.ok(!h.events.includes('build:dev'));
  assert.ok(!h.events.includes('gate-start'));
  assert.ok(!h.events.includes('gate-stage'));
  assert.ok(!h.cmds.some(c => c.includes('gate-start')));
  assert.ok(h.cmds.some(c => c.includes(' finish fail ')));
  assert.match(h.cmds.find(c => c.includes(' finish fail ')), /HUMAN_REQUIRED/);
  assert.ok(!h.agents.some(a => a.opts.agentType !== 'cc-code:runner'));
});

test('workflow preflight：缺 PREFLIGHT 回执或 ok 但退出码非 0 → 不开发不 gate，finish fail 交人', async () => {
  for (const preflight of [[], ['PREFLIGHT=ok']]) {
    const h = harness({ preflight });
    const orig = h.agent;
    h.agent = async (prompt, opts = {}) => {
      if (opts.agentType === 'cc-code:runner' && prompt.includes(' preflight')) {
        h.cmds.push(prompt.split('\n').pop());
        h.events.push('preflight');
        return { out: preflight.length ? 'PREFLIGHT=ok\nEXIT=1' : 'EXIT=1' };
      }
      return orig(prompt, opts);
    };
    const r = await go(h);
    assert.equal(r.status, 'fail');
    assert.match(r.reason, /HUMAN_REQUIRED/);
    assert.match(r.reason, /没有 PREFLIGHT 回执|退出码/);
    assert.ok(r.preflightErrors.some(x => /没有 PREFLIGHT 回执|退出码/.test(x)));
    assert.equal(h.flows.filter(f => f.ref.endsWith('build.workflow.js')).length, 1);
    assert.ok(!h.events.includes('build:dev'));
    assert.ok(!h.events.includes('gate-start'));
    assert.ok(h.cmds.some(c => c.includes(' finish fail ')));
  }
});

test('workflow preflight：脚本阶段未返回、漏报或 blocked 都不得继续开发，finish fail 交人并列出 blockedScripts', async () => {
  const cases = [
    { name: '未返回', build: (a, stage) => (stage === 'script' ? null : devOK()), reason: /没有返回结果/, blocked: /A-TD-9.*没有返回结果/ },
    { name: '报告格式错', build: (a, stage) => (stage === 'script' ? { done: [], suspended: [], scriptReports: null } : devOK()), reason: /scriptReports|没有返回/, blocked: /A-TD-9/ },
    { name: '漏报', build: (a, stage) => (stage === 'script' ? { done: [], suspended: [], scriptReports: [{ module: 'TD', part: 1, written: [], blocked: [] }] } : devOK()), reason: /漏报/, blocked: /A-TD-9.*漏报/ },
    { name: 'blocked', build: (a, stage) => (stage === 'script' ? { done: [], suspended: [], scriptReports: [{ module: 'TD', part: 1, written: [], blocked: [{ id: 'A-TD-9', reason: '断言含糊' }] }] } : devOK()), reason: /断言含糊/, blocked: /A-TD-9.*断言含糊/ },
  ];
  for (const c of cases) {
    const h = harness({ build: c.build });
    const r = await go(h);
    assert.equal(r.status, 'fail', c.name);
    assert.match(r.reason, /HUMAN_REQUIRED/, c.name);
    assert.match(r.reason, c.reason, c.name);
    assert.ok(r.blockedScripts.some(x => c.blocked.test(x)), `${c.name} ${JSON.stringify(r.blockedScripts)}`);
    assert.ok(r.preflightErrors.length > 0, c.name);
    assert.ok(h.events.includes('preflight'), c.name);
    assert.equal(h.flows.length, 1, c.name);
    assert.ok(!h.events.includes('build:dev'), c.name);
    assert.ok(!h.events.includes('gate-start'), c.name);
    assert.ok(h.cmds.some(x => x.includes(' finish fail ')), c.name);
  }
});

test('workflow preflight：check / skipBuild / 已有可复用脚本都核对 preflight，不派开发也不跳步', async () => {
  let h = harness();
  let r = await go(h, { mode: 'check', scriptWork: [] });
  assert.equal(r.status, 'pass');
  assert.equal(h.flows.length, 0);
  assert.deepEqual(h.events, ['preflight', 'gate-start', 'gate-stage']);
  assert.ok(!h.cmds.some(c => c.includes('--advance')));
  assert.ok(!h.agents.some(a => a.opts.agentType !== 'cc-code:runner'));

  h = harness();
  r = await go(h, { mode: 'check' });
  assert.equal(r.status, 'pass');
  assert.equal(h.flows.length, 1);
  assert.deepEqual(h.flows[0].args.modules, []);
  assert.deepEqual(h.flows[0].args.scriptWork, base.scriptWork);

  h = harness({ preflight: ['PREFLIGHT=fail', 'GAP A-TD-2 已有脚本过期'] });
  r = await go(h, { skipBuild: true, scriptWork: [] });
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /HUMAN_REQUIRED/);
  assert.match(r.reason, /A-TD-2/);
  assert.equal(h.flows.length, 0);
  assert.deepEqual(h.events, ['preflight']);
  assert.ok(!h.cmds.some(c => c.includes('gate-start')));
  assert.ok(h.cmds.some(c => c.includes(' finish fail ')));
});

test('workflow preflight：开发或修复没有返回时收尾交人，不继续验收', async () => {
  for (const mode of ['feature', 'debug']) {
    const h = harness({ build: (a, stage) => stage === 'script' ? scriptOK(a) : null });
    const orig = h.agent;
    h.agent = (prompt, opts) => opts.label === '修复:确认包方案' ? null : orig(prompt, opts);
    const r = await go(h, { mode });
    assert.equal(r.status, 'fail');
    assert.match(r.reason, /HUMAN_REQUIRED.*没有返回/);
    assert.ok(!h.events.includes('gate-start'));
    assert.ok(h.cmds.some(c => c.includes(' finish fail ')));
  }
});

test('workflow preflight：debug 预检失败不派确认包修复，预检通过才按确认包方案修', async () => {
  let h = harness({ preflight: ['PREFLIGHT=fail', 'GAP A-TD-9 脚本缺失'] });
  let r = await go(h, { mode: 'debug', planArchive: '.cc-code/plans/x.md' });
  assert.equal(r.status, 'fail');
  assert.ok(!h.agents.some(a => a.opts.label === '修复:确认包方案'));
  assert.ok(!h.events.includes('gate-start'));
  assert.ok(h.cmds.some(c => c.includes(' finish fail ')));

  h = harness();
  r = await go(h, { mode: 'debug', planArchive: '.cc-code/plans/x.md' });
  assert.equal(r.status, 'pass');
  assert.deepEqual(h.events, ['build:script', 'preflight', 'agent:修复:确认包方案', 'gate-start', 'gate-stage']);
  assert.equal(h.flows.length, 1);
  assert.ok(!h.cmds.some(c => c.includes('--advance')));
});

test('workflow preflight：gate-start 失败（状态 / 挂起 / 回归 / 缺 MODULES / 缺 GATE）→ 不跑 gate，finish fail 交人', async () => {
  const cases = [
    { name: '状态', start: ['STATE=fail 状态写入失败'], re: /STATE=fail/ },
    { name: '挂起', start: ['SUSPEND_FAIL=TD 无法挂起'], re: /SUSPEND_FAIL=TD/ },
    { name: '回归', start: ['REGRESS=fail 基线检查失败'], re: /REGRESS=fail/ },
    { name: '缺 MODULES', start: ['ESCALATE=no'], re: /没有 MODULES 回执/ },
    { name: '缺 GATE', start: ['MODULES=TD', `MODULES_JSON=${MODS_JSON}`], re: /gate prepare 没有返回 GATE/ },
  ];
  for (const c of cases) {
    const h = harness({ start: c.start });
    const r = await go(h);
    assert.equal(r.status, 'fail', c.name);
    assert.match(r.reason, /HUMAN_REQUIRED 推进检测阶段失败/, c.name);
    assert.match(r.reason, c.re, c.name);
    assert.ok(h.events.includes('build:dev'), c.name);
    assert.ok(h.events.includes('gate-start'), c.name);
    assert.ok(!h.events.includes('gate-stage'), c.name);
    assert.ok(!h.cmds.some(x => x.includes('gate --stage')), c.name);
    assert.ok(h.cmds.some(x => x.includes(' finish fail ')), c.name);
  }
});
