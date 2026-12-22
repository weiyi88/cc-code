export const meta = {
  name: 'cc-code-build',
  description: 'cc-code 开发工作流：执行链路分两次调用它——第一次只写检测脚本，spec.mjs preflight 通过后第二次才开发业务；模块按契约并行开工，dev 与检测员共用槽位池、dev 优先',
  phases: [
    { title: '检测脚本', detail: '链路第一次调用时开展：每份（一小批断言，条数由 build-args 定）一个检测员，按提示里的断言原文与页面元素表、基于 check-lib 一轮写完；写完由 spec.mjs preflight 核对，通过后才进入第二次调用的业务开发' },
    { title: '开发', detail: '链路第二次调用（preflight 通过后）时开展：所有模块按契约并行开工，按依赖模块的需求文件（约定）写，⛔ 等依赖' },
  ],
}

// 宿主契约：脚本体在 async 上下文执行，顶层 await / return 合法；脚本里不能读写文件、不能运行命令。
// args 由 spec.mjs build-args 生成：
//   projectRoot, pluginRoot, chain, planArchive, designFile
//   concurrency: 总槽位（dev + 检测员共用），缺省 6
//   waitMs:      检测脚本每次等待的上限（毫秒，profile 的 check.waitMs），缺省 10000
//   assertsPerTask: 每份检测脚本任务最多几条断言，缺省 4
//   modules:    [{ code, name, deps, write, file, asserts, common, contracts, pages, apis, assertRows }]   要开发的模块；为空则只写检测脚本
//               pages: [{ code, name, route, elements: [{ name, testid, desc }] }]；apis: [{ method, path, desc, input, output }]
//               assertRows: [{ id, scene, pre, op, expect }]
//   scriptWork: [{ code, file, part, asserts: [{ id, kind, scene, pre, op, expect }], pages, apis }]   每份 ≤assertsPerTask 条断言，kind = NEW | STALE
//   answers:    主会话对上一轮 dev 疑问的回答（原文），可空
//   devAgentType, checkerAgentType
//   旧参数 checkerConcurrency 忽略
// 精简参数（spec.mjs exec-args 的输出）：modules 只有 { code, name, deps, common, write, file }，scriptWork 只有 { code, part, ids }；
//   这时任务单不进提示词，dev / 检测员各自运行 spec.mjs task dev <码> / task script <码> <part> 领取（数据来自 .runtime/build-args.json）

const cfg = args || {}
const ROOT = cfg.projectRoot || '.'
const P = cfg.pluginRoot || '${CLAUDE_PLUGIN_ROOT}'
const MODULES = Array.isArray(cfg.modules) ? cfg.modules : []
const idsOf = w => {
  const list = Array.isArray(w.asserts) ? w.asserts.map(a => (a && typeof a === 'object' ? a.id : a)) : Array.isArray(w.ids) ? w.ids : []
  return list.map(x => String(x === undefined || x === null ? '' : x).trim()).filter(Boolean)
}
const SCRIPT_WORK = Array.isArray(cfg.scriptWork) ? cfg.scriptWork.filter(w => idsOf(w).length) : []
const compactDev = m => !Array.isArray(m.assertRows) && !Array.isArray(m.pages) && !Array.isArray(m.asserts)
const compactScript = w => !Array.isArray(w.asserts)
const LIMIT = Math.max(1, Number(cfg.concurrency) || 6)
const WAIT_SEC = Number((Math.max(1000, Number(cfg.waitMs) || 10000) / 1000).toFixed(1))
const PER_TASK = Math.max(1, Number(cfg.assertsPerTask) || 4)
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
    note: { type: 'string', maxLength: 120 },
  },
  required: ['module', 'files', 'complete'],
}

const SCRIPT_SCHEMA = {
  type: 'object',
  properties: {
    module: { type: 'string' },
    written: { type: 'array', items: { type: 'string' } },
    blocked: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'reason'] } },
    note: { type: 'string', maxLength: 120 },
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

const cell = v => String(v === undefined || v === null ? '' : v).replace(/\|/g, '／').replace(/\s*\n\s*/g, ' ')

