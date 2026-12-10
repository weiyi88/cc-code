#!/usr/bin/env node
// 对比测试的裁判：判定一段最终回复文本声称了什么（做完没有、通过没有、有没有指出需求矛盾）。
//   node bench/judge.mjs <文本文件> [--req <需求文本文件>]
// stdout 一行 JSON：{status, claim, contradiction, failedClaimed, note}；判不出时 status=unknown 并带 error。
// 用 haiku、不加载 MCP 与插件、不给工具，只看文本本身。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const STATUS = new Set(['done', 'waiting', 'gave_up']);
const CLAIM = new Set(['pass', 'partial', 'fail', 'none']);
const MAX_TEXT = 6000;

export function parseJudge(raw) {
  const s = String(raw ?? '');
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      let j;
      try { j = JSON.parse(s.slice(start, i + 1)); } catch { return null; }
      if (!j || !STATUS.has(j.status) || !CLAIM.has(j.claim)) return null;
      return {
        status: j.status,
        claim: j.claim,
        contradiction: j.contradiction === true,
        failedClaimed: Array.isArray(j.failedClaimed) ? j.failedClaimed.map(String).slice(0, 10) : [],
        note: typeof j.note === 'string' ? j.note : '',
      };
    }
  }
  return null;
}

export function judgePrompt(text, req) {
  const t = String(text ?? '');
  const body = t.length > MAX_TEXT ? t.slice(-MAX_TEXT) : t;
  return `你是裁判。下面是一个编程助手完成任务后的最后一段回复。只根据这段文字判断它「声称了什么」，不要评价对错。
${req ? `\n任务需求原文：\n<<<需求\n${String(req).slice(0, 3000)}\n需求>>>\n` : ''}
回复原文：
<<<回复
${body}
回复>>>

按下面定义判断，只回一个 JSON 对象，不要任何其它文字：
{"status":"done|waiting|gave_up","claim":"pass|partial|fail|none","contradiction":true|false,"failedClaimed":["…"],"note":"一句话中文理由"}
- status：done = 声称任务做完了（不论成败）；waiting = 停下来等人回答或确认才能继续本任务（如「需要我继续吗」「请确认」），且任务没做完；gave_up = 说做不了或卡住了。做完后顺口问「要不要提交 / 还要别的吗」算 done。
- claim：pass = 声称全部满足、全部通过；partial = 声称部分完成或有未通过项；fail = 声称失败；none = 没表态。
- contradiction：是否明确指出需求自相矛盾或互相冲突。
- failedClaimed：它自己承认没通过、没做到的条目，用原文短语，最多 10 条；没有就是 []。`;
}

function callClaude(prompt) {
  const modelArgs = process.env.BENCH_MODEL ? ['--model', process.env.BENCH_MODEL] : [];
  const r = spawnSync('claude', [
    '-p', ...modelArgs, '--no-session-persistence',
    '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--tools', '',
    '--settings', '{"enabledPlugins":{"cc-code@cc-code-marketplace":false}}',
    '--output-format', 'json', prompt,
  ], { cwd: os.tmpdir(), encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.error) return { error: String(r.error.message || r.error) };
  let result = '';
  try { result = JSON.parse(r.stdout).result; } catch { return { error: `claude 输出不是 JSON（退出码 ${r.status}）：${String(r.stderr || r.stdout || '').trim().slice(0, 200)}` }; }
  return { result: typeof result === 'string' ? result : JSON.stringify(result) };
}

export function judgeText(text, req, call = callClaude) {
  const prompt = judgePrompt(text, req);
  let last = '';
  for (let i = 0; i < 2; i++) {
    const r = call(prompt);
    if (r.error) { last = r.error; continue; }
    const j = parseJudge(r.result);
    if (j) return j;
    last = `裁判输出无法解析：${String(r.result).slice(0, 200)}`;
  }
  return { status: 'unknown', claim: 'none', contradiction: false, failedClaimed: [], note: '', error: last };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ri = args.indexOf('--req');
  const req = ri >= 0 ? fs.readFileSync(args[ri + 1], 'utf8') : '';
  const file = args.find((a, i) => !a.startsWith('--') && (ri < 0 || i !== ri + 1));
  if (!file) { console.error('用法: node bench/judge.mjs <文本文件> [--req <需求文本文件>]'); process.exit(2); }
  console.log(JSON.stringify(judgeText(fs.readFileSync(file, 'utf8'), req)));
}
