// 确认包闸门（零 LLM）：钩子 PreToolUse(plan-check) / PostToolUse(plan-approved) 与 state.mjs submit 共用，保证两条入口判定完全相同。
//   checkGate(root, text, state)  按当前链路检查确认包：spec.mjs check-plan + 链路一致性；不改任何东西
//   applyGate(root, text)         spec.mjs apply-plan（写需求、存档、base.json）+ state.mjs approve <执行>
//   denyText(reasons) / nextText(exec, archive)   两条入口共用的提示文字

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
  return { ok: true, exec, archive };
}

export function denyText(reasons) {
  return `cc-code 确认包没通过检查，补齐后再提交（格式见插件 templates/plan.md）：\n${reasons.map(x => `- ${x}`).join('\n')}`;
}

export function nextText(exec, archive) {
  return `cc-code：确认包已批准，需求文件已写入（存档 ${archive}）。下一步：立即调用 /cc-code:${exec}，不要等开发者再输入；它会自动接着做检测与修复，最后在 pr 前停下交报告。`;
}
