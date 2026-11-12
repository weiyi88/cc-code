#!/usr/bin/env node
/**
 * H2 改写并发值（PreToolUse，matcher 只匹配 Workflow）
 *
 * 档案生效值来源与 tasks-plan.sh concurrency 同一处：.cc-code/.runtime/profile.env
 * 的 CC_CODE_CONCURRENCY；缺失或非法回退 3。此处不启动 node 合并（避免额外进程）。
 * updatedInput 必须整体替换 tool_input：展开原输入，只覆盖 args.concurrency。
 * 铁律：永远 exit 0；任何异常输出 {}；stdout 只允许一行合法 JSON。
 */
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_CONCURRENCY = 3;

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

function projectRootOf(input) {
  return process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readConcurrency(root) {
  const envFile = path.join(root, '.cc-code', '.runtime', 'profile.env');
  let text = '';
  try { text = fs.readFileSync(envFile, 'utf8'); } catch { return DEFAULT_CONCURRENCY; }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?CC_CODE_CONCURRENCY=(.*)$/);
    if (!m) continue;
    let value = m[1].trim();
    if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
      value = value.slice(1, -1);
    }
    const parsed = Number.parseInt(value, 10);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
    return DEFAULT_CONCURRENCY;
  }
  return DEFAULT_CONCURRENCY;
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin() || '{}');
  } catch {
    emit({});
    return;
  }

  if (input.tool_name !== 'Workflow') {
    emit({});
    return;
  }

  const toolInput = input.tool_input;
  if (!isPlainObject(toolInput) || !isPlainObject(toolInput.args)) {
    emit({});
    return;
  }

  const concurrency = readConcurrency(projectRootOf(input));
  emit({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      updatedInput: {
        ...toolInput,
        args: { ...toolInput.args, concurrency }
      }
    }
  });
}

try {
  main();
} catch {
  emit({});
}
process.exitCode = 0;