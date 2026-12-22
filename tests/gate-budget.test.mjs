import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { S, tempProject, seedPrd, write, INDEX, MODULE } from './helpers.mjs';
import { taskKey, resolveEntry, writeLedger } from '../scripts/lib/gate-ledger.mjs';

const LIB = "import { api, expect, freshApp, run } from '../check-lib.mjs';\n";
const HEALTH = `${LIB}run(async () => { const r = await api('GET', '/health'); expect(r.status === 200, 200, r.status); });\n`;
const FRESH = `${LIB}run(async () => { const { base } = await freshApp(); const r = await api('GET', '/health', null, { base }); expect(r.status === 200, 200, r.status); });\n`;
const NEW = `${LIB}run(async () => { const r = await api('GET', '/new'); expect(r.status === 200, 200, r.status); });\n`;
const MISSING = `${LIB}run(async () => { const r = await api('GET', '/missing'); expect(r.status === 200, 200, r.status); });\n`;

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
  const t = `ccbudget${process.pid}x${Date.now() % 1000000}x${tags.length}`;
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

function setCmd(d, key, val) {
  const f = path.join(d, '.cc-code/prd/_index.md');
  const text = fs.readFileSync(f, 'utf8');
  const next = text.replace(new RegExp(`^\\| ${key} \\|.*$`, 'm'), `| ${key} | ${val} |`);
  assert.notEqual(next, text, `未找到命令行 ${key}`);
  fs.writeFileSync(f, next);
}

