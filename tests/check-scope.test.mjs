import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { PLUGIN, tempProject, seedPrd, bash, write, S, INDEX, MODULE } from './helpers.mjs';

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
  const empty = bash('check-scope.sh', ['rerun', 'XX'], d);
  assert.equal(empty.code, 2, empty.out);
  assert.match(empty.out, /^MISSING XX\/modules$/m);
  assert.match(empty.out, /^INCOMPLETE XX 覆盖为空$/m);
  assert.match(empty.out, /^RUNMOD XX MISSING /m);
  assert.match(empty.out, /^RERUN modules=1 failed=1$/m);
  assert.doesNotMatch(empty.out, /=== XX PASS/);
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

test('rerun：脚本超时连同子进程一起杀掉，归为 INCOMPLETE 而非业务失败', () => {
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
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stdout, /^=== LG INCOMPLETE$/m);
  assert.match(r.stdout, /^INCOMPLETE LG 脚本故障或未运行$/m);
  assert.match(r.stdout, /^OUT FAIL A-LG-1 超时（>2 秒）$/m);
  assert.match(r.stdout, /^RUNMOD LG INCOMPLETE total=1 failed=1 expected=1$/m);
  assert.doesNotMatch(r.stdout, /=== LG PASS/);
  assert.equal(left, '');
});

test('browser：输出 PLAYWRIGHT_SKIP_BROWSER_GC 与 CC_BROWSER_CHANNEL', () => {
  const d = tempProject();
  const r = bash('check-scope.sh', ['browser'], d);
  assert.equal(r.code, 0);
  assert.match(r.out, /^export PLAYWRIGHT_SKIP_BROWSER_GC=1$/m);
  assert.match(r.out, /^export CC_BROWSER_CHANNEL=/m);
});

function runEnv(args, cwd, env = {}) {
  const r = spawnSync('bash', [S('check-scope.sh'), ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 120000 });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

test('register：复制 check-lib、语法错报 SYNTAX、通过的登记指纹与 covers-write 一致', () => {
  const d = tempProject();
  tenAsserts(d);
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', "import { run } from '../check-lib.mjs';\nrun(async () => {});\n");
  write(d, '.cc-code/test/check/LG/A-LG-2.mjs', 'const x = ;\n');
  write(d, '.cc-code/test/check/LG/helper.mjs', 'export const y = 1;\n');
  let r = bash('check-scope.sh', ['register'], d);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^SYNTAX A-LG-2 SyntaxError: /m);
  assert.match(r.out, /^REGISTERED 1$/m);
  const lib = path.join(d, '.cc-code/test/check/check-lib.mjs');
  assert.equal(fs.readFileSync(lib, 'utf8'), fs.readFileSync(path.join(PLUGIN, 'templates/check-lib.mjs'), 'utf8'));
  assert.ok(fs.existsSync(path.join(d, '.cc-code/test/check/LG/run.sh')));
  const cv = () => fs.readFileSync(path.join(d, '.cc-code/test/check/LG/covers.list'), 'utf8').trim().split('\n').map(l => l.split('\t'));
  let rows = cv();
  assert.deepEqual(rows.map(x => [x[0], x[2]]), [['A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs']]);
  const fp = rows[0][1];
  bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs'], d);
  assert.equal(cv()[0][1], fp);
  write(d, '.cc-code/test/check/LG/A-LG-2.mjs', 'process.exit(0);\n');
  fs.writeFileSync(lib, '旧的');
  r = bash('check-scope.sh', ['register', 'LG'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^REGISTERED 2$/m);
  assert.doesNotMatch(r.out, /SYNTAX/);
  assert.equal(cv().length, 2);
  assert.notEqual(fs.readFileSync(lib, 'utf8'), '旧的');
  write(d, 'ids.txt', 'A-LG-1\nA-LG-2\n');
  assert.match(bash('check-scope.sh', ['covers', 'ids.txt'], d).out, /COVERS=ok total=2 reuse=2/);
  assert.match(bash('check-scope.sh', ['register', 'XX'], d).out, /^REGISTERED 0$/m);
});

test('rerun：运行前复制 check-lib，导出 CC_START_CMD（取项目命令「启动」行，缺省 npm start）', () => {
  const d = tempProject();
  tenAsserts(d);
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', 'console.log("CMD=" + process.env.CC_START_CMD); process.exit(1)\n');
  bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs'], d);
  const env = { ...process.env };
  delete env.CC_START_CMD;
  const go = () => {
    const r = spawnSync('bash', [S('check-scope.sh'), 'rerun', 'LG'], { cwd: d, encoding: 'utf8', env });
    return r.stdout;
  };
  assert.match(go(), /FAIL A-LG-1 CMD=npm start$/m);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/test/check/check-lib.mjs')));
  const idx = path.join(d, '.cc-code/prd/_index.md');
  fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('| 地址 |', '| 启动 | `node server.js --port 1` |\n| 地址 |'));
  assert.match(go(), /FAIL A-LG-1 CMD=node server\.js --port 1$/m);
  fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('| 启动 | `node server.js --port 1` |', '| 启动 | 无 |'));
  assert.match(go(), /FAIL A-LG-1 CMD=npm start$/m);
});

