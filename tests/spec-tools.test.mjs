#!/usr/bin/env node
/**
 * spec-tools 自测 — spec-lint.mjs / spec-write.mjs（零依赖，Node 18+）
 * 用法: node tests/spec-tools.test.mjs   全过打印 PASS，任一失败非零退出。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts');
const LINT = path.join(SCRIPTS, 'spec-lint.mjs');
const WRITE = path.join(SCRIPTS, 'spec-write.mjs');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log(`PASS ${name}`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${e.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function assertEq(a, b, msg) { assert(a === b, `${msg || 'eq'}: 实际 ${JSON.stringify(a)} 期望 ${JSON.stringify(b)}`); }

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-tools-'));
let n = 0;
function makeProject() {
  const root = path.join(TMP, `p${++n}`);
  const A = path.join(root, '.cc-code', 'active');
  const B = path.join(root, '.cc-code', 'backup');
  fs.mkdirSync(A, { recursive: true });
  fs.mkdirSync(B, { recursive: true });
  fs.writeFileSync(path.join(A, 'prd.md'), `# 需求 (prd.md)\n\n## 0、需求摘要\n\n端：网页（中文）\n\n## 一、模块清单\n\n| 模块码 | 模块 | 优先级 | 依赖模块 | 状态 |\n| :-- | :-- | :-- | :-- | :-- |\n| 登录 | 登录 | P0 | — | 草稿 |\n\n## 二、登录规则\n\n邮箱密码登录。\n`);
  fs.writeFileSync(path.join(A, 'project.md'), `# 技术宪法\n\n## 六.1 模块归属表\n\n| 模块码 | 模块 | 只准写（目录/文件/glob） | 依赖模块 |\n| :-- | :-- | :-- | :-- |\n| 登录 | 登录 | src/pages/login | — |\n`);
  fs.writeFileSync(path.join(A, 'ux.md'), `# 交互与布局 (ux.md)\n\n## 一、前端形态与页面清单\n\n### 1.1 前端形态表\n\n| 端 | 形态 | 主设备与最小宽度 | 覆盖页面 | 明暗 | 界面语言 |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n| 网页 | 后台管理 | 桌面 1440 | §二 | 亮 | 中文 |\n\n### 1.2 页面清单\n\n| 页章号 | 页码 | 页面 | 路由 | 准入 | 覆盖端 | 主要组件 | 断点档 |\n| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |\n| §二 | LG | 登录页 | /login | 游客 | 见 §1.1 | 表单 | 移动 / 桌面 |\n\n## 二、页面：登录页\n\n### 2.1 ASCII 布局原型\n\n\`\`\`\n+------+\n| 表单 |\n+------+\n\`\`\`\n\n### 2.2 组件清单\n\n| 组件 | 底座对应 | 数量 | 用途 | 来源 |\n| :-- | :-- | :-- | :-- | :-- |\n| 表单 | base | 1 | 登录 | 底座 |\n\n### 2.3 交互五态矩阵\n\n| U 编号 | 元素 | 状态节点 | 触发条件 | 交互表现 | 数据层交互 |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n| U-LG.1.i | 提交按钮 | **正常态 (Idle)** | 页面就绪 | 可点击 | — |\n| U-LG.1.l | 提交按钮 | **加载态 (Loading)** | 点击提交 | 转圈 | 请求中 |\n| U-LG.1.s | 提交按钮 | **完成态 (Success)** | 返回成功 | 跳转 | 成功 |\n| U-LG.1.e | 提交按钮 | **错误态 (Error)** | 返回失败 | 提示 | 失败 |\n| U-LG.1.m | 提交按钮 | **空状态 (Empty)** | 无数据 | 提示 | 空 |\n\n### 2.4 可交互元素清单\n\n| 序号 | 元素 | 类型 | testid | 点击后期望 | 适用态 |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n| 1 | 提交按钮 | button | login-submit | 提交登录 | i / l / s / e / m |\n\n### 2.5 断点布局变化\n\n| 断点档 | 布局变化 |\n| :-- | :-- |\n| 移动（默认） | 单列 |\n| 桌面 | 居中卡片 |\n\n### 2.6 边界 Case\n\n* 超长邮箱截断显示\n\n## 三、跨页流转\n\n| 流转 | 触发 | 携带状态 | 失败回退 |\n| :-- | :-- | :-- | :-- |\n| 登录→看板 | 成功 | 会话 | 回登录 |\n`);
  fs.writeFileSync(path.join(A, 'design.md'), `# 设计规格 (design.md)\n\n## 0. 状态行\n\n| 项 | 值 |\n| :-- | :-- |\n| **状态** | 草稿 |\n| **锁定日期** | — |\n| **本次改版范围** | — |\n\n## 一、风格定位与设计宣读\n\n| 项 | 值 |\n| :-- | :-- |\n| 签名一招 | 全站统一的宽留白分区线 |\n\n## 二、色彩\n\n### 2.4 色彩用法\n\n| 项 | 本项目口径 |\n| :-- | :-- |\n| 暗色模式策略 | 跟随系统 |\n\n## 三、字体与排版\n\n### 3.1 字族\n\n| 用途 | 字族 | 加载方式 | 备注 |\n| :-- | :-- | :-- | :-- |\n| 拉丁标题 | Inter | 系统 | |\n| 中文标题 | Noto Sans SC | 系统 | |\n| 中文正文 | Noto Sans SC | 系统 | |\n\n### 3.2 字号阶梯\n\n| 层级 | 字号 | 行高 | 字重 | 字距 | 用途 |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n| 展示 | 32 | 1.2 | 600 | 0 | 首屏 |\n| 正文 | 16 | 1.6 | 400 | 0 | 正文 |\n| 辅助 | 14 | 1.5 | 500 | 0 | 辅助 |\n\n## 四、间距与栅格\n\n## 五、形状与深度\n\n### 5.1 圆角阶\n\n| 名称 | 值 | 用途 |\n| :-- | :-- | :-- |\n| 小 | 4px | 输入框 |\n| 中 | 8px | 按钮 |\n| 大 | 16px | 弹窗 |\n\n## 附录 B：例外与放行\n\n| 规则号 | 范围 | 理由 | 主人原话摘要 | 批准日期 | 失效条件 |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n| [VH-01.05] | 网页 | 演示 | 演示用 | 2026-11-06 | 换主色失效 |\n`);
  fs.writeFileSync(path.join(A, 'status.md'), `# 当前施工快照 (status.md)\n\n*   **当前流程 / 步骤：** plan-mvp\n*   **风格：** 未锁\n*   **开发：** 进行中 · 需求规划\n*   **检测：** 未检测\n`);
  fs.writeFileSync(path.join(A, 'tasks.md'), `# 任务清单 (tasks.md)\n\n## 任务表\n\n| 任务号 | 功能 | 模块 | 内容 | 覆盖断言 | 状态 |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n| T1 | MVP | 公共 | 搭主题入口 | — | 待做 |\n| T-LG-1 | MVP | 登录 | 登录接口 | — | 待做 |\n`);
  fs.writeFileSync(path.join(B, 'change-log.md'), `# 变更台账\n\n| F 号 | 日期 | 层 | 文件 | 模块 | 改了什么 | 冲突裁决 | 详情 |\n| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |\n| F-3 | 2026-09-03 | L1 | prd.md | 登录 | 新增会话过期规则 | 共存 | — |\n| F-7 | 2026-09-04 | L2 | ux.md | 看板 | 新增筛选交互 | 共存 | — |\n`);
  return root;
}

function runL(root, extra = []) {
  return spawnSync(process.execPath, [LINT, root, ...extra], { encoding: 'utf8' });
}
function runWf(root, args, stdin) {
  return spawnSync(process.execPath, [WRITE, root, ...args], { encoding: 'utf8', input: stdin });
}
const rd = (root, f) => fs.readFileSync(path.join(root, '.cc-code', 'active', f), 'utf8');
const sha256 = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

function lockPathOf(root, fp) {
  const abs = path.resolve(fp);
  return path.join(root, '.cc-code', '.runtime', 'spec-write', 'locks', `${path.basename(fp)}.${sha256(abs).slice(0, 16)}.lock`);
}

function runConcurrent(root, a, b) {
  const inA = path.join(TMP, `stdin-a-${process.pid}-${Math.random().toString(36).slice(2)}.txt`);
  const inB = path.join(TMP, `stdin-b-${process.pid}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(inA, a.stdin);
  fs.writeFileSync(inB, b.stdin);
  const cmd = (x, f) => `${[process.execPath, WRITE, root, ...x.args].map(shq).join(' ')} < ${shq(f)}`;
  const script = `${cmd(a, inA)} & p1=$!\n${cmd(b, inB)} & p2=$!\nwait $p1; s1=$?\nwait $p2; s2=$?\necho "PAIR-EXIT $s1 $s2"`;
  return spawnSync('sh', ['-c', script], { encoding: 'utf8' });
}

test('lint: 合规格式 draft 全过（LINT=ok 退出 0）', () => {
  const r = runL(makeProject(), ['--mode', 'draft']);
  assertEq(r.status, 0, `exit\n${r.stdout}${r.stderr}`);
  assert(/LINT=ok errors=0/.test(r.stdout), r.stdout);
});

test('lint: gate 模式把占位当错误（draft 只警告、gate 报错）', () => {
  const root = makeProject();
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'design.md'),
    rd(root, 'design.md').replace('| 签名一招 | 全站统一的宽留白分区线 |', '| 签名一招 | [待填写] |'));
  const draft = runL(root, ['--mode', 'draft', '--only', 'design']);
  assertEq(draft.status, 0, `draft ${draft.stdout}`);
  assert(/WARNING design\.md:\d+ observed="模板占位/.test(draft.stdout), draft.stdout);
  const gate = runL(root, ['--mode', 'gate', '--only', 'design']);
  assertEq(gate.status, 1, 'gate exit');
  assert(/VIOLATION design\.md:\d+ observed="模板占位/.test(gate.stdout), gate.stdout);
});

test('lint: 非法 UTF-8 与 U+FFFD 被 encoding 拦下', () => {
  const root = makeProject();
  fs.appendFileSync(path.join(root, '.cc-code', 'active', 'status.md'), Buffer.from([0xff, 0xfe]));
  let r = runL(root, ['--only', 'encoding']);
  assertEq(r.status, 1, 'invalid utf8 exit');
  assert(/非法 UTF-8|UTF-8/.test(r.stdout), r.stdout);
  const root2 = makeProject();
  fs.appendFileSync(path.join(root2, '.cc-code', 'active', 'status.md'), '\n坏�字\n');
  r = runL(root2, ['--only', 'encoding']);
  assertEq(r.status, 1, 'fffd exit');
  assert(/U\+FFFD/.test(r.stdout), r.stdout);
});

test('lint: testid 重复报错', () => {
  const root = makeProject();
  let t = rd(root, 'ux.md').replace('| 1 | 提交按钮 | button | login-submit |', '| 1 | 提交按钮 | button | dup-id |');
  t = t.replace('| 1 | 提交按钮 | button | dup-id | 提交登录 | i / l / s / e / m |', '| 1 | 提交按钮 | button | dup-id | 提交登录 | i / l / s / e / m |\n| 2 | 取消按钮 | button | dup-id | 取消 | i |');
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'ux.md'), t);
  const r = runL(root);
  assertEq(r.status, 1, 'exit');
  assert(/testid「dup-id」.*重复/.test(r.stdout), r.stdout);
});

test('lint: 五态缺态 / U 编号非法 / 视觉字面量越界', () => {
  const root = makeProject();
  let t = rd(root, 'ux.md').replace(/\| U-LG\.1\.m \|.*\n/, '');
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'ux.md'), t);
  let r = runL(root);
  assertEq(r.status, 1, 'missing state exit');
  assert(/元素 LG\.1 缺态 m/.test(r.stdout), r.stdout);

  const root2 = makeProject();
  fs.writeFileSync(path.join(root2, '.cc-code', 'active', 'ux.md'),
    rd(root2, 'ux.md').replace('| U-LG.1.e |', '| U-LG.1.x |'));
  r = runL(root2);
  assert(/格式非法/.test(r.stdout), r.stdout);

  const root3 = makeProject();
  fs.writeFileSync(path.join(root3, '.cc-code', 'active', 'ux.md'),
    rd(root3, 'ux.md').replace('| 提交登录 |', '| 主色 #FF0000 提交 |'));
  r = runL(root3);
  assert(/视觉字面量「#FF0000」/.test(r.stdout), r.stdout);
});

test('lint: 页面小节缺失（2.1~2.6 等价物）与页面清单不一致', () => {
  const root = makeProject();
  let t = rd(root, 'ux.md').replace(/### 2\.6 边界 Case[\s\S]*?(?=## 三、)/, '\n');
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'ux.md'), t);
  const r = runL(root);
  assert(/缺 2\.6 等价小节|缺 2\.6/.test(r.stdout), r.stdout);
});

test('lint: 存量 U2.1.x 与 T1 存量编号原样合法', () => {
  const root = makeProject();
  let t = rd(root, 'ux.md');
  for (const s of ['i', 'l', 's', 'e', 'm']) t = t.replace(`| U-LG.1.${s} |`, `| U2.1.${s} |`);
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'ux.md'), t);
  const r = runL(root, ['--only', 'ux']);
  assert(!/格式非法/.test(r.stdout), r.stdout);
  const root2 = makeProject();
  const r2 = runL(root2, ['--only', 'tasks']);
  assert(!/格式非法/.test(r2.stdout), r2.stdout);
});

test('lint: 页面清单首列新写法（二 / 第二章）与旧写法（§二）都合法', () => {
  for (const cell of ['二', '第二章', '§二']) {
    const root = makeProject();
    const ux = rd(root, 'ux.md').replace('| §二 | LG |', `| ${cell} | LG |`);
    fs.writeFileSync(path.join(root, '.cc-code', 'active', 'ux.md'), ux);
    const r = runL(root, ['--only', 'ux']);
    assert(!/页章号|页面清单/.test(r.stdout.split('\n').filter((l) => l.startsWith('VIOLATION')).join('\n')), `首列「${cell}」被误判: ${r.stdout}`);
    assertEq(r.status, 0, `首列「${cell}」应通过\n${r.stdout}`);
  }
});

test('lint: status/design 状态映射不一致报错；状态非法值报错', () => {
  const root = makeProject();
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'status.md'),
    rd(root, 'status.md').replace('**风格：** 未锁', '**风格：** 已锁'));
  let r = runL(root, ['--only', 'status']);
  assertEq(r.status, 1, 'map exit');
  assert(/不对应/.test(r.stdout), r.stdout);
  const root2 = makeProject();
  fs.writeFileSync(path.join(root2, '.cc-code', 'active', 'status.md'),
    rd(root2, 'status.md').replace('**风格：** 未锁', '**风格：** 随便写的'));
  r = runL(root2, ['--only', 'status']);
  assert(/风格值「随便写的」非法/.test(r.stdout), r.stdout);
});

test('lint: design 签名一招缺失 / 字重不足 3 / 圆角超 3 档 / 禁用字体无放行', () => {
  const root = makeProject();
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'design.md'),
    rd(root, 'design.md').replace(/\| 签名一招 \|.*\n/, ''));
  let r = runL(root, ['--only', 'design']);
  assert(/签名一招行数=0/.test(r.stdout), r.stdout);

  const root2 = makeProject();
  fs.writeFileSync(path.join(root2, '.cc-code', 'active', 'design.md'),
    rd(root2, 'design.md').replace(/\| 500 \| 0 \| 辅助 \|/, '| 400 | 0 | 辅助 |'));
  r = runL(root2, ['--only', 'design']);
  assert(/字重级数=2/.test(r.stdout), r.stdout);

  const root3 = makeProject();
  fs.writeFileSync(path.join(root3, '.cc-code', 'active', 'design.md'),
    rd(root3, 'design.md').replace('| 大 | 16px | 弹窗 |', '| 大 | 16px | 弹窗 |\n| 特大 | 24px | 抽屉 |'));
  r = runL(root3, ['--only', 'design']);
  assert(/圆角值 4 个/.test(r.stdout), r.stdout);

  const root4 = makeProject();
  fs.writeFileSync(path.join(root4, '.cc-code', 'active', 'design.md'),
    rd(root4, 'design.md').replace('| 拉丁标题 | Inter | 系统 | |', '| 拉丁标题 | Arial | 系统 | |'));
  r = runL(root4, ['--only', 'design']);
  assert(/禁用字体「Arial」/.test(r.stdout), r.stdout);
});

test('lint: design 第0章状态非法值报错；附录 B 可放行禁用字体', () => {
  const root = makeProject();
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'design.md'),
    rd(root, 'design.md').replace('| **状态** | 草稿 |', '| **状态** | 半锁定 |'));
  const r = runL(root, ['--only', 'design']);
  assert(/状态值「半锁定」非法/.test(r.stdout), r.stdout);

  const root2 = makeProject();
  fs.writeFileSync(path.join(root2, '.cc-code', 'active', 'design.md'),
    rd(root2, 'design.md')
      .replace('| 拉丁标题 | Inter | 系统 | |', '| 拉丁标题 | Arial | 系统 | |')
      .replace('| [VH-01.05] | 网页 | 演示 | 演示用 | 2026-11-06 | 换主色失效 |',
        '| [VH-01.05] | 网页 | 演示（放行 Arial） | 演示用 | 2026-11-06 | 换主色失效 |'));
  const r2 = runL(root2, ['--only', 'design']);
  assert(!/禁用字体/.test(r2.stdout), r2.stdout);
});

test('lint: 任务引用 F-9 超过全局 F 水位（change-log 最大 F-7）报错', () => {
  const root = makeProject();
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'tasks.md'),
    rd(root, 'tasks.md').replace('| T-LG-1 | MVP |', '| T-LG-1 | F-9 |'));
  const r = runL(root, ['--only', 'tasks']);
  assertEq(r.status, 1, 'exit');
  assert(/全局最大只到 F-7/.test(r.stdout), r.stdout);
});

test('lint: 增量残留章节与删除线尸体报错', () => {
  const root = makeProject();
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'design.md'),
    rd(root, 'design.md') + '\n## 增量 F-8 改动\n\n~~旧值~~\n');
  const r = runL(root, ['--only', 'design']);
  assert(/增量残留标题/.test(r.stdout) && /删除线/.test(r.stdout), r.stdout);
});

test('lint: 用法错误退出 2', () => {
  assertEq(runL(makeProject(), ['--mode', 'bogus']).status, 2, 'bad mode');
  assertEq(spawnSync(process.execPath, [LINT], { encoding: 'utf8' }).status, 2, 'no root');
  assertEq(runL(makeProject(), ['--only', 'nope']).status, 2, 'bad only');
});

test('write: replace-section 原子/幂等，其余文本原样保留', () => {
  const root = makeProject();
  const args = ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--stdin'];
  const r1 = runWf(root, args, '支持手机号登录。\n\n支持验证码。');
  assertEq(r1.status, 0, `r1 ${r1.stdout}${r1.stderr}`);
  const once = rd(root, 'prd.md');
  assert(once.includes('支持手机号登录。'), '新内容在');
  assert(once.includes('## 一、模块清单'), '其他章节保留');
  assert(once.includes('邮箱密码登录。') === false, '旧内容被替换');
  runWf(root, args, '支持手机号登录。\n\n支持验证码。');
  assertEq(rd(root, 'prd.md'), once, '二次写入幂等');
  const bak = fs.readdirSync(path.join(root, '.cc-code', '.runtime', 'spec-write', 'backups'));
  assertEq(bak.length, 2, '每次写入都有备份');
});

test('write: replace-section 歧义标题拒绝', () => {
  const root = makeProject();
  fs.appendFileSync(path.join(root, '.cc-code', 'active', 'prd.md'), '\n## 二、登录规则\n\n重复章节\n');
  const r = runWf(root, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--stdin'], 'x');
  assertEq(r.status, 1, 'exit');
  assert(/拒绝歧义/.test(r.stdout), r.stdout);
});

test('write: upsert-row 命中改写 / 未命中追加 / 不产生重复键', () => {
  const root = makeProject();
  const cells = 'T-LG-2|MVP|登录|手机号登录接口|—|待做';
  const a1 = ['upsert-row', '--role', 'architect', '--file', 'tasks.md', '--key-col', '任务号', '--key', 'T-LG-2', '--cells', cells];
  assertEq(runWf(root, a1).status, 0, 'append ok');
  let t = rd(root, 'tasks.md');
  assertEq((t.match(/T-LG-2/g) || []).length, 1, '追加一次');
  runWf(root, a1, undefined);
  assertEq((rd(root, 'tasks.md').match(/T-LG-2/g) || []).length, 1, '重跑不重复');
  runWf(root, ['upsert-row', '--role', 'architect', '--file', 'tasks.md', '--key-col', '任务号', '--key', 'T-LG-2', '--cells', 'T-LG-2|F-3|登录|手机号登录接口|—|进行中']);
  t = rd(root, 'tasks.md');
  assert(t.includes('| F-3 | 登录 | 手机号登录接口 | — | 进行中 |'), '命中行被就地改写');
  assertEq((t.match(/T-LG-2/g) || []).length, 1, '仍只有一行');
});

test('write: 角色越权拒绝（pm 写 ux / uiux 写 status）', () => {
  const root = makeProject();
  const before = rd(root, 'ux.md');
  const r = runWf(root, ['replace-section', '--role', 'pm', '--file', 'ux.md', '--heading', '2.5 断点布局变化', '--stdin'], 'x');
  assertEq(r.status, 1, 'pm→ux exit');
  assert(/它归 uiux 写/.test(r.stdout), r.stdout);
  assertEq(rd(root, 'ux.md'), before, '文件未被改动');
  const r2 = runWf(root, ['set-status', '--role', 'uiux', '--file', 'status.md', '--field', '风格', '--value', '已锁']);
  assertEq(r2.status, 1, 'uiux→status exit');
});

test('write: set-status 只改白名单字段，design 第0章三行归 uiux', () => {
  const root = makeProject();
  assertEq(runWf(root, ['set-status', '--role', 'orchestrator', '--file', 'status.md', '--field', '风格', '--value', '已锁']).status, 0, 'status ok');
  assert(rd(root, 'status.md').includes('**风格：** 已锁'), '值已更新');
  const r = runWf(root, ['set-status', '--role', 'orchestrator', '--file', 'status.md', '--field', '签名一招', '--value', 'x']);
  assertEq(r.status, 1, '白名单外拒绝');
  assertEq(runWf(root, ['set-status', '--role', 'uiux', '--file', 'design.md', '--field', '状态', '--value', '已锁定']).status, 0, 'design ok');
  assert(rd(root, 'design.md').includes('| **状态** | 已锁定 |'), 'design 第0章已更新');
});

test('write: next-batch 全局扫全部层（L2 的 F-7 也计入，不犯 L1-only 错）', () => {
  const root = makeProject();
  const r = runWf(root, ['next-batch', '--role', 'architect']);
  assertEq(r.status, 0, r.stdout);
  assert(/NEXT-F=F-8 max-f=F-7/.test(r.stdout), r.stdout);
  const root2 = makeProject();
  fs.unlinkSync(path.join(root2, '.cc-code', 'backup', 'change-log.md'));
  assert(/NEXT-F=F-1/.test(runWf(root2, ['next-batch', '--role', 'architect']).stdout), '空台账从 F-1');
});

test('write: append-log 追加 / 同 F 号拒绝 / 整行相同幂等', () => {
  const root = makeProject();
  const cells = 'F-8|2026-11-06|L1|prd.md|登录|新增手机号登录|共存|—';
  const a = ['append-log', '--role', 'pm', '--cells', cells];
  assertEq(runWf(root, a).status, 0, '追加成功');
  const r2 = runWf(root, ['append-log', '--role', 'pm', '--cells', 'F-8|2026-11-07|L2|ux.md|登录|别的改动|共存|—']);
  assertEq(r2.status, 1, '同 F 号不同内容拒绝');
  assertEq(runWf(root, a).status, 0, '整行相同幂等跳过');
  const log = fs.readFileSync(path.join(root, '.cc-code', 'backup', 'change-log.md'), 'utf8');
  assertEq((log.match(/F-8/g) || []).length, 1, '只落一行');
  const r3 = runWf(root, ['append-log', '--role', 'uiux', '--cells', 'F-9|2026-11-06|L1|prd.md|登录|x|共存|—']);
  assertEq(r3.status, 1, '日志行跟随来源文件角色');
});

test('write: retire-lines 先原文入 backup/retired 再从 active 移除', () => {
  const root = makeProject();
  const linesFile = path.join(TMP, `lines-${n}.txt`);
  fs.writeFileSync(linesFile, '* 超长邮箱截断显示\n| 登录→看板 | 成功 | 会话 | 回登录 |');
  const r = runWf(root, ['retire-lines', '--role', 'uiux', '--file', 'ux.md', '--lines-file', linesFile]);
  assertEq(r.status, 0, `exit ${r.stdout}${r.stderr}`);
  const ux = rd(root, 'ux.md');
  assert(!ux.includes('超长邮箱截断显示'), 'active 已移除');
  const retired = fs.readFileSync(path.join(root, '.cc-code', 'backup', 'retired', 'ux.md'), 'utf8');
  assert(retired.includes('* 超长邮箱截断显示'), 'retired 原文保留');
  assert(retired.includes('| 登录→看板 | 成功 | 会话 | 回登录 |'), 'retired 原文保留 2');
  assert(/retired \d{4}-\d{2}-\d{2} role=uiux/.test(retired), '带日期与来源标记');
  const r2 = runWf(root, ['retire-lines', '--role', 'uiux', '--file', 'ux.md', '--lines-file', linesFile]);
  assertEq(r2.status, 1, '行已不存在→整体拒绝');
});

test('write: plan-lock 拒绝 active 写、放行 runtime/backup 写', () => {
  const root = makeProject();
  fs.mkdirSync(path.join(root, '.cc-code', '.runtime'), { recursive: true });
  fs.writeFileSync(path.join(root, '.cc-code', '.runtime', 'plan-lock'), '');
  const before = rd(root, 'prd.md');
  const r = runWf(root, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--stdin'], 'x');
  assertEq(r.status, 1, 'active 写被拒');
  assert(/plan-lock/.test(r.stdout), r.stdout);
  assertEq(rd(root, 'prd.md'), before, '文件未变');
  assertEq(runWf(root, ['append-log', '--role', 'pm', '--cells', 'F-8|2026-11-06|L1|prd.md|登录|x|共存|—']).status, 0, 'change-log 放行');
  assertEq(runWf(root, ['next-batch', '--role', 'architect']).status, 0, '只读放行');
});

test('write: 非法 UTF-8 的 stdin 内容拒绝写入', () => {
  const root = makeProject();
  const before = rd(root, 'prd.md');
  const r = runWf(root, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--stdin'], Buffer.from([0x61, 0xff, 0x62]));
  assertEq(r.status, 1, 'exit');
  assert(/UTF-8/.test(r.stdout), r.stdout);
  assertEq(rd(root, 'prd.md'), before, '拒绝后原文件不变');
});

test('write: 不再接受 --content-file（零草稿，内容只走 stdin）', () => {
  const root = makeProject();
  const r = runWf(root, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--content-file', path.join(TMP, 'none.md')]);
  assert(r.status !== 0, `应非 0 退出，实际 ${r.status}`);
  assert(/--stdin/.test(r.stdout + r.stderr), r.stdout + r.stderr);
});

test('write: 备份每个文件只滚动保留最近 3 份', () => {
  const root = makeProject();
  for (let i = 0; i < 5; i++) {
    const r = runWf(root, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--stdin'], `第${i}版。`);
    assertEq(r.status, 0, `写入 ${i} ${r.stdout}${r.stderr}`);
  }
  const bak = fs.readdirSync(path.join(root, '.cc-code', '.runtime', 'spec-write', 'backups')).filter((f) => f.includes('prd.md'));
  assertEq(bak.length, 3, `备份应滚动留 3 份，实际 ${bak.length}`);
});

test('write: active 写成功后自动跑 spec-lint draft 并回报', () => {
  const root = makeProject();
  const r = runWf(root, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--stdin'], '新规则。');
  assertEq(r.status, 0, r.stdout);
  assert(/LINT-DRAFT LINT=/.test(r.stdout), `缺 lint 回报: ${r.stdout}`);
  const root2 = makeProject();
  fs.writeFileSync(path.join(root2, '.cc-code', 'active', 'ux.md'),
    rd(root2, 'ux.md').replace(/\| U-LG\.1\.m \|.*\n/, ''));
  const r2 = runWf(root2, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--stdin'], '新规则。');
  assert(/LINT-DRAFT LINT=fail/.test(r2.stdout), 'lint 结果如实回报失败: ' + r2.stdout);
  assertEq(r2.status, 0, '写成功不被 lint 失败回滚');
});

test('write: 用法错误退出 2', () => {
  const root = makeProject();
  assertEq(runWf(root, ['bogus-cmd', '--role', 'pm']).status, 2, '未知子命令');
  assertEq(runWf(root, ['next-batch']).status, 2, '缺 --role');
  assertEq(runWf(root, ['set-status', '--role', 'pm', '--file', 'prd.md', '--field', 'x', '--value', 'y']).status, 1, 'set-status 不支持 prd');
});

test('write: 并发写同一文件不同小节零丢失（2 进程 × 20 轮）', () => {
  const root = makeProject();
  const file = 'ux.md';
  let lost = 0, badExit = 0;
  for (let round = 1; round <= 20; round++) {
    const a = { args: ['replace-section', '--role', 'uiux', '--file', file, '--heading', '二、页面：登录页', '--stdin', '--no-lint'], stdin: `并发乙-${round}。\n` };
    const b = { args: ['replace-section', '--role', 'uiux', '--file', file, '--heading', '三、跨页流转', '--stdin', '--no-lint'], stdin: `并发丙-${round}。\n` };
    const r = runConcurrent(root, a, b);
    const exits = (r.stdout.match(/PAIR-EXIT (\d+) (\d+)/) || []).slice(1);
    if (exits.length !== 2 || exits.some((x) => x !== '0')) badExit++;
    const t = rd(root, file);
    if (!t.includes(`并发乙-${round}`) || !t.includes(`并发丙-${round}`)) lost++;
  }
  console.log(`  并发 20 轮：丢失=${lost} 非零退出=${badExit}`);
  assertEq(lost, 0, '并发写丢失次数必须为 0');
  assertEq(badExit, 0, '并发写不应出现非零退出');
});

test('write: 台账每次成功写入一行，含时间/角色/文件/操作/前后哈希', () => {
  const root = makeProject();
  const before0 = rd(root, 'prd.md');
  const r1 = runWf(root, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--stdin', '--no-lint'], '第一版。');
  assertEq(r1.status, 0, `w1 ${r1.stdout}${r1.stderr}`);
  const after1 = rd(root, 'prd.md');
  const table = '| 模块码 | 模块 | 优先级 | 依赖模块 | 状态 |\n| :-- | :-- | :-- | :-- | :-- |\n| 登录 | 登录 | P0 | — | 待做 |';
  const r2 = runWf(root, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '一、模块清单', '--stdin', '--no-lint'], table);
  assertEq(r2.status, 0, `w2 ${r2.stdout}${r2.stderr}`);
  const after2 = rd(root, 'prd.md');
  const raw = fs.readFileSync(path.join(root, '.cc-code', '.runtime', 'spec-write', 'ledger.jsonl'), 'utf8');
  const ledger = raw.trim().split('\n').map((l) => JSON.parse(l));
  assertEq(ledger.length, 2, '两次写入应有 2 行台账');
  assertEq(ledger[0].role, 'pm', '角色');
  assertEq(ledger[0].file, '.cc-code/active/prd.md', '文件');
  assertEq(ledger[0].action, 'replace-section', '操作');
  assert(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(ledger[0].time), `时间 ISO: ${ledger[0].time}`);
  assertEq(ledger[0].before, sha256(before0), '第一行改前哈希');
  assertEq(ledger[0].after, sha256(after1), '第一行改后哈希');
  assertEq(ledger[1].before, sha256(after1), '第二行改前=第一行改后');
  assertEq(ledger[1].after, sha256(after2), '第二行改后哈希');
  assert(ledger[0].after !== ledger[0].before, '改前改后哈希不同');
});

test('write: 抢锁超时打印 REFUSED 且退出 1，文件不动', () => {
  const root = makeProject();
  const fp = path.join(root, '.cc-code', 'active', 'prd.md');
  const lockPath = lockPathOf(root, fp);
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, ts: Date.now() }));
  const before = rd(root, 'prd.md');
  const t0 = Date.now();
  const r = runWf(root, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--stdin', '--no-lint'], '不应写入。');
  const elapsed = Date.now() - t0;
  assertEq(r.status, 1, `退出码 ${r.status} ${r.stdout}${r.stderr}`);
  assert(/REFUSED .*抢锁超时/.test(r.stdout), `缺 REFUSED 抢锁超时: ${r.stdout}`);
  assert(elapsed >= 4800, `应等待约 5 秒，实际 ${elapsed}ms`);
  assertEq(rd(root, 'prd.md'), before, '超时拒绝后文件未变');
});

test('write: 死亡进程残留锁被接管；锁粒度=单文件', () => {
  const root = makeProject();
  const prd = path.join(root, '.cc-code', 'active', 'prd.md');
  const staleLock = lockPathOf(root, prd);
  fs.mkdirSync(path.dirname(staleLock), { recursive: true });
  fs.writeFileSync(staleLock, JSON.stringify({ pid: 999999, ts: Date.now() }));
  const t0 = Date.now();
  const r1 = runWf(root, ['replace-section', '--role', 'uiux', '--file', 'ux.md', '--heading', '三、跨页流转', '--stdin', '--no-lint'], '别的文件不受影响。');
  assertEq(r1.status, 0, `锁粒度：prd.md 的锁不该挡住 ux.md\n${r1.stdout}${r1.stderr}`);
  assert(Date.now() - t0 < 2000, '不同文件不应等待锁');
  const r2 = runWf(root, ['replace-section', '--role', 'pm', '--file', 'prd.md', '--heading', '二、登录规则', '--stdin', '--no-lint'], '接管残留锁后写入。');
  assertEq(r2.status, 0, `残留锁应被接管\n${r2.stdout}${r2.stderr}`);
  assert(rd(root, 'prd.md').includes('接管残留锁后写入。'), '写入成功');
  assert(!fs.existsSync(staleLock), '写完后锁已释放');
});

test('lint: 目录化结构提示 spec-check，旧单文件缺失不报错', () => {
  const root = path.join(TMP, `dirs-${++n}`);
  const A = path.join(root, '.cc-code', 'active');
  const w = (rel, text) => {
    const fp = path.join(A, rel);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, text, 'utf8');
  };
  w('global/prd.md', '# 全局需求\n\n## 一、模块清单\n\n| 模块码 | 模块 | 优先级 | 依赖模块 | 状态 |\n| :-- | :-- | :-- | :-- | :-- |\n| CONF | 配置管理 | P0 | — | 已锁定 |\n');
  w('modules/CONF-配置管理/prd.md', '# 模块需求\n\n| 编号 | 断言 |\n| :-- | :-- |\n| A-CONF-1 | 保存后立即可读。 |\n');
  w('pages/CF-配置页/ux.md', '# 页面：配置页\n\n> 所属模块：CONF\n');
  const r = runL(root);
  assertEq(r.status, 0, `目录化结构不应因旧单文件缺失失败\n${r.stdout}`);
  assert(/spec-check/.test(r.stdout), `应提示跑 spec-check：${r.stdout}`);
  assert(!/文件不存在/.test(r.stdout), r.stdout);
});

test('lint: 目录化结构跳过 testid 全局唯一性（交 spec-check），旧结构仍查', () => {
  const DUPS = '# ux\n\n## 元素清单\n\n| 序号 | 元素 | 类型 | testid | 点击后期望 | 适用态 |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n| 1 | 甲 | button | dup-id | 甲 | i |\n| 2 | 乙 | button | dup-id | 乙 | i |\n';
  const root = path.join(TMP, `dirs-${++n}`);
  const A = path.join(root, '.cc-code', 'active');
  fs.mkdirSync(path.join(A, 'modules'), { recursive: true });
  fs.mkdirSync(path.join(A, 'global'), { recursive: true });
  fs.writeFileSync(path.join(A, 'global', 'ux.md'), DUPS, 'utf8');
  const dirRes = runL(root, ['--only', 'ux']);
  assertEq(dirRes.status, 0, `目录化结构不应查跨文件 testid 唯一性\n${dirRes.stdout}`);
  assert(!/testid「dup-id」.*重复/.test(dirRes.stdout), dirRes.stdout);

  const legacy = path.join(TMP, `dirs-${++n}`);
  const LA = path.join(legacy, '.cc-code', 'active');
  fs.mkdirSync(LA, { recursive: true });
  fs.writeFileSync(path.join(LA, 'ux.md'), DUPS, 'utf8');
  const legacyRes = runL(legacy, ['--only', 'ux']);
  assertEq(legacyRes.status, 1, '旧结构仍应报 testid 重复');
  assert(/testid「dup-id」.*重复/.test(legacyRes.stdout), legacyRes.stdout);
});

console.log(`\nRESULT pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
