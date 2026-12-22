import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN } from './helpers.mjs';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const src = fs.readFileSync(path.join(PLUGIN, 'references', 'chain.workflow.js'), 'utf8');
const body = src.replace(/^export const meta =/, 'const meta =');
const chain = new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', 'workflow', body);

const mods = [{ code: 'TD', name: '待办', deps: [], write: ['src/td/'], file: '.cc-code/prd/TD-x.md' }];
const MODS_JSON = JSON.stringify([{ code: 'TD', file: '.cc-code/prd/TD-x.md', write: ['src/td/'] }]);
const twoMods = [...mods, { code: 'COM', name: '公共', deps: [], write: ['src/com/'], file: '.cc-code/prd/COM-x.md' }];
const TWO_JSON = JSON.stringify([{ code: 'TD', file: '.cc-code/prd/TD-x.md', write: ['src/td/'] }, { code: 'COM', file: '.cc-code/prd/COM-x.md', write: ['src/com/'] }]);
const base = { projectRoot: '/p', pluginRoot: '/plug', modules: mods, scriptWork: [{ code: 'TD', part: 1, ids: ['A-TD-9'] }], concurrency: 4, waitMs: 10000 };

function scriptOK(a) {
  const list = (Array.isArray(a.scriptWork) ? a.scriptWork : []).filter(w => Array.isArray(w.ids) && w.ids.length);
  return { done: [], suspended: [], devReports: [], scriptReports: list.map(w => ({ module: w.code, part: w.part, written: w.ids, blocked: [] })) };
}

function devOK() {
  return { done: mods.map(m => m.code), suspended: [], devReports: mods.map(m => ({ module: m.code, files: ['f'], complete: true, questions: [] })), scriptReports: [] };
}

function harness({ runs = [['GATE=pass 1/1']], startLines, build, fix, diag, green, preflight = ['PREFLIGHT=ok'] } = {}) {
  const runnerCmds = [];
  const agents = [];
  const flows = [];
  const events = [];
  const greenPrompts = [];
  let ri = 0;
  const start = startLines || ['MODULES=TD', 'ESCALATE=no', 'SUSPENDED=', `MODULES_JSON=${MODS_JSON}`, 'GATE=prepared 1'];
  async function agent(prompt, opts = {}) {
    agents.push({ prompt, opts });
    if (opts.agentType === 'cc-code:runner') {
      const cmd = prompt.split('\n').pop();
      runnerCmds.push(cmd);
      if (cmd.includes(' preflight')) { events.push('preflight'); return { out: [...preflight, 'EXIT=0'].join('\n') }; }
      if (cmd.includes(' gate-start')) { events.push('gate-start'); return { out: [...start, 'EXIT=0'].join('\n') }; }
      if (cmd.includes('gate --stage prepare')) { events.push('gate-stage'); return { out: ['GATE=prepared 1', 'EXIT=0'].join('\n') }; }
      if (cmd.includes('gate --stage run')) { events.push('gate-stage'); return { out: [...(runs[ri++] || ['GATE=pass 1/1']), 'EXIT=0'].join('\n') }; }
      if (cmd.includes(' finish pass')) return { out: ['FINISH=pass report=.cc-code/.runtime/report.json', 'EXIT=0'].join('\n') };
      if (cmd.includes(' finish fail')) return { out: ['FINISH=fail report=.cc-code/.runtime/report.json', 'EXIT=1'].join('\n') };
      return { out: ['EXIT=0'].join('\n') };
    }
    events.push(`agent:${opts.label || ''}`);
    if (opts.label === '诊断:GREEN') {
      greenPrompts.push(prompt);
      return green ? green(prompt) : { items: [] };
    }
    if (opts.label === '修复:确认包方案') return { files: [], outOfScope: [], note: '' };
    return { files: ['x'], outOfScope: [], note: '' };
  }
  async function workflow(ref, a) {
    flows.push({ ref: ref.scriptPath, args: a, mode: a.mode, round: a.round });
    if (ref.scriptPath.endsWith('build.workflow.js')) {
      const stage = (!Array.isArray(a.modules) || !a.modules.length) && Array.isArray(a.scriptWork) && a.scriptWork.length ? 'script' : 'dev';
      events.push(`build:${stage}`);
      if (build) return build(a, stage);
      return stage === 'script' ? scriptOK(a) : devOK();
    }
    if (a.mode === 'diagnose' && diag) return diag(a);
    if (fix) return fix(a);
    return { mode: a.mode, results: a.mode === 'round' ? (a.modules || []).map(m => ({ module: m.code, triage: [], fix: { files: [], note: '' } })) : [] };
  }
  const parallel = thunks => Promise.all(thunks.map(t => t().catch(() => null)));
  return { agent, workflow, parallel, runnerCmds, agents, flows, events, greenPrompts };
}

