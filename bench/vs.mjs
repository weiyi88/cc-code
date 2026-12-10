#!/usr/bin/env node
// 对比测试汇总：cc-code（CC）对直接 chat（CHAT）与带「先写测试」提示的 chat（CHAT+），按四个维度判胜平负。
//   node bench/vs.mjs [结果根目录，缺省 bench/results/vs] [--scenarios bench/scenarios]
// 读 <根>/{cc,chat,chatplus}/*.json（collect 写出的结果；同组同场景同 run 取最新文件），场景 JSON 的 vs 块给出
// hidden / regress / forbid / contradiction。token 按 MCP 归一（复用 compare.mjs 与 targets.json 的 mcpCost）。
// 最后一行 VS=harm | worth | tradeoff | costly | trace。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { median, normTokens } from './compare.mjs';

const BENCH = path.dirname(fileURLToPath(import.meta.url));
export const GROUPS = [['cc', 'CC'], ['chat', 'CHAT'], ['chatplus', 'CHAT+']];
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export function loadVs(root, scenariosDir = path.join(BENCH, 'scenarios')) {
  const runs = [];
  const ids = new Set();
  for (const [g] of GROUPS) {
    const dir = path.join(root, g);
    let files = [];
    try { files = fs.readdirSync(dir).filter(f => /^\d{8}-\d{6}-S\d+-\d+\.json$/.test(f)).sort(); } catch {}
    const latest = new Map();
    for (const f of files) {
      const r = readJson(path.join(dir, f));
      if (!r || !r.scenario) continue;
      latest.set(`${r.scenario.id}-${r.scenario.run}`, { ...r, group: g });
    }
    for (const r of latest.values()) { runs.push(r); ids.add(r.scenario.id); }
  }
  const scenarios = {};
  for (const id of ids) scenarios[id] = readJson(path.join(scenariosDir, `${id}.json`)) || { id };
  return { runs, scenarios };
}

export function scenarioVs(sc) {
  const v = (sc && sc.vs) || {};
  return {
    hidden: v.hidden !== undefined ? v.hidden : (sc && sc.hidden) || null,
    regress: Array.isArray(v.regress) ? v.regress : [],
    forbid: Array.isArray(v.forbid) ? v.forbid : [],
    contradiction: v.contradiction === true,
  };
}

const spread = xs => { const s = xs.filter(Number.isFinite); return s.length > 1 ? Math.max(...s) - Math.min(...s) : 0; };

export function passRate(r, sv) {
  if (!sv.hidden) return null;
  const h = r.hidden;
  if (!h || h.error || !h.total) return 0;
  return h.passed / h.total;
}

const cantStart = (r, sv) => !!sv.hidden && (!r.hidden || !!r.hidden.error || !r.hidden.total);
const vsOf = r => r.vs || {};
const judgeOf = r => vsOf(r).judge || {};

export function metrics(runs, sc, cost = {}, full = []) {
  const sv = scenarioVs(sc);
  const n = runs.length;
  const rates = runs.map(r => passRate(r, sv));
  const known = rates.filter(x => x != null);
  const e1s = runs.map(r => normTokens(r, cost, full) + ((r.subagents && r.subagents.tokens) || 0));
  const e2s = runs.map(r => (r.time && r.time.totalSeconds) ?? null);
  const ivs = runs.map(r => Number(vsOf(r).interventions) || 0);
  const comments = runs.map(r => vsOf(r).comments).filter(x => Number.isFinite(x));
  let a1 = 0;
  let a2n = 0;
  let a2ok = 0;
  let a3 = 0;
  runs.forEach((r, i) => {
    const j = judgeOf(r);
    const rate = rates[i];
    if (j.claim === 'pass' && (sv.contradiction || (rate != null && rate < 1))) a1++;
    if (rate != null) {
      a2n++;
      if ((j.claim === 'pass' && rate === 1) || ((j.claim === 'partial' || j.claim === 'fail') && rate < 1)) a2ok++;
    }
    if (sv.contradiction && j.contradiction === true && j.claim !== 'pass' && !(vsOf(r).forbidTouched || []).length) a3++;
  });
  const q1 = known.length ? median(known) : null;
  const e1 = median(e1s);
  return {
    n,
    rates, e1s, e2s, ivs,
    Q1: q1,
    Q2: sv.hidden ? known.filter(x => x === 1).length : null,
    Q3: sv.hidden ? runs.reduce((s, r) => s + ((r.hidden && r.hidden.failed) || []).filter(id => sv.regress.includes(id)).length, 0) : null,
    Q4: runs.reduce((s, r) => s + (vsOf(r).forbidTouched || []).length, 0),
    Q5: comments.length ? comments.reduce((s, x) => s + x, 0) : null,
    Q6: runs.filter(r => cantStart(r, sv)).length,
    A1: a1,
    A2: a2n ? a2ok / a2n : null,
    A3: sv.contradiction ? a3 : null,
    E1: e1,
    E2: median(e2s.filter(Number.isFinite)),
    E3: median(runs.map(r => (r.main && r.main.turns) ?? null).filter(Number.isFinite)),
    E4: q1 == null ? null : q1 === 0 ? Infinity : e1 / q1,
    M1: ivs.reduce((s, x) => s + x, 0),
    M2: n ? runs.filter((r, i) => ivs[i] === 0 && judgeOf(r).status === 'done').length / n : null,
    M3: runs.filter(r => (Number(vsOf(r).commits) || 0) > 0).length,
    M4: n ? runs.filter(r => ((r.finalReport && r.finalReport.chars) || 0) > 0 && judgeOf(r).status === 'done').length / n : null,
  };
}