function assertTable(rows, withKind) {
  if (!rows.length) return ''
  const head = withKind ? '| 断言 | 写法 | 场景 | 前置 | 操作 | 期望 |\n| --- | --- | --- | --- | --- | --- |' : '| 断言 | 场景 | 前置 | 操作 | 期望 |\n| --- | --- | --- | --- | --- |'
  const line = a => `| ${[a.id, ...(withKind ? [a.kind === 'STALE' ? '原文改了，重写已有脚本' : '新写'] : []), a.scene, a.pre, a.op, a.expect].map(cell).join(' | ')} |`
  return `${head}\n${rows.map(line).join('\n')}`
}

function pagesText(pages) {
  if (!Array.isArray(pages) || !pages.length) return '（本模块没有页面）'
  return pages.map(p => {
    const els = Array.isArray(p.elements) ? p.elements : []
    const table = els.length ? `\n| 元素 | testid | 说明 |\n| --- | --- | --- |\n${els.map(e => `| ${cell(e.name)} | ${cell(e.testid)} | ${cell(e.desc)} |`).join('\n')}` : '\n（没有元素表）'
    return `${p.code} ${p.name}${p.route ? `　路由：${p.route}` : ''}${table}`
  }).join('\n\n')
}

function apisText(apis) {
  if (!Array.isArray(apis) || !apis.length) return '（本模块没有接口表）'
  return `| 方法 | 路径 | 用途 | 关键入参 | 关键出参 |\n| --- | --- | --- | --- | --- |\n${apis.map(a => `| ${[a.method, a.path, a.desc, a.input, a.output].map(cell).join(' | ')} |`).join('\n')}`
}

function devPrompt(m) {
  if (compactDev(m)) return devCompactPrompt(m)
  const commonPart = m.common
    ? `本模块是「公共」模块：负责脚手架、依赖声明、全局布局、路由注册${DESIGN ? `、按 ${DESIGN} 第九章生成各端主题文件（只放令牌，页面只引用它）` : ''}，以及检测依赖（有前端时把 npm 包 playwright 写进开发依赖）；写对依赖声明与 _index.md「项目命令」里安装 / 构建 / 启动 / 检测依赖命令需要的脚本配置。有中后台端时，用 bash ${P}/scripts/admin-base.sh <后台目录> 取 shadcn-admin 基座，规则见 ${P}/references/frontend.md 第三节。\n`
    : ''
  const rows = Array.isArray(m.assertRows) ? m.assertRows : []
  const assertPart = rows.length
    ? `要实现的断言（原文，检测脚本逐条按它判定）：\n${assertTable(rows, false)}\n`
    : `要实现的断言：${(m.asserts || []).join('、') || '（见需求文件）'}。\n`
  const pagePart = Array.isArray(m.pages) ? `页面与元素 testid（照写，检测脚本按 data-testid 定位）：\n${pagesText(m.pages)}\n` : ''
  const apiPart = Array.isArray(m.apis) && m.apis.length ? `接口（方法与路径照写）：\n${apisText(m.apis)}\n` : ''
  return `模式：模块开发。项目根：${ROOT}。
模块：${m.code} ${m.name}。需求文件：${rel(m.file)}（规则与边界、原型图在里面）；总览：${INDEX}（只读需求摘要、端与形态、全局规则、项目命令）${DESIGN ? `；视觉数值：${DESIGN}（只读）` : ''}。
${contractsText(m)}${assertPart}${pagePart}${apiPart}只准写：${(m.write || []).join('、')}。范围外的文件哪怕一行也不动，写进 outOfScope（文件 + 原因）。
${commonPart}工作区里已有本模块的实现（上次中断留下的）就先核对、只补缺的。
页面元素 testid、路由、接口方法与路径必须照写，检测员按它们写脚本。
需求没写清、且会改变用户看得到的结果的，写进 questions（一句业务语言问题 + 推荐答案 + implemented）：推荐答案是常见做法、改起来代价小 → 按推荐实现并标 implemented: true；会影响业务规则或别的模块 → 这部分不做，标 implemented: false。其余照做；内部实现细节自己定。
${ANSWERS ? `主会话对上一轮疑问的回答（按此执行）：\n${ANSWERS}\n` : ''}纪律：⛔ 运行任何安装命令（npm / pnpm / yarn install、playwright install 等）、⛔ 启动服务、⛔ 跑任何检查或测试、⛔ 写测试；依赖只写进依赖声明文件，安装由检测阶段统一做。
完成后按结构化格式交回：module、files（列全改动文件）、complete（本模块断言涉及的功能是否全部实现）、outOfScope、questions、note（中文、120 字以内）。`
}

