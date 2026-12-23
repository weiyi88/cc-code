// 原生规划与普通对话共用一次需求确认入口。标准由脚本核定，不再接收人工提交。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  APPROVAL_MODE,
  LEGACY_NOTICE,
  PENDING_REL,
  STANDARDS_REL,
  STANDARDS_TITLE,
  buildStandards,
  collectDiff,
  frozenStandards,
  inputHash,
  parsePlanText,
  parseStandardsMarker,
  projectId,
  projectLabel,
  sha256,
  verifyPendingFile,
  verifyPendingPlan,
  verifyStandards,
} from './standards.mjs';

export {
  APPROVAL_MODE,
  LEGACY_NOTICE,
  PENDING_REL,
  STANDARDS_REL,
  STANDARDS_TITLE,
  buildStandards,
  collectDiff,
  frozenStandards,
  inputHash,
  parsePlanText,
  parseStandardsMarker,
  projectId,
  projectLabel,
  sha256,
  verifyPendingFile,
  verifyPendingPlan,
  verifyStandards,
};

export const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function runScript(script, args, cwd, input) {
  try {
    return { ok: true, out: execFileSync(process.execPath, [path.join(SCRIPTS, script), ...args], { cwd, encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 }) };
  } catch (e) {
    return { ok: false, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
}

function withPlanFile(text, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-hook-'));
  const file = path.join(dir, 'plan.md');
  fs.writeFileSync(file, text);
  try { return fn(file); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function kv(out, key) {
  const m = String(out || '').match(new RegExp(`^${key}=(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}

export function checkDraft(root, text, s) {
  const reasons = [];
  const pid = projectId(root);
  if (s && s.project && s.project !== pid) {
    reasons.push(`错误项目：当前项目标识 ${pid} 与任务的 ${s.project} 不一致；请在本任务所属项目内提交`);
  }
  if (parseStandardsMarker(text) || /^#\s*(?:检测标准|确认检测标准并执行)\s*$/m.test(String(text || ''))) {
    reasons.push('拒绝跳过：检测标准不能作为需求确认包提交');
  }
  const r = withPlanFile(text, f => runScript('spec.mjs', ['check-plan', f], root));
  const chain = parsePlanText(text).meta.chain;
  if (!r.ok) reasons.push(...r.out.split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2)));
  if (chain && s && s.chain && chain !== s.chain) reasons.push(`确认包写的链路是 ${chain}，当前进行中的是 ${s.chain}`);
  if (!reasons.length && !r.ok) reasons.push(r.out.trim() || '确认包检查脚本运行失败');
  return { ok: !reasons.length, reasons: [...new Set(reasons)] };
}

export const checkGate = checkDraft;

export function applyPending(root, standards) {
  const file = path.join(root, PENDING_REL);
  if (!fs.existsSync(file)) return { ok: false, step: 'apply', out: `冻结草案不存在：${PENDING_REL}` };
  let state = null;
  try { state = JSON.parse(fs.readFileSync(path.join(root, '.cc-code', '.runtime', 'state.json'), 'utf8')); } catch { state = null; }
  const text = fs.readFileSync(file, 'utf8');
  const v = verifyPendingPlan(root, text, state);
  if (!v.ok) return { ok: false, step: 'verify', out: `待应用原文核对未通过：\n${v.reasons.map(x => `- ${x}`).join('\n')}` };
  const r = runScript('spec.mjs', ['apply-plan', file, '--verified-standards'], root, standards);
  if (!r.ok) return { ok: false, step: 'apply', out: r.out.trim() };
  const exec = kv(r.out, 'EXEC');
  const archive = kv(r.out, 'ARCHIVE');
  const chain = kv(r.out, 'CHAIN');
  if (!exec || !archive) {
    return { ok: false, step: 'apply', out: `apply-plan 输出缺少 EXEC 或 ARCHIVE：\n${r.out.trim()}` };
  }
  return { ok: true, exec, archive, chain, out: r.out.trim() };
}

export function approveGate(root, text) {
  if (!String(text || '').trim()) return { ok: false, out: '没有拿到确认内容' };
  const r = withPlanFile(text, f => runScript('state.mjs', ['submit', f], root));
  return { ok: r.ok, out: r.out };
}

export function applyGate(root, text) {
  const r = approveGate(root, text);
  if (!r.ok) return { ok: false, step: 'submit', out: r.out };
  const match = r.out.match(/^SUBMIT=ok EXEC=(\S+) ARCHIVE=(.+)$/m);
  if (!match) return { ok: false, step: 'submit', out: r.out };
  const [, exec, archive] = match;
  const entry = r.out.match(/^EXEC=ok mode=[^\n]*\nARGS=.*$/m)?.[0] || '';
  return { ok: true, exec, archive, entry, out: r.out };
}

export function denyText(reasons) {
  const list = (reasons || []).map(x => `- ${x}`).join('\n');
  return `cc-code 确认包没通过检查，补齐后再提交（格式见插件 templates/plan.md）：\n${list}`;
}

export function nextText(exec, archive, entry) {
  const head = `cc-code：需求已确认，检测标准已由 Agent 内部核定，需求文件已写入（存档 ${archive}）。可用 state.mjs standards 只读查看标准。`;
  const preflight = '工作流内部顺序：检测员先按已核定标准补齐检测脚本和适用的视觉方案，再运行 spec.mjs preflight。' +
    '只有 PREFLIGHT=ok 才继续开发；PREFLIGHT=fail 时不派任何业务开发，列出缺口并停止交人。主会话不要在派发前自行预检。';
  const mode = (String(entry || '').match(/^EXEC=ok mode=(\S+)/m) || [])[1];
  const args = (String(entry || '').match(/^ARGS=(.*)$/m) || [])[1];
  if (!mode || !args) {
    return [
      head,
      `立即调用 /cc-code:${exec} 重新获取执行参数，不要等开发者再输入；它会自动接着做检测与修复，最后在 pr 前停下交报告。`,
      preflight,
    ].join('\n');
  }
  return [
    head,
    `已获得执行参数，⛔ 再调用 /cc-code:${exec}，不要等开发者再输入。`,
    '下一步：本轮立即调用 Workflow（后台运行）：scriptPath = .cc-code/.runtime/workflows/chain.workflow.js；' +
      `args = 下面 ARGS 的 JSON 原样，再加 "mode": "${mode}" 与 "scope"（一句本次范围）。调用后直接结束本轮，⛔ 轮询进度。`,
    preflight,
    '完成通知到来后：status 为 pass / fail 且 report 以「## 」开头 → report 就是最终报告，原样转述；只可补两处：有页面改动时在「三、怎么看效果」补改动后的 ASCII 示意，' +
      '「二」里每条补一句业务语言的推荐做法。⛔ 再读 report.json、日志或任何文件。' +
      `status 为 questions → 调用 /cc-code:${exec}，按它的说明回答疑问后续跑；status 为 error → 把 reason 告诉开发者，建议运行 /cc-code:check-fix。`,
    `EXEC=ok mode=${mode}`,
    `ARGS=${args}`,
  ].join('\n');
}
