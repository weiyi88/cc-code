import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN } from './helpers.mjs';

const SKILLS = fs.readdirSync(path.join(PLUGIN, 'skills')).filter(d => fs.existsSync(path.join(PLUGIN, 'skills', d, 'SKILL.md')));
const AUTO = ['agent-mvp', 'agent-feature', 'agent-uiux', 'check-fix'];
const EXPECTED = ['init', 'plan-mvp', 'plan-feature', 'plan-debug', ...AUTO, 'pr', 'deploy', 'version', 'just-do-it', 'login_auto', 'project_resume', 'short'];

function front(name) {
  const t = fs.readFileSync(path.join(PLUGIN, 'skills', name, 'SKILL.md'), 'utf8');
  const m = t.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, `${name} 缺 frontmatter`);
  return { raw: m[1], body: t.slice(m[0].length), text: t };
}

test('skill 清单：三条链路 + 自动执行器 + 工具 skill，一个不少、一个不多', () => {
  assert.deepEqual([...SKILLS].sort(), [...EXPECTED].sort());
});

test('自动串联的 skill 不能带 disable-model-invocation；开发者运行的必须带', () => {
  for (const s of SKILLS) {
    const f = front(s);
    assert.match(f.raw, new RegExp(`^name: ${s}$`, 'm'), s);
    const gated = /^disable-model-invocation: true$/m.test(f.raw);
    assert.equal(gated, !AUTO.includes(s), `${s} 的调用闸门不对`);
  }
});

test('plan-* 可以进出规划模式并调用后续 skill；agent-* 与 check-fix 可以用 Workflow', () => {
  for (const s of ['plan-mvp', 'plan-feature', 'plan-debug']) {
    const f = front(s).raw;
    for (const t of ['EnterPlanMode', 'ExitPlanMode', 'Skill', 'AskUserQuestion']) assert.match(f, new RegExp(t), `${s} 缺 ${t}`);
  }
  for (const s of AUTO) assert.match(front(s).raw, /Workflow/, s);
});

