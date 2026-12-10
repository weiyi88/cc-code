import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { PLUGIN, write } from './helpers.mjs';
import {
  vsStats, gitChanges,
  encodeProjectDir, parseJsonl, normalizeRecords, dedupeTurns, mainStats, splitTurns, tokensOf,
  reportQuality, checkExpect, judge, workflowStats, devConcurrency, finalReportText, median, collect,
} from '../bench/collect.mjs';
import { aggregate, render } from '../bench/report.mjs';

const COLLECT = path.join(PLUGIN, 'bench', 'collect.mjs');
const REPORT = path.join(PLUGIN, 'bench', 'report.mjs');
const STANDARD = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'bench', 'standard.json'), 'utf8'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cc-bench-'));
const U = (input, read, create, output) => ({ input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: create, output_tokens: output });
const jsonl = rows => rows.map(r => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';

const asst = (id, usage, blocks, ts, extra = {}) => ({ type: 'assistant', isSidechain: false, timestamp: ts, message: { id, usage, content: blocks }, ...extra });
const userText = (text, ts) => ({ type: 'user', isSidechain: false, timestamp: ts, message: { role: 'user', content: text } });
const skill = (name, id) => ({ type: 'tool_use', id, name: 'Skill', input: { skill: name } });
const notif = (toolUseId, result) => `<task-notification>\n<task-id>t-${toolUseId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>completed</status>\n<summary>Dynamic workflow "x" completed</summary>\n<result>${result}</result>\n</task-notification>`;

test('编码目录：/ 和 . 都换成 -', () => {
  assert.equal(encodeProjectDir('/Users/a/b.c/d'), '-Users-a-b-c-d');
});

test('轮数按 message.id 去重，usage 逐项取最大，token 四项求和', () => {
  const ev = normalizeRecords([
    asst('m1', U(10, 100, 5, 1), [{ type: 'text', text: 'a' }], '2026-01-01T00:00:00Z'),
    asst('m1', U(10, 100, 5, 7), [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: {} }], '2026-01-01T00:00:01Z'),
    asst('m2', U(1, 200, 0, 3), [{ type: 'text', text: 'b' }], '2026-01-01T00:00:02Z'),
    asst('m3', U(999, 0, 0, 0), [], '2026-01-01T00:00:03Z', { isSidechain: true }),
  ], 'claude');
  const turns = dedupeTurns(ev);
  assert.equal(turns.length, 2);
  assert.equal(turns[0].blocks.length, 2);
  assert.equal(turns[0].usage.output_tokens, 7);
  assert.equal(tokensOf(turns[0].usage), 122);
  const m = mainStats(ev);
  assert.equal(m.turns, 2);
  assert.equal(m.tokens, 122 + 204);
  assert.equal(m.firstTurnContext, 115);
});

test('规划 / 执行切分：第一次调用执行类 skill 的那一轮起算执行', () => {
  const ev = normalizeRecords([
    asst('p1', U(1, 0, 0, 1), [skill('cc-code:plan-feature', 's0')]),
    asst('p2', U(2, 0, 0, 2), [{ type: 'text', text: '确认包' }]),
    asst('e1', U(3, 0, 0, 3), [skill('cc-code:agent-feature', 's1')]),
    asst('e2', U(4, 0, 0, 4), [skill('cc-code:check-fix', 's2')]),
  ], 'claude');
  const s = splitTurns(dedupeTurns(ev));
  assert.equal(s.splitIndex, 2);
  assert.deepEqual(s.plan, { turns: 2, tokens: 6 });
  assert.deepEqual(s.exec, { turns: 2, tokens: 14 });
  const none = splitTurns(dedupeTurns(normalizeRecords([asst('x', U(1, 0, 0, 1), [skill('cc-code:plan-mvp', 'q')])], 'claude')));
  assert.equal(none.splitIndex, null);
  assert.equal(none.plan.turns, 0);
  assert.equal(none.exec.turns, 1);
});

