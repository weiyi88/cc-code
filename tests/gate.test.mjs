import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { S, tempProject, seedPrd, write, INDEX, MODULE } from './helpers.mjs';

const LIB = "import { api, expect, freshApp, run } from '../check-lib.mjs';\n";
const HEALTH = `${LIB}run(async () => { const r = await api('GET', '/health'); expect(r.status === 200, 200, r.status); });\n`;
const FRESH = `${LIB}run(async () => { const { base } = await freshApp(); const r = await api('GET', '/health', null, { base }); expect(r.status === 200, 200, r.status); });\n`;
const NEW = `${LIB}run(async () => { const r = await api('GET', '/new'); expect(r.status === 200, 200, r.status); });\n`;
const MISSING = `${LIB}run(async () => { const r = await api('GET', '/missing'); expect(r.status === 200, 200, r.status); });\n`;
const EMPTY = `${LIB}run(async () => {});\n`;

const SERVER = withNew => `const http = require('node:http');
http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200); res.end('ok'); return; }
  ${withNew ? "if (req.url === '/new') { res.writeHead(200); res.end('new'); return; }" : ''}
  res.writeHead(404); res.end('no');
}).listen(Number(process.env.PORT));
`;

function freePort() {
  return new Promise(resolve => {
    const s = net.createServer();
    s.listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

const tags = [];
function tagOf() {
  const t = `ccgate${process.pid}x${Date.now() % 1000000}x${tags.length}`;
  tags.push(t);
  return t;
}

test.after(() => {
  for (const t of tags) spawnSync('pkill', ['-KILL', '-f', t]);
});

const alive = tag => spawnSync('pgrep', ['-f', tag], { encoding: 'utf8' }).stdout.trim() !== '';

async function project({ start, install = '-', build = '-', scripts = { 'A-LG-1': HEALTH, 'A-LG-2': FRESH }, commit = true } = {}) {
  const d = tempProject();
  const port = await freePort();
  const tag = tagOf();
  const cmd = start === undefined ? `node server.js ${tag}` : start(tag);
  const idx = INDEX([['LG', '登录', '-', 'src/', '待开发']]).replace(
    '| 地址 | http://localhost:3000 |',
    `| 安装 | ${install} |\n| 构建 | ${build} |\n| 启动 | \`${cmd}\` |\n| 地址 | http://localhost:${port} |`,
  );
  seedPrd(d, { '_index.md': idx, 'LG-登录.md': MODULE('LG', '登录', Object.keys(scripts).map((_, i) => [i ? '正常' : '出错'])) });
  write(d, 'server.js', SERVER(true));
  for (const [id, src] of Object.entries(scripts)) write(d, `.cc-code/test/check/LG/${id}.mjs`, src);
  const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: d, encoding: 'utf8' }).trim();
  if (commit) {
    git('add', '-A');
    git('commit', '-qm', 'v2');
  }
  return { d, port, tag, git };
}

function gate(d, args = [], env = {}) {
  const clean = { ...process.env };
  delete clean.CC_START_CMD;
  delete clean.CC_BASE_URL;
  const r = spawnSync('bash', [S('check-scope.sh'), 'gate', ...args], { cwd: d, encoding: 'utf8', env: { ...clean, CC_CHECK_TIMEOUT: '20', ...env }, timeout: 240000 });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

const json = (d, f) => JSON.parse(fs.readFileSync(path.join(d, '.cc-code/.runtime', f), 'utf8'));
const pidFile = d => path.join(d, '.cc-code/.runtime/app.pid');

async function up(port) {
  try {
    await fetch(`http://localhost:${port}/health`, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

test('gate：全过 → GATE=pass，stdout 只有结果行，应用已停，gate.json 与 status.md 最近结果写入', async () => {
  const { d, port, tag } = await project();
  execFileSync('node', [S('state.mjs'), 'start', 'plan-mvp'], { cwd: d });
  const r = gate(d);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n'), ['GATE=pass 2/2']);
  assert.match(r.err, /\[gate \d+\] /);
  assert.equal(alive(tag), false);
  assert.equal(fs.existsSync(pidFile(d)), false);
  assert.equal(await up(port), false);
  const j = json(d, 'gate.json');
  assert.equal(j.result, 'pass');
  assert.equal(j.total, 2);
  assert.equal(j.passed, 2);
  assert.deepEqual(j.failed, []);
  assert.deepEqual(j.vacuous, []);
  assert.equal(j.redgreen.status, 'skip');
  assert.ok(Number.isInteger(j.seconds));
  assert.match(fs.readFileSync(path.join(d, '.cc-code/status.md'), 'utf8'), /最近结果 \| 检测闸门：检测 2\/2｜先红后绿 跳过｜反证 0/);
});

test('gate：永远通过的脚本 → VACUOUS + GATE=scripts；用 freshApp 的正常脚本不被误判；不启动应用', async () => {
  const { d, tag } = await project({ scripts: { 'A-LG-1': EMPTY, 'A-LG-2': FRESH, 'A-LG-3': HEALTH } });
  const r = gate(d, ['--chain', 'plan-mvp', 'LG']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n'), ['VACUOUS A-LG-1', 'NEXT=rewrite 1/2', 'GATE=scripts']);
  assert.equal(alive(tag), false);
  const j = json(d, 'gate.json');
  assert.equal(j.result, 'scripts');
  assert.deepEqual(j.vacuous, ['A-LG-1']);
  assert.equal(j.total, 3);
});

test('gate：语法错与缺脚本 → SYNTAX / MISSING + GATE=scripts', async () => {
  const { d } = await project({ scripts: { 'A-LG-1': HEALTH, 'A-LG-2': 'const x = ;\n' } });
  const idx = path.join(d, '.cc-code/prd/LG-登录.md');
  fs.writeFileSync(idx, MODULE('LG', '登录', [['出错'], ['正常'], ['正常']]));
  const r = gate(d, ['--chain', 'plan-mvp', 'LG']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^SYNTAX A-LG-2 SyntaxError/m);
  assert.match(r.out, /^MISSING A-LG-3$/m);
  assert.match(r.out, /GATE=scripts\n$/);
  const j = json(d, 'gate.json');
  assert.deepEqual(j.syntax, ['A-LG-2']);
  assert.deepEqual(j.missing, ['A-LG-3']);
});

test('gate：有失败 → GATE=fail 且应用保持运行；stop 后不残留；再跑 gate 会先停掉上次的应用', async () => {
  const { d, port, tag } = await project({ scripts: { 'A-LG-1': HEALTH, 'A-LG-2': MISSING } });
  const r = gate(d, ['--chain', 'plan-mvp']);
  assert.equal(r.code, 1, r.out + r.err);
  const lines = r.out.trim().split('\n');
  assert.match(lines[0], /^FAIL A-LG-2 期望 200，实际 404$/);
  assert.equal(lines.at(-2), `CC_BASE_URL=http://localhost:${port}`);
  assert.equal(lines.at(-1), 'GATE=fail 1/2');
  assert.equal(await up(port), true);
  assert.ok(fs.existsSync(pidFile(d)));
  const j = json(d, 'gate.json');
  assert.equal(j.result, 'fail');
  assert.deepEqual(j.failed, ['A-LG-2']);
  assert.equal(j.passed, 1);
  const r2 = gate(d, ['--chain', 'plan-mvp']);
  assert.equal(r2.code, 1, r2.out + r2.err);
  assert.match(r2.err, /停掉上次留下的应用/);
  assert.match(r2.out, /GATE=fail 1\/2\n$/);
  const s = spawnSync('bash', [S('check-scope.sh'), 'stop'], { cwd: d, encoding: 'utf8' });
  assert.equal(s.status, 0);
  assert.equal(s.stdout, '');
  assert.equal(fs.existsSync(pidFile(d)), false);
  assert.equal(alive(tag), false);
  assert.equal(await up(port), false);
  const s2 = spawnSync('bash', [S('check-scope.sh'), 'stop'], { cwd: d, encoding: 'utf8' });
  assert.equal(s2.status, 0);
  assert.equal(s2.stdout, '');
});

test('gate：地址端口被占 → GATE=port-busy', async () => {
  const { d, port, tag } = await project();
  const srv = net.createServer().listen(port);
  await new Promise(r => srv.on('listening', r));
  try {
    const r = gate(d, ['--chain', 'plan-mvp']);
    assert.equal(r.code, 1, r.out + r.err);
    assert.equal(r.out.trim(), `GATE=port-busy ${port}`);
    assert.equal(json(d, 'gate.json').result, 'port-busy');
    assert.equal(alive(tag), false);
  } finally {
    srv.close();
  }
});

test('gate：启动命令出错 → GATE=app-down + 日志末尾，不残留进程', async () => {
  const { d, tag } = await project({ start: t => `node -e "console.log('boot-${t}'); setInterval(() => {}, 1000)"` });
  const r = gate(d, ['--chain', 'plan-mvp'], { CC_START_TIMEOUT: '3' });
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^NEXT=fix 1\/3\nGATE=app-down\n/);
  assert.match(r.out, new RegExp(`boot-${tag}`));
  assert.equal(alive(tag), false);
  assert.equal(fs.existsSync(pidFile(d)), false);
  const { d: d2 } = await project({ start: t => `node nope-${t}.js` });
  const r2 = gate(d2, ['--chain', 'plan-mvp']);
  assert.equal(r2.code, 1, r2.out + r2.err);
  assert.match(r2.out, /^NEXT=fix 1\/3\nGATE=app-down\n/);
  assert.match(r2.out, /Cannot find module/);
});

test('gate：安装 / 构建失败 → install-failed / build-failed 带日志末尾', async () => {
  const { d } = await project({ install: '`echo install-boom && exit 3`' });
  let r = gate(d, ['--chain', 'plan-mvp']);
  assert.equal(r.code, 1);
  assert.match(r.out, /^NEXT=fix 1\/3\nGATE=install-failed\ninstall-boom/);
  const { d: d2 } = await project({ install: 'true', build: 'echo build-boom; exit 2' });
  r = gate(d2, ['--chain', 'plan-mvp']);
  assert.equal(r.code, 1);
  assert.match(r.out, /^NEXT=fix 1\/3\nGATE=build-failed\nbuild-boom/);
  assert.equal(json(d2, 'gate.json').result, 'build-failed');
});

test('gate：plan-feature 跑先红后绿 → RED 通过；新断言旧版也过 → GATE=green，应用已停', async () => {
  const { d, port, tag, git } = await project({ scripts: { 'A-LG-1': NEW, 'A-LG-2': HEALTH }, commit: false });
  write(d, 'server.js', SERVER(false));
  git('add', '-A');
  git('commit', '-qm', 'v1');
  const c1 = git('rev-parse', 'HEAD');
  write(d, 'server.js', SERVER(true));
  git('add', '-A');
  git('commit', '-qm', 'v2');
  execFileSync('node', [S('state.mjs'), 'start', 'plan-feature'], { cwd: d });
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: c1, asserts: ['A-LG-1'] }));
  let r = gate(d);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n'), ['RED A-LG-1', 'GATE=pass 2/2']);
  let j = json(d, 'gate.json');
  assert.equal(j.redgreen.status, 'ok');
  assert.deepEqual(j.redgreen.red, ['A-LG-1']);
  assert.match(fs.readFileSync(path.join(d, '.cc-code/status.md'), 'utf8'), /检测 2\/2｜先红后绿 RED 1 \/ GREEN 0｜反证 0/);
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: c1, asserts: ['A-LG-1', 'A-LG-2'] }));
  r = gate(d);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^RED A-LG-1$/m);
  assert.match(r.out, /^GREEN A-LG-2$/m);
  assert.match(r.out, /GATE=green 1\n$/);
  j = json(d, 'gate.json');
  assert.equal(j.result, 'green');
  assert.equal(j.redgreen.status, 'green');
  assert.deepEqual(j.redgreen.green, ['A-LG-2']);
  assert.equal(alive(tag), false);
  assert.equal(await up(port), false);
  assert.equal(git('worktree', 'list').split('\n').length, 1);
});

