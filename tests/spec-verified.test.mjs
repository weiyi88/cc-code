import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { S, tempProject, node, bash, write, INDEX, MODULE, plan, seedPrd } from './helpers.mjs';

const run = (d, ...args) => node('spec.mjs', args, d);
const state = (d, ...args) => node('state.mjs', args, d);
const get = (d, file) => fs.readFileSync(path.join(d, '.cc-code/.runtime', file), 'utf8');
const code = `import { api, run, expect } from '../check-lib.mjs'
run(async () => {
  const r = await api('GET', '/')
  expect(r.body === '欢迎', '欢迎', r.body)
})
`;
const script = (d, n, text = code) => write(d, `.cc-code/test/check/LG/A-LG-${n}.mjs`, text);
function firstPlan(d) {
  return write(d, 'first.md', plan({ blocks: {
    'prd/_index.md': INDEX([['LG', '登录', '-', 'src/login/', '待开发']]),
    'prd/LG-登录.md': MODULE('LG', '登录').replace('期望1', '显示「欢迎」'),
  } }));
}
function breakArchive(d) {
  fs.rmSync(path.join(d, '.cc-code/plans'), { recursive: true, force: true });
  write(d, '.cc-code/plans', 'not a directory\n');
}
function restoreArchive(d) {
  fs.rmSync(path.join(d, '.cc-code/plans'), { force: true });
  fs.mkdirSync(path.join(d, '.cc-code/plans'), { recursive: true });
}
function approve(d) {
  const f = firstPlan(d);
  assert.equal(state(d, 'start', 'plan-feature').code, 0);
  const r = state(d, 'submit', f);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^SUBMIT=ok EXEC=\S+ ARCHIVE=\S+$/m);
  assert.match(r.out, /^EXEC=ok mode=feature$/m);
  assert.match(r.out, /^ARGS=\{.*\}$/m);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')), true, r.out);
}
function interrupted() {
  const d = tempProject();
  const f = firstPlan(d);
  assert.equal(state(d, 'start', 'plan-feature').code, 0);
  breakArchive(d);
  const r = state(d, 'submit', f);
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.out, /写入.*失败|无法写入|应用.*失败|APPLY=fail/);
  const s = JSON.parse(get(d, 'state.json'));
  assert.equal(s.stage, 'standards');
  assert.equal(s.approvalMode, 'single-v1');
  assert.equal(s.exec, '');
  assert.equal(s.plan, '');
  assert.notEqual(s.pendingApplied, true);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')), false);
  const standardsPath = path.join(d, '.cc-code/.runtime/standards.md');
  const standards = fs.readFileSync(standardsPath, 'utf8');
  assert.match(standards, /^# 检测标准\n/);
  return { d, f, standardsPath, standards };
}

