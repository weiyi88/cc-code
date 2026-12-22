#!/usr/bin/env node
// cc-code 链路钩子（零 LLM）。用法: node chain.mjs <session|prompt|plan-check|plan-approved|workflow-dispatch|write-check|submission|session-end|stop>
// 只在项目含 .cc-code/ 时生效；状态由 scripts/state.mjs 维护；两次确认的检查与推进走 scripts/lib/plan-gate.mjs（与 state.mjs submit 共用）。
// 第一次批准只冻结草案并返回第二份检测标准正文；第二次原样批准后才写入需求与生成执行参数。
// 始终 exit 0；派发、文件写入和批准校验异常时保守拒绝；stdout 只输出一个 JSON 或什么都不输出。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(HERE, '..', 'scripts');
const EVENT = process.argv[2] || '';
const ACTIVE = ['planning', 'standards', 'executing', 'checking', 'blocked'];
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

function deny(reason) {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  };
}

function context(event, text) {
  return { hookSpecificOutput: { hookEventName: event, additionalContext: text } };
}

// 普通对话回退没有 ExitPlanMode 的批准事件，只记录当前会话明确回复时的稿件指纹，不保存提示原文。
function fallbackApproval(root, input, s, command) {
  if (!s.taskId || !['planning', 'standards'].includes(s.stage)) return false;
  const session = input.session_id;
  if (!session || !/^plan-(mvp|feature|debug)$/.test(s.chain)) return false;
  const first = s.stage === 'planning';
  const dir = path.join(root, '.cc-code', '.runtime');
  const receipt = path.join(dir, `confirmation-${gate.sha256(session).slice(0, 24)}.json`);
  const file = path.join(dir, `${s.chain}${first ? '' : '-standards'}.md`);
  const reply = String(input.prompt || '').trim().replace(/[。！!]$/, '');
  const confirmed = first ? ['确认需求', '需求没问题'].includes(reply) : reply === '确认检测标准并执行';
  if (command === undefined && !confirmed && !fs.existsSync(receipt)) return false;
  const body = (confirmed || command) && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const proof = JSON.stringify([s.taskId, s.stage, gate.sha256(body)]);
  if (command === undefined) {
    const tmp = `${receipt}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, confirmed && body ? proof : 'null', { flag: 'wx' });
    fs.renameSync(tmp, receipt);
    return false;
  }
  const match = command.trim().match(/\bsubmit\s+(?:"([^"]+)"|'([^']+)'|([^\s;|&]+))$/);
  if (!body || !match || path.resolve(input.cwd || root, match[1] || match[2] || match[3]) !== file) return false;
  return fs.existsSync(receipt) && fs.readFileSync(receipt, 'utf8') === proof;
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

  if (EVENT === 'session-end') {
    try {
      const dispatch = await import(new URL('../scripts/lib/dispatch.mjs', import.meta.url).href);
      if (typeof input.session_id === 'string') dispatch.releaseSession(root, input.session_id);
    } catch {}
    emit(null);
  }

  if (EVENT === 'workflow-dispatch') {
    let dispatch;
    try {
      dispatch = await import(new URL('../scripts/lib/dispatch.mjs', import.meta.url).href);
    } catch (e) {
      emit(deny(`cc-code 拒绝派发：独占领取模块不可用（${e && e.message ? e.message : e}），保守拒绝。`));
    }
    if (!dispatch.isChainWorkflow(root, input)) emit(null);
    let st = null;
    try { st = state(root); } catch {}
    if (!st) emit(deny('cc-code 拒绝派发：任务状态不可读，未批准禁止调用 Workflow。'));
    try { dispatch.reconcile(root, st); } catch {}
    let out;
    try {
      out = dispatch.preToolUse(root, input, st);
    } catch (e) {
      out = deny(`cc-code 拒绝派发：独占领取检查失败（${e && e.message ? e.message : e}），保守拒绝。`);
    }
    emit(out);
  }

  if (EVENT === 'write-check') {
    const file = input.tool_input?.file_path || input.tool_input?.notebook_path;
    const target = file ? path.relative(root, path.resolve(input.cwd || root, file)) : '';
    const r = run('spec.mjs', ['check-write', target, input.agent_type || ''], root);
    emit(r.ok ? null : deny(`cc-code 拒绝写入：${r.out.trim() || '无法核对写入边界'}`));
  }
  if (EVENT === 'submission') {
    const cmd = String(input.tool_input?.command || '');
    if (!/\b(?:state\.mjs["']?\s+submit|spec\.mjs["']?\s+apply-plan)\b/.test(cmd)) emit(null);
    const current = state(root);
    if (current && /\bstate\.mjs["']?\s+submit\b/.test(cmd) && fallbackApproval(root, input, current, cmd)) emit(null);
    emit(deny('cc-code 拒绝直接批准。请展示当前稿件，等开发者在本会话单独回复「确认需求」或「确认检测标准并执行」，再按当前阶段提交对应文件。'));
  }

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
      fallbackApproval(root, input, s);
      emit(context('UserPromptSubmit', line(root)));
      break;
    }
    case 'plan-check': {
      if (!['planning', 'standards'].includes(s.stage)) emit(null);
      const text = planText(input);
      if (!text) {
        if (s.stage === 'planning') emit(null);
        emit({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: gate.denyText(['拒绝跳过：没有拿到第二份检测标准正文，必须原样提交完整第二份'], 'standards'),
          },
        });
      }
      const g = gate.checkGate(root, text, s);
      if (g.ok) emit(null);
      emit({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: gate.denyText(g.reasons, s.stage === 'standards' ? 'standards' : 'draft'),
        },
      });
      break;
    }
    case 'plan-approved': {
      if (!['planning', 'standards'].includes(s.stage)) emit(null);
      const before = s.stage;
      const text = planText(input);
      if (!text) {
        if (before === 'standards') {
          emit(context('PostToolUse', 'cc-code：没有拿到第二份检测标准正文，未写入任何业务文件，阶段仍是「检测标准确认中」。请重新进入规划模式，原样提交完整第二份正文。'));
        }
        emit(context('PostToolUse', 'cc-code：没有拿到批准的计划内容，草案未冻结、业务文件未写入，阶段仍是「规划中」。请重新进入规划模式提交第一份确认包。'));
      }
      const r = gate.approveGate(root, text);
      if (before === 'planning') {
        if (!r.ok) {
          emit(context('PostToolUse', `cc-code：冻结草案失败，阶段仍是「规划中」，未写入任何业务文件。原因：\n${r.out || '未知错误'}\n请修正第一份确认包后重新提交。`));
        }
        emit(context('PostToolUse', r.out));
      }
      if (!r.ok) {
        const failedApply = /需求写入失败|apply-plan 输出缺少|冻结草案不存在|待应用原文核对未通过/.test(r.out || '');
        emit(context('PostToolUse', `cc-code：${failedApply ? '第二次确认核对通过，但需求写入失败' : '第二次确认未通过'}，阶段仍是「检测标准确认中」，未生成执行参数，冻结草案保留。原因：\n${r.out || '未知错误'}\n${failedApply ? '请修复写入问题后重新原样提交第二份检测标准。' : `请运行 node ${path.join(SCRIPTS, 'state.mjs')} standards 取回完整第二份正文并原样重试。`}`));
      }
      emit(context('PostToolUse', r.out));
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
  if (['write-check', 'submission', 'workflow-dispatch'].includes(EVENT)) emit(deny('cc-code 无法核对任务边界，已停止本次操作。'));
  emit(null);
}
