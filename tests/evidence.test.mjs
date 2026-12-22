import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CACHE_REL, MAX_ENTRIES } from '../scripts/lib/evidence.mjs';

const EVIDENCE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts/lib/evidence.mjs');

const FILES = {
  'package.json': '{"name":"evidence-fixture"}\n',
  'package-lock.json': '{"lockfileVersion":3}\n',
  'src/app.js': 'export const secret = "TOPSECRET-VALUE";\nexport const value = 1;\n',
  'src/util.js': 'export const add = (a, b) => a + b;\n',
  '.cc-code/prd/_index.md': '# 需求总览\n\n模块 LG。\n',
  '.cc-code/prd/LG-登录.md': '# LG 登录\n\n## 二、功能点与断言\n\n| 断言 | 场景 | 前置 | 操作 | 期望 |\n| --- | --- | --- | --- | --- |\n| A-LG-1 | 正常 | 打开 | 登录 | 进入首页 |\n',
  '.cc-code/design.md': '# 视觉\n\n主色 #336699。\n',
  '.cc-code/.runtime/standards.md': '# 确认检测标准并执行\n\n| 项 | 内容 |\n| --- | --- |\n| 任务 | task-nonce-001 |\n\n正文第一版\n<!-- cc-code:standards v1 taskId=task-nonce-001 project=p-abc chain=plan-feature exec=agent-feature pending=aaaa digest=bbbb -->\n',
  '.cc-code/test/check/check-lib.mjs': 'export const helper = 1;\n',
  '.cc-code/test/check/LG/run.sh': '#!/usr/bin/env bash\nexit 0\n',
  '.cc-code/test/check/LG/A-LG-1.mjs': 'process.exit(0);\n',
  '.cc-code/test/check/LG/covers.list': 'A-LG-1\tsha\n',
};

function writeFile(dir, rel, content) {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

function walkBusiness(dir) {
  const out = [];
  const visit = (abs, rel) => {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name === '.cc-code' || entry.name === '.git') continue;
        visit(path.join(abs, entry.name), childRel);
      } else if (entry.isFile()) out.push(childRel);
    }
  };
  visit(dir, '');
  return out.sort();
}

function manifestText(dir) {
  const lines = [];
  for (const rel of walkBusiness(dir)) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, rel))).digest('hex').slice(0, 12);
    lines.push({ path: rel, line: `${hash}\t${rel}` });
  }
  onSpec(dir, rel => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, rel))).digest('hex').slice(0, 12);
    lines.push({ path: `SPEC:${rel}`, line: `${hash}\tSPEC:${rel}` });
  });
  lines.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return `${lines.map(x => x.line).join('\n')}${lines.length ? '\n' : ''}`;
}

function onSpec(dir, fn) {
  const prd = path.join(dir, '.cc-code/prd');
  const names = fs.readdirSync(prd).filter(n => n.endsWith('.md')).sort();
  for (const n of names) fn(`.cc-code/prd/${n}`);
  if (fs.existsSync(path.join(dir, '.cc-code/design.md'))) fn('.cc-code/design.md');
}

function makeProject(files = FILES) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-evidence-'));
  for (const [rel, content] of Object.entries(files)) writeFile(dir, rel, content);
  const manifest = writeManifest(dir);
  return { dir, manifest };
}

function writeManifest(dir) {
  return writeFile(dir, '.cc-code/.runtime/check/manifest.now', manifestText(dir));
}

function cli(project, mode, input, options = {}) {
  const args = [EVIDENCE, options.root || project.dir, options.manifest || project.manifest, options.codes ?? 'LG', mode];
  const r = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    input,
    env: options.env || process.env,
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

function predict(project, options) {
  const r = cli(project, 'predict', undefined, options);
  return { ...r, key: r.out.trim() };
}

function report(project, mode, key, options) {
  const r = cli(project, mode, `${key}\n`, options);
  let json = null;
  if (r.code === 0) json = JSON.parse(r.out);
  return { ...r, json };
}

function cacheKeys(dir) {
  const file = path.join(dir, CACHE_REL);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')).keys;
}

test('命中：predict 单行 key，pass 原子写缓存，重复 pass 曾预测通过且不落敏感原值', t => {
  const p = makeProject();
  t.after(() => fs.rmSync(p.dir, { recursive: true, force: true }));
  const first = predict(p);
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /^[a-f0-9]{64}\n$/);
  assert.equal(first.key.length, 64);

  const pass1 = report(p, 'pass', first.key);
  assert.equal(pass1.code, 0, pass1.err);
  assert.deepEqual(pass1.json, { key: first.key, predicted: false, actual: 'pass', mismatch: false });
  assert.deepEqual(cacheKeys(p.dir), [first.key]);
  const raw = fs.readFileSync(path.join(p.dir, CACHE_REL), 'utf8');
  assert.doesNotMatch(raw, /TOPSECRET|src\/app|package-lock|登录/);

  const second = predict(p);
  assert.equal(second.key, first.key);
  const pass2 = report(p, 'pass', first.key);
  assert.equal(pass2.code, 0, pass2.err);
  assert.deepEqual(pass2.json, { key: first.key, predicted: true, actual: 'pass', mismatch: false });
  assert.deepEqual(cacheKeys(p.dir), [first.key]);
});

