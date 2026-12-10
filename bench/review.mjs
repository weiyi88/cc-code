#!/usr/bin/env node
// 盲审缺陷数：独立审查员只看「需求原文 + 本次代码差异」，不知道是哪一组做的，数出合并前必须修的缺陷。
//   node bench/review.mjs <结果根目录> <场景号...> [--par 4] [--force]
// 对每个场景的最新一轮结果（cc / chat / chatplus 各自最新文件），取结果里的 workDir，差异 = 相对「setup」提交的非 .cc-code 改动；
// 审查员在空目录里运行、不带插件；结论写进 <workDir>/.bench/review.json，已有且没加 --force 时跳过。
// 最后一行 REVIEW=<审查数> skipped=<跳过数> missing=<缺工作目录数>。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { loadVs } from './vs.mjs';

const [rootArg, ...rest] = process.argv.slice(2);
if (!rootArg) {
  console.error('用法: node bench/review.mjs <结果根目录> <场景号...> [--par 4] [--force]');
  process.exit(2);
}
const ids = rest.filter(a => !a.startsWith('--'));
const parIdx = rest.indexOf('--par');
const PAR = parIdx >= 0 ? Number(rest[parIdx + 1]) || 1 : 4;
const FORCE = rest.includes('--force');
const root = path.resolve(rootArg);
const { runs, scenarios } = loadVs(root);
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const SKIP = /^\.cc-code\/|\.ccode|\.bench\/|^\.claude\/|package-lock\.json$|^CLAUDE\.md$/;

const git = (cwd, a) => {
  const r = spawnSync('git', ['-c', 'core.quotePath=false', ...a], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : '';
};

function diffOf(workDir) {
  // 基线是任务下发前的「setup」提交（fixture 之后的第 2 个提交）；只有 fixture 一个提交时退回它。
  // ⛔ 不能用 --max-parents=0（那是 fixture 根提交），否则会把 setup 引入的改动当成本次实现、把实现本身漏掉。
  const commits = git(workDir, ['rev-list', '--reverse', 'HEAD']).split('\n').filter(Boolean);
  const setup = commits[1] || commits[0];
  const names = setup
    ? git(workDir, ['diff', '--name-only', '--no-renames', setup]).split('\n').filter(f => f && !SKIP.test(f))
    : [];
  if (!names.length) return '';
  return git(workDir, ['diff', '--no-renames', '--unified=3', setup, '--', ...names]);
}

const PROMPT = `你是独立的代码审查员。下面是一段需求原文，和为了实现这段需求所做的代码差异。只根据这两样东西判断，不要猜测作者或所用工具，不要评价代码风格。
要找的只有两类：
1. 需求原文写了、但代码没有做到或做错的行为（逐句对照）。
2. 开发者合并前必须修的缺陷（会导致运行出错、数据错误、原有功能坏掉）。
不要报：命名、格式、注释、结构、性能偏好、需求没写的功能。
只读，不要运行任何命令，不要读写任何文件。
严格按这个 JSON 输出，不要输出别的文字：
{"defects":[{"title":"一句话标题","where":"文件","why":"一句话理由，引用需求原句"}]}
没有缺陷就输出 {"defects":[]}。

## 需求原文

%s

## 代码差异

%s
`;

function reviewOne(r, text) {
  return new Promise(resolve => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-review-'));
    const modelArgs = process.env.BENCH_MODEL ? ['--model', process.env.BENCH_MODEL] : [];
    const child = spawn('claude', ['-p', ...modelArgs, '--settings', '{"enabledPlugins":{"cc-code@cc-code-marketplace":false}}', '--output-format', 'json', '--max-turns', '4'], {
      cwd: tmp, env: process.env, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 900000);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('close', code => {
      clearTimeout(timer);
      fs.rmSync(tmp, { recursive: true, force: true });
      let defects = null;
      try {
        const raw = JSON.parse(out).result;
        const m = /\{[\s\S]*\}/.exec(raw);
        const list = JSON.parse(m ? m[0] : raw).defects;
        if (Array.isArray(list)) defects = list.map(d => ({ title: String(d.title || '').slice(0, 120), where: String(d.where || '').slice(0, 120), why: String(d.why || '').slice(0, 200) }));
      } catch {}
      resolve({ defects, error: defects ? null : `exit ${code} ${err.slice(-200)}` });
    });
    child.stdin.end(text);
  });
}

const latest = new Map();
for (const r of runs) {
  if (ids.length && !ids.includes(r.scenario.id)) continue;
  const key = `${r.group}-${r.scenario.id}-${r.scenario.run}`;
  latest.set(key, r);
}
const jobs = [];
let skipped = 0;
let missing = 0;
for (const r of latest.values()) {
  const out = path.join(r.workDir, '.bench', 'review.json');
  if (!FORCE && readJson(out)) { skipped++; continue; }
  const need = (scenarios[r.scenario.id] && scenarios[r.scenario.id].vs && scenarios[r.scenario.id].vs.chat) || [];
  if (!r.workDir || !fs.existsSync(path.join(r.workDir, '.git'))) { missing++; continue; }
  jobs.push({ r, out, text: PROMPT.replace('%s', need.map(x => (typeof x === 'string' ? x : x.text).replace(/^修 bug：/, '')).join('\n\n')).replace('%s', diffOf(r.workDir) || '（没有代码差异）') });
}

let done = 0;
async function worker() {
  while (jobs.length) {
    const j = jobs.shift();
    process.stdout.write(`审查 ${j.r.group} ${j.r.scenario.id}#${j.r.scenario.run} … `);
    const res = await reviewOne(j.r, j.text);
    fs.mkdirSync(path.dirname(j.out), { recursive: true });
    fs.writeFileSync(j.out, JSON.stringify({ defects: res.defects, error: res.error, at: new Date().toISOString() }) + '\n');
    done++;
    process.stdout.write(res.defects ? `${res.defects.length} 条\n` : `失败：${res.error}\n`);
  }
}
await Promise.all(Array.from({ length: Math.max(1, PAR) }, worker));
console.log(`REVIEW=${done} skipped=${skipped} missing=${missing}`);
