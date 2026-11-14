import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const SCRIPT = path.resolve('scripts/tasks-plan.sh');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-tp-home-'));
const roots = [];
let passed = 0;
const check = (name, condition, detail = '') => {
  if (!condition) throw new Error(`FAIL ${name}${detail ? `\n${detail}` : ''}`);
  passed++;
  console.log(`PASS ${name}`);
};

const PRD = [
  '# prd', '', '## 一、模块清单',
  '| 模块码 | 模块 | 优先级 | 依赖模块 | 状态 |',
  '| :--- | :--- | :--- | :--- | :--- |',
  '| AA | 甲 | P0 | - | 待做 |',
  '| BB | 乙 | P0 | AA | 待做 |',
  '| CC | 丙 | P0 | BB | 待做 |',
  '| DD | 丁 | P0 | - | 待做 |',
  '',
].join('\n');

const projectText = (withShared) => [
  '# project', '', '## 六.1 模块归属 (Module Ownership)',
  '| 模块码 | 模块 | 只准写（目录/文件/glob） | 依赖模块 |',
  '| :--- | :--- | :--- | :--- |',
  ...(withShared ? ['| 公共 | 公共 | `src/shared/**` | - |'] : []),
  '| AA | 甲 | `src/aa/**` | - |',
  '| BB | 乙 | `src/bb/**` | AA |',
  '| CC | 丙 | `src/cc/**` | BB |',
  '| DD | 丁 | `src/dd/**` | - |',
  '',
].join('\n');

const DEFAULT_ROWS = [
  ['T-AA-1', 'F-1', 'AA', '做甲', 'A-AA-1', '待做'],
  ['T-BB-1', 'F-1', 'BB', '做乙', 'A-BB-1', '待做'],
  ['T-CC-1', 'F-1', 'CC', '做丙', 'A-CC-1', '待做'],
  ['T-DD-1', 'F-1', 'DD', '做丁', 'A-DD-1', '待做'],
];

const tasksText = (rows) => [
  '# tasks', '',
  '* **并发上限：** 3', '',
  '| 任务号 | 功能 | 模块 | 内容 | 覆盖断言 | 状态 |',
  '| :--- | :--- | :--- | :--- | :--- | :--- |',
  ...rows.map((r) => `| ${r.join(' | ')} |`),
  '',
].join('\n');

