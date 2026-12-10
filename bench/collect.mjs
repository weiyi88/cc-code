#!/usr/bin/env node
// 基准统计：node bench/collect.mjs <工作目录> <场景 json>
// 读会话记录（优先 ~/.claude/projects，退回 .bench/s*.jsonl）、子 agent 记录、.cc-code/.runtime 结果，
// 写 bench/results/<YYYYMMDD-HHMMSS>-<场景号>-<次>.json 并打印一行摘要。
// 环境变量：BENCH_CLAUDE_HOME 覆盖 ~/.claude；BENCH_RESULTS_DIR 覆盖结果目录。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BENCH_DIR = path.dirname(fileURLToPath(import.meta.url));
export const EXEC_SKILLS = ['agent-mvp', 'agent-feature', 'agent-uiux', 'check-fix'];

export function encodeProjectDir(abs) {
  return abs.replace(/[/.]/g, '-');
}

function projectDirCandidates(claudeHome, workDir) {
  const abs = path.resolve(workDir);
  let real = abs;
  try { real = fs.realpathSync(abs); } catch {}
  const names = new Set();
  for (const p of [abs, real]) {
    names.add(encodeProjectDir(p));
    names.add(p.replace(/[^a-zA-Z0-9]/g, '-'));
  }
  return [...names].map(n => path.join(claudeHome, 'projects', n));
}

export function parseJsonl(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const s = line.trim();
    if (!s || s[0] !== '{') continue;
    try { out.push(JSON.parse(s)); } catch {}
  }
  return out;
}

const readJsonl = f => { try { return parseJsonl(fs.readFileSync(f, 'utf8')); } catch { return []; } };
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const readText = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const tsOf = r => {
  const t = r && r.timestamp ? Date.parse(r.timestamp) : NaN;
  return Number.isFinite(t) ? t : null;
};

export function contentBlocks(message) {
  const c = message && message.content;
  if (typeof c === 'string') return [{ type: 'text', text: c }];
  return Array.isArray(c) ? c : [];
}

export function contentText(message) {
  return contentBlocks(message).map(b => {
    if (typeof b === 'string') return b;
    if (b.type === 'text') return b.text || '';
    if (b.type === 'tool_result') return typeof b.content === 'string' ? b.content : contentBlocks({ content: b.content }).map(x => x.text || '').join('');
    return '';
  }).join('\n');
}

// 会话记录（~/.claude/projects/...）与 stream-json 都归一成事件：{ type, id, usage, blocks, ts, text }
export function normalizeRecords(records, source) {
  const events = [];
  for (const r of records) {
    if (!r || typeof r !== 'object') continue;
    if (source === 'claude' && r.isSidechain === true) continue;
    if (source === 'stream' && r.parent_tool_use_id) continue;
    const ts = tsOf(r);
    if (r.type === 'assistant' && r.message) {
      events.push({ type: 'assistant', id: r.message.id || r.uuid || null, usage: r.message.usage || null, blocks: contentBlocks(r.message), ts });
    } else if (r.type === 'user' && r.message) {
      events.push({ type: 'user', blocks: contentBlocks(r.message), text: contentText(r.message), ts });
    } else if (r.type === 'result') {
      events.push({ type: 'result', text: typeof r.result === 'string' ? r.result : '', ts });
    } else if (ts != null) {
      events.push({ type: 'other', ts });
    }
  }
  return events;
}

const n0 = v => (Number.isFinite(v) ? v : 0);
export const contextOf = u => (u ? n0(u.input_tokens) + n0(u.cache_read_input_tokens) + n0(u.cache_creation_input_tokens) : 0);
export const tokensOf = u => (u ? contextOf(u) + n0(u.output_tokens) : 0);

