#!/usr/bin/env node
/**
 * spec-dirs 自测 — spec-index.mjs / spec-check.mjs（零依赖，Node 18+）
 * 构造临时项目：两个模块（其一缺契约卡）、两个页面（其一缺元数据）、重复编号、
 * 错位断言、模糊词断言、不存在的依赖、不存在的接口。
 * 用法: node tests/spec-dirs.test.mjs   全过打印 PASS，任一失败非零退出。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts');
const INDEX = path.join(SCRIPTS, 'spec-index.mjs');
const CHECK = path.join(SCRIPTS, 'spec-check.mjs');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function assertEq(a, b, msg) { assert(a === b, `${msg || 'eq'}: 实际 ${JSON.stringify(a)} 期望 ${JSON.stringify(b)}`); }

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-dirs-'));
let n = 0;

function write(root, rel, content) {
  const fp = path.join(root, rel);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, content.endsWith('\n') ? content : content + '\n', 'utf8');
}

const GLOBAL_PRD = `# 全局需求 (global/prd.md)

> 全局规则：无

## 模块清单

| 模块码 | 模块 | 优先级 | 依赖模块 | 状态 |
| :-- | :-- | :-- | :-- | :-- |
| PERM | 人员角色与权限 | P0 | — | 已锁定 |
| CONF | 配置管理 | P0 | PERM | 已锁定 |
`;

const PERM_CONTRACT = `# 契约卡

> 职责：人员与角色权限管理
> 对外提供：/api/permissions
> 依赖模块：—
`;

const PERM_API = `# 接口 (api.md)

## GET /api/permissions

| 字段 | 类型 | 说明 |
| :-- | :-- | :-- |
| subject_id | UUID | 人员 |
| role | TEXT | 角色 |
`;

const PERM_DATA = `# 数据 (data.md)

## permission_subjects

| 字段 | 类型 |
| :-- | :-- |
| subject_id | UUID |
| role | TEXT |
`;

const CONF_API = `# 接口 (api.md)

## GET /api/config

| 字段 | 类型 | 说明 |
| :-- | :-- | :-- |
| config_key | TEXT | 键 |
| config_value | TEXT | 值 |
`;

const CONF_DATA = `# 数据 (data.md)

## configs

| 字段 | 类型 |
| :-- | :-- |
| config_key | TEXT |
| config_value | TEXT |
`;

function buildBroken() {
  const root = path.join(TMP, `p${++n}`);
  write(root, '.cc-code/active/global/prd.md', GLOBAL_PRD);

  write(root, '.cc-code/active/modules/PERM-人员角色与权限/contract.md', PERM_CONTRACT);
  write(root, '.cc-code/active/modules/PERM-人员角色与权限/prd.md', `# 模块需求

## 断言

| 编号 | 断言 | 取证 |
| :-- | :-- | :-- |
| A-PERM-1 | 管理员可授予人员角色，保存后列表立即出现该角色。 | contract.md |
| A-PERM-1 | 重复登记的同一条断言。 | contract.md |
| A-PERM-2 | 权限变更及时生效且提示友好合理。 | contract.md |
`);
  write(root, '.cc-code/active/modules/PERM-人员角色与权限/api.md', PERM_API);
  write(root, '.cc-code/active/modules/PERM-人员角色与权限/data.md', PERM_DATA);

  write(root, '.cc-code/active/modules/CONF-配置管理/prd.md', `# 模块需求

> 依赖模块：NOPE

## 断言

| 编号 | 断言 | 取证 |
| :-- | :-- | :-- |
| A-CONF-1 | 配置项保存后，读取接口返回同值。 | api.md |
| A-PERM-9 | 放错模块目录的断言。 | api.md |
`);
  write(root, '.cc-code/active/modules/CONF-配置管理/api.md', CONF_API);
  write(root, '.cc-code/active/modules/CONF-配置管理/data.md', CONF_DATA);

  write(root, '.cc-code/active/pages/PM-人员与权限管理页/ux.md', `# 页面：人员与权限管理页

> 所属模块：PERM

## 交互五态

| U 编号 | 元素 | 状态节点 |
| :-- | :-- | :-- |
| U-PM.1.i | 保存按钮 | 正常态 |

引用接口：\`/api/permissions\`
`);
  write(root, '.cc-code/active/pages/NP-配置管理页/ux.md', `# 页面：配置管理页

## 交互五态

| U 编号 | 元素 | 状态节点 |
| :-- | :-- | :-- |
| U-NP.1.i | 保存按钮 | 正常态 |

引用接口：\`/api/ghost\`
`);
  return root;
}

function buildFixed() {
  const root = buildBroken();
  write(root, '.cc-code/active/modules/PERM-人员角色与权限/prd.md', `# 模块需求

## 断言

| 编号 | 断言 | 取证 |
| :-- | :-- | :-- |
| A-PERM-1 | 管理员可授予人员角色，保存后列表立即出现该角色。 | contract.md |
| A-PERM-2 | 权限变更保存后生效，提示展示变更结果。 | contract.md |
`);
  write(root, '.cc-code/active/modules/CONF-配置管理/contract.md', `# 契约卡

> 职责：配置管理
> 对外提供：/api/config
> 依赖模块：PERM
`);
  write(root, '.cc-code/active/modules/CONF-配置管理/prd.md', `# 模块需求

> 依赖模块：PERM

## 断言

| 编号 | 断言 | 取证 |
| :-- | :-- | :-- |
| A-CONF-1 | 配置项保存后，读取接口返回同值。 | api.md |
| A-CONF-9 | 配置项删除后，列表不再返回该键。 | api.md |
`);
  write(root, '.cc-code/active/pages/NP-配置管理页/ux.md', `# 页面：配置管理页

> 所属模块：CONF

## 交互五态

| U 编号 | 元素 | 状态节点 |
| :-- | :-- | :-- |
| U-NP.1.i | 保存按钮 | 正常态 |

引用接口：\`/api/config\`
`);
  return root;
}

function runIndex(root) {
  return spawnSync(process.execPath, [INDEX, root], { encoding: 'utf8' });
}
function runCheck(root) {
  return spawnSync(process.execPath, [CHECK, root], { encoding: 'utf8' });
}
function indexText(root) {
  return fs.readFileSync(path.join(root, '.cc-code', 'active', 'INDEX.md'), 'utf8');
}
function checkLine(stdout, name) {
  return stdout.split('\n').find((l) => l.startsWith(`CHECK ${name} `)) || '';
}
function sectionRows(md, heading) {
  const start = md.indexOf(heading);
  if (start < 0) return -1;
  const rest = md.slice(start + heading.length);
  const end = rest.indexOf('\n## ');
  const body = end < 0 ? rest : rest.slice(0, end);
  return body.split('\n').filter((l) => /^\|\s/.test(l) && !/^\|\s*:?-/.test(l)).length - 1;
}

test('index: 生成模块表 / 页面表，行数与断言数正确', () => {
  const root = buildBroken();
  const r = runIndex(root);
  assertEq(r.status, 0, `${r.stdout}${r.stderr}`);
  const md = indexText(root);
  assert(md.includes('<!-- derived:true'), '缺 derived 头');
  assert(md.includes('断言分布在各模块 prd.md，不设主表'), '缺断言分布说明');
  assert(md.includes('| PERM | 人员角色与权限 | modules/PERM-人员角色与权限 | — | 已锁定 | 2 |'), `PERM 行不对\n${md}`);
  assert(md.includes('| CONF | 配置管理 | modules/CONF-配置管理 | PERM | 已锁定 | 1 |'), `CONF 行不对\n${md}`);
  assert(md.includes('| PM | 人员与权限管理页 | pages/PM-人员与权限管理页 | PERM | /api/permissions |'), `PM 行不对\n${md}`);
  assert(md.includes('| NP | 配置管理页 | pages/NP-配置管理页 | 未声明 | /api/ghost |'), `NP 行不对\n${md}`);
  assertEq(sectionRows(md, '## 模块表'), 2, '模块表行数');
  assertEq(sectionRows(md, '## 页面表'), 2, '页面表行数');
});

test('check: 坏版本七类问题全部 fail 且说明指向具体对象', () => {
  const root = buildBroken();
  const r = runCheck(root);
  assertEq(r.status, 1, `应 exit 1\n${r.stdout}${r.stderr}`);
  assert(/SPECCHECK=fail items=7 failed=7/.test(r.stdout), r.stdout);
  const expect = {
    '编号唯一': 'A-PERM-1',
    '断言归属': 'A-PERM-9',
    '依赖引用': 'NOPE',
    '追溯链': '/api/ghost',
    '断言可测性': '合理',
    '契约卡': 'CONF-配置管理',
    '页面元数据': 'NP-配置管理页',
  };
  for (const [name, needle] of Object.entries(expect)) {
    const line = checkLine(r.stdout, name);
    assert(/ fail /.test(line), `CHECK ${name} 未 fail：${line}`);
    assert(line.includes(needle), `CHECK ${name} 说明缺 ${needle}：${line}`);
  }
});

test('check: 修好的版本 ok（exit 0 / failed=0）', () => {
  const root = buildFixed();
  const r = runCheck(root);
  assertEq(r.status, 0, `${r.stdout}${r.stderr}`);
  assert(/SPECCHECK=ok items=7 failed=0/.test(r.stdout), r.stdout);
  for (const name of ['编号唯一', '断言归属', '依赖引用', '追溯链', '断言可测性', '契约卡', '页面元数据']) {
    assert(/ ok /.test(checkLine(r.stdout, name)), `${name} 应为 ok：${checkLine(r.stdout, name)}`);
  }
});

test('check: 退役编号在 active 重现报 fail', () => {
  const root = buildFixed();
  write(root, '.cc-code/backup/retired/prd.md', `# 已退役

| 编号 | 断言 | 退役原因 |
| :-- | :-- | :-- |
| A-PERM-1 | 旧断言 | 已作废 |
`);
  const r = runCheck(root);
  assertEq(r.status, 1, r.stdout);
  const line = checkLine(r.stdout, '编号唯一');
  assert(/ fail /.test(line) && line.includes('退役'), line);
});

test('check: 退役编号不与 active 冲突时不报错', () => {
  const root = buildFixed();
  write(root, '.cc-code/backup/retired/prd.md', `# 已退役

| 编号 | 断言 | 退役原因 |
| :-- | :-- | :-- |
| A-PERM-999 | 早已退役 | 已作废 |
`);
  const r = runCheck(root);
  assertEq(r.status, 0, r.stdout);
  assert(/SPECCHECK=ok/.test(r.stdout), r.stdout);
});

test('index: 无 modules / pages 目录时仍生成空表并退出 0', () => {
  const root = path.join(TMP, `p${++n}`);
  write(root, '.cc-code/active/global/prd.md', GLOBAL_PRD);
  const r = runIndex(root);
  assertEq(r.status, 0, `${r.stdout}${r.stderr}`);
  const md = indexText(root);
  assert(/modules=0 pages=0/.test(r.stdout), r.stdout);
  assertEq(sectionRows(md, '## 模块表'), 1, '模块表应只剩占位行');
  assertEq(sectionRows(md, '## 页面表'), 1, '页面表应只剩占位行');
});

test('check: 存量单文件结构（无 modules/pages）整体 fail 并说明未迁移', () => {
  const root = path.join(TMP, `p${++n}`);
  write(root, '.cc-code/active/prd.md', '# 需求 (prd.md)\n\n旧结构\n');
  write(root, '.cc-code/active/ux.md', '# 交互 (ux.md)\n\n旧结构\n');
  const r = runCheck(root);
  assertEq(r.status, 1, r.stdout);
  assert(/SPECCHECK=fail items=7 failed=7/.test(r.stdout), r.stdout);
  const line = checkLine(r.stdout, '编号唯一');
  assert(/ fail /.test(line) && line.includes('未迁移'), line);
});

try {
  fs.rmSync(TMP, { recursive: true, force: true });
} catch { /* 临时目录清理失败不影响结论 */ }

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);