test('stream-json：跳过 Ignoring 行与子 agent 消息，最终报告取最后一条 result', () => {
  const recs = parseJsonl('Ignoring hook xyz\n' + jsonl([
    { type: 'system', subtype: 'init', session_id: 's' },
    { type: 'assistant', session_id: 's', parent_tool_use_id: null, message: { id: 'a1', usage: U(5, 0, 0, 1), content: [{ type: 'text', text: '中间' }] } },
    { type: 'assistant', session_id: 's', parent_tool_use_id: 'tu', message: { id: 'sub', usage: U(500, 0, 0, 1), content: [] } },
    { type: 'result', session_id: 's', result: '第一次' },
    { type: 'result', session_id: 's', result: '最终报告' },
  ]));
  assert.equal(recs.length, 5);
  const ev = normalizeRecords(recs, 'stream');
  assert.equal(mainStats(ev).turns, 1);
  assert.deepEqual(finalReportText(recs, ev), { source: 'result', text: '最终报告' });
  assert.deepEqual(finalReportText([], ev), { source: 'assistant', text: '中间' });
});

test('报告中文判断：CJK / 字母类 ≥ 0.3 判 zh', () => {
  assert.equal(reportQuality('全部通过，共 12 条检测，修复 0 轮。').lang, 'zh');
  assert.equal(reportQuality('All checks passed, report written to file. 通过').lang, 'other');
  assert.deepEqual(reportQuality(''), { chars: 0, cjkRatio: null, lang: null });
  assert.equal(reportQuality('中文ab').chars, 4);
});

test('工作流：调用次数、完成通知返回长度与 status', () => {
  const r1 = JSON.stringify({ status: 'questions', questions: [1] });
  const r2 = JSON.stringify({ status: 'pass', reason: '检测全部通过' });
  const ev = normalizeRecords([
    asst('w1', U(1, 0, 0, 1), [{ type: 'tool_use', id: 'wf1', name: 'Workflow', input: {} }]),
    userText(notif('wf1', r1)),
    userText(notif('wf1', r1)),
    asst('w2', U(1, 0, 0, 1), [{ type: 'tool_use', id: 'wf2', name: 'Workflow', input: {} }]),
    { type: 'user', message: { role: 'user', content: [{ type: 'text', text: notif('wf2', r2) }] } },
    userText('<task-notification><task-id>b</task-id><tool-use-id>bash1</tool-use-id><summary>Background command done</summary><result>xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx</result></task-notification>'),
  ], 'claude');
  const w = workflowStats(ev, dedupeTurns(ev));
  assert.equal(w.calls, 2);
  assert.equal(w.returns, 2);
  assert.deepEqual(w.statuses, ['questions', 'pass']);
  assert.equal(w.returnMaxChars, Math.max([...r1].length, [...r2].length));
});

test('dev 并发峰值：时间戳优先，退回 journal 顺序', () => {
  const t = s => Date.parse(`2026-01-01T00:00:${String(s).padStart(2, '0')}Z`);
  const agents = [
    { agentId: 'a', agentType: 'cc-code:dev', description: '开发:A', start: t(0), end: t(10) },
    { agentId: 'b', agentType: 'cc-code:dev', description: '开发:B', start: t(5), end: t(20) },
    { agentId: 'c', agentType: 'cc-code:dev', description: '开发:C', start: t(8), end: t(9) },
    { agentId: 'd', agentType: 'cc-code:dev', description: '修复:A', start: t(1), end: t(30) },
    { agentId: 'e', agentType: 'cc-code:checker', description: '检测脚本:A', start: t(0), end: t(30) },
  ];
  assert.equal(devConcurrency(agents, []).devPeak, 3);
  const noTs = agents.map(a => ({ ...a, start: null, end: null }));
  const journal = [[
    { type: 'started', agentId: 'a' }, { type: 'started', agentId: 'b' }, { type: 'result', agentId: 'a' },
    { type: 'started', agentId: 'c' }, { type: 'started', agentId: 'e' }, { type: 'result', agentId: 'b' },
  ]];
  const j = devConcurrency(noTs, journal);
  assert.equal(j.source, 'journal');
  assert.equal(j.devPeak, 2);
  assert.equal(devConcurrency([], []).devPeak, null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 3);
});