test('skill、agent、references 里引用的插件文件都存在', () => {
  const files = [
    ...SKILLS.map(s => path.join(PLUGIN, 'skills', s, 'SKILL.md')),
    ...fs.readdirSync(path.join(PLUGIN, 'agents')).map(f => path.join(PLUGIN, 'agents', f)),
    ...fs.readdirSync(path.join(PLUGIN, 'references')).map(f => path.join(PLUGIN, 'references', f)),
  ];
  const missing = [];
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8');
    for (const m of t.matchAll(/\$\{?CLAUDE_PLUGIN_ROOT\}?\/([A-Za-z0-9_./-]+\.(?:mjs|sh|js|md))/g)) {
      if (!fs.existsSync(path.join(PLUGIN, m[1]))) missing.push(`${path.relative(PLUGIN, f)} → ${m[1]}`);
    }
    for (const m of t.matchAll(/\$P\/([A-Za-z0-9_./-]+\.(?:mjs|sh|js|md))/g)) {
      if (!fs.existsSync(path.join(PLUGIN, m[1]))) missing.push(`${path.relative(PLUGIN, f)} → ${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('不再引用已删除的文件与角色', () => {
  const banned = /active\/|Agent\.md|tasks-plan|tasks-lint|team-check|context-pack|spec-write|plan-queue|profile-merge|gates\.md|bugs\.md|project\.md|\bcurator\b|\barchitect\b|plan-uiux/;
  const roots = ['skills', 'agents', 'references', 'templates', 'hooks', 'scripts'];
  const hits = [];
  function walk(dir) {
    for (const n of fs.readdirSync(dir)) {
      const p = path.join(dir, n);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (/\.(md|mjs|js|sh|json)$/.test(n)) {
        fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (banned.test(l)) hits.push(`${path.relative(PLUGIN, p)}:${i + 1}`); });
      }
    }
  }
  for (const r of roots) walk(path.join(PLUGIN, r));
  assert.deepEqual(hits, []);
});

test('只保留 dev 与 checker 两个 agent', () => {
  assert.deepEqual(fs.readdirSync(path.join(PLUGIN, 'agents')).sort(), ['checker.md', 'dev.md']);
});

test('插件清单版本一致', () => {
  const p = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8'));
  const m = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin/marketplace.json'), 'utf8'));
  assert.match(p.version, /^\d+\.\d+\.\d+$/);
  assert.equal(m.plugins[0].name, p.name);
});

test('生成项目模板零注释：run.sh 与项目入口里没有注释行', () => {
  const run = fs.readFileSync(path.join(PLUGIN, 'templates/run.sh'), 'utf8').split('\n');
  assert.deepEqual(run.filter(l => /^\s*#/.test(l) && !l.startsWith('#!')), []);
});

function agentFront(name) {
  const t = fs.readFileSync(path.join(PLUGIN, 'agents', `${name}.md`), 'utf8');
  const m = t.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, `${name} 缺 frontmatter`);
  return m[1];
}

test('dev 与 checker 限定工具并且不加载 CLAUDE.md', () => {
  const want = {
    dev: ['Read', 'Write', 'Edit', 'Bash', 'Glob', 'Grep'],
    checker: ['Read', 'Write', 'Edit', 'Bash', 'Glob', 'Grep', 'mcp__codegraph__codegraph_explore'],
  };
  for (const [name, tools] of Object.entries(want)) {
    const f = agentFront(name);
    const line = f.match(/^tools:\s*(.+)$/m);
    assert.ok(line, `${name} 缺 tools`);
    assert.deepEqual(line[1].split(',').map(s => s.trim()).sort(), [...tools].sort(), `${name} 的 tools 不对`);
    assert.match(f, /^omitClaudeMd: true$/m, `${name} 缺 omitClaudeMd: true`);
  }
});

test('dev 与 checker 正文自带零注释与只看结果的规则', () => {
  for (const name of ['dev', 'checker']) {
    const t = fs.readFileSync(path.join(PLUGIN, 'agents', `${name}.md`), 'utf8');
    for (const k of ['TODO', 'FIXME', 'shebang', '只看结果']) assert.ok(t.includes(k), `${name} 缺「${k}」`);
  }
});

test('不允许裸的 playwright install：出现处必须带 ⛔、PLAYWRIGHT_SKIP_BROWSER_GC 或 install-browser', () => {
  const files = [
    ...SKILLS.map(s => path.join(PLUGIN, 'skills', s, 'SKILL.md')),
    ...fs.readdirSync(path.join(PLUGIN, 'agents')).filter(f => f.endsWith('.md')).map(f => path.join(PLUGIN, 'agents', f)),
    ...fs.readdirSync(path.join(PLUGIN, 'references')).filter(f => /\.(md|js)$/.test(f)).map(f => path.join(PLUGIN, 'references', f)),
  ];
  const bare = [];
  for (const f of files) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
      if (/playwright\s+install/i.test(l) && !/⛔|PLAYWRIGHT_SKIP_BROWSER_GC|install-browser/.test(l)) bare.push(`${path.relative(PLUGIN, f)}:${i + 1}`);
    });
  }
  assert.deepEqual(bare, []);
});

test('check-fix 的检测顺序：register → lint-scripts → rerun → redgreen', () => {
  const t = fs.readFileSync(path.join(PLUGIN, 'skills/check-fix/SKILL.md'), 'utf8');
  const flow = t.slice(t.indexOf('## 流程'));
  const pos = ['check-scope.sh register', 'spec.mjs lint-scripts', 'check-scope.sh rerun', 'check-scope.sh redgreen'].map(k => {
    const i = flow.indexOf(k);
    assert.ok(i >= 0, `check-fix 缺「${k}」`);
    return i;
  });
  assert.deepEqual([...pos].sort((a, b) => a - b), pos, 'check-fix 的顺序不对');
  assert.match(t, /先红后绿：RED n \/ GREEN n \/ 跳过/, 'check-fix 报告缺先红后绿一行');
});

test('checker 基于 check-lib 写脚本，不再自己登记、查语法或运行脚本', () => {
  const t = fs.readFileSync(path.join(PLUGIN, 'agents/checker.md'), 'utf8');
  for (const k of ['check-lib', 'freshApp', 'api(', 'page(', 'register']) assert.ok(t.includes(k), `checker 缺「${k}」`);
  const asks = t.split('\n').filter(l => /covers-write|node --check/.test(l) && !l.includes('⛔'));
  assert.deepEqual(asks, [], 'checker 仍有要求 covers-write 或 node --check 的行');
});

test('插件版本为 2.1.0', () => {
  const p = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8'));
  assert.equal(p.version, '2.1.0');
});
