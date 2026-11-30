export const meta = {
  name: 'cc-code-build',
  description: 'cc-code 开发：dev 按模块依赖并发实现，检测员同时按断言写检测脚本（两条线并行，互不等待）',
  phases: [
    { title: '开发', detail: '模块前置一完成即开工，最多 concurrency 个 dev 同时' },
    { title: '检测脚本', detail: '只看需求写脚本，最多 checkerConcurrency 个检测员同时' },
  ],
}

// 宿主契约：脚本体在 async 上下文执行，顶层 await / return 合法；脚本里不能读写文件、不能运行命令。
// args 由主会话从 spec.mjs modules 与 check-scope.sh covers 的输出拼好传入：
//   projectRoot, pluginRoot, chain, planArchive, designFile
//   modules:    [{ code, name, deps, write, file, asserts, common }]      要开发的模块；为空则只写检测脚本
//   scriptWork: [{ code, file, asserts: [{ id, kind }] }]                 kind = NEW | STALE
//   answers:    主会话对上一轮 dev 疑问的回答（原文），可空
//   concurrency, checkerConcurrency, devAgentType, checkerAgentType

const cfg = args || {}
const ROOT = cfg.projectRoot || '.'
const P = cfg.pluginRoot || '${CLAUDE_PLUGIN_ROOT}'
const MODULES = Array.isArray(cfg.modules) ? cfg.modules : []
const SCRIPT_WORK = Array.isArray(cfg.scriptWork) ? cfg.scriptWork.filter(w => Array.isArray(w.asserts) && w.asserts.length) : []
const DEV_LIMIT = cfg.concurrency || 3
const CHECK_LIMIT = cfg.checkerConcurrency || 6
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
    questions: { type: 'array', items: { type: 'object', properties: { question: { type: 'string' }, recommend: { type: 'string' } }, required: ['question', 'recommend'] } },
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

function devPrompt(m) {
  const commonPart = m.common
    ? `本模块是「公共」模块：负责脚手架、依赖安装、全局布局、路由注册${DESIGN ? `、按 ${DESIGN} 第九章生成各端主题文件（只放令牌，页面只引用它）` : ''}，以及检测依赖（有前端时把 npm 包 playwright 装为开发依赖，并保证 _index.md「项目命令」里的安装 / 构建 / 启动 / 检测依赖命令都能跑通）。有中后台端时，用 bash ${P}/scripts/admin-base.sh <后台目录> 取 shadcn-admin 基座，规则见 ${P}/references/frontend.md 第三节。`
    : ''
  return `模式：模块开发。项目根：${ROOT}。
模块：${m.code} ${m.name}。需求文件：${ROOT}/${m.file.replace(/^\.\//, '')}（读全文）；总览：${INDEX}（只读需求摘要、端与形态、全局规则、项目命令）${DESIGN ? `；视觉数值：${DESIGN}（只读）` : ''}。
要实现的断言：${(m.asserts || []).join('、') || '（见需求文件）'}。
只准写：${(m.write || []).join('、')}。范围外的文件哪怕一行也不动，写进 outOfScope（文件 + 原因）；依赖安装产生的锁文件与依赖目录不算越界。
${commonPart}
工作区里已有本模块的实现（上次中断留下的）就先核对、只补缺的。
需求文件里的页面元素 testid、路由、接口方法与路径必须照写，检测员按它们写脚本。
需求没写清、且会改变用户看得到的结果的，不发明：这部分不做，写进 questions（一句业务语言问题 + 推荐答案），其余照做；内部实现细节自己定。
${ANSWERS ? `主会话对上一轮疑问的回答（按此执行）：\n${ANSWERS}\n` : ''}不写测试、不跑检测。完成后按结构化格式交回：module、files（列全改动文件）、complete（本模块断言涉及的功能是否全部实现）、outOfScope、questions、note。`
}

