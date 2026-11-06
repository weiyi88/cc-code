import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const script = path.resolve('scripts/ui-check.mjs');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-ui-check-'));
let pass = 0;
let fail = 0;

function mkProj(name, design) {
  const root = path.join(base, name);
  fs.mkdirSync(path.join(root, '.cc-code', 'active'), { recursive: true });
  if (design != null) fs.writeFileSync(path.join(root, '.cc-code', 'active', 'design.md'), design, 'utf8');
  return root;
}
function run(root, extra = []) {
  const r = spawnSync(process.execPath, [script, root, ...extra], { encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}\n  ${detail.split('\n').join('\n  ')}`); }
}

const GOOD_PAIR = `
## 二、色彩

### 2.1 中性色阶

| 名称 | 亮色值 | 暗色值 | 用途 | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| 页面背景 | #FAFAF7 | #111111 | | |
| 主要文字 | #1A1A1A | #F5F5F0 | | |

### 2.2 主色与强调色

| 角色 | 亮色值 | 暗色值 | 面积上限 | 用途 |
| :--- | :--- | :--- | :--- | :--- |
| 品牌主色 | #0F62FE | #4589FF | | |
| 强调色（全站只 1 个） | #FF0000 | #FF0000 | | |

### 2.3 语义色

| 语义 | 亮色值 | 暗色值 | 用途 |
| :--- | :--- | :--- | :--- |
| 成功 | #24A148 | #42BE65 | |
| 危险 | #DA1E28 | #FF7D79 | |

### 2.6 文字与底色配对表

| 前景 | 背景 | 明 / 暗 | 用途 | 实算对比度 | 门槛档 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 主要文字 #1A1A1A | 页面背景 #FAFAF7 | 亮 | 正文 | 15.9 : 1 | 正文 |
| 次要文字 #565656 | 页面背景 #FAFAF7 | 亮 | 辅助 | 7.0 : 1 | 正文 |
| 标题 #767676 | 页面背景 #FAFAF7 | 亮 | 大标题 | 4.3 : 1 | 大字 |
| 禁用文字 #AAAAAA | 页面背景 #FAFAF7 | 亮 | 禁用态 | 2.3 : 1 | 禁用豁免 |
`;

const CONTRAST_FAIL = `
## 二、色彩

### 2.6 文字与底色配对表

| 前景 | 背景 | 明 / 暗 | 用途 | 实算对比度 | 门槛档 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 正文 #999999 | 底色 #FFFFFF | 亮 | 正文 | 2.7 : 1 | 正文 |
`;

const HSL_RADII = `
## 五、形状与深度

### 5.1 圆角阶

| 名称 | 值 | 用途 |
| :--- | :--- | :--- |
| 小 | 4px | |
| 中 | 8px | |
| 大 | 12px | |
| 超大 | 16px | |

### 5.2 阴影阶

| 名称 | 值（含色调与透明度） | 用途 |
| :--- | :--- | :--- |
| 低 | 0 2px 4px rgba(0,0,0,0.30) | |
`;

const DRAFT_DESIGN = GOOD_PAIR + HSL_RADII;

{
  const root = mkProj('contrast', CONTRAST_FAIL);
  const draft = run(root);
  check('draft 对比度不足只记 warning 且退出 0',
    draft.code === 0 && draft.out.includes('WARNING VH-01.11|') && draft.out.includes('对比度 2.85:1') && draft.out.includes('≥4.5:1（正文）') && /UI-LINT=ok errors=0 warnings=1/.test(draft.out), draft.out);
  const gate = run(root, ['--mode', 'gate']);
  check('gate 对比度不足判 error 且退出 1',
    gate.code === 1 && gate.out.includes('VIOLATION VH-01.11|') && gate.out.includes('对比度 2.85:1') && /UI-LINT=fail errors=1 warnings=0/.test(gate.out), gate.out);
}

{
  const root = mkProj('pairs', GOOD_PAIR);
  const gate = run(root, ['--mode', 'gate']);
  check('正文达标 / 大字门槛 3:1 / 禁用豁免均放行', !gate.out.includes('VH-01.11'), gate.out);
  check('强调色过饱和判 VH-01.03', gate.out.includes('VH-01.03|') && gate.out.includes('#FF0000 饱和度 100% 亮度 50%'), gate.out);
  check('双强调色簇判 VH-01.02', gate.out.includes('VH-01.02|') && gate.out.includes('强调色 2 簇'), gate.out);
}

{
  const root = mkProj('shapes', GOOD_PAIR + HSL_RADII);
  const gate = run(root, ['--mode', 'gate']);
  check('非零圆角 4 档判 VH-01.08', gate.out.includes('非零圆角 4 档') && gate.out.includes('4 / 8 / 12 / 16px'), gate.out);
  check('纯黑阴影 alpha≥0.2 判 VH-01.08', gate.out.includes('纯黑阴影 rgba(0,0,0,0.30)'), gate.out);
  check('VH-01.08 恰两条', (gate.out.match(/VH-01\.08/g) || []).length === 2, gate.out);
}

{
  const root = mkProj('src', DRAFT_DESIGN);
  fs.mkdirSync(path.join(root, 'src', 'pages'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src', 'theme'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'theme', 'tokens.css'), '.t { color: #123456; }\n', 'utf8');
  fs.writeFileSync(path.join(root, 'src', 'app.css'), '.a { color: #ff0000; transition: all 200ms; }\n.b { z-index: 9999; }\n', 'utf8');
  fs.writeFileSync(path.join(root, 'src', 'anim.css'), '@keyframes slide {\n  from {\n    left: 0;\n  }\n}\n', 'utf8');
  fs.writeFileSync(path.join(root, 'src', 'page.html'), '<!-- TODO: 替换 -->\n<p>Lorem ipsum dolor sit amet.</p>\n<button data-testid="nav-icon">🚀</button>\n', 'utf8');
  fs.writeFileSync(path.join(root, 'src', 'ok.js'), '// TODO: 说明注释\nconst ok = 1;\n', 'utf8');
  const gate = run(root, ['--mode', 'gate', '--source', 'src/app.css,src/page.html,src/anim.css,src/ok.js', '--source', 'src/pages', '--theme', 'src/theme']);
  check('主题外颜色字面量判 VH-02.03', gate.out.includes('VH-02.03|src/app.css:1|') && gate.out.includes('颜色字面量 #ff0000'), gate.out);
  check('主题内颜色豁免', !gate.out.includes('VH-02.03|src/theme'), gate.out);
  check('transition all 与 z-index 9999 判 VH-02.04',
    gate.out.includes('VH-02.04|src/app.css:1|') && gate.out.includes('transition 写 all')
    && gate.out.includes('VH-02.04|src/app.css:2|') && gate.out.includes('z-index 9999'), gate.out);
  check('keyframes 布局属性判 VH-02.04', gate.out.includes('VH-02.04|src/anim.css:') && gate.out.includes('动画改布局属性 left'), gate.out);
  check('Lorem 判 VH-07.02，注释 TODO 放行',
    gate.out.includes('VH-07.02|src/page.html:2|') && gate.out.includes('占位内容 Lorem') && (gate.out.match(/VH-07\.02/g) || []).length === 1, gate.out);
  check('emoji 当图标判 VH-07.01', gate.out.includes('VH-07.01|src/page.html:3|') && gate.out.includes('emoji「🚀」'), gate.out);
}

{
  const root = mkProj('enc', null);
  fs.writeFileSync(path.join(root, '.cc-code', 'active', 'design.md'), Buffer.from([0x23, 0xff, 0xfe, 0x0a]));
  const draft = run(root);
  check('非法 UTF-8 记 error 且退出 1',
    draft.code === 1 && draft.out.includes('UI-ENC|') && draft.out.includes('字节序列不是合法 UTF-8') && /UI-LINT=fail errors=1/.test(draft.out), draft.out);
}

{
  const root = mkProj('rt', DRAFT_DESIGN);
  const cmd = `node -e "require('fs').writeFileSync(process.env.UI_CHECK_OUTPUT, JSON.stringify([{rule:'VH-09.01',file:'index.html',actual:'scrollWidth 1500 > clientWidth 1440',allowed:'无横向溢出',passed:false},{rule:'VH-09.02',file:'index.html',actual:'axe 0 serious',allowed:'0',passed:true},{rule:'VH-09.04',file:'m.html:12',actual:'缺 viewport meta',allowed:'声明 viewport',passed:false}]))"`;
  const gate = run(root, ['--mode', 'gate', '--runtime-command', cmd]);
  check('runtime passed=false 归一为违规（带行号文件保留行号）',
    gate.code === 1 && gate.out.includes('VH-09.01|index.html:0|') && gate.out.includes('scrollWidth 1500 > clientWidth 1440|无横向溢出')
    && gate.out.includes('VH-09.04|m.html:12|'), gate.out);
  check('runtime passed=true 不进违规', (gate.out.match(/VH-09/g) || []).length === 2, gate.out);
}

{
  const root = mkProj('empty', null);
  const draft = run(root);
  check('draft 缺 design 只警告退出 0', draft.code === 0 && draft.out.includes('WARNING UI-INPUT|') && /UI-LINT=ok errors=0 warnings=1/.test(draft.out), draft.out);
  const gate = run(root, ['--mode', 'gate']);
  check('gate 缺 design 判 error 退出 1', gate.code === 1 && gate.out.includes('VIOLATION UI-INPUT|'), gate.out);
}

fs.rmSync(base, { recursive: true, force: true });
console.log(`RESULT pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