// assistant 消息按 message.id 去重：同一轮拆成多条记录时合并内容块，usage 逐项取最大
export function dedupeTurns(events) {
  const map = new Map();
  const turns = [];
  let anon = 0;
  for (const e of events) {
    if (e.type !== 'assistant') continue;
    const id = e.id || `anon-${anon++}`;
    let t = map.get(id);
    if (!t) {
      t = { id, usage: null, blocks: [], ts: e.ts, blockIds: new Set() };
      map.set(id, t);
      turns.push(t);
    }
    if (t.ts == null) t.ts = e.ts;
    for (const b of e.blocks) {
      const key = b && b.id ? b.id : null;
      if (key && t.blockIds.has(key)) continue;
      if (key) t.blockIds.add(key);
      t.blocks.push(b);
    }
    if (e.usage) {
      if (!t.usage) t.usage = { ...e.usage };
      else for (const k of ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens']) {
        t.usage[k] = Math.max(n0(t.usage[k]), n0(e.usage[k]));
      }
    }
  }
  return turns.map(({ blockIds, ...t }) => t);
}

export function isExecSkillCall(block) {
  if (!block || block.type !== 'tool_use' || block.name !== 'Skill') return false;
  const s = String((block.input && (block.input.skill || block.input.command)) || '').replace(/^\//, '');
  return EXEC_SKILLS.some(k => s === `cc-code:${k}` || s === k);
}

export function isExecStart(block) {
  if (isExecSkillCall(block)) return true;
  if (!block || block.type !== 'tool_use') return false;
  const input = block.input || {};
  if (block.name === 'Workflow') return /chain\.workflow\.js/.test(String(input.scriptPath || ''));
  if (block.name === 'Bash') return /state\.mjs["']?\s+submit\b/.test(String(input.command || ''));
  return false;
}

export function splitTurns(turns) {
  const idx = turns.findIndex(t => t.blocks.some(isExecStart));
  const at = idx < 0 ? 0 : idx;
  const plan = turns.slice(0, at);
  const exec = turns.slice(at);
  const sum = ts => ts.reduce((a, t) => a + tokensOf(t.usage), 0);
  return {
    splitIndex: idx < 0 ? null : idx,
    plan: { turns: plan.length, tokens: sum(plan) },
    exec: { turns: exec.length, tokens: sum(exec) },
  };
}

export function mainStats(events) {
  const turns = dedupeTurns(events);
  const split = splitTurns(turns);
  return {
    turns: turns.length,
    tokens: turns.reduce((a, t) => a + tokensOf(t.usage), 0),
    firstTurnContext: turns.length ? contextOf(turns[0].usage) : null,
    plan: split.plan,
    exec: split.exec,
    splitAtTurn: split.splitIndex == null ? null : split.splitIndex + 1,
    _turns: turns,
    _split: split,
  };
}

export function execSeconds(events, turns, split) {
  const withTs = events.filter(e => e.ts != null);
  if (!withTs.length) return null;
  let start;
  if (split.splitIndex == null) start = withTs[0].ts;
  else {
    const t = turns[split.splitIndex];
    start = t && t.ts != null ? t.ts : null;
  }
  if (start == null) return null;
  const end = Math.max(...withTs.map(e => e.ts));
  return Math.max(0, Math.round((end - start) / 1000));
}

const tag = (s, name) => {
  const m = String(s).match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1] : null;
};

export function parseNotifications(text) {
  const out = [];
  const re = /<task-notification>([\s\S]*?)<\/task-notification>/g;
  let m;
  while ((m = re.exec(String(text)))) {
    const body = m[1];
    out.push({
      taskId: tag(body, 'task-id'),
      toolUseId: tag(body, 'tool-use-id'),
      status: tag(body, 'status'),
      summary: tag(body, 'summary') || '',
      result: tag(body, 'result'),
    });
  }
  return out;
}

export function statusOfResult(result) {
  if (result == null) return null;
  try {
    const j = JSON.parse(result);
    if (j && typeof j.status === 'string') return j.status;
  } catch {}
  const m = String(result).match(/"status"\s*:\s*"([^"]+)"/);
  return m ? m[1] : null;
}

