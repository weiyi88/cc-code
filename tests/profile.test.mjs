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

const TASKS_PLAN = path.join(ROOT, 'scripts', 'tasks-plan.sh');
function envFile(root) { return path.join(root, '.cc-code', '.runtime', 'profile.env'); }
function runHome(file, args, home) {
  return spawnSync(process.execPath, [file, ...args], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, CC_CODE_HOME: '' }
  });
}
function bump(file) {
  const t = new Date(Date.now() + 5000);
  fs.utimesSync(file, t, t);
}

test('--ensure：快照缺失时补建，输出标注个人档案层', () => {
  const { root, home } = project(true);
  assert(!fs.existsSync(envFile(root)), '前置：快照应缺失');
  const r = runHome(MERGE, [root, '--ensure'], home);
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('PROFILE=ok'), r.stdout);
  assert(r.stdout.includes('personal=~/.cc-code'), `个人档案标注缺失：${r.stdout}`);
  assert(fs.existsSync(envFile(root)), 'profile.env 未生成');
});

test('--ensure：快照已最新时 noop，不写任何文件', () => {
  const { root, home } = project(true);
  runHome(MERGE, [root, '--ensure'], home);
  const before = fs.readFileSync(envFile(root), 'utf8');
  const m0 = fs.statSync(envFile(root)).mtimeMs;
  const r = runHome(MERGE, [root, '--ensure'], home);
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('PROFILE=noop'), r.stdout);
  eq(fs.statSync(envFile(root)).mtimeMs, m0, 'noop 不应重写快照');
  eq(fs.readFileSync(envFile(root), 'utf8'), before, '快照内容不应变化');
});

test('--ensure：项目档案更新后自动重建（非缓存）', () => {
  const { root, home } = project(true);
  runHome(MERGE, [root, '--ensure'], home);
  eq(effective(root).workflow.concurrency, 3, '初始并发');
  const pj = path.join(root, '.cc-code', 'profile.json');
  const cfg = JSON.parse(fs.readFileSync(pj, 'utf8'));
  cfg.workflow.concurrency = 7;
  fs.writeFileSync(pj, JSON.stringify(cfg, null, 2));
  bump(pj);
  const r = runHome(MERGE, [root, '--ensure'], home);
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('PROFILE=ok'), r.stdout);
  eq(effective(root).workflow.concurrency, 7, '重建后并发');
  assert(fs.readFileSync(envFile(root), 'utf8').includes("CC_CODE_CONCURRENCY='7'"), 'profile.env 未更新');
});

test('--ensure：个人档案更新后自动重建', () => {
  const { root, home } = project(true);
  const personalDir = path.join(home, '.cc-code');
  runHome(MERGE, [root, '--ensure'], home);
  eq(effective(root).workflow.concurrency, 3, '初始并发');
  const pf = path.join(personalDir, 'profile.json');
  fs.writeFileSync(pf, JSON.stringify({ schemaVersion: 1, workflow: { concurrency: 6 } }));
  bump(pf);
  const r = runHome(MERGE, [root, '--ensure'], home);
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('PROFILE=ok'), r.stdout);
  eq(effective(root).workflow.concurrency, 6, '个人档案覆盖并发');
});

test('--ensure：来源内容变化时重建（不依赖 mtime）', () => {
  const { root, home } = project(true);
  runHome(MERGE, [root, '--ensure'], home);
  const before = fs.readFileSync(envFile(root), 'utf8');
  const pf = path.join(root, '.cc-code', 'profile.json');
  const cfg = JSON.parse(fs.readFileSync(pf, 'utf8'));
  cfg.workflow = { ...(cfg.workflow || {}), concurrency: 11 };
  fs.writeFileSync(pf, JSON.stringify(cfg));
  const r = runHome(MERGE, [root, '--ensure'], home);
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('PROFILE=ok'), r.stdout);
  const after = fs.readFileSync(envFile(root), 'utf8');
  assert(after !== before, '内容变了，快照应已重建');
  assert(/11/.test(after), '新值应写进快照');
});

