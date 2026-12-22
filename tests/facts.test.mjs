import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tempProject, seedPrd, node, write, INDEX, MODULE } from './helpers.mjs';

const git = (d, ...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: d, encoding: 'utf8' });

function snapshot(dir) {
  const out = [];
  const walk = rel => {
    const abs = path.join(dir, rel);
    for (const e of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (!rel && e.name === '.git') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else out.push(r);
    }
  };
  walk('');
  return out.join('\n');
}

function seedFactsPrd(d) {
  seedPrd(d, {
    '_index.md': INDEX([
      ['COM', '公共', '-', 'package.json, src/styles/', '已完成'],
      ['LG', '登录', 'COM', 'src/login/', '待开发'],
      ['OR', '订单', 'LG', 'src/order/', '待开发'],
      ['XG', '挂起模块', 'LG', 'src/xg/', '挂起'],
    ]),
    'COM-公共.md': MODULE('COM', '公共'),
    'LG-登录.md': MODULE('LG', '登录'),
    'OR-订单.md': MODULE('OR', '订单'),
    'XG-挂起模块.md': MODULE('XG', '挂起模块'),
  });
}

function baseProject() {
  const d = tempProject({ init: false });
  seedFactsPrd(d);
  write(d, '.gitignore', 'dist/\n');
  write(d, 'src/login/page.tsx', 'UNIQUE_CONTENT_MARKER\n');
  write(d, 'src/styles/a.css', 'body {}\n');
  write(d, 'README.md', 'readme\n');
  write(d, 'CLAUDE.md', 'claude\n');
  write(d, 'src/login/id_rsa', 'secret\n');
  write(d, 'secrets/api.pem', 'secret\n');
  write(d, 'config/credentials.yml', 'secret\n');
  write(d, '.env', 'SECRET=1\n');
  write(d, '.env.local', 'SECRET=2\n');
  write(d, '.claude/settings.json', '{}\n');
  write(d, 'AGENTS.md', 'never list\n');
  write(d, 'nested/AGENTS.md', 'never list\n');
  write(d, 'dist/ignored.js', 'ignored\n');
  git(d, 'add', 'package.json', '.gitignore', 'README.md', 'CLAUDE.md', 'src/login/page.tsx', 'src/styles/a.css');
  git(d, 'commit', '-qm', 'files');
  write(d, 'src/login/new.ts', 'new\n');
  return d;
}

test('事实索引：实时列出 Git 跟踪与未忽略文件，排除敏感/点文件/.cc-code/AGENTS.md，给模块与归属，不读内容不写文件', () => {
  const d = baseProject();
  const before = snapshot(d);
  const indexBefore = fs.readFileSync(path.join(d, '.git/index'));
  const r = node('facts.mjs', [], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /项目事实索引（只读，实时重建）/);
  assert.match(r.out, /仅 Git 已跟踪与未忽略文件名，不读业务文件内容/);
  assert.match(r.out, /排除点文件\/点目录、\.cc-code、AGENTS\.md、敏感路径/);
  assert.match(r.out, /排除（仅计数，不列名）：点\/隐藏 4、\.cc-code 5、AGENTS\.md 2、敏感 3/);
  assert.match(r.out, /文件：total=6 shown=6 truncated=no unowned=2（索引内 6）/);
  assert.match(r.out, /\| COM \| 公共 \| - \| LG \| package\.json、src\/styles\/ \| 已完成 \| 2 \|/);
  assert.match(r.out, /\| LG \| 登录 \| COM \| OR、XG \| src\/login\/ \| 待开发 \| 2 \|/);
  assert.match(r.out, /\| OR \| 订单 \| LG \| - \| src\/order\/ \| 待开发 \| 0 \|/);
  assert.match(r.out, /\| XG \| 挂起模块 \| LG \| - \| src\/xg\/ \| 挂起 \| 0 \|/);
  assert.match(r.out, /- package\.json → COM/);
  assert.match(r.out, /- src\/styles\/a\.css → COM/);
  assert.match(r.out, /- src\/login\/page\.tsx → LG/);
  assert.match(r.out, /- src\/login\/new\.ts → LG/);
  assert.match(r.out, /- README\.md → 无主/);
  assert.match(r.out, /- CLAUDE\.md → 无主/);
  assert.ok(!r.out.includes('UNIQUE_CONTENT_MARKER'), '不应输出业务文件内容');
  const fileLines = r.out.split('\n').filter(l => l.startsWith('- '));
  for (const bad of ['.env', '.gitignore', '.claude', '.cc-code', 'AGENTS.md', 'id_rsa', 'api.pem', 'credentials.yml', 'dist/ignored.js']) {
    assert.ok(!fileLines.some(l => l.includes(bad)), `不应列出 ${bad}`);
  }
  const r2 = node('facts.mjs', ['--module', 'LG'], d);
  const r3 = node('facts.mjs', ['--path', 'README.md'], d);
  assert.equal(r2.code, 0, r2.out);
  assert.equal(r3.code, 0, r3.out);
  assert.equal(snapshot(d), before, 'facts.mjs 不得写文件');
  assert.deepEqual(fs.readFileSync(path.join(d, '.git/index')), indexBefore, 'facts.mjs 不得改动 Git 索引');
  assert.ok(!fs.existsSync(path.join(d, '.cc-code/.runtime')), 'facts.mjs 不得创建运行目录');
});

