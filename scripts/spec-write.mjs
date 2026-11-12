#!/usr/bin/env node
/**
 * cc-code spec-write — active 规格的机械写入器（零 LLM、零 npm 依赖）
 *
 * 用法: node spec-write.mjs <project_root> <subcommand> [flags]
 *   --role 必填: pm|uiux|architect|orchestrator；文件-角色映射:
 *     pm→prd.md  uiux→ux.md,design.md  architect→project.md,tasks.md,data.md,api.md,contract.md  orchestrator→status.md
 *     change-log / retired 跟随其来源文件的角色。
 *   --file 接受扁平名（prd.md）或 active 下相对路径（modules/AA-模块/prd.md、pages/PM-页/ux.md、global/prd.md）。
 * 子命令:
 *   create-file --file modules/AA-模块/contract.md --stdin
 *       新建文件（已存在则拒绝）；自动建父目录，原子写并入台账。
 *   replace-section --file prd.md --heading "一、模块清单" --stdin
 *       内容只经标准输入传入，不落草稿文件（1.25.0 起不再支持 --content-file）。
 *       精确标题定位小节，替换标题行之后的内容，其余文本原样保留。
 *   upsert-row --file tasks.md [--table-heading "任务表"] --key-col 任务号 --key T-LG-1 --cells "MVP|登录|…|—|待做"
 *       键命中→就地改写该行；未命中→表末追加。永远不产生重复键。
 *   set-status --file status.md --field 风格 --value "已锁"
 *       只改白名单字段：status.md 的坐标行 / design.md 第0章的状态三行。
 *   next-batch
 *       扫 backup/change-log.md 全文（不分层）最大 F-n，回 NEXT-F=F-<max+1>。
 *   append-log --cells "F-4|2026-11-06|L1|prd.md|登录|新增规则|共存|—"
 *       向 backup/change-log.md 追加一行；同 F 号已存在→拒绝，整行完全相同→幂等跳过。
 *   retire-lines --file ux.md (--lines-file f | --line N …)
 *       先把命中行原文追加 backup/retired/<源文件>.md，再从 active 删除；任一行不唯一→整体拒绝。
 * 通用: 临时文件+rename 原子写；原文件先备份到 .cc-code/.runtime/spec-write/backups/（每文件滚动留最近 3 份）；
 *   拒绝非法 UTF-8 与 U+FFFD；存在 .cc-code/.runtime/plan-lock 时拒绝一切 active 写
 *   （runtime/backup 写放行）。active 写成功后自动跑 spec-lint draft 并回报结果，不自动清理。
 * 并发: 每个目标文件一把锁（.cc-code/.runtime/spec-write/locks/），read-modify-write 全程持锁，
 *   持锁后重新读取目标文件；抢锁最多等 5 秒，超时 REFUSED 退出 1；持锁进程死亡或锁超过 30 秒视为残留，自动接管。
 * 台账: 每次成功写入向 .cc-code/.runtime/spec-write/ledger.jsonl 追加一行（时间/角色/文件/操作/改前哈希/改后哈希）。
 * 退出码: 0 成功 / 1 拒绝（角色、锁、歧义、校验）/ 2 用法错误。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const rootArg = argv.shift();
if (!rootArg) usageFail('缺少 project root');
const root = path.resolve(rootArg);
const cmd = argv.shift();
const ACTIVE = path.join(root, '.cc-code', 'active');
const BACKUP = path.join(root, '.cc-code', 'backup');
const RUNTIME = path.join(root, '.cc-code', '.runtime');
const CHANGE_LOG = path.join(BACKUP, 'change-log.md');
const LOG_HEADER = [
  '| F 号 | 日期 | 层 | 文件 | 模块 | 改了什么 | 冲突裁决 | 详情 |',
  '| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |',
].join('\n');

const ROLE_FILES = {
  pm: ['prd.md'],
  uiux: ['ux.md', 'design.md'],
  architect: ['project.md', 'tasks.md', 'data.md', 'api.md', 'contract.md'],
  orchestrator: ['status.md'],
};
const ACTIVE_FILES = Object.values(ROLE_FILES).flat();
const WRITE_KINDS = new Set(ACTIVE_FILES);

/** 目录化路径只认 active 下的相对路径，且文件名必须是已登记的写入类型。 */
function normalizeRel(name) {
  const rel = String(name).split(path.sep).join('/').replace(/^\.\//, '');
  if (rel.startsWith('/') || rel.split('/').includes('..')) {
    usageFail(`--file 只许 active 下的相对路径（收到 ${name}）`);
  }
  const base = rel.split('/').pop();
  if (!WRITE_KINDS.has(base)) {
    usageFail(`--file 只许 ${ACTIVE_FILES.join(', ')} 及其目录化路径（收到 ${name}）`);
  }
  return rel;
}

function usageFail(msg) { console.error(`USAGE-ERROR ${msg}`); process.exit(2); }
function refuse(msg) { console.log(`REFUSED ${msg}`); process.exit(1); }
function ok(msg) { console.log(msg); process.exit(0); }

const flags = {};
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) usageFail(`未知参数 ${argv[i]}`);
  const k = argv[i].slice(2);
  if (k === 'stdin' || k === 'no-lint') { flags[k] = true; continue; }
  const v = argv[++i];
  if (v === undefined) usageFail(`--${k} 缺值`);
  if (flags[k] === undefined) flags[k] = v;
  else if (Array.isArray(flags[k])) flags[k].push(v);
  else flags[k] = [flags[k], v];
}
if (!cmd) usageFail('缺少子命令');
const SUBS = ['create-file', 'replace-section', 'upsert-row', 'set-status', 'next-batch', 'append-log', 'retire-lines'];
if (!SUBS.includes(cmd)) usageFail(`未知子命令 ${cmd}（只许 ${SUBS.join(',')}）`);
const role = flags.role;
if (!role || !ROLE_FILES[role]) usageFail('--role 必填且只许 pm|uiux|architect|orchestrator');
if (!fs.existsSync(ACTIVE)) usageFail(`不是 cc-code 项目（没有 ${ACTIVE}）`);