const go = (h, extra = {}) => chain({ ...base, mode: 'feature', ...extra }, h.agent, h.parallel, null, () => {}, () => {}, h.workflow);
const rounds = h => h.flows.filter(f => f.ref.endsWith('fix.workflow.js') && f.args.mode === 'round');
const finishCmds = (h, kind) => h.runnerCmds.filter(c => c.includes(` finish ${kind} `));

test('workflow budget：任意分支 NEXT=stop 立即交人并 finish fail，不再派修复、owners 或环境修复', async () => {
  const cases = [
    { name: 'fail', run: ['GATE=fail 1/3', 'NEXT=stop 1/1', 'FAIL A-TD-9 断言落空'] },
    { name: 'scripts', run: ['GATE=scripts 1/3', 'NEXT=stop 1/1', 'WEAK A-TD-9 校验太松'] },
    { name: 'comments', run: ['GATE=comments 1/3', 'NEXT=stop 1/1', 'COMMENT A-TD-9 注释'] },
    { name: 'env', run: ['GATE=build-failed 1/3', 'NEXT=stop 1/1', 'build failed'] },
  ];
  for (const c of cases) {
    const h = harness({ runs: [c.run] });
    const r = await go(h);
    assert.equal(r.status, 'fail', c.name);
    assert.match(r.reason, /^HUMAN_REQUIRED/, c.name);
    assert.match(r.reason, /NEXT=stop 1\/1/, c.name);
    assert.equal(rounds(h).length, 0, c.name);
    assert.deepEqual(h.flows.map(f => path.basename(f.ref)), ['build.workflow.js', 'build.workflow.js'], c.name);
    assert.ok(!h.runnerCmds.some(x => x.includes('OWNER')), c.name);
    assert.ok(!h.agents.some(a => a.opts.label && a.opts.label.startsWith('修复:')), c.name);
    assert.equal(finishCmds(h, 'fail').length, 1, c.name);
    assert.equal(finishCmds(h, 'pass').length, 0, c.name);
  }
});

test('workflow budget：第三次失败 NEXT=stop 3/3 立即停，恰好两轮修复且原因含 HUMAN_REQUIRED', async () => {
  const h = harness({
    runs: [
      ['GATE=fail 1/3', 'NEXT=fix 1/2', 'FAIL A-TD-9 第一次'],
      ['GATE=fail 2/3', 'NEXT=fix 2/2', 'FAIL A-TD-9 第二次'],
      ['GATE=fail 3/3', 'NEXT=stop 3/3', 'FAIL A-TD-9 第三次'],
    ],
  });
  const r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /^HUMAN_REQUIRED/);
  assert.match(r.reason, /NEXT=stop 3\/3/);
  assert.deepEqual(rounds(h).map(f => f.args.round), [1, 2]);
  assert.equal(h.runnerCmds.filter(c => c.includes('gate --stage run')).length, 3);
  assert.equal(finishCmds(h, 'fail').length, 1);
  assert.equal(finishCmds(h, 'pass').length, 0);
});

test('workflow budget：gate 直接给第 3 轮 fix/rewrite 也不派第 3 次修复', async () => {
  const cases = [
    ['GATE=fail 3/3', 'NEXT=fix 3/3', 'FAIL A-TD-9 第三轮'],
    ['GATE=scripts 3/3', 'NEXT=rewrite 3/3', 'WEAK A-TD-9 第三轮'],
    ['GATE=build-failed 3/3', 'NEXT=fix 3/3', 'build 第三轮'],
  ];
  for (const run of cases) {
    const h = harness({ runs: [run] });
    const r = await go(h);
    assert.equal(r.status, 'fail', run[0]);
    assert.match(r.reason, /^HUMAN_REQUIRED/, run[0]);
    assert.match(r.reason, /至多 2 次/, run[0]);
    assert.match(r.reason, /3/, run[0]);
    assert.equal(rounds(h).length, 0, run[0]);
    assert.ok(!h.agents.some(a => a.opts.label && a.opts.label.startsWith('修复:')), run[0]);
    assert.equal(finishCmds(h, 'fail').length, 1, run[0]);
  }
});

