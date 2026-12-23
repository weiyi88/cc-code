import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { S, tempProject, seedPrd, write, INDEX, MODULE, plan, node } from './helpers.mjs';

for (const key of ['CC_START_CMD', 'CC_BASE_URL', 'CC_CHECK_TIMEOUT', 'CC_PROFILE_LOADED', 'CC_PROFILE_ERRORS', 'CC_VERIFY_RED']) delete process.env[key];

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
  const r = spawnSync('bash', [S('check-scope.sh'), 'gate', ...args], { cwd: d, encoding: 'utf8', env: { ...process.env, CC_CHECK_TIMEOUT: '20', ...env }, timeout: 240000 });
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
  setState(d);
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
  assert.deepEqual(r.out.trim().split('\n'), ['VACUOUS A-LG-1', 'NEXT=rewrite 1/3', 'GATE=scripts']);
  assert.equal(alive(tag), false);
  const j = json(d, 'gate.json');
  assert.equal(j.result, 'scripts');
  assert.equal(j.measured, 0);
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
    assert.equal(r.out.trim(), `NEXT=fix 1/3\nGATE=port-busy ${port}`);
    const j = json(d, 'gate.json');
    assert.equal(j.result, 'port-busy');
    assert.equal(j.failureRound, 1);
    assert.equal(j.humanRequired, false);
    assert.equal(alive(tag), false);
  } finally {
    await new Promise(r => srv.close(r));
  }
});