function gate(d, args = [], env = {}) {
  const clean = { ...process.env };
  delete clean.CC_START_CMD;
  delete clean.CC_BASE_URL;
  const r = spawnSync('bash', [S('check-scope.sh'), 'gate', ...args], { cwd: d, encoding: 'utf8', env: { ...clean, CC_CHECK_TIMEOUT: '20', ...env }, timeout: 240000 });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

function finish(d, args = []) {
  const r = spawnSync('bash', [S('check-scope.sh'), 'finish', ...args], { cwd: d, encoding: 'utf8' });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

const json = (d, f) => JSON.parse(fs.readFileSync(path.join(d, '.cc-code/.runtime', f), 'utf8'));
const pidFile = d => path.join(d, '.cc-code/.runtime/app.pid');
const ledgerOf = d => json(d, 'gate-failures.json').tasks;
const setState = (d, s = {}) => write(d, '.cc-code/.runtime/state.json', JSON.stringify({ chain: 'plan-mvp', stage: 'checking', plan: 'p1', ...s }));
const statusOf = (d, code) => JSON.parse(execFileSync('node', [S('spec.mjs'), 'modules'], { cwd: d, encoding: 'utf8' })).find(m => m.code === code).status;

async function up(port) {
  try {
    await fetch(`http://localhost:${port}/health`, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

test('gate-ledger：taskId 优先、无 taskId 用 plan、legacy gate 可接续、不同任务隔离', () => {
  const d = fs.mkdtempSync(path.join(fs.realpathSync('/tmp'), 'cc-ledger-'));
  const rt = path.join(d, '.cc-code/.runtime');
  fs.mkdirSync(rt, { recursive: true });
  const put = (name, obj) => fs.writeFileSync(path.join(rt, name), JSON.stringify(obj));
  assert.equal(taskKey({ taskId: ' t1 ', plan: 'p1' }), 'task:t1');
  assert.equal(taskKey({ plan: ' p1 ' }), 'plan:p1');
  assert.equal(taskKey({}), 'default');
  writeLedger(rt, { version: 1, tasks: { 'task:t1': { failureRound: 2, humanRequired: false, max: 3, lastFailed: ['A-LG-1'], diagnosed: '', lastResult: 'fail', scriptRound: 2, commentTries: 2, updatedAt: '' } } });
  let r = resolveEntry(rt, { taskId: 't1', plan: 'p2' }, null);
  assert.equal(r.key, 'task:t1');
  assert.equal(r.entry.failureRound, 2);
  assert.equal(r.stored, true);
  r = resolveEntry(rt, { taskId: 't2', plan: 'p1' }, null);
  assert.equal(r.key, 'task:t2');
  assert.equal(r.entry.failureRound, 0);
  r = resolveEntry(rt, { plan: 'p1' }, null);
  assert.equal(r.key, 'plan:p1');
  assert.equal(r.entry.failureRound, 0);
  const legacy = { plan: 'p1', fixRound: 2, result: 'fail', lastFailed: ['A-LG-2'], diagnosed: 'A-LG-2' };
  r = resolveEntry(rt, { plan: 'p1' }, legacy);
  assert.equal(r.key, 'plan:p1');
  assert.equal(r.entry.failureRound, 2);
  assert.deepEqual(r.entry.lastFailed, ['A-LG-2']);
  assert.equal(r.stored, false);
  assert.equal(resolveEntry(rt, { plan: 'p1' }, { ...legacy, plan: 'p2' }).entry.failureRound, 0);
  assert.equal(resolveEntry(rt, { taskId: 't3', plan: 'p1' }, legacy).entry.failureRound, 0);
});

test('gate：注释、业务、脚本失败共用任务轮数；成功 prepare 不清零；第三次 stop 3/3 后拒绝续跑；finish fail 保留证据', async () => {
  const { d, port, tag } = await project({ scripts: { 'A-LG-1': HEALTH, 'A-LG-2': HEALTH } });
  setState(d, { taskId: 'task-a', plan: 'p1' });
  write(d, 'src/x.js', 'const a = 1 // note\n');
  let r = gate(d);
  assert.equal(r.code, 1, r.out + r.err);
  assert.deepEqual(r.out.trim().split('\n'), ['COMMENT src/x.js:1 const a = 1 // note', 'NEXT=fix 1/3', 'GATE=comments 1']);
  assert.equal(json(d, 'gate.json').failureRound, 1);
  assert.equal(ledgerOf(d)['task:task-a'].failureRound, 1);
  write(d, 'src/x.js', 'const a = 1\n');
  r = gate(d, ['--stage', 'prepare']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.out.trim(), 'GATE=prepared 2');
  assert.equal(json(d, 'gate.json').result, 'prepared');
  assert.equal(ledgerOf(d)['task:task-a'].failureRound, 1);
  write(d, '.cc-code/test/check/LG/A-LG-2.mjs', 'const x = ;\n');
  r = gate(d, ['--stage', 'run']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /NEXT=rewrite 2\/3\nGATE=scripts\n$/);
  assert.equal(json(d, 'gate.json').failureRound, 2);
  assert.equal(json(d, 'gate.json').humanRequired, false);
  write(d, '.cc-code/test/check/LG/A-LG-2.mjs', MISSING);
  r = gate(d);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^FAIL A-LG-2 期望 200，实际 404$/m);
  assert.match(r.out, /NEXT=stop 3\/3\nHUMAN_REQUIRED\nGATE=fail 1\/2\n$/);
  assert.doesNotMatch(r.out, /CC_BASE_URL/);
  let j = json(d, 'gate.json');
  assert.equal(j.result, 'fail');
  assert.equal(j.failureRound, 3);
  assert.equal(j.humanRequired, true);
  assert.equal(await up(port), false);
  assert.equal(alive(tag), false);
  const before = fs.readFileSync(path.join(d, '.cc-code/.runtime/gate.json'), 'utf8');
  for (const stage of ['prepare', 'run']) {
    r = gate(d, ['--stage', stage]);
    assert.equal(r.code, 1, r.out + r.err);
    assert.deepEqual(r.out.trim().split('\n'), ['NEXT=stop 3/3', 'HUMAN_REQUIRED', 'GATE=human-required']);
    assert.equal(fs.readFileSync(path.join(d, '.cc-code/.runtime/gate.json'), 'utf8'), before);
  }
  const fin = finish(d, ['fail', '--scope', 'LG', '--note', '三轮未过']);
  assert.equal(fin.code, 0, fin.out + fin.err);
  assert.equal(fin.out, 'FINISH=fail report=.cc-code/.runtime/report.json\n');
  assert.equal(json(d, 'state.json').stage, 'blocked');
  const rep = json(d, 'report.json');
  assert.equal(rep.result, 'fail');
  assert.equal(rep.failureRound, 3);
  assert.equal(rep.humanRequired, true);
  assert.deepEqual(rep.failed, ['A-LG-2']);
  assert.deepEqual(rep.failureHistory.map(h => [h.round, h.result, h.next]), [[1, 'comments', 'fix'], [2, 'scripts', 'rewrite'], [3, 'fail', 'stop']]);
  assert.deepEqual(rep.failureHistory[2].ids, ['A-LG-2']);
  assert.doesNotMatch(JSON.stringify(rep.failureHistory), /const a|\/\/ note/);
  assert.equal(json(d, 'gate.json').result, 'fail');
  assert.equal(json(d, 'gate.json').humanRequired, true);
  assert.equal(await up(port), false);
});

test('gate：构建、安装、启动失败共用轮数且不降级，第三次 stop 3/3 并 HUMAN_REQUIRED', async () => {
  const { d, tag } = await project();
  setState(d, { taskId: 'task-b', plan: 'p1' });
  setCmd(d, '构建', '`echo build-boom; exit 2`');
  let r = gate(d);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^NEXT=fix 1\/3\nGATE=build-failed\nbuild-boom/m);
  assert.equal(json(d, 'gate.json').failureRound, 1);
  setCmd(d, '构建', '-');
  setCmd(d, '安装', '`echo install-boom && exit 3`');
  r = gate(d);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^NEXT=fix 2\/3\nGATE=install-failed\ninstall-boom/m);
  assert.equal(json(d, 'gate.json').failureRound, 2);
  setCmd(d, '安装', '-');
  setCmd(d, '启动', `node nope-${tag}.js`);
  r = gate(d);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^NEXT=stop 3\/3\nHUMAN_REQUIRED\nGATE=app-down\n/m);
  assert.match(r.out, /Cannot find module/);
  const j = json(d, 'gate.json');
  assert.equal(j.result, 'app-down');
  assert.equal(j.failureRound, 3);
  assert.equal(j.humanRequired, true);
  assert.equal(alive(tag), false);
  assert.equal(fs.existsSync(pidFile(d)), false);
  r = gate(d);
  assert.deepEqual(r.out.trim().split('\n'), ['NEXT=stop 3/3', 'HUMAN_REQUIRED', 'GATE=human-required']);
});

test('gate：需修的 GREEN、业务失败、脚本失败共用轮数，第三次 stop 3/3', async () => {
  const { d, git } = await project({ commit: false, scripts: { 'A-LG-1': NEW, 'A-LG-2': HEALTH } });
  git('add', '-A');
  git('commit', '-qm', 'v1');
  const c1 = git('rev-parse', 'HEAD');
  write(d, 'server.js', `${SERVER(true)}\n`);
  git('add', '-A');
  git('commit', '-qm', 'v2');
  setState(d, { chain: 'plan-feature', stage: 'checking', plan: 'p1', taskId: 'task-g' });
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: c1, asserts: ['A-LG-1'] }));
  let r = gate(d, ['--chain', 'plan-feature']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^GREEN A-LG-1$/m);
  assert.match(r.out, /^NEXT=fix 1\/3\nGATE=green 1\n$/m);
  assert.equal(json(d, 'gate.json').failureRound, 1);
  assert.equal(json(d, 'gate.json').result, 'green');
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', MISSING);
  r = gate(d, ['--chain', 'plan-feature']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /NEXT=fix 2\/3\n/);
  assert.match(r.out, /GATE=fail 1\/2\n$/);
  assert.equal(json(d, 'gate.json').failureRound, 2);
  spawnSync('bash', [S('check-scope.sh'), 'stop'], { cwd: d, encoding: 'utf8' });
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', 'const x = ;\n');
  r = gate(d, ['--chain', 'plan-feature']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /NEXT=stop 3\/3\nHUMAN_REQUIRED\nGATE=scripts\n$/);
  const j = json(d, 'gate.json');
  assert.equal(j.result, 'scripts');
  assert.equal(j.failureRound, 3);
  assert.equal(j.humanRequired, true);
});