function roleOfFile(name) {
  const base = String(name).split('/').pop();
  for (const [r, list] of Object.entries(ROLE_FILES)) if (list.includes(base)) return r;
  return null;
}
function checkRole(name) {
  const owner = roleOfFile(name);
  if (!owner) refuse(`${name} 不在可写清单 ${ACTIVE_FILES.join(',')} 里`);
  if (owner !== role) refuse(`角色 ${role} 无权写 ${name}（它归 ${owner} 写）`);
}

function decodeStrict(buf, label) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    if (text.includes('\uFFFD')) refuse(`${label} 含 U+FFFD 替换字符（编码已损坏），拒绝写入`);
    return text;
  } catch { refuse(`${label} 不是合法 UTF-8，拒绝写入`); }
}

function readStrict(fp, label) {
  let buf;
  try { buf = fs.readFileSync(fp); } catch { refuse(`${label || fp} 不可读`); }
  return decodeStrict(buf, label || fp);
}

const BACKUP_KEEP = 3;

const LOCK_DIR = path.join(RUNTIME, 'spec-write', 'locks');
const LEDGER_FILE = path.join(RUNTIME, 'spec-write', 'ledger.jsonl');
const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 30000;
const LOCK_RETRY_MS = 25;

let heldLock = null;
process.on('exit', () => { releaseHeldLock(); });

function releaseHeldLock() {
  if (!heldLock) return;
  const { lockPath, raw } = heldLock;
  heldLock = null;
  try {
    if (fs.readFileSync(lockPath, 'utf8') === raw) fs.rmSync(lockPath, { force: true });
  } catch { /* 已被接管或不存在，不误删别人的锁 */ }
}

function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function sha256(text) { return crypto.createHash('sha256').update(text, 'utf8').digest('hex'); }