test('预测不一致与失效：fail 废弃成功项，仅曾预测通过时 mismatch', t => {
  const p = makeProject();
  t.after(() => fs.rmSync(p.dir, { recursive: true, force: true }));
  const key = predict(p).key;

  const coldFail = report(p, 'fail', key);
  assert.equal(coldFail.code, 0, coldFail.err);
  assert.deepEqual(coldFail.json, { key, predicted: false, actual: 'fail', mismatch: false });
  assert.equal(cacheKeys(p.dir), null);

  assert.equal(report(p, 'pass', key).code, 0);
  const hotFail = report(p, 'fail', key);
  assert.equal(hotFail.code, 0, hotFail.err);
  assert.deepEqual(hotFail.json, { key, predicted: true, actual: 'fail', mismatch: true });
  assert.deepEqual(cacheKeys(p.dir), []);

  const passAgain = report(p, 'pass', key);
  assert.deepEqual(passAgain.json, { key, predicted: false, actual: 'pass', mismatch: false });
  assert.equal(cacheKeys(p.dir).length, 1);
});

test('漂移：业务、需求、标准、检测脚本、运行器、锁、配置与环境变化都改变 key', t => {
  const p = makeProject();
  t.after(() => fs.rmSync(p.dir, { recursive: true, force: true }));
  const base = predict(p);
  assert.equal(base.code, 0, base.err);
  assert.equal(report(p, 'pass', base.key).json.predicted, false);

  const assertKey = (label, options) => {
    const now = predict(p, options);
    assert.equal(now.code, 0, `${label}: ${now.err}`);
    assert.notEqual(now.key, base.key, label);
    assert.equal(cacheKeys(p.dir).includes(now.key), false, label);
  };
  const restore = rel => {
    writeFile(p.dir, rel, FILES[rel]);
    if (!rel.startsWith('.cc-code/')) writeManifest(p.dir);
    if (rel.startsWith('.cc-code/prd/') || rel === '.cc-code/design.md') writeManifest(p.dir);
  };

  writeFile(p.dir, 'src/app.js', 'export const value = 2;\n');
  writeManifest(p.dir);
  assertKey('业务文件');
  restore('src/app.js');

  writeFile(p.dir, '.cc-code/prd/LG-登录.md', FILES['.cc-code/prd/LG-登录.md'].replace('进入首页', '进入工作台'));
  writeManifest(p.dir);
  assertKey('需求');
  restore('.cc-code/prd/LG-登录.md');

  writeFile(p.dir, '.cc-code/design.md', '# 视觉\n\n主色 #112233。\n');
  writeManifest(p.dir);
  assertKey('设计');
  restore('.cc-code/design.md');

  const standards = FILES['.cc-code/.runtime/standards.md'];
  writeFile(p.dir, '.cc-code/.runtime/standards.md', standards.replace('正文第一版', '正文第二版'));
  assertKey('标准');
  writeFile(p.dir, '.cc-code/.runtime/standards.md', standards);

  writeFile(p.dir, '.cc-code/test/check/LG/A-LG-1.mjs', 'process.exit(1);\n');
  assertKey('检测脚本');
  writeFile(p.dir, '.cc-code/test/check/LG/A-LG-1.mjs', FILES['.cc-code/test/check/LG/A-LG-1.mjs']);

  writeFile(p.dir, '.cc-code/test/check/LG/run.sh', '#!/usr/bin/env bash\nexit 1\n');
  assertKey('运行器');
  writeFile(p.dir, '.cc-code/test/check/LG/run.sh', FILES['.cc-code/test/check/LG/run.sh']);

  writeFile(p.dir, 'package-lock.json', '{"lockfileVersion":3,"changed":true}\n');
  writeManifest(p.dir);
  assertKey('依赖锁');
  restore('package-lock.json');

  writeFile(p.dir, '.cc-code/profile.json', '{"check":{"timeoutSeconds":30}}\n');
  assertKey('有效配置');
  fs.unlinkSync(path.join(p.dir, '.cc-code/profile.json'));

  assertKey('环境变量', { env: { ...process.env, CC_CHECK_TIMEOUT: '30' } });

  const nonce = standards.replaceAll('task-nonce-001', 'task-nonce-999').replace('digest=bbbb', 'digest=cccc');
  writeFile(p.dir, '.cc-code/.runtime/standards.md', nonce);
  const same = predict(p);
  assert.equal(same.code, 0, same.err);
  assert.equal(same.key, base.key);
  writeFile(p.dir, '.cc-code/.runtime/standards.md', standards);

  const after = predict(p);
  assert.equal(after.key, base.key);
});

