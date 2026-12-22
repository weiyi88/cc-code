import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const S = name => path.join(PLUGIN, 'scripts', name);

export function tempProject({ git = true, init = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-test-'));
  if (git) {
    execFileSync('git', ['init', '-q'], { cwd: dir });
    fs.writeFileSync(path.join(dir, 'package.json'), '{}\n');
    execFileSync('git', ['add', '-A'], { cwd: dir });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: dir });
  }
  if (init) execFileSync('bash', [S('init.sh'), dir], { encoding: 'utf8' });
  return dir;
}

export function run(cmd, args, cwd, input) {
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

export function applyConfirmed(dir, file, chain = 'plan-feature') {
  for (const args of [['start', chain], ['submit', file]]) {
    const r = node('state.mjs', args, dir);
    if (r.code !== 0) return r;
  }
  const text = fs.readFileSync(path.join(dir, '.cc-code/.runtime/standards.md'), 'utf8');
  return node('spec.mjs', ['apply-plan', '.cc-code/.runtime/pending-plan.md', '--confirmed-standards'], dir, text);
}

export const node = (script, args, cwd, input) => run('node', [S(script), ...args], cwd, input);
export const bash = (script, args, cwd, input) => run('bash', [S(script), ...args], cwd, input);

export function write(dir, rel, content) {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
  return f;
}

export const INDEX = (rows = [['COM', '公共', '-', 'package.json, src/styles/', '待开发'], ['LG', '登录', 'COM', 'src/login/', '待开发']]) => `# 需求总览

## 一、需求摘要

登录。

## 三、模块表

| 模块码 | 名称 | 依赖 | 写入路径 | 状态 |
| --- | --- | --- | --- | --- |
${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}

## 七、项目命令

| 项 | 内容 |
| --- | --- |
| 地址 | http://localhost:3000 |
`;

export const MODULE = (code, name, asserts = [['正常'], ['出错']]) => `# ${code} ${name}

## 二、功能点与断言

### F-${code}-1 主功能

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
${asserts.map((a, i) => `| A-${code}-${i + 1} | ${a[0]} | 前置${i + 1} | 操作${i + 1} | 期望${i + 1} |`).join('\n')}
`;

export function seedPrd(dir, files = null) {
  const f = files || { '_index.md': INDEX(), 'COM-公共.md': MODULE('COM', '公共'), 'LG-登录.md': MODULE('LG', '登录') };
  for (const [n, c] of Object.entries(f)) write(dir, `.cc-code/prd/${n}`, c);
}

export function plan({ chain = 'plan-feature', exec = 'agent-feature', frontend = '无', blocks = {}, extra = '', proto = true, logic = true, table = true } = {}) {
  const body = Object.entries(blocks).map(([p, c]) => `<!-- cc-code:file ${p} -->\n${c}\n<!-- cc-code:end -->`).join('\n\n');
  return `# 确认包

链路：${chain}
执行：${exec}
前端改动：${frontend}

${logic ? '## 一、逻辑图\n\n```\nA → B\n```\n' : ''}
${proto ? '## 二、原型图\n\n```\n[ 按钮 ]\n```\n' : ''}
${table ? '## 三、修改对比表\n\n| 模块 | 功能点 | 改前 | 改后 | 断言 | 影响模块 |\n| --- | --- | --- | --- | --- | --- |\n| 登录 | 主功能 | 无 | 有 | A-LG-1 | 公共 |\n' : ''}
${extra}

## 六、需求明细

${body}
`;
}
