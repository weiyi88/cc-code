#!/usr/bin/env node
// cc-code 链路状态机（零 LLM）。状态存 .cc-code/.runtime/state.json（本机），每次变更后重写 .cc-code/status.md。
//
//   get                              输出状态 JSON
//   line                             一行人话：链路 / 阶段 / 下一步（钩子注入用）
//   start <plan-mvp|plan-feature|plan-debug>   进入规划中（执行中或检测中时拒绝，除非 --force）
//   approve <agent-mvp|agent-feature|agent-uiux|check-fix> [计划存档路径]
//                                    规划中 → 执行中（agent-*）或 检测中（check-fix）
//   advance <checking|done|blocked> [--note 文字]
//                                    执行中 → 检测中 / 待处理；检测中 → 待 pr / 待处理
//   submit <确认包文件>              没有规划模式（如 claude -p 无交互）时提交确认包，⛔ 仅在开发者明确批准后运行。
//                                    与钩子 ExitPlanMode 的检查 + 批准完全相同（共用 lib/plan-gate.mjs）：只在「规划中」可用；
//                                    检查不过输出 SUBMIT=fail + 原因、退出码 1、不改任何东西；通过则写需求、存档、base.json，
//                                    按头部「执行：」批准，输出 SUBMIT=ok 与下一步
//   require <阶段> [--exec 名称]     入口校验：当前阶段（与执行命令）不符则退出码 1
//   note <文字>                      写最近结果
//   reset                            回到空闲

import fs from 'node:fs';
import path from 'node:path';
import { checkGate, applyGate, denyText, nextText, SCRIPTS } from './lib/plan-gate.mjs';

const ROOT = process.cwd();
const CC = path.join(ROOT, '.cc-code');
const FILE = path.join(CC, '.runtime', 'state.json');
const STATUS = path.join(CC, 'status.md');

const STAGES = {
  idle: '空闲',
  planning: '规划中',
  executing: '执行中',
  checking: '检测中',
  done: '待 pr',
  blocked: '待处理',
};
const CHAINS = ['plan-mvp', 'plan-feature', 'plan-debug'];
const EXECS = ['agent-mvp', 'agent-feature', 'agent-uiux', 'check-fix'];

function fail(msg, code = 1) {
  process.stdout.write(`${msg}\n`);
  process.exit(code);
}

function now() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function load() {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (s && typeof s === 'object' && STAGES[s.stage]) return s;
  } catch {}
  return { chain: '', stage: 'idle', exec: '', plan: '', note: '', updated: '', history: [] };
}

function nextOf(s) {
  switch (s.stage) {
    case 'planning': return `在规划模式中完成访谈与切分，写好确认包后提交（ExitPlanMode），等开发者批准；没有规划模式时，开发者明确批准后运行 node ${path.join(SCRIPTS, 'state.mjs')} submit <确认包文件>`;
    case 'executing': return `立即调用 /cc-code:${s.exec}`;
    case 'checking': return '执行工作流在检测与修复中；它中断了就运行 /cc-code:check-fix 续跑（收尾由 check-scope.sh finish 推进到 done 或 blocked）';
    case 'done': return '链路已结束，检测通过；开发者决定是否运行 /cc-code:pr';
    case 'blocked': return '链路已结束，有未通过或挂起的项，见最终报告';
    default: return '无进行中的链路；运行 /cc-code:plan-mvp、plan-feature 或 plan-debug 开始';
  }
}

function lineOf(s) {
  if (s.stage === 'idle') return 'cc-code：无进行中的链路';
  return `cc-code 链路：${s.chain || '-'}｜阶段：${STAGES[s.stage]}${s.exec ? `｜执行：${s.exec}` : ''}｜下一步：${nextOf(s)}`;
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
    ['链路', s.chain || '-'],
    ['阶段', STAGES[s.stage]],
    ['执行', s.exec || '-'],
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

function opt(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] || '' : null;
}

if (!fs.existsSync(CC)) fail('当前目录没有 .cc-code/，先运行 /cc-code:init', 4);

const [cmd, ...rest] = process.argv.slice(2);
const s = load();

