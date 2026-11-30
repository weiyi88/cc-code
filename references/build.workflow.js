export const meta = {
  name: 'cc-code-build',
  description: 'cc-code 开发：契约先行，所有模块同时开工；dev 与检测员共用一个槽位池，dev 优先，空槽再派检测员按断言写检测脚本',
  phases: [
    { title: '开发', detail: '所有模块一开始就可开工，按依赖模块的需求文件（约定）写，⛔ 等依赖' },
    { title: '检测脚本', detail: '每份（≤4 条断言）一个检测员，只看需求写脚本；没有 dev 可派时才占槽位' },
  ],
}

// 宿主契约：脚本体在 async 上下文执行，顶层 await / return 合法；脚本里不能读写文件、不能运行命令。
// args 由 spec.mjs build-args 生成：
//   projectRoot, pluginRoot, chain, planArchive, designFile
//   concurrency: 总槽位（dev + 检测员共用），缺省 6
//   modules:    [{ code, name, deps, write, file, asserts, common, contracts }]   要开发的模块；为空则只写检测脚本
//   scriptWork: [{ code, file, part, asserts: [{ id, kind }] }]                   每份 ≤4 条断言，kind = NEW | STALE
//   answers:    主会话对上一轮 dev 疑问的回答（原文），可空
//   devAgentType, checkerAgentType
//   旧参数 checkerConcurrency 忽略

const cfg = args || {}
const ROOT = cfg.projectRoot || '.'
const P = cfg.pluginRoot || '${CLAUDE_PLUGIN_ROOT}'
const MODULES = Array.isArray(cfg.modules) ? cfg.modules : []
const SCRIPT_WORK = Array.isArray(cfg.scriptWork) ? cfg.scriptWork.filter(w => Array.isArray(w.asserts) && w.asserts.length) : []
const LIMIT = Math.max(1, Number(cfg.concurrency) || 6)
const DEV_TYPE = cfg.devAgentType || 'cc-code:dev'
const CHECK_TYPE = cfg.checkerAgentType || 'cc-code:checker'
const DESIGN = cfg.designFile || ''
const ANSWERS = cfg.answers || ''
const INDEX = `${ROOT}/.cc-code/prd/_index.md`

const DEV_SCHEMA = {
  type: 'object',
  properties: {
    module: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    complete: { type: 'boolean' },
    outOfScope: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, reason: { type: 'string' } }, required: ['file', 'reason'] } },
    questions: { type: 'array', items: { type: 'object', properties: { question: { type: 'string' }, recommend: { type: 'string' }, implemented: { type: 'boolean' } }, required: ['question', 'recommend', 'implemented'] } },
    note: { type: 'string' },
  },
  required: ['module', 'files', 'complete'],
}

const SCRIPT_SCHEMA = {
  type: 'object',
  properties: {
    module: { type: 'string' },
    written: { type: 'array', items: { type: 'string' } },
    blocked: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'reason'] } },
    note: { type: 'string' },
  },
  required: ['module', 'written'],
}

const rel = f => `${ROOT}/${String(f || '').replace(/^\.\//, '')}`

function contractsText(m) {
  const list = (Array.isArray(m.contracts) ? m.contracts : []).map(c => {
    if (typeof c === 'string') return rel(c)
    if (c && c.file) return `${c.code ? `${c.code} ` : ''}${rel(c.file)}`
    return ''
  }).filter(Boolean)
  if (!list.length) return ''
  return `依赖模块的需求文件（约定）：${list.join('、')}。它们是约定，按约定写（路由、接口方法与路径、数据字段照约定用）；对方可能正在同时开发，⛔ 等待对方完成、⛔ 改它的文件。\n`
}

function devPrompt(m) {
  const commonPart = m.common
    ? `本模块是「公共」模块：负责脚手架、依赖声明、全局布局、路由注册${DESIGN ? `、按 ${DESIGN} 第九章生成各端主题文件（只放令牌，页面只引用它）` : ''}，以及检测依赖（有前端时把 npm 包 playwright 写进开发依赖）；写对依赖声明与 _index.md「项目命令」里安装 / 构建 / 启动 / 检测依赖命令需要的脚本配置。有中后台端时，用 bash ${P}/scripts/admin-base.sh <后台目录> 取 shadcn-admin 基座，规则见 ${P}/references/frontend.md 第三节。\n`
    : ''
  return `模式：模块开发。项目根：${ROOT}。
模块：${m.code} ${m.name}。需求文件：${rel(m.file)}（读全文）；总览：${INDEX}（只读需求摘要、端与形态、全局规则、项目命令）${DESIGN ? `；视觉数值：${DESIGN}（只读）` : ''}。
${contractsText(m)}要实现的断言：${(m.asserts || []).join('、') || '（见需求文件）'}。
只准写：${(m.write || []).join('、')}。范围外的文件哪怕一行也不动，写进 outOfScope（文件 + 原因）。
${commonPart}工作区里已有本模块的实现（上次中断留下的）就先核对、只补缺的。
需求文件里的页面元素 testid、路由、接口方法与路径必须照写，检测员按它们写脚本。
需求没写清、且会改变用户看得到的结果的，写进 questions（一句业务语言问题 + 推荐答案 + implemented）：推荐答案是常见做法、改起来代价小 → 按推荐实现并标 implemented: true；会影响业务规则或别的模块 → 这部分不做，标 implemented: false。其余照做；内部实现细节自己定。
${ANSWERS ? `主会话对上一轮疑问的回答（按此执行）：\n${ANSWERS}\n` : ''}纪律：⛔ 运行任何安装命令（npm / pnpm / yarn install、playwright install 等）、⛔ 启动服务、⛔ 跑任何检查或测试、⛔ 写测试；依赖只写进依赖声明文件，安装由检测阶段统一做。
完成后按结构化格式交回：module、files（列全改动文件）、complete（本模块断言涉及的功能是否全部实现）、outOfScope、questions、note。`
}

