import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PLUGIN, tempProject, bash } from './helpers.mjs';

test('新项目：目录、入口、宪法、.gitignore、权限白名单、版本戳、status.md', () => {
  const d = tempProject({ init: false });
  const r = bash('init.sh', [d], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /MODE=new/);
  for (const p of ['prd', 'test/check', 'plans', '.runtime']) assert.ok(fs.statSync(path.join(d, '.cc-code', p)).isDirectory());
  assert.equal(fs.readFileSync(path.join(d, 'CLAUDE.md'), 'utf8'), '# CLAUDE.md\n\n@.cc-code/CLAUDE.md\n');
  const entry = fs.readFileSync(path.join(d, '.cc-code/CLAUDE.md'), 'utf8');
  assert.match(entry, /## 四、生成项目零注释/);
  const gi = fs.readFileSync(path.join(d, '.gitignore'), 'utf8').split('\n');
  for (const l of ['.cc-code/.runtime/', '.cc-code/status.md', '.codegraph/', 'node_modules/']) assert.ok(gi.includes(l));
  const allow = JSON.parse(fs.readFileSync(path.join(d, '.claude/settings.json'), 'utf8')).permissions.allow;
  assert.deepEqual(allow, ['Skill(cc-code:agent-mvp)', 'Skill(cc-code:agent-feature)', 'Skill(cc-code:agent-uiux)', 'Skill(cc-code:check-fix)']);
  const pv = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8')).version;
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/.cc-code_version'), 'utf8').trim(), pv);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/status.md')));
  assert.match(r.out, /^PROFILE_INIT=created$/m);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, '.cc-code/profile.json'), 'utf8')), {});
});

test('profile.json 已存在时 init 不覆盖', () => {
  const d = tempProject({ init: false });
  fs.mkdirSync(path.join(d, '.cc-code'));
  fs.writeFileSync(path.join(d, '.cc-code/profile.json'), '{"workflow":{"fixRounds":5}}\n');
  const r = bash('init.sh', [d], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^PROFILE_INIT=exists$/m);
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/profile.json'), 'utf8'), '{"workflow":{"fixRounds":5}}\n');
});

test('已有 CLAUDE.md 与 settings.json：只追加引入行、只合并权限，不动原内容；重复运行幂等', () => {
  const d = tempProject({ init: false });
  fs.writeFileSync(path.join(d, 'CLAUDE.md'), '# 我的项目\n\n原有规则\n');
  fs.mkdirSync(path.join(d, '.claude'));
  fs.writeFileSync(path.join(d, '.claude/settings.json'), JSON.stringify({ model: 'x', permissions: { allow: ['Bash(npm test)'], deny: ['Read(.env)'] } }));
  bash('init.sh', [d], d);
  const r = bash('init.sh', [d], d);
  assert.match(r.out, /MODE=current/);
  assert.match(r.out, /SETTINGS=kept/);
  assert.equal(fs.readFileSync(path.join(d, 'CLAUDE.md'), 'utf8'), '# 我的项目\n\n原有规则\n\n@.cc-code/CLAUDE.md\n');
  const cfg = JSON.parse(fs.readFileSync(path.join(d, '.claude/settings.json'), 'utf8'));
  assert.equal(cfg.model, 'x');
  assert.deepEqual(cfg.permissions.deny, ['Read(.env)']);
  assert.equal(cfg.permissions.allow[0], 'Bash(npm test)');
  assert.equal(cfg.permissions.allow.length, 5);
  const gi = fs.readFileSync(path.join(d, '.gitignore'), 'utf8');
  assert.equal(gi.split('\n').filter(l => l === '.codegraph/').length, 1);
  assert.equal(gi.split('\n').filter(l => l === 'node_modules/').length, 1);
});

