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

const STANDARDS_HEAD = '# 确认检测标准并执行\n';
const mvpText = () => plan({ chain: 'plan-mvp', exec: 'agent-mvp', blocks: { 'prd/_index.md': INDEX(), 'prd/COM-公共.md': MODULE('COM', '公共'), 'prd/LG-登录.md': MODULE('LG', '登录') } });

const moduleText = (code, name, rows) => `# ${code} ${name}

## 二、功能点与断言

### F-${code}-1 主功能

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}
`;

function freezeMvp() {
  const d = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], d);
  const text = mvpText();
  const first = node('state.mjs', ['submit', write(d, 'draft.md', text)], d);
  assert.equal(first.code, 0, first.out);
  const body = first.out.slice(first.out.indexOf(STANDARDS_HEAD));
  return { d, text, body };
}

function rejectSubmit(d, body, pattern) {
  const r = node('state.mjs', ['submit', write(d, 'bad-second.md', body)], d);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /SUBMIT=fail/);
  assert.match(r.out, pattern);
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s.stage, 'standards');
  assert.equal(s.exec, '');
  assert.equal(s.plan, '');
  return { r, s };
}

test('检测标准正文：每条断言有预期与通过/失败条件，历史回归继承，第二次原样确认后才写入', () => {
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
  const marker = parseStandardsMarker(built.body);
  assert.equal(marker.v, 'v1');
  assert.equal(marker.taskId, 'task-unit-1');
  assert.equal(marker.project, projectId(d));
  assert.equal(marker.chain, 'plan-feature');
  assert.equal(marker.exec, 'agent-feature');
  assert.equal(marker.pending, 'a'.repeat(64));
  assert.equal(marker.base, inputHash(d));
  assert.match(marker.digest, /^[0-9a-f]{64}$/);

  const first = node('state.mjs', ['submit', write(d, 'draft.md', planText)], d);
  assert.equal(first.code, 0, first.out);
  const body = first.out.slice(first.out.indexOf(STANDARDS_HEAD));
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
  assert.match(body, /## 四、确认与拒绝规则/);
  assert.equal(fs.existsSync(path.join(d, '.cc-code/prd/LG-登录.md')), true);
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/prd/LG-登录.md'), 'utf8'), initialLG);

  const second = node('state.mjs', ['submit', write(d, 'second.md', body)], d);
  assert.equal(second.code, 0, second.out);
  assert.match(second.out, /^SUBMIT=ok EXEC=agent-feature ARCHIVE=\.cc-code\/plans\/.+-plan-feature\.md$/m);
  assert.equal(fs.readFileSync(path.join(d, '.cc-code/prd/LG-登录.md'), 'utf8'), nextLG);
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(s.stage, 'executing');
  assert.equal(fs.readFileSync(path.join(d, s.plan), 'utf8'), planText);
  const base = JSON.parse(fs.readFileSync(path.join(d, '.cc-code/.runtime/base.json'), 'utf8'));
  assert.deepEqual(base.asserts, ['A-LG-1', 'A-LG-4']);
});

test('空变更：有历史回归可继承时允许确认；零断言时正文不可确认且状态机拒绝', () => {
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
  const first = node('state.mjs', ['submit', write(d, 'draft.md', same)], d);
  assert.equal(first.code, 0, first.out);
  const body = first.out.slice(first.out.indexOf(STANDARDS_HEAD));
  const second = node('state.mjs', ['submit', write(d, 'second.md', body)], d);
  assert.equal(second.code, 0, second.out);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d).out).stage, 'executing');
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
  assert.match(blockedBody.body, /本页不可确认/);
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
    humanRequired: false, humanReason: '', exec: '', plan: '', note: '',
  };
  write(d2, '.cc-code/.runtime/state.json', `${JSON.stringify(fakeState, null, 2)}\n`);
  const r = node('state.mjs', ['submit', write(d2, 'blocked.md', bb2.body)], d2);
  assert.equal(r.code, 1);
  assert.match(r.out, /SUBMIT=fail/);
  assert.match(r.out, /空变更且没有历史回归断言/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], d2).out).stage, 'standards');
  assert.equal(fs.existsSync(path.join(d2, '.cc-code/prd/_index.md')), false);
  const direct = verifyStandards(d2, bb2.body, fakeState);
  assert.equal(direct.ok, false);
  assert.match(direct.reasons.join('\n'), /空变更且没有历史回归断言/);
});