export function workflowStats(events, turns) {
  const wfIds = new Set();
  let calls = 0;
  for (const t of turns) for (const b of t.blocks) {
    if (b && b.type === 'tool_use' && b.name === 'Workflow') { calls++; if (b.id) wfIds.add(b.id); }
  }
  const seen = new Set();
  const returns = [];
  for (const e of events) {
    if (e.type !== 'user') continue;
    for (const n of parseNotifications(e.text)) {
      const isWf = (n.toolUseId && wfIds.has(n.toolUseId)) || /workflow/i.test(n.summary);
      if (!isWf || n.result == null) continue;
      const key = n.taskId || n.toolUseId || n.result;
      if (seen.has(key)) continue;
      seen.add(key);
      returns.push({ chars: [...n.result].length, status: statusOfResult(n.result), state: n.status });
    }
  }
  return {
    calls,
    returns: returns.length,
    returnMaxChars: returns.length ? Math.max(...returns.map(r => r.chars)) : null,
    statuses: returns.map(r => r.status).filter(s => s != null),
  };
}

export function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function subagentStats(agents) {
  const firsts = agents.filter(a => a.firstContext != null);
  const byType = {};
  for (const a of firsts) (byType[a.agentType] ||= []).push(a.firstContext);
  const pack = xs => ({ count: xs.length, max: xs.length ? Math.max(...xs) : null, median: median(xs) });
  return {
    count: agents.length,
    tokens: agents.reduce((a, x) => a + (x.tokens || 0), 0),
    firstTurn: pack(firsts.map(a => a.firstContext)),
    byType: Object.fromEntries(Object.entries(byType).sort().map(([k, v]) => [k, pack(v)])),
  };
}

const isDevType = t => /(^|:)dev$/.test(String(t || ''));

export function peakOverlap(intervals) {
  const pts = [];
  for (const [s, e] of intervals) { pts.push([s, 1]); pts.push([e, -1]); }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0, peak = 0;
  for (const [, d] of pts) { cur += d; peak = Math.max(peak, cur); }
  return peak;
}

export function devConcurrency(agents, journals) {
  const devs = agents.filter(a => isDevType(a.agentType));
  const phaseDevs = devs.filter(a => /^开发/.test(a.description || ''));
  const pick = phaseDevs.length ? phaseDevs : devs;
  const note = phaseDevs.length || !devs.length ? null : 'dev 子 agent 没有「开发:」标签，按全部 dev 子 agent 计';
  const timed = pick.filter(a => a.start != null && a.end != null);
  if (timed.length && timed.length === pick.length) {
    return { devPeak: peakOverlap(timed.map(a => [a.start, a.end])), devAgents: pick.length, source: 'timestamps', note };
  }
  const ids = new Set(pick.map(a => a.agentId));
  if (ids.size && journals.length) {
    let peak = 0;
    for (const evs of journals) {
      let cur = 0;
      for (const e of evs) {
        if (!ids.has(e.agentId)) continue;
        if (e.type === 'started') cur++;
        else if (e.type === 'result') cur = Math.max(0, cur - 1);
        peak = Math.max(peak, cur);
      }
    }
    return { devPeak: peak, devAgents: pick.length, source: 'journal', note };
  }
  return { devPeak: null, devAgents: pick.length, source: null, note: pick.length ? 'dev 子 agent 记录缺少时间戳且没有 journal' : '没有找到 dev 子 agent 记录' };
}

function walk(dir, out = []) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

