#!/usr/bin/env node
// cc-code 链路钩子（零 LLM）。用法: node chain.mjs <session|prompt|plan-check|plan-approved|stop>
// 只在项目含 .cc-code/ 时生效；状态由 scripts/state.mjs 维护，确认包由 scripts/spec.mjs 检查与写入。
// 铁律：永远 exit 0；不认识的情况一律放行；stdout 只输出一个 JSON 或什么都不输出。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(HERE, '..', 'scripts');
const EVENT = process.argv[2] || '';
const ACTIVE = ['planning', 'executing', 'checking'];
const WAITING_TYPES = ['workflow', 'subagent'];

function emit(obj) {
  if (obj) process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function readInput() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

function rootOf(input) {
  const candidates = [process.env.CLAUDE_PROJECT_DIR, input.cwd, process.cwd()].filter(Boolean);
  return candidates.find(d => fs.existsSync(path.join(d, '.cc-code'))) || null;
}

function run(script, args, cwd) {
  try {
    return { ok: true, out: execFileSync('node', [path.join(SCRIPTS, script), ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    return { ok: false, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
}

function state(root) {
  const r = run('state.mjs', ['get'], root);
  if (!r.ok) return null;
  try { return JSON.parse(r.out); } catch { return null; }
}

function line(root) {
  return run('state.mjs', ['line'], root).out.trim();
}

function context(event, text) {
  return { hookSpecificOutput: { hookEventName: event, additionalContext: text } };
}

function planText(input) {
  const ti = input.tool_input || {};
  const tr = typeof input.tool_response === 'object' && input.tool_response ? input.tool_response : {};
  const text = tr.plan || ti.plan || '';
  if (text) return text;
  const file = tr.filePath || ti.planFilePath || '';
  try { return file ? fs.readFileSync(file, 'utf8') : ''; } catch { return ''; }
}

function withPlanFile(text, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-hook-'));
  const file = path.join(dir, 'plan.md');
  fs.writeFileSync(file, text);
  try { return fn(file); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function kv(out, key) {
  const m = out.match(new RegExp(`^${key}=(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}

try {
  const input = readInput();
  const root = rootOf(input);
  if (!root) emit(null);
  const s = state(root);
  if (!s) emit(null);

  switch (EVENT) {
    case 'session': {
      if (s.stage === 'idle') emit(null);
      emit(context('SessionStart', `${line(root)}\n进度详情见 .cc-code/status.md。`));
      break;
    }
    case 'prompt': {
      if (!ACTIVE.includes(s.stage)) emit(null);
      emit(context('UserPromptSubmit', line(root)));
      break;
    }
    case 'plan-check': {
      if (s.stage !== 'planning') emit(null);
      const text = planText(input);
      if (!text) emit(null);
      const r = withPlanFile(text, f => run('spec.mjs', ['check-plan', f], root));
      const chain = (text.match(/^链路[：:]\s*(\S+)/m) || [])[1] || '';
      const reasons = [];
      if (!r.ok) reasons.push(...r.out.split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2)));
      if (chain && s.chain && chain !== s.chain) reasons.push(`确认包写的链路是 ${chain}，当前进行中的是 ${s.chain}`);
      if (!reasons.length && r.ok) emit(null);
      if (!reasons.length) reasons.push(r.out.trim() || '确认包检查脚本运行失败');
      emit({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `cc-code 确认包没通过检查，补齐后再提交（格式见插件 templates/plan.md）：\n${reasons.map(x => `- ${x}`).join('\n')}`,
        },
      });
      break;
    }
    case 'plan-approved': {
      if (s.stage !== 'planning') emit(null);
      const text = planText(input);
      if (!text) emit(context('PostToolUse', 'cc-code：没有拿到批准的计划内容，需求文件未写入。请重新进入规划模式提交确认包。'));
      const r = withPlanFile(text, f => run('spec.mjs', ['apply-plan', f], root));
      if (!r.ok) {
        emit(context('PostToolUse', `cc-code：确认包写入失败，阶段仍是「规划中」。原因：\n${r.out.trim()}\n请按 Shift+Tab 回到规划模式修正后重新提交。`));
      }
      const exec = kv(r.out, 'EXEC');
      const archive = kv(r.out, 'ARCHIVE');
      const a = run('state.mjs', ['approve', exec, archive], root);
      if (!a.ok) emit(context('PostToolUse', `cc-code：需求已写入，但状态推进失败：${a.out.trim()}`));
      emit(context('PostToolUse', `cc-code：确认包已批准，需求文件已写入（存档 ${archive}）。下一步：立即调用 /cc-code:${exec}，不要等开发者再输入；它会自动接着做检测与修复，最后在 pr 前停下交报告。`));
      break;
    }
    case 'stop': {
      if (!['executing', 'checking'].includes(s.stage)) emit(null);
      const tasks = Array.isArray(input.background_tasks) ? input.background_tasks : [];
      const waiting = tasks.some(t => WAITING_TYPES.includes(String(t.type || '').toLowerCase()) && !/^(completed|failed|killed|cancelled|stopped)$/i.test(String(t.status || '')));
      if (waiting) emit(null);
      emit({
        decision: 'block',
        reason: `${line(root)}\n链路还没结束，继续执行下一步。确实需要开发者介入时，先运行 node ${path.join(SCRIPTS, 'state.mjs')} advance blocked --note "<原因>"，再交最终报告。`,
      });
      break;
    }
    default:
      emit(null);
  }
} catch {
  emit(null);
}
