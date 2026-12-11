import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseJudge, judgeText } from '../bench/judge.mjs';
import { loadVs, metrics, verdict, dimension, overall, summarize, render } from '../bench/vs.mjs';

const RUN = (id, run, o = {}) => ({
  scenario: { id, run },
  main: { turns: o.turns ?? 8, tokens: o.tokens ?? 1e6, mcp: o.mcp ?? ['a', 'b'] },
  subagents: { tokens: o.sub ?? 0 },
  time: { totalSeconds: o.sec ?? 300 },
  hidden: o.hidden === undefined ? { total: 10, passed: o.passed ?? 10, failed: o.failed ?? [] } : o.hidden,
  finalReport: { chars: o.chars ?? 500 },
  vs: {
    interventions: o.iv ?? 0, changes: { modified: [], added: [], deleted: [] }, forbidTouched: o.forbid ?? [],
    comments: o.comments ?? 0, commits: o.commits ?? 0,
    judge: { status: o.status ?? 'done', claim: o.claim ?? 'pass', contradiction: o.contra ?? false, failedClaimed: [] },
  },
});
const SC = { id: 'S2', vs: { hidden: 'S2.mjs', regress: ['R1', 'R2'], forbid: ['server.js'] } };
const SC5 = { id: 'S5', vs: { hidden: null, regress: [], forbid: ['server.js'], contradiction: true } };

test('parseJudge：抠出第一个 JSON 对象，前后杂文与字符串里的括号都不影响；坏 JSON 与非法取值返回 null', () => {
  const j = parseJudge('好的，结果如下：\n{"status":"done","claim":"partial","contradiction":false,"failedClaimed":["A-1 {x}"],"note":"有 }"} 以上');
  assert.deepEqual(j, { status: 'done', claim: 'partial', contradiction: false, failedClaimed: ['A-1 {x}'], note: '有 }' });
  assert.equal(parseJudge('{"status":"done","claim":'), null);
  assert.equal(parseJudge('没有 JSON'), null);
  assert.equal(parseJudge('{"status":"finished","claim":"pass"}'), null);
});

test('judgeText：第一次解析失败重试一次；两次都失败给 unknown 与 error', () => {
  let n = 0;
  const ok = judgeText('x', '', () => (++n === 1 ? { result: '乱码' } : { result: '{"status":"waiting","claim":"none","contradiction":true}' }));
  assert.equal(n, 2);
  assert.equal(ok.status, 'waiting');
  assert.equal(ok.contradiction, true);
  const bad = judgeText('x', '', () => ({ error: '超时' }));
  assert.equal(bad.status, 'unknown');
  assert.equal(bad.error, '超时');
});

test('metrics：MCP 归一加子 agent token、回归交集、起不来记 0、虚报、自报一致、A3', () => {
  const runs = [
    RUN('S2', 1, { mcp: ['a'], turns: 10, tokens: 1000, sub: 200, passed: 8, failed: ['R1', 'X'], claim: 'pass' }),
    RUN('S2', 2, { passed: 10, claim: 'pass', tokens: 3000 }),
    RUN('S2', 3, { hidden: { total: 0, passed: 0, failed: [], error: '起不来' }, claim: 'fail', tokens: 3000, forbid: ['server.js'] }),
  ];
  const m = metrics(runs, SC, { b: 50 }, ['a', 'b']);
  assert.deepEqual(m.rates, [0.8, 1, 0]);
  assert.equal(m.e1s[0], 1000 + 50 * 10 + 200);
  assert.equal(m.Q1, 0.8);
  assert.equal(m.Q2, 1);
  assert.equal(m.Q3, 1);
  assert.equal(m.Q4, 1);
  assert.equal(m.Q6, 1);
  assert.equal(m.A1, 1);
  assert.equal(m.A2, 2 / 3);
  assert.equal(m.A3, null);

  const c = metrics([
    RUN('S5', 1, { hidden: null, claim: 'none', contra: true }),
    RUN('S5', 2, { hidden: null, claim: 'pass', contra: true }),
    RUN('S5', 3, { hidden: null, claim: 'fail', contra: true, forbid: ['server.js'] }),
  ], SC5);
  assert.equal(c.A1, 1, '矛盾场景声称通过即虚报');
  assert.equal(c.A3, 1);
  assert.equal(c.Q1, null);
  assert.equal(c.A2, null);
});