function makeProject({ layout = 'global', rows = DEFAULT_ROWS, shared = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-tp-'));
  roots.push(root);
  const dir = layout === 'global'
    ? path.join(root, '.cc-code', 'active', 'global')
    : path.join(root, '.cc-code', 'active');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prd.md'), PRD);
  fs.writeFileSync(path.join(dir, 'project.md'), projectText(shared));
  fs.writeFileSync(path.join(dir, 'tasks.md'), tasksText(rows));
  return { root, file: path.join(dir, 'tasks.md') };
}

const tp = (root, ...args) => spawnSync('bash', [SCRIPT, ...args], {
  cwd: root,
  encoding: 'utf8',
  env: { ...process.env, HOME: home, CC_CODE_HOME: '' },
});

const statuses = (file) => Object.fromEntries(
  fs.readFileSync(file, 'utf8').split('\n')
    .filter((l) => /^\| T-/.test(l))
    .map((l) => {
      const c = l.split('|').map((x) => x.trim());
      return [c[1], c[6]];
    }),
);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

{
  const { root, file } = makeProject();
  const plan = tp(root, 'plan', 'F-1');
  check('plan：目录化布局不带 --file 也能找到 global/tasks.md', plan.status === 0 && /PLAN=ok/.test(plan.stdout), plan.stdout + plan.stderr);
  check('plan 末行带 suspended 计数', /^PLAN=ok selector=F-1 modules=4 ready=2 concurrency=\d+ suspended=0$/m.test(plan.stdout), plan.stdout);

  const down = tp(root, 'downstream', 'AA');
  check('downstream：直接与间接下游都算，不含自己', down.status === 0
    && /^DOWNSTREAM BB$/m.test(down.stdout)
    && /^DOWNSTREAM CC$/m.test(down.stdout)
    && !/^DOWNSTREAM AA$/m.test(down.stdout)
    && /^DOWNSTREAM=ok from=AA count=2$/m.test(down.stdout), down.stdout);
  check('downstream：没有下游时 count=0', /^DOWNSTREAM=ok from=DD count=0$/m.test(tp(root, 'downstream', 'DD').stdout));
  check('downstream：多个入参取并集', /count=2$/m.test(tp(root, 'downstream', 'AA,DD').stdout));
  const unknown = tp(root, 'downstream', 'ZZ');
  check('downstream：未知模块报错退出 1', unknown.status === 1 && /ERROR 未知模块：ZZ/.test(unknown.stdout), unknown.stdout);
  check('downstream：缺参数退出 3', tp(root, 'downstream').status === 3);

  const original = fs.readFileSync(file, 'utf8');
  const hold = tp(root, 'hold', 'F-1', 'AA');
  check('hold：未决模块与它的下游一起挂起，无关模块不动', hold.status === 0
    && /^HELD AA \| TASKS T-AA-1$/m.test(hold.stdout)
    && /^HELD BB \| TASKS T-BB-1$/m.test(hold.stdout)
    && /^HELD CC \| TASKS T-CC-1$/m.test(hold.stdout)
    && !/^HELD DD/m.test(hold.stdout)
    && /^HOLD=ok selector=F-1 requested=1 held=3 released=0$/m.test(hold.stdout), hold.stdout);
  check('hold：只改状态列', same(statuses(file), { 'T-AA-1': '挂起', 'T-BB-1': '挂起', 'T-CC-1': '挂起', 'T-DD-1': '待做' }), JSON.stringify(statuses(file)));

  const afterHold = tp(root, 'plan', 'F-1');
  check('plan：挂起模块不算就绪并单独计数', /^MODULE AA \|.*STATUS 挂起$/m.test(afterHold.stdout)
    && /ready=1 concurrency=\d+ suspended=3$/m.test(afterHold.stdout), afterHold.stdout);

  const snapshot = fs.readFileSync(file, 'utf8');
  const again = tp(root, 'hold', 'F-1', 'AA');
  check('hold：重复执行幂等', /requested=1 held=0 released=0$/m.test(again.stdout) && fs.readFileSync(file, 'utf8') === snapshot, again.stdout);

  const switched = tp(root, 'hold', 'F-1', 'DD');
  check('hold：按入参重算，旧挂起集合外的解除、新集合内的挂起', /requested=1 held=1 released=3$/m.test(switched.stdout)
    && same(statuses(file), { 'T-AA-1': '待做', 'T-BB-1': '待做', 'T-CC-1': '待做', 'T-DD-1': '挂起' }), switched.stdout + JSON.stringify(statuses(file)));

  const cleared = tp(root, 'hold', 'F-1', '-');
  check('hold：入参为 - 等于全部解除，文件逐字节还原', /requested=0 held=0 released=1$/m.test(cleared.stdout) && fs.readFileSync(file, 'utf8') === original, cleared.stdout);

  tp(root, 'hold', 'F-1', 'AA');
  const released = tp(root, 'release', 'F-1');
  check('release：解除本选择器下全部挂起', released.status === 0 && /released=3$/m.test(released.stdout) && fs.readFileSync(file, 'utf8') === original, released.stdout);

  const bad = tp(root, 'hold', 'F-1', 'ZZ');
  check('hold：未知模块退出 1 且不写文件', bad.status === 1 && /ERROR 未知模块：ZZ/.test(bad.stdout) && fs.readFileSync(file, 'utf8') === original, bad.stdout);
  check('hold：缺入参退出 3', tp(root, 'hold', 'F-1').status === 3);
  check('release：缺选择器退出 3', tp(root, 'release').status === 3);

  const done = tp(root, 'done', 'T-AA-1');
  check('done：目录化布局同样可用', done.status === 0 && statuses(file)['T-AA-1'] === '完成', done.stdout + done.stderr);
}

{
  const rows = [
    ['T-AA-1', 'F-1', 'AA', '做甲', 'A-AA-1', '进行中'],
    ['T-BB-1', 'F-1', 'BB', '做乙', 'A-BB-1', '完成'],
    ['T-CC-1', 'F-1', 'CC', '做丙', 'A-CC-1', '待做'],
    ['T-DD-1', 'F-1', 'DD', '做丁', 'A-DD-1', '待做'],
  ];
  const { root, file } = makeProject({ rows });
  const r = tp(root, 'hold', 'F-1', 'AA');
  check('hold：进行中与完成的任务不动', r.status === 0
    && same(statuses(file), { 'T-AA-1': '进行中', 'T-BB-1': '完成', 'T-CC-1': '挂起', 'T-DD-1': '待做' })
    && /held=1 released=0$/m.test(r.stdout), r.stdout + JSON.stringify(statuses(file)));
}

{
  const rows = [...DEFAULT_ROWS, ['T-AA-2', 'F-2', 'AA', '做甲二', 'A-AA-2', '待做']];
  const { root, file } = makeProject({ rows });
  tp(root, 'hold', 'F-1', 'AA');
  check('hold：只动本选择器命中的行', statuses(file)['T-AA-2'] === '待做' && statuses(file)['T-AA-1'] === '挂起');
  tp(root, 'release', 'F-1');
  tp(root, 'hold', 'F-2', 'AA');
  check('hold：另一个功能的挂起不影响 F-1 的行', statuses(file)['T-AA-2'] === '挂起' && statuses(file)['T-BB-1'] === '待做');
}

{
  const rows = [...DEFAULT_ROWS, ['T-公共-1', 'F-1', '公共', '公共件', '—', '待做']];
  const { root, file } = makeProject({ rows, shared: true });
  const down = tp(root, 'downstream', '公共');
  check('downstream：公共的下游是其余全部模块', down.status === 0 && /count=4$/m.test(down.stdout), down.stdout + down.stderr);
  const hold = tp(root, 'hold', 'F-1', '公共');
  check('hold：公共未决则全部挂起', hold.status === 0 && Object.values(statuses(file)).every((s) => s === '挂起'), hold.stdout + hold.stderr + JSON.stringify(statuses(file)));
}

{
  const { root, file } = makeProject({ layout: 'flat' });
  const plan = tp(root, 'plan', 'F-1');
  check('plan：旧布局 active/tasks.md 仍可找到', plan.status === 0 && /PLAN=ok/.test(plan.stdout), plan.stdout + plan.stderr);
  tp(root, 'done', 'T-AA-1');
  const archive = tp(root, 'archive');
  const retired = path.join(root, '.cc-code', 'backup', 'retired', 'tasks.md');
  check('archive：旧布局归档到 backup/retired/tasks.md', /ARCHIVE=ok moved=1/.test(archive.stdout)
    && fs.existsSync(retired) && fs.readFileSync(retired, 'utf8').includes('T-AA-1')
    && !statuses(file)['T-AA-1'], archive.stdout + archive.stderr);
}

{
  const { root, file } = makeProject();
  tp(root, 'done', 'T-AA-1');
  const archive = tp(root, 'archive');
  const retired = path.join(root, '.cc-code', 'backup', 'retired', 'global', 'tasks.md');
  check('archive：目录化布局归档到 backup/retired/global/tasks.md', /ARCHIVE=ok moved=1/.test(archive.stdout)
    && fs.existsSync(retired) && fs.readFileSync(retired, 'utf8').includes('T-AA-1')
    && !statuses(file)['T-AA-1'], archive.stdout + archive.stderr);
}

for (const dir of [...roots, home]) fs.rmSync(dir, { recursive: true, force: true });
console.log(`RESULT pass=${passed} fail=0`);
