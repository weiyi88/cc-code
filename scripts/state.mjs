#!/usr/bin/env node
// cc-code 链路状态机（零 LLM）。状态存 .cc-code/.runtime/state.json（本机），每次变更后重写 .cc-code/status.md。
//
//   get                              输出状态 JSON
//   line                             一行人话：链路 / 阶段 / 下一步（钩子注入用）
//   start <plan-mvp|plan-feature|plan-debug> [--force]   进入规划中，拒绝覆盖活动任务
//   standards                        只读查看当前任务的冻结标准
//   submit <确认包文件>              需求获批后冻结原文、核定标准、写入需求并生成执行参数
//   resume                           仅续核已获单次授权且无漂移的中断任务
//   approve <...>                    已废弃，不能跳过需求确认与标准核定
//   advance <checking|done|blocked> [--note 文字] [--human-required]
//                                    执行中 → 检测中 / 待处理；检测中 → 待 pr / 待处理；HUMAN_REQUIRED 待人工不自动重来
//   require <阶段> [--exec 名称]     入口校验：阶段 / 执行命令不符或缺少已写入存档则退出码 1
//   note <文字>                      写最近结果
//   reset                            回到空闲并清理未确认草案

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { taskLocked } from './lib/gate-ledger.mjs';
import {
  APPROVAL_MODE,
  LEGACY_NOTICE,
  checkGate,
  applyPending,
  runScript,
  denyText,
  nextText,
  SCRIPTS,
  PENDING_REL,
  STANDARDS_REL,
  buildStandards,
  frozenStandards,
  sha256,
  projectId,
  inputHash,
  parsePlanText,
} from './lib/plan-gate.mjs';

const ROOT = process.cwd();
const CC = path.join(ROOT, '.cc-code');
const FILE = path.join(CC, '.runtime', 'state.json');
const STATUS = path.join(CC, 'status.md');

const STAGES = {
  idle: '空闲',
  planning: '规划中',
  standards: '检测标准核定中',
  executing: '执行中',
  checking: '检测中',
  done: '待 pr',
  blocked: '待处理',
};
const CHAINS = ['plan-mvp', 'plan-feature', 'plan-debug'];
const EXECS = ['agent-mvp', 'agent-feature', 'agent-uiux', 'check-fix'];

const DEFAULTS = {
  chain: '',
  stage: 'idle',
  exec: '',
  plan: '',
  note: '',
  updated: '',
  history: [],
  taskId: '',
  project: '',
  approvalMode: '',
  contractHash: '',
  pendingPlan: '',
  pendingHash: '',
  standardsPath: '',
  standardsHash: '',
  pendingExec: '',
  pendingChain: '',
  frontend: '',
  inputHash: '',
  standardsReady: false,
  pendingApplied: false,
  humanRequired: false,
  humanReason: '',
};

function fail(msg, code = 1) {
  process.stdout.write(`${msg}\n`);
  process.exit(code);
}

function now() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function newTaskId() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `task-${stamp}-${crypto.randomBytes(4).toString('hex')}`;
}

function load() {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (s && typeof s === 'object' && STAGES[s.stage]) {
      return { ...DEFAULTS, ...s, history: Array.isArray(s.history) ? s.history : [] };
    }
  } catch {}
  return { ...DEFAULTS, history: [] };
}

function humanNote(note) {
  return /HUMAN_REQUIRED|NEXT=stop\b|第\s*3\s*次失败|\b3\s*\/\s*3\b/i.test(String(note || ''));
}

function nextOf(s) {
  if (s.humanRequired && ['executing', 'checking'].includes(s.stage)) return 'HUMAN_REQUIRED：停止派发任务，交由开发者核对失败证据。';
  switch (s.stage) {
    case 'planning':
      return `展示需求确认包，只请开发者确认一次需求并授权范围内执行（ExitPlanMode）；没有规划模式时，本会话单独回复「确认需求」或「需求没问题」后运行 node "${path.join(SCRIPTS, 'state.mjs')}" submit .cc-code/.runtime/${s.chain}.md。检测标准由 Agent 内部核定`;
    case 'standards':
      return s.approvalMode === APPROVAL_MODE
        ? `需求已获授权，检测标准由 Agent 内部核定，无需再确认。中断后运行 node "${path.join(SCRIPTS, 'state.mjs')}" resume 续核，无漂移才继续`
        : LEGACY_NOTICE;
    case 'executing':
      return `执行中断后调用 /cc-code:${s.exec} 续跑；由检测员先按标准制定测试与适用的视觉方案，工作流内部预检 PREFLIGHT=ok 后才开发`;
    case 'checking':
      return '执行工作流在检测与修复中；它中断了就运行 /cc-code:check-fix 续跑；失败按任务全局累计，第三次失败 3/3 立即 HUMAN_REQUIRED 交人工，不另起预算（预期先红除外）';
    case 'done':
      return '链路已结束，检测通过；开发者决定是否运行 /cc-code:pr';
    case 'blocked':
      if (s.humanRequired) {
        return '链路已挂起并标记 HUMAN_REQUIRED：需要开发者人工处理，不会自动重来；处理后先运行 state.mjs reset 再开始新的链路，见最终报告';
      }
      return '链路已结束，有未通过或挂起的项，见最终报告；开发者决定修复或重新开始';
    default:
      return '无进行中的链路；运行 /cc-code:plan-mvp、plan-feature 或 plan-debug 开始';
  }
}

