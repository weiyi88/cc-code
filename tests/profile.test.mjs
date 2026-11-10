#!/usr/bin/env node
/**
 * 场域档案自测 — profile-merge.mjs / profile-lint.mjs / profile-set.mjs（零依赖）
 * 用法: node tests/profile.test.mjs   全过打印 PASS，任一失败非零退出。
 * 个人档案用临时 CC_CODE_HOME 隔离，绝不读写真实的 ~/.cc-code。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MERGE = path.join(ROOT, 'scripts', 'profile-merge.mjs');
const LINT = path.join(ROOT, 'scripts', 'profile-lint.mjs');
const SET = path.join(ROOT, 'scripts', 'profile-set.mjs');
const TEMPLATE = path.join(ROOT, 'templates', 'profile.json');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e.message}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, b, m) { assert(a === b, `${m || 'eq'}: 实际 ${JSON.stringify(a)} 期望 ${JSON.stringify(b)}`); }

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-'));
let n = 0;

function run(file, args, env = {}) {
  return spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
}
function project(withProfile = true) {
  const root = path.join(TMP, `p${++n}`);
  fs.mkdirSync(path.join(root, '.cc-code'), { recursive: true });
  if (withProfile) fs.copyFileSync(TEMPLATE, path.join(root, '.cc-code', 'profile.json'));
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, '.cc-code'), { recursive: true });
  return { root, home };
}
function effective(root) {
  return JSON.parse(fs.readFileSync(path.join(root, '.cc-code', '.runtime', 'profile.effective.json'), 'utf8'));
}

test('无项目档案时按模板运行（template-only）', () => {
  const { root, home } = project(false);
  const r = run(MERGE, [root], { CC_CODE_HOME: path.join(home, '.cc-code') });
  eq(r.status, 0, `exit ${r.status} ${r.stderr}`);
  assert(r.stdout.includes('PROFILE=template-only'), r.stdout);
  eq(effective(root).workflow.concurrency, 3, '模板缺省并发');
  assert(fs.existsSync(path.join(root, '.cc-code', '.runtime', 'profile.env')), 'profile.env 未生成');
  assert(fs.existsSync(path.join(root, '.cc-code', '.runtime', 'profile.effective.md')), 'effective.md 未生成');
});

test('个人覆盖基准；个人不能覆盖团队策略键', () => {
  const { root, home } = project(true);
  const personalDir = path.join(home, '.cc-code');
  fs.writeFileSync(path.join(personalDir, 'profile.json'), JSON.stringify({
    schemaVersion: 1,
    workflow: { concurrency: 7 },
    stack: { frontend: { family: 'antd' } }
  }));
  const r = run(MERGE, [root], { CC_CODE_HOME: personalDir });
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('PROFILE=ok'), r.stdout);
  eq(effective(root).workflow.concurrency, 7, '个人覆盖并发');
  eq(effective(root).stack.frontend.family, 'shadcn', '团队策略键只认项目档案');
  assert(r.stderr.includes('stack.frontend.family'), `忽略告警缺失：${r.stderr}`);
});

test('lint 通过默认档案', () => {
  const { root, home } = project(true);
  run(MERGE, [root], { CC_CODE_HOME: path.join(home, '.cc-code') });
  const r = run(LINT, [root]);
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('LINT=ok'), r.stdout);
});

test('lint 拦非法枚举', () => {
  const { root, home } = project(true);
  run(MERGE, [root], { CC_CODE_HOME: path.join(home, '.cc-code') });
  const f = path.join(root, '.cc-code', '.runtime', 'profile.effective.json');
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  j.coding.comments = 'yes';
  fs.writeFileSync(f, JSON.stringify(j, null, 2));
  const r = run(LINT, [root]);
  eq(r.status, 1, '应失败');
  assert(r.stderr.includes('coding.comments'), r.stderr);
});

test('set project：写项目档案 + 重建快照 + 项目 change-log', () => {
  const { root, home } = project(true);
  const personalDir = path.join(home, '.cc-code');
  run(MERGE, [root], { CC_CODE_HOME: personalDir });
  const r = run(SET, [root, 'set', 'workflow.concurrency', '5', '--role', 'owner'], { CC_CODE_HOME: personalDir });
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('SET=ok scope=project'), r.stdout);
  eq(effective(root).workflow.concurrency, 5, '快照已更新');
  const log = fs.readFileSync(path.join(root, '.cc-code', 'backup', 'change-log.md'), 'utf8');
  assert(log.includes('workflow.concurrency'), log);
  assert(!fs.existsSync(path.join(personalDir, 'profile.json')), 'set project 不应创建个人档案');
});

test('set personal：只写个人档案 + 个人 change-log', () => {
  const { root, home } = project(true);
  const personalDir = path.join(home, '.cc-code');
  fs.writeFileSync(path.join(personalDir, 'profile.json'), '{"schemaVersion":1}');
  const before = fs.readFileSync(path.join(root, '.cc-code', 'profile.json'), 'utf8');
  const r = run(SET, [root, 'set', 'workflow.concurrency', '9', '--scope', 'personal'], { CC_CODE_HOME: personalDir });
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('SET=ok scope=personal'), r.stdout);
  eq(effective(root).workflow.concurrency, 9, '快照已更新');
  eq(fs.readFileSync(path.join(root, '.cc-code', 'profile.json'), 'utf8'), before, '项目档案不能被动过');
  const log = fs.readFileSync(path.join(personalDir, 'change-log.md'), 'utf8');
  assert(log.includes('workflow.concurrency'), log);
});

test('set 拒绝未知键', () => {
  const { root, home } = project(true);
  const personalDir = path.join(home, '.cc-code');
  run(MERGE, [root], { CC_CODE_HOME: personalDir });
  const r = run(SET, [root, 'set', 'workflow.typo', '1'], { CC_CODE_HOME: personalDir });
  eq(r.status, 2, '应 exit 2');
});

test('set 拒绝类型不符', () => {
  const { root, home } = project(true);
  const personalDir = path.join(home, '.cc-code');
  run(MERGE, [root], { CC_CODE_HOME: personalDir });
  const r = run(SET, [root, 'set', 'workflow.concurrency', '"high"'], { CC_CODE_HOME: personalDir });
  eq(r.status, 1, '应 exit 1');
});

test('set 没有项目档案时拒绝（project scope）', () => {
  const { root, home } = project(false);
  const r = run(SET, [root, 'set', 'workflow.concurrency', '1'], { CC_CODE_HOME: path.join(home, '.cc-code') });
  eq(r.status, 4, '应 exit 4');
});

const failed = fail > 0;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(failed ? 1 : 0);