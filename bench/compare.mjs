#!/usr/bin/env node
// 优化前后对比：按 bench/targets.json 判定一组新结果是否达标。
//   node bench/compare.mjs <新结果目录> [--only S2,S4] [--targets bench/targets.json]
// 基线取 targets.base（含 mcp.json：每次运行实际连上的 MCP）。token 先按 MCP 归一：
// 没连上的 MCP 按 mcpCost 补回「每轮 × 成本」，消掉 MCP 时连时不连带来的噪声。
// 执行秒数按子 agent 每轮平均延迟校正（模型 API 与机器负载会让同样的步骤慢几倍，与框架无关），未校正值一并列出。
// 质量项一票否决；轮数看每一次；token、执行秒数看中位数。最后一行 COMPARE=pass | fail，fail 退出码 1。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BENCH = path.dirname(fileURLToPath(import.meta.url));

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export function median(xs) {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function loadRuns(dir, mcpMap = {}) {
  const runs = new Map();
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => /^\d{8}-\d{6}-S\d+-\d+\.json$/.test(f)).sort(); } catch {}
  for (const f of files) {
    const r = readJson(path.join(dir, f));
    if (!r || !r.scenario) continue;
    const key = `${r.scenario.id}-${r.scenario.run}`;
    if (!r.main.mcp && mcpMap[key]) r.main.mcp = mcpMap[key];
    runs.set(key, r);
  }
  return [...runs.values()];
}

export function normTokens(r, cost, full) {
  const have = new Set(r.main.mcp || full);
  const missing = full.filter(n => !have.has(n)).reduce((s, n) => s + (cost[n] || 0), 0);
  return r.main.tokens + missing * r.main.turns;
}

export function agentLatency(r) {
  let secs = 0;
  let turns = 0;
  const walk = d => {
    let es = [];
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/^agent-.*\.jsonl$/.test(e.name)) {
        const ids = new Set();
        const ts = [];
        for (const l of fs.readFileSync(p, 'utf8').split('\n')) {
          try {
            const j = JSON.parse(l);
            if (j.timestamp) ts.push(Date.parse(j.timestamp));
            if (j.type === 'assistant' && j.message && j.message.id) ids.add(j.message.id);
          } catch {}
        }
        const t = ts.filter(Number.isFinite);
        if (ids.size && t.length) { turns += ids.size; secs += (Math.max(...t) - Math.min(...t)) / 1000; }
      }
    }
  };
  for (const s of r.sessions || []) if (s.source === 'claude' && s.file) walk(path.join(s.file.replace(/\.jsonl$/, ''), 'subagents'));
  return turns ? secs / turns : null;
}

const runnerCount = r => {
  const t = r.subagents && r.subagents.byType || {};
  return Object.entries(t).filter(([k]) => /(^|:)runner$/.test(k)).reduce((s, [, v]) => s + v.count, 0);
};

