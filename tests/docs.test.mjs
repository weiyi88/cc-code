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

test('所有 skill 可由用户和模型调用，加载时不得启动任务或写执行参数', () => {
  for (const s of SKILLS) {
    const f = front(s);
    assert.match(f.raw, new RegExp(`^name: ${s}$`, 'm'), s);
    assert.doesNotMatch(f.raw, /^(?:disable-model-invocation: true|user-invocable: false)/m, s);
    assert.doesNotMatch(f.body, /^!`.*(?:exec-entry|exec-args|state\.mjs (?:start|submit))/m, s);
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

test('只有 dev、checker、runner 三个 agent；runner 只能跑命令，三者都不写项目级记忆', () => {
  assert.deepEqual(fs.readdirSync(path.join(PLUGIN, 'agents')).sort(), ['checker.md', 'dev.md', 'runner.md']);
  const r = fs.readFileSync(path.join(PLUGIN, 'agents/runner.md'), 'utf8');
  assert.match(r, /^tools: Bash$/m);
  for (const f of ['dev.md', 'checker.md', 'runner.md']) assert.doesNotMatch(fs.readFileSync(path.join(PLUGIN, 'agents', f), 'utf8'), /^memory:/m, f);
});

test('执行入口显式读取共用步骤，调用工作流并引用交付报告', () => {
  for (const s of AUTO) assert.match(front(s).body, /Read .*references\/execute\.md/, s);
  const e = fs.readFileSync(path.join(PLUGIN, 'references/execute.md'), 'utf8');
  for (const k of ['spec.mjs exec-entry', '.cc-code/.runtime/workflows/chain.workflow.js', 'report.json', 'spec.mjs preflight', 'spec.mjs gate-start', 'resumeFromRunId']) assert.ok(e.includes(k), `execute.md 缺 ${k}`);
  assert.ok(!/build\.workflow\.js|check-scope\.sh gate/.test(e), 'execute.md 不应让主会话直接调 build 工作流或 gate');
});

test('插件清单版本一致', () => {
  const p = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8'));
  const m = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin/marketplace.json'), 'utf8'));
  assert.match(p.version, /^\d+\.\d+\.\d+$/);
  assert.equal(m.plugins[0].name, p.name);
  assert.equal(m.plugins[0].version, p.version);
  assert.equal(m.plugins[0].description, p.description);
  assert.equal(m.metadata.description, p.description);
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

test('check-fix 以 gate 为核心：四种 GATE 结果都有处理说明，不再逐条调用检测步骤', () => {
  const t = fs.readFileSync(path.join(PLUGIN, 'skills/check-fix/SKILL.md'), 'utf8');
  const flow = t.slice(t.indexOf('## 流程'));
  assert.ok(flow.includes('check-scope.sh gate'), 'check-fix 缺 check-scope.sh gate');
  for (const k of ['GATE=scripts', 'GATE=fail', 'GATE=green', 'GATE=pass']) assert.ok(flow.includes(k), `check-fix 缺「${k}」的处理`);
  for (const k of ['check-scope.sh register', 'spec.mjs lint-scripts', 'check-scope.sh rerun', 'check-scope.sh redgreen']) {
    assert.ok(!flow.includes(k), `check-fix 不应再单独调用「${k}」`);
  }
  assert.ok(t.includes('VACUOUS'), 'check-fix 缺 VACUOUS 说明');
  assert.ok(t.includes('gate.json'), 'check-fix 报告应引用 gate.json');
  assert.doesNotMatch(t, /NEXT=exclude|之后记警告/);
  assert.match(t, /GATE=unverified/);
  assert.match(t, /先红后绿：RED n \/ GREEN n \/ 跳过/, 'check-fix 报告缺先红后绿一行');
});

test('plan-debug 需求确认后不再修前复现，先红后绿即复现证明', () => {
  const cf = fs.readFileSync(path.join(PLUGIN, 'skills/check-fix/SKILL.md'), 'utf8');
  const pd = fs.readFileSync(path.join(PLUGIN, 'skills/plan-debug/SKILL.md'), 'utf8');
  assert.ok(!/先跑本次回归断言所在模块|修前未复现|先跑回归断言确认能复现/.test(cf + pd), '仍有修复前复现步骤');
  assert.ok(!/批准后自动复现/.test(pd), 'plan-debug 描述仍写批准后复现');
  assert.ok(!/第二次|确认检测标准并执行|STANDARDS=ready/.test(cf + pd), '仍残留标准审批说法');
});

test('三个 plan-* 用 spec.mjs context 收集资料，并有无规划模式时的单条 state.mjs submit', () => {
  for (const s of ['plan-mvp', 'plan-feature', 'plan-debug']) {
    const t = front(s).text;
    assert.ok(t.includes('spec.mjs context'), `${s} 缺 spec.mjs context`);
    assert.ok(t.includes('state.mjs submit'), `${s} 缺 state.mjs submit`);
    assert.ok(t.includes('没有规划模式时'), `${s} 缺「没有规划模式时」`);
    for (const k of ['一次需求确认', '无标准审批', '确认需求', '需求没问题', '本会话', '单条命令', '.cc-code/.runtime/plan-', '冻结稿', '重算', '核定中', '完整检测标准', '.cc-code/.runtime/standards.md', '# 检测标准', 'state.mjs standards', '只读', 'SUBMIT=ok', '自动接续', 'Workflow', 'state.mjs resume', '新版已授权', '无漂移', '3.0.0', '重新规划', '正式测试与视觉方案', '纯业务逻辑 ASCII', '原型 ASCII', '修改范围和内容表', 'ExitPlanMode']) {
      assert.ok(t.includes(k), `${s} 缺 ${k}`);
    }
    for (const old of ['STANDARDS=ready', '确认检测标准并执行', '第二次', '两次确认', '第一步', '第二步', '两步 submit', '第一次确认']) {
      assert.ok(!t.includes(old), `${s} 残留旧说法 ${old}`);
    }
  }
  for (const [s, k] of [['plan-mvp', 'mvp'], ['plan-feature', 'feature'], ['plan-debug', 'debug']]) {
    assert.ok(front(s).text.includes(`!\`node ${'$'}{CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack ${k} 1\`\n\n!\`node ${'$'}{CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack ${k} 2\``), `${s} 加载时缺两段 plan-pack 注入`);
    assert.ok(s === 'plan-mvp' ? front(s).text.includes('summary <计划文件> --write') : front(s).text.includes('spec.mjs assemble') && front(s).text.includes('--print'), `${s} 缺 summary --write / assemble`);
  }
});