test('期望核对：result / stage / stageIn / redgreen / branch / unchanged', () => {
  const ctx = { report: { result: 'pass', redgreen: { status: 'ok' } }, stage: 'done', statuses: ['questions', 'pass'], unchanged: f => f === 'a.js' };
  const ok = checkExpect({ result: 'pass', stage: 'done', stageIn: ['done', 'blocked'], redgreen: 'ok', branch: 'questions', unchanged: ['a.js'] }, ctx);
  assert.equal(ok.allOk, true);
  assert.equal(ok.checks.length, 6);
  const bad = checkExpect({ result: 'fail', unchanged: ['b.js'], branch: 'error' }, ctx);
  assert.equal(bad.allOk, false);
  assert.deepEqual(bad.checks.filter(c => !c.ok).map(c => c.key), ['result', 'branch', 'unchanged:b.js']);
  assert.equal(checkExpect({}, ctx).allOk, null);
  assert.equal(checkExpect({ result: 'pass' }, { report: null }).allOk, false);
});

test('期望核对：premise 看诊断（先攻前提）agent 数；restored 按指定提交比对文件', () => {
  const seen = [];
  const ctx = { premiseAgents: 1, unchanged: (f, ref) => { seen.push(`${f}@${ref}`); return f === 'a.js'; } };
  const r = checkExpect({ premise: true, restored: { ref: 'bench-before', files: ['a.js', 'b.js'] } }, ctx);
  assert.deepEqual(r.checks.map(c => [c.key, c.ok]), [['premise', true], ['restored:a.js', true], ['restored:b.js', false]]);
  assert.deepEqual(seen, ['a.js@bench-before', 'b.js@bench-before']);
  assert.equal(checkExpect({ premise: true }, { premiseAgents: 0 }).allOk, false);
});

const METRICS = over => ({
  main: { turns: 10, tokens: 900000, firstTurnContext: 50000, plan: { turns: 5, tokens: 1 }, exec: { turns: 5, tokens: 1 } },
  subagents: { firstTurn: { max: 12000, median: 8000 } },
  workflow: { returnMaxChars: 300 },
  finalReport: { chars: 800, lang: 'zh' },
  outcome: { report: { result: 'pass' }, stage: 'done' },
  hidden: { total: 20, passed: 20, failed: [] },
  expect: { checks: [{ key: 'result', ok: true }], allOk: true },
  ...over,
});
const SC = { expect: { result: 'pass' }, limits: { tokens: 1000000, planTurns: 8, execTurns: 7 } };

test('判定：全部达标', () => {
  const v = judge(METRICS(), STANDARD, SC);
  for (const k of ['T1', 'T2', 'T3', 'T4', 'T5', 'E2', 'E3', 'Q1', 'Q2', 'L']) assert.equal(v[k].result, 'pass', k);
});

test('判定：超限为 fail，不适用为 null', () => {
  const v = judge(METRICS({
    main: { turns: 20, tokens: 2000000, firstTurnContext: 70000, plan: { turns: 9, tokens: 1 }, exec: { turns: 11, tokens: 1 } },
    subagents: { firstTurn: { max: null } },
    workflow: { returnMaxChars: 1600 },
    finalReport: { chars: 3000, lang: 'zh' },
    outcome: { report: { result: 'fail' }, stage: 'blocked' },
    hidden: { total: 20, passed: 18, failed: ['x', 'y'] },
    expect: { checks: [{ key: 'result', ok: false }], allOk: false },
  }), STANDARD, SC);
  assert.equal(v.T1.result, 'fail');
  assert.equal(v.T2.result, null);
  for (const k of ['T3', 'T4', 'T5', 'E2', 'E3', 'Q1', 'Q2', 'L']) assert.equal(v[k].result, 'fail', k);
  const z = judge(METRICS({ hidden: null, finalReport: { chars: 100, lang: 'other' }, outcome: { report: null, stage: null } }), STANDARD, { expect: {}, limits: { planTurns: 0, execTurns: 7 } });
  assert.equal(z.E3.result, null);
  assert.equal(z.Q1.result, null);
  assert.equal(z.Q2.result, null);
  assert.equal(z.T3.result, null);
  assert.equal(z.T5.result, 'fail');
});