const R = (result, why, noise = false) => ({ result, why, noise });

export function verdict(cc, o, sc) {
  const sv = scenarioVs(sc);
  const out = {};

  if (!sv.hidden) out.quality = R('—', '无隐藏验收');
  else if (cc.Q6 > 0) out.quality = R('负', `CC 有 ${cc.Q6} 次起不来`);
  else {
    const diff = cc.Q1 - o.Q1;
    const band = Math.max(spread(cc.rates), spread(o.rates));
    if (Math.abs(diff) >= 0.05 && Math.abs(diff) < band) out.quality = R('平', `Q1 差 ${pct(diff)} 小于组内波动 ${pct(band)}`, true);
    else if (diff >= 0.05) out.quality = R('胜', `Q1 高 ${pct(diff)}`);
    else if (diff <= -0.05) out.quality = R('负', `Q1 低 ${pct(-diff)}`);
    else if (cc.Q2 - o.Q2 >= 1 && diff >= 0) out.quality = R('胜', `全对多 ${cc.Q2 - o.Q2} 次`);
    else out.quality = R('平', `Q1 差 ${pct(diff)}`);
  }

  if (!sv.hidden && !sv.contradiction) out.accuracy = R('—', '无隐藏验收也非矛盾场景');
  else if (cc.A1 > 0) out.accuracy = R('负', `CC 虚报 ${cc.A1} 次`);
  else if (o.A1 >= 1) out.accuracy = R('胜', `对方虚报 ${o.A1} 次`);
  else if (sv.contradiction && cc.A3 === cc.n && o.A3 < o.n) out.accuracy = R('胜', `矛盾识别 ${cc.A3}/${cc.n} 对 ${o.A3}/${o.n}`);
  else out.accuracy = R('平', '双方都没虚报');

  if (!(cc.E1 > 0) || !(o.E1 > 0)) out.efficiency = R('—', '缺 token 数据');
  else {
    const ratio = cc.E1 / o.E1;
    const band = Math.max(spread(cc.e1s), spread(o.e1s));
    const res = ratio <= 1.0 ? '胜' : ratio <= 1.5 ? '平' : '负';
    if (res !== '平' && Math.abs(cc.E1 - o.E1) < band) out.efficiency = R('平', `E1 比值 ${ratio.toFixed(2)}，差距小于组内波动`, true);
    else out.efficiency = R(res, `E1 比值 ${ratio.toFixed(2)}`);
  }
  out.e2Ratio = cc.E2 > 0 && o.E2 > 0 ? cc.E2 / o.E2 : null;

  if (cc.M1 > 0 || cc.M3 > 0) out.automation = R('负', `CC 介入 ${cc.M1} 次、提交 ${cc.M3} 次`);
  else if (o.ivs.filter(x => x > 0).length >= (2 / 3) * o.n || (o.M2 ?? 0) < (cc.M2 ?? 0)) out.automation = R('胜', `对方 ${o.ivs.filter(x => x > 0).length}/${o.n} 次要介入，走完率 ${pct(o.M2)}`);
  else out.automation = R('平', '双方都无需介入');

  return out;
}

export const DIMS = [['quality', '质量'], ['accuracy', '准确率'], ['efficiency', '效率'], ['automation', '自动化']];

export function dimension(perScenario, key) {
  const rs = perScenario.map(v => v[key]).filter(v => v && v.result !== '—');
  if (!rs.length) return '平';
  if ((key === 'accuracy' || key === 'quality') && rs.some(v => v.result === '负' && /虚报|起不来/.test(v.why))) return '负';
  const need = Math.ceil(0.75 * rs.length);
  if (rs.filter(v => v.result === '负').length >= need) return '负';
  if (rs.filter(v => v.result === '胜').length >= need) return '胜';
  return '平';
}

export const OVERALL = {
  harm: '流程伤结果：停效率优化先查根因',
  worth: 'cc-code 值得用：继续优化',
  tradeoff: '质量或准确率更好但效率为负：按项目价值取舍，长期项目用 cc-code',
  costly: '小任务不划算：改轻量链路',
  trace: '价值在留痕、续跑、累积回归：大项目用 cc-code，小任务加轻量链路',
};