test('gate：启动中被中断 → 停掉自己启动的应用，gate.json 记 interrupted', async () => {
  const { d, tag } = await project({ start: t => `node -e "setInterval(() => {}, 1000)" ${t}` });
  const clean = { ...process.env };
  delete clean.CC_START_CMD;
  const p = spawn('bash', [S('check-scope.sh'), 'gate', '--chain', 'plan-mvp'], { cwd: d, env: { ...clean, CC_START_TIMEOUT: '60' }, stdio: 'ignore' });
  const closed = new Promise(r => p.on('close', r));
  const end = Date.now() + 60000;
  while (!alive(tag) && Date.now() < end) await new Promise(r => setTimeout(r, 200));
  assert.equal(alive(tag), true);
  p.kill('SIGTERM');
  assert.equal(await closed, 143);
  assert.equal(alive(tag), false);
  assert.equal(fs.existsSync(pidFile(d)), false);
  assert.equal(json(d, 'gate.json').result, 'interrupted');
});

test('gate：profile 写错 → BAD 行 + GATE=profile-bad，不安装不启动', async () => {
  const { d, tag } = await project();
  write(d, '.cc-code/profile.json', '{"workflow":{"fixRounds":"x"}}\n');
  const r = gate(d, ['--chain', 'plan-mvp']);
  assert.equal(r.code, 1, r.out + r.err);
  const lines = r.out.trim().split('\n');
  assert.match(lines[0], /^BAD workflow\.fixRounds /);
  assert.equal(lines.at(-1), 'GATE=profile-bad');
  assert.equal(alive(tag), false);
  assert.equal(json(d, 'gate.json').result, 'profile-bad');
});