test('单次需求确认与内部核定：确认前不得应用或预检，核定中断不能绕过，篡改标准拒绝续核，续核后应用并拒绝重提标准', () => {
  const d = tempProject();
  const f = firstPlan(d);
  assert.equal(state(d, 'start', 'plan-feature').code, 0);
  for (const args of [['apply-plan', '.cc-code/.runtime/pending-plan.md'], ['exec-args'], ['preflight']]) {
    const r = run(d, ...args);
    assert.notEqual(r.code, 0, r.out);
  }
  assert.ok(!fs.existsSync(path.join(d, '.cc-code/prd/_index.md')));
  assert.ok(!fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')));

  breakArchive(d);
  const piece = state(d, 'submit', f);
  assert.notEqual(piece.code, 0, piece.out);
  assert.match(piece.out, /写入.*失败|无法写入|应用.*失败|APPLY=fail/);
  let s = JSON.parse(get(d, 'state.json'));
  assert.equal(s.stage, 'standards');
  assert.equal(s.approvalMode, 'single-v1');
  assert.equal(s.exec, '');
  assert.equal(s.plan, '');
  assert.notEqual(s.pendingApplied, true);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')), false);
  const standardsPath = path.join(d, '.cc-code/.runtime/standards.md');
  const standards = fs.readFileSync(standardsPath, 'utf8');
  assert.match(standards, /^# 检测标准\n/);

  const pendingRel = '.cc-code/.runtime/pending-plan.md';
  for (const args of [['apply-plan', pendingRel], ['exec-args'], ['preflight']]) {
    const r = run(d, ...args);
    assert.notEqual(r.code, 0, r.out);
  }
  const noFlag = node('spec.mjs', ['apply-plan', pendingRel], d, standards);
  assert.notEqual(noFlag.code, 0, noFlag.out);
  for (const flag of ['--verified-standards', '--confirmed-standards']) {
    for (const stdin of ['', `${standards}\n篡改\n`]) {
      const r = node('spec.mjs', ['apply-plan', pendingRel, flag], d, stdin);
      assert.notEqual(r.code, 0, r.out);
    }
  }

  fs.appendFileSync(standardsPath, '\n篡改\n');
  restoreArchive(d);
  const tampered = state(d, 'resume');
  assert.notEqual(tampered.code, 0, tampered.out);
  assert.match(tampered.out, /改动|篡改|漂移|不一致|核对|校验|改写|变更|哈希|hash/i);
  assert.equal(JSON.parse(get(d, 'state.json')).stage, 'standards');
  assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')), false);

  fs.writeFileSync(standardsPath, standards);
  const resumed = state(d, 'resume');
  assert.equal(resumed.code, 0, resumed.out);
  s = JSON.parse(get(d, 'state.json'));
  assert.equal(s.approvalMode, 'single-v1');
  assert.ok(['executing', 'checking'].includes(s.stage));
  assert.equal(s.pendingApplied, true);
  assert.ok(s.plan && fs.existsSync(path.join(d, s.plan)));
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/approved.json')));
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')));
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/_index.md')));
  const again = state(d, 'submit', '.cc-code/.runtime/standards.md');
  assert.notEqual(again.code, 0, again.out);
  assert.match(again.out, /refused|fail|拒绝|只有|不能/i);
});

test('核定中断只续核同一冻结稿与单次授权任务，篡改草案或旧授权拒绝续核', () => {
  {
    const { d } = interrupted();
    const pendingPath = path.join(d, '.cc-code/.runtime/pending-plan.md');
    const pendingText = fs.readFileSync(pendingPath, 'utf8');
    write(d, '.cc-code/.runtime/pending-plan.md', `${pendingText}\n被篡改\n`);
    restoreArchive(d);
    const r = state(d, 'resume');
    assert.notEqual(r.code, 0, r.out);
    assert.match(r.out, /改动|篡改|不一致|核对|校验|改写|变更|哈希|hash/i);
    assert.equal(JSON.parse(get(d, 'state.json')).stage, 'standards');
    assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')), false);
  }
  {
    const { d } = interrupted();
    restoreArchive(d);
    const sf = path.join(d, '.cc-code/.runtime/state.json');
    const legacy = JSON.parse(fs.readFileSync(sf, 'utf8'));
    delete legacy.approvalMode;
    write(d, '.cc-code/.runtime/state.json', JSON.stringify(legacy, null, 2));
    const r = state(d, 'resume');
    assert.notEqual(r.code, 0, r.out);
    assert.match(r.out, /拒绝|旧|3\.0|授权|版本|核定|不支持|必须/i);
    assert.equal(JSON.parse(get(d, 'state.json')).stage, 'standards');
    assert.equal(fs.existsSync(path.join(d, '.cc-code/.runtime/build-args.json')), false);
  }
});

test('预检复核已存在脚本，汇总语法、记号和空脚本；不会执行测试', () => {
  const d = tempProject();
  script(d, 1, code.replaceAll('欢迎', '错误'));
  script(d, 2, '// nothing\n');
  approve(d);
  const r = run(d, 'preflight');
  assert.equal(r.code, 1);
  assert.match(r.out, /PREFLIGHT=fail/);
  assert.match(r.out, /WEAK A-LG-1.*欢迎/);
  assert.match(r.out, /EMPTY A-LG-2/);
  script(d, 1);
  script(d, 2, `${code} }`);
  assert.match(run(d, 'preflight').out, /SYNTAX A-LG-2/);
  script(d, 2, 'console.log(1)');
  assert.match(run(d, 'preflight').out, /WEAK A-LG-2/);
  script(d, 2);
  assert.match(run(d, 'preflight').out, /^PREFLIGHT=ok$/m);
  write(d, '.cc-code/prd/LG-登录.md', MODULE('LG', '登录'));
  assert.match(run(d, 'preflight').out, /^PREFLIGHT=fail/m);
  assert.match(run(d, 'exec-entry', 'agent-feature').out, /EXEC=refused/);
});

test('任务单不能跨任务使用，也不能自行扩大可写路径', () => {
  const d = tempProject();
  approve(d);
  const a = JSON.parse(get(d, 'build-args.json'));
  a.modules[0].write.push('src/');
  write(d, '.cc-code/.runtime/build-args.json', JSON.stringify(a));
  assert.match(run(d, 'task', 'dev', 'LG').out, /TASK=missing/);
  assert.match(run(d, 'preflight').out, /PREFLIGHT=fail/);
});

test('实际范围以批准时工作区为基线，原有脏文件不误拦，越界修改阻断推进', () => {
  const d = tempProject();
  write(d, 'other/old.ts', 'kept');
  approve(d);
  script(d, 1); script(d, 2);
  assert.match(run(d, 'preflight').out, /^PREFLIGHT=ok$/m);
  write(d, 'src/login/new.ts', 'ok');
  assert.match(run(d, 'verify-scope').out, /^SCOPE=ok/m);
  write(d, 'other/old.ts', 'not kept');
  assert.match(run(d, 'gate-start', '--advance').out, /STATE=fail.*other\/old.ts/);
  assert.equal(JSON.parse(get(d, 'state.json')).stage, 'executing');
});

function ready() {
  const d = tempProject();
  approve(d);
  script(d, 1); script(d, 2);
  assert.match(run(d, 'preflight').out, /^PREFLIGHT=ok$/m);
  return d;
}

test('并行交接：只重派内容变化的模块，保留完整回归，独立清单不改门禁文件', async () => {
  for (const git of [true, false]) {
    const d = tempProject({ git });
    const f = write(d, 'first.md', plan({ blocks: {
      'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录'),
    } }));
    for (const a of [['start', 'plan-feature'], ['submit', f]]) {
      const r = state(d, ...a);
      assert.equal(r.code, 0, r.out);
    }
    const { taskId } = JSON.parse(get(d, 'state.json'));
    const mods = ['COM', 'LG'];
    for (const m of mods) for (const i of [1, 2]) write(d, `.cc-code/test/check/${m}/A-${m}-${i}.mjs`, code);
    const pf = run(d, 'preflight');
    assert.equal(pf.code, 0, pf.out);
    const before = get(d, 'check/manifest.now');
    write(d, 'src/styles/main.css', 'body {}');
    write(d, 'src/login/app.js', 'v1');
    await Promise.all(mods.map(async m => {
      const { stdout } = await promisify(execFile)(process.execPath, [S('spec.mjs'), 'checkpoint', taskId, m], { cwd: d });
      assert.equal(stdout.trim(), `CHECKPOINT=ok ${m}`);
    }));
    assert.equal(get(d, 'check/manifest.now'), before);
    assert.ok(!fs.readdirSync(path.join(d, '.cc-code/.runtime/check')).some(f => f.startsWith('progress.')));
    const resume = () => JSON.parse(run(d, 'exec-args').out).modules.map(m => m.code);
    assert.deepEqual(resume(), []);
    write(d, 'src/login/app.js', 'v2');
    assert.deepEqual(resume(), ['LG']);
    assert.deepEqual(get(d, 'check/assertions.list').trim().split('\n'), ['A-COM-1', 'A-COM-2', 'A-LG-1', 'A-LG-2']);
    assert.match(run(d, 'regress').out, /MODULES=COM,LG/);
    write(d, 'other/file.ts', 'outside');
    assert.match(run(d, 'checkpoint', taskId, 'LG').out, /超出批准范围/);
  }
});

test('中断恢复：预检通过的 STALE 脚本在登记前不重复派写，脚本漂移后重新派写', () => {
  const d = tempProject();
  seedPrd(d, { '_index.md': INDEX([['LG', '登录', '-', 'src/login/', '已完成']]), 'LG-登录.md': MODULE('LG', '登录') });
  script(d, 1, code.replaceAll('欢迎', '旧值'));
  assert.equal(bash('check-scope.sh', ['covers-write', 'LG', 'A-LG-1', '.cc-code/test/check/LG/A-LG-1.mjs'], d).code, 0);
  approve(d);
  const work = () => JSON.parse(run(d, 'exec-args').out).scriptWork.flatMap(w => w.ids);
  script(d, 2);
  assert.deepEqual(work(), ['A-LG-1']);
  assert.match(run(d, 'preflight').out, /STALE A-LG-1/);
  script(d, 1);
  assert.match(run(d, 'preflight').out, /PREFLIGHT=ok/);
  assert.deepEqual(work(), []);
  script(d, 1, code + '\n');
  assert.deepEqual(work(), ['A-LG-1']);
});

test('开发中断：同任务只续派未交接模块；变更与损坏使交接失效，验收仍需全跑', () => {
  const d = tempProject();
  approve(d);
  const { taskId } = JSON.parse(get(d, 'state.json'));
  const checkpoint = (id = taskId, mod = 'LG') => run(d, 'checkpoint', id, mod);
  const resume = () => JSON.parse(run(d, 'exec-args').out);
  assert.notEqual(checkpoint().code, 0);
  assert.notEqual(run(d, 'exec-args', '--scripts-only').code, 0);
  script(d, 1); script(d, 2);
  assert.equal(run(d, 'preflight').code, 0);
  write(d, 'src/login/app.js', 'v1');
  assert.notEqual(checkpoint('old').code, 0);
  assert.notEqual(checkpoint(taskId, 'ZZ').code, 0);
  assert.equal(checkpoint().code, 0);
  const args = resume();
  assert.equal(args.taskId, taskId);
  assert.deepEqual(args.modules, []);
  assert.equal(JSON.parse(get(d, 'state.json')).stage, 'executing');
  assert.match(get(d, 'check/assertions.list'), /A-LG-1\nA-LG-2/);
  assert.equal(run(d, 'gate-proof', 'delivery').code, 1);
  write(d, 'src/login/app.js', 'v2');
  assert.deepEqual(resume().modules.map(m => m.code), ['LG']);
  assert.equal(checkpoint().code, 0);
  write(d, '.cc-code/.runtime/checkpoint-LG.json', '{');
  assert.equal(resume().modules.length, 1);
  assert.equal(checkpoint().code, 0);
  script(d, 1, `${code}\n`);
  assert.equal(resume().modules.length, 1);
  assert.notEqual(checkpoint().code, 0);
});

test('预检后换脚本不能领开发任务，重新核验后才可继续', () => {
  const d = ready();
  script(d, 1, `${code}\n`);
  assert.match(run(d, 'task', 'dev', 'LG').out, /预检/);
  assert.notEqual(run(d, 'verify-scope').code, 0);
  assert.equal(run(d, 'preflight').code, 0);
  assert.equal(run(d, 'task', 'dev', 'LG').code, 0);
});

test('预检交人报告只取本任务的轮数、锁定和结果，不能继承其他任务的通过证据', () => {
  const d = tempProject();
  approve(d);
  const { taskId, plan } = JSON.parse(get(d, 'state.json'));
  write(d, '.cc-code/.runtime/gate.json', JSON.stringify({ taskId: 'previous', plan, result: 'pass', total: 8, passed: 8, failureRound: 2 }));
  const result = bash('check-scope.sh', ['finish', 'fail', '--note', 'HUMAN_REQUIRED 测试预检未通过'], d);
  assert.equal(result.code, 0, result.out);
  const j = JSON.parse(get(d, 'report.json'));
  assert.equal(j.taskId, taskId);
  assert.equal(j.total, 0);
  assert.equal(j.passed, 0);
  assert.equal(j.failureRound, 0);
  assert.equal(j.humanRequired, true);
  const report = run(d, 'report-text').out;
  assert.match(report, /未实测/);
  assert.doesNotMatch(report, /继续修用/);
});

test('同一项目再次批准后，上一任务的参数连同摘要重放仍拒绝', () => {
  const d = ready();
  const old = ['build-args.json', 'build-args.json.sha256'].map(file => [file, get(d, file)]);
  assert.equal(state(d, 'reset').code, 0);
  approve(d);
  assert.notEqual(JSON.parse(old[0][1]).taskId, JSON.parse(get(d, 'state.json')).taskId);
  for (const [file, body] of old) write(d, `.cc-code/.runtime/${file}`, body);
  assert.match(run(d, 'preflight').out, /任务单过期/);
  assert.match(run(d, 'task', 'script', 'LG', '1').out, /TASK=missing/);
});

test('再次预检不通过时旧证明失效；批准路径被扩大也不能重新签发', () => {
  const d = ready();
  script(d, 2, '');
  assert.equal(run(d, 'preflight').code, 1);
  assert.match(run(d, 'task', 'dev', 'LG').out, /TASK=missing/);
  const contract = JSON.parse(get(d, 'approved.json'));
  contract.write.push('other/');
  write(d, '.cc-code/.runtime/approved.json', JSON.stringify(contract));
  assert.match(run(d, 'exec-args').out, /^已批准的执行范围缺失或发生漂移\n$/);
});

test('受管任务挂起后可以续验；状态更新不能夹带需求变动', () => {
  const d = ready();
  const out = run(d, 'gate-start', '--advance', '--suspend', 'LG').out;
  assert.match(out, /SUSPEND=LG/);
  assert.match(out, /STATE=checking/);
  assert.match(run(d, 'exec-entry', 'check-fix').out, /EXEC=ok/);
  write(d, '.cc-code/prd/LG-登录.md', MODULE('LG', '登录'));
  assert.match(run(d, 'set-status', 'LG', '已完成').out, /漂移/);
  assert.match(run(d, 'exec-entry', 'check-fix').out, /EXEC=refused/);
});

test('修复时越界的任务即使有已通过的门禁记录也不能收尾', () => {
  const d = ready();
  assert.equal(state(d, 'advance', 'checking').code, 0);
  const { plan, taskId } = JSON.parse(get(d, 'state.json'));
  write(d, '.cc-code/.runtime/gate.json', JSON.stringify({ plan, taskId, result: 'pass', redgreen: { status: 'ok' } }));
  write(d, 'other/escape.ts', 'outside');
  const r = bash('check-scope.sh', ['finish', 'pass'], d);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /FINISH=error .*超出批准范围.*other\/escape.ts/);
  assert.equal(JSON.parse(get(d, 'state.json')).stage, 'checking');
});

