export const meta = {
  name: 'cc-code-fix',
  description: 'cc-code 修复：失败模块逐个先由检测员判定是代码错还是脚本错（可带 CC_BASE_URL 与 CC_BROWSER_CHANNEL 单独运行脚本），代码错交 dev 修（⛔ 安装、⛔ 启动服务、⛔ 跑检查）；或只做诊断',
  phases: [
    { title: '判定', detail: '检测员：代码错 / 脚本错 / 需求矛盾；可带 CC_BASE_URL 与 CC_BROWSER_CHANNEL 单独运行脚本' },
    { title: '修复', detail: 'dev 按判定结果改代码，⛔ 安装、⛔ 启动服务、⛔ 跑检查' },
    { title: '诊断', detail: '有断言连续两轮失败时先攻前提：写下上一轮修复依据的前提，只读验证，给出成立 / 不成立 / 需求矛盾' },
  ],
}

// 宿主契约：脚本体在 async 上下文执行；脚本里不能读写文件、不能运行命令（重跑检测由主会话做）。
// args：
//   mode: 'round' | 'diagnose'
//   projectRoot, pluginRoot, round（第几轮）
//   modules: [{ code, file, write, failures: [{ id, output }], plan: [{ id, premiseHolds, cause, fix, wrongChanges }], last: [{ id, verdict, expected, actual, evidence, files, note }] }]
//            last = 上一轮这几条断言的判定与 dev 修复（diagnose 用来写出并验证前提）
//            failures 也可以来自 check-scope.sh register / spec.mjs lint-scripts：output 为「SYNTAX …」「WEAK … 缺少：…」「MISSING …」，以及 check-scope.sh gate 的「VACUOUS …」，按脚本问题处理；
//            gate 的「COMMENT <文件>:<行> <原文>」（零注释检查，id = 文件:行）：.cc-code/test/ 下的按脚本问题，其余按代码问题
//   concurrency, devAgentType, checkerAgentType
//   baseUrl: gate 留着运行的应用地址（CC_BASE_URL），可空
//   waitMs: 检测脚本每次等待的上限（毫秒，与 build-args.json 同源），缺省 10000

const cfg = args || {}
const MODE = cfg.mode || 'round'
const ROOT = cfg.projectRoot || '.'
const P = cfg.pluginRoot || '${CLAUDE_PLUGIN_ROOT}'
const ROUND = cfg.round || 1
const MODULES = (Array.isArray(cfg.modules) ? cfg.modules : []).filter(m => Array.isArray(m.failures) && m.failures.length)
const LIMIT = cfg.concurrency || 3
const WAIT_SEC = Number((Math.max(1000, Number(cfg.waitMs) || 10000) / 1000).toFixed(1))
const BASE = cfg.baseUrl || ''
const DEV_TYPE = cfg.devAgentType || 'cc-code:dev'
const CHECK_TYPE = cfg.checkerAgentType || 'cc-code:checker'

const TRIAGE_SCHEMA = {
  type: 'object',
  properties: {
    module: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          verdict: { type: 'string', enum: ['code', 'script', 'spec'] },
          expected: { type: 'string' },
          actual: { type: 'string' },
          evidence: { type: 'string' },
          files: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'verdict'],
      },
    },
    note: { type: 'string', maxLength: 120 },
  },
  required: ['module', 'items'],
}

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    module: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    fixed: { type: 'array', items: { type: 'string' } },
    outOfScope: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, reason: { type: 'string' } }, required: ['file', 'reason'] } },
    questions: { type: 'array', items: { type: 'object', properties: { question: { type: 'string' }, recommend: { type: 'string' } }, required: ['question', 'recommend'] } },
    note: { type: 'string', maxLength: 120 },
  },
  required: ['module', 'files'],
}

const DIAG_SCHEMA = {
  type: 'object',
  properties: {
    module: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          premise: { type: 'string' },
          check: { type: 'string' },
          premiseHolds: { type: 'string', enum: ['yes', 'no', 'spec'] },
          cause: { type: 'string' },
          location: { type: 'string' },
          fix: { type: 'string' },
          wrongChanges: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'premiseHolds', 'cause', 'fix'],
      },
    },
  },
  required: ['module', 'items'],
}

function failureText(m) {
  return m.failures.map(f => `- ${f.id}：${(f.output || '').trim() || '（无输出）'}`).join('\n')
}

const LIB = `import { BASE, WAIT, api, page, freshApp, expect, run } from '../check-lib.mjs'`