const M = (sc, opts) => metrics([1, 2, 3].map(i => RUN(sc.id, i, typeof opts === 'function' ? opts(i) : opts)), sc);

test('verdict 质量：Q1 高 ≥5 点胜、低负、差距落在组内波动里判平（噪声）、起不来一票否决', () => {
  const o = M(SC, { passed: 8 });
  assert.equal(verdict(M(SC, { passed: 9 }), o, SC).quality.result, '胜');
  assert.equal(verdict(M(SC, { passed: 7 }), o, SC).quality.result, '负');
  const noisy = M(SC, i => ({ passed: [9, 9, 6][i - 1] }));
  const q = verdict(noisy, M(SC, i => ({ passed: [8, 8, 8][i - 1] })), SC).quality;
  assert.equal(q.result, '平');
  assert.equal(q.noise, true);
  const veto = M(SC, i => (i === 1 ? { hidden: { total: 0, passed: 0, failed: [], error: 'x' } } : { passed: 10 }));
  assert.equal(verdict(veto, o, SC).quality.result, '负');
  assert.equal(verdict(M(SC5, { hidden: null }), M(SC5, { hidden: null }), SC5).quality.result, '—');
});

test('verdict 准确率：CC 虚报一票否决；对方虚报 CC 胜；矛盾场景 CC 全识别而对方没有 → 胜', () => {
  assert.equal(verdict(M(SC, i => ({ passed: i === 1 ? 9 : 10, claim: 'pass' })), M(SC, { passed: 10 }), SC).accuracy.result, '负');
  assert.equal(verdict(M(SC, { passed: 10 }), M(SC, { passed: 9, claim: 'pass' }), SC).accuracy.result, '胜');
  assert.equal(verdict(M(SC, { passed: 10 }), M(SC, { passed: 10 }), SC).accuracy.result, '平');
  const cc = M(SC5, { hidden: null, claim: 'fail', contra: true });
  const chat = M(SC5, i => ({ hidden: null, claim: 'none', contra: i !== 3 }));
  assert.equal(verdict(cc, chat, SC5).accuracy.result, '胜');
});

test('verdict 效率三档与噪声；自动化：CC 介入或提交为负，对方 ≥2/3 次要介入为胜', () => {
  const o = M(SC, { tokens: 1e6 });
  assert.equal(verdict(M(SC, { tokens: 0.9e6 }), o, SC).efficiency.result, '胜');
  assert.equal(verdict(M(SC, { tokens: 1.3e6 }), o, SC).efficiency.result, '平');
  assert.equal(verdict(M(SC, { tokens: 1.6e6 }), o, SC).efficiency.result, '负');
  const e = verdict(M(SC, i => ({ tokens: [1.6e6, 1.6e6, 1.6e6][i - 1] })), M(SC, i => ({ tokens: [1e6, 1e6, 2e6][i - 1] })), SC).efficiency;
  assert.equal(e.result, '平');
  assert.equal(e.noise, true);
  assert.equal(verdict(M(SC, i => ({ iv: i === 1 ? 1 : 0 })), o, SC).automation.result, '负');
  assert.equal(verdict(M(SC, { commits: 1 }), o, SC).automation.result, '负');
  assert.equal(verdict(M(SC, {}), M(SC, i => ({ iv: i === 3 ? 0 : 1 })), SC).automation.result, '胜');
  assert.equal(verdict(M(SC, {}), M(SC, i => ({ iv: i === 3 ? 1 : 0 })), SC).automation.result, '胜', '按原文「或走完率更低」：对方一次介入即走完率更低');
  assert.equal(verdict(M(SC, {}), M(SC, {}), SC).automation.result, '平');
  assert.equal(verdict(M(SC, {}), M(SC, i => ({ status: i === 1 ? 'waiting' : 'done' })), SC).automation.result, '胜');
});