switch (cmd) {
  case 'get':
    console.log(JSON.stringify({ ...s, stageName: STAGES[s.stage], next: nextOf(s) }, null, 2));
    break;
  case 'line':
    console.log(lineOf(s));
    break;
  case 'start': {
    const chain = rest[0];
    if (!CHAINS.includes(chain)) fail(`用法: state.mjs start <${CHAINS.join('|')}>`, 2);
    if (['executing', 'checking'].includes(s.stage) && !rest.includes('--force')) {
      fail(`STATE=refused 上一条链路（${s.chain}）还在${STAGES[s.stage]}，先让它跑完；确定放弃就运行 state.mjs reset`);
    }
    Object.assign(s, { chain, stage: 'planning', exec: '', plan: '', note: '' });
    save(s, `start ${chain}`);
    console.log(`STATE=planning CHAIN=${chain}`);
    break;
  }
  case 'approve': {
    const exec = rest[0];
    if (!EXECS.includes(exec)) fail(`用法: state.mjs approve <${EXECS.join('|')}> [计划存档]`, 2);
    if (s.stage !== 'planning') fail(`STATE=refused 只有「规划中」才能批准，当前是「${STAGES[s.stage]}」`);
    Object.assign(s, { stage: exec === 'check-fix' ? 'checking' : 'executing', exec, plan: rest[1] || s.plan });
    save(s, `approve ${exec}`);
    console.log(`STATE=${s.stage} EXEC=${exec}`);
    break;
  }
  case 'advance': {
    const to = rest[0];
    const allowed = { executing: ['checking', 'blocked'], checking: ['done', 'blocked'] };
    if (!['checking', 'done', 'blocked'].includes(to)) fail('用法: state.mjs advance <checking|done|blocked> [--note 文字]', 2);
    if (!(allowed[s.stage] || []).includes(to)) fail(`STATE=refused 不能从「${STAGES[s.stage]}」变到「${STAGES[to]}」`);
    s.stage = to;
    const note = opt(rest, '--note');
    if (note !== null) s.note = note;
    save(s, `advance ${to}`);
    console.log(`STATE=${to}`);
    break;
  }
  case 'submit': {
    const file = rest[0];
    if (!file) fail('用法: state.mjs submit <确认包文件>（仅在开发者批准后运行）', 2);
    if (s.stage !== 'planning') fail(`STATE=refused 只有「规划中」才能提交确认包，当前是「${STAGES[s.stage]}」`);
    let text = '';
    try { text = fs.readFileSync(path.resolve(ROOT, file), 'utf8'); } catch { fail(`SUBMIT=fail 读不到确认包文件：${file}`); }
    if (!text.trim()) fail(`SUBMIT=fail 确认包文件是空的：${file}`);
    const g = checkGate(ROOT, text, s);
    if (!g.ok) fail(`SUBMIT=fail\n${denyText(g.reasons)}`);
    const r = applyGate(ROOT, text);
    if (!r.ok && r.step === 'apply') fail(`SUBMIT=fail 确认包写入失败，阶段仍是「规划中」。原因：\n${r.out}`);
    if (!r.ok) fail(`SUBMIT=fail 需求已写入，但状态推进失败：${r.out}`);
    console.log(`SUBMIT=ok EXEC=${r.exec} ARCHIVE=${r.archive}`);
    console.log(nextText(r.exec, r.archive, r.entry));
    break;
  }
  case 'require': {
    const want = rest[0];
    if (!STAGES[want]) fail(`用法: state.mjs require <${Object.keys(STAGES).join('|')}> [--exec 名称]`, 2);
    const exec = opt(rest, '--exec');
    if (s.stage !== want) fail(`STATE=refused 当前阶段是「${STAGES[s.stage]}」，本命令只在「${STAGES[want]}」时运行。${lineOf(s)}`);
    if (exec && s.exec !== exec) fail(`STATE=refused 当前批准执行的是 ${s.exec || '-'}，不是 ${exec}`);
    console.log(`STATE=ok ${want}${exec ? ` ${exec}` : ''}`);
    break;
  }
  case 'note': {
    s.note = rest.join(' ');
    save(s, 'note');
    console.log('NOTE=ok');
    break;
  }
  case 'reset': {
    Object.assign(s, { chain: '', stage: 'idle', exec: '', plan: '', note: '' });
    save(s, 'reset');
    console.log('STATE=idle');
    break;
  }
  case 'render':
    render(s);
    console.log('RENDER=ok');
    break;
  default:
    fail('用法: state.mjs get | line | start <链路> | approve <执行命令> [存档] | submit <确认包文件>（仅在开发者批准后运行） | advance <checking|done|blocked> [--note 文字] | require <阶段> [--exec 名称] | note <文字> | reset | render', 2);
}
