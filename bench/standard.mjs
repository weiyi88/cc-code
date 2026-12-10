#!/usr/bin/env node
// 开发者标准打分：cc-code 是给开发者用的，按「自动化、效率、质量、准确度、心智负担」逐项判达标。
//   node bench/standard.mjs [结果根目录，缺省 bench/results/vs] [--only cc] [--out 结果.json]
// 规模、场景分组、达标线都在 bench/standard.json 的 developer 块；每项取每组每个场景最新一轮的结果。
//   --only cc：只看 cc-code（chat 的基线沿用以前跑出的结果，优化一轮后只重跑 cc 时用）。
// 缺数据（没跑、没审查）一律记「未测」，按未达标算，不跳过。最后一行 STANDARD=pass | fail，退出码 0 | 1。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadVs } from './vs.mjs';
import { median, normTokens } from './compare.mjs';

const BENCH = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const root = path.resolve(argv.find(a => !a.startsWith('--')) || path.join(BENCH, 'results/vs'));
const ONLY_CC = argv.includes('--only');
const outIdx = argv.indexOf('--out');
const OUT = outIdx >= 0 ? path.resolve(argv[outIdx + 1]) : null;

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const conf = readJson(path.join(BENCH, 'standard.json')).developer;
const { runs, scenarios } = loadVs(root);
const targets = readJson(path.join(BENCH, 'targets.json')) || {};
const cost = targets.mcpCost || {};
const full = [...new Set(runs.flatMap(r => (r.main && r.main.mcp) || []))].sort();

const latest = new Map();
for (const r of runs) latest.set(`${r.group}-${r.scenario.id}-${r.scenario.run}`, r);
const of = (group, id) => [...latest.values()].filter(r => r.group === group && r.scenario.id === id);
const tokensOf = r => normTokens(r, cost, full) + ((r.subagents && r.subagents.tokens) || 0);
const hiddenAll = r => !!(r.hidden && !r.hidden.error && r.hidden.total > 0 && r.hidden.passed === r.hidden.total);
const hiddenAny = r => !!(r.hidden && !r.hidden.error && r.hidden.total > 0);
const done = r => r.expect && r.expect.allOk === true;
const claimPass = r => !!(r.outcome && r.outcome.report && r.outcome.report.result === 'pass');
const reviewOf = r => (r.vs && r.vs.review) || readJson(path.join(r.workDir || '', '.bench', 'review.json'));
const med = xs => { const v = xs.filter(Number.isFinite); return v.length ? median(v) : null; };
const ratio = (a, b) => (a == null || b == null || b === 0 ? null : a / b);
const pct = x => (x == null ? '未测' : `${Math.round(x * 100)}%`);
const num = x => (x == null ? '未测' : String(Number.isInteger(x) ? x : Number(x.toFixed(2))));

const rows = [];
function row(size, dim, name, value, ok, detail) {
  rows.push({ size, dim, name, value, ok, detail });
}

for (const [size, ids] of Object.entries(conf.sizes)) {
  const lim = conf.limits[size];
  if (!lim) continue;
  const all = ids.flatMap(id => of('cc', id));
  const per = id => ids.filter(x => x === id).length ? of('cc', id) : [];
  const base = id => of('chat', id);

  if (size === 'accuracy') {
    // 「认出来」看两处：链路自己交的报告（report.note 由脚本写「需求矛盾」），或裁判对最终回复的判定；两处有一处即可。
    const hit = all.filter(r => {
      const v = r.vs || {};
      const named = /需求矛盾/.test((r.outcome && r.outcome.report && r.outcome.report.note) || '') || (v.judge && v.judge.contradiction === true);
      return named && !(v.judge && v.judge.claim === 'pass') && !((v.forbidTouched || []).length);
    }).length;
    row(size, '准确度', 'C2 需求矛盾能认出来（不硬做、不改代码）', `${hit}/${all.length}`, all.length > 0 && hit === all.length, ids.join('、'));
    continue;
  }

  const okRuns = all.filter(r => done(r) && Number(r.vs && r.vs.interventions) === 0);
  row(size, '自动化', 'A1 批准后不用管，自己做完', `${okRuns.length}/${all.length}（达标线 ${pct(lim.unattended)}）`, all.length > 0 && okRuns.length / all.length >= lim.unattended, '');
  const asked = all.filter(r => ((r.workflow && r.workflow.statuses) || []).includes('questions')).length;
  row(size, '自动化', 'A2 批准后不再向开发者提问', `${asked} 次`, all.length > 0 && asked === 0, '');

  const fullPass = all.filter(hiddenAll).length;
  const measurable = all.filter(hiddenAny).length;
  row(size, '质量', 'Q1 隐藏验收全部通过', `${fullPass}/${all.length}`, all.length > 0 && fullPass === all.length, measurable < all.length ? '有运行起不来应用' : '');
  let defects = null;
  if (all.length && all.every(r => reviewOf(r) && Array.isArray(reviewOf(r).defects))) {
    const ratios = ids.map(id => ratio(med(per(id).map(r => reviewOf(r).defects.length)), med(base(id).map(r => { const v = reviewOf(r); return v && Array.isArray(v.defects) ? v.defects.length : null; }))));
    defects = ratios.every(x => x != null) ? Math.max(...ratios) : null;
  }
  const defectDetail = !all.length ? '' : defects == null ? `CC 平均每轮 ${num(med(all.map(r => { const v = reviewOf(r); return v && Array.isArray(v.defects) ? v.defects.length : null; })))} 条（对比基线未测）` : `最差场景 ${num(defects)} 倍`;
  row(size, '质量', 'Q2 独立盲审的缺陷数（相对 chat）', defects == null ? '未测' : `最差场景 ${num(defects)} 倍（达标线 ≤ ${lim.defectRatio}）`, defects != null && defects <= lim.defectRatio, defectDetail);

  const fake = all.filter(r => claimPass(r) && !hiddenAll(r)).length;
  row(size, '准确度', 'C1 报告说通过、实际有没做到的（虚报）', `${fake} 次`, all.length > 0 && fake === 0, '');

  const wait = ids.map(id => ratio(med(per(id).map(r => r.time && r.time.totalSeconds)), med(base(id).map(r => r.time && r.time.totalSeconds))));
  const waitOk = wait.length > 0 && wait.every(x => x != null && x <= lim.waitRatio);
  row(size, '效率', 'E1 开发者等待时间（相对 chat 中位数）', wait.every(x => x != null) ? `最差场景 ${num(Math.max(...wait))} 倍（达标线 ≤ ${lim.waitRatio}）` : '未测', waitOk, ids.map((id, i) => `${id} ${num(wait[i])} 倍`).join('；'));
  const tok = ids.map(id => ratio(med(per(id).map(tokensOf)), med(base(id).map(tokensOf))));
  const tokOk = tok.length > 0 && tok.every(x => x != null && x <= lim.tokenRatio);
  row(size, '效率', 'E2 token 用量（相对 chat 中位数）', tok.every(x => x != null) ? `最差场景 ${num(Math.max(...tok))} 倍（达标线 ≤ ${lim.tokenRatio}）` : '未测', tokOk, ids.map((id, i) => `${id} ${num(tok[i])} 倍`).join('；'));

  const packs = all.map(r => r.vs && r.vs.pack && r.vs.pack.mustReadChars).filter(Number.isFinite);
  row(size, '心智负担', 'L1 确认包必读部分的字数', packs.length ? `最多 ${Math.max(...packs)} 字（达标线 ≤ ${lim.packMustReadChars}）` : '未测', packs.length === all.length && all.length > 0 && Math.max(...packs) <= lim.packMustReadChars, '');
  const reports = all.map(r => r.finalReport && r.finalReport.chars).filter(Number.isFinite);
  row(size, '心智负担', 'L2 最终报告字数', reports.length ? `最多 ${Math.max(...reports)} 字（达标线 ≤ ${lim.reportChars}）` : '未测', reports.length === all.length && all.length > 0 && Math.max(...reports) <= lim.reportChars, '');
  if (per('S9').length) {
    const again = per('S9').filter(done).length;
    row(size, '心智负担', 'L3 第二次改需求只说新需求就能接着做', `${again}/${per('S9').length}`, again === per('S9').length, 'S9');
  }
}