test('--ensure：只改 mtime 不改内容时不重建', () => {
  const { root, home } = project(true);
  runHome(MERGE, [root, '--ensure'], home);
  const old = new Date(2000, 0, 1);
  fs.utimesSync(envFile(root), old, old);
  const r = runHome(MERGE, [root, '--ensure'], home);
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('PROFILE=noop'), r.stdout);
});

test('--ensure：老项目无项目档案按模板补建（template-only）', () => {
  const { root, home } = project(false);
  const r = runHome(MERGE, [root, '--ensure'], home);
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('PROFILE=template-only'), r.stdout);
  eq(effective(root).workflow.concurrency, 3, '模板缺省并发');
});

test('--ensure：合并失败 exit 1 且不写半成品', () => {
  const { root, home } = project(true);
  fs.writeFileSync(path.join(root, '.cc-code', 'profile.json'), '{ broken json');
  const r = runHome(MERGE, [root, '--ensure'], home);
  eq(r.status, 1, '应 exit 1');
  assert(r.stdout.includes('PROFILE=fail'), r.stdout);
  assert(!fs.existsSync(envFile(root)), '失败时写了 profile.env');
  const rt = path.join(root, '.cc-code', '.runtime');
  const leftovers = fs.existsSync(rt) ? fs.readdirSync(rt).filter((f) => f.includes('.tmp-')) : [];
  eq(leftovers.length, 0, `残留临时文件：${leftovers.join(',')}`);
});

function planProject(concurrency) {
  const root = path.join(TMP, `plan${++n}`);
  const cc = path.join(root, '.cc-code');
  const active = path.join(cc, 'active');
  fs.mkdirSync(active, { recursive: true });
  const cfg = JSON.parse(fs.readFileSync(TEMPLATE, 'utf8'));
  cfg.workflow.concurrency = concurrency;
  fs.writeFileSync(path.join(cc, 'profile.json'), JSON.stringify(cfg, null, 2));
  fs.writeFileSync(path.join(active, 'tasks.md'), [
    '# tasks', '',
    '| 任务号 | 功能 | 模块 | 内容 | 覆盖断言 | 状态 |',
    '| :--- | :--- | :--- | :--- | :--- | :--- |',
    '| T-CORE-1 | MVP | CORE | 骨架 | A-1 | 待做 |', ''
  ].join('\n'));
  fs.writeFileSync(path.join(active, 'project.md'), [
    '# project', '', '## 模块归属',
    '| 模块码 | 模块 | 只准写（目录/文件/glob） | 依赖模块 |',
    '| :--- | :--- | :--- | :--- |',
    '| CORE | 核心 | src/core | - |', ''
  ].join('\n'));
  fs.writeFileSync(path.join(active, 'prd.md'), [
    '# prd', '', '## 模块清单',
    '| 模块码 | 模块 | 优先级 | 依赖模块 | 状态 |',
    '| :--- | :--- | :--- | :--- | :--- |',
    '| CORE | 核心 | P0 | - | 待做 |', ''
  ].join('\n'));
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, '.cc-code'), { recursive: true });
  return { root, home };
}
function plan(root, home) {
  return spawnSync('bash', [TASKS_PLAN, 'plan', 'MVP'], {
    cwd: root, encoding: 'utf8', env: { ...process.env, HOME: home, CC_CODE_HOME: '' }
  });
}

test('tasks-plan：快照缺失时自动补建，并发取档案值', () => {
  const { root, home } = planProject(5);
  assert(!fs.existsSync(envFile(root)), '前置：快照应缺失');
  const r = plan(root, home);
  eq(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert(r.stdout.includes('concurrency=5'), `应读档案并发 5：${r.stdout}`);
});

test('tasks-plan：档案更新后下一次调用自动重建', () => {
  const { root, home } = planProject(5);
  eq(plan(root, home).status, 0, '首轮应成功');
  const pj = path.join(root, '.cc-code', 'profile.json');
  const cfg = JSON.parse(fs.readFileSync(pj, 'utf8'));
  cfg.workflow.concurrency = 7;
  fs.writeFileSync(pj, JSON.stringify(cfg, null, 2));
  bump(pj);
  const r = plan(root, home);
  eq(r.status, 0, r.stderr);
  assert(r.stdout.includes('concurrency=7'), `应自动重建为 7：${r.stdout}`);
});

const failed = fail > 0;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(failed ? 1 : 0);