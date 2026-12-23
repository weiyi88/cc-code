#!/usr/bin/env node
// cc-code 链路钩子（零 LLM）。用法: node chain.mjs <session|prompt|plan-check|plan-approved|workflow-dispatch|write-check|submission|session-end|stop>
// 仅在含 .cc-code/ 的项目生效。原生规划和普通对话均只确认一次需求，由 state.mjs 核定标准后自动推进。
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

// 只允许插件自己的单条 node 命令；不把管道、命令拼接或额外参数当作批准凭据。
function stateCommand(root, input, command) {
  const cwd = input.cwd || root;
  if (gate.projectId(cwd) !== gate.projectId(root) || /[;&|<>`\r\n\\]|\$\(/.test(command)) return null;
  const m = command.trim().match(/^node\s+(?:"([^"]+)"|'([^']+)'|([^\s'"]+))\s+(resume|submit)(?:\s+(?:"([^"]+)"|'([^']+)'|([^\s'"]+)))?$/);
  if (!m) return null;
  const script = m[1] || m[2] || m[3];
  const file = m[5] || m[6] || m[7];
  if (!['$P/scripts/state.mjs', '$CLAUDE_PLUGIN_ROOT/scripts/state.mjs', '${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs'].includes(script) &&
      path.resolve(cwd, script) !== path.join(SCRIPTS, 'state.mjs')) return null;
  if (m[4] === 'resume') return file ? null : { op: 'resume' };
  return file ? { op: 'submit', file: path.resolve(cwd, file) } : null;
}

// 普通对话回退只记录当前会话明确回复时的需求稿指纹，不保存提示原文。
function fallbackApproval(root, input, s, submittedFile) {
  if (!s.taskId || s.stage !== 'planning') return false;
  const session = input.session_id;
  if (!session || !/^plan-(mvp|feature|debug)$/.test(s.chain)) return false;
  const dir = path.join(root, '.cc-code', '.runtime');
  const receipt = path.join(dir, `confirmation-${gate.sha256(session).slice(0, 24)}.json`);
  const file = path.join(dir, `${s.chain}.md`);
  const reply = String(input.prompt || '').trim().replace(/[。！!]$/, '');
  const confirmed = ['确认需求', '需求没问题'].includes(reply);
  if (!submittedFile && !confirmed && !fs.existsSync(receipt)) return false;
  const body = (confirmed || submittedFile) && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const proof = JSON.stringify([s.taskId, gate.APPROVAL_MODE, gate.sha256(body)]);
  if (!submittedFile) {
    const tmp = `${receipt}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, confirmed && body ? proof : 'null', { flag: 'wx' });
    fs.renameSync(tmp, receipt);
    return false;
  }
  return submittedFile === file && !!body && fs.existsSync(receipt) && fs.readFileSync(receipt, 'utf8') === proof;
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
    if (!/\b(?:state\.mjs["']?\s+["']?(?:submit|resume)|spec\.mjs["']?\s+["']?apply-plan)\b/.test(cmd)) emit(null);
    const action = stateCommand(root, input, cmd);
    if (!action) emit(deny('cc-code 拒绝直接应用或拼接命令，只允许单条 state.mjs submit <需求稿> 或 state.mjs resume。'));
    const current = state(root);
    if (action.op === 'resume') {
      if (current?.stage !== 'standards') emit(deny('cc-code 拒绝 resume：只有核定中断的任务可续核。'));
      if (current.approvalMode !== gate.APPROVAL_MODE) emit(deny(gate.LEGACY_NOTICE));
      emit(null);
    }
    if (current && fallbackApproval(root, input, current, action.file)) emit(null);
    emit(deny('cc-code 拒绝直接批准。仅在规划中展示需求稿、说明授权范围，等开发者在本会话单独回复「确认需求」或「需求没问题」后提交同一份需求稿。'));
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
      if (s.stage === 'standards') emit(deny(`cc-code：检测标准核定中，不需要人工审批标准。${s.next}`));
      if (s.stage !== 'planning') emit(null);
      const text = planText(input);
      if (!text) emit(null);
      const g = gate.checkGate(root, text, s);
      emit(g.ok ? null : deny(gate.denyText(g.reasons)));
      break;
    }
    case 'plan-approved': {
      if (s.stage !== 'planning') emit(null);
      const text = planText(input);
      if (!text) emit(context('PostToolUse', 'cc-code：没有拿到批准的需求稿，未写入需求，阶段仍是「规划中」。请在规划模式中提交完整确认包。'));
      const r = gate.approveGate(root, text);
      if (!r.ok) emit(context('PostToolUse', `cc-code：${r.out || '需求提交失败'}\n${line(root)}`));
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
