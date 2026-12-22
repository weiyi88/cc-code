import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PLUGIN } from './helpers.mjs';

const TEMPLATE = path.join(PLUGIN, 'templates/run.sh');
const ISO = 'export const isolated = true;\n';

function makeProject(t, entries) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-shard-'));
  const events = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-shard-ev-'));
  t.after(() => {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(events, { recursive: true, force: true }); } catch {}
  });
  const modDir = path.join(root, '.cc-code/test/check/LG');
  fs.mkdirSync(modDir, { recursive: true });
  const runPath = path.join(modDir, 'run.sh');
  fs.copyFileSync(TEMPLATE, runPath);
  fs.chmodSync(runPath, 0o755);
  const lines = [];
  for (const e of entries) {
    const rel = `.cc-code/test/check/LG/${e.id}.mjs`;
    if (e.script !== undefined) {
      const abs = path.join(root, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, e.script);
    }
    lines.push(`${e.id}\tfp\t${rel}`);
  }
  fs.writeFileSync(path.join(modDir, 'covers.list'), lines.length ? lines.join('\n') + '\n' : '');
  return { root, events, modDir, runPath, rel: id => `.cc-code/test/check/LG/${id}.mjs` };
}

function runProject(ctx, env = {}) {
  const base = { ...process.env, SHARD_EVENTS: ctx.events };
  delete base.CC_CHECK_PARALLELISM;
  delete base.CC_CHECK_TIMEOUT;
  const started = Date.now();
  const r = spawnSync('bash', [ctx.runPath], {
    cwd: ctx.root,
    encoding: 'utf8',
    env: { ...base, ...env },
    timeout: 60000
  });
  return {
    code: r.status,
    signal: r.signal,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    out: `${r.stdout || ''}${r.stderr || ''}`,
    ms: Date.now() - started
  };
}

function clearDir(dir) {
  for (const name of fs.readdirSync(dir)) {
    fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  }
}

function listFiles(root) {
  const out = [];
  const walk = rel => {
    const abs = rel ? path.join(root, rel) : root;
    for (const name of fs.readdirSync(abs)) {
      const sub = rel ? path.join(rel, name) : name;
      if (fs.statSync(path.join(root, sub)).isDirectory()) walk(sub);
      else out.push(sub);
    }
  };
  walk('');
  return out.sort();
}

function historyFile(ctx) {
  const dir = path.join(ctx.root, '.cc-code/.runtime/check-times');
  const names = fs.readdirSync(dir);
  assert.deepEqual(names, ['LG.json']);
  return path.join(dir, 'LG.json');
}

function assertHistoryValid(ctx, expectedCount) {
  const file = historyFile(ctx);
  const raw = fs.readFileSync(file, 'utf8');
  assert.match(raw, /^\{(?:"[a-f0-9]{64}":\d+,?)*\}$/);
  const data = JSON.parse(raw);
  assert.equal(Object.keys(data).length, expectedCount);
  for (const v of Object.values(data)) {
    assert.ok(Number.isInteger(v) && v >= 0);
  }
  assert.ok(!raw.includes('A-LG'));
  assert.ok(!raw.includes('秘密'));
  assert.ok(!raw.includes('.mjs'));
  return data;
}