test('事实索引：按模块过滤并计算反向影响，公共模块升级全量，挂起模块单列', () => {
  const d = baseProject();
  const lg = node('facts.mjs', ['--module', 'LG'], d);
  assert.equal(lg.code, 0, lg.out);
  assert.match(lg.out, /筛选：模块=LG/);
  assert.match(lg.out, /\| LG \| 登录 \| COM \| OR、XG \|/);
  assert.ok(!/^\| COM \|/m.test(lg.out));
  assert.match(lg.out, /- src\/login\/page\.tsx → LG/);
  assert.ok(!lg.out.includes('- README.md'));
  assert.match(lg.out, /文件：total=2 shown=2 truncated=no unowned=0/);
  assert.match(lg.out, /SEEDS=LG/);
  assert.match(lg.out, /AFFECTED=LG,OR/);
  assert.match(lg.out, /ESCALATE=no/);
  assert.match(lg.out, /SUSPENDED=XG/);

  const com = node('facts.mjs', ['--module', 'COM'], d);
  assert.equal(com.code, 0, com.out);
  assert.match(com.out, /SEEDS=COM/);
  assert.match(com.out, /AFFECTED=COM,LG,OR/);
  assert.match(com.out, /ESCALATE=yes/);
  assert.match(com.out, /ESCALATE_REASON=公共模块/);
  assert.match(com.out, /SUSPENDED=XG/);

  const unknown = node('facts.mjs', ['--module', 'ZZ'], d);
  assert.notEqual(unknown.code, 0);
  assert.match(unknown.out, /模块表里没有：ZZ/);
});