export function judgeScenario(id, base, now, t, cost, full) {
  const rows = [];
  const add = (item, actual, limit, ok) => rows.push({ id, item, actual, limit, ok });
  for (const r of now) {
    for (const v of t.quality.verdicts) {
      const res = r.verdict && r.verdict[v] ? r.verdict[v].result : null;
      if (res === 'fail') add(`#${r.scenario.run} ${v}`, 'fail', 'pass', false);
    }
    if (t.quality.expectAllOk && r.expect && r.expect.allOk === false) add(`#${r.scenario.run} 场景期望`, 'fail', 'pass', false);
  }
  const s = t.scenarios[id] || {};
  const plan = now.map(r => r.main.plan.turns);
  const exec = now.map(r => r.main.exec.turns);
  if (s.planTurnsMax != null) add('规划轮数', plan.join('/'), `≤${s.planTurnsMax}`, plan.every(x => x <= s.planTurnsMax));
  if (s.planTurnsSpreadMax != null && plan.length > 1) {
    const spread = Math.max(...plan) - Math.min(...plan);
    add('规划轮数波动', spread, `≤${s.planTurnsSpreadMax}`, spread <= s.planTurnsSpreadMax);
  }
  if (s.execTurnsMax != null) add('执行轮数', exec.join('/'), `≤${s.execTurnsMax}`, exec.every(x => x <= s.execTurnsMax));
  if (s.scriptRoundMax != null) {
    const sr = now.map(r => (r.outcome.report && r.outcome.report.scriptRound) || 0);
    add('脚本返工轮数', sr.join('/'), `≤${s.scriptRoundMax}`, sr.every(x => x <= s.scriptRoundMax));
  }
  if (s.runnerDrop != null && base.length) {
    const b = median(base.map(runnerCount));
    const n = median(now.map(runnerCount));
    add('执行员派发次数', `${n}（基线 ${b}）`, `≤${b - s.runnerDrop}`, n <= b - s.runnerDrop);
  }
  if (s.tokensRatioMax != null && base.length) {
    const b = median(base.map(r => normTokens(r, cost, full)));
    const n = median(now.map(r => normTokens(r, cost, full)));
    const ratio = Math.round((n / b) * 100) / 100;
    add('token（MCP 归一，中位）', `${(n / 1e6).toFixed(2)}M / ${(b / 1e6).toFixed(2)}M = ${ratio}`, `≤${s.tokensRatioMax}`, ratio <= s.tokensRatioMax);
  }
  if (s.execSecondsRatioMax != null && base.length) {
    const b = median(base.map(r => r.time.execSeconds));
    const n = median(now.map(r => r.time.execSeconds));
    const ratio = b ? Math.round((n / b) * 100) / 100 : null;
    const lb = median(base.map(agentLatency).filter(Number.isFinite));
    const ln = median(now.map(agentLatency).filter(Number.isFinite));
    if (lb && ln) {
      const adj = Math.round(n * (lb / ln));
      const ar = Math.round((adj / b) * 100) / 100;
      add('执行秒数（中位，按子 agent 每轮延迟校正）', `${n}s × ${lb.toFixed(1)}/${ln.toFixed(1)} = ${adj}s / ${b}s = ${ar}（未校正 ${ratio}）`, `≤${s.execSecondsRatioMax}`, ar <= s.execSecondsRatioMax);
    } else add('执行秒数（中位）', `${n}s / ${b}s = ${ratio}`, `≤${s.execSecondsRatioMax}`, ratio != null && ratio <= s.execSecondsRatioMax);
  }
  return rows;
}

export function compare(newDir, opts = {}) {
  const t = readJson(opts.targets || path.join(BENCH, 'targets.json'));
  const baseDir = path.resolve(BENCH, t.base);
  const mcpMap = readJson(path.join(baseDir, 'mcp.json')) || {};
  const base = loadRuns(baseDir, mcpMap);
  const now = loadRuns(newDir);
  const full = [...new Set([...base, ...now].flatMap(r => r.main.mcp || []))].sort();
  const ids = [...new Set(now.map(r => r.scenario.id))].filter(id => !opts.only || opts.only.includes(id)).sort();
  const rows = [];
  for (const id of ids) {
    rows.push(...judgeScenario(id, base.filter(r => r.scenario.id === id), now.filter(r => r.scenario.id === id), t, t.mcpCost, full));
  }
  return { rows, ok: rows.length > 0 && rows.every(r => r.ok) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dir = args.find(a => !a.startsWith('--'));
  if (!dir) { console.error('用法: node bench/compare.mjs <新结果目录> [--only S2,S4]'); process.exit(2); }
  const oi = args.indexOf('--only');
  const only = oi >= 0 ? args[oi + 1].split(',') : null;
  const ti = args.indexOf('--targets');
  const { rows, ok } = compare(path.resolve(dir), { only, targets: ti >= 0 ? args[ti + 1] : undefined });
  console.log('| 场景 | 指标 | 实测 | 达标线 | 判定 |');
  console.log('| --- | --- | --- | --- | --- |');
  for (const r of rows) console.log(`| ${r.id} | ${r.item} | ${r.actual} | ${r.limit} | ${r.ok ? '✅' : '❌'} |`);
  console.log(`COMPARE=${ok ? 'pass' : 'fail'}`);
  process.exit(ok ? 0 : 1);
}
