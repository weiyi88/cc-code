#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const SW = path.join(ROOT, 'scripts', 'spec-write.mjs');

let pass = 0;
const fails = [];
const check = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fails.push(name); console.log(`FAIL ${name}${detail ? '  ' + detail : ''}`); }
};

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swp-'));
  const active = path.join(root, '.cc-code', 'active');
  for (const d of ['modules/AA-测试模块', 'pages/PM-人员页', 'global', 'backup']) {
    fs.mkdirSync(path.join(active, d), { recursive: true });
  }
  fs.writeFileSync(path.join(active, 'modules/AA-测试模块/prd.md'), '# 模块\n\n## AA.1 职责\n\n待填\n');
  fs.writeFileSync(path.join(active, 'pages/PM-人员页/ux.md'), '# 页\n\n## 一、页面：人员页\n\n待填\n');
  fs.writeFileSync(path.join(active, 'global/prd.md'), '# 全局\n\n## 0、需求摘要\n\n待填\n');
  return root;
}

const run = (root, args, stdin) => spawnSync(process.execPath, [SW, root, ...args], { input: stdin ?? '', encoding: 'utf8' });

{
  const r = fixture();
  const out = run(r, ['replace-section', '--role', 'pm', '--file', 'modules/AA-测试模块/prd.md', '--heading', 'AA.1 职责', '--stdin', '--no-lint'], '新职责\n');
  check('目录化路径：pm 可写模块 prd.md', out.status === 0 && out.stdout.includes('WRITE replace-section'), out.stderr || out.stdout);
}

{
  const r = fixture();
  const out = run(r, ['replace-section', '--role', 'uiux', '--file', 'pages/PM-人员页/ux.md', '--heading', '一、页面：人员页', '--stdin', '--no-lint'], '新页面\n');
  check('目录化路径：uiux 可写页面 ux.md', out.status === 0, out.stderr || out.stdout);
}

{
  const r = fixture();
  const out = run(r, ['create-file', '--role', 'architect', '--file', 'modules/AA-测试模块/contract.md', '--stdin', '--no-lint'], '> 职责：x\n');
  const exists = fs.existsSync(path.join(r, '.cc-code/active/modules/AA-测试模块/contract.md'));
  check('create-file：architect 建契约卡', out.status === 0 && exists, out.stderr || out.stdout);
}

{
  const r = fixture();
  run(r, ['create-file', '--role', 'architect', '--file', 'modules/AA-测试模块/contract.md', '--stdin', '--no-lint'], '> 职责：x\n');
  const out = run(r, ['create-file', '--role', 'architect', '--file', 'modules/AA-测试模块/contract.md', '--stdin', '--no-lint'], 'y\n');
  check('create-file：已存在则拒绝', out.status === 1 && out.stdout.includes('已存在'), out.stdout);
}

{
  const r = fixture();
  const out = run(r, ['replace-section', '--role', 'pm', '--file', 'pages/PM-人员页/ux.md', '--heading', '一、页面：人员页', '--stdin', '--no-lint'], 'x\n');
  check('越权：pm 写页面被拒', out.status === 1 && out.stdout.includes('无权写'), out.stdout);
}

{
  const r = fixture();
  const out = run(r, ['create-file', '--role', 'architect', '--file', '../escape/prd.md', '--stdin', '--no-lint'], 'x\n');
  check('路径逃逸被拒', out.status === 2 && out.stderr.includes('active 下的相对路径'), out.stderr);
}

{
  const r = fixture();
  const out = run(r, ['create-file', '--role', 'architect', '--file', 'gates.md', '--stdin', '--no-lint'], 'x\n');
  check('未登记文件名被拒', out.status === 2, out.stderr);
}

{
  const r = fixture();
  run(r, ['replace-section', '--role', 'pm', '--file', 'modules/AA-测试模块/prd.md', '--heading', 'AA.1 职责', '--stdin', '--no-lint'], 'a\n');
  run(r, ['replace-section', '--role', 'pm', '--file', 'modules/AA-测试模块/prd.md', '--heading', 'AA.1 职责', '--stdin', '--no-lint'], 'b\n');
  const ledger = path.join(r, '.cc-code/.runtime/spec-write/ledger.jsonl');
  const lines = fs.existsSync(ledger) ? fs.readFileSync(ledger, 'utf8').trim().split('\n') : [];
  check('台账：目录化写入逐条记录', lines.length === 2 && lines.every((l) => l.includes('modules/AA-测试模块/prd.md')), `lines=${lines.length}`);
}

{
  const r = fixture();
  const out = run(r, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '0、需求摘要', '--stdin', '--no-lint'], 'x\n');
  check('兼容：旧扁平路径仍被拒绝写入不存在的旧文件', out.status === 1, out.stdout);
}

console.log(`\nRESULT pass=${pass} fail=${fails.length}`);
if (fails.length) { console.log(fails.map((f) => 'FAILED: ' + f).join('\n')); process.exit(1); }