test('workflow budget：gate 每轮从 1/2 重报也不能另起预算，最多 2 次修复', async () => {
  const h = harness({
    runs: [
      ['GATE=fail 1/3', 'NEXT=fix 1/2', 'FAIL A-TD-9 一'],
      ['GATE=fail 1/3', 'NEXT=fix 1/2', 'FAIL A-TD-9 二'],
      ['GATE=fail 1/3', 'NEXT=fix 1/2', 'FAIL A-TD-9 三'],
    ],
  });
  const r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /^HUMAN_REQUIRED/);
  assert.match(r.reason, /至多 2 次/);
  assert.deepEqual(rounds(h).map(f => f.args.round), [1, 2]);
  assert.equal(h.runnerCmds.filter(c => c.includes('gate --stage run')).length, 3);
  assert.equal(finishCmds(h, 'fail').length, 1);
});

test('workflow budget：fail / scripts / comments / env 共用同一预算，不能另开计数', async () => {
  let h = harness({
    runs: [
      ['GATE=fail 1/3', 'NEXT=fix 1/2', 'FAIL A-TD-9 一'],
      ['GATE=scripts 2/3', 'NEXT=rewrite 2/2', 'WEAK A-TD-9 二'],
      ['GATE=comments 3/3', 'NEXT=fix 3/3', 'COMMENT A-TD-9 三'],
    ],
  });
  let r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /^HUMAN_REQUIRED/);
  assert.match(r.reason, /至多 2 次/);
  assert.deepEqual(rounds(h).map(f => f.args.round), [1, 2]);
  assert.ok(!h.runnerCmds.some(c => c.includes('OWNER')));
  assert.equal(finishCmds(h, 'fail').length, 1);

  h = harness({
    runs: [
      ['GATE=build-failed 1/3', 'NEXT=fix 1/2', 'build 一'],
      ['GATE=build-failed 2/3', 'NEXT=fix 2/2', 'build 二'],
      ['GATE=build-failed 3/3', 'NEXT=fix 3/3', 'build 三'],
    ],
  });
  r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /^HUMAN_REQUIRED/);
  assert.match(r.reason, /至多 2 次/);
  assert.equal(h.agents.filter(a => a.opts.label === '修复:build-failed').length, 2);
  assert.equal(finishCmds(h, 'fail').length, 1);
});

test('workflow budget：脚本 exclude 也受预算约束；成功排除消耗一轮，预算用完后不得再排除', async () => {
  let h = harness({
    runs: [
      ['GATE=scripts 1/3', 'NEXT=rewrite 1/2', 'WEAK A-TD-9 一'],
      ['GATE=scripts 2/3', 'NEXT=exclude 2/2', 'WEAK A-TD-9 二'],
      ['GATE=scripts 3/3', 'NEXT=rewrite 3/3', 'WEAK A-COM-1 三'],
    ],
    startLines: ['MODULES=TD,COM', 'ESCALATE=no', 'SUSPENDED=', `MODULES_JSON=${TWO_JSON}`, 'GATE=prepared 1'],
  });
  let r = await go(h, { modules: twoMods, scriptWork: [] });
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /^HUMAN_REQUIRED/);
  assert.match(r.reason, /至多 2 次/);
  assert.deepEqual(r.excluded, ['TD']);
  assert.deepEqual(rounds(h).map(f => f.args.round), [1]);
  assert.equal(h.runnerCmds.filter(c => c.includes('gate --stage run')).length, 3);
  assert.equal(finishCmds(h, 'fail').length, 1);

  h = harness({
    runs: [
      ['GATE=scripts 1/3', 'NEXT=rewrite 1/2', 'WEAK A-TD-9 一'],
      ['GATE=scripts 1/3', 'NEXT=rewrite 1/2', 'WEAK A-TD-9 二'],
      ['GATE=scripts 2/3', 'NEXT=exclude 2/2', 'WEAK A-TD-9 三'],
    ],
    startLines: ['MODULES=TD,COM', 'ESCALATE=no', 'SUSPENDED=', `MODULES_JSON=${TWO_JSON}`, 'GATE=prepared 1'],
  });
  r = await go(h, { modules: twoMods, scriptWork: [] });
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /^HUMAN_REQUIRED/);
  assert.equal(r.excluded, undefined);
  assert.deepEqual(rounds(h).map(f => f.args.round), [1, 2]);
  assert.equal(finishCmds(h, 'fail').length, 1);
});