function scriptPrompt(w) {
  const list = w.asserts.map(a => `${a.id}（${a.kind === 'STALE' ? '断言原文改了，重写已有脚本' : '新写'}）`).join('、')
  return `模式：写检测脚本。项目根：${ROOT}。
模块：${w.code}。需求文件：${ROOT}/${w.file.replace(/^\.\//, '')}；总览：${INDEX}（只读「项目命令」与「端与形态」）。
要写的断言：${list}。
此时业务代码可能还在写，⛔ 读业务代码、⛔ 运行脚本去打应用；脚本只依据需求原文（断言、页面 testid 与路由、接口方法与路径）。
每条断言一个脚本：${ROOT}/.cc-code/test/check/${w.code}/<断言号>.mjs（Node 18+，接口用 fetch，页面用 import { chromium } from 'playwright'，playwright 由「公共」模块装在项目开发依赖里）；地址取环境变量 CC_BASE_URL，缺省用「项目命令」里的地址；页面元素按 data-testid 属性定位；通过退出码 0，不通过退出码 1，并在最后一行打印「期望 X，实际 Y」。脚本零注释。
脚本运行时当前目录是项目根；多个脚本会并发跑在同一个服务上，每个脚本用带随机后缀的唯一数据自己准备前置条件，只判断自己造的数据；断言要求全新或空的环境时，用「项目命令」里的启动命令另起一个实例（PORT 换成空闲端口），测完关掉。
写完一个就登记：bash ${P}/scripts/check-scope.sh covers-write ${w.code} <断言号> .cc-code/test/check/${w.code}/<断言号>.mjs（在项目根运行）。
只检查断言原文写了的内容，⛔ 加严或放宽。断言含糊到无法写成脚本的，不写，写进 blocked（断言号 + 一句原因）。
可以用 node --check 检查语法。完成后按结构化格式交回：module、written、blocked、note。`
}

async function pool(items, limit, fn) {
  const results = []
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

async function buildModules() {
  const inSet = new Set(MODULES.map(m => m.code))
  const st = new Map(MODULES.map(m => [m.code, '待做']))
  const dependents = new Map()
  for (const m of MODULES) {
    for (const d of m.deps || []) {
      if (!inSet.has(d)) continue
      if (!dependents.has(d)) dependents.set(d, [])
      dependents.get(d).push(m.code)
    }
  }
  function cascade(code) {
    for (const dep of dependents.get(code) || []) {
      if (st.get(dep) === '待做') {
        st.set(dep, '挂起')
        cascade(dep)
      }
    }
  }
  const reports = []
  const inFlight = new Map()
  async function runOne(m) {
    const res = await agent(devPrompt(m), { agentType: DEV_TYPE, label: `开发:${m.code}`, phase: '开发', schema: DEV_SCHEMA })
    if (!res) {
      st.set(m.code, '挂起')
      cascade(m.code)
      reports.push({ module: m.code, files: [], complete: false, outOfScope: [], questions: [], note: '子 agent 没有返回结果' })
      return
    }
    reports.push(res)
    const blocked = !res.complete || (res.questions || []).length > 0
    st.set(m.code, blocked ? '挂起' : '完成')
    if (blocked) cascade(m.code)
  }
  while (true) {
    for (const m of MODULES) {
      if (st.get(m.code) !== '待做' || inFlight.has(m.code)) continue
      const ready = (m.deps || []).every(d => !inSet.has(d) || st.get(d) === '完成')
      if (!ready) continue
      if (inFlight.size >= DEV_LIMIT) break
      inFlight.set(m.code, runOne(m).finally(() => inFlight.delete(m.code)))
    }
    if (inFlight.size === 0) break
    await Promise.race([...inFlight.values()])
  }
  for (const m of MODULES) if (st.get(m.code) === '待做') st.set(m.code, '挂起')
  return {
    reports,
    done: MODULES.filter(m => st.get(m.code) === '完成').map(m => m.code),
    suspended: MODULES.filter(m => st.get(m.code) === '挂起').map(m => m.code),
  }
}

async function writeScripts() {
  const out = await pool(SCRIPT_WORK, CHECK_LIMIT, w =>
    agent(scriptPrompt(w), { agentType: CHECK_TYPE, label: `检测脚本:${w.code}`, phase: '检测脚本', schema: SCRIPT_SCHEMA }))
  return SCRIPT_WORK.map((w, i) => out[i] || { module: w.code, written: [], blocked: w.asserts.map(a => ({ id: a.id, reason: '检测员没有返回结果' })) })
}

if (MODULES.length) phase('开发')
if (SCRIPT_WORK.length) log(`检测脚本与开发同时进行：${SCRIPT_WORK.length} 个模块，${SCRIPT_WORK.reduce((n, w) => n + w.asserts.length, 0)} 条断言`)

const [build, scripts] = await Promise.all([buildModules(), writeScripts()])

if (build.suspended.length) log(`挂起的模块：${build.suspended.join('、')}（有疑问、未完成或依赖的模块挂起）`)

return {
  done: build.done,
  suspended: build.suspended,
  devReports: build.reports,
  scriptReports: scripts,
}