function isLintFailure(f) {
  const o = String(f.output || '').trim()
  return /^(WEAK|MISSING|SYNTAX|VACUOUS)(\s|$)/.test(o) || /^缺少[：:]/.test(o)
}

function isCommentFailure(f) {
  return /^COMMENT\s/.test(String(f.output || ''))
}

function triagePrompt(m) {
  const comment = m.failures.some(isCommentFailure)
    ? `其中「COMMENT <文件>:<行> <原文>」来自零注释检查（生成项目的源码与测试代码禁止任何注释；shebang 与 lint / 类型检查 / 编译器指令不算）：文件在 .cc-code/test/ 下的判 script，你直接删掉那条注释（只删注释，不改判定逻辑）；其余判 code，fix 写「删除 <文件>:<行> 的注释，不改逻辑」。确认是工具指令或误报的，判 code 并在 fix 里写「误报：<原因>，不用改」。\n`
    : ''
  const lint = m.failures.some(isLintFailure)
    ? `其中「WEAK <断言号> 缺少：…」「MISSING <断言号>」来自脚本体检（spec.mjs lint-scripts），「SYNTAX <断言号> <错误>」来自登记时的语法检查，「VACUOUS <断言号>」来自空环境反证（应用没启动也通过 = 永远通过），一律判 script：SYNTAX 就修好语法；VACUOUS 就让脚本真的请求被测应用、按返回结果用 expect 判定，不能吞掉请求失败；MISSING 就按断言原文新写脚本；WEAK 就把缺少的每个记号（testid、「」文案、错误码、状态码）补成真实校验——真的去点、去读、去比对，用 expect 判定。⛔ 为了过体检往注释、无用字符串或不参与判定的变量里塞记号，这样的脚本照样算错。\n`
    : ''
  return `模式：判定失败原因。项目根：${ROOT}。第 ${ROUND} 轮。
模块：${m.code}。需求文件：${ROOT}/${m.file.replace(/^\.\//, '')}。检测脚本目录：${ROOT}/.cc-code/test/check/${m.code}/。
${BASE ? `应用已由检测阶段启动并保持运行，地址：${BASE}。` : '应用没有在运行（这类问题通常不用启动应用就能判定）；需要时地址见 _index.md「项目命令」，⛔ 自己启动服务。'}
失败的断言与脚本输出：
${failureText(m)}
${lint}${comment}逐条判定，可以单独运行该断言的脚本（在项目根运行，带上环境变量：CC_BASE_URL=${BASE || '<应用地址>'} CC_BROWSER_CHANNEL="$CC_BROWSER_CHANNEL" node <脚本路径>），也可以读业务代码定位；⛔ 运行 playwright install 或任何安装命令：
- code：代码没满足断言原文 → 写清期望、实际、证据（脚本输出或请求结果）、涉及文件
- script：脚本本身写错或不够严（选择器、地址、等待时机、与断言原文不符、缺记号）→ 直接重写好脚本：一个脚本只判一条断言，基于公共库（${LIB}），用 run 包住、expect 判定、按 data-testid 定位、每次等待最多 ${WAIT_SEC} 秒（WAIT）、⛔ 断言依赖全局状态、零注释；⛔ 放宽断言原文要求的任何东西；⛔ 登记（断言原文没变，登记不用动）
- spec：断言原文自相矛盾或无法判定 → 写清哪里矛盾
⛔ 改业务代码、⛔ 改需求文件。按结构化格式交回 module、items、note（中文、120 字以内）。`
}

function fixPrompt(m, items) {
  const plan = (m.plan || []).length ? `\n诊断（先攻前提）给出的原因与方案（按此修）：\n${m.plan.map(p => `- ${p.id}：${p.premiseHolds === 'no' ? '上一轮的前提不成立；' : ''}原因 ${p.cause}；方案 ${p.fix}${(p.wrongChanges || []).length ? `；上一轮基于错误前提改过的地方：${p.wrongChanges.join('；')}——逐条判断：只为那个错误前提做的改动改回去，同时服务其它断言的保留` : ''}`).join('\n')}` : ''
  return `模式：检测修复。项目根：${ROOT}。第 ${ROUND} 轮。
模块：${m.code}。需求文件：${ROOT}/${m.file.replace(/^\.\//, '')}（修复依据是断言原文）。
只准写：${(m.write || []).join('、') || '（见 _index.md 模块表本模块行）'}；范围外的文件写进 outOfScope，不动。
不符合清单：
${items.map(i => `- ${i.id}：期望 ${i.expected || '见断言'}；实际 ${i.actual || '见证据'}；证据 ${i.evidence || '-'}；疑似位置 ${(i.files || []).join('、') || '-'}`).join('\n')}${plan}
只改代码，⛔ 改需求文件与检测脚本，⛔ 写测试。
纪律：⛔ 运行任何安装命令（npm / pnpm / yarn install、playwright install 等）、⛔ 启动服务、⛔ 跑任何检查或测试；新增依赖只写进依赖声明文件，安装与重跑检测由检测阶段统一做。
需要人决定的写进 questions。按结构化格式交回 module、files、fixed、outOfScope、questions、note（中文、120 字以内）。`
}