test('verifyStandards 拒绝跳过、正文不全、漂移、错误阶段，以及项目/链路/任务/摘要不符', () => {
  const { d, body, text } = freezeMvp();
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  const reasonsOf = t => verifyStandards(d, t, s).reasons.join('\n');

  assert.match(reasonsOf(text), /拒绝跳过：提交的是第一份确认包/);
  assert.match(reasonsOf(`${STANDARDS_HEAD}\n只有标题`), /第二份正文不完整/);
  assert.match(reasonsOf(''), /第二份正文不完整/);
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

test('第二份拒绝路径：跳过、重放、错误项目/链路、篡改冻结原文/标准、需求漂移、缺失，状态与冻结原文保留', () => {
  const first = freezeMvp();
  const secondDir = tempProject();
  node('state.mjs', ['start', 'plan-mvp'], secondDir);
  let r = node('state.mjs', ['submit', write(secondDir, 'env.md', first.body)], secondDir);
  assert.equal(r.code, 1);
  assert.match(r.out, /拒绝跳过/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], secondDir).out).stage, 'planning');
  assert.equal(fs.existsSync(path.join(secondDir, PENDING_REL)), false);

  const fSkip = freezeMvp();
  r = node('state.mjs', ['submit', path.join(fSkip.d, PENDING_REL)], fSkip.d);
  assert.equal(r.code, 1);
  assert.match(r.out, /拒绝跳过：提交的是第一份确认包/);
  assert.equal(JSON.parse(node('state.mjs', ['get'], fSkip.d).out).stage, 'standards');
  assert.equal(fs.existsSync(path.join(fSkip.d, '.cc-code/prd/LG-登录.md')), false);

  const fDrift = freezeMvp();
  rejectSubmit(fDrift.d, fDrift.body.replace('通过条件：', '通过条件: '), /漂移/);
  assert.equal(fs.readFileSync(path.join(fDrift.d, PENDING_REL), 'utf8'), fDrift.text);
  assert.equal(fs.existsSync(path.join(fDrift.d, '.cc-code/prd/LG-登录.md')), false);

  const fReplay = freezeMvp();
  const oldBody = fReplay.body;
  node('state.mjs', ['reset'], fReplay.d);
  node('state.mjs', ['start', 'plan-mvp'], fReplay.d);
  const replayAgain = node('state.mjs', ['submit', write(fReplay.d, 'draft.md', fReplay.text)], fReplay.d);
  assert.equal(replayAgain.code, 0, replayAgain.out);
  rejectSubmit(fReplay.d, oldBody, /重放或错误任务/);
  assert.equal(fs.readFileSync(path.join(fReplay.d, PENDING_REL), 'utf8'), fReplay.text);

  const fProj = freezeMvp();
  {
    const sf = path.join(fProj.d, '.cc-code/.runtime/state.json');
    const s = JSON.parse(fs.readFileSync(sf, 'utf8'));
    fs.writeFileSync(sf, JSON.stringify({ ...s, project: 'p-000000000000' }, null, 2));
  }
  rejectSubmit(fProj.d, fProj.body, /错误项目/);
  assert.equal(fs.readFileSync(path.join(fProj.d, PENDING_REL), 'utf8'), fProj.text);

  const fChain = freezeMvp();
  {
    const sf = path.join(fChain.d, '.cc-code/.runtime/state.json');
    const s = JSON.parse(fs.readFileSync(sf, 'utf8'));
    fs.writeFileSync(sf, JSON.stringify({ ...s, chain: 'plan-feature' }, null, 2));
  }
  rejectSubmit(fChain.d, fChain.body, /错误链路/);
  assert.equal(fs.readFileSync(path.join(fChain.d, PENDING_REL), 'utf8'), fChain.text);

  const fPending = freezeMvp();
  write(fPending.d, PENDING_REL, `${fPending.text}\n被篡改\n`);
  rejectSubmit(fPending.d, fPending.body, /冻结草案被改动/);
  const reprint = node('state.mjs', ['standards'], fPending.d);
  assert.equal(reprint.code, 1);
  assert.match(reprint.out, /STANDARDS=fail[\s\S]*冻结草案被改动/);

  const fStored = freezeMvp();
  fs.appendFileSync(path.join(fStored.d, STANDARDS_REL), '\n被篡改\n');
  rejectSubmit(fStored.d, fStored.body, /检测标准存档被改动/);

  const fInput = freezeMvp();
  write(fInput.d, '.cc-code/prd/EXTRA-额外.md', MODULE('EXTRA', '额外'));
  rejectSubmit(fInput.d, fInput.body, /漂移/);
  assert.equal(fs.existsSync(path.join(fInput.d, '.cc-code/prd/LG-登录.md')), false);

  const fMissing = freezeMvp();
  fs.rmSync(path.join(fMissing.d, PENDING_REL));
  rejectSubmit(fMissing.d, fMissing.body, /冻结草案缺失/);
  assert.equal(node('state.mjs', ['standards'], fMissing.d).code, 1);

  const fApply = freezeMvp();
  fs.rmSync(path.join(fApply.d, '.cc-code/plans'), { recursive: true, force: true });
  write(fApply.d, '.cc-code/plans', 'not a directory\n');
  const ap = node('state.mjs', ['submit', write(fApply.d, 'confirm.md', fApply.body)], fApply.d);
  assert.equal(ap.code, 1);
  assert.match(ap.out, /需求写入失败/);
  const sApply = JSON.parse(node('state.mjs', ['get'], fApply.d).out);
  assert.equal(sApply.stage, 'standards');
  assert.equal(sApply.exec, '');
  assert.equal(sApply.plan, '');
  assert.equal(fs.readFileSync(path.join(fApply.d, PENDING_REL), 'utf8'), fApply.text);
});

test('verifyPendingPlan / verifyPendingFile：只认可第一次确认冻结原文与当时的需求基线', () => {
  const { d, text } = freezeMvp();
  const s = JSON.parse(node('state.mjs', ['get'], d).out);
  assert.equal(verifyPendingPlan(d, text, s).ok, true);
  assert.equal(verifyPendingFile(d, path.join(d, PENDING_REL), s).ok, true);
  const changed = verifyPendingPlan(d, `${text}\n改过\n`, s);
  assert.equal(changed.ok, false);
  assert.match(changed.reasons.join('\n'), /待应用文本与冻结草案原文不一致/);
  const wrongStage = verifyPendingPlan(d, text, { ...s, stage: 'planning' });
  assert.equal(wrongStage.ok, false);
  assert.match(wrongStage.reasons.join('\n'), /禁止在非「检测标准确认中」阶段应用确认包/);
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