test('workflow budget：expected RED 不计数；GREEN 重写消耗同一预算且两次 loose 仍交人', async () => {
  let h = harness({
    runs: [
      ['GATE=fail 1/3', 'NEXT=fix 1/2', 'FAIL A-TD-9 一'],
      ['GATE=pass 2/2', 'RED A-TD-9 预期失败'],
    ],
  });
  let r = await go(h);
  assert.equal(r.status, 'pass');
  assert.deepEqual(rounds(h).map(f => f.args.round), [1]);
  assert.equal(finishCmds(h, 'pass').length, 1);

  h = harness({
    runs: [
      ['GATE=green 1/3', 'GREEN A-TD-9'],
      ['GATE=scripts 2/3', 'NEXT=rewrite 2/2', 'WEAK A-TD-9 二'],
      ['GATE=comments 3/3', 'NEXT=fix 3/3', 'COMMENT A-TD-9 三'],
    ],
    green: () => ({ items: [{ id: 'A-TD-9', verdict: 'loose', reason: '校验太松' }] }),
  });
  r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /^HUMAN_REQUIRED/);
  assert.match(r.reason, /至多 2 次/);
  assert.deepEqual(rounds(h).map(f => f.args.round), [1, 2]);
  assert.ok(!h.runnerCmds.some(c => c.includes('OWNER')));
  assert.equal(finishCmds(h, 'fail').length, 1);

  h = harness({
    runs: [
      ['GATE=green 1/3', 'GREEN A-TD-9'],
      ['GATE=green 2/3', 'GREEN A-TD-9'],
    ],
    green: () => ({ items: [{ id: 'A-TD-9', verdict: 'loose', reason: '校验太松' }] }),
  });
  r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /^HUMAN_REQUIRED/);
  assert.match(r.reason, /脚本校验不住断言原文/);
  assert.deepEqual(rounds(h).map(f => f.args.round), [1]);
  assert.equal(finishCmds(h, 'fail').length, 1);
});

test('workflow budget：GATE=unverified 或 UNVERIFIED 行阻止 pass / GREEN / 修复，交人结束', async () => {
  const cases = [
    ['GATE=unverified 1/1'],
    ['GATE=pass 1/1', 'UNVERIFIED A-TD-9 断言未验收'],
    ['GATE=green 1/1', 'GREEN A-TD-9', 'UNVERIFIED A-TD-9 断言未验收'],
    ['GATE=fail 1/3', 'NEXT=fix 1/2', 'FAIL A-TD-9 一', 'UNVERIFIED A-TD-9 断言未验收'],
  ];
  for (const run of cases) {
    const h = harness({
      runs: [run],
      green: () => ({ items: [{ id: 'A-TD-9', verdict: 'existed', reason: '旧版本已有' }] }),
    });
    const r = await go(h);
    assert.equal(r.status, 'fail', run[0]);
    assert.match(r.reason, /^HUMAN_REQUIRED/, run[0]);
    assert.match(r.reason, /unverified|UNVERIFIED|未验收/i, run[0]);
    assert.equal(rounds(h).length, 0, run[0]);
    assert.equal(h.agents.filter(a => a.opts.label === '诊断:GREEN').length, 0, run[0]);
    assert.equal(finishCmds(h, 'pass').length, 0, run[0]);
    assert.equal(finishCmds(h, 'fail').length, 1, run[0]);
  }
});

