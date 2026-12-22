import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, seedPrd, node, write, MODULE } from './helpers.mjs';
import { compare, normTokens } from '../bench/compare.mjs';

const LG = MODULE('LG', '登录', [['正常'], ['出错']]);

test('draft --print：写草稿并把受影响文件的当前全文打出来，不用再 Read', () => {
  const d = tempProject();
  seedPrd(d);
  const r = node('spec.mjs', ['draft', 'plan-feature', 'LG', '--out', '.cc-code/.runtime/plan-feature.md', '--print'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^DRAFT=\.cc-code\/\.runtime\/plan-feature\.md 模块 LG/);
  assert.match(r.out, /===== prd\/_index\.md（当前全文）=====[\s\S]*\| LG \| 登录 \| COM \| src\/login\/ \| 待开发 \|/);
  assert.match(r.out, /===== prd\/LG-登录\.md（当前全文）=====[\s\S]*\| A-LG-2 \| 出错 \|/);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/plan-feature.md')));
});

const PATCH = (old, neu, extra = '') => `# 确认包：登录加记住我
执行：agent-feature
前端改动：无

## 一、逻辑图

\`\`\`
登录 → 勾选记住我 → 7 天免登
\`\`\`

## 三、待确认

| 我替你定了 | 依据 | 想改就说 |
| --- | --- | --- |
| 7 天 | 常见 | 改天数 |

<!-- cc-code:edit prd/LG-登录.md -->
<<<<<<< 原文
${old}
=======
${neu}
>>>>>>> 改后
<!-- cc-code:end -->
${extra}`;

test('assemble：按补丁拼装确认包，写对比表与执行预估并自查通过', () => {
  const d = tempProject();
  seedPrd(d);
  const line = '| A-LG-2 | 出错 | 前置2 | 操作2 | 期望2 |';
  write(d, '.cc-code/.runtime/patch.md', PATCH(line, `${line}\n| A-LG-3 | 正常 | 已登录 | 勾选记住我后重开 | 仍为「已登录」 |`));
  const r = node('spec.mjs', ['assemble', 'plan-feature', 'LG', '--patch', '.cc-code/.runtime/patch.md', '--out', '.cc-code/.runtime/plan-feature.md'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^ASSEMBLE=ok/m);
  assert.match(r.out, /新增 A-LG-3/);
  assert.match(r.out, /SUMMARY=written\nPLAN=ok/);
  const t = fs.readFileSync(path.join(d, '.cc-code/.runtime/plan-feature.md'), 'utf8');
  assert.match(t, /^# 确认包：登录加记住我$/m);
  assert.match(t, /登录 → 勾选记住我/);
  assert.match(t, /\| 7 天 \| 常见 \| 改天数 \|/);
  assert.match(t, /<!-- cc-code:summary -->/);
  assert.match(t, /\| LG \| 登录 \| COM \| src\/login\/ \| 待开发 \|/);
});

test('assemble：原文找不到 / 不唯一 / 文件不在草稿里 → 一次列全，不写计划文件', () => {
  const d = tempProject();
  seedPrd(d);
  const extra = `
<!-- cc-code:edit prd/ZZ-不存在.md -->
<<<<<<< 原文
x
=======
y
>>>>>>> 改后
<!-- cc-code:end -->
<!-- cc-code:edit prd/LG-登录.md -->
<<<<<<< 原文
|
=======
z
>>>>>>> 改后
<!-- cc-code:end -->`;
  write(d, '.cc-code/.runtime/patch.md', PATCH('| A-LG-9 | 不存在 |', 'x', extra));
  const r = node('spec.mjs', ['assemble', 'plan-feature', 'LG', '--patch', '.cc-code/.runtime/patch.md', '--out', '.cc-code/.runtime/plan-feature.md'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /^ASSEMBLE=fail/m);
  assert.match(r.out, /原文段找不到/);
  assert.match(r.out, /prd\/ZZ-不存在\.md 不是已有文件/);
  assert.match(r.out, /出现了 \d+ 次/);
  assert.ok(!fs.existsSync(path.join(d, '.cc-code/.runtime/plan-feature.md')));
});

test('assemble：新模块用 file 整块写，模块表行用 edit 加；plan-debug 带修复方案', () => {
  const d = tempProject();
  seedPrd(d);
  const row = '| LG | 登录 | COM | src/login/ | 待开发 |';
  const patch = `# 确认包：修登录
执行：check-fix
前端改动：无

## 一、逻辑图

\`\`\`
A → B
\`\`\`

## 修复方案

| 项 | 内容 |
| --- | --- |
| 问题在哪 | src/login/a.js:3 |

<!-- cc-code:edit prd/_index.md -->
<<<<<<< 原文
${row}
=======
${row}
| SE | 搜索 | COM | src/search/ | 待开发 |
>>>>>>> 改后
<!-- cc-code:end -->

<!-- cc-code:file prd/SE-搜索.md -->
${MODULE('SE', '搜索')}
<!-- cc-code:end -->
`;
  write(d, '.cc-code/.runtime/patch.md', patch);
  const r = node('spec.mjs', ['assemble', 'plan-debug', 'LG', '--patch', '.cc-code/.runtime/patch.md', '--out', 'p.md'], d);
  assert.equal(r.code, 0, r.out);
  const t = fs.readFileSync(path.join(d, 'p.md'), 'utf8');
  assert.match(t, /## 修复方案\n\n\| 项 \| 内容 \|[\s\S]*src\/login\/a\.js:3/);
  assert.match(t, /<!-- cc-code:file prd\/SE-搜索\.md -->/);
  assert.match(r.out, /PLAN=ok/);
});

test('summary 不通过时把 check-plan 的问题一并列出（一次改完）', () => {
  const d = tempProject();
  seedPrd(d);
  const bad = `# 确认包\n\n链路：plan-feature\n执行：agent-mvp\n前端改动：无\n\n## 四、需求明细\n\n<!-- cc-code:file prd/LG-登录.md -->\n${MODULE('LG', '登录', [['出错']])}\n<!-- cc-code:end -->\n`;
  write(d, 'bad.md', bad);
  const r = node('spec.mjs', ['summary', 'bad.md', '--write'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /^SUMMARY=fail/m);
  assert.match(r.out, /缺少「正常」场景/);
  assert.match(r.out, /「执行：」应为/);
  assert.match(r.out, /逻辑图/);
  assert.match(r.out, /全部问题，一次改完/);
  assert.ok(!r.out.includes('修改对比表'), '修改对比表由 summary 自己写，不该报缺');
});

test('lint-scripts 给断言号只查这几条；未知断言号退出码 1', () => {
  const d = tempProject();
  seedPrd(d);
  write(d, '.cc-code/prd/LG-登录.md', LG.replace('期望1', '返回「欢迎」'));
  write(d, '.cc-code/test/check/LG/A-LG-1.mjs', "run(async () => { expect(t === '欢迎') })\n");
  let r = node('spec.mjs', ['lint-scripts', 'A-LG-1'], d);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out.trim(), 'LINT=ok');
  r = node('spec.mjs', ['lint-scripts', 'A-LG-2'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /^MISSING A-LG-2$/m);
  assert.ok(!/A-COM/.test(r.out));
  r = node('spec.mjs', ['lint-scripts', 'A-LG-99'], d);
  assert.equal(r.code, 1);
  assert.match(r.out, /没有这些断言：A-LG-99/);
});

test('task script：列出每条断言必须原样出现的记号，并说明后缀接在后面', () => {
  const d = tempProject();
  write(d, '.cc-code/.runtime/build-args.json', JSON.stringify({
    projectRoot: '/p', assertsPerTask: 4,
    scriptWork: [{ code: 'TD', part: 1, asserts: [{ id: 'A-TD-1', kind: 'NEW', scene: '正常', pre: '无', op: '在 todo-input 填「U-Milk」', expect: '返回 201，列表含「U-Milk」' }], pages: [{ code: 'P-TD-1', name: '列表', elements: [{ name: '输入', testid: 'todo-input' }] }], apis: [] }],
  }));
  const r = node('spec.mjs', ['task', 'script', 'TD', '1'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /## 必须原样出现的记号/);
  assert.match(r.out, /\| A-TD-1 \| todo-input、U-Milk、201 \|/);
  assert.match(r.out, /U-Milk-\$\{sfx\}/);
});

test('report-text：按 report.json 与项目命令排出四段报告，第二段留 %%EXTRA%%', () => {
  const d = tempProject();
  seedPrd(d);
  write(d, '.cc-code/prd/_index.md', fs.readFileSync(path.join(d, '.cc-code/prd/_index.md'), 'utf8').replace('| 地址 | http://localhost:3000 |', '| 启动 | npm start |\n| 地址 | http://localhost:3000 |'));
  const files = Array.from({ length: 12 }, (_, i) => `src/a/f${i}.js`).concat(['.cc-code/prd/LG-登录.md']);
  write(d, '.cc-code/.runtime/report.json', JSON.stringify({ result: 'fail', chain: 'plan-feature', scope: '加记住我', note: '修复轮数用完仍有失败：A-LG-2', total: 5, passed: 4, failed: ['A-LG-2'], flaky: [], redgreen: { status: 'skip', red: [], green: [] }, fixRound: 3, changedFiles: files }));
  const r = node('spec.mjs', ['report-text'], d);
  assert.equal(r.code, 0);
  assert.match(r.out, /^## 一、结果：没通过/);
  assert.match(r.out, /\| 断言 \| 通过 4 \/ 共 5 \|/);
  assert.match(r.out, /\| 先红后绿 \| 跳过（检测没全过） \|/);
  assert.match(r.out, /\| 改动文件 \| 12 个：`src\/a\/` 12；另有需求与检测脚本 1 个/);
  assert.match(r.out, /- 修不好的断言：A-LG-2\n%%EXTRA%%/);
  assert.match(r.out, /- 启动：`npm start`，打开 http:\/\/localhost:3000/);
  assert.match(r.out, /plan-debug/);
  fs.rmSync(path.join(d, '.cc-code/.runtime/report.json'));
  assert.match(node('spec.mjs', ['report-text'], d).out, /^REPORT=missing/);
});

test('gate-start：挂起、推进阶段、回归范围、一行模块 JSON、gate prepare 一次跑完', () => {
  const d = tempProject();
  seedPrd(d);
  write(d, '.cc-code/.runtime/state.json', JSON.stringify({ chain: 'plan-feature', stage: 'executing', exec: 'agent-feature', plan: '.cc-code/plans/x.md' }));
  const r = node('spec.mjs', ['gate-start', '--advance', '--suspend', 'LG'], d);
  assert.equal(r.code, 0, r.out);
  const lines = r.out.trim().split('\n');
  assert.equal(lines[0], 'SUSPEND=LG');
  assert.equal(lines[1], 'STATE=checking');
  assert.ok(lines.some(l => /^MODULES=/.test(l)));
  assert.ok(lines.some(l => /^SUSPENDED=.*LG/.test(l)));
  const mj = lines.find(l => l.startsWith('MODULES_JSON='));
  assert.ok(Array.isArray(JSON.parse(mj.slice(13))));
  assert.ok(lines.some(l => /^GATE=/.test(l)), r.out);
  assert.match(fs.readFileSync(path.join(d, '.cc-code/prd/_index.md'), 'utf8'), /\| LG \| 登录 \| COM \| src\/login\/ \| 挂起 \|/);
});

const RUN = (id, run, o = {}) => ({
  scenario: { id, run }, main: { turns: o.turns ?? 10, tokens: o.tokens ?? 1e6, mcp: o.mcp ?? ['a', 'b'], plan: { turns: o.plan ?? 3 }, exec: { turns: o.exec ?? 4 } },
  time: { execSeconds: o.sec ?? 100 }, subagents: { byType: { 'cc-code:runner': { count: o.runner ?? 3 } } },
  outcome: { report: { scriptRound: o.sr ?? 0 } }, verdict: { Q1: { result: o.q1 ?? 'pass' } }, expect: { allOk: true },
});

test('compare：MCP 归一后按目标判定；质量项一票否决', () => {
  assert.equal(normTokens(RUN('S2', 1, { mcp: ['a'], turns: 10, tokens: 1000 }), { b: 50 }, ['a', 'b']), 1500);
  const dir = fs.mkdtempSync(path.join(fs.realpathSync('/tmp'), 'cmp-'));
  const base = path.join(dir, 'base');
  const now = path.join(dir, 'now');
  fs.mkdirSync(base);
  fs.mkdirSync(now);
  fs.writeFileSync(path.join(base, '20260101-000000-S2-1.json'), JSON.stringify(RUN('S2', 1, { tokens: 2e6, plan: 6, exec: 5, runner: 7, sec: 400, sr: 1 })));
  fs.writeFileSync(path.join(base, 'mcp.json'), '{}');
  fs.writeFileSync(path.join(now, '20260102-000000-S2-1.json'), JSON.stringify(RUN('S2', 1, { tokens: 1.2e6, sec: 250 })));
  const targets = path.join(dir, 't.json');
  fs.writeFileSync(targets, JSON.stringify({ base, mcpCost: {}, quality: { verdicts: ['Q1'], expectAllOk: true }, scenarios: { S2: { planTurnsMax: 3, execTurnsMax: 4, scriptRoundMax: 0, runnerDrop: 2, tokensRatioMax: 0.75, execSecondsRatioMax: 0.75 } } }));
  let r = compare(now, { targets });
  assert.equal(r.ok, true, JSON.stringify(r.rows));
  fs.writeFileSync(path.join(now, '20260102-000000-S2-1.json'), JSON.stringify(RUN('S2', 1, { tokens: 1.2e6, sec: 250, q1: 'fail' })));
  r = compare(now, { targets });
  assert.equal(r.ok, false);
  assert.ok(r.rows.some(x => /Q1/.test(x.item) && !x.ok));
});

test('assemble：可 edit design.md 与没列出的已有模块；自动把这些模块与「公共」改为待开发', () => {
  const d = tempProject();
  seedPrd(d);
  write(d, '.cc-code/design.md', '# 设计规格\n\n## 二、色彩\n\n| 令牌 | 亮色 | 用在哪 |\n| --- | --- | --- |\n| primary | #2563EB | 按钮 |\n| primary-foreground | #FFFFFF | 按钮字 |\n');
  const idx = fs.readFileSync(path.join(d, '.cc-code/prd/_index.md'), 'utf8').replace(/待开发/g, '已完成');
  write(d, '.cc-code/prd/_index.md', idx);
  const patch = `# 确认包：换主色
执行：agent-uiux
前端改动：有

## 一、逻辑图

\`\`\`
主色 蓝 → 绿
\`\`\`

## 二、原型图

\`\`\`
改前 [ 登录 ] 蓝底白字
改后 [ 登录 ] 绿底白字
\`\`\`

<!-- cc-code:edit design.md -->
<<<<<<< 原文
| primary | #2563EB | 按钮 |
=======
| primary | #15803D | 按钮 |
>>>>>>> 改后
<!-- cc-code:end -->
`;
  write(d, '.cc-code/.runtime/patch.md', patch);
  const r = node('spec.mjs', ['assemble', 'plan-feature', '--patch', '.cc-code/.runtime/patch.md', '--out', 'p.md'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PLAN=ok/);
  const t = fs.readFileSync(path.join(d, 'p.md'), 'utf8');
  assert.match(t, /<!-- cc-code:file design\.md -->[\s\S]*#15803D/);
  assert.match(t, /\| COM \| 公共 \| - \| package\.json, src\/styles\/ \| 待开发 \|/);
});

test('plan-pack debug 第 2 段带最近一次提交的改动片段，feature 不带', async () => {
  const { execFileSync } = await import('node:child_process');
  const d = tempProject();
  seedPrd(d);
  write(d, 'src/a.js', 'export const done = true\n');
  execFileSync('git', ['add', '-A'], { cwd: d });
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'bug'], { cwd: d });
  const r = node('spec.mjs', ['plan-pack', 'debug', '2'], d);
  assert.match(r.out, /===== 最近一次提交的改动/);
  assert.match(r.out, /\+export const done = true/);
  assert.ok(!/cc-code\/prd/.test(r.out.split('===== 最近一次提交的改动')[1].split('=====')[0]));
  assert.ok(!node('spec.mjs', ['plan-pack', 'feature', '2'], d).out.includes('最近一次提交的改动'));
});