function lineOf(s) {
  if (s.stage === 'idle') return 'cc-code：无进行中的链路';
  const human = s.humanRequired ? '｜人工处理：HUMAN_REQUIRED' : '';
  return `cc-code 链路：${s.chain || '-'}｜阶段：${STAGES[s.stage]}${s.exec ? `｜执行：${s.exec}` : ''}${human}｜下一步：${nextOf(s)}`;
}

function modulesTable() {
  const idx = path.join(CC, 'prd', '_index.md');
  let text = '';
  try { text = fs.readFileSync(idx, 'utf8'); } catch { return ''; }
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(l => /^##\s.*模块表/.test(l));
  if (at < 0) return '';
  const out = [];
  for (let i = at + 1; i < lines.length; i++) {
    if (/^#{1,3}\s/.test(lines[i])) break;
    if (lines[i].trim().startsWith('|')) out.push(lines[i]);
    else if (out.length) break;
  }
  return out.join('\n');
}

function render(s) {
  const rows = [
    ['任务', s.taskId || '-'],
    ['链路', s.chain || '-'],
    ['阶段', STAGES[s.stage]],
    ['执行', s.exec || '-'],
    ['人工处理', s.humanRequired ? `HUMAN_REQUIRED${s.humanReason ? `：${s.humanReason}` : ''}` : '-'],
    ['下一步', nextOf(s)],
    ['最近结果', s.note || '-'],
    ['确认包存档', s.plan || '-'],
    ['更新时间', s.updated || '-'],
  ];
  const table = ['| 项 | 内容 |', '| --- | --- |', ...rows.map(([k, v]) => `| ${k} | ${String(v).replace(/\|/g, '｜').replace(/\r?\n/g, ' ')} |`)].join('\n');
  const mods = modulesTable();
  const body = `# 项目进度\n\n> 由 cc-code 状态脚本生成，⛔ 不手改。\n\n${table}\n${mods ? `\n## 模块\n\n${mods}\n` : ''}`;
  fs.mkdirSync(CC, { recursive: true });
  fs.writeFileSync(STATUS, body);
}

function save(s, event) {
  s.updated = now();
  s.history = [...(s.history || []), { at: s.updated, event, stage: s.stage }].slice(-30);
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(s, null, 2)}\n`);
  fs.renameSync(tmp, FILE);
  render(s);
}

function writeAtomic(target, content) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, target);
}

function cleanupRuntime() {
  for (const rel of [PENDING_REL, STANDARDS_REL]) {
    try { fs.rmSync(path.join(ROOT, rel), { force: true }); } catch {}
  }
}

function opt(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] || '' : null;
}

if (!fs.existsSync(CC)) fail('当前目录没有 .cc-code/，先运行 /cc-code:init', 4);

const [cmd, ...rest] = process.argv.slice(2);
const s = load();
if (['executing', 'checking', 'blocked'].includes(s.stage)) {
  try { s.humanRequired = s.humanRequired || taskLocked(path.dirname(FILE), s); }
  catch (e) { s.humanRequired = true; s.humanReason = e.message; }
  if (s.humanRequired && (cmd === 'require' || (cmd === 'advance' && rest[0] !== 'blocked'))) {
    fail('STATE=refused HUMAN_REQUIRED 当前任务已锁定，需人工处理');
  }
}

switch (cmd) {
  case 'get':
    console.log(JSON.stringify({ ...s, stageName: STAGES[s.stage], next: nextOf(s) }, null, 2));
    break;
  case 'line':
    console.log(lineOf(s));
    break;
  case 'start': {
    const chain = rest[0];
    if (!CHAINS.includes(chain)) fail(`用法: state.mjs start <${CHAINS.join('|')}> [--force]`, 2);
    const locked = ['standards', 'executing', 'checking'].includes(s.stage) || (s.stage === 'blocked' && s.humanRequired);
    if (locked && !rest.includes('--force')) {
      if (s.stage === 'standards') fail(`STATE=refused 检测标准核定中。${nextOf(s)}`);
      if (s.stage === 'blocked' && s.humanRequired) fail('STATE=refused 当前是 HUMAN_REQUIRED 待人工处理，不会自动重来；处理后先运行 state.mjs reset，确认放弃加 --force');
      fail(`STATE=refused 上一条链路（${s.chain}）还在${STAGES[s.stage]}，先让它跑完；确定放弃就运行 state.mjs reset`);
    }
    cleanupRuntime();
    Object.assign(s, {
      ...DEFAULTS,
      chain,
      stage: 'planning',
      taskId: newTaskId(),
      project: projectId(ROOT),
      history: s.history || [],
    });
    save(s, `start ${chain}`);
    console.log(`STATE=planning CHAIN=${chain} TASK=${s.taskId}`);
    break;
  }
  case 'standards': {
    if (s.stage !== 'standards' && !s.pendingApplied) fail(`STATE=refused 当前阶段「${STAGES[s.stage]}」没有已冻结的检测标准`);
    const r = frozenStandards(ROOT, s);
    if (!r.ok) fail(`STANDARDS=fail\n${r.reasons.map(x => `- ${x}`).join('\n')}`);
    process.stdout.write(r.body);
    break;
  }
  case 'approve': {
    if (!EXECS.includes(rest[0])) fail(`用法: state.mjs approve <${EXECS.join('|')}>（已废弃）`, 2);
    fail(`STATE=refused 不能从「${STAGES[s.stage]}」直接 approve 跳过需求确认与标准核定。${nextOf(s)}`);
    break;
  }
  case 'advance': {
    const to = rest[0];
    const allowed = { executing: ['checking', 'blocked'], checking: ['done', 'blocked'] };
    if (!['checking', 'done', 'blocked'].includes(to)) fail('用法: state.mjs advance <checking|done|blocked> [--note 文字] [--human-required]', 2);
    if (!(allowed[s.stage] || []).includes(to)) fail(`STATE=refused 不能从「${STAGES[s.stage]}」变到「${STAGES[to]}」`);
    if (to === 'done' && s.taskId) {
      const proof = runScript('spec.mjs', ['gate-proof', 'done'], ROOT);
      if (!proof.ok) fail(`STATE=refused ${proof.out.trim() || '缺少当前任务的通过证据'}`);
    }
    s.stage = to;
    const note = opt(rest, '--note');
    if (note !== null) s.note = note;
    if (to === 'blocked') {
      const human = s.humanRequired || rest.includes('--human-required') || humanNote(note !== null ? note : s.note);
      s.humanRequired = human;
      s.humanReason = human ? (note !== null ? note : (s.note || 'HUMAN_REQUIRED')) : '';
    } else {
      s.humanRequired = false;
      s.humanReason = '';
    }
    save(s, `advance ${to}`);
    console.log(`STATE=${to}${s.humanRequired ? ' HUMAN_REQUIRED' : ''}`);
    break;
  }
  case 'submit':
  case 'resume': {
    let standards;
    if (cmd === 'submit') {
      if (rest.length !== 1) fail('用法: state.mjs submit <确认包文件>（仅在开发者确认需求后运行）', 2);
      if (s.stage !== 'planning') fail(`STATE=refused 只有「规划中」才能提交需求确认包，当前是「${STAGES[s.stage]}」。${nextOf(s)}`);
      let text;
      try { text = fs.readFileSync(path.resolve(ROOT, rest[0]), 'utf8'); } catch { fail(`SUBMIT=fail 读不到确认包文件：${rest[0]}`); }
      if (!text.trim()) fail(`SUBMIT=fail 确认包文件是空的：${rest[0]}`);
      const g = checkGate(ROOT, text, s);
      if (!g.ok) fail(`SUBMIT=fail\n${denyText(g.reasons)}`);
      const meta = parsePlanText(text).meta;
      if (!meta.chain || !EXECS.includes(meta.exec)) fail('SUBMIT=fail 确认包缺少有效链路或执行命令');
      const frozen = {
        taskId: s.taskId || newTaskId(),
        project: s.project || projectId(ROOT),
        chain: s.chain || meta.chain,
        frontend: meta.frontend,
        pendingHash: sha256(text),
        inputHash: inputHash(ROOT),
      };
      const built = buildStandards(ROOT, { ...frozen, exec: meta.exec, planText: text });
      if (built.blocked) fail('SUBMIT=fail 空变更且没有历史回归断言：没有可执行的检测标准，请在规划中补充断言');
      standards = built.body;
      writeAtomic(path.join(ROOT, PENDING_REL), text);
      writeAtomic(path.join(ROOT, STANDARDS_REL), standards);
      Object.assign(s, frozen, {
        stage: 'standards',
        approvalMode: APPROVAL_MODE,
        pendingPlan: PENDING_REL,
        standardsPath: STANDARDS_REL,
        standardsHash: sha256(standards),
        pendingExec: meta.exec,
        pendingChain: meta.chain,
        standardsReady: true,
        pendingApplied: false,
      });
      save(s, `freeze standards ${meta.exec}`);
    } else {
      if (rest.length) fail('用法: state.mjs resume', 2);
      if (s.stage !== 'standards') fail(`STATE=refused 只有「检测标准核定中」才能续核，当前是「${STAGES[s.stage]}」`);
      if (s.approvalMode !== APPROVAL_MODE) fail(`STATE=refused ${LEGACY_NOTICE}`);
      const r = frozenStandards(ROOT, s);
      if (!r.ok) fail(`SUBMIT=fail 核定未通过：\n${r.reasons.map(x => `- ${x}`).join('\n')}`);
      standards = r.body;
    }
    // 应用入口在写入前重新读取冻结稿、检查授权、重算并核对标准全文。
    const ap = applyPending(ROOT, standards);
    if (!ap.ok) fail(`SUBMIT=fail 核定或需求写入失败，阶段仍是「检测标准核定中」，冻结草案保留且未生成执行参数。修复后用 state.mjs resume 续核：\n${ap.out}`);
    const exec = ap.exec || s.pendingExec;
    if (!EXECS.includes(exec)) fail(`SUBMIT=fail 未知执行命令：${exec || '-'}`);
    const stage = exec === 'check-fix' ? 'checking' : 'executing';
    Object.assign(s, {
      stage,
      exec,
      plan: ap.archive,
      contractHash: sha256(fs.readFileSync(path.join(CC, '.runtime', 'approved.json'), 'utf8')),
      standardsReady: false,
      pendingApplied: true,
      note: '',
      humanRequired: false,
      humanReason: '',
    });
    save(s, `verify standards ${exec}`);
    const e = runScript('spec.mjs', ['exec-entry', exec], ROOT);
    const entry = e.ok ? e.out.trim() : '';
    console.log(`SUBMIT=ok EXEC=${exec} ARCHIVE=${ap.archive}`);
    console.log(`TASK=${s.taskId}`);
    for (const line of ap.out.split('\n')) if (/^BASE(?:_ASSERTS)?=/.test(line)) console.log(line);
    console.log(nextText(exec, ap.archive, entry));
    break;
  }
  case 'require': {
    const want = rest[0];
    if (!STAGES[want]) fail(`用法: state.mjs require <${Object.keys(STAGES).join('|')}> [--exec 名称]`, 2);
    const exec = opt(rest, '--exec');
    if (s.stage !== want) fail(`STATE=refused 当前阶段是「${STAGES[s.stage]}」，本命令只在「${STAGES[want]}」时运行。${lineOf(s)}`);
    if (exec && s.exec !== exec) fail(`STATE=refused 当前批准执行的是 ${s.exec || '-'}，不是 ${exec}`);
    if (['executing', 'checking'].includes(want)) {
      if (!s.plan) fail(`STATE=refused 缺少已写入的确认包存档，拒绝伪造执行入口。${lineOf(s)}`);
      if (!fs.existsSync(path.resolve(ROOT, s.plan))) fail(`STATE=refused 确认包存档不存在：${s.plan}，拒绝伪造执行入口`);
    }
    console.log(`STATE=ok ${want}${exec ? ` ${exec}` : ''}`);
    break;
  }
  case 'note': {
    s.note = rest.join(' ');
    if (s.stage === 'blocked' && humanNote(s.note)) {
      s.humanRequired = true;
      s.humanReason = s.note || 'HUMAN_REQUIRED';
    }
    save(s, 'note');
    console.log('NOTE=ok');
    break;
  }
  case 'reset': {
    cleanupRuntime();
    Object.assign(s, { ...DEFAULTS, history: s.history || [] });
    save(s, 'reset');
    console.log('STATE=idle');
    break;
  }
  case 'render':
    render(s);
    console.log('RENDER=ok');
    break;
  default:
    fail('用法: state.mjs get | line | start <链路> | standards | submit <确认包文件> | resume | advance <checking|done|blocked> [--note 文字] | require <阶段> [--exec 名称] | note <文字> | reset | render', 2);
}