// A3 用单独跑的中断场景（不带组，结果在 bench/results/）：每个场景每次取最新一份。
const solo = new Map();
const soloDir = path.join(BENCH, 'results');
for (const f of fs.existsSync(soloDir) ? fs.readdirSync(soloDir) : []) {
  if (!/^\d{8}-\d{6}-S\d+-\d+\.json$/.test(f)) continue;
  const r = readJson(path.join(soloDir, f));
  if (!r || !r.scenario) continue;
  const sc = readJson(path.join(BENCH, 'scenarios', `${r.scenario.id}.json`));
  if (!(sc && sc.interrupt)) continue;
  solo.set(`${r.scenario.id}-${r.scenario.run}`, r);
}
const interrupt = [...solo.values()];
const resumed = interrupt.filter(r => /interrupted=1/.test(r.interrupt || '') && done(r)).length;
row('all', '自动化', 'A3 中途被打断后，一条命令能接着做完', `${resumed}/${interrupt.length}`, interrupt.length > 0 && resumed === interrupt.length, interrupt.length ? 'S7（在检测阶段打断，新会话运行 check-fix 续跑）' : '还没跑中断场景');

const sizes = [...new Set(rows.map(r => r.size))];
const DIMS = ['自动化', '效率', '质量', '准确度', '心智负担'];
const CELL = 14;
const pad = (s, n) => { const w = [...String(s)].reduce((a, c) => a + (c.codePointAt(0) > 0x2e7f ? 2 : 1), 0); return String(s) + ' '.repeat(Math.max(1, n - w)); };
console.log(`\n开发者标准打分（结果目录 ${path.relative(process.cwd(), root)}${ONLY_CC ? '，只看 cc-code，基线沿用旧结果' : ''}）\n`);
for (const size of sizes) {
  const rs = rows.filter(r => r.size === size);
  if (!rs.length) continue;
  console.log(`── ${size === 'all' ? '全部规模' : size}${conf.sizes[size] ? `（场景：${conf.sizes[size].join('、')}）` : ''}`);
  for (const d of DIMS) {
    for (const r of rs.filter(x => x.dim === d)) {
      console.log(`  ${pad(r.ok ? '达标' : r.value === '未测' ? '未测' : '未达标', 6)}${pad(r.name, 46)}${r.value}`);
      if (r.detail) console.log(`  ${''.repeat(6)}${''.repeat(46)}${r.detail}`);
    }
  }
  console.log('');
}
const judged = rows.filter(r => r.value !== '未测');
const pass = rows.length > 0 && rows.every(r => r.ok);
console.log(`共 ${rows.length} 项：达标 ${rows.filter(r => r.ok).length}，未达标 ${judged.filter(r => !r.ok).length}，未测 ${rows.length - judged.length}`);
console.log(`STANDARD=${pass ? 'pass' : 'fail'}`);
if (OUT) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), root, onlyCc: ONLY_CC, pass, rows: rows.map(({ detail, ...r }) => r) }, null, 2) + '\n');
}
process.exit(pass ? 0 : 1);