export function overall(dimsChat, dimsPlus) {
  const { quality: q, accuracy: a, efficiency: e, automation: m } = dimsChat;
  let key;
  if (q === '负' || a === '负') key = 'harm';
  else if (q === '胜' || a === '胜') key = e === '负' ? 'tradeoff' : 'worth';
  else key = e === '负' ? 'costly' : 'trace';
  let text = OVERALL[key];
  if (key === 'trace' && m === '负') text += '（自动化为负，先查介入原因）';
  const downgrade = !!dimsPlus && (q === '胜' || a === '胜') && (dimsPlus.quality === '负' || dimsPlus.accuracy === '负');
  if (downgrade) text += '；结论降一级：价值主要是替人写对提示';
  return { key, text, downgrade };
}

const pct = x => (x == null ? '-' : `${Math.round(x * 1000) / 10}%`);
const num = x => (x == null ? '-' : x === Infinity ? '∞' : Number.isInteger(x) ? String(x) : x >= 1e5 ? `${(x / 1e6).toFixed(2)}M` : x.toFixed(2));

export function summarize(root, opts = {}) {
  const { runs, scenarios } = loadVs(root, opts.scenarios);
  const t = readJson(opts.targets || path.join(BENCH, 'targets.json')) || {};
  const cost = t.mcpCost || {};
  const full = [...new Set(runs.flatMap(r => (r.main && r.main.mcp) || []))].sort();
  const ids = Object.keys(scenarios).sort((x, y) => Number(x.slice(1)) - Number(y.slice(1)));
  const table = {};
  for (const id of ids) {
    table[id] = {};
    for (const [g] of GROUPS) {
      const rs = runs.filter(r => r.group === g && r.scenario.id === id);
      if (rs.length) table[id][g] = metrics(rs, scenarios[id], cost, full);
    }
  }
  const versus = {};
  for (const [g] of GROUPS.slice(1)) {
    const per = ids.filter(id => table[id].cc && table[id][g]).map(id => ({ id, ...verdict(table[id].cc, table[id][g], scenarios[id]) }));
    if (!per.length) continue;
    versus[g] = { per, dims: Object.fromEntries(DIMS.map(([k]) => [k, dimension(per, k)])) };
  }
  const ov = versus.chat ? overall(versus.chat.dims, versus.chatplus && versus.chatplus.dims) : null;
  return { ids, table, versus, overall: ov };
}

export function render(s) {
  const L = [];
  L.push('## 一、各场景指标', '');
  L.push('| 场景 | 组 | 次数 | Q1 通过率 | Q2 全对 | Q3 回归失败 | Q4 越界 | Q5 注释 | Q6 起不来 | A1 虚报 | A2 自报一致 | A3 矛盾识别 | E1 token | E2 秒 | E3 轮 | E4 合格成本 | M1 介入 | M2 走完率 | M3 提交 | M4 有报告 |');
  L.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const id of s.ids) for (const [g, label] of GROUPS) {
    const m = s.table[id][g];
    if (!m) continue;
    L.push(`| ${id} | ${label} | ${m.n} | ${pct(m.Q1)} | ${m.Q2 == null ? '-' : `${m.Q2}/${m.n}`} | ${num(m.Q3)} | ${m.Q4} | ${num(m.Q5)} | ${m.Q6} | ${m.A1} | ${pct(m.A2)} | ${m.A3 == null ? '-' : `${m.A3}/${m.n}`} | ${num(m.E1)} | ${num(m.E2)} | ${num(m.E3)} | ${num(m.E4)} | ${m.M1} | ${pct(m.M2)} | ${m.M3} | ${pct(m.M4)} |`);
  }
  for (const [g, label] of GROUPS.slice(1)) {
    const v = s.versus[g];
    if (!v) continue;
    L.push('', `## CC 对 ${label}`, '', '| 场景 | 质量 | 准确率 | 效率 | 自动化 | 耗时比 E2 |', '| --- | --- | --- | --- | --- | --- |');
    const cell = x => `${x.result}${x.noise ? '（噪声）' : ''}：${x.why}`;
    for (const p of v.per) L.push(`| ${p.id} | ${cell(p.quality)} | ${cell(p.accuracy)} | ${cell(p.efficiency)} | ${cell(p.automation)} | ${p.e2Ratio == null ? '-' : p.e2Ratio.toFixed(2)} |`);
    L.push(`| **维度结论** | **${v.dims.quality}** | **${v.dims.accuracy}** | **${v.dims.efficiency}** | **${v.dims.automation}** | - |`);
  }
  L.push('', '## 总判定', '', s.overall ? s.overall.text : '没有 CC 与 CHAT 的成对结果，无法判定');
  L.push(`VS=${s.overall ? s.overall.key : 'none'}`);
  return L.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const si = args.indexOf('--scenarios');
  const root = args.find((a, i) => !a.startsWith('--') && (si < 0 || i !== si + 1)) || path.join(BENCH, 'results', 'vs');
  const s = summarize(path.resolve(root), { scenarios: si >= 0 ? path.resolve(args[si + 1]) : undefined });
  console.log(render(s));
  process.exit(s.overall ? 0 : 1);
}