export function loadSubagents(sessionDirs) {
  const agents = [];
  const journals = [];
  for (const d of sessionDirs) {
    for (const f of walk(path.join(d, 'subagents'))) {
      const base = path.basename(f);
      if (base === 'journal.jsonl') { journals.push(readJsonl(f)); continue; }
      const m = base.match(/^agent-(.+)\.jsonl$/);
      if (!m) continue;
      const recs = readJsonl(f);
      const meta = readJson(f.replace(/\.jsonl$/, '.meta.json')) || {};
      const first = recs.find(r => r.type === 'assistant' && r.message && r.message.usage);
      const u = recs.find(r => r.type === 'user' && r.message);
      const uc = u ? u.message.content : '';
      const prompt = typeof uc === 'string' ? uc : Array.isArray(uc) ? uc.filter(b => b && b.type === 'text').map(b => b.text).join('\n') : '';
      const tss = recs.map(tsOf).filter(t => t != null);
      const usage = new Map();
      for (const r of recs) if (r.type === 'assistant' && r.message && r.message.usage) usage.set(r.message.id || usage.size, r.message.usage);
      agents.push({
        agentId: m[1],
        agentType: meta.agentType || 'unknown',
        description: meta.description || '',
        firstContext: first ? contextOf(first.message.usage) : null,
        prompt: prompt.slice(0, 1500),
        tokens: [...usage.values()].reduce((a, u) => a + tokensOf(u), 0),
        start: tss.length ? Math.min(...tss) : null,
        end: tss.length ? Math.max(...tss) : null,
      });
    }
  }
  const labels = new Map();
  for (const j of journals) for (const e of j) if (e.type === 'started' && e.agentId && e.label) labels.set(e.agentId, e.label);
  for (const a of agents) if (!a.description && labels.has(a.agentId)) a.description = labels.get(a.agentId);
  return { agents, journals };
}

export function reportQuality(text) {
  if (text == null || !String(text).trim()) return { chars: 0, cjkRatio: null, lang: null };
  const s = String(text);
  const cjk = (s.match(/\p{Script=Han}/gu) || []).length;
  const letters = (s.match(/\p{L}/gu) || []).length;
  const ratio = letters ? cjk / letters : 0;
  return { chars: [...s].length, cjkRatio: Math.round(ratio * 1000) / 1000, lang: ratio >= 0.3 ? 'zh' : 'other' };
}

export function finalReportText(lastStreamRecords, mainEvents) {
  const results = (lastStreamRecords || []).filter(r => r && r.type === 'result' && typeof r.result === 'string');
  if (results.length) return { source: 'result', text: results[results.length - 1].result };
  for (let i = mainEvents.length - 1; i >= 0; i--) {
    const e = mainEvents[i];
    if (e.type !== 'assistant') continue;
    const t = e.blocks.filter(b => b && b.type === 'text' && b.text).map(b => b.text).join('\n');
    if (t.trim()) return { source: 'assistant', text: t };
  }
  return { source: null, text: null };
}

export function checkExpect(expect, ctx) {
  const checks = [];
  const e = expect || {};
  const rep = ctx.report || null;
  if (e.result !== undefined) checks.push({ key: 'result', expected: e.result, actual: rep ? rep.result ?? null : null });
  if (e.stage !== undefined) checks.push({ key: 'stage', expected: e.stage, actual: ctx.stage ?? null });
  if (Array.isArray(e.stageIn)) checks.push({ key: 'stageIn', expected: e.stageIn, actual: ctx.stage ?? null, ok: e.stageIn.includes(ctx.stage) });
  if (e.redgreen !== undefined) checks.push({ key: 'redgreen', expected: e.redgreen, actual: rep && rep.redgreen ? rep.redgreen.status ?? null : null });
  if (e.branch !== undefined) {
    const st = ctx.statuses || [];
    checks.push({ key: 'branch', expected: e.branch, actual: st, ok: st.includes(e.branch) });
  }
  if (Array.isArray(e.unchanged)) {
    for (const f of e.unchanged) {
      const r = ctx.unchanged ? ctx.unchanged(f) : null;
      checks.push({ key: `unchanged:${f}`, expected: true, actual: r, ok: r === true });
    }
  }
  if (e.premise !== undefined) {
    const n = ctx.premiseAgents ?? null;
    checks.push({ key: 'premise', expected: e.premise, actual: n, ok: e.premise ? n > 0 : n === 0 });
  }
  if (e.restored && Array.isArray(e.restored.files)) {
    for (const f of e.restored.files) {
      const r = ctx.unchanged ? ctx.unchanged(f, e.restored.ref) : null;
      checks.push({ key: `restored:${f}`, expected: true, actual: r, ok: r === true });
    }
  }
  for (const c of checks) if (c.ok === undefined) c.ok = c.actual === c.expected;
  return { checks, allOk: checks.length ? checks.every(c => c.ok) : null };
}