test('gate：修复轮数按 plan 累计、上限取 profile → fix / diagnose / stop，换 plan 重新计数', async () => {
  const { d, port } = await project({ scripts: { 'A-LG-1': HEALTH, 'A-LG-2': MISSING } });
  write(d, '.cc-code/profile.json', '{"workflow":{"fixRounds":2}}\n');
  const st = plan => write(d, '.cc-code/.runtime/state.json', JSON.stringify({ chain: 'plan-mvp', stage: 'checking', plan }));
  st('p1');
  let r = gate(d);
  let lines = r.out.trim().split('\n');
  assert.deepEqual(lines.slice(-3), ['NEXT=fix 1/2', `CC_BASE_URL=http://localhost:${port}`, 'GATE=fail 1/2']);
  r = gate(d);
  lines = r.out.trim().split('\n');
  assert.equal(lines.at(-3), 'NEXT=diagnose 2/2');
  r = gate(d);
  lines = r.out.trim().split('\n');
  assert.deepEqual(lines.slice(-2), ['NEXT=stop 2/2', 'GATE=fail 1/2']);
  assert.equal(await up(port), false);
  assert.equal(fs.existsSync(pidFile(d)), false);
  const j = json(d, 'gate.json');
  assert.equal(j.plan, 'p1');
  assert.equal(j.fixRound, 2);
  assert.deepEqual(j.lastFailed, ['A-LG-2']);
  st('p2');
  r = gate(d, [], { CC_FIX_ROUNDS: '5' });
  assert.match(r.out, /NEXT=fix 1\/5\n/);
  spawnSync('bash', [S('check-scope.sh'), 'stop'], { cwd: d });
});

