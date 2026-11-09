#!/usr/bin/env node
/**
 * spec-diagrams 自测：从 data.md / api.md 机械生成 ER 与接口文档（零依赖，Node 18+）
 * 用法: node tests/spec-diagrams.test.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'spec-diagrams.mjs');
let passed = 0;
const check = (name, cond, extra = '') => {
  if (!cond) throw new Error(`FAIL ${name} ${extra}`);
  passed++;
  console.log(`PASS ${name}`);
};

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-diagrams-'));
  const A = path.join(root, '.cc-code', 'active');
  fs.mkdirSync(A, { recursive: true });
  for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(A, n), c, 'utf8');
  return root;
}
const run = (root, ...x) => spawnSync(process.execPath, [SCRIPT, root, ...x], { encoding: 'utf8' });
const facts = (root) => JSON.parse(fs.readFileSync(path.join(root, '.cc-code', '.runtime', 'diagrams', 'facts.json'), 'utf8'));

const DATA = [
  '# data', '', '## 一、 数据模型 Interface', '', '### 1.1 用户（PERM）', '',
  '```typescript',
  'interface users { id: string; name: string; role: \'a\' | \'b\' }',
  'interface sessions { token: string; user_id: string; expires_at: Date }',
  'interface brands { id: string; title: string }',
  'interface user_brand_grants { user_id: string; brand_id: string; granted_by: string }',
  'interface audit_logs { id: string; actor_id: string; detail: { k: string; v: number } }',
  '```', '',
].join('\n');

const API = [
  '# api', '', '## 二、模块接口契约', '', '### 2.1 PERM 人员', '',
  '| 方法 | 路径 | 用途 | 鉴权 | 入参要点 | 出参要点 | 错误 | 断言 | 状态 |',
  '| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
  '| GET | `/api/users` | 用户列表 | 管理员 | `page` | `data[]` | 403 `FORBIDDEN` | A-PERM-1 | ⬜ |',
  '| POST | `/api/users` | 新建用户 | 管理员 | `name` | `id` | 400 `VALIDATION` | A-PERM-2 | ⬜ |',
  '', '### 2.2 BRAND 品牌', '',
  '| 方法 | 路径 | 用途 | 鉴权 | 入参要点 | 出参要点 | 错误 | 断言 | 状态 |',
  '| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
  '| GET | `/api/brands` | 品牌列表 | 登录 | — | `data[]` | — | A-BRAND-1 | ⬜ |',
  '', '| 项 | 约定 |', '| :--- | :--- |', '| 分页 | 默认 20 |', '',
].join('\n');

{
  const root = project({ 'data.md': DATA, 'api.md': API });
  const r = run(root);
  check('正常生成并输出统计行', r.status === 0 && /DIAGRAMS tables=5 edges=3 endpoints=3 modules=2/.test(r.stdout), r.stdout + r.stderr);
  const f = facts(root);
  check('表名与字段按 interface 解析（含嵌套对象字段不被切碎）', f.tables.map((t) => t.name).join() === 'users,sessions,brands,user_brand_grants,audit_logs' && f.tables[4].columns.map((c) => c.name).join() === 'id,actor_id,detail');
  check('外键：X_id 且存在表 X / Xs 才连线', f.tables[1].foreignKeys.some((k) => k.col === 'user_id' && k.table === 'users') && f.tables[3].foreignKeys.length === 2);
  check('外键保守：推不出的 *_id 不画线（granted_by / actor_id）', f.tables[3].foreignKeys.every((k) => k.col !== 'granted_by') && f.tables[4].foreignKeys.length === 0);
  check('主键：字段名为 id', f.tables[0].columns[0].pk === true && f.tables[1].columns.every((c) => !c.pk));
  check('接口：只收「方法 + 路径」表，其他表格不算，模块取最近小节标题', f.endpoints.length === 3 && f.endpoints[0].module.includes('PERM') && f.endpoints[2].module.includes('BRAND'));
  check('接口备注带鉴权 / 错误 / 断言', /鉴权：管理员/.test(f.endpoints[0].note) && /断言：A-PERM-1/.test(f.endpoints[0].note));
  const site = path.join(root, '.cc-code', '.runtime', 'diagrams', 'site');
  check('只产出 er / api / index 三页，不留依赖源码图的空页', fs.readdirSync(site).sort().join() === 'api.html,er.html,index.html');
  const er = fs.readFileSync(path.join(site, 'er.html'), 'utf8');
  check('页面自包含：数据内联、不引用外部文件', er.includes('window.__DATA__') && !/src="http|href="http/.test(er));
  check('不改任何规格文件（只读 active）', fs.readFileSync(path.join(root, '.cc-code', 'active', 'data.md'), 'utf8') === DATA);
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = project({ 'data.md': DATA });
  const r = run(root);
  check('只有 data.md 也能出 ER，接口数为 0', r.status === 0 && /tables=5 .* endpoints=0/.test(r.stdout), r.stdout + r.stderr);
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = project({ 'data.md': DATA, 'api.md': API });
  const out = path.join(root, 'custom-out');
  check('--out 指向别处', run(root, '--out', out).status === 0 && fs.existsSync(path.join(out, 'site', 'er.html')));
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = project({});
  const r = run(root);
  check('data 与 api 都没有 → DIAGRAMS_FAIL 退出码 1', r.status === 1 && /DIAGRAMS_FAIL/.test(r.stderr));
  fs.rmSync(root, { recursive: true, force: true });
}

{
  const root = project({ 'data.md': DATA });
  fs.appendFileSync(path.join(root, '.cc-code', 'active', 'api.md'), Buffer.from([0x61, 0xff, 0x62]));
  const r = run(root);
  check('非法 UTF-8 被拒绝', r.status === 1 && /UTF-8/.test(r.stderr));
  fs.rmSync(root, { recursive: true, force: true });
}

console.log(`RESULT pass=${passed} fail=0`);