test('第 3 轮已记账而收尾中断，换入口或改为普通阻塞都不能继续或重开', () => {
  const d = ready();
  assert.equal(state(d, 'advance', 'checking').code, 0);
  const { taskId } = JSON.parse(get(d, 'state.json'));
  write(d, '.cc-code/.runtime/gate-failures.json', JSON.stringify({ version: 1, tasks: {
    [`task:${taskId}`]: { taskId, failureRound: 3, max: 3, humanRequired: false }
  } }));
  assert.match(run(d, 'exec-entry', 'check-fix').out, /EXEC=refused.*HUMAN_REQUIRED/);
  assert.notEqual(run(d, 'task', 'dev', 'LG').code, 0);
  assert.notEqual(run(d, 'preflight').code, 0);
  assert.notEqual(state(d, 'advance', 'done').code, 0);
  assert.equal(state(d, 'advance', 'blocked', '--note', '普通错误').code, 0);
  assert.equal(JSON.parse(get(d, 'state.json')).humanRequired, true);
  assert.notEqual(state(d, 'start', 'plan-feature').code, 0);
});

test('账本损坏不按零次处理，已有门禁记录也不可交付', () => {
  const d = ready();
  assert.equal(state(d, 'advance', 'checking').code, 0);
  const { plan, taskId } = JSON.parse(get(d, 'state.json'));
  write(d, '.cc-code/.runtime/gate.json', JSON.stringify({ plan, taskId, result: 'pass', redgreen: { status: 'ok' } }));
  write(d, '.cc-code/.runtime/gate-failures.json', '{');
  assert.notEqual(run(d, 'preflight').code, 0);
  assert.match(bash('check-scope.sh', ['gate'], d).out, /HUMAN_REQUIRED/);
  assert.notEqual(bash('check-scope.sh', ['finish', 'pass'], d).code, 0);
  assert.equal(JSON.parse(get(d, 'state.json')).stage, 'checking');
});