test('gate：端口被本项目遗留的进程占着 → 清掉它照常检测，不报 port-busy', async () => {
  const { d, port } = await project({ scripts: { 'A-LG-1': HEALTH, 'A-LG-2': MISSING } });
  const leftover = tagOf();
  const child = spawn('node', ['server.js', leftover], { cwd: d, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  try {
    const deadline = Date.now() + 10000;
    while (!(await up(port)) && Date.now() < deadline) await new Promise(r => setTimeout(r, 100));
    assert.equal(await up(port), true, '遗留进程应先占住端口');
    const r = gate(d, ['--chain', 'plan-mvp']);
    assert.equal(r.code, 1, r.out + r.err);
    assert.match(r.err, new RegExp(`端口 ${port} 上有本项目遗留的进程，已清理`));
    assert.match(r.out, /GATE=fail 1\/2\n$/);
    assert.equal(json(d, 'gate.json').result, 'fail');
    assert.equal(alive(leftover), false);
  } finally {
    child.kill('SIGKILL');
  }
  spawnSync('bash', [S('check-scope.sh'), 'stop'], { cwd: d, encoding: 'utf8' });
});

test('gate：修复轮数只剩 1 轮时，首次失败即 stop 1/1 并 HUMAN_REQUIRED，续跑拒绝且不启动应用', async () => {
  const { d, port, tag } = await project({ scripts: { 'A-LG-1': HEALTH, 'A-LG-2': MISSING } });
  write(d, '.cc-code/profile.json', '{"workflow":{"fixRounds":1}}\n');
  write(d, '.cc-code/.runtime/state.json', JSON.stringify({ chain: 'plan-debug', stage: 'checking', plan: 'p1' }));
  let r = gate(d, ['--chain', 'plan-debug']);
  assert.equal(r.code, 1, r.out + r.err);
  let lines = r.out.trim().split('\n');
  assert.deepEqual(lines.slice(-3), ['NEXT=stop 1/1', 'HUMAN_REQUIRED', 'GATE=fail 1/2']);
  assert.equal(await up(port), false);
  let j = json(d, 'gate.json');
  assert.equal(j.result, 'fail');
  assert.equal(j.fixRound, 1);
  assert.equal(j.failureRound, 1);
  assert.equal(j.humanRequired, true);
  const before = fs.readFileSync(path.join(d, '.cc-code/.runtime/gate.json'), 'utf8');
  r = gate(d, ['--chain', 'plan-debug']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n'), ['NEXT=stop 1/1', 'HUMAN_REQUIRED', 'GATE=human-required']);
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/.runtime/gate.json'), 'utf8'), before);
  assert.equal(await up(port), false);
  assert.equal(alive(tag), false);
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
  setState(d, { chain: 'plan-feature' });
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

test('gate：修复轮数按任务累计且上限取 profile，达上限 stop 并 HUMAN_REQUIRED；同 taskId 换 plan 不重置，换 taskId 新任务且 >3 钳制到 3', async () => {
  const { d, port } = await project({ scripts: { 'A-LG-1': HEALTH, 'A-LG-2': MISSING } });
  write(d, '.cc-code/profile.json', '{"workflow":{"fixRounds":2}}\n');
  const st = (plan, taskId) => write(d, '.cc-code/.runtime/state.json', JSON.stringify({ chain: 'plan-mvp', stage: 'checking', plan, ...(taskId ? { taskId } : {}) }));
  st('p1', 't1');
  let r = gate(d);
  let lines = r.out.trim().split('\n');
  assert.deepEqual(lines.slice(-3), ['NEXT=fix 1/2', `CC_BASE_URL=http://localhost:${port}`, 'GATE=fail 1/2']);
  r = gate(d);
  lines = r.out.trim().split('\n');
  assert.deepEqual(lines.slice(-3), ['NEXT=stop 2/2', 'HUMAN_REQUIRED', 'GATE=fail 1/2']);
  assert.doesNotMatch(r.out, /PREMISE|diagnose|CC_BASE_URL/);
  assert.equal(await up(port), false);
  assert.equal(fs.existsSync(pidFile(d)), false);
  const j = json(d, 'gate.json');
  assert.equal(j.plan, 'p1');
  assert.equal(j.fixRound, 2);
  assert.equal(j.failureRound, 2);
  assert.equal(j.humanRequired, true);
  assert.deepEqual(j.lastFailed, ['A-LG-2']);
  r = gate(d);
  assert.deepEqual(r.out.trim().split('\n'), ['NEXT=stop 2/2', 'HUMAN_REQUIRED', 'GATE=human-required']);
  st('p2', 't1');
  r = gate(d);
  assert.deepEqual(r.out.trim().split('\n'), ['NEXT=stop 2/2', 'HUMAN_REQUIRED', 'GATE=human-required']);
  st('p2', 't2');
  r = gate(d, [], { CC_FIX_ROUNDS: '5' });
  assert.equal(r.code, 1, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n').slice(-3), ['NEXT=fix 1/3', `CC_BASE_URL=http://localhost:${port}`, 'GATE=fail 1/2']);
  spawnSync('bash', [S('check-scope.sh'), 'stop'], { cwd: d });
});

test('gate：代码有注释 → COMMENT + NEXT=fix 1/3 + GATE=comments，不启动应用；再次失败不降级，第三次 stop 3/3 + HUMAN_REQUIRED', async () => {
  const { d, tag } = await project();
  write(d, 'src/x.js', 'const a = 1 // note\nmodule.exports = { a, url: "http://x/y" }\n');
  let r = gate(d, ['--chain', 'plan-mvp']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n'), ['COMMENT src/x.js:1 const a = 1 // note', 'NEXT=fix 1/3', 'GATE=comments 1']);
  assert.equal(alive(tag), false);
  let j = json(d, 'gate.json');
  assert.equal(j.result, 'comments');
  assert.deepEqual(j.comments, ['src/x.js:1']);
  assert.equal(j.commentTries, 1);
  assert.equal(j.failureRound, 1);
  assert.equal(j.humanRequired, false);
  r = gate(d, ['--chain', 'plan-mvp']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n'), ['COMMENT src/x.js:1 const a = 1 // note', 'NEXT=fix 2/3', 'GATE=comments 1']);
  j = json(d, 'gate.json');
  assert.equal(j.result, 'comments');
  assert.equal(j.commentTries, 2);
  assert.equal(j.failureRound, 2);
  assert.equal(j.humanRequired, false);
  r = gate(d, ['--chain', 'plan-mvp']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n'), ['COMMENT src/x.js:1 const a = 1 // note', 'NEXT=stop 3/3', 'HUMAN_REQUIRED', 'GATE=comments 1']);
  j = json(d, 'gate.json');
  assert.equal(j.result, 'comments');
  assert.equal(j.commentTries, 3);
  assert.equal(j.failureRound, 3);
  assert.equal(j.humanRequired, true);
  assert.equal(alive(tag), false);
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

const finish = (d, args = []) => {
  const r = spawnSync('bash', [S('check-scope.sh'), 'finish', ...args], { cwd: d, encoding: 'utf8' });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
};
const setState = (d, s) => write(d, '.cc-code/.runtime/state.json', JSON.stringify({ chain: 'plan-mvp', stage: 'checking', plan: 'p1', ...s }));
const statusOf = (d, code) => JSON.parse(execFileSync('node', [S('spec.mjs'), 'modules'], { cwd: d, encoding: 'utf8' })).find(m => m.code === code).status;
const pick = j => ({ result: j.result, total: j.total, passed: j.passed, failed: j.failed, flaky: j.flaky, vacuous: j.vacuous, comments: j.comments, commentStatus: j.commentStatus, redgreen: j.redgreen, fixRound: j.fixRound, lastFailed: j.lastFailed });

test('gate --stage：prepare → GATE=prepared，轮数不动、不启动应用；run → 结果与整段一致；run 用过后再 run → not-prepared', async () => {
  const { d, port, tag } = await project();
  setState(d);
  const whole = gate(d);
  assert.equal(whole.code, 0, whole.out + whole.err);
  const wj = json(d, 'gate.json');
  const p = gate(d, ['--stage', 'prepare']);
  assert.equal(p.code, 0, p.out + p.err);
  assert.deepEqual(p.out.trim().split('\n'), ['GATE=prepared 2']);
  assert.equal(alive(tag), false);
  let j = json(d, 'gate.json');
  assert.equal(j.result, 'prepared');
  assert.equal(j.total, 2);
  assert.equal(j.chain, 'plan-mvp');
  assert.deepEqual(j.modules, ['LG']);
  assert.equal(j.fixRound, wj.fixRound);
  assert.match(fs.readFileSync(path.join(d, '.cc-code/status.md'), 'utf8'), /检测准备完成（脚本 2 个）/);
  const r = gate(d, ['--stage', 'run']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.out, whole.out);
  assert.doesNotMatch(r.err, /安装依赖|登记检测脚本|空环境反证|零注释/);
  j = json(d, 'gate.json');
  assert.deepEqual(pick(j), pick(wj));
  assert.equal(alive(tag), false);
  assert.equal(await up(port), false);
  const again = gate(d, ['--stage', 'run']);
  assert.equal(again.code, 1);
  assert.equal(again.out, 'GATE=not-prepared\n');
  assert.equal(json(d, 'gate.json').result, 'pass');
});

test('gate --stage：两段跑失败 → run 给 NEXT + CC_BASE_URL + GATE=fail，轮数只在 run 加一，prepare 不清零', async () => {
  const { d, port } = await project({ scripts: { 'A-LG-1': HEALTH, 'A-LG-2': MISSING } });
  setState(d);
  assert.equal(gate(d, ['--stage', 'prepare']).out, 'GATE=prepared 2\n');
  assert.equal(json(d, 'gate.json').fixRound, 0);
  let r = gate(d, ['--stage', 'run']);
  assert.equal(r.code, 1, r.out + r.err);
  let lines = r.out.trim().split('\n');
  assert.match(lines[0], /^FAIL A-LG-2 /);
  assert.deepEqual(lines.slice(-3), ['NEXT=fix 1/3', `CC_BASE_URL=http://localhost:${port}`, 'GATE=fail 1/2']);
  assert.equal(await up(port), true);
  const p = gate(d, ['--stage', 'prepare']);
  assert.equal(p.out, 'GATE=prepared 2\n');
  assert.equal(await up(port), false);
  let j = json(d, 'gate.json');
  assert.equal(j.fixRound, 1);
  assert.deepEqual(j.lastFailed, ['A-LG-2']);
  r = gate(d, ['--stage', 'run']);
  lines = r.out.trim().split('\n');
  assert.deepEqual(lines.slice(-4, -2), ['NEXT=diagnose 2/3', 'PREMISE A-LG-2']);
  j = json(d, 'gate.json');
  assert.equal(j.fixRound, 2);
  assert.ok(j.seconds >= 0);
  spawnSync('bash', [S('check-scope.sh'), 'stop'], { cwd: d });
});

test('gate --stage run：没 prepare / plan 变了 / 模块或链路与 prepare 不同 → GATE=not-prepared，不写 gate.json', async () => {
  const { d, tag } = await project();
  setState(d);
  let r = gate(d, ['--stage', 'run']);
  assert.equal(r.code, 1);
  assert.equal(r.out, 'GATE=not-prepared\n');
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/gate.json')), false);
  assert.equal(gate(d, ['--stage', 'prepare']).code, 0);
  r = gate(d, ['--stage', 'run', 'XX']);
  assert.equal(r.out, 'GATE=not-prepared\n');
  r = gate(d, ['--stage', 'run', '--chain', 'plan-feature']);
  assert.equal(r.out, 'GATE=not-prepared\n');
  setState(d, { plan: 'p2' });
  r = gate(d, ['--stage', 'run']);
  assert.equal(r.code, 1);
  assert.equal(r.out, 'GATE=not-prepared\n');
  const j = json(d, 'gate.json');
  assert.equal(j.result, 'prepared');
  assert.equal(j.plan, 'p1');
  assert.equal(alive(tag), false);
  assert.equal(gate(d, ['--stage', 'bogus']).code, 64);
});

test('gate --stage prepare：中途失败与整段相同（NEXT 与计数），失败后 run 是 not-prepared', async () => {
  const { d } = await project({ install: '`echo install-boom && exit 3`' });
  setState(d);
  let r = gate(d, ['--stage', 'prepare']);
  assert.equal(r.code, 1);
  assert.match(r.out, /^NEXT=fix 1\/3\nGATE=install-failed\ninstall-boom/);
  r = gate(d, ['--stage', 'prepare']);
  assert.match(r.out, /^NEXT=fix 2\/3\nGATE=install-failed\n/);
  assert.equal(json(d, 'gate.json').fixRound, 2);
  assert.equal(gate(d, ['--stage', 'run']).out, 'GATE=not-prepared\n');
  assert.equal(json(d, 'gate.json').fixRound, 2);
  const { d: d2 } = await project({ scripts: { 'A-LG-1': EMPTY, 'A-LG-2': FRESH } });
  setState(d2);
  r = gate(d2, ['--stage', 'prepare']);
  assert.equal(r.code, 1);
  assert.deepEqual(r.out.trim().split('\n'), ['VACUOUS A-LG-1', 'NEXT=rewrite 1/3', 'GATE=scripts']);
  assert.equal(json(d2, 'gate.json').scriptRound, 1);
});

test('gate：commentModules 与 comments 等长，按 owners 归模块；检测脚本目录取模块码；归不到写 -；连续失败不降级且共用轮数', async () => {
  const { d } = await project({ scripts: { 'A-LG-1': `${HEALTH}// note in check\n`, 'A-LG-2': FRESH } });
  setState(d);
  write(d, 'src/x.js', 'const a = 1 // note\n');
  write(d, 'lib/y.js', 'const b = 2 /* other */\n');
  let r = gate(d, ['--stage', 'prepare']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^COMMENT src\/x\.js:1 const a = 1 \/\/ note$/m);
  assert.match(r.out, /NEXT=fix 1\/3\nGATE=comments 3\n$/);
  let j = json(d, 'gate.json');
  assert.equal(j.comments.length, 3);
  assert.equal(j.commentModules.length, 3);
  const map = Object.fromEntries(j.comments.map((c, i) => [c, j.commentModules[i]]));
  assert.deepEqual(map, { 'src/x.js:1': 'LG', 'lib/y.js:1': '-', '.cc-code/test/check/LG/A-LG-1.mjs:3': 'LG' });
  assert.equal(j.failureRound, 1);
  assert.equal(j.humanRequired, false);
  r = gate(d, ['--stage', 'prepare']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.equal(r.out.trim().split('\n').filter(l => l.startsWith('WARN ')).length, 0);
  assert.match(r.out, /NEXT=fix 2\/3\nGATE=comments 3\n$/);
  j = json(d, 'gate.json');
  assert.equal(j.failureRound, 2);
  assert.equal(j.humanRequired, false);
  assert.deepEqual(Object.fromEntries(j.comments.map((c, i) => [c, j.commentModules[i]])), map);
  r = gate(d);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /NEXT=stop 3\/3\nHUMAN_REQUIRED\nGATE=comments 3\n$/);
  j = json(d, 'gate.json');
  assert.equal(j.failureRound, 3);
  assert.equal(j.humanRequired, true);
  assert.equal(j.commentStatus, 'blocked');
});

async function visualProject() {
  const d = tempProject();
  const port = await freePort();
  const idx = INDEX([['LG', '登录', '-', 'src/', '待开发']]).replace('| 地址 | http://localhost:3000 |',
    `| 启动 | \`node src/server.js ${tagOf()}\` |\n| 地址 | http://localhost:${port} |`);
  const draft = write(d, 'draft.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', frontend: '有', blocks: {
    'prd/_index.md': idx, 'design.md': '# 按钮宽 100px，文字颜色 #123456',
    'prd/LG-登录.md': MODULE('LG', '登录') + '\n### P-LG-1 登录 路由：/login\n\n```\n[昵称] [提交]\n```\n',
  } }));
  write(d, '.cc-code/profile.json', JSON.stringify({ check: { timeoutSeconds: 20 } }));
  const state = (...a) => node('state.mjs', a, d);
  const spec = (...a) => node('spec.mjs', a, d);
  assert.equal(state('start', 'plan-mvp').code, 0);
  const plans = path.join(d, '.cc-code/plans');
  fs.rmSync(plans, { recursive: true, force: true });
  write(d, '.cc-code/plans', 'not a directory\n');
  const first = state('submit', draft);
  assert.notEqual(first.code, 0, first.out);
  assert.match(first.out, /写入.*失败|无法写入|应用.*失败|APPLY=fail/);
  assert.equal(json(d, 'state.json').stage, 'standards');
  assert.equal(json(d, 'state.json').approvalMode, 'single-v1');
  const standards = '.cc-code/.runtime/standards.md';
  const original = fs.readFileSync(path.join(d, standards), 'utf8');
  assert.match(original, /^# 检测标准\n/);
  assert.match(original, /390×844 和 1440×900/);
  assert.match(original, /#123456/);
  fs.rmSync(plans, { force: true });
  fs.mkdirSync(plans, { recursive: true });
  write(d, standards, original.replace('#123456', '#000000'));
  const tampered = state('resume');
  assert.notEqual(tampered.code, 0, tampered.out);
  assert.match(tampered.out, /改动|篡改|漂移|不一致|核对|校验|改写|变更|哈希|hash/i);
  assert.equal(json(d, 'state.json').stage, 'standards');
  assert.ok(!fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')));
  write(d, standards, original);
  const confirm = state('resume');
  assert.equal(confirm.code, 0, confirm.out);
  assert.ok(['executing', 'checking'].includes(json(d, 'state.json').stage));
  const { visualPlan } = json(d, 'approved.json');
  assert.match(visualPlan, /^visual-task-[\w-]+\.json$/);
  assert.equal(json(d, 'build-args.json').visualPlan, visualPlan);
  for (const n of [1, 2]) write(d, `.cc-code/test/check/LG/A-LG-${n}.mjs`, HEALTH);
  const file = `.cc-code/.runtime/${visualPlan}`;
  const cases = JSON.stringify([390, 1440].map(width => ({ path: '/login', width,
    actions: [{ fill: 'input', value: 'test' }, { click: 'button' }],
    targets: [{ selector: 'button.done', box: { width: 100 }, styles: { color: 'rgb(18, 52, 86)' }, above: 'footer' },
      { selector: 'input', leftOf: 'button' }],
  })));
  return { d, spec, file, cases };
}

test('前端批准后只准检测员制定方案；静态路由遗漏、预检后反复改动均拒绝', async () => {
  const { d, spec, file, cases } = await visualProject();
  const canWrite = role => spec('check-write', file, role).code === 0;
  assert.ok(canWrite('cc-code:checker'));
  for (const role of ['', 'cc-code:dev', 'cc-code:runner']) assert.ok(!canWrite(role));
  assert.match(spec('preflight').out, /VISUAL 缺少视觉检测方案/);
  write(d, file, cases.replaceAll('/login', '/wrong'));
  assert.match(spec('preflight').out, /VISUAL 缺少页面：\/login/);
  write(d, file, cases);
  assert.match(spec('preflight').out, /PREFLIGHT=ok/);
  assert.ok(!canWrite('cc-code:checker'));
  write(d, file, cases.replaceAll('100', '110'));
  assert.notEqual(spec('check-write', 'src/server.js', 'cc-code:dev').code, 0);
  for (let i = 0; i < 2; i++) assert.match(spec('preflight').out, /视觉方案发生漂移/);
  assert.ok(!canWrite('cc-code:checker'));
});

if (process.env.CC_VISUAL_TEST_PLAYWRIGHT) for (const reject of [false, true]) {
  test(`系统 Chrome 双视口实测：${reject ? '改色失败与独立拒绝共享账本' : '逐图校验，缺回执和证据漂移拒绝交付'}`, async () => {
    const { d, spec, file, cases } = await visualProject();
    const browser = spawnSync('bash', [S('check-scope.sh'), 'browser'], { cwd: d, encoding: 'utf8' });
    assert.match(browser.stdout, /CC_BROWSER_CHANNEL=chrome/);
    fs.mkdirSync(path.join(d, 'node_modules'), { recursive: true });
    fs.symlinkSync(process.env.CC_VISUAL_TEST_PLAYWRIGHT, path.join(d, 'node_modules/playwright'), 'dir');
    write(d, file, cases);
    assert.match(spec('preflight').out, /PREFLIGHT=ok/);
    const html = `<input><button style="width:100px;color:#123456" onclick="if(document.querySelector('input').value==='test')this.className='done'">OK</button><footer>test</footer>`;
    const server = SERVER(true).replace('res.writeHead(404)', `if (req.url === '/login') { res.writeHead(200, {'Content-Type':'text/html'}); res.end(${JSON.stringify(html)}); return; }\n  res.writeHead(404)`);
    write(d, 'src/server.js', reject ? server.replace('#123456', '#ff0000') : server);
    const prepare = spec('gate-start', '--advance');
    assert.match(prepare.out, /GATE=prepared 2/, prepare.out);
    const run = () => gate(d, ['--stage', 'run', 'LG']);
    if (reject) {
      const mismatch = run();
      assert.match(mismatch.out, /GATE=unverified/, mismatch.out + mismatch.err);
      assert.equal(json(d, 'gate.json').visual?.passed, false, mismatch.out + mismatch.err);
      write(d, 'src/server.js', server);
      assert.equal(gate(d, ['--stage', 'prepare', 'LG']).code, 0);
    }
    const actual = run();
    assert.equal(actual.code, 0, actual.out + actual.err);
    const { folder, count, passed } = json(d, 'gate.json').visual;
    assert.ok(actual.out.includes(`VISUAL=${folder}`));
    assert.equal(count, 2);
    assert.equal(passed, true);
    const index = json(d, `${folder}/index.json`);
    assert.deepEqual(index.shots.map(s => s.viewport.width), [390, 1440]);
    for (const shot of index.shots) {
      const png = fs.readFileSync(path.join(d, '.cc-code/.runtime', folder, shot.file));
      assert.equal(png.toString('ascii', 1, 4), 'PNG');
      assert.equal(png.readUInt32BE(16), shot.viewport.width);
      assert.equal(png.readUInt32BE(20), shot.viewport.height);
    }
    if (reject) {
      const failed = finish(d, ['fail', '--visual', 'reject', '--note', 'HUMAN_REQUIRED 审图未通过']);
      assert.match(failed.out, /FINISH=fail/, failed.out + failed.err);
      const report = json(d, 'report.json');
      assert.deepEqual(report.failureHistory.map(h => h.result), ['unverified', 'visual-rejected']);
      assert.equal(report.humanRequired, true);
      assert.equal(json(d, 'state.json').stage, 'blocked');
      assert.notEqual(finish(d, ['pass', '--visual', index.receipt]).code, 0);
      return;
    }
    const pass = () => finish(d, ['pass', '--visual', index.receipt]);
    assert.notEqual(finish(d, ['pass']).code, 0);
    assert.notEqual(finish(d, ['pass', '--visual', 'f'.repeat(64)]).code, 0);
    const idx = path.join(d, '.cc-code/.runtime', folder, 'index.json');
    const body = fs.readFileSync(idx);
    fs.appendFileSync(idx, '\n');
    assert.notEqual(pass().code, 0);
    fs.writeFileSync(idx, body);
    const done = pass();
    assert.equal(done.code, 0, done.out + done.err);
    assert.match(spec('report-text').out, /实测及独立复核通过，2 张截图/);
    assert.equal(spec('gate-proof', 'delivery').code, 0);
    fs.appendFileSync(path.join(d, '.cc-code/.runtime', folder, '2.png'), 'changed');
    assert.match(spec('gate-proof', 'delivery').out, /截图已变化/);
  });
}

test('单次需求确认到真实交付：拦截未授权执行、跨阶段改动和过期结果，预测命中仍然实测', async () => {
  const d = tempProject();
  const port = await freePort();
  const idx = INDEX([['LG', '登录', '-', 'src/', '待开发']]).replace('| 地址 | http://localhost:3000 |',
    `| 启动 | \`node src/server.js ${tagOf()}\` |\n| 地址 | http://localhost:${port} |`);
  const draft = write(d, 'draft.md', plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: {
    'prd/_index.md': idx, 'prd/LG-登录.md': MODULE('LG', '登录'),
  } }));
  write(d, '.cc-code/profile.json', JSON.stringify({ check: { timeoutSeconds: 20 } }));
  const state = (...a) => node('state.mjs', a, d);
  const spec = (...a) => node('spec.mjs', a, d);
  assert.equal(state('start', 'plan-mvp').code, 0);
  assert.notEqual(gate(d, ['LG']).code, 0);
  const submitted = state('submit', draft);
  assert.equal(submitted.code, 0, submitted.out);
  assert.match(submitted.out, /^SUBMIT=ok EXEC=\S+ ARCHIVE=\S+$/m);
  assert.match(submitted.out, /^EXEC=ok mode=\S+$/m);
  assert.match(submitted.out, /^ARGS=\{.*\}$/m);
  assert.equal(json(d, 'state.json').stage, 'executing');
  assert.equal(json(d, 'state.json').approvalMode, 'single-v1');
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/_index.md')));
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')));
  assert.notEqual(state('submit', '.cc-code/.runtime/standards.md').code, 0, '执行后重提检测标准必须拒绝');
  for (const n of [1, 2]) write(d, `.cc-code/test/check/LG/A-LG-${n}.mjs`, HEALTH);
  const pf = spec('preflight');
  assert.equal(pf.code, 0, pf.out);
  write(d, 'src/server.js', SERVER(true));
  assert.notEqual(spec('set-status', 'LG', '已完成').code, 0);
  const check = '.cc-code/test/check/LG';
  write(d, `${check}/A-LG-99.mjs`, EMPTY);
  const prepare = spec('gate-start', '--advance');
  assert.match(prepare.out, /GATE=prepared 2/, prepare.out);
  const covers = fs.readFileSync(path.join(d, check, 'covers.list'), 'utf8');
  assert.doesNotMatch(covers, /A-LG-99/);
  assert.ok(fs.existsSync(path.join(d, check, 'A-LG-99.mjs')));
  write(d, `${check}/covers.list`, covers.replace('A-LG-2.mjs', 'A-LG-1.mjs'));
  assert.notEqual(spec('gate-proof', 'run', 'plan-mvp', 'LG').code, 0);
  write(d, `${check}/covers.list`, covers);
  const runner = fs.readFileSync(path.join(d, check, 'run.sh'), 'utf8');
  write(d, `${check}/run.sh`, `${runner}\n`);
  assert.notEqual(spec('gate-proof', 'run', 'plan-mvp', 'LG').code, 0);
  write(d, `${check}/run.sh`, runner);
  assert.equal(spec('gate-proof', 'run', 'plan-mvp', 'LG').code, 0);
  write(d, 'src/server.js', SERVER(false));
  assert.notEqual(gate(d, ['--stage', 'run', 'LG']).code, 0);
  assert.equal(json(d, 'gate.json').result, 'unverified');
  assert.equal(gate(d, ['--stage', 'prepare', 'LG']).code, 0);
  const actual = gate(d, ['--stage', 'run', 'LG']);
  assert.equal(actual.code, 0, actual.out + actual.err);
  const first = json(d, 'gate.json');
  assert.equal(first.shadow.predicted, false);
  assert.equal(first.shadow.actual, 'pass');
  write(d, '.cc-code/profile.json', JSON.stringify({ check: { timeoutSeconds: 21 } }));
  assert.notEqual(finish(d, ['pass']).code, 0);
  write(d, '.cc-code/profile.json', JSON.stringify({ check: { timeoutSeconds: 20 } }));
  write(d, 'src/server.js', SERVER(true));
  assert.notEqual(finish(d, ['pass']).code, 0);
  assert.equal(statusOf(d, 'LG'), '待开发');
  write(d, 'src/server.js', SERVER(false));
  assert.equal(gate(d, ['LG']).code, 0);
  const passed = json(d, 'gate.json');
  assert.equal(passed.shadow.predicted, true);
  assert.equal(passed.passed, 2);
  write(d, '.cc-code/.runtime/gate.json', JSON.stringify({ ...passed, total: 1, passed: 1 }));
  assert.notEqual(finish(d, ['pass']).code, 0);
  assert.equal(gate(d, ['LG']).code, 0);
  const done = finish(d, ['pass', '--note', '2/2 通过']);
  assert.equal(done.code, 0, done.out + done.err);
  assert.equal(json(d, 'state.json').stage, 'done');
  assert.equal(statusOf(d, 'LG'), '已完成');
  assert.equal(json(d, 'report.json').failureRound, 1);
  const stop = spawnSync('node', [S('../hooks/chain.mjs'), 'stop'], {
    cwd: d, input: JSON.stringify({ cwd: d, background_tasks: [] }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' },
  });
  assert.equal(stop.status, 0, stop.stderr);
  assert.equal(stop.stdout, '');
  assert.equal(json(d, 'report.json').measured, 2);
  assert.equal(json(d, 'report.json').shadow.predicted, true);
  const report = json(d, 'report.json');
  assert.match(report.inputHash, /^[0-9a-f]{64}$/);
  assert.deepEqual(report.checks, ['A-LG-1', 'A-LG-2'].map(id => ({ id, status: 'pass' })));
  assert.deepEqual(report.failureHistory.map(h => h.result), ['unverified']);
  const text = spec('report-text').out;
  assert.match(text, /实测 2.*复用 0/);
  assert.ok(text.includes(`| 验收指纹 | ${report.inputHash.slice(0, 12)} |`));
  assert.match(text, /失败记录 .*第 1 轮 unverified → /);
  const verify = () => spawnSync('bash', [S('check-scope.sh'), 'verify'], { cwd: d, encoding: 'utf8' });
  assert.equal(verify().status, 0);
  assert.notEqual(spec('exec-args').code, 0);
  for (const file of ['profile.json', 'test/check/LG/A-LG-1.mjs', 'test/check/check-lib.mjs', 'test/check/LG/run.sh', '.runtime/gate.json', '.runtime/approved.json']) {
    const p = path.join(d, '.cc-code', file);
    const original = fs.readFileSync(p, 'utf8');
    fs.writeFileSync(p, original + '\n');
    assert.equal(verify().status, 3, file);
    fs.writeFileSync(p, original);
  }
  assert.equal(verify().status, 0);
  assert.match(fs.readFileSync(path.join(d, '.cc-code/status.md'), 'utf8'), /待 pr[\s\S]*2\/2 通过/);
});

test('finish pass：模块变已完成、基线符合、阶段 done、report.json 字段齐全、changedFiles 相对 base.json', async () => {
  const { d, git } = await project();
  const c0 = git('rev-parse', 'HEAD');
  write(d, 'committed.txt', 'x\n');
  git('add', '-A');
  git('commit', '-qm', 'after base');
  setState(d);
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: c0, asserts: [] }));
  assert.equal(gate(d).code, 0);
  write(d, 'server.js', `${SERVER(true)}\n`);
  write(d, 'untracked.txt', 'u\n');
  const r = finish(d, ['pass', '--scope', '全部模块', '--note', '检测全过']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.out, 'FINISH=pass report=.cc-code/.runtime/report.json\n');
  assert.equal(statusOf(d, 'LG'), '已完成');
  const s = json(d, 'state.json');
  assert.equal(s.stage, 'done');
  assert.equal(s.note, '检测全过');
  assert.equal(spawnSync('bash', [S('check-scope.sh'), 'verify'], { cwd: d }).status, 0);
  const rep = json(d, 'report.json');
  assert.deepEqual(Object.keys(rep).sort(), ['baseCommit', 'chain', 'changedFiles', 'checks', 'commentModules', 'commentStatus', 'comments', 'failed', 'failureHistory', 'failureRound', 'fixRound', 'flaky', 'humanRequired', 'inputHash', 'measured', 'modulesDone', 'note', 'passed', 'plan', 'redgreen', 'result', 'scope', 'scriptRound', 'seconds', 'shadow', 'taskId', 'total', 'visual'].sort());
  assert.equal(rep.visual, null);
  assert.equal(rep.result, 'pass');
  assert.equal(rep.failureRound, 0);
  assert.equal(rep.humanRequired, false);
  assert.equal(rep.chain, 'plan-mvp');
  assert.equal(rep.plan, 'p1');
  assert.equal(rep.scope, '全部模块');
  assert.equal(rep.note, '检测全过');
  assert.equal(rep.total, 2);
  assert.equal(rep.passed, 2);
  assert.deepEqual(rep.failed, []);
  assert.deepEqual(rep.redgreen, { status: 'skip', red: [], green: [] });
  assert.deepEqual(rep.modulesDone, ['LG']);
  for (const f of ['committed.txt', 'server.js', 'untracked.txt', '.cc-code/prd/_index.md']) assert.ok(rep.changedFiles.includes(f), `${f} 应在 changedFiles：${rep.changedFiles}`);
  assert.ok(rep.changedFiles.every(f => !f.startsWith('.cc-code/.runtime/') && f !== '.cc-code/status.md'), String(rep.changedFiles));
  assert.deepEqual(rep.changedFiles, [...rep.changedFiles].sort());
  assert.ok(Number.isInteger(rep.seconds));
  const again = finish(d, ['pass']);
  assert.equal(again.code, 1);
  assert.equal(again.out, 'FINISH=error state done\n');
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/report.json')), false);
});

test('finish fail：停掉 gate 留下的应用、记不符合、阶段 blocked、模块不改、report 带失败项；--modules 只改给定模块', async () => {
  const { d, port, tag } = await project({ scripts: { 'A-LG-1': HEALTH, 'A-LG-2': MISSING } });
  setState(d);
  const g = gate(d);
  assert.match(g.out, /GATE=fail 1\/2\n$/);
  assert.equal(await up(port), true);
  const r = finish(d, ['fail', '--scope', 'LG', '--note', '还差一条']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.out, 'FINISH=fail report=.cc-code/.runtime/report.json\n');
  assert.equal(await up(port), false);
  assert.equal(alive(tag), false);
  assert.equal(fs.existsSync(pidFile(d)), false);
  assert.equal(json(d, 'state.json').stage, 'blocked');
  assert.equal(statusOf(d, 'LG'), '待开发');
  const v = spawnSync('bash', [S('check-scope.sh'), 'verify'], { cwd: d, encoding: 'utf8' });
  assert.equal(v.status, 2);
  assert.match(v.stdout, /不符合\(1\)/);
  const rep = json(d, 'report.json');
  assert.equal(rep.result, 'fail');
  assert.equal(rep.scope, 'LG');
  assert.equal(rep.note, '还差一条');
  assert.deepEqual(rep.failed, ['A-LG-2']);
  assert.equal(rep.fixRound, 1);
  assert.equal(rep.failureRound, 1);
  assert.equal(rep.humanRequired, false);
  assert.deepEqual(rep.modulesDone, []);
  const { d: d2 } = await project();
  setState(d2);
  assert.equal(gate(d2).code, 0);
  const r2 = finish(d2, ['pass', '--modules', '']);
  assert.equal(r2.code, 0, r2.out);
  assert.equal(statusOf(d2, 'LG'), '待开发');
  assert.deepEqual(json(d2, 'report.json').modulesDone, []);
  setState(d2);
  assert.equal(finish(d2, ['pass', '--modules', 'ZZ']).out, 'FINISH=error set-status ZZ\n');
  assert.equal(json(d2, 'state.json').stage, 'checking');
  assert.equal(finish(d2, ['nope']).code, 64);
});

test('gate：构建一栏写「无（说明）」「—」或括号说明 → 当作没有构建命令，不去跑它', async () => {
  for (const build of ['无（原生 Node，不需要构建）', '—', '（不需要）']) {
    const { d } = await project({ build });
    setState(d);
    const r = gate(d);
    assert.equal(r.code, 0, build + r.out + r.err);
    assert.match(r.err, /没有构建命令，跳过构建/, build);
  }
});