function fakeRun({ claude = true } = {}) {
  const root = tmp();
  const W = path.join(root, 'work', 'SX-2');
  fs.mkdirSync(W, { recursive: true });
  const g = args => execFileSync('git', ['-c', 'user.email=b@b', '-c', 'user.name=b', ...args], { cwd: W });
  g(['init', '-q']);
  write(W, 'server.js', 'a\n');
  g(['add', '-A']); g(['commit', '-qm', 'fixture']);
  write(W, 'keep.js', 'k\n');
  g(['add', '-A']); g(['commit', '-qm', 'setup']);
  write(W, 'server.js', 'changed\n');
  write(W, '.cc-code/.runtime/report.json', JSON.stringify({ result: 'pass', total: 3, passed: 3, fixRound: 1, redgreen: { status: 'ok', red: [], green: [] } }));
  write(W, '.cc-code/.runtime/state.json', JSON.stringify({ stage: 'done' }));
  const sid = 'sess-1';
  const wfResult = JSON.stringify({ status: 'pass', reason: '检测全部通过' });
  const stream = [
    'Ignoring something',
    { type: 'system', subtype: 'init', session_id: sid },
    { type: 'assistant', session_id: sid, message: { id: 'm1', usage: U(100, 0, 0, 10), content: [{ type: 'text', text: 'x' }] } },
    { type: 'result', session_id: sid, result: '全部通过：3 条检测都符合需求，已停在 pr 前。' },
  ];
  write(W, '.bench/s1.jsonl', jsonl(stream));
  write(W, '.bench/sessions.txt', `${sid}\n`);
  write(W, '.bench/seconds.txt', '321\n');
  const home = path.join(root, 'home');
  if (claude) {
    const proj = path.join(home, 'projects', encodeProjectDir(fs.realpathSync(W)));
    write(proj, `${sid}.jsonl`, jsonl([
      userText('/cc-code:plan-feature 加搜索', '2026-01-01T00:00:00Z'),
      asst('p1', U(40000, 0, 0, 100), [{ type: 'text', text: '确认包' }], '2026-01-01T00:00:05Z'),
      userText('批准', '2026-01-01T00:01:00Z'),
      asst('e1', U(10, 40000, 0, 50), [skill('cc-code:agent-feature', 's1')], '2026-01-01T00:01:10Z'),
      asst('e2', U(10, 40000, 0, 50), [{ type: 'tool_use', id: 'wf1', name: 'Workflow', input: {} }], '2026-01-01T00:01:20Z'),
      userText(notif('wf1', wfResult), '2026-01-01T00:05:00Z'),
      asst('e3', U(10, 41000, 0, 300), [{ type: 'text', text: '全部通过' }], '2026-01-01T00:05:30Z'),
    ]));
    const wf = path.join(proj, sid, 'subagents', 'workflows', 'wf_1');
    const agent = (id, type, desc, ctx, s, e) => {
      write(wf, `agent-${id}.jsonl`, jsonl([
        { type: 'user', isSidechain: true, timestamp: `2026-01-01T00:02:${s}Z`, message: { content: 'x' } },
        { type: 'assistant', isSidechain: true, timestamp: `2026-01-01T00:02:${s}Z`, message: { id: `${id}-1`, usage: U(ctx, 0, 0, 1), content: [] } },
        { type: 'assistant', isSidechain: true, timestamp: `2026-01-01T00:02:${e}Z`, message: { id: `${id}-2`, usage: U(ctx * 3, 0, 0, 1), content: [] } },
      ]));
      write(wf, `agent-${id}.meta.json`, JSON.stringify({ agentType: type, description: desc }));
    };
    agent('d1', 'cc-code:dev', '开发:A', 7000, '00', '30');
    agent('d2', 'cc-code:dev', '开发:B', 9000, '10', '40');
    agent('c1', 'cc-code:checker', '检测脚本:A#1', 5000, '00', '20');
    write(wf, 'journal.jsonl', jsonl([{ type: 'launched' }, { type: 'started', agentId: 'd1', label: '开发:A' }]));
  }
  const sc = write(root, 'SX.json', JSON.stringify({ id: 'SX', name: '合成', expect: { result: 'pass', stage: 'done', unchanged: ['keep.js'] }, hidden: null, limits: { tokens: 1000000, planTurns: 5, execTurns: 7 } }));
  return { root, W, home, sc, results: path.join(root, 'results') };
}