test('审批后不能通过改写旧版基线取消先红后绿', () => {
  const d = ready();
  write(d, '.cc-code/.runtime/base.json', JSON.stringify({ commit: null, asserts: [] }));
  assert.match(run(d, 'verify-scope').out, /漂移/);
  assert.notEqual(run(d, 'preflight').code, 0);
});

test('回归按依赖反向传递，过滤无关模块；依赖缺失退回全量', () => {
  const d = tempProject();
  const rows = [['AA', '基础', '-', 'src/a/', '已完成'], ['BB', '中间', 'AA', 'src/b/', '已完成'], ['CC', '上层', 'BB', 'src/c/', '已完成'], ['DD', '其他', '-', 'src/d/', '已完成']];
  seedPrd(d, { '_index.md': INDEX(rows), ...Object.fromEntries(rows.map(([c, name]) => [`${c}-${name}.md`, MODULE(c, name)])) });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: d });
  git('add', '-A'); git('commit', '-qm', 'seed'); git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  write(d, 'src/a/index.ts', 'ok');
  assert.equal(run(d, 'regress').out, 'MODULES=AA,BB,CC\nESCALATE=no\nSUSPENDED=\n');
  rows[2][2] = 'ZZ';
  write(d, '.cc-code/prd/_index.md', INDEX(rows));
  assert.equal(run(d, 'regress').out, 'MODULES=AA,BB,CC,DD\nESCALATE=yes\nSUSPENDED=\n');
});
