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

function branch(dir) {
  const r = spawnSync('bash', [SCRIPT, 'branch', 'plan-feature', 'demo'], { cwd: dir, env, encoding: 'utf8' });
  const kv = Object.fromEntries(r.stdout.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  return { status: r.status, raw: r.stdout + r.stderr, ...kv };
}

const dirty = (dir) => fs.appendFileSync(path.join(dir, 'a.txt'), 'x\n');

{
  const { dir } = repo();
  const r = branch(dir);
  check('主干且干净：规划后再切新分支，不用准备动作', r.status === 0 && r.ACTION === 'new' && r.PREP === 'none' && r.BASE === 'main'
    && r.BRANCH.startsWith('tester/feature/demo-'), r.raw);
}

{
  const { dir } = repo();
  dirty(dir);
  const r = branch(dir);
  check('主干有未提交改动：停手', r.status === 1 && r.ACTION === 'stop', r.raw);
}

{
  const { dir, git } = repo();
  git('checkout', '-q', '--detach');
  const r = branch(dir);
  check('游离在主干顶端视同在主干', r.status === 0 && r.ACTION === 'new' && r.PREP === 'none' && r.BASE === 'main', r.raw);
}

{
  const { dir, git } = repo();
  git('checkout', '-q', '--detach', 'HEAD~1');
  const r = branch(dir);
  check('游离在非顶端：仍然停手', r.status === 1 && r.ACTION === 'stop' && /游离/.test(r.REASON), r.raw);
}

{
  const { dir, git } = repo();
  git('checkout', '-q', '-b', 'someone/feature/x-250101');
  const r = branch(dir);
  check('在别人的分支且干净：先回主干基线规划', r.status === 0 && r.ACTION === 'new' && r.PREP === 'detach' && /别人的分支/.test(r.REASON), r.raw);
  dirty(dir);
  const d = branch(dir);
  check('在别人的分支且有改动：停手', d.status === 1 && d.ACTION === 'stop', d.raw);
}

{
  const { dir, git } = repo();
  git('checkout', '-q', '-b', 'tester/feature/mine-250101');
  fs.writeFileSync(path.join(dir, 'c.txt'), 'c\n');
  git('add', '.');
  git('commit', '-q', '-m', 'work');
  const r = branch(dir);
  check('自己的未交付分支：沿用', r.status === 0 && r.ACTION === 'keep' && r.BRANCH === 'tester/feature/mine-250101' && r.COMMIT_PREV === 'no' && !('PREP' in r), r.raw);
  dirty(dir);
  const d = branch(dir);
  check('自己的未交付分支有改动：沿用并要求先提交上一任务', d.ACTION === 'keep' && d.COMMIT_PREV === 'yes', d.raw);
}

{
  const { dir, git } = repo();
  git('checkout', '-q', '-b', 'tester/feature/old-250101', 'HEAD~1');
  const r = branch(dir);
  check('自己的分支已并入主干：先回主干基线规划', r.status === 0 && r.ACTION === 'new' && r.PREP === 'detach' && /已合并/.test(r.REASON), r.raw);
}

{
  const { dir, git } = repo();
  git('checkout', '-q', '-b', 'tester/feature/dlv-250101');
  fs.writeFileSync(path.join(dir, 'c.txt'), 'c\n');
  git('add', '.');
  git('commit', '-q', '-m', 'work');
  const marker = path.join(dir, '.cc-code', 'docs', 'check', 'artifacts', 'check', 'delivered');
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, 'tester/feature/dlv-250101\n');
  const r = branch(dir);
  check('已交付的分支：先回主干基线规划', r.status === 0 && r.ACTION === 'new' && r.PREP === 'detach' && /已交付/.test(r.REASON), r.raw);
}

for (const dir of [...dirs, home]) fs.rmSync(dir, { recursive: true, force: true });
console.log(`RESULT pass=${passed} fail=0`);
