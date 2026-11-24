import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const SCRIPT = path.resolve('scripts/team-check.sh');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-tc-home-'));
const dirs = [];
const env = { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', CC_CODE_HOME: '' };
let passed = 0;
const check = (name, condition, detail = '') => {
  if (!condition) throw new Error(`FAIL ${name}${detail ? `\n${detail}` : ''}`);
  passed++;
  console.log(`PASS ${name}`);
};

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-tc-'));
  dirs.push(dir);
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, env, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'tester@example.com');
  git('config', 'user.name', 'tester');
  fs.mkdirSync(path.join(dir, '.cc-code'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.git', 'info'), { recursive: true });
  fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), '.cc-code/\n');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n');
  git('add', '.');
  git('commit', '-q', '-m', 'second');
  return { dir, git };
}

const run = (dir, ...args) => spawnSync('bash', [SCRIPT, ...args], { cwd: dir, env, encoding: 'utf8' });

{
  const { dir } = repo();
  const r = run(dir, 'branch', 'plan-feature', 'demo');
  check('branch 已退役：提示零 git 动作并拒绝', r.status === 3 && /退役/.test(r.stdout) && /不切/.test(r.stdout), r.stdout + r.stderr);
}

{
  const { dir } = repo();
  const out = run(dir, 'author').stdout.trim();
  check('author：取 git 邮箱前缀为作者码', out === 'tester', out);
}

{
  const { dir } = repo();
  const r = run(dir, 'role', '维护者');
  check('role：无 team.md 时不设防', /^ROLE=open/m.test(r.stdout), r.stdout + r.stderr);
}

{
  const { dir, git } = repo();
  git('checkout', '-q', '-b', 'tester/feature/x-250101');
  fs.mkdirSync(path.join(dir, '.cc-code', 'active'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.cc-code', 'active', 'prd.md'), '| 模块 | 名称 | 状态 |\n| --- | --- | --- |\n| LG | 登录 | 草稿 |\nA-LG-1\n');
  git('add', '-f', '.cc-code/active/prd.md');
  git('commit', '-q', '-m', 'spec');
  const r = run(dir, 'collide', 'main');
  check('collide：干净分支对照主干无撞号', /^CHECK=ok/m.test(r.stdout), r.stdout + r.stderr);
}

for (const dir of [...dirs, home]) fs.rmSync(dir, { recursive: true, force: true });
console.log(`RESULT pass=${passed} fail=0`);