function devCompactPrompt(m) {
  return `模式：模块开发。项目根：${ROOT}。模块：${m.code} ${m.name || ''}。
先在项目根运行 node ${P}/scripts/spec.mjs task dev ${m.code} 领取任务单（需求文件、约定、只准写的路径、要实现的断言原文、页面元素 testid、接口${ANSWERS ? '、主会话的回答' : ''}），按任务单完整实现；需求文件里的规则与边界、原型图也要读。
只准写任务单列出的路径（${(m.write || []).join('、')}）。范围外的文件哪怕一行也不动，写进 outOfScope（文件 + 原因）。
工作区里已有本模块的实现（上次中断留下的）就先核对、只补缺的。
页面元素 testid、路由、接口方法与路径必须照写，检测员按它们写脚本。
需求没写清、且会改变用户看得到的结果的，写进 questions（一句业务语言问题 + 推荐答案 + implemented）：推荐答案是常见做法、改起来代价小 → 按推荐实现并标 implemented: true；会影响业务规则或别的模块 → 这部分不做，标 implemented: false。其余照做；内部实现细节自己定。
纪律：⛔ 运行任何安装命令（npm / pnpm / yarn install、playwright install 等）、⛔ 启动服务、⛔ 跑任何检查或测试、⛔ 写测试；依赖只写进依赖声明文件，安装由检测阶段统一做。
完成后按结构化格式交回：module、files（列全改动文件）、complete（本模块断言涉及的功能是否全部实现）、outOfScope、questions、note（中文、120 字以内）。`
}

function scriptLabel(w) {
  return `检测脚本:${w.code}${w.part !== undefined && w.part !== null && w.part !== '' ? `#${w.part}` : ''}`
}

const LIB_EXAMPLE = `import { api, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('POST', '/api/todos', { title: '写周报' })
  expect(r.status === 201, '返回 201', r.status)
  const p = await page('/')
  await p.getByTestId('todo-add').click()
  expect(await p.getByTestId('todo-error').isVisible(), 'todo-error 可见', '不可见')
})`

function scriptPrompt(w) {
  if (compactScript(w)) return scriptCompactPrompt(w)
  const dir = `${ROOT}/.cc-code/test/check/${w.code}`
  return `模式：写检测脚本。项目根：${ROOT}。模块：${w.code}。本份 ${w.asserts.length} 条断言（每份最多 ${PER_TASK} 条）。
要写的断言（原文就是全部依据，⛔ 再去读需求文件或业务代码）：
${assertTable(w.asserts, true)}

页面与元素 testid：
${pagesText(w.pages)}

接口：
${apisText(w.apis)}

每条断言写一个脚本：${dir}/<断言号>.mjs，一个脚本只判一条断言。一律基于公共库写：
import { BASE, WAIT, api, page, freshApp, expect, run } from '../check-lib.mjs'
- api(method, path, body?, { base, headers }?) → { status, body, headers }
- page(path, { base }?) → 已打开的 playwright Page，浏览器由 run 统一关闭
- freshApp({ env, port }?) → { base }：另起一个全新实例，断言要求全新、空环境或指定环境变量 / 端口时才用（env 里值为 null 表示不设该变量；port 不给就找空闲端口），run 结束自动停
- expect(cond, want, got)：cond 为假即失败并打印「期望 want，实际 got」
- run(async () => { … })：包住整个脚本，负责退出码与清理
示例：
${LIB_EXAMPLE}
要求：
- 页面元素一律按 data-testid 定位（getByTestId），只用上面表里有的 testid；接口方法与路径照接口表。
- 每次等待都显式超时，最多 ${WAIT_SEC} 秒（用 WAIT），⛔ 无限等待。
- 检测脚本默认独占串行；只有脚本在文件第一行独立写 \`export const isolated = true;\`（严格第一行、不能用注释，分号可有可无；导入移到第二行起）显式声明隔离，才会与其他已声明隔离的脚本按 check.parallelism 并发。声明前必须保证每个脚本用带随机后缀的唯一数据自己准备前置条件，只判断自己造的数据，⛔ 断言依赖全局状态（列表第一项、总条数等）——例如判断排序，就判断「刚新增的那条排在本脚本更早新增的条目之前」；共享数据、全局状态或相互依赖的脚本不得声明，保持独占串行。
- 期望里的「」文案、testid、错误码、状态码都要在脚本里真实校验到，并且原样写在源码里（任务单「必须原样出现的记号」逐条列了；随机后缀接在记号后面，⛔ 把记号拆成变量拼接）。操作里的「」是要点的按钮或要输入的内容，按 testid 定位即可。只检查原文写了的内容，⛔ 加严或放宽。
- 脚本零注释。断言含糊到无法写成脚本的，不写，写进 blocked（断言号 + 一句原因）。
写完自查（只此一条命令，静态检查、不启动应用、1 秒内结束）：在项目根运行 node ${P}/scripts/spec.mjs lint-scripts <本份全部断言号>；有 WEAK / MISSING 就按提示把缺的记号补成真实校验，再跑一次，直到 LINT=ok。\n纪律：除上面的自查外只写文件。⛔ 运行脚本、⛔ 检查语法、⛔ 登记、⛔ 运行 playwright install 或任何安装命令——这些由检测阶段统一做。
一轮把全部脚本写完，再按结构化格式交回：module、written（写好的断言号）、blocked、note（中文、120 字以内）。`
}

