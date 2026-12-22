import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const skill = name => read(`skills/${name}/SKILL.md`);
const ENTRIES = [
  'agent-feature', 'agent-mvp', 'agent-uiux', 'check-fix', 'deploy', 'init',
  'just-do-it', 'login_auto', 'plan-debug', 'plan-feature', 'plan-mvp', 'pr',
  'project_resume', 'short', 'version'
];
const PLAN = ['plan-mvp', 'plan-feature', 'plan-debug'];
const EXEC = ['agent-mvp', 'agent-feature', 'agent-uiux', 'check-fix'];

test('15 个入口均可由模型或用户选择，且不再有 disable-model-invocation', () => {
  for (const name of ENTRIES) {
    const s = skill(name);
    assert.match(s, new RegExp(`^---\\n[\\s\\S]*?name: ${name}\\n`), `${name} frontmatter`);
    assert.ok(!s.includes('disable-model-invocation'), `${name} 不应禁用模型选择`);
  }
  assert.equal(fs.readdirSync(path.join(ROOT, 'skills')).sort().join(','), [...ENTRIES].sort().join(','));
});

test('只有只读 plan-pack 可在加载时注入；不得有 exec-entry、state start、profile inject 等加载时副作用', () => {
  for (const name of ENTRIES) {
    const s = skill(name);
    const dynamic = s.split('\n').filter(line => line.startsWith('!'));
    for (const line of dynamic) {
      assert.match(line, /^!`node \$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/spec\.mjs plan-pack (mvp|feature|debug) [12]`$/, `${name}: ${line}`);
    }
    assert.ok(!s.includes('profile.mjs inject'), `${name} 不应加载 profile`);
    assert.ok(!s.includes('exec-args'), `${name} 不应在加载时取执行参数`);
  }
  for (const kind of PLAN) {
    const short = kind.replace(/^plan-/, '');
    const s = skill(kind);
    assert.ok(s.includes(`plan-pack ${short} 1`) && s.includes(`plan-pack ${short} 2`));
  }
});

test('三个规划入口显式 start，plan-pack 只读；两阶段确认与两步 submit 完整', () => {
  for (const kind of PLAN) {
    const s = skill(kind);
    assert.ok(s.includes(`state.mjs start ${kind}`), `${kind} 显式 start`);
    assert.match(s, /plan-pack[^\n]*只[^\n]*(只读|不启动)/, `${kind} 声明 plan-pack 只读`);
    assert.ok(!s.includes('STATE=planning'), `${kind} 不应把 plan-pack 当启动`);
    for (const word of ['STANDARDS=ready', 'state.mjs standards', '确认检测标准并执行', 'state.mjs submit', '第一次', '第二次', '全量精确标准']) {
      assert.ok(s.includes(word), `${kind} 缺 ${word}`);
    }
    assert.ok(s.includes('两次') || s.includes('两步'), `${kind} 缺两次确认说明`);
    for (const word of ['逻辑 ASCII', '原型 ASCII', '范围表']) assert.ok(s.includes(word), `${kind} 缺三要素 ${word}`);
    assert.ok(s.includes('自动接续') && s.includes('exec-entry'), `${kind} 缺自动接续入口`);
    assert.ok(!s.includes('运行本命令即同意') && !s.includes('批准，并切换到自动模式'), `${kind} 残留旧批准说法`);
  }
  const rules = read('references/plan-rules.md');
  for (const word of ['候选标准', 'STANDARDS=ready', 'state.mjs standards', '确认检测标准并执行', 'state.mjs submit', '全量', '逻辑 ASCII', '原型 ASCII', '范围表']) {
    assert.ok(rules.includes(word), `plan-rules 缺 ${word}`);
  }
  const tpl = read('templates/plan.md');
  for (const word of ['候选标准', '确认检测标准并执行', '逻辑 ASCII', '原型 ASCII', '范围表', 'expected RED']) {
    assert.ok(tpl.includes(word), `plan.md 缺 ${word}`);
  }
});

test('四个执行入口显式调用 exec-entry，执行同样先测后写、preflight、gate-start、独立验收与全局三轮', () => {
  for (const name of EXEC) {
    const s = skill(name);
    assert.ok(s.includes(`node $P/scripts/spec.mjs exec-entry ${name}`), `${name} 显式 exec-entry`);
    for (const word of ['调用不视为授权', '全量', 'PREFLIGHT=ok', 'PREFLIGHT=fail', '保守终止', '独立验收', '自动接续', '3/3', 'HUMAN_REQUIRED', '不能另起预算']) {
      assert.ok(s.includes(word), `${name} 缺 ${word}`);
    }
  }
  const check = skill('check-fix');
  for (const word of ['先测后写', 'gate-start', 'NEXT=stop 3/3', 'expected RED', 'check.parallelism', '角色']) {
    assert.ok(check.includes(word), `check-fix 缺 ${word}`);
  }
  const uiux = skill('agent-uiux');
  assert.ok(uiux.includes('只改视觉，功能与 testid 不变'));
  assert.ok(/入口|任务单/.test(uiux));
  assert.ok(!skill('agent-mvp').includes('同时写检测脚本') && !skill('agent-feature').includes('同时写检测脚本'));
});

