#!/usr/bin/env node
/**
 * H1 注入生效值（SessionStart + SubagentStart）
 *
 * 读 .cc-code/.runtime/profile.effective.md，按 agent_type 取角色节，
 * 经 hookSpecificOutput.additionalContext 注入；节缺失时注入通用摘要（并发 / 轮数 / 注释）。
 * 快照缺失：项目存在 .cc-code 时尝试 profile-merge.mjs --ensure（失败静默）。
 * 铁律：永远 exit 0；任何异常输出 {}；stdout 只允许一行合法 JSON。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_CONTEXT = 800;
const KNOWN_ROLES = new Set([
  'orchestrator', 'pm', 'uiux', 'architect', 'dev', 'checker', 'curator', 'pr', 'deploy'
]);

function emit(obj) {
  process.stdout.write(JSON.stringify(obj));
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function normalizeType(value) {
  return String(value || '').split(':').pop().trim().toLowerCase();
}

function projectRootOf(input) {
  return process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
}

function readEnvFile(file) {
  const out = {};
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return out; }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
      value = value.slice(1, -1);
    }
    out[m[1]] = value;
  }
  return out;
}

function sectionOf(markdown, role) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `## ${role}`);
  if (start < 0) return '';
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i]) || /^#\s/.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start + 1, end).join('\n').trim();
}

function genericSummary(env) {
  const concurrency = env.CC_CODE_CONCURRENCY || '3';
  const rounds = [
    `checkfix ${env.CC_CODE_ROUNDS_CHECKFIX || '3'}`,
    `uiux ${env.CC_CODE_ROUNDS_UIUX || '3'}`,
    `review ${env.CC_CODE_ROUNDS_REVIEW || '3'}`
  ].join(' / ');
  const comments = env.CC_CODE_COMMENTS || 'off';
  return [
    'cc-code 场域档案（生效值，勿猜）：',
    `并发上限：${concurrency}`,
    `轮数：${rounds}`,
    `注释：${comments}`
  ].join('\n');
}

function cap(text) {
  return text.length > MAX_CONTEXT ? `${text.slice(0, MAX_CONTEXT - 1)}…` : text;
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin() || '{}');
  } catch {
    emit({});
    return;
  }

  const event = input.hook_event_name === 'SessionStart' ? 'SessionStart' : 'SubagentStart';
  const root = projectRootOf(input);
  const cc = path.join(root, '.cc-code');
  if (!fs.existsSync(cc)) {
    emit({});
    return;
  }

  let role = normalizeType(input.agent_type);
  if (event !== 'SessionStart' && !KNOWN_ROLES.has(role)) {
    emit({});
    return;
  }

  const runtime = path.join(cc, '.runtime');
  const effectiveFile = path.join(runtime, 'profile.effective.md');
  if (!fs.existsSync(effectiveFile)) {
    const merge = path.join(PLUGIN_ROOT, 'scripts', 'profile-merge.mjs');
    try {
      spawnSync(process.execPath, [merge, root, '--ensure'], {
        stdio: 'ignore',
        timeout: 5000,
        windowsHide: true
      });
    } catch { /* 静默跳过，不阻断 */ }
  }

  let markdown = '';
  try { markdown = fs.readFileSync(effectiveFile, 'utf8'); } catch { markdown = ''; }

  const env = readEnvFile(path.join(runtime, 'profile.env'));
  const concurrency = env.CC_CODE_CONCURRENCY || '3';

  let context = '';
  if (event !== 'SessionStart' && markdown) {
    const section = sectionOf(markdown, role);
    if (section) {
      context = [
        `cc-code 场域档案（${role} 生效值，勿猜）｜并发上限：${concurrency}`,
        section
      ].join('\n');
    }
  }
  if (!context) {
    context = genericSummary({ ...env, CC_CODE_CONCURRENCY: concurrency });
  }

  emit({
    hookSpecificOutput: {
      hookEventName: event,
      additionalContext: cap(context)
    }
  });
}

try {
  main();
} catch {
  emit({});
}
process.exitCode = 0;