function appendLedger(fp, action, beforeText, afterText) {
  try {
    fs.mkdirSync(path.dirname(LEDGER_FILE), { recursive: true });
    fs.appendFileSync(LEDGER_FILE, JSON.stringify({
      time: new Date().toISOString(),
      role,
      file: path.relative(root, fp).split(path.sep).join('/'),
      action,
      before: sha256(beforeText),
      after: sha256(afterText),
    }) + '\n');
  } catch (e) {
    console.error(`LEDGER-WARN 写入台账失败: ${e.message}`);
  }
}

function lockPathFor(fp) {
  return path.join(LOCK_DIR, `${path.basename(fp)}.${sha256(path.resolve(fp)).slice(0, 16)}.lock`);
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (e) { return e.code === 'EPERM'; }
}

function parseLock(raw) {
  try {
    const o = JSON.parse(raw);
    return { pid: Number(o.pid) || 0, ts: Number(o.ts) || 0 };
  } catch { return { pid: 0, ts: 0 }; }
}

function tryCreateLock(lockPath) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  let fd;
  try { fd = fs.openSync(lockPath, 'wx'); }
  catch (e) { if (e.code === 'EEXIST') return null; throw e; }
  const raw = JSON.stringify({ pid: process.pid, ts: Date.now() });
  try { fs.writeFileSync(fd, raw); }
  finally { fs.closeSync(fd); }
  return raw;
}

function acquireLock(fp) {
  const lockPath = lockPathFor(fp);
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const own = tryCreateLock(lockPath);
    if (own !== null) { heldLock = { lockPath, raw: own }; return lockPath; }
    let raw = null;
    try { raw = fs.readFileSync(lockPath, 'utf8'); } catch { /* 刚被持有者释放 */ }
    if (raw !== null) {
      const info = parseLock(raw);
      const stale = !pidAlive(info.pid) || Date.now() - info.ts > LOCK_STALE_MS;
      if (stale) {
        const stealPath = `${lockPath}.steal-${process.pid}-${Date.now()}`;
        let moved = false;
        try { fs.renameSync(lockPath, stealPath); moved = true; } catch { /* 被别的进程抢先 */ }
        if (moved) {
          let grabbed = null;
          try { grabbed = fs.readFileSync(stealPath, 'utf8'); } catch { /* 无内容=已损坏锁 */ }
          if (grabbed === raw) { fs.rmSync(stealPath, { force: true }); continue; }
          try { fs.linkSync(stealPath, lockPath); } catch { /* 已有新锁，放回失败也无害 */ }
          fs.rmSync(stealPath, { force: true });
        }
      }
    }
    if (Date.now() >= deadline) refuse(`抢锁超时（>${LOCK_WAIT_MS}ms）目标 ${path.relative(root, fp) || fp} 仍被占用，拒绝写入`);
    sleepSync(LOCK_RETRY_MS);
  }
}

function withLock(fp, fn) {
  acquireLock(fp);
  try { return fn(); }
  finally { releaseHeldLock(); }
}