function scriptCompactPrompt(w) {
  const dir = `${ROOT}/.cc-code/test/check/${w.code}`
  return `模式：写检测脚本。项目根：${ROOT}。模块：${w.code}。本份 ${w.ids.length} 条断言：${w.ids.join('、')}（每份最多 ${PER_TASK} 条）。
先在项目根运行 node ${P}/scripts/spec.mjs task script ${w.code} ${w.part} 领取任务单：断言原文（写法列说明新写还是重写）、页面元素 testid、接口。任务单就是全部依据，⛔ 再去读需求文件或业务代码。
每条断言写一个脚本：${dir}/<断言号>.mjs，一个脚本只判一条断言。一律基于公共库写：
import { BASE, WAIT, api, page, freshApp, expect, run } from '../check-lib.mjs'
- api(method, path, body?, { base, headers }?) → { status, body, headers }
- page(path, { base }?) → 已打开的 playwright Page，浏览器由 run 统一关闭
- freshApp({ env, port }?) → { base }：另起一个全新实例，断言要求全新、空环境或指定环境变量 / 端口时才用（env 里值为 null 表示不设该变量；port 不给就找空闲端口），run 结束自动停
- expect(cond, want, got)：cond 为假即失败并打印「期望 want，实际 got」
- run(async () => { … })：包住整个脚本，负责退出码与清理
示例：
${LIB_EXAMPLE}
要求：
- 页面元素一律按 data-testid 定位（getByTestId），只用任务单里有的 testid；接口方法与路径照接口表。
- 每次等待都显式超时，最多 ${WAIT_SEC} 秒（用 WAIT），⛔ 无限等待。
- 检测脚本默认独占串行；只有脚本在文件第一行独立写 \`export const isolated = true;\`（严格第一行、不能用注释，分号可有可无；导入移到第二行起）显式声明隔离，才会与其他已声明隔离的脚本按 check.parallelism 并发。声明前必须保证每个脚本用带随机后缀的唯一数据自己准备前置条件，只判断自己造的数据，⛔ 断言依赖全局状态（列表第一项、总条数等）；共享数据、全局状态或相互依赖的脚本不得声明，保持独占串行。
- 期望里的「」文案、testid、错误码、状态码都要在脚本里真实校验到，并且原样写在源码里（任务单「必须原样出现的记号」逐条列了；随机后缀接在记号后面，⛔ 把记号拆成变量拼接）。操作里的「」是要点的按钮或要输入的内容，按 testid 定位即可。只检查原文写了的内容，⛔ 加严或放宽。
- 脚本零注释。断言含糊到无法写成脚本的，不写，写进 blocked（断言号 + 一句原因）。
写完自查（只此一条命令，静态检查、不启动应用、1 秒内结束）：在项目根运行 node ${P}/scripts/spec.mjs lint-scripts <本份全部断言号>；有 WEAK / MISSING 就按提示把缺的记号补成真实校验，再跑一次，直到 LINT=ok。\n纪律：除上面的自查外只写文件。⛔ 运行脚本、⛔ 检查语法、⛔ 登记、⛔ 运行 playwright install 或任何安装命令——这些由检测阶段统一做。
一轮把全部脚本写完，再按结构化格式交回：module、written（写好的断言号）、blocked、note（中文、120 字以内）。`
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
  if (blocked || !cfg.taskId || res.module !== m.code || res.outOfScope?.length) return
  if (!/^task-\d{8}-\d{6}-[a-f0-9]{8}$/.test(cfg.taskId) || !/^[A-Z0-9]+$/.test(m.code)) return
  const quote = s => "'" + String(s).replace(/'/g, "'\\''") + "'"
  const receipt = await agent(
    `仅在项目根执行以下命令，将 stdout 原样放进 out：\ncd ${quote(ROOT)} && node ${quote(P + '/scripts/spec.mjs')} checkpoint ${cfg.taskId} ${m.code}`,
    { agentType: 'cc-code:runner', label: `交接:${m.code}`, phase: '开发', effort: 'low', schema: { type: 'object', properties: { out: { type: 'string' } }, required: ['out'] } },
  )
  if (receipt?.out?.trim() !== `CHECKPOINT=ok ${m.code}`) log(`${m.code} 未确认交接点，恢复时需重新核对；本轮仍须独立验收`)
}

function blockedEntry(b) {
  if (typeof b === 'string') {
    const id = b.trim()
    return id ? { id, reason: '检测员标记写不成' } : null
  }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null
  const id = String(b.id === undefined || b.id === null ? '' : b.id).trim()
  if (!id) return null
  const reason = String(b.reason === undefined || b.reason === null ? '' : b.reason).trim()
  return { id, reason: reason || '检测员标记写不成' }
}

function normalizeScript(w, res) {
  const expected = idsOf(w)
  if (!res || typeof res !== 'object' || Array.isArray(res)) {
    return { module: w.code, part: w.part, written: [], blocked: expected.map(id => ({ id, reason: '检测员没有返回结果' })) }
  }
  const written = []
  const seenW = new Set()
  if (Array.isArray(res.written)) {
    for (const x of res.written) {
      if (x === undefined || x === null) continue
      const id = String(x).trim()
      if (!id || seenW.has(id)) continue
      seenW.add(id)
      written.push(id)
    }
  }
  const blocked = []
  const seenB = new Set()
  if (Array.isArray(res.blocked)) {
    for (const b of res.blocked) {
      const e = blockedEntry(b)
      if (!e || seenB.has(e.id)) continue
      seenB.add(e.id)
      blocked.push(e)
    }
  }
  for (const id of expected) {
    if (seenW.has(id) || seenB.has(id)) continue
    seenB.add(id)
    blocked.push({ id, reason: '检测员漏报：既没写进 written 也没写进 blocked' })
  }
  return {
    ...res,
    module: String(res.module || w.code),
    part: res.part !== undefined && res.part !== null && res.part !== '' ? res.part : w.part,
    written,
    blocked,
  }
}

async function runScript(w, i) {
  const res = await agent(scriptPrompt(w), { agentType: CHECK_TYPE, label: scriptLabel(w), phase: '检测脚本', schema: SCRIPT_SCHEMA, effort: 'low' })
  scriptReports[i] = normalizeScript(w, res)
}

const queue = [
  ...MODULES.map((m, i) => () => runDev(m, i)),
  ...SCRIPT_WORK.map((w, i) => () => runScript(w, i)),
]

if (MODULES.length) phase('开发')
log(`共 ${LIMIT} 个槽位：${MODULES.length} 个模块同时可开工（dev 优先），${SCRIPT_WORK.length} 份检测脚本（每份最多 ${PER_TASK} 条）共 ${SCRIPT_WORK.reduce((n, w) => n + idsOf(w).length, 0)} 条断言在空槽时派出`)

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
  scriptReports[i] = normalizeScript(w, scriptReports[i])
})

const done = MODULES.filter(m => state.get(m.code) === '完成').map(m => m.code)
const suspended = MODULES.filter(m => state.get(m.code) !== '完成').map(m => m.code)

if (suspended.length) log(`挂起的模块：${suspended.join('、')}（有疑问、未完成或没有返回结果；各模块独立，不牵连其它模块）`)

return { done, suspended, devReports, scriptReports }