test('stop：没有 app.pid 静默退出 0；有则停掉该进程组并删 pid 文件', async () => {
  const d = tempProject();
  let r = spawnSync('bash', [S('check-scope.sh'), 'stop'], { cwd: d, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(`${r.stdout}${r.stderr}`, '');
  const tag = `cc-stop-${process.pid}-${Date.now() % 100000}`;
  const p = spawn('node', ['-e', 'setInterval(() => {}, 1000)', tag], { detached: true, stdio: 'ignore' });
  const pidFile = path.join(d, '.cc-code/.runtime/app.pid');
  write(d, '.cc-code/.runtime/app.pid', `${p.pid}\n`);
  try {
    r = spawnSync('bash', [S('check-scope.sh'), 'stop'], { cwd: d, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(fs.existsSync(pidFile), false);
    assert.equal(spawnSync('pgrep', ['-f', tag], { encoding: 'utf8' }).stdout.trim(), '');
  } finally {
    spawnSync('pkill', ['-KILL', '-f', tag]);
  }
});

const RG_SERVER = withNew => `const http = require('node:http');
http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200); res.end('ok'); return; }
  ${withNew ? "if (req.url === '/new') { res.writeHead(200); res.end('new'); return; }" : ''}
  res.writeHead(404); res.end('no');
}).listen(Number(process.env.PORT));
`;

function redgreenRepo() {
  const d = tempProject();
  tenAsserts(d);
  const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: d, encoding: 'utf8' }).trim();
  write(d, 'server.js', RG_SERVER(false));
  git('add', '-A');
  git('commit', '-qm', 'v1');
  const c1 = git('rev-parse', 'HEAD');
  write(d, 'server.js', RG_SERVER(true));
  git('add', '-A');
  git('commit', '-qm', 'v2');
  fs.mkdirSync(path.join(d, 'node_modules/keep'), { recursive: true });
  const lib = "import { api, expect, run } from '../check-lib.mjs';\n";
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', `${lib}run(async () => { const r = await api('GET', '/new'); expect(r.status === 200, 200, r.status); });\n`);
  write(d, '.cc-code/test/check/LG/A-LG-2.mjs', `${lib}run(async () => { const r = await api('GET', '/health'); expect(r.status === 200, 200, r.status); });\n`);
  bash('check-scope.sh', ['register', 'LG'], d);
  return { d, c1, git };
}

test('redgreen：旧版本上新断言失败记 RED、两版都过记 GREEN（退出 1）、无脚本 MISSING；不残留 worktree 与进程', () => {
  const { d, c1, git } = redgreenRepo();
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: c1, asserts: ['A-LG-1', 'A-LG-2', 'A-LG-3'] }));
  const t = `cc-rg-${process.pid}-${Date.now() % 100000}`;
  try {
    const r = runEnv(['redgreen'], d, { CC_START_CMD: `node server.js ${t}`, CC_CHECK_TIMEOUT: '20' });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /^RED A-LG-1$/m);
    assert.match(r.out, /^GREEN A-LG-2$/m);
    assert.match(r.out, /^MISSING A-LG-3$/m);
    assert.match(r.out, /^REDGREEN=green 1$/m);
    assert.equal(spawnSync('pgrep', ['-f', t], { encoding: 'utf8' }).stdout.trim(), '');
  } finally {
    spawnSync('pkill', ['-KILL', '-f', t]);
  }
  assert.equal(git('worktree', 'list').split('\n').length, 1);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/redgreen')), false);
  assert.ok(fs.existsSync(path.join(d, 'node_modules/keep')));
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: c1, asserts: ['A-LG-1'] }));
  const r2 = runEnv(['redgreen'], d, { CC_START_CMD: `node server.js ${t}`, CC_CHECK_TIMEOUT: '20' });
  assert.equal(r2.code, 0, r2.out);
  assert.match(r2.out, /^REDGREEN=ok$/m);
});