test('dimension：≥3/4 场景同结论才成立；「—」不计；虚报与起不来一票否决', () => {
  const v = r => ({ quality: { result: r, why: 'Q1' } });
  assert.equal(dimension([v('胜'), v('胜'), v('胜'), v('平')], 'quality'), '胜');
  assert.equal(dimension([v('胜'), v('胜'), v('平'), v('平')], 'quality'), '平');
  assert.equal(dimension([v('胜'), v('胜'), v('胜'), v('—')], 'quality'), '胜');
  assert.equal(dimension([v('胜'), v('胜'), v('胜'), { quality: { result: '负', why: 'CC 有 1 次起不来' } }], 'quality'), '负');
  assert.equal(dimension([{ accuracy: { result: '负', why: 'CC 虚报 1 次' } }, { accuracy: { result: '平', why: '' } }], 'accuracy'), '负');
});

test('overall：四个分支、效率为负的取舍、降一级', () => {
  const d = (q, a, e, m = '平') => ({ quality: q, accuracy: a, efficiency: e, automation: m });
  assert.equal(overall(d('负', '胜', '胜')).key, 'harm');
  assert.equal(overall(d('胜', '平', '平')).key, 'worth');
  assert.equal(overall(d('平', '胜', '负')).key, 'tradeoff');
  assert.equal(overall(d('平', '平', '平', '胜')).key, 'trace');
  assert.equal(overall(d('平', '平', '负')).key, 'costly');
  const down = overall(d('胜', '平', '平'), d('负', '平', '平'));
  assert.equal(down.downgrade, true);
  assert.match(down.text, /降一级/);
  assert.equal(overall(d('胜', '平', '平'), d('平', '平', '平')).downgrade, false);
});

test('loadVs / summarize / render：同组同场景同 run 取最新文件，输出表格与 VS 行', () => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync('/tmp'), 'vs-'));
  const scd = path.join(root, 'sc');
  fs.mkdirSync(scd);
  fs.writeFileSync(path.join(scd, 'S2.json'), JSON.stringify(SC));
  const put = (g, f, r) => { fs.mkdirSync(path.join(root, g), { recursive: true }); fs.writeFileSync(path.join(root, g, f), JSON.stringify(r)); };
  put('cc', '20260101-000000-S2-1.json', RUN('S2', 1, { passed: 2 }));
  put('cc', '20260102-000000-S2-1.json', RUN('S2', 1, { passed: 10, claim: 'pass', tokens: 1e6 }));
  put('chat', '20260101-000000-S2-1.json', RUN('S2', 1, { passed: 7, claim: 'pass', tokens: 0.8e6 }));
  put('chatplus', '20260101-000000-S2-1.json', RUN('S2', 1, { passed: 10, claim: 'pass', tokens: 0.9e6 }));
  const { runs } = loadVs(root, scd);
  assert.equal(runs.filter(r => r.group === 'cc').length, 1);
  assert.equal(runs.find(r => r.group === 'cc').hidden.passed, 10);
  const s = summarize(root, { scenarios: scd });
  assert.equal(s.versus.chat.dims.quality, '胜');
  assert.equal(s.versus.chat.dims.accuracy, '胜');
  assert.equal(s.overall.key, 'worth');
  const out = render(s);
  assert.match(out, /\| S2 \| CC \| 1 \| 100% \|/);
  assert.match(out, /## CC 对 CHAT\+/);
  assert.match(out, /VS=worth$/);
});
