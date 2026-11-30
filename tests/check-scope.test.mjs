import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { tempProject, seedPrd, bash, write, S, INDEX, MODULE } from './helpers.mjs';

function tenAsserts(d) {
  const rows = Array.from({ length: 10 }, (_, i) => [i === 1 ? '出错' : '正常']);
  seedPrd(d, { '_index.md': INDEX([['LG', '登录', '-', 'src/', '待开发']]), 'LG-登录.md': MODULE('LG', '登录', rows) });
}

test('covers：REUSE / STALE / NEW，按完整断言号算指纹（改 A-LG-10 不影响 A-LG-1）', () => {
  const d = tempProject();
  tenAsserts(d);
  for (const id of ['A-LG-1', 'A-LG-10']) {
    write(d, `.cc-code/test/check/LG/${id}.mjs`, 'process.exit(0)\n');
    assert.equal(bash('check-scope.sh', ['covers-write', 'LG', id, `.cc-code/test/check/LG/${id}.mjs`], d).code, 0);
  }
  assert.ok(fs.existsSync(path.join(d, '.cc-code/test/check/LG/run.sh')));
  write(d, 'ids.txt', 'A-LG-1\nA-LG-10\nA-LG-2\n');
  let r = bash('check-scope.sh', ['covers', 'ids.txt'], d);
  assert.match(r.out, /REUSE A-LG-1 /);
  assert.match(r.out, /REUSE A-LG-10 /);
  assert.match(r.out, /NEW A-LG-2/);
  const f = path.join(d, '.cc-code/prd/LG-登录.md');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('期望10', '期望十'));
  r = bash('check-scope.sh', ['covers', 'ids.txt'], d);
  assert.match(r.out, /REUSE A-LG-1 /);
  assert.match(r.out, /STALE A-LG-10 /);
});

test('covers：登记过但脚本文件被删 → NEW', () => {
  const d = tempProject();
  tenAsserts(d);
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', 'process.exit(0)\n');
  bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs'], d);
  fs.unlinkSync(path.join(d, '.cc-code/test/check/LG/A-LG-1.mjs'));
  write(d, 'ids.txt', 'A-LG-1\n');
  assert.match(bash('check-scope.sh', ['covers', 'ids.txt'], d).out, /NEW A-LG-1 脚本文件不存在/);
  assert.equal(bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-2', 'nope.mjs'], d).code, 3);
});

test('rerun：失败行带断言号与原因；首次失败重试通过标 FLAKY；可只跑指定模块', () => {
  const d = tempProject();
  tenAsserts(d);
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', 'process.exit(0)\n');
  write(d, '.cc-code/test/check/LG/A-LG-2.mjs', 'console.log("期望 /dashboard，实际 /login"); process.exit(1)\n');
  const marker = path.join(d, 'flaky.flag');
  write(d, '.cc-code/test/check/LG/A-LG-3.mjs', `import fs from 'node:fs'; if (!fs.existsSync(${JSON.stringify(marker)})) { fs.writeFileSync(${JSON.stringify(marker)}, '1'); console.log('超时'); process.exit(1) }\n`);
  for (const id of ['A-LG-1', 'A-LG-2', 'A-LG-3']) bash('check-scope.sh', ['covers-write', 'LG', id, `.cc-code/test/check/LG/${id}.mjs`], d);
  const r = bash('check-scope.sh', ['rerun', 'LG'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL A-LG-2 期望 \/dashboard，实际 \/login/);
  assert.match(r.out, /FLAKY A-LG-3/);
  assert.match(r.out, /RERUN modules=1 failed=1/);
  assert.match(bash('check-scope.sh', ['rerun', 'XX'], d).out, /RERUN modules=0 failed=0/);
});

test('assertions：无远端时取全部断言；有远端时只取本次改动', () => {
  const d = tempProject();
  tenAsserts(d);
  assert.match(bash('check-scope.sh', ['assertions'], d).out, /ASSERTIONS=10/);
  const remote = fs.mkdtempSync(path.join(path.dirname(d), 'cc-code-remote-'));
  const git = (...a) => execFileSync('git', a, { cwd: d });
  execFileSync('git', ['init', '-q', '--bare'], { cwd: remote });
  git('add', '-A');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'prd');
  git('remote', 'add', 'origin', remote);
  git('push', '-q', 'origin', 'HEAD:refs/heads/master');
  git('fetch', '-q', 'origin');
  const f = path.join(d, '.cc-code/prd/LG-登录.md');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('期望3 |', '期望三 |'));
  assert.match(bash('check-scope.sh', ['assertions'], d).out, /ASSERTIONS=1/);
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/.runtime/check/assertions.list'), 'utf8').trim(), 'A-LG-3');
});