function backupFile(fp) {
  const dir = path.join(RUNTIME, 'spec-write', 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const rel = path.relative(root, fp).replace(/[\\/]/g, '__');
  fs.copyFileSync(fp, path.join(dir, `${rel}.${ts}.bak`));
  // 每个文件只滚动保留最近 BACKUP_KEEP 份（时间戳按字典序即时间序）
  const mine = fs.readdirSync(dir).filter((f) => f.startsWith(`${rel}.`) && f.endsWith('.bak')).sort();
  for (const f of mine.slice(0, Math.max(0, mine.length - BACKUP_KEEP))) fs.rmSync(path.join(dir, f), { force: true });
}

function writeAtomic(fp, text, action, beforeText) {
  const tmp = `${fp}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, fp);
  appendLedger(fp, action, beforeText === undefined ? '' : beforeText, text);
}

function checkLock() {
  if (fs.existsSync(path.join(RUNTIME, 'plan-lock'))) refuse('plan-lock 存在（.cc-code/.runtime/plan-lock），拒绝一切 active 写入');
}

function readInput() {
  if (!flags.stdin) usageFail('需要 --stdin 提供内容（内容直接经标准输入传入，不落草稿文件）');
  return decodeStrict(fs.readFileSync(0), 'stdin');
}

function resolveActive(name) {
  if (!name) usageFail('需要 --file');
  return path.join(ACTIVE, normalizeRel(name));
}

function runLint(name) {
  if (flags['no-lint']) return;
  const r = spawnSync(process.execPath, [path.join(PLUGIN_DIR, 'spec-lint.mjs'), root, '--mode', 'draft'], { encoding: 'utf8' });
  const lines = (r.stdout || '').split('\n').filter(Boolean);
  const mine = lines.filter((l) => l.startsWith('VIOLATION') && l.includes(' ' + name + ':'));
  const sum = lines.find((l) => l.startsWith('LINT=')) || 'LINT=?';
  console.log(`LINT-DRAFT ${sum}`);
  for (const l of mine) console.log(`LINT-DRAFT ${l}`);
}

function normalizeHeading(h) { return h.replace(/^#+\s*/, '').trim(); }

function findHeadings(lines, heading) {
  const want = normalizeHeading(heading);
  const hits = [];
  lines.forEach((l, i) => {
    const m = l.match(/^(#{1,6})\s+(.*?)\s*$/);
    if (m && m[2] === want) hits.push({ line: i, level: m[1].length });
  });
  return hits;
}

function compose(before, headingLine, body, after) {
  const b = [...before];
  while (b.length && b[b.length - 1] === '') b.pop();
  const a = [...after];
  while (a.length && a[0] === '') a.shift();
  return [...b, headingLine, '', ...body, '', ...a].join('\n').replace(/\s*$/, '\n');
}

if (cmd === 'create-file') {
  const fp = resolveActive(flags.file);
  checkRole(flags.file);
  checkLock();
  if (fs.existsSync(fp)) refuse(`${flags.file} 已存在；改写请用 replace-section`);
  const text = readInput().replace(/\s*$/, '\n');
  if (!text.trim()) refuse('内容为空，拒绝创建');
  withLock(fp, () => {
    checkLock();
    if (fs.existsSync(fp)) refuse(`${flags.file} 已存在；改写请用 replace-section`);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    writeAtomic(fp, text, 'create-file', '');
    console.log(`WRITE create-file ${flags.file}`);
    runLint(flags.file);
  });
  process.exit(0);
}

if (cmd === 'replace-section') {
  const fp = resolveActive(flags.file);
  checkRole(flags.file);
  checkLock();
  if (!fs.existsSync(fp)) refuse(`${flags.file} 不存在`);
  if (!flags.heading) usageFail('需要 --heading');
  const content = readInput().split('\n').map((l) => l.replace(/\s+$/, '')).filter((l, i, a) => !(l === '' && a[i - 1] === ''));
  while (content.length && content[content.length - 1] === '') content.pop();
  let where = 0;
  withLock(fp, () => {
    checkLock();
    if (!fs.existsSync(fp)) refuse(`${flags.file} 不存在`);
    const text = readStrict(fp);
    const lines = text.split('\n');
    const hits = findHeadings(lines, flags.heading);
    if (hits.length === 0) refuse(`标题「${flags.heading}」不存在`);
    if (hits.length > 1) refuse(`标题「${flags.heading}」命中 ${hits.length} 处（行 ${hits.map((h) => h.line + 1).join(',')}），拒绝歧义`);
    const h = hits[0];
    let end = lines.length;
    for (let i = h.line + 1; i < lines.length; i++) {
      const m = lines[i].match(/^(#{1,6})\s/);
      if (m && m[1].length <= h.level) { end = i; break; }
    }
    const before = lines.slice(0, h.line);
    const after = lines.slice(end);
    while (after.length && after[0] === '') after.shift();
    const next = compose(before, lines[h.line], content, after);
    backupFile(fp);
    writeAtomic(fp, next, 'replace-section', text);
    where = h.line + 1;
  });
  console.log(`WRITE replace-section ${flags.file}:${where} heading="${normalizeHeading(flags.heading)}"`);
  runLint(flags.file);
  process.exit(0);
}

function parseTableBlock(lines) {
  const tables = [];
  let cur = null;
  lines.forEach((l, i) => {
    if (/^\s*\|/.test(l)) {
      if (!cur) cur = { start: i, rows: [] };
      cur.rows.push({ line: i, raw: l.trim() });
    } else if (cur) { tables.push(cur); cur = null; }
  });
  if (cur) tables.push(cur);
  const cells = (raw) => { const p = raw.split('|'); p.shift(); p.pop(); return p.map((c) => c.trim()); };
  return tables.map((t) => ({ ...t, header: cells(t.rows[0].raw) }));
}

if (cmd === 'upsert-row') {
  const fp = resolveActive(flags.file);
  checkRole(flags.file);
  checkLock();
  if (!fs.existsSync(fp)) refuse(`${flags.file} 不存在`);
  if (!flags['key-col'] || flags.key === undefined || !flags.cells) usageFail('需要 --key-col --key --cells');
  const newCells = flags.cells.split('|').map((c) => c.trim());
  if (newCells.some((c) => c.includes('|'))) refuse('单元格不允许包含 |');
  let msg = '';
  withLock(fp, () => {
    checkLock();
    if (!fs.existsSync(fp)) refuse(`${flags.file} 不存在`);
    const text = readStrict(fp);
    const lines = text.split('\n');
    const tables = parseTableBlock(lines);
    let target = null;
    if (flags['table-heading']) {
      const hits = findHeadings(lines, flags['table-heading']);
      if (hits.length !== 1) refuse(`表标题「${flags['table-heading']}」命中 ${hits.length} 处，拒绝歧义`);
      const after = tables.filter((t) => t.start > hits[0].line);
      if (!after.length) refuse(`标题「${flags['table-heading']}」之后没有表格`);
      target = after[0];
      if (!target.header.includes(flags['key-col'])) refuse(`该表没有键列「${flags['key-col']}」`);
    } else {
      const matches = tables.filter((t) => t.header.includes(flags['key-col']));
      if (matches.length === 0) refuse(`没有表头含键列「${flags['key-col']}」的表`);
      if (matches.length > 1) refuse(`键列「${flags['key-col']}」命中 ${matches.length} 张表，请用 --table-heading 指定，拒绝歧义`);
      target = matches[0];
    }
    const ci = target.header.indexOf(flags['key-col']);
    if (newCells.length !== target.header.length) refuse(`cells ${newCells.length} 列 ≠ 表头 ${target.header.length} 列`);
    if (newCells[ci] !== String(flags.key)) refuse(`cells 第 ${ci + 1} 列「${newCells[ci]}」必须等于 --key「${flags.key}」（键列单元格由 cells 提供）`);
    const key = flags.key;
    const hitRows = target.rows.filter((r) => !isSepRow(r.raw) && cellsOf(r.raw)[ci] === String(key));
    if (hitRows.length > 1) refuse(`键「${key}」命中 ${hitRows.length} 行，拒绝歧义`);
    const newRow = `| ${newCells.map((c) => c.replace(/^`|`$/g, '')).join(' | ')} |`;
    let out;
    if (hitRows.length === 1) {
      out = lines.slice();
      out[hitRows[0].line] = newRow;
      msg = `WRITE upsert-row ${flags.file}:${hitRows[0].line + 1} key="${key}" action=updated`;
    } else {
      out = lines.slice();
      out.splice(target.rows[target.rows.length - 1].line + 1, 0, newRow);
      msg = `WRITE upsert-row ${flags.file} key="${key}" action=appended`;
    }
    backupFile(fp);
    writeAtomic(fp, out.join('\n'), 'upsert-row', text);
  });
  console.log(msg);
  runLint(flags.file);
  process.exit(0);
}

function cellsOf(raw) { const p = raw.split('|'); p.shift(); p.pop(); return p.map((c) => c.trim()); }
function isSepRow(raw) { const cs = cellsOf(raw); return cs.length > 0 && cs.every((c) => /^:?-+:?$/.test(c)); }

const STATUS_FIELDS = ['当前流程 / 步骤', '当前聚焦模块', '正在处理的 Issue', '风格', '开发', '检测'];
const DESIGN_FIELDS = ['状态', '锁定日期', '本次改版范围'];

if (cmd === 'set-status') {
  const fp = resolveActive(flags.file);
  checkRole(flags.file);
  checkLock();
  if (!fs.existsSync(fp)) refuse(`${flags.file} 不存在`);
  if (!flags.field || flags.value === undefined) usageFail('需要 --field --value');
  const allowed = flags.file === 'status.md' ? STATUS_FIELDS : flags.file === 'design.md' ? DESIGN_FIELDS : null;
  if (!allowed) refuse(`set-status 只支持 status.md / design.md`);
  if (!allowed.includes(flags.field)) refuse(`字段「${flags.field}」不在白名单 [${allowed.join(', ')}]`);
  if (/[\n|]/.test(flags.value)) refuse('--value 不允许换行或 |');
  let where = 0;
  withLock(fp, () => {
    checkLock();
    if (!fs.existsSync(fp)) refuse(`${flags.file} 不存在`);
    const text = readStrict(fp);
    const lines = text.split('\n');
    const hits = [];
    lines.forEach((l, i) => {
      if (flags.file === 'status.md') {
        const m = l.match(/^\s*\*\s+\*\*(.+?)：?\*\*\s*(.*)$/);
        if (m && m[1].trim() === flags.field) hits.push({ line: i, kind: 'bullet' });
      } else {
        const m = l.match(/^\s*\|\s*\**(.+?)\**\s*\|/);
        if (m && m[1].trim() === flags.field) hits.push({ line: i, kind: 'table' });
      }
    });
    if (hits.length === 0) refuse(`字段「${flags.field}」不存在`);
    if (hits.length > 1) refuse(`字段「${flags.field}」命中 ${hits.length} 处，拒绝歧义`);
    const h = hits[0];
    const out = lines.slice();
    out[h.line] = h.kind === 'bullet'
      ? out[h.line].replace(/(\*\*.+?\*\*).*/, `$1 ${flags.value}`)
      : out[h.line].replace(/^(\s*\|\s*\**.+?\**\s*\|).*/, `$1 ${flags.value} |`);
    backupFile(fp);
    writeAtomic(fp, out.join('\n'), 'set-status', text);
    where = h.line + 1;
  });
  console.log(`WRITE set-status ${flags.file}:${where} field="${flags.field}"`);
  runLint(flags.file);
  process.exit(0);
}

if (cmd === 'next-batch') {
  let text = '', rows = 0;
  if (fs.existsSync(CHANGE_LOG)) {
    text = readStrict(CHANGE_LOG);
    rows = text.split('\n').filter((l) => /^\s*\|\s*F-\d+/.test(l)).length;
  }
  let max = 0;
  for (const m of text.matchAll(/F-(\d+)/g)) max = Math.max(max, +m[1]);
  ok(`NEXT-F=F-${max + 1} max-f=F-${max} rows=${rows}（全局扫全部层，不只 L1）`);
}

if (cmd === 'append-log') {
  if (!flags.cells) usageFail('需要 --cells "F-n|日期|层|文件|模块|改了什么|冲突裁决|详情"');
  const cs = flags.cells.split('|').map((c) => c.trim());
  if (cs.length !== 8) refuse(`append-log 需要 8 列（F 号|日期|层|文件|模块|改了什么|冲突裁决|详情），得到 ${cs.length}`);
  const srcFile = cs[3];
  const owner = roleOfFile(srcFile);
  if (owner && owner !== role) refuse(`日志行来源文件 ${srcFile} 归 ${owner} 写，与 --role ${role} 不符`);
  let msg = '';
  withLock(CHANGE_LOG, () => {
    const text = fs.existsSync(CHANGE_LOG) ? readStrict(CHANGE_LOG) : LOG_HEADER + '\n';
    const lines = text.split('\n');
    const row = `| ${cs.join(' | ')} |`;
    if (lines.includes(row)) { msg = 'APPEND deduped（整行已存在，幂等跳过）'; return; }
    const dupF = lines.filter((l) => /^\s*\|\s*F-\d+/.test(l) && cellsOf(l)[0] === cs[0]);
    if (dupF.length) refuse(`F 号「${cs[0]}」已有 ${dupF.length} 行记录，拒绝重复编号`);
    backupFile(CHANGE_LOG);
    let end = lines.length;
    for (let i = lines.length - 1; i >= 0; i--) if (/^\s*\|/.test(lines[i])) { end = i + 1; break; }
    lines.splice(end, 0, row);
    writeAtomic(CHANGE_LOG, lines.join('\n').replace(/\s*$/, '\n'), 'append-log', text);
    msg = `APPEND ${path.relative(root, CHANGE_LOG)} f="${cs[0]}"`;
  });
  ok(msg);
}

if (cmd === 'retire-lines') {
  const fp = resolveActive(flags.file);
  checkRole(flags.file);
  checkLock();
  if (!fs.existsSync(fp)) refuse(`${flags.file} 不存在`);
  let fixedTargets = null;
  if (flags['lines-file']) {
    fixedTargets = readStrict(path.resolve(flags['lines-file']), 'lines-file').split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l !== '');
  } else if (!flags.line) usageFail('需要 --lines-file 或 --line');
  let removed = 0;
  let retiredRel = '';
  withLock(fp, () => {
    checkLock();
    if (!fs.existsSync(fp)) refuse(`${flags.file} 不存在`);
    const text = readStrict(fp);
    const lines = text.split('\n');
    let targets = fixedTargets;
    if (targets === null) {
      const arr = Array.isArray(flags.line) ? flags.line : [flags.line];
      targets = [];
      for (const lineArg of arr) {
        const idx = parseInt(lineArg, 10);
        if (!idx || idx < 1 || idx > lines.length) usageFail(`--line ${lineArg} 越界`);
        targets.push(lines[idx - 1].replace(/\s+$/, ''));
      }
    }
    if (!targets.length) refuse('没有要退役的行');
    const removeAt = [];
    for (const t of targets) {
      const at = [];
      lines.forEach((l, i) => { if (l.replace(/\s+$/, '') === t) at.push(i); });
      if (at.length === 0) refuse(`行「${t.slice(0, 60)}」在 ${flags.file} 中不存在，整体拒绝`);
      if (at.length > 1) refuse(`行「${t.slice(0, 60)}」命中 ${at.length} 处，拒绝歧义`);
      removeAt.push(at[0]);
    }
    const retiredDir = path.join(BACKUP, 'retired');
    fs.mkdirSync(retiredDir, { recursive: true });
    const retiredFp = path.join(retiredDir, flags.file);
    const date = new Date().toISOString().slice(0, 10);
    const block = [`<!-- retired ${date} role=${role} source=active/${flags.file} -->`, ...targets].join('\n') + '\n';
    fs.appendFileSync(retiredFp, (fs.existsSync(retiredFp) && fs.readFileSync(retiredFp, 'utf8').trim() ? '\n' : '') + block);
    const keep = lines.filter((l, i) => !removeAt.includes(i));
    backupFile(fp);
    writeAtomic(fp, keep.join('\n'), 'retire-lines', text);
    backupFile(retiredFp);
    removed = targets.length;
    retiredRel = path.relative(root, retiredFp);
  });
  console.log(`WRITE retire-lines ${flags.file} removed=${removed} retired=${retiredRel}`);
  runLint(flags.file);
  process.exit(0);
}