test('共用规则与模板：全量标准、两阶段、taskId/plan、preflight、独立验收、全局三轮、并行隔离与角色独立', () => {
  const chain = read('references/chain.md');
  for (const word of ['两次确认', 'STANDARDS=ready', 'state.mjs standards', '确认检测标准并执行', 'state.mjs submit', '全量标准', '先测后写', 'spec.mjs preflight', 'PREFLIGHT=ok', 'PREFLIGHT=fail', '不派任何业务开发', '保守终止', 'HUMAN_REQUIRED', 'gate-start', '独立验收', '自动接续', 'NEXT=stop 3/3', 'expected RED', '不能另起预算', 'taskId', 'state.plan', 'check.parallelism', '显式声明隔离', '角色独立', '逻辑 ASCII', '原型 ASCII', '范围表']) {
    assert.ok(chain.includes(word), `chain 缺 ${word}`);
  }
  const exec = read('references/execute.md');
  for (const word of ['全量标准', '先测后写', 'spec.mjs preflight', 'PREFLIGHT=ok', 'PREFLIGHT=fail', '不派任何业务开发', '保守终止', 'HUMAN_REQUIRED', 'gate-start', '独立验收', '自动接续', 'NEXT=stop 3/3', '另起预算', 'taskId', 'state.plan', 'check.parallelism', '显式声明隔离']) {
    assert.ok(exec.includes(word), `execute 缺 ${word}`);
  }
  const tpl = read('templates/CLAUDE.md');
  for (const word of ['两次确认', '全量标准', '先测后写', 'spec.mjs preflight', 'PREFLIGHT=fail', 'HUMAN_REQUIRED', 'NEXT=stop 3/3', 'expected RED', 'taskId', 'state.plan', '角色独立', 'check.parallelism', '显式声明隔离', 'just-do-it']) {
    assert.ok(tpl.includes(word), `templates/CLAUDE.md 缺 ${word}`);
  }
});

test('角色独立：检测员先于开发写脚本并独立验收，dev 仅在预检通过后实现，runner 原样交回停止信号', () => {
  const checker = read('agents/checker.md');
  for (const word of ['全量标准', '先于任何业务开发', 'PREFLIGHT=ok', 'PREFLIGHT=fail', '独立验收', '3/3', 'HUMAN_REQUIRED', 'expected RED', '显式声明隔离']) {
    assert.ok(checker.includes(word), `checker 缺 ${word}`);
  }
  const dev = read('agents/dev.md');
  for (const word of ['先测后写', 'PREFLIGHT=ok', 'PREFLIGHT=fail', '全量标准', '独立验收', '3/3', 'HUMAN_REQUIRED', '自证']) {
    assert.ok(dev.includes(word), `dev 缺 ${word}`);
  }
  const runner = read('agents/runner.md');
  for (const word of ['PREFLIGHT=fail', 'NEXT=stop 3/3', 'HUMAN_REQUIRED', '原样']) {
    assert.ok(runner.includes(word), `runner 缺 ${word}`);
  }
  assert.ok(!runner.includes('tools: Bash,') && runner.includes('tools: Bash'));
});

test('just-do-it 不绕路：转 plan-feature / plan-debug，不直接派 dev 或执行', () => {
  const s = skill('just-do-it');
  for (const word of ['/cc-code:plan-feature', '/cc-code:plan-debug', '两次确认', '全量精确标准', 'preflight', '独立验收', '调用不视为授权']) {
    assert.ok(s.includes(word), `just-do-it 缺 ${word}`);
  }
  for (const old of ['dev 一次写完', '不规划、不检测', '小改动一句话就干', 'cc-code:dev']) {
    assert.ok(!s.includes(old), `just-do-it 残留旧说法 ${old}`);
  }
  assert.ok(!/allowed-tools:[^\n]*\bAgent\b/.test(s));
  assert.ok(s.includes('⛔ 直接派 dev'));
});

test('init / pr / deploy 与只读入口：调用不视为授权，危险动作另获明确确认', () => {
  for (const name of ['init', 'pr', 'deploy', 'version']) {
    const s = skill(name);
    assert.match(s, /调用[^。\n]*不视为授权/, `${name} 缺授权边界`);
  }
  for (const name of ENTRIES) {
    const s = skill(name);
    assert.ok(!s.includes('点击即授权'), `${name} 残留点击即授权`);
  }
  const pr = skill('pr');
  for (const word of ['动作清单', '明确确认', 'standards']) assert.ok(pr.includes(word), `pr 缺 ${word}`);
  const deploy = skill('deploy');
  for (const word of ['部署契约', '目标环境', '变更清单', '明确确认', '生产发布', '生产迁移', '改 DNS', '删除资源', '回滚', '逐项确认']) {
    assert.ok(deploy.includes(word), `deploy 缺 ${word}`);
  }
  const init = skill('init');
  for (const word of ['明确要求初始化', '明确确认', '将写入', '.claude/settings.json']) assert.ok(init.includes(word), `init 缺 ${word}`);
  const login = skill('login_auto');
  for (const word of ['调用不视为授权', '只读整理', '明确确认', 'plan-feature', '不自动调用']) assert.ok(login.includes(word), `login_auto 缺 ${word}`);
  for (const name of ['project_resume', 'short']) {
    assert.match(skill(name), /只读|不授权/, `${name} 缺只读边界`);
  }
});

test('旧说法清理：轮数上限取 profile、单次批准自动执行、dev 与检测同时进行等不再出现', () => {
  for (const name of ENTRIES) {
    const s = skill(name);
    for (const old of ['轮数上限取 profile', '运行本命令即同意', '批准，并切换到自动模式', '点击即授权']) {
      assert.ok(!s.includes(old), `${name} 残留 ${old}`);
    }
  }
  for (const rel of ['references/chain.md', 'references/execute.md', 'references/plan-rules.md', 'templates/CLAUDE.md', 'templates/plan.md', 'agents/checker.md', 'agents/dev.md', 'agents/runner.md']) {
    const s = read(rel);
    for (const old of ['轮数上限取 profile', '同时进行', '不检测', '直接派 dev']) {
      if (rel === 'agents/checker.md' && old === '同时进行') continue;
      assert.ok(!s.includes(old), `${rel} 残留 ${old}`);
    }
  }
});