test('漂移拦截：旧 key、过期 manifest、损坏缓存与不可靠环境均非零退出且不假命中', t => {
  const p = makeProject();
  t.after(() => fs.rmSync(p.dir, { recursive: true, force: true }));
  const key = predict(p).key;
  assert.equal(report(p, 'pass', key).json.predicted, false);

  writeFile(p.dir, 'src/app.js', 'export const secret = "TOPSECRET-VALUE";\nexport const value = 9;\n');
  const stale = predict(p);
  assert.notEqual(stale.code, 0);
  assert.equal(stale.out, '');

  writeManifest(p.dir);
  const changed = predict(p);
  assert.equal(changed.code, 0, changed.err);
  assert.notEqual(changed.key, key);
  const drift = report(p, 'pass', key);
  assert.notEqual(drift.code, 0);
  assert.equal(drift.out, '');
  assert.deepEqual(cacheKeys(p.dir), [key]);

  const badKey = report(p, 'pass', 'a'.repeat(64));
  assert.notEqual(badKey.code, 0);
  const badInput = report(p, 'fail', 'not-a-key');
  assert.notEqual(badInput.code, 0);
  assert.deepEqual(cacheKeys(p.dir), [key]);

  const rel = predict(p, { root: 'relative/root' });
  assert.notEqual(rel.code, 0);
  const missing = predict(p, { manifest: path.join(p.dir, 'nope.now') });
  assert.notEqual(missing.code, 0);

  writeFile(p.dir, '.cc-code/.runtime/check/bad.now', 'not-a-manifest-line\n');
  const badManifest = predict(p, { manifest: path.join(p.dir, '.cc-code/.runtime/check/bad.now') });
  assert.notEqual(badManifest.code, 0);

  const cacheFile = path.join(p.dir, CACHE_REL);
  const saved = fs.readFileSync(cacheFile, 'utf8');
  fs.writeFileSync(cacheFile, '{broken');
  assert.notEqual(predict(p).code, 0);
  assert.notEqual(report(p, 'pass', changed.key).code, 0);
  fs.writeFileSync(cacheFile, saved);

  writeFile(p.dir, '.cc-code/profile.json', '{broken');
  assert.notEqual(predict(p).code, 0);
  fs.unlinkSync(path.join(p.dir, '.cc-code/profile.json'));
  assert.equal(predict(p).key, changed.key);
});

test('容量：成功缓存原子写入且只保留最新 MAX_ENTRIES 项', t => {
  const p = makeProject();
  t.after(() => fs.rmSync(p.dir, { recursive: true, force: true }));
  const keys = [];
  for (let i = 0; i < MAX_ENTRIES + 3; i++) {
    writeFile(p.dir, 'src/app.js', `export const value = ${i};\n`);
    writeManifest(p.dir);
    const r = predict(p);
    assert.equal(r.code, 0, r.err);
    keys.push(r.key);
    const done = report(p, 'pass', r.key);
    assert.equal(done.code, 0, done.err);
    assert.equal(done.json.predicted, false);
  }
  const cached = cacheKeys(p.dir);
  assert.equal(cached.length, MAX_ENTRIES);
  assert.deepEqual(cached, keys.slice(-MAX_ENTRIES));
  const runtime = path.join(p.dir, '.cc-code/.runtime');
  const leftovers = fs.readdirSync(runtime).filter(n => n.startsWith('.evidence-') || n.endsWith('.tmp'));
  assert.deepEqual(leftovers, []);

  writeFile(p.dir, 'src/app.js', 'export const value = 0;\n');
  writeManifest(p.dir);
  const oldest = predict(p);
  assert.equal(oldest.key, keys[0]);
  const beforeRerun = cacheKeys(p.dir);
  const rerun = report(p, 'pass', keys[0]);
  assert.equal(rerun.code, 0, rerun.err);
  assert.equal(rerun.json.predicted, false);
  assert.equal(cacheKeys(p.dir).includes(keys[0]), true);
  assert.deepEqual(cacheKeys(p.dir), [...beforeRerun.slice(1), keys[0]]);
});