test('gate：代码有注释 → COMMENT + NEXT=fix 1/1 + GATE=comments，不启动应用；机会用完后记 WARN 继续检测', async () => {
  const { d, tag } = await project();
  write(d, 'src/x.js', 'const a = 1 // note\nmodule.exports = { a, url: "http://x/y" }\n');
  let r = gate(d, ['--chain', 'plan-mvp']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n'), ['COMMENT src/x.js:1 const a = 1 // note', 'NEXT=fix 1/1', 'GATE=comments 1']);
  assert.equal(alive(tag), false);
  let j = json(d, 'gate.json');
  assert.equal(j.result, 'comments');
  assert.deepEqual(j.comments, ['src/x.js:1']);
  assert.equal(j.commentTries, 1);
  r = gate(d, ['--chain', 'plan-mvp']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n'), ['WARN COMMENT src/x.js:1 const a = 1 // note', 'GATE=pass 2/2']);
  j = json(d, 'gate.json');
  assert.equal(j.commentStatus, 'warn');
});

test('gate：plan-feature 只查 base.json 之后的新增行，旧注释不拦', async () => {
  const { d, git } = await project();
  write(d, 'src/old.js', 'const a = 1 // legacy\n');
  git('add', '-A');
  git('commit', '-qm', 'legacy');
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: git('rev-parse', 'HEAD'), asserts: [] }));
  write(d, 'src/new.js', 'const b = 2 /* fresh */\n');
  const r = gate(d, ['--chain', 'plan-feature']);
  assert.match(r.out, /^COMMENT src\/new\.js:1 /m);
  assert.doesNotMatch(r.out, /old\.js/);
  assert.match(r.out, /GATE=comments 1\n$/);
});