test('.gitignore 已有 /node_modules 等写法时不重复追加 node_modules/', () => {
  const d = tempProject({ init: false });
  fs.writeFileSync(path.join(d, '.gitignore'), '/node_modules\n');
  bash('init.sh', [d], d);
  bash('init.sh', [d], d);
  const gi = fs.readFileSync(path.join(d, '.gitignore'), 'utf8').split('\n');
  assert.equal(gi.filter(l => /node_modules/.test(l)).length, 1);
  assert.equal(gi.filter(l => l === '.cc-code/.runtime/').length, 1);
});

test('settings.json 不是合法 JSON 时不改动', () => {
  const d = tempProject({ init: false });
  fs.mkdirSync(path.join(d, '.claude'));
  fs.writeFileSync(path.join(d, '.claude/settings.json'), '{ 坏的');
  assert.match(bash('init.sh', [d], d).out, /SETTINGS=skipped/);
  assert.equal(fs.readFileSync(path.join(d, '.claude/settings.json'), 'utf8'), '{ 坏的');
});

test('只升不降：项目版本比插件新时拒绝且不改文件；旧版本则升级', () => {
  const d = tempProject();
  fs.writeFileSync(path.join(d, '.cc-code/.cc-code_version'), '99.0.0\n');
  const before = fs.readFileSync(path.join(d, '.cc-code/CLAUDE.md'), 'utf8');
  fs.writeFileSync(path.join(d, '.cc-code/CLAUDE.md'), `${before}改过`);
  const r = bash('init.sh', [d], d);
  assert.equal(r.code, 3);
  assert.match(fs.readFileSync(path.join(d, '.cc-code/CLAUDE.md'), 'utf8'), /改过$/);
  fs.writeFileSync(path.join(d, '.cc-code/.cc-code_version'), '1.0.0\n');
  assert.match(bash('init.sh', [d], d).out, /MODE=upgrade/);
});

test('空 git 仓库也能完整初始化（统计代码文件为空时不能中途退出）', () => {
  const d = tempProject({ git: false, init: false });
  execFileSync('git', ['init', '-q'], { cwd: d });
  const r = bash('init.sh', [d], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /INIT=ok/);
  assert.match(r.out, /CODE=empty/);
});

test('init.sh 零删除', () => {
  const src = fs.readFileSync(path.join(PLUGIN, 'scripts/init.sh'), 'utf8');
  assert.doesNotMatch(src, /(^|[\s;|&])rm\s/m);
});

test('--dry-run 新项目只读预览，不创建或修改任何文件', () => {
  const d = tempProject({ git: false, init: false });
  const r = bash('init.sh', ['--dry-run', d], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^INIT=dry-run$/m);
  assert.match(r.out, /^MODE=new$/m);
  assert.match(r.out, /^ROOT_CLAUDE=create$/m);
  assert.match(r.out, /^GITIGNORE_ADDED=4$/m);
  assert.match(r.out, /^SETTINGS=add 4$/m);
  assert.match(r.out, /^PROFILE_INIT=create$/m);
  assert.deepEqual(fs.readdirSync(d), []);
});