test('redgreen：操作异常和带输出的非零退出不是业务断言失败', () => {
  const { d, c1 } = redgreenRepo();
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: c1, asserts: ['A-LG-1', 'A-LG-2'] }));
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', "import { run } from '../check-lib.mjs'; run(async () => { throw new Error('启动异常'); });");
  write(d, '.cc-code/test/check/LG/A-LG-2.mjs', "console.log('期望 成功，实际 故障'); process.exit(1);");
  const r = runEnv(['redgreen'], d, { CC_START_CMD: 'node server.js' });
  assert.equal(r.code, 1, r.out);
  for (const n of [1, 2]) assert.match(r.out, new RegExp(`^UNVERIFIED A-LG-${n} 脚本故障`, 'm'));
  assert.doesNotMatch(r.out, /^RED /m);
});

test('redgreen：单次需求确认并核定后的修复必须有可复现断言，功能变更新增断言必须有旧版', () => {
  const d = tempProject();
  for (const [chain, asserts] of [['plan-debug', []], ['plan-feature', ['A-LG-1']]]) {
    write(d, '.cc-code/.runtime/state.json', JSON.stringify({ taskId: 't', chain, pendingApplied: true }));
    write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: null, asserts }));
    const r = bash('check-scope.sh', ['redgreen'], d);
    assert.equal(r.code, 1);
    assert.match(r.out, /^REDGREEN=unverified$/m);
  }
});

test('redgreen：启动命令取项目命令「启动」行；旧版本起不来 → UNVERIFIED + REDGREEN=unverified，不算 RED', () => {
  const { d, c1, git } = redgreenRepo();
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: c1, asserts: ['A-LG-1', 'A-LG-2'] }));
  const idx = path.join(d, '.cc-code/prd/_index.md');
  fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('| 地址 |', '| 启动 | node server.js |\n| 地址 |'));
  const env = { CC_CHECK_TIMEOUT: '20' };
  const clean = { ...process.env };
  delete clean.CC_START_CMD;
  let r = spawnSync('bash', [S('check-scope.sh'), 'redgreen'], { cwd: d, encoding: 'utf8', env: { ...clean, ...env } });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /^GREEN A-LG-2$/m);
  r = spawnSync('bash', [S('check-scope.sh'), 'redgreen'], { cwd: d, encoding: 'utf8', env: { ...clean, ...env, CC_START_CMD: 'exit 3' } });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /^UNVERIFIED A-LG-1 旧版应用未启动$/m);
  assert.match(r.stdout, /^UNVERIFIED A-LG-2 旧版应用未启动$/m);
  assert.match(r.stdout, /^REDGREEN=unverified$/m);
  assert.doesNotMatch(r.stdout, /^RED /m);
  assert.equal(git('worktree', 'list').split('\n').length, 1);
});

test('redgreen：没有 base.json / commit 为 null / 断言为空 → skip；提交不存在 → UNVERIFIED 阻止通过', () => {
  const d = tempProject();
  tenAsserts(d);
  const skip = () => {
    const r = bash('check-scope.sh', ['redgreen'], d);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^REDGREEN=skip$/m);
  };
  skip();
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: null, asserts: ['A-LG-1'] }));
  skip();
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: 'abc', asserts: [] }));
  skip();
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: 'deadbeefdeadbeef', asserts: ['A-LG-1'] }));
  const r = bash('check-scope.sh', ['redgreen'], d);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^UNVERIFIED A-LG-1 基线提交不存在$/m);
  assert.match(r.out, /^REDGREEN=unverified$/m);
  assert.doesNotMatch(r.out, /REDGREEN=skip/);
});

test('redgreen：只有缺脚本 → MISSING + REDGREEN=missing，不算 RED；脚本抛错 / 超时 → UNVERIFIED；worktree 建不起来 → UNVERIFIED', () => {
  const a = redgreenRepo();
  write(a.d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: a.c1, asserts: ['A-LG-3'] }));
  let r = runEnv(['redgreen'], a.d, { CC_START_CMD: 'node server.js', CC_CHECK_TIMEOUT: '20' });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^MISSING A-LG-3$/m);
  assert.match(r.out, /^REDGREEN=missing 1$/m);
  assert.doesNotMatch(r.out, /^RED /m);

  const b = redgreenRepo();
  write(b.d, '.cc-code/test/check/LG/A-LG-1.mjs', 'throw new Error("boom")\n');
  assert.equal(bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs'], b.d).code, 0);
  write(b.d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: b.c1, asserts: ['A-LG-1'] }));
  r = runEnv(['redgreen'], b.d, { CC_START_CMD: 'node server.js', CC_CHECK_TIMEOUT: '20' });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^UNVERIFIED A-LG-1 脚本故障$/m);
  assert.match(r.out, /^REDGREEN=unverified$/m);
  assert.doesNotMatch(r.out, /^RED /m);

  const c = redgreenRepo();
  write(c.d, '.cc-code/test/check/LG/A-LG-1.mjs', 'setInterval(() => {}, 1000)\n');
  assert.equal(bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs'], c.d).code, 0);
  write(c.d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: c.c1, asserts: ['A-LG-1'] }));
  r = runEnv(['redgreen'], c.d, { CC_START_CMD: 'node server.js', CC_CHECK_TIMEOUT: '2' });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^UNVERIFIED A-LG-1 断言脚本超时$/m);
  assert.match(r.out, /^REDGREEN=unverified$/m);
  assert.doesNotMatch(r.out, /^RED /m);

  const e = redgreenRepo();
  write(e.d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: e.c1, asserts: ['A-LG-1', 'A-LG-2'] }));
  write(e.d, '.git/worktrees', 'block\n');
  try {
    r = runEnv(['redgreen'], e.d, { CC_START_CMD: 'node server.js', CC_CHECK_TIMEOUT: '20' });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /^UNVERIFIED A-LG-1 无法建立旧版本工作区$/m);
    assert.match(r.out, /^UNVERIFIED A-LG-2 无法建立旧版本工作区$/m);
    assert.match(r.out, /^REDGREEN=unverified$/m);
    assert.equal(r.out.split('\n').filter(l => l.startsWith('RED ')).length, 0);
  } finally {
    try { fs.unlinkSync(path.join(e.d, '.git/worktrees')); } catch {}
  }
});