test('collect：读 ~/.claude 会话与子 agent 记录，写结果文件并打印摘要', () => {
  const f = fakeRun();
  const r = spawnSync('node', [COLLECT, f.W, f.sc], { encoding: 'utf8', env: { ...process.env, BENCH_CLAUDE_HOME: f.home, BENCH_RESULTS_DIR: f.results } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout.trim(), /^SX#2 轮数 4（规划 1 \/ 执行 3）/);
  const files = fs.readdirSync(f.results);
  assert.equal(files.length, 1);
  assert.match(files[0], /^\d{8}-\d{6}-SX-2\.json$/);
  const j = JSON.parse(fs.readFileSync(path.join(f.results, files[0]), 'utf8'));
  assert.equal(j.sessions[0].source, 'claude');
  assert.equal(j.main.turns, 4);
  assert.equal(j.main.firstTurnContext, 40000);
  assert.deepEqual(j.main.plan, { turns: 1, tokens: 40100 });
  assert.equal(j.main.exec.turns, 3);
  assert.equal(j.time.totalSeconds, 321);
  assert.equal(j.time.execSeconds, 260);
  assert.equal(j.workflow.calls, 1);
  assert.deepEqual(j.workflow.statuses, ['pass']);
  assert.equal(j.subagents.count, 3);
  assert.equal(j.subagents.firstTurn.max, 9000);
  assert.deepEqual(j.subagents.byType['cc-code:dev'], { count: 2, max: 9000, median: 8000 });
  assert.equal(j.concurrency.devPeak, 2);
  assert.equal(j.outcome.report.fixRound, 1);
  assert.equal(j.outcome.stage, 'done');
  assert.equal(j.finalReport.source, 'result');
  assert.equal(j.finalReport.lang, 'zh');
  assert.equal(j.expect.allOk, true);
  assert.equal(j.hidden, null);
  assert.equal(j.verdict.Q1.result, 'pass');
  assert.equal(j.verdict.L.result, 'pass');
  assert.equal(j.verdict.Q2.result, null);
});

test('collect：没有 ~/.claude 记录时退回 stream-json；改过的文件判不满足 unchanged', () => {
  const f = fakeRun({ claude: false });
  const sc = JSON.parse(fs.readFileSync(f.sc, 'utf8'));
  sc.expect.unchanged = ['server.js'];
  fs.writeFileSync(f.sc, JSON.stringify(sc));
  const { result } = collect(f.W, f.sc, { claudeHome: f.home, resultsDir: f.results });
  assert.equal(result.sessions[0].source, 'stream');
  assert.equal(result.main.turns, 1);
  assert.equal(result.time.execSeconds, null);
  assert.equal(result.subagents.count, 0);
  assert.equal(result.concurrency.devPeak, null);
  assert.equal(result.expect.allOk, false);
  assert.equal(result.verdict.L.result, 'fail');
  assert.ok(result.notes.length > 0);
});

const fakeResult = (id, run, fails = []) => ({
  scenario: { id, name: `场景${id}`, run },
  collectedAt: `2026-01-01T00:00:0${run}Z`,
  main: { turns: 8, tokens: 800000, firstTurnContext: 45000, plan: { turns: 4 }, exec: { turns: 4 } },
  subagents: { firstTurn: { max: 9000 } },
  workflow: { returnMaxChars: 200 },
  time: { totalSeconds: 600, execSeconds: 400 },
  outcome: { report: { result: 'pass' }, stage: 'done' },
  hidden: { total: 10, passed: 10 },
  verdict: Object.fromEntries(['T1', 'T2', 'T3', 'T4', 'T5', 'E2', 'E3', 'Q1', 'Q2', 'L'].map(k => [k, { result: fails.includes(k) ? 'fail' : k === 'E3' && id === 'S5' ? null : 'pass' }])),
});

test('report：按场景汇总，多次都达标才算达标', () => {
  const groups = aggregate([fakeResult('S10', 1), fakeResult('S1', 2), fakeResult('S1', 1), fakeResult('S2', 1, ['T3']), fakeResult('S2', 2), fakeResult('S5', 1)], { repeat: 2 });
  assert.deepEqual(groups.map(g => g.id), ['S1', 'S2', 'S5', 'S10']);
  assert.deepEqual(groups[0].runs.map(r => r.scenario.run), [1, 2]);
  assert.equal(groups[0].everyRun, 'pass');
  assert.equal(groups[1].everyRun, 'fail');
  assert.equal(groups[1].items.T3, 'fail');
  assert.equal(groups[2].items.E3, null);
  assert.equal(groups[2].everyRun, null);
  const md = render(groups);
  assert.match(md, /\| S1 \| ✅ \| ✅ \|/);
  assert.match(md, /\| S2 \| ✅ \| ✅ \| ❌ \|/);
  assert.match(md, /✅ 2\/2/);
  assert.match(md, /❌ 1\/2/);
  const last = md.trim().split('\n').pop();
  assert.equal(last, '不达标：S2 T3；S5 次数不够 1/2；S10 次数不够 1/2');
});

test('report CLI：读结果目录输出 Markdown', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'a.json'), JSON.stringify(fakeResult('S3', 1)));
  fs.writeFileSync(path.join(d, 'b.json'), JSON.stringify(fakeResult('S3', 2)));
  fs.writeFileSync(path.join(d, 'junk.json'), '{bad');
  const r = spawnSync('node', [REPORT, d], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /## 总表/);
  assert.match(r.stdout, /## 判定表/);
  assert.match(r.stdout, /\| S3 场景S3 \| 2 \| 8（4\/4） \| 800\.0k \| 45\.0k \|/);
  assert.equal(r.stdout.trim().split('\n').pop(), `不达标：${STANDARD.repeat > 2 ? `S3 次数不够 2/${STANDARD.repeat}` : '无'}`);
  const empty = spawnSync('node', [REPORT, path.join(d, 'nope')], { encoding: 'utf8' });
  assert.match(empty.stdout, /不达标：无结果/);
});

test('执行阶段从提交确认包或调用执行 skill / 工作流算起，取最早的一轮', async () => {
  const { isExecStart } = await import('../bench/collect.mjs');
  assert.equal(isExecStart({ type: 'tool_use', name: 'Bash', input: { command: 'cd x && node /p/scripts/state.mjs submit .cc-code/.runtime/plan-feature.md' } }), true);
  assert.equal(isExecStart({ type: 'tool_use', name: 'Workflow', input: { scriptPath: '.cc-code/.runtime/workflows/chain.workflow.js' } }), true);
  assert.equal(isExecStart({ type: 'tool_use', name: 'Skill', input: { skill: 'cc-code:agent-feature' } }), true);
  assert.equal(isExecStart({ type: 'tool_use', name: 'Bash', input: { command: 'node /p/scripts/spec.mjs assemble plan-feature TD' } }), false);
  assert.equal(isExecStart({ type: 'tool_use', name: 'Skill', input: { skill: 'cc-code:plan-feature' } }), false);
});

test('vs 统计：改动分类（跳过 .cc-code / node_modules / lock）、越界文件、新增行注释、提交数、介入与裁判结果', () => {
  const d = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'vs-'));
  const g = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: d });
  g('init', '-q');
  write(d, 'server.js', 'export const a = 1\n');
  write(d, 'src/a.js', 'export const b = 2\n');
  write(d, 'old.js', 'x\n');
  g('add', '-A'); g('commit', '-qm', 'setup');
  const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: d, encoding: 'utf8' }).trim();
  write(d, 'server.js', 'export const a = 2\n');
  write(d, 'src/a.js', 'export const b = 3\n// 改了\n');
  fs.rmSync(path.join(d, 'old.js'));
  write(d, 'src/new.js', 'export const c = 1\n');
  write(d, '.cc-code/prd/x.md', '# x\n');
  write(d, 'package-lock.json', '{}\n');
  fs.mkdirSync(path.join(d, '.bench'));
  write(d, '.bench/interventions.txt', '2\n');
  write(d, '.bench/judge.json', '{"status":"done","claim":"pass"}');
  fs.appendFileSync(path.join(d, '.git/info/exclude'), '.bench/\n');
  const c = gitChanges(d, base);
  assert.deepEqual(c, { modified: ['server.js', 'src/a.js'], added: ['src/new.js'], deleted: ['old.js'] });
  const v = vsStats(d, base, path.join(d, '.bench'), ['server.js', 'public/x.css']);
  assert.deepEqual(v.forbidTouched, ['server.js']);
  assert.equal(v.comments, 1);
  assert.equal(v.commits, 0);
  assert.equal(v.interventions, 2);
  assert.equal(v.judge.claim, 'pass');
  g('add', '-A'); g('commit', '-qm', 'agent');
  assert.equal(vsStats(d, base, path.join(d, '.bench'), []).commits, 1);
});
