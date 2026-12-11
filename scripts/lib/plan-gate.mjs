// 确认包闸门（零 LLM）：钩子 PreToolUse(plan-check) / PostToolUse(plan-approved) 与 state.mjs submit 共用，保证两条入口判定完全相同。
//   checkGate(root, text, state)  按当前链路检查确认包：spec.mjs check-plan + 链路一致性；不改任何东西
//   applyGate(root, text)         spec.mjs apply-plan（写需求、存档、base.json）+ state.mjs approve <执行>
//   applyGate 批准后顺带运行 spec.mjs exec-entry <执行>，把工作流参数交给 nextText，主会话直接调工作流，省掉执行命令那一轮
//   denyText(reasons) / nextText(exec, archive, entry)   两条入口共用的提示文字

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function runScript(script, args, cwd) {
  try {
    return { ok: true, out: execFileSync('node', [path.join(SCRIPTS, script), ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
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
  const m = out.match(new RegExp(`^${key}=(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}

export function checkGate(root, text, s) {
  const r = withPlanFile(text, f => runScript('spec.mjs', ['check-plan', f], root));
  const chain = (text.match(/^链路[：:]\s*(\S+)/m) || [])[1] || '';
  const reasons = [];
  if (!r.ok) reasons.push(...r.out.split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2)));
  if (chain && s && s.chain && chain !== s.chain) reasons.push(`确认包写的链路是 ${chain}，当前进行中的是 ${s.chain}`);
  if (!reasons.length && r.ok) return { ok: true, reasons };
  if (!reasons.length) reasons.push(r.out.trim() || '确认包检查脚本运行失败');
  return { ok: false, reasons };
}

export function applyGate(root, text) {
  const r = withPlanFile(text, f => runScript('spec.mjs', ['apply-plan', f], root));
  if (!r.ok) return { ok: false, step: 'apply', out: r.out.trim() };
  const exec = kv(r.out, 'EXEC');
  const archive = kv(r.out, 'ARCHIVE');
  const a = runScript('state.mjs', ['approve', exec, archive], root);
  if (!a.ok) return { ok: false, step: 'approve', out: a.out.trim(), exec, archive };
  const e = runScript('spec.mjs', ['exec-entry', exec], root);
  return { ok: true, exec, archive, entry: e.ok ? e.out.trim() : '' };
}

export function denyText(reasons) {
  return `cc-code 确认包没通过检查，补齐后再提交（格式见插件 templates/plan.md）：\n${reasons.map(x => `- ${x}`).join('\n')}`;
}

export function nextText(exec, archive, entry) {
  const head = `cc-code：确认包已批准，需求文件已写入（存档 ${archive}）。`;
  const mode = (String(entry || '').match(/^EXEC=ok mode=(\S+)/m) || [])[1];
  const args = (String(entry || '').match(/^ARGS=(.*)$/m) || [])[1];
  if (!mode || !args) return `${head}下一步：立即调用 /cc-code:${exec}，不要等开发者再输入；它会自动接着做检测与修复，最后在 pr 前停下交报告。`;
  return [
    `${head}执行参数已备好，⛔ 再调用 /cc-code:${exec}，不要等开发者再输入。`,
    '下一步：本轮立即调用 Workflow（后台运行）：scriptPath = .cc-code/.runtime/workflows/chain.workflow.js；' +
      `args = 下面 ARGS 的 JSON 原样，再加 "mode": "${mode}" 与 "scope"（一句本次范围）。调用后直接结束本轮，⛔ 轮询进度。`,
    '完成通知到来后：status 为 pass / fail 且 report 以「## 」开头 → report 就是最终报告，原样转述；只可补两处：有页面改动时在「三、怎么看效果」补改动后的 ASCII 示意，' +
      '「二」里每条补一句业务语言的推荐做法。⛔ 再读 report.json、日志或任何文件。' +
      `status 为 questions → 调用 /cc-code:${exec}，按它的说明回答疑问后续跑；status 为 error → 把 reason 告诉开发者，建议运行 /cc-code:check-fix。`,
    `EXEC=ok mode=${mode}`,
    `ARGS=${args}`,
  ].join('\n');
}
