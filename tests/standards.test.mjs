import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PENDING_REL,
  STANDARDS_REL,
  buildStandards,
  frozenStandards,
  inputHash,
  parseStandardsMarker,
  projectId,
  sha256,
  verifyPendingFile,
  verifyPendingPlan,
  verifyStandards,
} from '../scripts/lib/standards.mjs';
import { tempProject, node, write, seedPrd, plan, INDEX, MODULE } from './helpers.mjs';

const STANDARDS_HEAD = '# 检测标准\n';
const mvpText = () => plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') } });

const moduleText = (code, name, rows) => `# ${code} ${name}

## 二、功能点与断言

### F-${code}-1 主功能

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}
`;

const stateOf = d => JSON.parse(node('state.mjs', ['get'], d).out);

function setState(d, patch) {
  const sf = path.join(d, '.cc-code/.runtime/state.json');
  const s = JSON.parse(fs.readFileSync(sf, 'utf8'));
  fs.writeFileSync(sf, JSON.stringify({ ...s, ...patch }, null, 2));
  return { ...s, ...patch };
}

function archivedCount(d) {
  const dir = path.join(d, '.cc-code/plans');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return 0;
  return fs.readdirSync(dir).filter(n => n.endsWith('.md')).length;
}

function repairPlans(d) {
  const dir = path.join(d, '.cc-code/plans');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function interruptedMvp() {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const text = mvpText();
  fs.rmSync(path.join(d, '.cc-code/plans'), { recursive: true, force: true });
  write(d, '.cc-code/plans', 'not a directory\n');
  const r = node('state.mjs', ['submit', write(d, 'draft.md', text)], d);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /SUBMIT=fail/);
  const s = stateOf(d);
  assert.equal(s.stage, 'standards');
  assert.equal(s.stageName, '检测标准核定中');
  assert.equal(s.approvalMode, 'single-v1');
  assert.equal(s.pendingApplied, false);
  assert.equal(s.exec, '');
  assert.equal(s.plan, '');
  const body = fs.readFileSync(path.join(d, STANDARDS_REL), 'utf8');
  assert.ok(body.startsWith(STANDARDS_HEAD), body.slice(0, 40));
  assert.equal(fs.readFileSync(path.join(d, PENDING_REL), 'utf8'), text);
  return { d, text, body, s, r };
}