test('pass / verify / 过期 / fail', () => {
  const d = tempProject();
  tenAsserts(d);
  assert.equal(bash('check-scope.sh', ['verify'], d).code, 1);
  bash('check-scope.sh', ['scope'], d);
  bash('check-scope.sh', ['pass', '登录'], d);
  assert.equal(bash('check-scope.sh', ['verify'], d).code, 0);
  write(d, 'src/a.ts', 'x\n');
  assert.equal(bash('check-scope.sh', ['verify'], d).code, 3);
  bash('check-scope.sh', ['fail', '2', '登录'], d);
  assert.equal(bash('check-scope.sh', ['verify'], d).code, 2);
});

test('生成的 run.sh 零注释', () => {
  const d = tempProject();
  tenAsserts(d);
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', 'process.exit(0)\n');
  bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs'], d);
  const lines = fs.readFileSync(path.join(d, '.cc-code/test/check/LG/run.sh'), 'utf8').split('\n');
  assert.deepEqual(lines.filter(l => /^\s*#/.test(l) && !l.startsWith('#!')), []);
});

test('covers-write：同一模块 8 个并发登记，covers.list 恰好 8 行且锁已释放', async () => {
  const d = tempProject();
  tenAsserts(d);
  const ids = Array.from({ length: 8 }, (_, i) => `A-LG-${i + 1}`);
  for (const id of ids) write(d, `.cc-code/test/check/LG/${id}.mjs`, 'process.exit(0)\n');
  const codes = await Promise.all(ids.map(id => new Promise(resolve => {
    const p = spawn('bash', [S('check-scope.sh'), 'covers-write', 'LG', id, `.cc-code/test/check/LG/${id}.mjs`], { cwd: d, stdio: 'ignore' });
    p.on('close', resolve);
  })));
  assert.deepEqual(codes, ids.map(() => 0));
  const lines = fs.readFileSync(path.join(d, '.cc-code/test/check/LG/covers.list'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 8);
  assert.deepEqual(lines.map(l => l.split('\t')[0]).sort(), [...ids].sort());
  assert.equal(fs.existsSync(path.join(d, '.cc-code/test/check/LG/.covers.lock')), false);
});

test('rerun：脚本超时连同子进程一起杀掉，报超时并照常重试', () => {
  const d = tempProject();
  tenAsserts(d);
  const secs = `300.${process.pid}${Date.now() % 1000}`;
  const tag = `sleep ${secs}`;
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', `import { spawn } from 'node:child_process';\nspawn('sleep', [${JSON.stringify(secs)}], { stdio: 'inherit' });\nsetInterval(() => {}, 1000);\n`);
  bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs'], d);
  const start = Date.now();
  const r = spawnSync('bash', [S('check-scope.sh'), 'rerun', 'LG'], { cwd: d, encoding: 'utf8', env: { ...process.env, CC_CHECK_TIMEOUT: '2' }, timeout: 30000 });
  const elapsed = Date.now() - start;
  const left = spawnSync('pgrep', ['-f', tag], { encoding: 'utf8' }).stdout.trim();
  if (left) spawnSync('pkill', ['-KILL', '-f', tag]);
  assert.ok(elapsed < 15000, `rerun 用时 ${elapsed}ms`);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FAIL A-LG-1 超时（>2 秒）/);
  assert.equal(left, '');
});

test('browser：输出 PLAYWRIGHT_SKIP_BROWSER_GC 与 CC_BROWSER_CHANNEL', () => {
  const d = tempProject();
  const r = bash('check-scope.sh', ['browser'], d);
  assert.equal(r.code, 0);
  assert.match(r.out, /^export PLAYWRIGHT_SKIP_BROWSER_GC=1$/m);
  assert.match(r.out, /^export CC_BROWSER_CHANNEL=/m);
});
