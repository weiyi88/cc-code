#!/usr/bin/env node
/**
 * context-pack 测试：全部使用本机临时目录夹具，零外部下载。
 * 运行：node tests/context-pack.test.mjs —— 任一用例失败即退出码非 0。
 */
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filterRows, parseHeadings, resolveSelections, PackError } from '../scripts/context-pack.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(REPO, 'scripts', 'context-pack.mjs');

/* ---------- 夹具 ---------- */

function makeProject({ withActive = true, corruptStatus = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxpack-'));
  if (!withActive) return { root, active: null };
  const active = path.join(root, '.cc-code', 'active');
  fs.mkdirSync(active, { recursive: true });
  const write = (name, content) =>
    fs.writeFileSync(path.join(active, name), content, 'utf8');

  write('status.md', '# ⏱️ 当前施工快照\n\n## 📌 当前坐标 (Current Position)\n\nMARKER-STATUS-PLAN-MVP-阶段一\n');
  write('prd.md', [
    '# 📋 prd', '',
    '## 0、需求摘要', '', 'MARKER-PRD-SUMMARY 记账小程序，双端。', '',
    '## 一、模块清单', '', '## M1. 记账', '', 'MARKER-PRD-M1', '',
    '## 二、全局规则', '', 'MARKER-PRD-GLOBAL', '',
    '## 三、明确不做（Out of Scope）', '', 'MARKER-PRD-OUT', '',
  ].join('\n'));
  write('ux.md', [
    '# 🎨 ux', '',
    '## 一、前端形态与页面清单', '', 'MARKER-UX-FRONT', '',
    '## 二、页面：首页', '', '### 2.1 ASCII 布局原型', '', 'MARKER-UX-HOME', '',
    '## 三、页面：设置', '', 'MARKER-UX-SETTINGS', '',
    '## 四、跨页流转', '', 'MARKER-UX-FLOW', '',
  ].join('\n'));
  write('design.md', [
    '# 🎨 design', '',
    '## 0. 状态行', '', '风格：已锁定', '',
    '## 一、风格定位与设计宣读', '', 'MARKER-DESIGN-DIR', '',
    '## 二、色彩', '', 'MARKER-DESIGN-COLOR', '',
    '## 十、页面构图', '', 'MARKER-DESIGN-COMPO', '',
    '## 附录 A：灵感来源与借鉴句', '', 'MARKER-DESIGN-APPENDIX', '',
  ].join('\n'));
  write('project.md', [
    '# 🏗️ project', '',
    '## 一、 技术栈概览 (Tech Stack)', '', 'MARKER-PROJ-STACK', '',
    '## 六、 测试基建契约 (Test Infrastructure)', '', 'MARKER-PROJ-TEST', '',
  ].join('\n'));
  write('data.md', '# 📊 data\n\n## 一、 数据模型 Interface\n\nMARKER-DATA-MODEL\n\n## 二、 字段规则矩阵\n\nMARKER-DATA-FIELD\n');
  write('api.md', [
    '# 🔌 api', '',
    '## 一、全局约定', '', 'MARKER-API-GLOBAL', '',
    '## 二、模块：用户', '', 'MARKER-API-USER', '',
    '## 三、契约覆盖总表', '', 'MARKER-API-TABLE', '',
  ].join('\n'));
  write('tasks.md', '# 🗂️ tasks\n\n## 任务表（一行一个任务）\n\n| ID | 任务 | 依赖 |\n|---|---|---|\n| T1 | MARKER-TASK-T1 | — |\n');
  write('gates.md', [
    '# 🛡️ gates', '',
    '## 一、范围与结论摘要', '', 'MARKER-GATES-SUM', '',
    '## 三、不符合清单（原样转交 Dev 修复）', '', 'MARKER-GATES-FIX', '',
  ].join('\n'));
  write('bugs.md', '# 🐛 bugs\n\n## 未修复清单\n\nMARKER-BUGS-OPEN\n');
  if (corruptStatus) {
    fs.writeFileSync(path.join(active, 'status.md'), 'ok � broken\n', 'utf8');
  }
  return { root, active };
}

function run(root, ...extra) {
  const r = spawnSync(process.execPath, [SCRIPT, '--project', root, ...extra], { encoding: 'utf8' });
  if (process.env.CTXPACK_DEBUG) console.log(`[debug] exit=${r.status}\n${r.stdout}\n${r.stderr}`);
  return r;
}

function ctxDir(root, command, role, stage) {
  return path.join(root, '.cc-code', '.runtime', 'context', `${command}-${role}-${stage}`);
}

/* ---------- 用例 ---------- */

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('plan-mvp 0→1：active 缺失时回退模板，manifest 标记 fallback', () => {
  const { root } = makeProject({ withActive: false });
  const r = run(root, '--command', 'plan-mvp', '--role', 'pm', '--stage', 'landing');
  assert.equal(r.status, 0, r.stderr);
  const dir = ctxDir(root, 'plan-mvp', 'pm', 'landing');
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const prd = m.files.find((f) => f.file === 'prd-summary.md');
  assert.ok(prd, '应有 prd-summary 摘录');
  assert.equal(prd.fallback, true, '应标记 fallback=true');
  assert.match(prd.source.path, /templates\/(global-prd|prd)\.md$/, `应来自模板，实际 ${prd.source.path}`);
  const text = fs.readFileSync(path.join(dir, 'prd-summary.md'), 'utf8');
  assert.match(text, /需求摘要/);
});

test('plan-feature 1→100：只读 active，按小节精确摘取（含 contains 页面/模块选择器）', () => {
  const { root } = makeProject();
  const r = run(root, '--command', 'plan-feature', '--role', 'dev', '--stage', 'landing');
  assert.equal(r.status, 0, r.stderr);
  const dir = ctxDir(root, 'plan-feature', 'dev', 'landing');
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.ok(m.files.every((f) => !f.fallback), 'feature 模式不应回退模板');
  const prd = fs.readFileSync(path.join(dir, 'prd-core.md'), 'utf8');
  assert.match(prd, /一、模块清单/);
  assert.match(prd, /MARKER-PRD-M1/);
  assert.doesNotMatch(prd, /MARKER-PRD-SUMMARY/, '未选的第0章不应出现');
  const apiMod = fs.readFileSync(path.join(dir, 'api-modules.md'), 'utf8');
  assert.match(apiMod, /## 二、模块：用户/);
  assert.match(apiMod, /MARKER-API-USER/);
  assert.doesNotMatch(apiMod, /MARKER-API-GLOBAL/, 'contains 选择器不应带出第一章');
  const uxPages = fs.readFileSync(path.join(dir, 'ux-pages.md'), 'utf8');
  assert.match(uxPages, /MARKER-UX-HOME/);
  assert.match(uxPages, /MARKER-UX-SETTINGS/);
  assert.doesNotMatch(uxPages, /MARKER-UX-FLOW/, '页面选择器不应带出第四章');
});

test('角色边界：pm 不读 ux/design/project/data/api；uiux 不读代码契约；architect 不读 design', () => {
  const { root } = makeProject();
  assert.equal(run(root, '--command', 'plan-feature', '--role', 'pm', '--stage', 'landing').status, 0);
  assert.equal(run(root, '--command', 'plan-feature', '--role', 'uiux', '--stage', 'layout').status, 0);
  assert.equal(run(root, '--command', 'plan-feature', '--role', 'architect', '--stage', 'technical').status, 0);
  const forbidden = (m, ...names) => {
    const hit = (m.files || []).filter((f) => names.some((n) => f.source.path.includes(n)));
    assert.deepEqual(hit.map((h) => h.source.path), [], `不应出现：${names.join(',')}`);
  };
  const pm = JSON.parse(fs.readFileSync(path.join(ctxDir(root, 'plan-feature', 'pm', 'landing'), 'manifest.json'), 'utf8'));
  forbidden(pm, 'ux.md', 'design.md', 'project.md', 'data.md', 'api.md');
  const uiux = JSON.parse(fs.readFileSync(path.join(ctxDir(root, 'plan-feature', 'uiux', 'layout'), 'manifest.json'), 'utf8'));
  forbidden(uiux, 'project.md', 'data.md', 'api.md');
  const arch = JSON.parse(fs.readFileSync(path.join(ctxDir(root, 'plan-feature', 'architect', 'technical'), 'manifest.json'), 'utf8'));
  forbidden(arch, 'design.md');
});

test('Agent 枢纽与 ui-gates 不整文件拷贝：摘录严格小于源文件且只含所选小节', () => {
  const { root } = makeProject();
  const orchDir = ctxDir(root, 'plan-mvp', 'orchestrator', 'bootstrap');
  const r1 = run(root, '--command', 'plan-mvp', '--role', 'orchestrator', '--stage', 'bootstrap');
  assert.equal(r1.status, 0, r1.stderr);
  const hubSource = fs.readFileSync(path.join(REPO, 'templates', 'Agent.md'));
  const hubExcerpt = fs.readFileSync(path.join(orchDir, 'orchestrator-min.md'));
  assert.ok(hubExcerpt.length < hubSource.length, `摘录(${hubExcerpt.length}B)必须小于源文件(${hubSource.length}B)`);
  const hubText = hubExcerpt.toString('utf8');
  assert.match(hubText, /派活与传话（编排约定）/);
  assert.doesNotMatch(hubText, /agent 权限卡片（权限唯一出处）/, '未选小节不应出现');

  const r2 = run(root, '--command', 'plan-mvp', '--role', 'uiux', '--stage', 'layout');
  assert.equal(r2.status, 0, r2.stderr);
  const gatesSource = fs.readFileSync(path.join(REPO, 'skills', 'cc-code', 'references', 'ui-gates.md'));
  const gatesExcerpt = fs.readFileSync(path.join(ctxDir(root, 'plan-mvp', 'uiux', 'layout'), 'gates-lock.md'));
  assert.ok(gatesExcerpt.length < gatesSource.length, 'ui-gates 摘录必须小于源文件');
  const gatesText = gatesExcerpt.toString('utf8');
  assert.match(gatesText, /三、检查时机/);
  assert.doesNotMatch(gatesText, /十三、禁止事项/, '锁前路由不应带出禁止事项整节');
});

test('--check 能发现源文件变更并退出非 0；重新生成后恢复 fresh', () => {
  const { root, active } = makeProject();
  const args = ['--command', 'plan-feature', '--role', 'dev', '--stage', 'landing'];
  assert.equal(run(root, ...args).status, 0);
  assert.equal(run(root, ...args, '--check').status, 0, '刚生成应当 fresh');
  fs.appendFileSync(path.join(active, 'api.md'), '\n## 二、模块：订单\n\nMARKER-API-ORDER\n', 'utf8');
  const chk = run(root, ...args, '--check');
  assert.notEqual(chk.status, 0, '源变更后 --check 必须失败');
  assert.match(chk.stderr, /源已变更.*api\.md/);
  assert.equal(run(root, ...args).status, 0, '重新生成应成功');
  assert.equal(run(root, ...args, '--check').status, 0, '重新生成后应 fresh');
});

test('U+FFFD / 非法 UTF-8 被拒绝，报错含文件路径与可操作提示', () => {
  const { root } = makeProject({ corruptStatus: true });
  const r = run(root, '--command', 'plan-mvp', '--role', 'pm', '--stage', 'bootstrap');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /U\+FFFD/);
  assert.match(r.stderr, /status\.md/);
  assert.match(r.stderr, /UTF-8 重新保存/);
});

test('INDEX.md 只含导航（路径 + 选择器行号），不含规则正文', () => {
  const { root } = makeProject();
  assert.equal(run(root, '--command', 'plan-mvp', '--role', 'pm', '--stage', 'landing').status, 0);
  const idx = fs.readFileSync(path.join(root, '.cc-code', 'docs', 'INDEX.md'), 'utf8');
  assert.match(idx, /derived:true/);
  assert.match(idx, /\.runtime\/context\/plan-mvp-pm-landing\//);
  assert.match(idx, /plugin:agents\/pm\.md/);
  assert.match(idx, /第.{1,20}（L\d+-\d+）/);
  for (const body of ['MARKER-PRD-SUMMARY', 'MARKER-STATUS', '权限唯一出处）的正文']) {
    assert.ok(!idx.includes(body), `INDEX 不应含正文：${body}`);
  }
});

test('--print 只输出 manifest 路径；非法 stage 退出码 2；陈旧文件只清本命令目录', () => {
  const { root } = makeProject();
  assert.equal(run(root, '--command', 'plan-mvp', '--role', 'pm', '--stage', 'landing').status, 0, '先生成一次');
  const p = run(root, '--command', 'plan-mvp', '--role', 'pm', '--stage', 'landing', '--print');
  assert.equal(p.status, 0, p.stderr);
  assert.equal(p.stdout.trim(), ctxDir(root, 'plan-mvp', 'pm', 'landing') + '/manifest.json');
  assert.ok(fs.existsSync(ctxDir(root, 'plan-mvp', 'pm', 'landing') + '/manifest.json'), '--print 也必须真实生成');
  assert.ok(fs.existsSync(path.join(root, '.cc-code', 'docs', 'INDEX.md')), '--print 也必须生成导航');

  const bad = run(root, '--command', 'plan-mvp', '--role', 'pm', '--stage', 'not-a-stage');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /可用：/);

  const dir = ctxDir(root, 'plan-mvp', 'pm', 'landing');
  fs.writeFileSync(path.join(dir, 'stale-old.md'), 'stale', 'utf8');
  fs.writeFileSync(path.join(dir, 'manifest.json.keeper'), 'keep-me', 'utf8');
  const outside = path.join(root, '.cc-code', '.runtime', 'do-not-delete.md');
  fs.writeFileSync(outside, 'precious', 'utf8');
  assert.equal(run(root, '--command', 'plan-mvp', '--role', 'pm', '--stage', 'landing').status, 0);
  assert.ok(!fs.existsSync(path.join(dir, 'stale-old.md')), '本目录陈旧 .md 应被清理');
  assert.equal(fs.readFileSync(path.join(dir, 'manifest.json.keeper'), 'utf8'), 'keep-me', '非 .md 文件不动');
  assert.equal(fs.readFileSync(outside, 'utf8'), 'precious', '目录外文件绝不动');
});

test('--input：提供时整文件进入 input.md；不提供时跳过并注明，不虚构', () => {
  const { root, active } = makeProject();
  const args = ['--command', 'plan-mvp', '--role', 'pm', '--stage', 'requirements'];
  const r1 = run(root, ...args);
  assert.equal(r1.status, 0, r1.stderr);
  assert.ok(!fs.existsSync(path.join(ctxDir(root, 'plan-mvp', 'pm', 'requirements'), 'input.md')));
  const m1 = JSON.parse(fs.readFileSync(path.join(ctxDir(root, 'plan-mvp', 'pm', 'requirements'), 'manifest.json'), 'utf8'));
  assert.ok(m1.missing.some((x) => x.source === '__input__' && /--input/.test(x.note)));

  const summary = path.join(root, 'summary.md');
  fs.writeFileSync(summary, '# pm 稳定摘要\n\nMARKER-SUMMARY-STABLE\n', 'utf8');
  assert.equal(run(root, ...args, '--input', summary).status, 0);
  const inputFile = path.join(ctxDir(root, 'plan-mvp', 'pm', 'requirements'), 'input.md');
  assert.match(fs.readFileSync(inputFile, 'utf8'), /MARKER-SUMMARY-STABLE/);
});

test('选择器机制：rows 表格行键 / ids 规则号 / path 逐级限定（直接单测导出函数）', () => {
  const text = [
    '## 表', '', '前置说明行（rows 模式应剔除）',
    '| ID | 说明 |', '|---|---|',
    '| M1 | 保留一 |', '| M2 | 丢弃 |', '| M1b | 前缀不算 |', '',
    '## 规则组', '', '- 01-1 锁前数值规则', '- 02-1 依赖规则', '',
    '## 一、父', '', '父内容', '### 1.1 子', '', '子内容', '## 二、别处', '', '别处内容', '',
  ].join('\n');
  const r1 = resolveSelections(text, [{ path: ['表'], rows: ['M1'] }]);
  assert.doesNotMatch(r1.body, /丢弃|前缀不算|前置说明行/);
  assert.match(r1.body, /保留一/);
  assert.match(r1.body, /\| ID \| 说明 \|/);

  const r2 = resolveSelections(text, [{ path: ['规则组'], ids: ['01-1'] }]);
  assert.match(r2.body, /01-1 锁前数值规则/);
  assert.doesNotMatch(r2.body, /02-1 依赖规则/);

  const r3 = resolveSelections(text, [{ path: ['一、父', '1.1 子'] }]);
  assert.match(r3.body, /子内容/);
  assert.doesNotMatch(r3.body, /父内容/, '标题路径最后一级应只取子节');
  assert.doesNotMatch(r3.body, /别处内容/);

  const r4 = resolveSelections(text, [{ contains: '、父', level: 2 }]);
  assert.match(r4.body, /父内容/);
  assert.doesNotMatch(r4.body, /别处内容/);

  const r5 = resolveSelections(text, [{ path: ['不存在的节'] }]);
  assert.ok(r5.meta[0].missing, '未命中应记 missing 而非抛错');
  assert.equal(r5.body, '');

  const r6 = resolveSelections(text, [{ contains: '一、', level: 2, mode: 'prefix' }]);
  assert.match(r6.body, /父内容/);
  assert.doesNotMatch(r6.body, /别处内容/, 'prefix 模式不应前缀误伤其他标题');
});

test('U+FFFD 校验同样适用于 --input 文件', () => {
  const { root } = makeProject();
  const bad = path.join(root, 'bad.md');
  fs.writeFileSync(bad, '摘要 � 损坏', 'utf8');
  const r = run(root, '--command', 'plan-mvp', '--role', 'pm', '--stage', 'requirements', '--input', bad);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /U\+FFFD/);
});