test('agent-* 与 check-fix 显式取参数，execute.md 说明 EXEC= / ARGS=', () => {
  for (const s of ['agent-mvp', 'agent-feature', 'agent-uiux', 'check-fix']) {
    const t = front(s).text;
    assert.ok(front(s).body.includes(`spec.mjs exec-entry ${s}`), `${s} 缺显式入口`);
    assert.doesNotMatch(front(s).body, /^!`.*exec-entry/m);
    assert.ok(t.includes('需求确认'), `${s} 缺需求确认`);
    assert.ok(!/第二次|确认检测标准并执行|STANDARDS=ready/.test(t), `${s} 残留标准审批说法`);
  }
  const e = fs.readFileSync(path.join(PLUGIN, 'references/execute.md'), 'utf8');
  for (const k of ['EXEC=refused', 'EXEC=ok', 'ARGS=', 'SUBMIT=ok', '正式测试与视觉方案', '工作流内部预检']) assert.ok(e.includes(k), `execute.md 缺 ${k}`);
  for (const old of ['STANDARDS=ready', '确认检测标准并执行', '第二次', '两次确认']) assert.ok(!e.includes(old), `execute.md 残留旧说法 ${old}`);
});

test('3.0.1 内部核定与单次授权：standards 只读、resume 限新版已授权且无漂移、旧待批重新规划', () => {
  const chain = fs.readFileSync(path.join(PLUGIN, 'references/chain.md'), 'utf8');
  const rules = fs.readFileSync(path.join(PLUGIN, 'references/plan-rules.md'), 'utf8');
  const tpl = fs.readFileSync(path.join(PLUGIN, 'templates/CLAUDE.md'), 'utf8');
  const plan = fs.readFileSync(path.join(PLUGIN, 'templates/plan.md'), 'utf8');
  for (const [name, text] of [['chain.md', chain], ['plan-rules.md', rules], ['templates/CLAUDE.md', tpl]]) {
    for (const k of ['一次需求确认', '无标准审批', '核定中', '冻结稿', '重算', '完整检测标准', '.cc-code/.runtime/standards.md', '# 检测标准', 'state.mjs standards', '只读', 'SUBMIT=ok', 'state.mjs resume', '新版已授权', '无漂移', '3.0.0', '重新规划', '正式测试与视觉方案', '工作流内部预检']) {
      assert.ok(text.includes(k), `${name} 缺 ${k}`);
    }
    for (const old of ['STANDARDS=ready', '确认检测标准并执行', '第二次', '两次确认']) assert.ok(!text.includes(old), `${name} 残留旧说法 ${old}`);
  }
  for (const k of ['state.mjs standards', '只读', '核定中', 'SUBMIT=ok', '3.0.0', '重新规划']) assert.ok(plan.includes(k), `plan.md 缺 ${k}`);
  for (const k of ['standards.md', '# 检测标准']) assert.ok(plan.includes(k), `plan.md 缺 ${k}`);
});

test('checker 与 assertions 说明 VACUOUS', () => {
  for (const f of ['agents/checker.md', 'references/assertions.md']) {
    assert.ok(fs.readFileSync(path.join(PLUGIN, f), 'utf8').includes('VACUOUS'), `${f} 缺 VACUOUS`);
  }
});

test('checker 基于 check-lib 写脚本，不再自己登记、查语法或运行脚本', () => {
  const t = fs.readFileSync(path.join(PLUGIN, 'agents/checker.md'), 'utf8');
  for (const k of ['check-lib', 'freshApp', 'api(', 'page(', 'register']) assert.ok(t.includes(k), `checker 缺「${k}」`);
  const asks = t.split('\n').filter(l => /covers-write|node --check/.test(l) && !l.includes('⛔'));
  assert.deepEqual(asks, [], 'checker 仍有要求 covers-write 或 node --check 的行');
});

test('插件版本为 3.0.1', () => {
  const p = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8'));
  assert.equal(p.version, '3.0.1');
});

test('profile 管的数值不写死：skill / 参考文档 / 工作流 / 角色卡 / 状态提示里没有固定轮数、次数、等待秒数', () => {
  const files = [
    ...SKILLS.map(s => path.join('skills', s, 'SKILL.md')),
    ...fs.readdirSync(path.join(PLUGIN, 'references')).map(f => path.join('references', f)),
    ...fs.readdirSync(path.join(PLUGIN, 'agents')).map(f => path.join('agents', f)),
    'scripts/state.mjs',
    'hooks/chain.mjs',
  ];
  const bad = [/最多\s*\d+\s*轮/, /≤\s*\d+\s*轮/, /重写[^。\n|]{0,12}≤\s*\d+\s*次/, /WAIT（\d/, /等待最多\s*\d+\s*秒/, /min\(16,\s*CPU[^)]*\)）?(?!.*auto)/];
  const hits = [];
  for (const f of files) {
    const lines = fs.readFileSync(path.join(PLUGIN, f), 'utf8').split('\n');
    lines.forEach((l, i) => { for (const re of bad) if (re.test(l) && !/auto\s*=/.test(l)) hits.push(`${f}:${i + 1} ${l.trim().slice(0, 60)}`); });
  }
  assert.deepEqual(hits, []);
});

test('配置在执行时读取，加载技能不再运行配置命令', () => {
  for (const s of SKILLS) assert.doesNotMatch(front(s).body, /^!`.*profile\.mjs/m, s);
  assert.match(front('check-fix').body, /check\.parallelism/);


});