function scriptLabel(w) {
  return `检测脚本:${w.code}${w.part !== undefined && w.part !== null && w.part !== '' ? `#${w.part}` : ''}`
}

function scriptPrompt(w) {
  const list = w.asserts.map(a => `${a.id}（${a.kind === 'STALE' ? '断言原文改了，重写已有脚本' : '新写'}）`).join('、')
  return `模式：写检测脚本。项目根：${ROOT}。
模块：${w.code}。需求文件：${rel(w.file)}；总览：${INDEX}（只读「项目命令」与「端与形态」）。
要写的断言：${list}。
此时业务代码可能还在写，⛔ 读业务代码、⛔ 运行脚本去打应用；脚本只依据需求原文（断言、页面 testid 与路由、接口方法与路径）。
每条断言一个脚本：${ROOT}/.cc-code/test/check/${w.code}/<断言号>.mjs（Node 18+，接口用 fetch，页面用 import { chromium } from 'playwright'，playwright 由「公共」模块写在项目开发依赖里，检测阶段统一安装）；地址取环境变量 CC_BASE_URL，缺省用「项目命令」里的地址；页面元素按 data-testid 属性定位；通过退出码 0，不通过退出码 1，并在最后一行打印「期望 X，实际 Y」。脚本零注释。
浏览器一律用 chromium.launch({ channel: process.env.CC_BROWSER_CHANNEL || undefined }) 启动；页面每次等待（等元素、等跳转、等请求）都显式设超时，最多 10 秒，⛔ 无限等待。
脚本运行时当前目录是项目根；多个脚本会并发跑在同一个服务上：每个脚本用带随机后缀的唯一数据自己准备前置条件，只判断自己造的数据，⛔ 断言依赖全局状态（列表第一项、总条数等）——例如要判断排序，就判断「刚新增的那条排在本脚本更早新增的条目之前」；断言要求全新或空的环境时，用「项目命令」里的启动命令另起一个实例（PORT 换成空闲端口），测完关掉。
写完一个就登记：bash ${P}/scripts/check-scope.sh covers-write ${w.code} <断言号> .cc-code/test/check/${w.code}/<断言号>.mjs（在项目根运行）。
只检查断言原文写了的内容，⛔ 加严或放宽。断言含糊到无法写成脚本的，不写，写进 blocked（断言号 + 一句原因）。
⛔ 运行 playwright install 或任何安装命令；可以用 node --check 检查语法。完成后按结构化格式交回：module、written、blocked、note。`
}

const devReports = new Array(MODULES.length)
const scriptReports = new Array(SCRIPT_WORK.length)
const state = new Map()

async function runDev(m, i) {
  const res = await agent(devPrompt(m), { agentType: DEV_TYPE, label: `开发:${m.code}`, phase: '开发', schema: DEV_SCHEMA })
  if (!res) {
    devReports[i] = { module: m.code, files: [], complete: false, outOfScope: [], questions: [], note: '子 agent 没有返回结果' }
    state.set(m.code, '挂起')
    return
  }
  devReports[i] = res
  const blocked = !res.complete || (Array.isArray(res.questions) && res.questions.some(q => !q || q.implemented !== true))
  state.set(m.code, blocked ? '挂起' : '完成')
}

async function runScript(w, i) {
  const res = await agent(scriptPrompt(w), { agentType: CHECK_TYPE, label: scriptLabel(w), phase: '检测脚本', schema: SCRIPT_SCHEMA, effort: 'low' })
  scriptReports[i] = res || { module: w.code, part: w.part, written: [], blocked: w.asserts.map(a => ({ id: a.id, reason: '检测员没有返回结果' })) }
}

const queue = [
  ...MODULES.map((m, i) => () => runDev(m, i)),
  ...SCRIPT_WORK.map((w, i) => () => runScript(w, i)),
]

if (MODULES.length) phase('开发')
log(`共 ${LIMIT} 个槽位：${MODULES.length} 个模块同时可开工（dev 优先），${SCRIPT_WORK.length} 份检测脚本共 ${SCRIPT_WORK.reduce((n, w) => n + w.asserts.length, 0)} 条断言在空槽时派出`)

let next = 0
async function worker() {
  while (next < queue.length) {
    const task = queue[next++]
    try { await task() } catch (e) { log(`子任务异常：${e && e.message ? e.message : e}`) }
  }
}
await Promise.all(Array.from({ length: Math.min(LIMIT, queue.length) }, worker))

MODULES.forEach((m, i) => {
  if (!devReports[i]) {
    devReports[i] = { module: m.code, files: [], complete: false, outOfScope: [], questions: [], note: '子 agent 没有返回结果' }
    state.set(m.code, '挂起')
  }
})
SCRIPT_WORK.forEach((w, i) => {
  if (!scriptReports[i]) scriptReports[i] = { module: w.code, part: w.part, written: [], blocked: w.asserts.map(a => ({ id: a.id, reason: '检测员没有返回结果' })) }
})

const done = MODULES.filter(m => state.get(m.code) === '完成').map(m => m.code)
const suspended = MODULES.filter(m => state.get(m.code) !== '完成').map(m => m.code)

if (suspended.length) log(`挂起的模块：${suspended.join('、')}（有疑问、未完成或没有返回结果；各模块独立，不牵连其它模块）`)

return { done, suspended, devReports, scriptReports }