test('按模块切片：只取当前模块那一节，不误中同前缀模块，目录照常带上', () => {
  const { root, active } = makeProject();
  fs.writeFileSync(path.join(active, 'prd.md'), [
    '# prd', '',
    '## 0、需求摘要', '', 'SUM-MARK', '',
    '## 一、模块清单', '', '| 模块码 | 模块 |', '| :-- | :-- |', '| CONF | 订单确认 |', '',
    '## M-CONF 订单确认', '', 'BODY-CONF', '',
    '## M-CONFIG 配置', '', 'BODY-CONFIG', '',
    '## M-ORDR 加购下单', '', 'BODY-ORDR', '',
    '## 二、全局规则', '', 'GLOBAL-MARK', '',
  ].join('\n'), 'utf8');
  const r = run(root, '--command', 'plan-mvp', '--role', 'pm', '--stage', 'module', '--module', 'CONF');
  assert.equal(r.status, 0, r.stderr);
  const dir = ctxDir(root, 'plan-mvp', 'pm', 'module');
  const mod = fs.readFileSync(path.join(dir, 'prd-module.md'), 'utf8');
  assert.match(mod, /BODY-CONF/);
  assert.doesNotMatch(mod, /BODY-CONFIG/, 'CONF 不应带出 CONFIG');
  assert.doesNotMatch(mod, /BODY-ORDR/, '不应带出别的模块');
  const toc = fs.readFileSync(path.join(dir, 'prd-toc.md'), 'utf8');
  assert.match(toc, /SUM-MARK/);
  assert.match(toc, /订单确认/);
  assert.doesNotMatch(toc, /BODY-CONF/, '目录不含模块正文');
});