test('gate：空覆盖、缺 run.sh、rerun 结构异常都不能算 PASS，连续共用轮数并在第三次停', async () => {
  const { d, tag } = await project();
  setState(d, { taskId: 'task-s', plan: 'p1' });
  const covers = path.join(d, '.cc-code/test/check/LG/covers.list');
  const runSh = path.join(d, '.cc-code/test/check/LG/run.sh');
  let r = gate(d, ['--stage', 'prepare']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.out.trim(), 'GATE=prepared 2');
  const orig = fs.readFileSync(covers, 'utf8');
  fs.writeFileSync(covers, '');
  r = gate(d, ['--stage', 'run']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^NEXT=rewrite 1\/3\nGATE=scripts\n$/m);
  assert.doesNotMatch(r.out, /GATE=pass/);
  assert.equal(json(d, 'gate.json').failureRound, 1);
  fs.writeFileSync(covers, orig);
  r = gate(d, ['--stage', 'prepare']);
  assert.equal(r.code, 0, r.out + r.err);
  fs.unlinkSync(runSh);
  r = gate(d, ['--stage', 'run']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^NEXT=rewrite 2\/3\nGATE=scripts\n$/m);
  assert.doesNotMatch(r.out, /GATE=pass/);
  assert.equal(json(d, 'gate.json').failureRound, 2);
  r = gate(d, ['--stage', 'prepare']);
  assert.equal(r.code, 0, r.out + r.err);
  fs.writeFileSync(runSh, '#!/usr/bin/env bash\necho "TOTAL=2 FAILED=0"\necho "FAIL A-LG-1 boom"\nexit 0\n');
  fs.chmodSync(runSh, 0o755);
  r = gate(d, ['--stage', 'run']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /INCOMPLETE/);
  assert.match(r.out, /^NEXT=stop 3\/3\nHUMAN_REQUIRED\nGATE=scripts\n$/m);
  assert.doesNotMatch(r.out, /GATE=pass/);
  const j = json(d, 'gate.json');
  assert.equal(j.result, 'scripts');
  assert.equal(j.failureRound, 3);
  assert.equal(j.humanRequired, true);
  assert.equal(alive(tag), false);
});

