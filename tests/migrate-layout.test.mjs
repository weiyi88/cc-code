#!/usr/bin/env node
/**
 * migrate-layout 自测 — 旧单文件规格 → 目录化规格（零依赖，Node 18+）
 * 用法: node tests/migrate-layout.test.mjs   全过打印 PASS，任一失败非零退出。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'migrate-layout.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-layout-'));

let pass = 0;
let fail = 0;
function test(name, fn) {
  try {
    fn();
    pass++;
    console.log(`PASS ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${name}: ${e.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function assertEq(a, b, msg) {
  assert(a === b, `${msg || 'eq'}: 实际 ${JSON.stringify(a)} 期望 ${JSON.stringify(b)}`);
}

function write(root, rel, content) {
  const fp = path.join(root, rel);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, content.endsWith('\n') ? content : `${content}\n`, 'utf8');
}

const ymid = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

function run(root) {
  return spawnSync(process.execPath, [SCRIPT, root], { encoding: 'utf8' });
}

function counterOf(lines) {
  const m = new Map();
  for (const line of lines) {
    if (line.trim() === '') continue;
    m.set(line, (m.get(line) || 0) + 1);
  }
  return m;
}

function collectOutput(root) {
  const domain = path.join(root, '.cc-code');
  const lines = [];
  const addFile = (fp) => lines.push(...fs.readFileSync(fp, 'utf8').split(/\r?\n/));
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fp = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(fp);
      else if (entry.name.endsWith('.md')) addFile(fp);
    }
  };
  walk(path.join(domain, 'active', 'global'));
  walk(path.join(domain, 'active', 'modules'));
  walk(path.join(domain, 'active', 'pages'));
  const un = path.join(domain, 'backup', ymid(), 'pre-split', 'UNASSIGNED.md');
  if (fs.existsSync(un)) addFile(un);
  return lines;
}

function additionsOf(root) {
  const domain = path.join(root, '.cc-code');
  const lines = [];
  const walk = (dir, kind) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fp = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(fp, kind);
      else if (kind === 'page' && entry.name === 'ux.md') {
        for (const line of fs.readFileSync(fp, 'utf8').split(/\r?\n/)) {
          if (/^> 所属模块：/.test(line)) lines.push(line);
        }
      } else if (kind === 'module' && entry.name === 'contract.md') {
        lines.push(...fs.readFileSync(fp, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== ''));
      }
    }
  };
  walk(path.join(domain, 'active', 'pages'), 'page');
  walk(path.join(domain, 'active', 'modules'), 'module');
  return lines;
}

function assertEquality(root, sourceLines) {
  const src = counterOf(sourceLines);
  const out = counterOf(collectOutput(root));
  for (const line of additionsOf(root)) {
    const left = (out.get(line) || 0) - 1;
    if (left > 0) out.set(line, left);
    else out.delete(line);
  }
  const missing = [];
  const extra = [];
  for (const [line, n] of src) {
    if ((out.get(line) || 0) < n) missing.push(line);
  }
  for (const [line, n] of out) {
    if ((src.get(line) || 0) < n) extra.push(line);
  }
  assert(missing.length === 0, `丢失行 ${JSON.stringify(missing.slice(0, 5))}`);
  assert(extra.length === 0, `多出行 ${JSON.stringify(extra.slice(0, 5))}`);
}

const FIXTURE_PRD = `# 需求

> 前言保留

## 0、需求摘要

网页端。

## 一、模块清单

| 模块码 | 模块 | 优先级 | 依赖模块 | 状态 |
| :-- | :-- | :-- | :-- | :-- |
| AA | 账户 | P0 | — | 进行中 |
| BB | 账单 | P1 | AA | 未开始 |

## 二、全局规则

| # | 规则 |
| :-- | :-- |
| G1 | 全部模块可用 |

## 三、明确不做（Out of Scope）

不做导出。

## AA. 账户模块

### AA.1 职责

管理账户。

### AA.2 验收断言

| 断言号 | 前置 | 动作 | 可观测结果 |
| :-- | :-- | :-- | :-- |
| A-AA-1 | 已登录 | 保存 | 返回成功 |

## BB. 账单模块

### BB.1 职责

管理账单。

## 四、验收断言主表

| 断言号 | 前置 | 动作 | 可观测结果 |
| :-- | :-- | :-- | :-- |
| A-AA-2 | 已登录 | 查询 | 看到列表 |
| A-BB-1 | 已登录 | 导出 | 文件生成 |
| 全局断言 | 任意 | 访问 | 页面可用 |
`;

const FIXTURE_UX = `# 交互

> 前言

## 一、前端形态与页面清单

### 1.1 前端形态表

| 端 | 形态 |
| :-- | :-- |
| 网页 | 后台 |

### 1.2 页面清单

| 页章号 | 页码 | 页面 | 路由 |
| :-- | :-- | :-- | :-- |
| 二 | P1 | 首页 | / |
| 三 | P2 | 详情 | /d |

## 二、页面：首页（页码 P1）

引用断言 A-AA-1。

### 2.1 ASCII 布局原型

\`\`\`
+------+
| 首页 |
+------+
\`\`\`

## 三、页面：详情（页码 P2）

### 3.1 ASCII 布局原型

\`\`\`
+------+
| 详情 |
+------+
\`\`\`

## 四、跨页流转

| 流转 | 触发 | 携带状态 | 失败回退 |
| :-- | :-- | :-- | :-- |
| 首页 → 详情 | 点击 | 无 | 回首页 |
`;

const FIXTURE_API = `# 接口

> 前言

## 一、全局约定

认证：JWT。

## AA. 账户接口

### GET /api/account

返回账户。

## BB. 账单接口

### GET /api/bill

返回账单。

## 三、契约覆盖总表

| 模块码 | 接口数 |
| :-- | --: |
| AA | 1 |
`;

const FIXTURE_DATA = `# 数据

> 前言

## AA. 账户数据

### accounts

账户表。

## BB. 账单数据

### bills

账单表。

## 一、公共数据

### audit_log

审计表。
`;

function buildStandard() {
  const root = path.join(TMP, `std-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  write(root, '.cc-code/active/prd.md', FIXTURE_PRD);
  write(root, '.cc-code/active/ux.md', FIXTURE_UX);
  write(root, '.cc-code/active/api.md', FIXTURE_API);
  write(root, '.cc-code/active/data.md', FIXTURE_DATA);
  return root;
}

test('标准单文件四件：行多重集合相等且零丢失', () => {
  const root = buildStandard();
  const sourceLines = [FIXTURE_PRD, FIXTURE_UX, FIXTURE_API, FIXTURE_DATA].join('\n').split('\n');
  const r = run(root);
  assertEq(r.status, 0, `退出码（stdout=${r.stdout} stderr=${r.stderr}）`);
  assert(/MIGRATE=ok files=\d+ unassigned=0/.test(r.stdout), `缺 MIGRATE 行: ${r.stdout}`);
  assertEquality(root, sourceLines);
  assert(!fs.existsSync(path.join(root, '.cc-code/active/prd.md')), '旧 prd.md 未归位');
  assert(fs.existsSync(path.join(root, `.cc-code/backup/${ymid()}/superseded/prd.md`)), 'superseded 缺 prd.md');
  assert(fs.existsSync(path.join(root, `.cc-code/backup/${ymid()}/pre-split/prd.md`)), 'pre-split 缺 prd.md');
  assert(!fs.existsSync(path.join(root, `.cc-code/backup/${ymid()}/pre-split/UNASSIGNED.md`)), '不应产生 UNASSIGNED');
});

test('标准单文件四件：模块/页面目录与断言分发生成正确', () => {
  const root = buildStandard();
  const r = run(root);
  assertEq(r.status, 0, `退出码：${r.stdout}`);
  const a = path.join(root, '.cc-code/active');
  for (const rel of [
    'global/prd.md',
    'global/api.md',
    'global/ux-flow.md',
    'modules/AA-账户/prd.md',
    'modules/AA-账户/api.md',
    'modules/AA-账户/data.md',
    'modules/AA-账户/contract.md',
    'modules/BB-账单/prd.md',
    'pages/P1-首页/ux.md',
    'pages/P2-详情/ux.md',
  ]) {
    assert(fs.existsSync(path.join(a, rel)), `缺 ${rel}`);
  }
  const aaPrd = fs.readFileSync(path.join(a, 'modules/AA-账户/prd.md'), 'utf8');
  const bbPrd = fs.readFileSync(path.join(a, 'modules/BB-账单/prd.md'), 'utf8');
  assert(aaPrd.includes('A-AA-2'), '主表 A-AA-2 未分发到 AA');
  assert(bbPrd.includes('A-BB-1'), '主表 A-BB-1 未分发到 BB');
  const gp = fs.readFileSync(path.join(a, 'global/prd.md'), 'utf8');
  assert(gp.includes('全局断言'), '无前缀断言未留在 global/prd.md');
  assert(r.stdout.includes('PENDING 断言无前缀'), `未列待确认: ${r.stdout}`);
  const p1 = fs.readFileSync(path.join(a, 'pages/P1-首页/ux.md'), 'utf8');
  const p2 = fs.readFileSync(path.join(a, 'pages/P2-详情/ux.md'), 'utf8');
  assert(p1.startsWith('> 所属模块：AA'), 'P1 所属模块推断失败');
  assert(p2.startsWith('> 所属模块：未声明'), 'P2 应写未声明');
  const contract = fs.readFileSync(path.join(a, 'modules/AA-账户/contract.md'), 'utf8').trim().split('\n');
  assertEq(contract.length, 3, 'contract.md 应只有三行元数据');
  assert(contract.some((l) => l.includes('依赖模块')), 'contract 缺依赖行');
});

test('缺模块清单：中文名推断不出时用模块码', () => {
  const root = path.join(TMP, `nomap-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const prd = `# 需求

## AB. 无清单模块

内容。

## CD. 另一模块

内容。
`;
  write(root, '.cc-code/active/prd.md', prd);
  const r = run(root);
  assertEq(r.status, 0, `退出码：${r.stdout} ${r.stderr}`);
  assert(r.stdout.includes('MIGRATE=ok'), `缺 MIGRATE: ${r.stdout}`);
  assert(fs.existsSync(path.join(root, '.cc-code/active/modules/AB-AB/prd.md')), '缺 AB-AB 目录');
  assert(fs.existsSync(path.join(root, '.cc-code/active/modules/CD-CD/prd.md')), '缺 CD-CD 目录');
  assertEquality(root, prd.split('\n'));
});

test('含无法归属段落：写入 UNASSIGNED.md 且逐条打印', () => {
  const root = path.join(TMP, `unassigned-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const prd = `# 需求

## AA. 模块

内容。

## 附录：无法归属

无法切割的段落。
`;
  const ux = `# 交互

## 杂项

跨不进去。
`;
  write(root, '.cc-code/active/prd.md', prd);
  write(root, '.cc-code/active/ux.md', ux);
  const r = run(root);
  assertEq(r.status, 0, `退出码：${r.stdout} ${r.stderr}`);
  assert(/unassigned=2/.test(r.stdout), `unassigned 应为 2: ${r.stdout}`);
  assert(r.stdout.includes('UNASSIGNED 附录：无法归属'), `缺附录 UNASSIGNED 行: ${r.stdout}`);
  assert(r.stdout.includes('UNASSIGNED 杂项'), `缺杂项 UNASSIGNED 行: ${r.stdout}`);
  const un = path.join(root, `.cc-code/backup/${ymid()}/pre-split/UNASSIGNED.md`);
  assert(fs.existsSync(un), '缺 UNASSIGNED.md');
  const text = fs.readFileSync(un, 'utf8');
  assert(text.includes('无法切割的段落。') && text.includes('跨不进去。'), 'UNASSIGNED 原文未保留');
  assertEquality(root, `${prd}\n${ux}`.split('\n'));
});

test('失败时原文件未被删除，且回滚到快照', () => {
  const root = path.join(TMP, `fail-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const prd = '# 需求\n\n## AA. 模块\n\n内容。\n';
  write(root, '.cc-code/active/prd.md', prd);
  write(root, `.cc-code/backup/${ymid()}/pre-split`, 'not-a-directory\n');
  const r = run(root);
  assertEq(r.status, 1, `退出码应为 1: ${r.stdout} ${r.stderr}`);
  assert(r.stdout.includes('MIGRATE=fail reason=snapshot-failed'), `缺失败行: ${r.stdout}`);
  const live = path.join(root, '.cc-code/active/prd.md');
  assert(fs.existsSync(live), '失败时原文件被删除');
  assertEq(fs.readFileSync(live, 'utf8'), prd, '失败时原文件内容被改动');
});

test('重复运行幂等：第二次 noop', () => {
  const root = buildStandard();
  assertEq(run(root).status, 0, '第一次迁移失败');
  const second = run(root);
  assertEq(second.status, 0, `第二次退出码: ${second.stdout} ${second.stderr}`);
  assert(second.stdout.includes('MIGRATE=noop reason=already-migrated'), `第二次应为 noop: ${second.stdout}`);
});

test('支持 .cc-code 目录形态', () => {
  const root = path.join(TMP, `cc-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const prd = '# 需求\n\n## AA. 模块\n\n内容。\n';
  write(root, '.cc-code/active/prd.md', prd);
  const r = run(root);
  assertEq(r.status, 0, `退出码：${r.stdout} ${r.stderr}`);
  assert(fs.existsSync(path.join(root, '.cc-code/active/modules/AA-AA/prd.md')), '.cc-code 未被识别');
});

console.log(`RESULT pass=${pass} fail=${fail}`);
if (fail) process.exit(1);