test('按页码切片：ux 只取当前页章，api / data 按模块码取三级小节', () => {
  const { root, active } = makeProject();
  fs.writeFileSync(path.join(active, 'ux.md'), [
    '# ux', '', '## 一、前端形态与页面清单', '', 'TOC-MARK', '',
    '## 二、页面：订单确认（页码 CF）', '', 'UX-CF', '',
    '## 三、页面：加购下单（页码 OD）', '', 'UX-OD', '',
    '## 四、跨页流转', '', 'UX-FLOW', '',
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(active, 'api.md'), [
    '# api', '', '## 一、全局约定', '', 'API-GLOBAL', '',
    '## 二、模块接口契约', '', '### 2.1 CONF 订单确认', '', 'API-CONF', '',
    '### 2.2 CONFIG 配置', '', 'API-CONFIG', '',
    '## 三、契约覆盖总表', '', 'API-TABLE', '',
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(active, 'data.md'), [
    '# data', '', '## 一、 数据模型 Interface', '', '### 1.1 订单确认（CONF）', '', 'DATA-CONF', '',
    '### 1.2 配置（CONFIG）', '', 'DATA-CONFIG', '',
  ].join('\n'), 'utf8');
  const r = run(root, '--command', 'plan-mvp', '--role', 'architect', '--stage', 'module', '--module', 'CONF', '--page', 'CF');
  assert.equal(r.status, 0, r.stderr);
  const dir = ctxDir(root, 'plan-mvp', 'architect', 'module');
  const ux = fs.readFileSync(path.join(dir, 'ux-page.md'), 'utf8');
  assert.match(ux, /UX-CF/);
  assert.doesNotMatch(ux, /UX-OD|UX-FLOW/, '只取当前页');
  const api = fs.readFileSync(path.join(dir, 'api-module.md'), 'utf8');
  assert.match(api, /API-CONF/);
  assert.doesNotMatch(api, /API-CONFIG|API-TABLE/, '只取当前模块的接口小节');
  const data = fs.readFileSync(path.join(dir, 'data-module.md'), 'utf8');
  assert.match(data, /DATA-CONF/);
  assert.doesNotMatch(data, /DATA-CONFIG/, 'CONF 不应带出 CONFIG');
});

test('没传 --module / --page 时切片包不退回全文，manifest 记录跳过', () => {
  const { root } = makeProject();
  const r = run(root, '--command', 'plan-mvp', '--role', 'uiux', '--stage', 'module');
  assert.equal(r.status, 0, r.stderr);
  const dir = ctxDir(root, 'plan-mvp', 'uiux', 'module');
  assert.ok(!fs.existsSync(path.join(dir, 'prd-module.md')), '未给 module 不应产出模块切片');
  assert.ok(!fs.existsSync(path.join(dir, 'ux-page.md')), '未给 page 不应产出页面切片');
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.ok(m.missing.some((x) => /prd-module|ux-page/.test(x.source)), `应记录缺失：${JSON.stringify(m.missing)}`);
});

test('新增 module 阶段不改变各角色缺省阶段', () => {
  const routes = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts', 'context-routes.json'), 'utf8'));
  for (const cmd of ['plan-mvp', 'plan-feature']) {
    for (const role of ['pm', 'uiux', 'architect', 'dev']) {
      const stages = Object.keys(routes.routes[cmd].roles[role]);
      assert.equal(stages[stages.length - 1], 'module', `${cmd}/${role} 的 module 应排在最后`);
      assert.notEqual(stages[0], 'module', `${cmd}/${role} 缺省阶段不得是 module`);
    }
  }
});

test('目录化规格：--module / --page 按目录名命中整份文件，CONF 不误中 CONFIG', () => {
  const { root } = makeProject();
  const bc = path.join(root, '.cc-code', 'active');
  const mk = (rel, content) => {
    const fp = path.join(bc, rel);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, content, 'utf8');
  };
  mk('global/prd.md', '# 全局需求\n\n## 0、需求摘要\n\nMARKER-GLOBAL-PRD-SUM\n\n## 一、模块清单\n\nMARKER-GLOBAL-PRD-MODS\n');
  mk('global/status.md', '# 状态\n\nMARKER-GLOBAL-STATUS\n');
  mk('modules/CONF-订单确认/prd.md', '# 模块需求\n\nMARKER-DIR-CONF-PRD\n');
  mk('modules/CONF-订单确认/api.md', '# 模块接口\n\nMARKER-DIR-CONF-API\n');
  mk('modules/CONF-订单确认/data.md', '# 模块数据\n\nMARKER-DIR-CONF-DATA\n');
  mk('modules/CONFIG-配置管理/prd.md', '# 模块需求\n\nMARKER-DIR-CONFIG-PRD\n');
  mk('modules/CONFIG-配置管理/api.md', '# 模块接口\n\nMARKER-DIR-CONFIG-API\n');
  mk('pages/CF-订单确认页/ux.md', '# 页面：订单确认页\n\nMARKER-DIR-UX-CF\n');
  mk('pages/CFG-配置页/ux.md', '# 页面：配置页\n\nMARKER-DIR-UX-CFG\n');

  const r = run(root, '--command', 'plan-mvp', '--role', 'architect', '--stage', 'module', '--module', 'CONF', '--page', 'CF');
  assert.equal(r.status, 0, r.stderr);
  const dir = ctxDir(root, 'plan-mvp', 'architect', 'module');
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

  const prd = read('prd-module.md');
  assert.match(prd, /MARKER-DIR-CONF-PRD/, '应按目录命中模块 prd');
  assert.doesNotMatch(prd, /MARKER-DIR-CONFIG-PRD/, 'CONF 不应误中 CONFIG-…');
  assert.match(read('api-module.md'), /MARKER-DIR-CONF-API/);
  assert.doesNotMatch(read('api-module.md'), /MARKER-DIR-CONFIG-API/);
  assert.match(read('data-module.md'), /MARKER-DIR-CONF-DATA/);
  const ux = read('ux-page.md');
  assert.match(ux, /MARKER-DIR-UX-CF/, '应按目录命中页面 ux');
  assert.doesNotMatch(ux, /MARKER-DIR-UX-CFG/, 'CF 不应误中 CFG-…');

  const toc = read('prd-toc.md');
  assert.match(toc, /MARKER-GLOBAL-PRD-SUM/, '目录化 global 应优先于旧单文件');
  assert.doesNotMatch(toc, /MARKER-PRD-SUMMARY/);
  assert.match(read('status-now.md'), /MARKER-GLOBAL-STATUS/, 'global/status.md 应优先');

  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const modEntry = m.files.find((f) => f.file === 'prd-module.md');
  assert.equal(modEntry.source.path, 'active/modules/CONF-订单确认/prd.md', `来源路径应指向目录文件，实际 ${modEntry.source.path}`);
  const uxEntry = m.files.find((f) => f.file === 'ux-page.md');
  assert.equal(uxEntry.source.path, 'active/pages/CF-订单确认页/ux.md');
});

test('目录化规格：目录未命中时回退旧标题锚点（旧项目行为不变）', () => {
  const { root } = makeProject();
  const bc = path.join(root, '.cc-code', 'active');
  fs.mkdirSync(path.join(bc, 'modules', 'CONFIG-配置管理'), { recursive: true });
  fs.writeFileSync(path.join(bc, 'modules', 'CONFIG-配置管理', 'prd.md'), 'MARKER-DIR-CONFIG-ONLY\n', 'utf8');
  fs.writeFileSync(path.join(bc, 'prd.md'), [
    '# prd', '', '## 一、模块清单', '', '| 模块码 | 模块 |', '| :-- | :-- |', '| CONF | 订单确认 |', '',
    '## M-CONF 订单确认', '', 'MARKER-LEGACY-CONF', '', '## M-CONFIG 配置', '', 'MARKER-LEGACY-CONFIG', '',
  ].join('\n'), 'utf8');
  const r = run(root, '--command', 'plan-mvp', '--role', 'pm', '--stage', 'module', '--module', 'CONF');
  assert.equal(r.status, 0, r.stderr);
  const mod = fs.readFileSync(path.join(ctxDir(root, 'plan-mvp', 'pm', 'module'), 'prd-module.md'), 'utf8');
  assert.match(mod, /MARKER-LEGACY-CONF/, '无 CONF 目录时应回退旧标题锚点');
  assert.doesNotMatch(mod, /MARKER-LEGACY-CONFIG/);
});

/* ---------- 运行器 ---------- */

let failed = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}`);
    console.log(`  ${e.message.split('\n').join('\n  ')}`);
  }
}
console.log(failed ? `\n${tests.length - failed}/${tests.length} passed, ${failed} FAILED` : `\nall ${tests.length} passed`);
process.exit(failed ? 1 : 0);
