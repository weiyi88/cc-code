#!/usr/bin/env node
/**
 * H3 收工对账（SubagentStop，只对 pm/uiux/architect/dev/checker/curator）
 *
 * 零 LLM、只读。以 spec-write 台账为唯一事实：
 *   1. 台账存在且至少一条可解析记录，否则无法判定 → 放行。
 *   2. 对「台账里出现过、且属于 spec-write 管辖」的 active/*.md：
 *      当前内容哈希必须等于该文件台账最后一次 after，否则=绕过 spec-write 直接改。
 *   3. 同一文件的连续记录：第 N 条 before 必须等于第 N-1 条 after，否则=并发覆盖。
 * 直接写者（tasks.md 由 tasks-plan.sh 改状态列；gates.md / bugs.md / status.md 由
 * 检测员与主控按规范直接写）不在 spec-write 管辖内，跳过——否则每次合法写入都会误拦。
 * stop_hook_active=true 或该 agent_id 已打回过一次 → 直接放行。
 * 铁律：永远 exit 0；任何异常输出 {}；stdout 只允许一行合法 JSON。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROLES = new Set(['pm', 'uiux', 'architect', 'dev', 'checker', 'curator']);
const DIRECT_WRITER_FILES = new Set(['tasks.md', 'gates.md', 'bugs.md', 'status.md']);
const MAX_REASON = 500;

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

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function cap(text) {
  return text.length > MAX_REASON ? `${text.slice(0, MAX_REASON - 1)}…` : text;
}

function readAttempts(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeAttempts(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
    fs.renameSync(tmp, file);
  } catch { /* 计数写不进去就放弃：宁可少拦，不阻断收工 */ }
}

function parseLedger(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const records = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    if (rec === null || typeof rec !== 'object') continue;
    if (typeof rec.file !== 'string' || typeof rec.after !== 'string') continue;
    records.push(rec);
  }
  return records;
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin() || '{}');
  } catch {
    emit({});
    return;
  }

  if (input.stop_hook_active === true) {
    emit({});
    return;
  }

  const role = normalizeType(input.agent_type);
  if (!ROLES.has(role)) {
    emit({});
    return;
  }

  const root = projectRootOf(input);
  const cc = path.join(root, '.cc-code');
  const activeDir = path.join(cc, 'active');
  if (!fs.existsSync(cc) || !fs.existsSync(activeDir)) {
    emit({});
    return;
  }

  const ledgerFile = path.join(cc, '.runtime', 'spec-write', 'ledger.jsonl');
  if (!fs.existsSync(ledgerFile)) {
    emit({});
    return;
  }

  const records = parseLedger(ledgerFile);
  if (!records.length) {
    emit({});
    return;
  }

  const attemptsFile = path.join(cc, '.runtime', 'hooks', 'stop-attempts.json');
  const attempts = readAttempts(attemptsFile);
  const agentKey = (typeof input.agent_id === 'string' && input.agent_id)
    ? input.agent_id
    : (typeof input.agent_transcript_path === 'string' && input.agent_transcript_path)
      ? input.agent_transcript_path
      : 'unknown';
  if (Number(attempts[agentKey] || 0) >= 1) {
    emit({});
    return;
  }

  const byFile = new Map();
  for (const rec of records) {
    const rel = rec.file.split(path.sep).join('/');
    if (!byFile.has(rel)) byFile.set(rel, []);
    byFile.get(rel).push(rec);
  }

  const problems = [];

  for (const [rel, history] of byFile) {
    if (!rel.startsWith('.cc-code/active/')) continue;
    const base = path.posix.basename(rel);
    if (DIRECT_WRITER_FILES.has(base)) continue;
    for (let i = 1; i < history.length; i++) {
      const prevAfter = history[i - 1].after;
      const currentBefore = history[i].before;
      if (typeof currentBefore === 'string' && currentBefore !== prevAfter) {
        problems.push(`哈希链断裂：active/${base} 第 ${i + 1} 条记录的 before ≠ 上一条 after（疑似并发覆盖）`);
      }
    }
  }

  let entries = [];
  try { entries = fs.readdirSync(activeDir, { withFileTypes: true }); } catch { entries = []; }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    if (DIRECT_WRITER_FILES.has(entry.name)) continue;
    const rel = `.cc-code/active/${entry.name}`;
    const history = byFile.get(rel);
    if (!history || !history.length) continue;
    let content;
    try { content = fs.readFileSync(path.join(activeDir, entry.name), 'utf8'); } catch { continue; }
    if (sha256(content) !== history[history.length - 1].after) {
      problems.push(`未入账变更：active/${entry.name} 当前内容 ≠ 台账最后一次 after（疑似绕过 spec-write 直接改）`);
    }
  }

  if (!problems.length) {
    emit({});
    return;
  }

  attempts[agentKey] = Number(attempts[agentKey] || 0) + 1;
  writeAttempts(attemptsFile, attempts);
  emit({
    decision: 'block',
    reason: cap([...new Set(problems)].join('\n'))
  });
}

try {
  main();
} catch {
  emit({});
}
process.exitCode = 0;