test('workflow budget：GREEN 诊断必须覆盖全部断言；漏覆盖按 loose 重写，诊断未返回也不能绕过', async () => {
  let h = harness({
    runs: [
      ['GATE=green 1/1', 'GREEN A-TD-9', 'GREEN A-TD-8'],
      ['GATE=pass 2/2'],
    ],
    green: () => ({ items: [{ id: 'A-TD-9', verdict: 'existed', reason: '旧版本已有' }] }),
  });
  let r = await go(h);
  assert.equal(r.status, 'pass');
  assert.equal(h.greenPrompts.length, 1);
  assert.match(h.greenPrompts[0], /A-TD-9/);
  assert.match(h.greenPrompts[0], /A-TD-8/);
  const fx = rounds(h);
  assert.equal(fx.length, 1);
  assert.deepEqual(fx[0].args.modules[0].failures.map(f => f.id), ['A-TD-8']);
  assert.match(fx[0].args.modules[0].failures[0].output, /未覆盖|按原文/);
  assert.deepEqual(r.existed, ['A-TD-9']);

  h = harness({
    runs: [
      ['GATE=green 1/1', 'GREEN A-TD-9'],
      ['GATE=pass 2/2'],
    ],
    green: () => null,
  });
  r = await go(h);
  assert.equal(r.status, 'pass');
  assert.equal(h.greenPrompts.length, 1);
  assert.match(h.greenPrompts[0], /A-TD-9/);
  assert.deepEqual(rounds(h).map(f => f.args.modules[0].failures.map(x => x.id)), [['A-TD-9']]);
  assert.equal(finishCmds(h, 'pass').length, 1);
});

test('workflow budget：GREEN 重复判定非 existed 优先，全部 existed 交人并去重，空 ids 直接交人', async () => {
  let h = harness({
    runs: [
      ['GATE=green 1/1', 'GREEN A-TD-9'],
      ['GATE=pass 2/2'],
    ],
    green: () => ({ items: [{ id: 'A-TD-9', verdict: 'existed' }, { id: 'A-TD-9', verdict: 'loose' }] }),
  });
  let r = await go(h);
  assert.equal(r.status, 'pass');
  assert.deepEqual(rounds(h).map(f => f.args.modules[0].failures.map(x => x.id)), [['A-TD-9']]);
  assert.equal(r.existed, undefined);

  h = harness({
    runs: [['GATE=green 1/1', 'GREEN A-TD-9', 'GREEN A-TD-9']],
    green: () => ({ items: [{ id: 'A-TD-9', verdict: 'existed' }, { id: 'A-TD-9', verdict: 'existed' }] }),
  });
  r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /HUMAN_REQUIRED.*旧版本已具备/);
  assert.deepEqual(r.existed, ['A-TD-9']);
  assert.equal(rounds(h).length, 0);
  assert.equal(finishCmds(h, 'pass').length, 0);
  assert.equal(finishCmds(h, 'fail').length, 1);

  h = harness({ runs: [['GATE=green 1/1']] });
  r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /^HUMAN_REQUIRED/);
  assert.equal(h.agents.filter(a => a.opts.label === '诊断:GREEN').length, 0);
  assert.equal(rounds(h).length, 0);
  assert.equal(finishCmds(h, 'fail').length, 1);
});

test('workflow budget：GREEN 全 existed 也不得绕过挂起或已排除模块，仍 finish fail', async () => {
  let h = harness({
    runs: [['GATE=green 1/1', 'GREEN A-TD-9']],
    green: () => ({ items: [{ id: 'A-TD-9', verdict: 'existed' }] }),
    startLines: ['MODULES=TD', 'ESCALATE=no', 'SUSPENDED=TD', `MODULES_JSON=${MODS_JSON}`, 'GATE=prepared 1'],
  });
  let r = await go(h);
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /TD 没做完已挂起/);
  assert.equal(finishCmds(h, 'pass').length, 0);
  assert.equal(finishCmds(h, 'fail').length, 1);

  h = harness({
    runs: [
      ['GATE=scripts 1/3', 'NEXT=exclude 1/2', 'WEAK A-TD-9 不合格'],
      ['GATE=green 2/2', 'GREEN A-COM-1'],
    ],
    green: () => ({ items: [{ id: 'A-COM-1', verdict: 'existed' }] }),
    startLines: ['MODULES=TD,COM', 'ESCALATE=no', 'SUSPENDED=', `MODULES_JSON=${TWO_JSON}`, 'GATE=prepared 1'],
  });
  r = await go(h, { modules: twoMods, scriptWork: [] });
  assert.equal(r.status, 'fail');
  assert.match(r.reason, /TD.*被排除/);
  assert.equal(finishCmds(h, 'pass').length, 0);
  assert.equal(finishCmds(h, 'fail').length, 1);
});
