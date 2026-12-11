#!/usr/bin/env node
// cc-code 链路钩子（零 LLM）。用法: node chain.mjs <session|prompt|plan-check|plan-approved|stop>
// 只在项目含 .cc-code/ 时生效；状态由 scripts/state.mjs 维护；确认包的检查与批准走 scripts/lib/plan-gate.mjs（与 state.mjs submit 共用）。
// 铁律：永远 exit 0；不认识的情况一律放行；stdout 只输出一个 JSON 或什么都不输出。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(HERE, '..', 'scripts');
const EVENT = process.argv[2] || '';
const ACTIVE = ['planning', 'executing', 'checking'];
const WAITING_TYPES = ['workflow', 'subagent'];
let gate = null;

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
  return gate.runScript(script, args, cwd);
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

try {
  gate = await import(new URL('../scripts/lib/plan-gate.mjs', import.meta.url).href);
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
      const g = gate.checkGate(root, text, s);
      if (g.ok) emit(null);
      emit({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: gate.denyText(g.reasons),
        },
      });
      break;
    }
    case 'plan-approved': {
      if (s.stage !== 'planning') emit(null);
      const text = planText(input);
      if (!text) emit(context('PostToolUse', 'cc-code：没有拿到批准的计划内容，需求文件未写入。请重新进入规划模式提交确认包。'));
      const r = gate.applyGate(root, text);
      if (!r.ok && r.step === 'apply') {
        emit(context('PostToolUse', `cc-code：确认包写入失败，阶段仍是「规划中」。原因：\n${r.out}\n请按 Shift+Tab 回到规划模式修正后重新提交。`));
      }
      if (!r.ok) emit(context('PostToolUse', `cc-code：需求已写入，但状态推进失败：${r.out}`));
      emit(context('PostToolUse', gate.nextText(r.exec, r.archive, r.entry)));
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