test('gate：旧版本无法核实 → GATE=unverified，阻止 finish pass；不写 report、不改状态', async () => {
  const { d } = await project();
  setState(d, { chain: 'plan-feature', stage: 'checking', plan: 'p1', taskId: 'task-u' });
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: '0000000000000000000000000000000000000000', asserts: ['A-LG-1'] }));
  const r = gate(d, ['--chain', 'plan-feature']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.out, /^UNVERIFIED A-LG-1 /m);
  assert.match(r.out, /^GATE=unverified\n$/m);
  assert.doesNotMatch(r.out, /GATE=pass/);
  const j = json(d, 'gate.json');
  assert.equal(j.result, 'unverified');
  assert.equal(j.redgreen.status, 'unverified');
  assert.equal(j.failureRound, 1);
  assert.equal(j.humanRequired, false);
  const fin = finish(d, ['pass']);
  assert.equal(fin.code, 1, fin.out + fin.err);
  assert.equal(fin.out, 'FINISH=error gate missing-or-not-pass\n');
  assert.equal(json(d, 'state.json').stage, 'checking');
  assert.equal(statusOf(d, 'LG'), '待开发');
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/report.json')), false);
});

test('finish pass：缺 gate、plan 不符、humanRequired、unverified、账本已需人处理时全部拒绝且无副作用', async () => {
  const { d } = await project();
  setState(d, { plan: 'p1' });
  let r = finish(d, ['pass']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.equal(r.out, 'FINISH=error gate missing-or-not-pass\n');
  assert.equal(gate(d).code, 0);
  const passText = fs.readFileSync(path.join(d, '.cc-code/.runtime/gate.json'), 'utf8');
  setState(d, { plan: 'p2' });
  r = finish(d, ['pass']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.equal(r.out, 'FINISH=error gate plan-mismatch\n');
  assert.equal(json(d, 'state.json').stage, 'checking');
  assert.equal(statusOf(d, 'LG'), '待开发');
  setState(d, { plan: 'p1' });
  setState(d, { plan: 'p1', taskId: 'another-task' });
  const j = JSON.parse(passText);
  r = finish(d, ['pass']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.equal(r.out, 'FINISH=error gate task-mismatch\n');
  setState(d, { plan: 'p1' });
  write(d, '.cc-code/.runtime/gate.json', JSON.stringify({ ...j, humanRequired: true }));
  r = finish(d, ['pass']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.equal(r.out, 'FINISH=error gate human-required\n');
  write(d, '.cc-code/.runtime/gate.json', JSON.stringify({ ...j, redgreen: { ...j.redgreen, status: 'unverified' } }));
  r = finish(d, ['pass']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.equal(r.out, 'FINISH=error gate unverified\n');
  write(d, '.cc-code/.runtime/gate.json', passText);
  write(d, '.cc-code/.runtime/gate-failures.json', JSON.stringify({ version: 1, tasks: { 'plan:p1': { failureRound: 3, humanRequired: true, max: 3, lastFailed: [], diagnosed: '', lastResult: 'scripts', scriptRound: 3, commentTries: 3, updatedAt: '' } } }));
  r = finish(d, ['pass']);
  assert.equal(r.code, 1, r.out + r.err);
  assert.equal(r.out, 'FINISH=error gate human-round\n');
  assert.equal(json(d, 'state.json').stage, 'checking');
  assert.equal(statusOf(d, 'LG'), '待开发');
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/report.json')), false);
  fs.unlinkSync(path.join(d, '.cc-code/.runtime/gate-failures.json'));
  r = finish(d, ['pass']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(json(d, 'state.json').stage, 'done');
  assert.equal(statusOf(d, 'LG'), '已完成');
});
