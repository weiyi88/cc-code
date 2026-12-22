#!/usr/bin/env node
// cc-code 链路状态机（零 LLM）。状态存 .cc-code/.runtime/state.json（本机），每次变更后重写 .cc-code/status.md。
//
//   get                              输出状态 JSON
//   line                             一行人话：链路 / 阶段 / 下一步（钩子注入用）
//   start <plan-mvp|plan-feature|plan-debug> [--force]   进入规划中；检测标准确认中 / 执行中 / 检测中 / 待人工处理时拒绝
//   standards                        重印当前冻结草案生成的第二份检测标准全文（仅检测标准确认中）
//   submit <确认包文件>              两步回退（与钩子 ExitPlanMode 共用 lib/plan-gate.mjs）：
//                                    规划中：检查第一份确认包，只冻结草案并返回 STANDARDS=ready + 完整第二份正文，不写业务文件；
//                                    检测标准确认中：只接受完整一致的第二份正文，核对通过才写需求、存档、base.json 并生成执行参数
//   approve <...>                    已废弃：拒绝从规划中或检测标准确认中直接推进，必须走两次确认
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
  standards: '检测标准确认中',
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
      return `在规划模式中完成访谈与切分，写好第一份确认包后提交（ExitPlanMode）；第一次批准只冻结草案与候选断言，不写入业务文件；没有规划模式时，开发者明确批准后运行 node ${path.join(SCRIPTS, 'state.mjs')} submit <确认包文件>`;
    case 'standards':
      return '第一次确认已冻结草案，尚未写入；重新进入规划模式，原样提交完整第二份检测标准（标题「确认检测标准并执行」）等待第二次确认；可运行 node ' +
        `${path.join(SCRIPTS, 'state.mjs')} standards 重印全文；没有规划模式时，开发者明确确认后运行 node ${path.join(SCRIPTS, 'state.mjs')} submit <第二份文件>`;
    case 'executing':
      return `先确认已运行 node ${path.join(SCRIPTS, 'spec.mjs')} preflight 且 PREFLIGHT=ok，再立即调用 /cc-code:${s.exec}`;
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
      if (s.stage === 'standards') fail('STATE=refused 检测标准确认中，先提交完整第二份检测标准或运行 state.mjs reset；确定放弃加 --force');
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
    if (s.stage !== 'standards') fail(`STATE=refused 只有「检测标准确认中」才能重印检测标准，当前是「${STAGES[s.stage]}」`);
    const r = frozenStandards(ROOT, s);
    if (!r.ok) fail(`STANDARDS=fail\n${r.reasons.map(x => `- ${x}`).join('\n')}`);
    process.stdout.write(r.body);
    break;
  }
  case 'approve': {
    const exec = rest[0];
    if (!EXECS.includes(exec)) fail(`用法: state.mjs approve <${EXECS.join('|')}> [计划存档]（已废弃，必须走两次确认）`, 2);
    if (s.stage === 'planning') {
      fail('STATE=refused 不能从「规划中」直接 approve 跳过检测标准确认；必须先提交第一份确认包冻结草案，再原样提交完整第二份检测标准');
    }
    if (s.stage === 'standards') {
      fail('STATE=refused 检测标准尚未完成第二次确认；approve 不能代替原样提交第二份「确认检测标准并执行」，请用 state.mjs standards 重印全文后 submit');
    }
    fail(`STATE=refused 不能直接 approve；当前阶段是「${STAGES[s.stage]}」，只有完成第二次确认时由 state.mjs submit 自动写入并生成执行参数`);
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
  case 'submit': {
    const file = rest[0];
    if (!file) fail('用法: state.mjs submit <确认包文件>（第一份或第二份，仅在开发者批准后运行）', 2);
    if (!['planning', 'standards'].includes(s.stage)) {
      fail(`STATE=refused 只有「规划中」才能提交确认包（检测标准确认中提交第二份），当前是「${STAGES[s.stage]}」`);
    }
    let text = '';
    try { text = fs.readFileSync(path.resolve(ROOT, file), 'utf8'); } catch { fail(`SUBMIT=fail 读不到确认包文件：${file}`); }
    if (!text.trim()) fail(`SUBMIT=fail 确认包文件是空的：${file}`);
    const pid = projectId(ROOT);

    if (s.stage === 'planning') {
      if (s.project && s.project !== pid) {
        fail(`SUBMIT=fail 错误项目：当前项目标识 ${pid} 与任务的 ${s.project} 不一致；请在本任务所属项目内提交`);
      }
      const g = checkGate(ROOT, text, s);
      if (!g.ok) fail(`SUBMIT=fail\n${denyText(g.reasons)}`);
      const meta = parsePlanText(text).meta;
      if (!meta.chain || !meta.exec) fail('SUBMIT=fail 第一份确认包缺少链路或执行命令');
      if (s.chain && meta.chain !== s.chain) fail(`SUBMIT=fail 错误链路：确认包写的链路是 ${meta.chain}，当前进行中的是 ${s.chain}`);
      const taskId = s.taskId || newTaskId();
      const project = s.project || pid;
      const pendingHash = sha256(text);
      const baseHash = inputHash(ROOT);
      const built = buildStandards(ROOT, {
        taskId,
        project,
        chain: s.chain || meta.chain,
        exec: meta.exec,
        frontend: meta.frontend,
        pendingHash,
        inputHash: baseHash,
        planText: text,
      });
      writeAtomic(path.join(ROOT, PENDING_REL), text);
      writeAtomic(path.join(ROOT, STANDARDS_REL), built.body);
      Object.assign(s, {
        stage: 'standards',
        taskId,
        project,
        pendingPlan: PENDING_REL,
        pendingHash,
        standardsPath: STANDARDS_REL,
        standardsHash: sha256(built.body),
        pendingExec: meta.exec,
        pendingChain: meta.chain,
        frontend: meta.frontend,
        inputHash: baseHash,
        standardsReady: true,
        pendingApplied: false,
        exec: '',
        plan: '',
        note: '',
        humanRequired: false,
        humanReason: '',
      });
      save(s, `freeze standards ${meta.exec}`);
      console.log('STANDARDS=ready');
      console.log(`TASK=${taskId}`);
      console.log(`CHAIN=${s.chain}`);
      console.log(`EXEC=${meta.exec}`);
      console.log('下一步：第一次确认只冻结了草案，尚未写入任何业务文件、也没有生成执行参数。请重新进入规划模式，把下面从标题「确认检测标准并执行」开始到末尾的完整第二份正文原样提交 ExitPlanMode，标题为「确认检测标准并执行」，等待开发者第二次确认；不要调用执行命令。没有规划模式时，开发者明确确认后运行 node ' +
        `${path.join(SCRIPTS, 'state.mjs')} submit <第二份文件>。`);
      console.log('');
      process.stdout.write(built.body);
      break;
    }

    const g = checkGate(ROOT, text, s);
    if (!g.ok) fail(`SUBMIT=fail\n${denyText(g.reasons, 'standards')}`);
    const ap = applyPending(ROOT, text);
    if (!ap.ok) fail(`SUBMIT=fail 需求写入失败，阶段仍是「检测标准确认中」，冻结草案保留且未生成执行参数：\n${ap.out}`);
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
    save(s, `confirm standards ${exec}`);
    const e = runScript('spec.mjs', ['exec-entry', exec], ROOT);
    const entry = e.ok ? e.out.trim() : '';
    console.log(`SUBMIT=ok EXEC=${exec} ARCHIVE=${ap.archive}`);
    console.log(`TASK=${s.taskId}`);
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
    fail('用法: state.mjs get | line | start <链路> | standards | submit <确认包文件> | advance <checking|done|blocked> [--note 文字] | require <阶段> [--exec 名称] | note <文字> | reset | render', 2);
}
