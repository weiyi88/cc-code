import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { S, write } from './helpers.mjs';
import { SCHEMA, loadProfile, setValue, defaultsObject } from '../scripts/lib/profile.mjs';

const ENV_KEYS = [...SCHEMA.filter(s => s.env).map(s => s.env), 'CC_ROOT', 'CC_PROFILE_ERRORS'];
const AUTO = Math.min(16, Math.max(1, os.cpus().length - 2));

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of ENV_KEYS) delete env[k];
  return { ...env, ...extra };
}

function withEnv(extra, fn) {
  const saved = Object.fromEntries(ENV_KEYS.map(k => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, extra);
  try { return fn(); } finally {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-profile-'));
const profile = (d, obj) => write(d, '.cc-code/profile.json', typeof obj === 'string' ? obj : JSON.stringify(obj));
const load = (d, env = {}) => withEnv(env, () => loadProfile(d));

function cli(args, root, env = {}) {
  const r = spawnSync('node', [S('profile.mjs'), ...args], { cwd: os.tmpdir(), encoding: 'utf8', env: cleanEnv({ CC_ROOT: root, ...env }) });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

test('没有 profile.json：全部取默认值，来源 default，concurrency auto = min(16, CPU − 2)', () => {
  const p = load(dir());
  assert.deepEqual(p.errors, []);
  for (const s of SCHEMA) {
    assert.equal(p.sources[s.key], 'default', s.key);
    if (s.key !== 'workflow.concurrency') assert.equal(p.values[s.key], s.default, s.key);
  }
  assert.equal(p.values['workflow.concurrency'], AUTO);
  assert.equal(p.values['check.waitMs'], 10000);
  assert.equal(p.values['stack.admin'], 'shadcn-admin 基座（Vite + React + TanStack Router）');
});

test('项目覆盖默认，环境变量覆盖项目；数字串转数字，env 的 auto 也解析', () => {
  const d = dir();
  profile(d, { workflow: { concurrency: 3, fixRounds: 5 }, check: { waitMs: '20000' }, stack: { web: 'Vue' } });
  let p = load(d);
  assert.deepEqual(p.errors, []);
  assert.equal(p.values['workflow.concurrency'], 3);
  assert.equal(p.values['workflow.fixRounds'], 5);
  assert.equal(p.values['check.waitMs'], 20000);
  assert.equal(p.values['stack.web'], 'Vue');
  assert.equal(p.sources['workflow.fixRounds'], 'project');
  assert.equal(p.sources['workflow.scriptRounds'], 'default');
  p = load(d, { CC_FIX_ROUNDS: '7', CC_CONCURRENCY: 'auto', CC_WAIT_MS: '' });
  assert.equal(p.values['workflow.fixRounds'], 7);
  assert.equal(p.sources['workflow.fixRounds'], 'env');
  assert.equal(p.values['workflow.concurrency'], AUTO);
  assert.equal(p.sources['workflow.concurrency'], 'env');
  assert.equal(p.values['check.waitMs'], 20000, '空串环境变量视为没设');
  assert.equal(p.sources['check.waitMs'], 'project');
});

test('浏览器通道：项目值合法；env 空串 = bundled，env chrome = chrome', () => {
  const d = dir();
  profile(d, { check: { browserChannel: 'msedge' } });
  assert.equal(load(d).values['check.browserChannel'], 'msedge');
  assert.equal(load(d, { CC_BROWSER_CHANNEL: '' }).values['check.browserChannel'], 'bundled');
  assert.equal(load(d, { CC_BROWSER_CHANNEL: 'chrome' }).values['check.browserChannel'], 'chrome');
  const bad = load(d, { CC_BROWSER_CHANNEL: 'firefox' });
  assert.equal(bad.values['check.browserChannel'], 'msedge', 'env 非法回退到项目值');
  assert.equal(bad.errors[0].key, 'check.browserChannel');
});

test('并行度 check.parallelism：默认 1，项目与环境变量覆盖，仅接受 1–16 整数，CLI env 导出 CC_CHECK_PARALLELISM', () => {
  const d = dir();
  assert.equal(load(d).values['check.parallelism'], 1);
  assert.equal(load(d).sources['check.parallelism'], 'default');
  assert.equal(defaultsObject().check.parallelism, 1);
  profile(d, { check: { parallelism: '8' } });
  assert.equal(load(d).values['check.parallelism'], 8);
  assert.equal(load(d).sources['check.parallelism'], 'project');
  const env = load(d, { CC_CHECK_PARALLELISM: '16' });
  assert.equal(env.values['check.parallelism'], 16);
  assert.equal(env.sources['check.parallelism'], 'env');
  for (const bad of ['0', '17', '1.5', 'x']) {
    const e = load(d, { CC_CHECK_PARALLELISM: bad });
    assert.equal(e.values['check.parallelism'], 8, bad);
    assert.equal(e.sources['check.parallelism'], 'project', bad);
    assert.ok(e.errors.some(x => x.key === 'check.parallelism' && /CC_CHECK_PARALLELISM/.test(x.reason)), bad);
  }
  for (const bad of [0, 17, 2.5, 'x']) {
    profile(d, { check: { parallelism: bad } });
    const p = load(d);
    assert.equal(p.values['check.parallelism'], 1, String(bad));
    assert.ok(p.errors.some(x => x.key === 'check.parallelism'), String(bad));
  }
  profile(d, { check: { parallelism: 4 } });
  assert.deepEqual(setValue(d, 'check.parallelism', '6'), { ok: true, value: 6 });
  assert.equal(setValue(d, 'check.parallelism', '17').ok, false);
  assert.match(setValue(d, 'check.parallelism', '17').error, /1–16 的整数/);
  const r = cli(['env'], d);
  assert.equal(r.code, 0);
  assert.match(r.out, /^export CC_CHECK_PARALLELISM='6'$/m);
});

test('非法值回退下一层并记 error：类型、范围、选项、空字符串', () => {
  const d = dir();
  profile(d, { workflow: { concurrency: 0, fixRounds: 2.5, scriptRounds: 'x' }, check: { timeoutSeconds: 0, browserChannel: 'safari' }, stack: { docs: '  ' } });
  const p = load(d, { CC_START_TIMEOUT: '9999' });
  assert.deepEqual(p.errors.map(e => e.key).sort(), ['check.browserChannel', 'check.startTimeoutSeconds', 'check.timeoutSeconds', 'stack.docs', 'workflow.concurrency', 'workflow.fixRounds', 'workflow.scriptRounds']);
  assert.equal(p.values['workflow.concurrency'], AUTO);
  assert.equal(p.values['workflow.fixRounds'], 3);
  assert.equal(p.values['check.timeoutSeconds'], 60);
  assert.equal(p.values['check.startTimeoutSeconds'], 120);
  assert.equal(p.values['check.browserChannel'], 'auto');
  assert.equal(p.values['stack.docs'], 'Next.js 文档框架（如 Fumadocs）');
  for (const k of Object.keys(p.sources)) assert.equal(p.sources[k], 'default', k);
  assert.match(p.errors.find(e => e.key === 'check.startTimeoutSeconds').reason, /环境变量 CC_START_TIMEOUT/);
  const envBad = load(d, { CC_FIX_ROUNDS: 'abc' });
  assert.equal(envBad.values['workflow.fixRounds'], 3);
  profile(d, { workflow: { fixRounds: 4 } });
  const envBad2 = load(d, { CC_FIX_ROUNDS: '99' });
  assert.equal(envBad2.values['workflow.fixRounds'], 4, 'env 非法回退到项目值');
  assert.equal(envBad2.sources['workflow.fixRounds'], 'project');
});

test('未知键记 error，已知键照常生效', () => {
  const d = dir();
  profile(d, { workflow: { fixRounds: 4, speed: 1 }, extra: true, check: { waitMs: 3000, browser: { x: 1 } } });
  const p = load(d);
  assert.deepEqual(p.errors.map(e => [e.key, e.reason]), [['workflow.speed', '未知键'], ['extra', '未知键'], ['check.browser.x', '未知键']]);
  assert.equal(p.values['workflow.fixRounds'], 4);
  assert.equal(p.values['check.waitMs'], 3000);
});

test('JSON 损坏或顶层不是对象：记 error、全部回退默认、不抛异常', () => {
  const d = dir();
  profile(d, '{ 坏的');
  let p = load(d);
  assert.equal(p.errors.length, 1);
  assert.equal(p.errors[0].key, 'profile.json');
  assert.match(p.errors[0].reason, /不是合法 JSON/);
  assert.equal(p.values['workflow.fixRounds'], 3);
  profile(d, '[1,2]');
  p = load(d);
  assert.match(p.errors[0].reason, /顶层应为 JSON 对象/);
  assert.doesNotThrow(() => load(path.join(d, '不存在的目录')));
});

test('setValue：校验、数字串转数字、保持嵌套与已有内容、2 空格缩进与结尾换行；非法不写', () => {
  const d = dir();
  profile(d, { stack: { web: 'Vue' } });
  assert.deepEqual(setValue(d, 'workflow.fixRounds', '5'), { ok: true, value: 5 });
  assert.deepEqual(setValue(d, 'workflow.concurrency', 'auto'), { ok: true, value: 'auto' });
  const text = fs.readFileSync(path.join(d, '.cc-code/profile.json'), 'utf8');
  assert.equal(text, `${JSON.stringify({ stack: { web: 'Vue' }, workflow: { fixRounds: 5, concurrency: 'auto' } }, null, 2)}\n`);
  const bad = setValue(d, 'workflow.fixRounds', '11');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /1–10 的整数/);
  assert.equal(setValue(d, 'no.such', '1').ok, false);
  assert.equal(setValue(d, 'stack.api', '123').value, '123', '字符串键不转数字');
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/profile.json'), 'utf8').includes('"fixRounds": 5'), true);
  const fresh = dir();
  assert.equal(setValue(fresh, 'check.waitMs', '3000').ok, true, '没有文件也能写');
  profile(fresh, '{ 坏');
  assert.equal(setValue(fresh, 'check.waitMs', '3000').ok, false, '损坏的文件不覆盖');
  assert.equal(fs.readFileSync(path.join(fresh, '.cc-code/profile.json'), 'utf8'), '{ 坏');
});

test('defaultsObject：嵌套结构覆盖全部键，读回来与默认值一致', () => {
  const obj = defaultsObject();
  assert.deepEqual(Object.keys(obj), ['workflow', 'check', 'stack']);
  assert.equal(obj.check.browserChannel, 'auto');
  const d = dir();
  profile(d, obj);
  const p = load(d);
  assert.deepEqual(p.errors, []);
  for (const s of SCHEMA) assert.equal(p.sources[s.key], 'project');
});

test('CLI show：错误行在前，每键一行「键 = 值（来源）」，末行 PROFILE=ok / bad N，退出码 0', () => {
  const d = dir();
  let r = cli(['show'], d);
  assert.equal(r.code, 0);
  const lines = r.out.trim().split('\n');
  assert.equal(lines.length, SCHEMA.length + 1);
  assert.equal(lines[0], `workflow.concurrency = ${AUTO}（default）`);
  assert.equal(lines.at(-1), 'PROFILE=ok');
  profile(d, { workflow: { fixRounds: 0 }, zz: 1 });
  r = cli([], d, { CC_WAIT_MS: '2000' });
  assert.equal(r.code, 0);
  const l2 = r.out.trim().split('\n');
  assert.match(l2[0], /^BAD (zz|workflow\.fixRounds) /);
  assert.match(l2[1], /^BAD /);
  assert.ok(l2.includes('check.waitMs = 2000（env）'));
  assert.equal(l2.at(-1), 'PROFILE=bad 2');
});

test('CLI set：成功 SET 键=值 退出 0；失败 BAD 键 原因 退出 1', () => {
  const d = dir();
  let r = cli(['set', 'check.timeoutSeconds', '90'], d);
  assert.equal(r.code, 0);
  assert.equal(r.out, 'SET check.timeoutSeconds=90\n');
  assert.equal(JSON.parse(fs.readFileSync(path.join(d, '.cc-code/profile.json'), 'utf8')).check.timeoutSeconds, 90);
  r = cli(['set', 'check.timeoutSeconds', '0'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /^BAD check\.timeoutSeconds 应为 1–600 的整数/);
  r = cli(['set', 'nope', '1'], d);
  assert.equal(r.code, 1);
  assert.equal(r.out, 'BAD nope 未知键\n');
  assert.equal(cli(['set', 'check.waitMs'], d).code, 1);
});

test('CLI env：输出可被 bash eval；browserChannel auto 不输出、bundled 输出空串；单引号安全；错误走 stderr', () => {
  const d = dir();
  profile(d, { check: { waitMs: 3000 }, stack: { web: "it's" } });
  let r = cli(['env'], d);
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.out, /CC_BROWSER_CHANNEL/);
  assert.doesNotMatch(r.out, /^#/m);
  assert.match(r.out.trim().split('\n').at(-1), /^export CC_PROFILE_ERRORS=0$/);
  const sh = spawnSync('bash', ['-c', `set -e; eval "$1"; printf '%s|%s|%s|%s|%s' "$CC_CONCURRENCY" "$CC_WAIT_MS" "$CC_FIX_ROUNDS" "\${CC_BROWSER_CHANNEL-unset}" "$CC_PROFILE_ERRORS"`, 'x', r.out], { encoding: 'utf8', env: cleanEnv() });
  assert.equal(sh.stdout, `${AUTO}|3000|3|unset|0`);
  profile(d, { check: { browserChannel: 'bundled' } });
  r = cli(['env'], d, { CC_FIX_ROUNDS: "1'; echo pwned; '" });
  assert.match(r.out, /^export CC_BROWSER_CHANNEL=''$/m);
  assert.match(r.err, /^BAD workflow\.fixRounds /m);
  assert.match(r.out, /export CC_PROFILE_ERRORS=1/);
  const sh2 = spawnSync('bash', ['-c', `eval "$1"; printf '%s|%s' "\${CC_BROWSER_CHANNEL-unset}" "$CC_FIX_ROUNDS"`, 'x', r.out], { encoding: 'utf8', env: cleanEnv() });
  assert.equal(sh2.stdout, '|3');
  profile(d, { check: { browserChannel: 'chrome' } });
  assert.match(cli(['env'], d).out, /^export CC_BROWSER_CHANNEL='chrome'$/m);
});

test('CLI inject：check-fix / plan / 未知名，配置有误时同行追加提示；无论如何退出码 0', () => {
  const d = dir();
  let r = cli(['inject', 'check-fix'], d);
  assert.equal(r.code, 0);
  assert.equal(r.out, '生效配置：累计失败上限 3 轮，最多自动修复 2 次（含重写脚本）；单个脚本超时 60 秒。轮数与下一步以 gate 输出为准。\n');
  profile(d, { workflow: { fixRounds: 6 }, stack: { web: 'Vue' } });
  assert.match(cli(['inject', 'check-fix'], d, { CC_CHECK_TIMEOUT: '120' }).out, /累计失败上限 3 轮，最多自动修复 2 次.*单个脚本超时 120 秒/);
  r = cli(['inject', 'plan'], d);
  assert.equal(r.out, '技术栈默认（来自 profile）：网页 Vue；中后台 shadcn-admin 基座（Vite + React + TanStack Router）；文档 Next.js 文档框架（如 Fumadocs）；接口 跟随前端栈（Next.js 路由处理器）或开发者指定。\n');
  r = cli(['inject', '乱写'], d);
  assert.equal(r.code, 0);
  assert.equal(r.out, '生效配置：未知注入名 乱写\n');
  assert.equal(cli(['inject'], d).code, 0);
  profile(d, { workflow: { fixRounds: 0, scriptRounds: 9 } });
  r = cli(['inject', 'check-fix'], d);
  assert.equal(r.code, 0);
  assert.equal(r.out.split('\n').length, 2, '只有一行');
  assert.match(r.out, /累计失败上限 3 轮.*（配置有误已按默认值：workflow\.fixRounds、workflow\.scriptRounds，运行 profile\.mjs show 查看）\n$/);
  profile(d, '{ 坏');
  r = cli(['inject', 'plan'], d);
  assert.equal(r.code, 0);
  assert.match(r.out, /（配置有误已按默认值：profile\.json，/);
});

test('CLI init：不存在才写空对象（默认值随插件），已存在不覆盖', () => {
  const d = dir();
  let r = cli(['init'], d);
  assert.equal(r.out, 'PROFILE_INIT=created\n');
  const file = path.join(d, '.cc-code/profile.json');
  assert.equal(fs.readFileSync(file, 'utf8'), '{}\n');
  fs.writeFileSync(file, '{"workflow":{"fixRounds":5}}');
  r = cli(['init'], d);
  assert.equal(r.code, 0);
  assert.equal(r.out, 'PROFILE_INIT=exists\n');
  assert.equal(fs.readFileSync(file, 'utf8'), '{"workflow":{"fixRounds":5}}');
});

test('CLI 项目根：没有 CC_ROOT 时取当前目录', () => {
  const d = dir();
  profile(d, { workflow: { fixRounds: 8 } });
  const env = cleanEnv();
  const r = spawnSync('node', [S('profile.mjs'), 'show'], { cwd: d, encoding: 'utf8', env });
  assert.match(r.stdout, /^workflow\.fixRounds = 8（project）$/m);
});