function lastText(m) {
  const l = (m.last || []).filter(Boolean)
  if (!l.length) return '（没有记录到上一轮的判定与修复）'
  return l.map(x => `- ${x.id}：上一轮判定 ${x.verdict || '-'}；期望 ${x.expected || '-'}；实际 ${x.actual || '-'}；证据 ${x.evidence || '-'}；dev 改了 ${(x.files || []).join('、') || '-'}${x.note ? `；dev 说明 ${x.note}` : ''}`).join('\n')
}

function diagPrompt(m) {
  return `模式：诊断（先攻前提）。项目根：${ROOT}。
模块：${m.code}。需求文件：${ROOT}/${m.file.replace(/^\.\//, '')}。检测脚本目录：${ROOT}/.cc-code/test/check/${m.code}/。
${BASE ? `应用已由检测阶段启动并保持运行，地址：${BASE}。` : ''}以下断言修了一轮后仍然失败（连续两轮都失败）：
${failureText(m)}
上一轮的判定与修复：
${lastText(m)}
同一个问题修了还失败，多半是上一轮修复依据的前提错了。逐条按三步做：
① premise：用一句话写出上一轮修复依据的前提（如「失败是因为接口没按 q 过滤」）。
② check：只读地实际验证这个前提——带上 CC_BASE_URL 与 CC_BROWSER_CHANNEL 单独运行该脚本、直接请求接口、看页面或数据、读代码（有 codegraph 用它查调用关系）；写清你做了什么、看到了什么。⛔ 改任何文件，⛔ 运行 playwright install 或任何安装命令。
③ premiseHolds 三选一：
   yes  = 前提成立，只是修法不对 → cause / location（文件:行，期望 X，实际 Y）/ fix 写一种不同的修法；
   no   = 前提不成立 → cause 写真正的原因，fix 写新修法，wrongChanges 列出上一轮基于错误前提改过、可能要改回的地方（文件与改动，一条一句）；
   spec = 断言原文自相矛盾或与其它断言冲突，代码怎么改都满足不了 → cause 写清哪里矛盾（业务语言），fix 写建议怎么改需求。
按结构化格式交回 module 与 items。`
}

let running = 0
const waiters = []
async function limited(fn) {
  while (running >= LIMIT) await new Promise(r => waiters.push(r))
  running++
  try { return await fn() } finally {
    running--
    const w = waiters.shift()
    if (w) w()
  }
}

if (MODE === 'diagnose') {
  phase('诊断')
  const out = await parallel(MODULES.map(m => () =>
    agent(diagPrompt(m), { agentType: CHECK_TYPE, label: `诊断:${m.code}`, phase: '诊断', schema: DIAG_SCHEMA })))
  return { mode: 'diagnose', results: MODULES.map((m, i) => out[i] || { module: m.code, items: [] }) }
}

const results = await pipeline(
  MODULES,
  m => agent(triagePrompt(m), { agentType: CHECK_TYPE, label: `判定:${m.code}`, phase: '判定', schema: TRIAGE_SCHEMA }),
  async (triage, m) => {
    const items = triage && Array.isArray(triage.items) ? triage.items : []
    const code = items.filter(i => i.verdict === 'code')
    const result = { module: m.code, triage: items, fix: null }
    if (code.length) {
      result.fix = await limited(() => agent(fixPrompt(m, code), { agentType: DEV_TYPE, label: `修复:${m.code}`, phase: '修复', schema: FIX_SCHEMA }))
    }
    return result
  },
)

const summary = MODULES.map((m, i) => results[i] || { module: m.code, triage: [], fix: null, note: '判定或修复的子 agent 没有返回结果' })
const count = verdict => summary.reduce((n, r) => n + (r.triage || []).filter(t => t.verdict === verdict).length, 0)
log(`第 ${ROUND} 轮：代码问题 ${count('code')} 条已交 dev 修，脚本问题 ${count('script')} 条已由检测员修，需求矛盾 ${count('spec')} 条`)
return { mode: 'round', round: ROUND, results: summary }