test('rerun：缺 run.sh、脚本被删、输出结构异常（漏跑 / 0 失败 / 失败行不符 / 无 TOTAL / 异常退出）都不能算通过', () => {
  const d = tempProject();
  tenAsserts(d);
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', 'process.exit(0)\n');
  bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs'], d);
  const runSh = path.join(d, '.cc-code/test/check/LG/run.sh');
  const script = path.join(d, '.cc-code/test/check/LG/A-LG-1.mjs');
  const cases = [
    { body: 'echo "FAIL A-LG-1 bad"; echo "TOTAL=1 FAILED=0"; exit 0\n', expect: /INCOMPLETE LG 退出码 0 但存在失败/ },
    { body: 'echo "TOTAL=0 FAILED=0"; exit 0\n', expect: /INCOMPLETE LG 实际检测 0 项，覆盖 1 项/ },
    { body: 'echo "TOTAL=1 FAILED=0"; exit 1\n', expect: /INCOMPLETE LG 退出码 1 但失败数为 0/ },
    { body: 'echo "TOTAL=1 FAILED=1"; exit 1\n', expect: /INCOMPLETE LG 失败行 0 与 FAILED=1 不一致/ },
    { body: 'echo "FAIL A-LG-1 bad"; echo "TOTAL=1 FAILED=1"; exit 1\n', expect: null },
    { body: 'echo "FAIL A-LG-1 bad"; exit 1\n', expect: /INCOMPLETE LG 检测输出缺少 TOTAL/ },
    { body: 'echo "TOTAL=0 FAILED=0"; exit 0\n', expect: /INCOMPLETE LG 实际检测 0 项，覆盖 1 项/ },
    { body: 'echo "TOTAL=1 FAILED=0"; exit 2\n', expect: /INCOMPLETE LG 异常退出码 2/ },
  ];
  try {
    for (const c of cases) {
      write(d, '.cc-code/test/check/LG/run.sh', c.body);
      const r = bash('check-scope.sh', ['rerun', 'LG'], d);
      if (c.expect) {
        assert.equal(r.code, 2, r.out);
        assert.match(r.out, c.expect);
        assert.doesNotMatch(r.out, /=== LG PASS/);
        assert.match(r.out, /^RERUN modules=1 failed=1$/m);
      } else {
        assert.equal(r.code, 1, r.out);
        assert.match(r.out, /^=== LG FAIL$/m);
        assert.match(r.out, /^FAIL A-LG-1 bad$/m);
        assert.match(r.out, /^RUNMOD LG FAIL total=1 failed=1 expected=1$/m);
      }
    }
    fs.unlinkSync(runSh);
    let r = bash('check-scope.sh', ['rerun', 'LG'], d);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /^MISSING LG\/run$/m);
    assert.match(r.out, /^RUNMOD LG MISSING /m);
    bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs'], d);
    fs.unlinkSync(script);
    r = bash('check-scope.sh', ['rerun', 'LG'], d);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /^MISSING A-LG-1$/m);
    assert.match(r.out, /^INCOMPLETE LG 脚本缺失或未登记$/m);
    assert.doesNotMatch(r.out, /=== LG PASS/);
  } finally {
    if (!fs.existsSync(runSh)) write(d, '.cc-code/test/check/LG/run.sh', '#!/usr/bin/env bash\necho "TOTAL=0 FAILED=0"\n');
  }
});