test('串行兼容：默认按清单顺序执行，精确输出 FAIL/FLAKY 与 TOTAL，重试仅一次', t => {
  const pass = id => `import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
fs.appendFileSync(path.join(ev, 'events.log'), '${id} start\\n');
fs.appendFileSync(path.join(ev, 'events.log'), '${id} end\\n');
`;
  const fail = id => `import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
fs.appendFileSync(path.join(ev, 'events.log'), '${id} start\\n');
fs.appendFileSync(path.join(ev, 'attempts.log'), '${id}\\n');
console.log('业务失败');
fs.appendFileSync(path.join(ev, 'events.log'), '${id} end\\n');
process.exit(1);
`;
  const flaky = id => `import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
const mark = path.join(ev, 'flaky.marker');
fs.appendFileSync(path.join(ev, 'events.log'), '${id} start\\n');
fs.appendFileSync(path.join(ev, 'attempts.log'), '${id}\\n');
if (!fs.existsSync(mark)) {
  fs.writeFileSync(mark, '1');
  console.log('第一次');
  fs.appendFileSync(path.join(ev, 'events.log'), '${id} end\\n');
  process.exit(1);
}
console.log('第二次通过');
fs.appendFileSync(path.join(ev, 'events.log'), '${id} end\\n');
`;
  const c = makeProject(t, [
    { id: 'A-LG-1', script: pass('A-LG-1') },
    { id: 'A-LG-2', script: fail('A-LG-2') },
    { id: 'A-LG-3', script: flaky('A-LG-3') },
    { id: 'A-LG-4' }
  ]);
  const r = runProject(c);
  assert.equal(r.code, 1, r.out);
  assert.deepEqual(r.stdout.trimEnd().split('\n'), [
    'FAIL A-LG-2 业务失败',
    'FLAKY A-LG-3 第一次失败、重试通过：第一次',
    `FAIL A-LG-4 脚本不存在：${c.rel('A-LG-4')}`,
    'TOTAL=4 FAILED=2'
  ]);
  const events = fs.readFileSync(path.join(c.events, 'events.log'), 'utf8').trim().split('\n');
  assert.deepEqual(events.filter(x => x.endsWith(' start')).map(x => x.split(' ')[0]), [
    'A-LG-1', 'A-LG-2', 'A-LG-2', 'A-LG-3', 'A-LG-3'
  ]);
  assert.deepEqual(events.filter(x => x.endsWith(' end')).map(x => x.split(' ')[0]), [
    'A-LG-1', 'A-LG-2', 'A-LG-2', 'A-LG-3', 'A-LG-3'
  ]);
  const attempts = fs.readFileSync(path.join(c.events, 'attempts.log'), 'utf8').trim().split('\n');
  assert.deepEqual(attempts.sort(), ['A-LG-2', 'A-LG-2', 'A-LG-3', 'A-LG-3']);
});