const leq = (actual, limit) => {
  if (actual == null || limit == null) return { result: null, actual: actual ?? null, limit: limit ?? null };
  return { result: actual <= limit ? 'pass' : 'fail', actual, limit };
};

export function judge(m, standard, scenario) {
  const lim = scenario.limits || {};
  const exp = scenario.expect || {};
  const v = {};
  v.T1 = leq(m.main.firstTurnContext, standard.firstTurnMax);
  v.T2 = leq(m.subagents.firstTurn.max, standard.subagentFirstTurnMax);
  v.T3 = leq(m.main.tokens, lim.tokens);
  v.T4 = leq(m.workflow.returnMaxChars, standard.workflowReturnMaxChars);
  const fr = m.finalReport;
  const wantLang = standard.reportLang || 'zh';
  v.T5 = {
    result: fr.chars > 0 && fr.lang === wantLang && fr.chars <= standard.reportMaxChars ? 'pass' : 'fail',
    actual: { chars: fr.chars, lang: fr.lang },
    limit: { chars: standard.reportMaxChars, lang: wantLang },
  };
  v.E2 = leq(m.main.exec.turns, lim.execTurns);
  v.E3 = lim.planTurns === 0 ? { result: null, actual: m.main.plan.turns, limit: 0 } : leq(m.main.plan.turns, lim.planTurns);
  if (exp.result === undefined) v.Q1 = { result: null, actual: m.outcome.report ? m.outcome.report.result ?? null : null, limit: null };
  else {
    const a = m.outcome.report ? m.outcome.report.result ?? null : null;
    v.Q1 = { result: a === exp.result ? 'pass' : 'fail', actual: a, limit: exp.result };
  }
  const h = m.hidden;
  if (!h) v.Q2 = { result: null, actual: null, limit: standard.hiddenPassMin };
  else if (h.error || !h.total) v.Q2 = { result: 'fail', actual: h.error || '0 条', limit: standard.hiddenPassMin };
  else {
    const rate = h.passed / h.total;
    v.Q2 = { result: rate >= standard.hiddenPassMin ? 'pass' : 'fail', actual: Math.round(rate * 1000) / 1000, limit: standard.hiddenPassMin };
  }
  const ok = m.expect.allOk;
  v.L = { result: ok == null ? null : ok ? 'pass' : 'fail', actual: m.expect.checks.filter(c => !c.ok).map(c => c.key), limit: null };
  return v;
}

function git(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '').trim() };
}

const VS_SKIP = /^(\.cc-code\/|\.playwright-mcp\/|node_modules\/|\.bench\/|\.claude\/|\.codegraph\/|test-results\/|playwright-report\/)|(^|\/)package-lock\.json$/;

export function gitChanges(workDir, base) {
  const out = { modified: [], added: [], deleted: [] };
  if (!base) return out;
  for (const l of git(workDir, ['-c', 'core.quotePath=false', 'diff', '--name-status', '--no-renames', base]).out.split('\n').filter(Boolean)) {
    const [st, f] = l.split('\t');
    if (!f || VS_SKIP.test(f)) continue;
    if (st === 'D') out.deleted.push(f);
    else if (st === 'A') out.added.push(f);
    else out.modified.push(f);
  }
  for (const f of git(workDir, ['-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard']).out.split('\n').filter(Boolean)) {
    if (!VS_SKIP.test(f) && !out.added.includes(f)) out.added.push(f);
  }
  return out;
}