test('--dry-run 已有项目增量预览且不写入；安装时只补缺失权限并兼容现有规则', () => {
  const d = tempProject({ git: false, init: false });
  fs.mkdirSync(path.join(d, '.cc-code'));
  fs.mkdirSync(path.join(d, '.claude'));
  fs.writeFileSync(path.join(d, '.cc-code/.cc-code_version'), '1.0.0\n');
  fs.writeFileSync(path.join(d, '.cc-code/profile.json'), '{"workflow":{"fixRounds":5}}\n');
  fs.writeFileSync(path.join(d, 'CLAUDE.md'), '# 我的项目\n\n原有规则\n');
  fs.writeFileSync(path.join(d, '.gitignore'), 'node_modules/\n.codegraph/\n');
  const settings = {
    model: 'x',
    permissions: {
      allow: ['Bash(npm test)', 'Skill(cc-code:agent-mvp)'],
      deny: ['Skill(cc-code:agent-feature)'],
      ask: ['Skill(cc-code:check-fix)']
    }
  };
  fs.writeFileSync(path.join(d, '.claude/settings.json'), JSON.stringify(settings));
  const before = {
    claude: fs.readFileSync(path.join(d, 'CLAUDE.md'), 'utf8'),
    gitignore: fs.readFileSync(path.join(d, '.gitignore'), 'utf8'),
    settings: fs.readFileSync(path.join(d, '.claude/settings.json'), 'utf8'),
    profile: fs.readFileSync(path.join(d, '.cc-code/profile.json'), 'utf8')
  };

  const r = bash('init.sh', ['--dry-run', d], d);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^INIT=dry-run$/m);
  assert.match(r.out, /^MODE=upgrade$/m);
  assert.match(r.out, /^ROOT_CLAUDE=append$/m);
  assert.match(r.out, /^GITIGNORE_ADDED=2$/m);
  assert.match(r.out, /^SETTINGS=add 1$/m);
  assert.match(r.out, /^PROFILE_INIT=exists$/m);
  assert.equal(fs.readFileSync(path.join(d, 'CLAUDE.md'), 'utf8'), before.claude);
  assert.equal(fs.readFileSync(path.join(d, '.gitignore'), 'utf8'), before.gitignore);
  assert.equal(fs.readFileSync(path.join(d, '.claude/settings.json'), 'utf8'), before.settings);
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/profile.json'), 'utf8'), before.profile);
  for (const p of ['prd', 'test', 'plans', '.runtime', 'CLAUDE.md', 'status.md']) {
    assert.ok(!fs.existsSync(path.join(d, '.cc-code', p)), `预览不应创建 .cc-code/${p}`);
  }

  const a = bash('init.sh', [d], d);
  assert.equal(a.code, 0, a.out);
  assert.match(a.out, /SETTINGS=added 1/);
  const cfg = JSON.parse(fs.readFileSync(path.join(d, '.claude/settings.json'), 'utf8'));
  assert.equal(cfg.model, 'x');
  assert.deepEqual(cfg.permissions.allow, ['Bash(npm test)', 'Skill(cc-code:agent-mvp)', 'Skill(cc-code:agent-uiux)']);
  assert.deepEqual(cfg.permissions.deny, ['Skill(cc-code:agent-feature)']);
  assert.deepEqual(cfg.permissions.ask, ['Skill(cc-code:check-fix)']);
  assert.equal(fs.readFileSync(path.join(d, 'CLAUDE.md'), 'utf8'), '# 我的项目\n\n原有规则\n\n@.cc-code/CLAUDE.md\n');
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/profile.json'), 'utf8'), '{"workflow":{"fixRounds":5}}\n');
});

test('已有通配允许规则时不再重复添加 Skill 权限', () => {
  const d = tempProject({ git: false, init: false });
  fs.mkdirSync(path.join(d, '.claude'));
  fs.writeFileSync(path.join(d, '.claude/settings.json'), JSON.stringify({ permissions: { allow: ['Skill(cc-code:*)'] } }));
  const r = bash('init.sh', ['--dry-run', d], d);
  assert.match(r.out, /^SETTINGS=kept$/m);
  bash('init.sh', [d], d);
  const allow = JSON.parse(fs.readFileSync(path.join(d, '.claude/settings.json'), 'utf8')).permissions.allow;
  assert.deepEqual(allow, ['Skill(cc-code:*)']);
});

test('--dry-run 遇到项目版本比插件新时拒绝且不写文件', () => {
  const d = tempProject({ git: false, init: false });
  fs.mkdirSync(path.join(d, '.cc-code'));
  fs.writeFileSync(path.join(d, '.cc-code/.cc-code_version'), '99.0.0\n');
  const r = bash('init.sh', ['--dry-run', d], d);
  assert.equal(r.code, 3);
  assert.deepEqual(fs.readdirSync(d), ['.cc-code']);
});