test('事实索引：按路径过滤，路径归属映射种子，无主/公共升级，未索引路径仍可按写入前缀归属', () => {
  const d = baseProject();
  let r = node('facts.mjs', ['--path', 'src/login'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /筛选：路径=src\/login/);
  assert.match(r.out, /文件：total=2 shown=2 truncated=no unowned=0/);
  assert.match(r.out, /SEEDS=LG/);
  assert.match(r.out, /AFFECTED=LG,OR/);
  assert.match(r.out, /ESCALATE=no/);
  assert.ok(!r.out.includes('- README.md'));

  r = node('facts.mjs', ['--path', 'README.md'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /文件：total=1 shown=1 truncated=no unowned=1/);
  assert.match(r.out, /SEEDS=（无）/);
  assert.match(r.out, /AFFECTED=COM,LG,OR/);
  assert.match(r.out, /ESCALATE=yes/);
  assert.match(r.out, /ESCALATE_REASON=无主路径/);
  assert.match(r.out, /UNOWNED=README\.md/);

  r = node('facts.mjs', ['--path', 'src/styles/a.css'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /SEEDS=COM/);
  assert.match(r.out, /ESCALATE=yes/);
  assert.match(r.out, /ESCALATE_REASON=公共模块/);
  assert.match(r.out, /AFFECTED=COM,LG,OR/);

  r = node('facts.mjs', ['--path', 'src/order/not-in-index.ts'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /文件：total=0 shown=0 truncated=no unowned=0/);
  assert.match(r.out, /SEEDS=OR/);
  assert.match(r.out, /AFFECTED=OR/);
  assert.match(r.out, /ESCALATE=no/);

  r = node('facts.mjs', ['--path', '.env'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /路径参数已排除=1/);
  assert.ok(!r.out.includes('.env'));
  assert.match(r.out, /文件：total=0 shown=0/);
});

test('事实索引：数量截断明确，--limit 边界可校验', () => {
  const d = baseProject();
  for (let i = 0; i < 12; i++) write(d, `src/login/extra${i}.ts`, 'x\n');
  const r = node('facts.mjs', ['--path', 'src/login', '--limit', '5'], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /文件：total=14 shown=5 truncated=yes unowned=0（索引内 18）/);
  assert.match(r.out, /…另有 9 个文件已截断（--limit 当前 5，上限 200）/);
  const fileLines = r.out.split('\n').filter(l => l.startsWith('- '));
  assert.equal(fileLines.length, 5);

  for (const bad of ['0', '201', 'abc']) {
    const e = node('facts.mjs', ['--limit', bad], d);
    assert.notEqual(e.code, 0);
    assert.match(e.out, /--limit 需/);
  }
});

test('事实索引：模块表超过上限时明确截断', () => {
  const d = tempProject({ init: false });
  const rows = [];
  const files = { '_index.md': '' };
  for (let i = 0; i < 52; i++) {
    const code = `M${i}`;
    rows.push([code, `模块${i}`, '-', `src/m${i}/`, '待开发']);
    files[`${code}-模块${i}.md`] = MODULE(code, `模块${i}`);
  }
  files['_index.md'] = INDEX(rows);
  seedPrd(d, files);
  const r = node('facts.mjs', [], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /模块：total=52 shown=50 truncated=yes/);
  assert.match(r.out, /…另有 2 个模块已截断（模块上限 50）/);
  const tableRows = r.out.split('\n').filter(l => /^\| M\d+ \|/.test(l));
  assert.equal(tableRows.length, 50);
});

test('事实索引：非 Git 目录降级明确，缺 PRD 不报错，lint 未过时降级读模块表', () => {
  const noGit = tempProject({ git: false, init: false });
  seedPrd(noGit);
  const ng = node('facts.mjs', [], noGit);
  assert.equal(ng.code, 0, ng.out);
  assert.match(ng.out, /文件：不可用/);
  assert.match(ng.out, /模块：total=2 shown=2 truncated=no/);

  const noPrd = tempProject({ init: false });
  const np = node('facts.mjs', [], noPrd);
  assert.equal(np.code, 0, np.out);
  assert.match(np.out, /模块：不可用（缺少 \.cc-code\/prd\/_index\.md）/);
  assert.match(np.out, /文件：total=1 shown=1/);

  const bad = tempProject({ init: false });
  seedPrd(bad, {
    '_index.md': INDEX(),
    'COM-公共.md': MODULE('COM', '公共'),
    'LG-登录.md': MODULE('LG', '登录', [['出错']]),
  });
  const br = node('facts.mjs', [], bad);
  assert.equal(br.code, 0, br.out);
  assert.match(br.out, /模块：total=2 shown=2 truncated=no（降级：直接读 _index\.md 模块表/);
  assert.match(br.out, /\| LG \| 登录 \| COM \|/);
});