test('检测标准正文：一次确认即核定并写入需求、标准与执行参数', () => {
  const d = tempProject();
  const initialLG = moduleText('LG', '登录', [
    ['A-LG-1', '正常', '登录页已打开', '输入正确账号密码并提交', '进入首页'],
    ['A-LG-2', '出错', '登录页已打开', '输入错误密码并提交', '提示密码错误'],
    ['A-LG-3', '边界', '登录页已打开', '提交空白账号', '提示账号必填'],
  ]);
  const nextLG = moduleText('LG', '登录', [
    ['A-LG-1', '正常', '登录页已打开', '输入正确账号密码并提交', '进入首页并显示用户名'],
    ['A-LG-2', '出错', '登录页已打开', '输入错误密码并提交', '提示密码错误'],
    ['A-LG-4', '权限', '登录页已打开', '未登录直接访问首页', '跳转登录页'],
  ]);
  seedPrd(d, { '_index.md': INDEX(), 'COM-公共.md': MODULE('COM', '公共'), 'LG-登录.md': initialLG });
  node('state.mjs', ['start', 'plan-feature'], d);
  const planText = plan({ chain: 'plan-feature', exec: 'agent-feature', blocks: { 'prd/LG-登录.md': nextLG } });

  const built = buildStandards(d, {
    taskId: 'task-unit-1',
    project: projectId(d),
    chain: 'plan-feature',
    exec: 'agent-feature',
    frontend: '无',
    pendingHash: 'a'.repeat(64),
    inputHash: inputHash(d),
    planText,
  });
  assert.deepEqual(built.counts, { added: 1, changed: 1, removed: 1, inherited: 3 });
  assert.equal(built.empty, false);
  assert.equal(built.blocked, false);
  assert.deepEqual(built.diff.changed.map(x => `${x.id}:${x.kind}`), ['A-LG-1:changed', 'A-LG-4:added', 'A-LG-3:removed']);
  assert.deepEqual(built.diff.inherited.map(x => x.id), ['A-COM-1', 'A-COM-2', 'A-LG-2']);
  assert.ok(built.body.startsWith(STANDARDS_HEAD));
  const marker = parseStandardsMarker(built.body);
  assert.equal(marker.v, 'v1');
  assert.equal(marker.taskId, 'task-unit-1');
  assert.equal(marker.project, projectId(d));
  assert.equal(marker.chain, 'plan-feature');
  assert.equal(marker.exec, 'agent-feature');
  assert.equal(marker.pending, 'a'.repeat(64));
  assert.equal(marker.base, inputHash(d));
  assert.match(marker.digest, /^[0-9a-f]+$/);

  const submitted = node('state.mjs', ['submit', write(d, 'draft.md', planText)], d);
  assert.equal(submitted.code, 0, submitted.out);
  assert.match(submitted.out, /^SUBMIT=ok EXEC=agent-feature ARCHIVE=\.cc-code\/plans\/.+-plan-feature\.md$/m);
  assert.match(submitted.out, /^TASK=task-/m);
  assert.match(submitted.out, /^EXEC=ok mode=feature$/m);
  assert.match(submitted.out, /^ARGS=.+$/m);
  assert.doesNotMatch(submitted.out, /^STANDARDS=ready$/m);
  const body = fs.readFileSync(path.join(d, STANDARDS_REL), 'utf8');
  assert.ok(body.startsWith(STANDARDS_HEAD));
  assert.match(body, /\| 断言统计 \| 新增 1 条 \/ 修改 1 条 \/ 删除 1 条；历史回归继承 3 条 \|/);
  assert.match(body, /### A-LG-1｜修改｜LG 登录 \/ F-LG-1 主功能/);
  assert.match(body, /- 原预期：进入首页\n- 本次预期：进入首页并显示用户名/);
  assert.match(body, /### A-LG-4｜新增｜LG 登录 \/ F-LG-1 主功能/);
  assert.match(body, /- 本次预期：跳转登录页/);
  assert.match(body, /### A-LG-3｜删除｜LG 登录 \/ F-LG-1 主功能/);
  assert.match(body, /- 原预期：提示账号必填\n- 处理：本次不再验收该断言/);
  const removedBlock = body.slice(body.indexOf('### A-LG-3'), body.indexOf('## 二、历史回归继承'));
  assert.doesNotMatch(removedBlock, /通过条件|失败条件/);
  assert.equal((body.match(/^- 通过条件：/gm) || []).length, 2);
  assert.equal((body.match(/^- 失败条件：/gm) || []).length, 2);
  assert.match(body, /- A-LG-2｜场景：出错｜前置：登录页已打开｜操作：输入错误密码并提交｜预期：提示密码错误/);
  assert.match(body, /- A-COM-1｜场景：正常｜前置：前置1｜操作：操作1｜预期：期望1/);
  assert.match(body, /共 3 条/);
  assert.match(body, /- 本次判定：有变更断言，按第一节与第二节执行。/);
  assert.match(body, /## 四、核定与拒绝规则/);

  assert.equal(fs.readFileSync(path.join(d, '.cc-code/prd/LG-登录.md'), 'utf8'), nextLG);
  const s = stateOf(d);
  assert.equal(s.stage, 'executing');
  assert.equal(s.exec, 'agent-feature');
  assert.equal(s.approvalMode, 'single-v1');
  assert.equal(s.pendingApplied, true);
  assert.equal(s.standardsReady, false);
  assert.equal(fs.readFileSync(path.join(d, s.plan), 'utf8'), planText);
  const base = JSON.parse(fs.readFileSync(path.join(d, '.cc-code/.runtime/base.json'), 'utf8'));
  assert.deepEqual(base.asserts, ['A-LG-1', 'A-LG-4']);
  const readBack = node('state.mjs', ['standards'], d);
  assert.equal(readBack.code, 0, readBack.out);
  assert.equal(readBack.out, body);
});

test('空变更：有历史回归可继承时允许一次确认；零断言时正文不可核定且直接核对拒绝', () => {
  const d = tempProject();
  seedPrd(d);
  node('state.mjs', ['start', 'plan-feature'], d);
  const same = plan({ chain: 'plan-feature', exec: 'agent-feature', blocks: { 'prd/COM-公共.md': MODULE('COM', '公共') } });
  const built = buildStandards(d, {
    taskId: 'task-empty-ok',
    project: projectId(d),
    chain: 'plan-feature',
    exec: 'agent-feature',
    frontend: '无',
    pendingHash: 'b'.repeat(64),
    inputHash: inputHash(d),
    planText: same,
  });
  assert.deepEqual(built.counts, { added: 0, changed: 0, removed: 0, inherited: 4 });
  assert.equal(built.empty, true);
  assert.equal(built.blocked, false);
  assert.match(built.body, /本次没有新增、修改或删除的断言/);
  assert.match(built.body, /本次为空变更，不新增标准，按历史回归继承的 4 条执行/);
  assert.match(built.body, /- A-LG-1｜/);
  assert.match(built.body, /- A-COM-1｜/);
  const submitted = node('state.mjs', ['submit', write(d, 'draft.md', same)], d);
  assert.equal(submitted.code, 0, submitted.out);
  assert.match(submitted.out, /^SUBMIT=ok EXEC=agent-feature/m);
  assert.match(submitted.out, /^EXEC=ok mode=feature$/m);
  const s = stateOf(d);
  assert.equal(s.stage, 'executing');
  assert.equal(s.pendingApplied, true);
  assert.equal(s.standardsReady, false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, '.cc-code/.runtime/base.json'), 'utf8')).asserts, []);

  const bare = tempProject({ init: false, git: false });
  const pendingText = '# 确认包\n\n链路：plan-feature\n执行：agent-feature\n前端改动：无\n';
  const taskId = 'task-blocked-1';
  const pid = projectId(bare);
  const baseHash = inputHash(bare);
  const pHash = sha256(pendingText);
  const blockedBody = buildStandards(bare, {
    taskId,
    project: pid,
    chain: 'plan-feature',
    exec: 'agent-feature',
    frontend: '无',
    pendingHash: pHash,
    inputHash: baseHash,
    planText: pendingText,
  });
  assert.deepEqual(blockedBody.counts, { added: 0, changed: 0, removed: 0, inherited: 0 });
  assert.equal(blockedBody.empty, true);
  assert.equal(blockedBody.blocked, true);
  assert.match(blockedBody.body, /空变更且没有历史回归/);

  const d2 = tempProject();
  const task2 = 'task-blocked-2';
  const pid2 = projectId(d2);
  const base2 = inputHash(d2);
  const pHash2 = sha256(pendingText);
  const bb2 = buildStandards(d2, {
    taskId: task2,
    project: pid2,
    chain: 'plan-feature',
    exec: 'agent-feature',
    frontend: '无',
    pendingHash: pHash2,
    inputHash: base2,
    planText: pendingText,
  });
  write(d2, PENDING_REL, pendingText);
  write(d2, STANDARDS_REL, bb2.body);
  const fakeState = {
    chain: 'plan-feature', stage: 'standards', taskId: task2, project: pid2,
    pendingPlan: PENDING_REL, pendingHash: pHash2, standardsPath: STANDARDS_REL,
    standardsHash: sha256(bb2.body), pendingExec: 'agent-feature', pendingChain: 'plan-feature',
    frontend: '无', inputHash: base2, standardsReady: true, pendingApplied: false,
    approvalMode: 'single-v1', humanRequired: false, humanReason: '', exec: '', plan: '', note: '',
  };
  const direct = verifyStandards(d2, bb2.body, fakeState);
  assert.equal(direct.ok, false);
  assert.match(direct.reasons.join('\n'), /空变更且没有历史回归/);
});

test('verifyStandards 拒绝跳过、正文不全、漂移、错误阶段，以及项目/链路/任务/摘要不符', () => {
  const { d, body, text, s } = interruptedMvp();
  const reasonsOf = t => verifyStandards(d, t, s).reasons.join('\n');

  assert.match(reasonsOf(text), /拒绝跳过/);
  assert.match(reasonsOf(`${STANDARDS_HEAD}\n只有标题`), /不完整/);
  assert.match(reasonsOf(''), /不完整/);
  assert.match(reasonsOf(body.replace('通过条件：', '通过条件: ')), /漂移/);
  assert.match(verifyStandards(d, body, { ...s, stage: 'executing' }).reasons.join('\n'), /阶段不符或重放/);

  const markerLine = body.match(/<!-- cc-code:standards[^>]*-->/)[0];
  const mutateMarker = ng => body.replace(markerLine, markerLine.replace(ng[0], ng[1]));
  const cases = [
    [/project=[^ ]+/, 'project=p-000000000000', /错误项目/],
    [/chain=[^ ]+/, 'chain=plan-feature', /错误链路/],
    [/exec=[^ ]+/, 'exec=agent-feature', /错误链路/],
    [/taskId=[^ ]+/, 'taskId=task-other', /重放或错误任务/],
    [/pending=[^ ]+/, 'pending=deadbeef', /冻结原文摘要不符/],
    [/base=[^ ]+/, 'base=deadbeef', /漂移/],
  ];
  for (const [from, to, want] of cases) {
    const r = verifyStandards(d, mutateMarker([from, to]), s);
    assert.equal(r.ok, false, `${from} 必须拒绝`);
    assert.match(r.reasons.join('\n'), want);
  }
  assert.equal(verifyStandards(d, body, s).ok, true);
  assert.equal(frozenStandards(d, s).ok, true);
  assert.equal(frozenStandards(d, s).body, body);
});

test('真中断：应用写入失败停在检测标准核定中，仅 resume 续核并完成，二次 submit 被拒', () => {
  const { d, text, body } = interruptedMvp();
  const line = node('state.mjs', ['line'], d);
  assert.equal(line.code, 0, line.out);
  assert.match(line.out, /阶段：检测标准核定中/);
  const status = fs.readFileSync(path.join(d, '.cc-code/status.md'), 'utf8');
  assert.match(status, /\| 阶段 \| 检测标准核定中 \|/);

  const read = node('state.mjs', ['standards'], d);
  assert.equal(read.code, 0, read.out);
  assert.equal(read.out, body);

  const again = node('state.mjs', ['submit', write(d, 'again.md', text)], d);
  assert.equal(again.code, 1);
  const afterAgain = stateOf(d);
  assert.equal(afterAgain.stage, 'standards');
  assert.equal(afterAgain.exec, '');
  assert.equal(afterAgain.plan, '');
  assert.equal(archivedCount(d), 0);

  repairPlans(d);
  const resumed = node('state.mjs', ['resume'], d);
  assert.equal(resumed.code, 0, resumed.out);
  assert.match(resumed.out, /^SUBMIT=ok EXEC=agent-mvp ARCHIVE=\.cc-code\/plans\/.+-plan-mvp\.md$/m);
  assert.match(resumed.out, /^TASK=/m);
  assert.match(resumed.out, /^EXEC=ok mode=mvp$/m);
  assert.match(resumed.out, /^ARGS=.+$/m);
  const s = stateOf(d);
  assert.equal(s.stage, 'executing');
  assert.equal(s.exec, 'agent-mvp');
  assert.equal(s.approvalMode, 'single-v1');
  assert.equal(s.pendingApplied, true);
  assert.equal(s.standardsReady, false);
  assert.ok(fs.existsSync(path.join(d, s.plan)));
  assert.equal(archivedCount(d), 1);
  assert.ok(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')));
  assert.ok(fs.existsSync(path.join(d, '.cc-code/.runtime/base.json')));
  assert.equal(fs.readFileSync(path.join(d, s.plan), 'utf8'), text);
  const readAfter = node('state.mjs', ['standards'], d);
  assert.equal(readAfter.code, 0, readAfter.out);
  assert.equal(readAfter.out, body);
});

test('旧状态缺少 approvalMode：续核拒绝并提示 reset，verifyPendingPlan 要求 single-v1', () => {
  const { d, text, s } = interruptedMvp();
  repairPlans(d);
  const sf = path.join(d, '.cc-code/.runtime/state.json');
  const raw = JSON.parse(fs.readFileSync(sf, 'utf8'));
  delete raw.approvalMode;
  fs.writeFileSync(sf, JSON.stringify(raw, null, 2));
  const r = node('state.mjs', ['resume'], d);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /reset/i);
  const after = stateOf(d);
  assert.equal(after.stage, 'standards');
  assert.equal(after.exec, '');
  assert.equal(after.plan, '');
  assert.equal(archivedCount(d), 0);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')), false);
  const checked = verifyPendingPlan(d, text, raw);
  assert.equal(checked.ok, false);
  assert.match(checked.reasons.join('\n'), /reset/i);
  const wrong = verifyPendingPlan(d, text, { ...raw, approvalMode: 'legacy' });
  assert.equal(wrong.ok, false);
  const ok = verifyPendingPlan(d, text, s);
  assert.equal(ok.ok, true);
});

test('resume 拒绝篡改、重算摘要、漂移、错误项目/链路/任务与缺失', () => {
  const rejectResume = (d, pattern) => {
    const r = node('state.mjs', ['resume'], d);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, pattern);
    const s = stateOf(d);
    assert.equal(s.stage, 'standards');
    assert.equal(s.exec, '');
    assert.equal(s.plan, '');
    assert.equal(archivedCount(d), 0);
    assert.equal(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')), false);
    return r;
  };

  {
    const { d, text } = interruptedMvp();
    repairPlans(d);
    write(d, PENDING_REL, `${text}\n被篡改\n`);
    rejectResume(d, /冻结草案.*(?:改动|不一致)|被改动/);
  }
  {
    const { d, text, s } = interruptedMvp();
    repairPlans(d);
    const tampered = `${text}\n被篡改\n`;
    write(d, PENDING_REL, tampered);
    setState(d, { pendingHash: sha256(tampered) });
    rejectResume(d, /重算|不一致|冻结/);
    assert.equal(s.pendingHash, sha256(text));
  }
  {
    const { d } = interruptedMvp();
    repairPlans(d);
    fs.appendFileSync(path.join(d, STANDARDS_REL), '\n被篡改\n');
    rejectResume(d, /被改动|篡改|不一致/);
  }
  {
    const { d, body } = interruptedMvp();
    repairPlans(d);
    const tampered = body.replace('通过条件：', '通过条件: ');
    write(d, STANDARDS_REL, tampered);
    setState(d, { standardsHash: sha256(tampered) });
    rejectResume(d, /重算|不一致/);
  }
  {
    const { d } = interruptedMvp();
    repairPlans(d);
    write(d, '.cc-code/design.md', '# 设计\n新增\n');
    rejectResume(d, /漂移/);
  }
  {
    const { d } = interruptedMvp();
    repairPlans(d);
    setState(d, { project: 'p-000000000000' });
    rejectResume(d, /错误项目/);
  }
  {
    const { d } = interruptedMvp();
    repairPlans(d);
    setState(d, { chain: 'plan-feature' });
    rejectResume(d, /重算|不一致|错误链路/);
  }
  {
    const { d } = interruptedMvp();
    repairPlans(d);
    setState(d, { taskId: 'task-other' });
    rejectResume(d, /重算|不一致|错误任务|重放/);
  }
  {
    const { d } = interruptedMvp();
    repairPlans(d);
    fs.rmSync(path.join(d, PENDING_REL));
    rejectResume(d, /冻结草案.*缺失|缺失/);
  }
  {
    const { d } = interruptedMvp();
    repairPlans(d);
    fs.rmSync(path.join(d, STANDARDS_REL));
    rejectResume(d, /检测标准/);
  }
});

test('verifyPendingPlan / verifyPendingFile：只认可 single-v1 冻结原文与当时的需求基线', () => {
  const { d, text, s } = interruptedMvp();
  assert.equal(verifyPendingPlan(d, text, s).ok, true);
  assert.equal(verifyPendingFile(d, path.join(d, PENDING_REL), s).ok, true);
  const legacy = verifyPendingPlan(d, text, { ...s, approvalMode: '' });
  assert.equal(legacy.ok, false);
  assert.match(legacy.reasons.join('\n'), /reset|授权/i);
  const changed = verifyPendingPlan(d, `${text}\n改过\n`, s);
  assert.equal(changed.ok, false);
  assert.match(changed.reasons.join('\n'), /待应用文本与冻结草案原文不一致/);
  const wrongStage = verifyPendingPlan(d, text, { ...s, stage: 'planning' });
  assert.equal(wrongStage.ok, false);
  assert.match(wrongStage.reasons.join('\n'), /禁止在非「检测标准核定中」阶段应用确认包/);
  const wrongExecStage = verifyPendingPlan(d, text, { ...s, stage: 'executing' });
  assert.equal(wrongExecStage.ok, false);
  const missing = verifyPendingFile(d, path.join(d, 'nope.md'), s);
  assert.equal(missing.ok, false);
  assert.match(missing.reasons.join('\n'), /读不到待应用文件/);
  const beforeHash = inputHash(d);
  write(d, '.cc-code/design.md', '# 设计\n新增\n');
  assert.notEqual(inputHash(d), beforeHash);
  const drift = verifyPendingPlan(d, text, s);
  assert.equal(drift.ok, false);
  assert.match(drift.reasons.join('\n'), /漂移/);
});

test('state.mjs standards：中断、执行、检测、完成阶段均可只读查看原文', () => {
  const broken = interruptedMvp();
  const readBroken = node('state.mjs', ['standards'], broken.d);
  assert.equal(readBroken.code, 0, readBroken.out);
  assert.equal(readBroken.out, broken.body);

  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const started = node('state.mjs', ['submit', write(d, 'draft.md', mvpText())], d);
  assert.equal(started.code, 0, started.out);
  const body = fs.readFileSync(path.join(d, STANDARDS_REL), 'utf8');

  for (const stage of ['executing', 'checking', 'done']) {
    if (stage !== 'executing') setState(d, { stage });
    const r = node('state.mjs', ['standards'], d);
    assert.equal(r.code, 0, `${stage}: ${r.out}`);
    assert.equal(r.out, body);
    assert.equal(stateOf(d).stage, stage);
  }
});
