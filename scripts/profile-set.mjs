#!/usr/bin/env node
/**
 * cc-code 场域档案机械写入（零 LLM、零 npm 依赖）
 *
 * 用法:
 *   node profile-set.mjs <project_root> show [键]
 *   node profile-set.mjs <project_root> set <键> <值> [--scope project|personal] [--role 角色] [--dry-run]
 *
 * 作用域:
 *   project（缺省）= <项目>/.cc-code/profile.json（入 git，团队共享）
 *   personal       = ~/.cc-code/profile.json（跟人走，所有项目共用，不入任何仓库）
 *
 * 规则:
 *   ① 键必须已在生效值里存在（防拼错、防发明配置项）
 *   ② 值的类型必须与模板同名键一致（数字 / 布尔 / 字符串 / 数组）
 *   ③ 每次写入在该作用域自己的 change-log 追加一行；随后重建运行时产物
 * 输出: SET=ok scope=<作用域> key=<键> old=<JSON> new=<JSON> role=<角色>
 * 退出码: 0 ok / 1 类型不符或合并失败 / 2 键不存在 / 3 用法错 / 4 档案文件不存在
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mergeProfile, getPath, keyPaths } from './profile-merge.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MERGE = path.join(HERE, 'profile-merge.mjs');
const TEMPLATE = path.join(HERE, '..', 'templates', 'profile.json');

function die(msg, code) {
  process.stderr.write(msg.endsWith('\n') ? msg : msg + '\n');
  process.exit(code);
}

function setPath(obj, dotted, value) {
  const segs = dotted.split('.');
  let cur = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i];
    if (cur[s] === null || typeof cur[s] !== 'object' || Array.isArray(cur[s])) cur[s] = {};
    cur = cur[s];
  }
  cur[segs[segs.length - 1]] = value;
}

function appendChangeLog(dir, row) {
  fs.mkdirSync(dir, { recursive: true });
  const log = path.join(dir, 'change-log.md');
  if (!fs.existsSync(log)) fs.writeFileSync(log, 'F 号 | 日期 | 层 | 文件 | 模块 | 改了什么 | 冲突裁决 | 详情\n');
  fs.appendFileSync(log, row);
}

function sameType(a, b) {
  if (b === undefined) return true;
  if (Array.isArray(b)) return Array.isArray(a);
  if (b === null) return true;
  return typeof a === typeof b;
}

function main() {
  const argv = process.argv.slice(2);
  const root = path.resolve(argv[0] || '.');
  const sub = argv[1];
  const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
  const scope = opt('scope', 'project');
  const role = opt('role', 'owner');
  const dryRun = argv.includes('--dry-run');

  if (!sub || !['show', 'set'].includes(sub)) {
    die('用法: profile-set.mjs <project_root> show [键] | set <键> <值> [--scope project|personal] [--role 角色] [--dry-run]', 3);
  }
  if (!['project', 'personal'].includes(scope)) die(`--scope 只能是 project | personal，收到：${scope}`, 3);

  const personalDir = process.env.CC_CODE_HOME || path.join(os.homedir(), '.cc-code');
  const personalFile = path.join(personalDir, 'profile.json');
  const projectFile = path.join(root, '.cc-code', 'profile.json');
  const targetFile = scope === 'personal' ? personalFile : projectFile;

  if (sub === 'show') {
    const key = argv[2];
    const { merged, meta } = mergeProfile(root);
    if (key) {
      const v = getPath(merged, key);
      if (v === undefined) die(`键不存在：${key}`, 2);
      process.stdout.write(typeof v === 'string' ? v + '\n' : JSON.stringify(v, null, 2) + '\n');
      return;
    }
    process.stdout.write(`hash=${meta.hash} layers=${meta.layers.length}${meta.templateUsed ? ' template-only' : ''}\n`);
    for (const k of [...keyPaths(merged)].sort()) {
      if (k.startsWith('_meta')) continue;
      const v = getPath(merged, k);
      process.stdout.write(`${k}=${typeof v === 'string' ? v : JSON.stringify(v)}\n`);
    }
    return;
  }

  const key = argv[2];
  const raw = argv[3];
  if (!key || raw === undefined) die('用法: profile-set.mjs <project_root> set <键> <值>', 3);
  if (!fs.existsSync(targetFile)) {
    const hint = scope === 'personal'
      ? '个人档案不存在：先跑一次 /cc-code:init（会在 ~/.cc-code/ 建骨架），或手动建 ~/.cc-code/profile.json'
      : '项目档案不存在：先跑一次 /cc-code:init';
    die(hint, 4);
  }

  const { merged } = mergeProfile(root);
  if (getPath(merged, key) === undefined) {
    die(`键不存在：${key}。只许改已存在的键（防拼错）；要新增字段先改 templates/profile.json 与 schema`, 2);
  }
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    value = raw;
  }
  const template = JSON.parse(fs.readFileSync(TEMPLATE, 'utf8'));
  if (!sameType(value, getPath(template, key))) {
    die(`值的类型与模板不一致：${key} 期望 ${Array.isArray(getPath(template, key)) ? '数组' : typeof getPath(template, key)}，收到 ${JSON.stringify(value)}`, 1);
  }
  const old = getPath(merged, key);
  const cfg = JSON.parse(fs.readFileSync(targetFile, 'utf8'));
  setPath(cfg, key, value);
  const next = JSON.stringify(cfg, null, 2) + '\n';

  if (dryRun) {
    process.stdout.write(`SET=dry-run scope=${scope} key=${key} old=${JSON.stringify(old)} new=${JSON.stringify(value)} role=${role}\n`);
    return;
  }

  fs.writeFileSync(targetFile, next);
  const stamp = new Date().toISOString().slice(0, 10);
  const row = `| — | ${stamp} | 场域 | ${scope === 'personal' ? '~/.cc-code/profile.json' : 'profile.json'} | — | ${key}：${JSON.stringify(old)} → ${JSON.stringify(value)} | — | 经 profile-set 写入（scope=${scope} role=${role}，主人明确指令） |\n`;
  appendChangeLog(scope === 'personal' ? personalDir : path.join(root, '.cc-code', 'backup'), row);

  try {
    execFileSync(process.execPath, [MERGE, root], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    die(`写入成功但运行时产物重建失败：${e.message}。跑 node scripts/profile-merge.mjs ${root} 排查`, 1);
  }
  process.stdout.write(`SET=ok scope=${scope} key=${key} old=${JSON.stringify(old)} new=${JSON.stringify(value)} role=${role}\n`);
}

main();