#!/usr/bin/env node
// 汇总基准结果：node bench/report.mjs [结果目录，缺省 bench/results]
// 按场景分组，输出 Markdown：总表（每次一行）、判定表（场景 × 各项）、最后一行列出不达标项。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BENCH_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ITEMS = ['T1', 'T2', 'T3', 'T4', 'T5', 'E2', 'E3', 'Q1', 'Q2', 'L'];
const MARK = { pass: '✅', fail: '❌', null: '❓' };

export function loadResults(dir) {
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort(); } catch { return []; }
  const out = [];
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (j && j.scenario && j.verdict) out.push({ ...j, _file: f });
    } catch {}
  }
  return out;
}

const sceneKey = id => {
  const m = String(id).match(/^([A-Za-z]*)(\d+)/);
  return m ? [m[1], Number(m[2])] : [String(id), 0];
};
const byScene = (a, b) => {
  const [pa, na] = sceneKey(a), [pb, nb] = sceneKey(b);
  return pa === pb ? na - nb : pa < pb ? -1 : 1;
};

export const runPassed = r => !Object.values(r.verdict).some(v => v && v.result === 'fail');

export function itemResult(runs, item) {
  const vs = runs.map(r => (r.verdict[item] ? r.verdict[item].result : null));
  if (vs.some(v => v === 'fail')) return 'fail';
  if (vs.some(v => v === 'pass')) return 'pass';
  return null;
}

export function aggregate(results, standard = {}) {
  const repeat = Number.isFinite(standard.repeat) ? standard.repeat : 1;
  const groups = new Map();
  for (const r of results) {
    const id = r.scenario.id;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(r);
  }
  return [...groups.keys()].sort(byScene).map(id => {
    const runs = groups.get(id).sort((a, b) => (a.scenario.run - b.scenario.run) || String(a.collectedAt).localeCompare(String(b.collectedAt)));
    const items = Object.fromEntries(ITEMS.map(k => [k, itemResult(runs, k)]));
    const passedRuns = runs.filter(runPassed).length;
    const everyRun = passedRuns < runs.length ? 'fail' : runs.length >= repeat ? 'pass' : null;
    return { id, name: runs[0].scenario.name || '', runs, items, passedRuns, repeat, everyRun };
  });
}

const k = n => (n == null ? '-' : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
const cell = s => String(s ?? '-').replace(/\|/g, '\\|');

export function render(groups) {
  const lines = [];
  lines.push('# cc-code 基准结果', '');
  if (!groups.length) {
    lines.push('没有结果文件。', '', '不达标：无结果');
    return lines.join('\n');
  }
  lines.push('## 总表', '');
  lines.push('| 场景 | 次 | 轮数 规划/执行 | token | 首轮 | 子 agent 首轮最大 | 工作流返回 | 耗时 总/执行 | 结果 | 阶段 | 隐藏验收 | 本次达标 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const g of groups) for (const r of g.runs) {
    const rep = r.outcome && r.outcome.report;
    const h = r.hidden ? (r.hidden.error ? '出错' : `${r.hidden.passed}/${r.hidden.total}`) : '-';
    lines.push(`| ${cell(`${g.id} ${g.name}`)} | ${r.scenario.run} | ${r.main.turns}（${r.main.plan.turns}/${r.main.exec.turns}） | ${k(r.main.tokens)} | ${k(r.main.firstTurnContext)} | ${k(r.subagents && r.subagents.firstTurn.max)} | ${r.workflow.returnMaxChars ?? '-'} | ${r.time.totalSeconds ?? '-'}s / ${r.time.execSeconds ?? '-'}s | ${cell(rep ? rep.result : '-')} | ${cell(r.outcome.stage)} | ${h} | ${runPassed(r) ? '✅' : '❌'} |`);
  }
  lines.push('', '## 判定表', '');
  lines.push(`| 场景 | ${ITEMS.join(' | ')} | 每次都达标 |`);
  lines.push(`| --- | ${ITEMS.map(() => '---').join(' | ')} | --- |`);
  for (const g of groups) {
    const every = `${MARK[String(g.everyRun)]} ${g.passedRuns}/${Math.max(g.repeat, g.runs.length)}`;
    lines.push(`| ${g.id} | ${ITEMS.map(i => MARK[String(g.items[i])]).join(' | ')} | ${every} |`);
  }
  lines.push('');
  lines.push('图例：✅ 每次都通过；❌ 至少一次不通过；❓ 无数据或不适用。「每次都达标」= 达标次数 / 要求次数（standard.repeat），次数不够记 ❓。');
  lines.push('');
  const bad = [];
  for (const g of groups) {
    const items = ITEMS.filter(i => g.items[i] === 'fail');
    if (g.everyRun === null && !items.length) items.push(`次数不够 ${g.runs.length}/${g.repeat}`);
    if (items.length) bad.push(`${g.id} ${items.join('、')}`);
  }
  lines.push(`不达标：${bad.length ? bad.join('；') : '无'}`);
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const dir = path.resolve(process.argv[2] || path.join(BENCH_DIR, 'results'));
  const results = loadResults(dir);
  let standard = null;
  try { standard = JSON.parse(fs.readFileSync(path.join(BENCH_DIR, 'standard.json'), 'utf8')); } catch {}
  if (!standard) standard = (results.length && results[results.length - 1].standard) || {};
  console.log(render(aggregate(results, standard)));
}