test('并行调度：按历史耗时降序取下一项，空闲槽动态续跑', t => {
  const timed = (id, ms) => `${ISO}import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
fs.writeFileSync(path.join(ev, '${id}.start'), String(Date.now()));
setTimeout(() => {
  fs.writeFileSync(path.join(ev, '${id}.end'), String(Date.now()));
  process.exit(0);
}, ${ms});
`;
  const c = makeProject(t, [
    { id: 'A-LG-1', script: timed('A-LG-1', 1000) },
    { id: 'A-LG-2', script: timed('A-LG-2', 100) },
    { id: 'A-LG-3', script: timed('A-LG-3', 350) }
  ]);
  const serial = runProject(c);
  assert.equal(serial.code, 0, serial.out);
  assert.match(serial.stdout, /TOTAL=3 FAILED=0\n$/);
  assertHistoryValid(c, 3);
  clearDir(c.events);
  const r = runProject(c, { CC_CHECK_PARALLELISM: '2' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /TOTAL=3 FAILED=0\n$/);
  const read = name => Number(fs.readFileSync(path.join(c.events, name), 'utf8'));
  const s1 = read('A-LG-1.start');
  const e1 = read('A-LG-1.end');
  const s2 = read('A-LG-2.start');
  const s3 = read('A-LG-3.start');
  assert.ok(Math.abs(s1 - s3) < 300, `前两项应同时起跑：s1=${s1} s3=${s3}`);
  assert.ok(s2 > s3 + 150, `历史最长与次长应先起，A-LG-2 最后起：s2=${s2} s3=${s3}`);
  assert.ok(s2 < e1 - 100, `A-LG-2 应在 A-LG-1 结束前由空闲槽启动：s2=${s2} e1=${e1}`);
  assertHistoryValid(c, 3);
});

test('有界并发：P=2 时真实同时最多两个脚本', t => {
  const probe = id => `${ISO}import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
const active = path.join(ev, 'active');
fs.mkdirSync(active, { recursive: true });
fs.writeFileSync(path.join(active, '${id}'), '1');
const n = fs.readdirSync(active).length;
fs.writeFileSync(path.join(ev, '${id}.obs'), String(n));
setTimeout(() => {
  try { fs.unlinkSync(path.join(active, '${id}')); } catch {}
  process.exit(0);
}, 300);
`;
  const c = makeProject(t, ['A-LG-1', 'A-LG-2', 'A-LG-3', 'A-LG-4'].map(id => ({ id, script: probe(id) })));
  const r = runProject(c, { CC_CHECK_PARALLELISM: '2' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /TOTAL=4 FAILED=0\n$/);
  const obs = ['A-LG-1', 'A-LG-2', 'A-LG-3', 'A-LG-4'].map(id => Number(fs.readFileSync(path.join(c.events, `${id}.obs`), 'utf8')));
  assert.equal(Math.max(...obs), 2, `最大并发应恰为 2，观测=${obs.join(',')}`);
  assert.ok(obs.every(n => n >= 1 && n <= 2));
  assert.deepEqual(fs.readdirSync(path.join(c.events, 'active')), []);
});

test('并行失败隔离：同批失败、信号、FLAKY 与缺件全量统计且不串输出', t => {
  const a1 = `${ISO}import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
fs.writeFileSync(path.join(ev, 'A-LG-1.tmp'), String(process.env.TMPDIR || ''));
`;
  const a2 = `${ISO}import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
fs.appendFileSync(path.join(ev, 'attempts.log'), 'A-LG-2\\n');
console.log('错误甲');
process.exit(1);
`;
  const a3 = `${ISO}import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
const mark = path.join(ev, 'flaky.marker');
fs.appendFileSync(path.join(ev, 'attempts.log'), 'A-LG-3\\n');
if (!fs.existsSync(mark)) {
  fs.writeFileSync(mark, '1');
  console.log('首次错误');
  process.exit(1);
}
process.exit(0);
`;
  const a4 = `${ISO}import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
fs.appendFileSync(path.join(ev, 'attempts.log'), 'A-LG-4\\n');
fs.writeSync(1, '收到信号\\n');
process.kill(process.pid, 'SIGKILL');
`;
  const a6 = `${ISO}import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
fs.writeFileSync(path.join(ev, 'A-LG-6.tmp'), String(process.env.TMPDIR || ''));
`;
  const c = makeProject(t, [
    { id: 'A-LG-1', script: a1 },
    { id: 'A-LG-2', script: a2 },
    { id: 'A-LG-3', script: a3 },
    { id: 'A-LG-4', script: a4 },
    { id: 'A-LG-5' },
    { id: 'A-LG-6', script: a6 }
  ]);
  const r = runProject(c, { CC_CHECK_PARALLELISM: '3' });
  assert.equal(r.code, 1, r.out);
  assert.deepEqual(r.stdout.trimEnd().split('\n'), [
    'FAIL A-LG-2 错误甲',
    'FLAKY A-LG-3 第一次失败、重试通过：首次错误',
    'FAIL A-LG-4 收到信号',
    `FAIL A-LG-5 脚本不存在：${c.rel('A-LG-5')}`,
    'TOTAL=6 FAILED=3'
  ]);
  const attempts = fs.readFileSync(path.join(c.events, 'attempts.log'), 'utf8').trim().split('\n');
  assert.equal(attempts.filter(x => x === 'A-LG-2').length, 2);
  assert.equal(attempts.filter(x => x === 'A-LG-3').length, 2);
  assert.equal(attempts.filter(x => x === 'A-LG-4').length, 2);
  const t1 = fs.readFileSync(path.join(c.events, 'A-LG-1.tmp'), 'utf8');
  const t6 = fs.readFileSync(path.join(c.events, 'A-LG-6.tmp'), 'utf8');
  assert.ok(t1 && t6 && t1 !== t6, `并行脚本不应共用 TMPDIR：${t1} / ${t6}`);
});

test('超时：杀掉子进程组、有限重试、继续其余脚本并保留精确协议', t => {
  const hang = `${ISO}import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const ev = process.env.SHARD_EVENTS;
fs.appendFileSync(path.join(ev, 'attempts.log'), 'A-LG-1\\n');
const tag = '300.' + process.pid + '.' + Date.now();
fs.appendFileSync(path.join(ev, 'tags.log'), tag + '\\n');
spawn('sleep', [tag], { stdio: 'inherit' });
fs.appendFileSync(path.join(ev, 'starts.log'), 'A-LG-1\\n');
setInterval(() => {}, 1000);
`;
  const once = `${ISO}import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const ev = process.env.SHARD_EVENTS;
fs.appendFileSync(path.join(ev, 'attempts.log'), 'A-LG-3\\n');
const mark = path.join(ev, 'once.marker');
if (!fs.existsSync(mark)) {
  fs.writeFileSync(mark, '1');
  const tag = '300.' + process.pid + '.' + Date.now();
  fs.appendFileSync(path.join(ev, 'tags.log'), tag + '\\n');
  spawn('sleep', [tag], { stdio: 'inherit' });
  fs.appendFileSync(path.join(ev, 'starts.log'), 'A-LG-3\\n');
  setInterval(() => {}, 1000);
} else {
  fs.appendFileSync(path.join(ev, 'starts.log'), 'A-LG-3\\n');
  process.exit(0);
}
`;
  const pass = `${ISO}import fs from 'node:fs';
import path from 'node:path';
fs.appendFileSync(path.join(process.env.SHARD_EVENTS, 'starts.log'), 'A-LG-2\\n');
`;
  const c = makeProject(t, [
    { id: 'A-LG-1', script: hang },
    { id: 'A-LG-2', script: pass },
    { id: 'A-LG-3', script: once }
  ]);
  const r = runProject(c, { CC_CHECK_PARALLELISM: '2', CC_CHECK_TIMEOUT: '2' });
  assert.equal(r.code, 1, r.out);
  assert.ok(r.ms < 20000, `超时重试总耗时应受控，实际 ${r.ms}ms`);
  assert.deepEqual(r.stdout.trimEnd().split('\n'), [
    'FAIL A-LG-1 超时（>2 秒）',
    'FLAKY A-LG-3 第一次失败、重试通过：超时（>2 秒）',
    'TOTAL=3 FAILED=1'
  ]);
  const attempts = fs.readFileSync(path.join(c.events, 'attempts.log'), 'utf8').trim().split('\n');
  assert.equal(attempts.filter(x => x === 'A-LG-1').length, 2);
  assert.equal(attempts.filter(x => x === 'A-LG-3').length, 2);
  const starts = fs.readFileSync(path.join(c.events, 'starts.log'), 'utf8').trim().split('\n');
  assert.ok(starts.includes('A-LG-2'));
  const tags = fs.readFileSync(path.join(c.events, 'tags.log'), 'utf8').trim().split('\n').filter(Boolean);
  assert.equal(tags.length, 3);
  for (const tag of tags) {
    const left = spawnSync('pgrep', ['-f', `sleep ${tag}`], { encoding: 'utf8' }).stdout.trim();
    if (left) spawnSync('pkill', ['-KILL', '-f', `sleep ${tag}`]);
    assert.equal(left, '', `超时后残留进程：${left}`);
  }
});

test('并行值：2..16 生效，16 可同时起 4 个；无效值安全降级串行', t => {
  const barrier = id => `${ISO}import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
const ids = ['A-LG-1', 'A-LG-2', 'A-LG-3', 'A-LG-4'];
fs.writeFileSync(path.join(ev, '${id}.ready'), '1');
const deadline = Date.now() + 2500;
const check = () => {
  if (ids.every(x => fs.existsSync(path.join(ev, x + '.ready')))) process.exit(0);
  if (Date.now() > deadline) {
    console.log('未同时并行');
    process.exit(1);
  }
  setTimeout(check, 20);
};
check();
`;
  const upper = makeProject(t, ['A-LG-1', 'A-LG-2', 'A-LG-3', 'A-LG-4'].map(id => ({
    id,
    script: barrier(id)
  })));
  const ru = runProject(upper, { CC_CHECK_PARALLELISM: '16' });
  assert.equal(ru.code, 0, ru.out);
  assert.match(ru.stdout, /TOTAL=4 FAILED=0\n$/);

  const timed = id => `import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
fs.writeFileSync(path.join(ev, '${id}.start'), String(Date.now()));
setTimeout(() => {
  fs.writeFileSync(path.join(ev, '${id}.end'), String(Date.now()));
  process.exit(0);
}, 120);
`;
  const c = makeProject(t, [
    { id: 'A-LG-1', script: timed('A-LG-1') },
    { id: 'A-LG-2', script: timed('A-LG-2') }
  ]);
  for (const bad of ['', '0', '1', '17', '-2', 'abc', '2.5', ' 2']) {
    clearDir(c.events);
    const r = runProject(c, { CC_CHECK_PARALLELISM: bad });
    assert.equal(r.code, 0, `${JSON.stringify(bad)}: ${r.out}`);
    assert.match(r.stdout, /TOTAL=2 FAILED=0\n$/);
    const read = name => Number(fs.readFileSync(path.join(c.events, name), 'utf8'));
    assert.ok(read('A-LG-2.start') >= read('A-LG-1.end'), `CC_CHECK_PARALLELISM=${JSON.stringify(bad)} 应降级串行`);
  }
});

test('混合清单默认安全：未声明隔离独占串行，严格第一行声明后才可彼此并发', t => {
  const timed = (id, ms) => `import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
fs.writeFileSync(path.join(ev, '${id}.start'), String(Date.now()));
setTimeout(() => {
  fs.writeFileSync(path.join(ev, '${id}.end'), String(Date.now()));
  process.exit(0);
}, ${ms});
`;
  const late = (id, ms) => `import fs from 'node:fs';
import path from 'node:path';
export const isolated = true;
const ev = process.env.SHARD_EVENTS;
fs.writeFileSync(path.join(ev, '${id}.start'), String(Date.now()));
setTimeout(() => {
  fs.writeFileSync(path.join(ev, '${id}.end'), String(Date.now()));
  process.exit(0);
}, ${ms});
`;
  const c = makeProject(t, [
    { id: 'M-ISO-1', script: `export const isolated = true;\n${timed('M-ISO-1', 300)}` },
    { id: 'M-ISO-2', script: `export const isolated = true\n${timed('M-ISO-2', 300)}` },
    { id: 'M-COMMENT', script: `// export const isolated = true;\n${timed('M-COMMENT', 200)}` },
    { id: 'M-LATE', script: late('M-LATE', 200) }
  ]);
  const r = runProject(c, { CC_CHECK_PARALLELISM: '3' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /TOTAL=4 FAILED=0\n$/);
  const interval = id => {
    const read = part => Number(fs.readFileSync(path.join(c.events, `${id}.${part}`), 'utf8'));
    return { start: read('start'), end: read('end') };
  };
  const overlaps = (a, b) => a.start < b.end && b.start < a.end;
  const iso1 = interval('M-ISO-1');
  const iso2 = interval('M-ISO-2');
  assert.ok(overlaps(iso1, iso2), '两个第一行声明隔离的脚本应并发');
  const shared = [interval('M-COMMENT'), interval('M-LATE')];
  for (const a of shared) {
    for (const b of [iso1, iso2, ...shared.filter(x => x !== a)]) {
      assert.ok(!overlaps(a, b), '未声明隔离的脚本不得与任何脚本重叠');
    }
  }
});

test('历史耗时：仅存 .runtime 纯数值、原子无残留、损坏缺失不影响且不跳测', t => {
  const pass = id => `import fs from 'node:fs';
import path from 'node:path';
const ev = process.env.SHARD_EVENTS;
fs.appendFileSync(path.join(ev, 'runs.log'), '${id}\\n');
console.log('秘密输出');
`;
  const c = makeProject(t, [
    { id: 'A-LG-1', script: pass('A-LG-1') },
    { id: 'A-LG-2', script: pass('A-LG-2') }
  ]);
  const before = listFiles(c.root);
  const countRuns = () => {
    const f = path.join(c.events, 'runs.log');
    if (!fs.existsSync(f)) return 0;
    return fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).length;
  };
  const first = runProject(c, { CC_CHECK_PARALLELISM: '2' });
  assert.equal(first.code, 0, first.out);
  assert.match(first.stdout, /TOTAL=2 FAILED=0\n$/);
  assert.equal(countRuns(), 2);
  const after = listFiles(c.root);
  const added = after.filter(f => !before.includes(f));
  assert.ok(added.length >= 1);
  assert.ok(added.every(f => f.startsWith('.cc-code/.runtime/')), `只应写 .runtime：${added.join(',')}`);
  assert.equal(after.filter(f => before.includes(f)).length, before.length);
  const data1 = assertHistoryValid(c, 2);
  assert.equal(Object.keys(data1).length, 2);
  const hf = path.join(c.root, '.cc-code/.runtime/check-times/LG.json');

  const second = runProject(c, { CC_CHECK_PARALLELISM: '2' });
  assert.equal(second.code, 0, second.out);
  assert.equal(countRuns(), 4);
  assertHistoryValid(c, 2);

  fs.writeFileSync(hf, '{broken');
  const third = runProject(c, { CC_CHECK_PARALLELISM: '2' });
  assert.equal(third.code, 0, third.out);
  assert.equal(countRuns(), 6);
  assertHistoryValid(c, 2);

  fs.writeFileSync(hf, JSON.stringify({ 'A-LG-1': '秘密', bad: -3, x: null }));
  const fourth = runProject(c, { CC_CHECK_PARALLELISM: '2' });
  assert.equal(fourth.code, 0, fourth.out);
  assert.equal(countRuns(), 8);
  assertHistoryValid(c, 2);

  fs.rmSync(path.dirname(hf), { recursive: true, force: true });
  const fifth = runProject(c, { CC_CHECK_PARALLELISM: '2' });
  assert.equal(fifth.code, 0, fifth.out);
  assert.equal(countRuns(), 10);
  assertHistoryValid(c, 2);
});

test('无清单与空清单：输出 TOTAL=0 FAILED=0 且退出 0', t => {
  const c = makeProject(t, []);
  let r = runProject(c);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.stdout, 'TOTAL=0 FAILED=0\n');
  fs.unlinkSync(path.join(c.modDir, 'covers.list'));
  r = runProject(c);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.stdout, 'TOTAL=0 FAILED=0\n');
  assert.equal(fs.existsSync(path.join(c.root, '.cc-code/.runtime')), false);
});