// 确认包的阅读量：取最新一份确认包；「必读」= 「需求明细」之前的全部文字（逻辑图、对比表、待确认），需求明细是可展开的附件。
export function packStats(workDir) {
  const dir = path.join(workDir, '.cc-code', 'plans');
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => /-plan-/.test(f)).map(f => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs })); } catch { return null; }
  if (!files.length) return null;
  const f = files.sort((a, b) => b.m - a.m)[0].f;
  const text = fs.readFileSync(path.join(dir, f), 'utf8');
  const at = text.search(/^## 四、需求明细/m);
  return { file: f, chars: [...text].length, mustReadChars: at > 0 ? [...text.slice(0, at)].length : [...text].length };
}

export function vsStats(workDir, base, meta, forbid) {
  const changes = gitChanges(workDir, base);
  const touched = new Set([...changes.modified, ...changes.deleted]);
  const num = f => { const t = readText(path.join(meta, f)); return t != null && /^\s*\d+\s*$/.test(t) ? parseInt(t, 10) : 0; };
  let comments = null;
  if (base) {
    const r = spawnSync('node', [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'comments.mjs'), '--root', workDir, '--base', base], { cwd: workDir, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const lines = String(r.stdout || '').split('\n').filter(l => /^COMMENT /.test(l) && !VS_SKIP.test(l.slice(8)));
    comments = /COMMENTS=/.test(r.stdout || '') ? lines.length : null;
  }
  const commits = base ? parseInt(git(workDir, ['rev-list', '--count', `${base}..HEAD`]).out || '0', 10) : null;
  return {
    interventions: num('interventions.txt'),
    changes,
    forbidTouched: forbid.filter(f => touched.has(f)),
    comments,
    commits,
    judge: readJson(path.join(meta, 'judge.json')),
    pack: packStats(workDir),
    review: readJson(path.join(meta, 'review.json')),
  };
}

export function setupCommit(workDir) {
  const log = git(workDir, ['log', '--format=%H%x09%s']);
  if (log.code !== 0 || !log.out) return null;
  const rows = log.out.split('\n').map(l => l.split('\t'));
  const setup = rows.find(r => r[1] === 'setup');
  return setup ? setup[0] : rows[rows.length - 1][0];
}

export function fileUnchanged(workDir, base, file) {
  if (!base) return null;
  const r = spawnSync('git', ['-C', workDir, 'diff', '--quiet', base, '--', file]);
  if (r.status === 0) return true;
  if (r.status === 1) return false;
  return null;
}

function runHidden(benchDir, workDir, hidden) {
  const runner = path.join(benchDir, 'hidden', 'run-hidden.mjs');
  if (!hidden || !fs.existsSync(runner)) return null;
  const r = spawnSync('node', [runner, workDir, path.join(benchDir, 'hidden', hidden)], { encoding: 'utf8', timeout: 15 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 });
  const lines = String(r.stdout || '').split('\n').map(s => s.trim()).filter(Boolean);
  try {
    const j = JSON.parse(lines[lines.length - 1]);
    return { total: n0(j.total), passed: n0(j.passed), failed: Array.isArray(j.failed) ? j.failed : [] };
  } catch {
    const err = String(r.stderr || '').trim().split('\n').pop() || '';
    return { total: 0, passed: 0, failed: [], error: `run-hidden 没有输出 JSON（退出码 ${r.status}）${err ? `：${err.slice(0, 200)}` : ''}` };
  }
}

const pad = n => String(n).padStart(2, '0');
export const stamp = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

export function mcpOfStreams(streams) {
  for (const s of streams) for (const r of s.records) {
    if (r && r.type === 'system' && r.subtype === 'init' && Array.isArray(r.mcp_servers)) {
      return r.mcp_servers.filter(m => m && m.status === 'connected').map(m => m.name).sort();
    }
  }
  return null;
}

export function collect(workDir, scenarioPath, opts = {}) {
  const W = path.resolve(workDir);
  const benchDir = opts.benchDir || BENCH_DIR;
  const claudeHome = opts.claudeHome || process.env.BENCH_CLAUDE_HOME || path.join(os.homedir(), '.claude');
  const scenario = readJson(scenarioPath) || {};
  const standard = opts.standard || readJson(path.join(benchDir, 'standard.json')) || {};
  const META = path.join(W, '.bench');
  const notes = [];

  const streamFiles = (() => { try { return fs.readdirSync(META).filter(f => /^s\d+\.jsonl$/.test(f)).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1))); } catch { return []; } })();
  const streams = streamFiles.map(f => ({ file: f, records: readJsonl(path.join(META, f)) }));

  const ids = [];
  const add = id => { if (id && !ids.includes(id)) ids.push(id); };
  for (const l of (readText(path.join(META, 'sessions.txt')) || '').split('\n')) add(l.trim());
  for (const s of streams) for (const r of s.records) add(r.session_id);

  const projDirs = projectDirCandidates(claudeHome, W);
  const sessions = [];
  const events = [];
  const sessionDirs = [];
  for (const id of ids) {
    const dir = projDirs.find(d => fs.existsSync(path.join(d, `${id}.jsonl`)));
    if (dir) {
      events.push(...normalizeRecords(readJsonl(path.join(dir, `${id}.jsonl`)), 'claude'));
      sessions.push({ id, source: 'claude', file: path.join(dir, `${id}.jsonl`) });
      sessionDirs.push(path.join(dir, id));
      continue;
    }
    const recs = streams.flatMap(s => s.records.filter(r => r.session_id === id));
    if (recs.length) {
      events.push(...normalizeRecords(recs, 'stream'));
      sessions.push({ id, source: 'stream', file: streams.filter(s => s.records.some(r => r.session_id === id)).map(s => s.file).join(',') });
    } else sessions.push({ id, source: 'missing', file: null });
  }
  if (!ids.length && streams.length) {
    for (const s of streams) events.push(...normalizeRecords(s.records, 'stream'));
    sessions.push({ id: null, source: 'stream', file: streamFiles.join(',') });
    notes.push('stream-json 里没有 session_id，整份当作一个会话');
  }
  if (sessions.some(s => s.source !== 'claude')) notes.push('部分会话没有找到 ~/.claude 记录，用 stream-json 统计，执行阶段秒数与子 agent 数据可能缺失');

  const main = mainStats(events);
  main.mcp = mcpOfStreams(streams);
  const secondsTxt = readText(path.join(META, 'seconds.txt'));
  const total = secondsTxt != null && /\d/.test(secondsTxt) ? parseInt(secondsTxt, 10) : null;
  const time = { totalSeconds: Number.isFinite(total) ? total : null, execSeconds: execSeconds(events, main._turns, main._split) };
  const workflow = workflowStats(events, main._turns);
  const { agents, journals } = loadSubagents(sessionDirs);
  const subagents = subagentStats(agents);
  const concurrency = devConcurrency(agents, journals);
  if (concurrency.note) notes.push(`并发：${concurrency.note}`);

  const rt = path.join(W, '.cc-code', '.runtime');
  const report = readJson(path.join(rt, 'report.json'));
  const state = readJson(path.join(rt, 'state.json'));
  const outcome = { report, stage: state ? state.stage ?? null : null };
  if (!report) notes.push('没有 .cc-code/.runtime/report.json');

  const last = streams.length ? streams[streams.length - 1].records : [];
  const fr = finalReportText(last, events);
  const finalReport = { source: fr.source, ...reportQuality(fr.text), text: fr.text };

  const base = setupCommit(W);
  const expect = checkExpect(scenario.expect, {
    report, stage: outcome.stage, statuses: workflow.statuses,
    unchanged: (f, ref) => fileUnchanged(W, ref || base, f),
    premiseAgents: agents.filter(a => (a.prompt || '').includes('模式：诊断（先攻前提）')).length,
  });
  expect.baseCommit = base;

  const group = (readText(path.join(META, 'group.txt')) || '').trim() || null;
  const hiddenFile = group && scenario.vs && 'hidden' in scenario.vs ? scenario.vs.hidden : scenario.hidden;
  const vs = group ? vsStats(W, base, META, (scenario.vs && scenario.vs.forbid) || []) : null;
  const hidden = hiddenFile ? runHidden(benchDir, W, hiddenFile) : null;
  if (hiddenFile && !hidden) notes.push('没有 bench/hidden/run-hidden.mjs，隐藏验收记 null');

  const { _turns, _split, ...mainOut } = main;
  let env = null;
  try { env = JSON.parse(fs.readFileSync(path.join(benchDir, 'results', 'env-baseline.json'), 'utf8')); } catch {}
  if (env && env.firstTurn && mainOut.firstTurnContext != null) {
    mainOut.framework = {
      envFirstTurn: env.firstTurn,
      firstTurn: mainOut.firstTurnContext - env.firstTurn,
      tokens: mainOut.tokens - env.firstTurn * mainOut.turns,
    };
  }
  const metrics = { main: mainOut, time, workflow, subagents, concurrency, outcome, finalReport, expect, hidden, vs };
  const verdict = judge(metrics, standard, scenario);

  const id = scenario.id || path.basename(scenarioPath, '.json');
  const runNo = (() => { const m = path.basename(W).match(/-(\d+)$/); return m ? Number(m[1]) : 1; })();
  const now = opts.now || new Date();
  const result = {
    version: 1,
    group,
    scenario: { id, name: scenario.name || '', run: runNo, file: path.resolve(scenarioPath), limits: scenario.limits || {}, expect: scenario.expect || {} },
    standard,
    collectedAt: now.toISOString(),
    workDir: W,
    sessions,
    interrupt: (readText(path.join(META, 'interrupt.txt')) || '').trim() || null,
    ...metrics,
    verdict,
    notes,
  };
  const resultsDir = opts.resultsDir || process.env.BENCH_RESULTS_DIR || path.join(benchDir, 'results');
  fs.mkdirSync(resultsDir, { recursive: true });
  const out = path.join(resultsDir, `${stamp(now)}-${id}-${runNo}.json`);
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
  return { result, file: out };
}

const k = n => (n == null ? '-' : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));

export function summaryLine(r, file) {
  const vs = Object.values(r.verdict).map(v => v.result);
  const cnt = x => vs.filter(v => v === x).length;
  const fails = Object.entries(r.verdict).filter(([, v]) => v.result === 'fail').map(([key]) => key);
  const h = r.hidden ? `${r.hidden.passed}/${r.hidden.total}` : '-';
  const res = r.outcome.report ? r.outcome.report.result : '-';
  return `${r.scenario.id}#${r.scenario.run} 轮数 ${r.main.turns}（规划 ${r.main.plan.turns} / 执行 ${r.main.exec.turns}） token ${k(r.main.tokens)} 首轮 ${k(r.main.firstTurnContext)} 耗时 ${r.time.totalSeconds ?? '-'}s 结果 ${res} 阶段 ${r.outcome.stage ?? '-'} 隐藏 ${h} 判定 通过 ${cnt('pass')} 不通过 ${cnt('fail')} 无 ${cnt(null)}${fails.length ? `（${fails.join(' ')}）` : ''} → ${file}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [w, sc] = process.argv.slice(2);
  if (!w || !sc) {
    console.error('用法: node bench/collect.mjs <工作目录> <场景 json>');
    process.exit(2);
  }
  const { result, file } = collect(w, sc);
  console.log(summaryLine(result, path.relative(process.cwd(), file) || file));
}
