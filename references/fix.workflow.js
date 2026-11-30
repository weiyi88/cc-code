export const meta = {
  name: 'cc-code-fix',
  description: 'cc-code 修复：失败模块逐个先由检测员判定是代码错还是脚本错（可带 CC_BASE_URL 与 CC_BROWSER_CHANNEL 单独运行脚本），代码错交 dev 修（⛔ 安装、⛔ 启动服务、⛔ 跑检查）；或只做诊断',
  phases: [
    { title: '判定', detail: '检测员：代码错 / 脚本错 / 需求矛盾；可带 CC_BASE_URL 与 CC_BROWSER_CHANNEL 单独运行脚本' },
    { title: '修复', detail: 'dev 按判定结果改代码，⛔ 安装、⛔ 启动服务、⛔ 跑检查' },
    { title: '诊断', detail: '同样的失败连续两轮时，只查原因与方案' },
  ],
}

// 宿主契约：脚本体在 async 上下文执行；脚本里不能读写文件、不能运行命令（重跑检测由主会话做）。
// args：
//   mode: 'round' | 'diagnose'
//   projectRoot, pluginRoot, round（第几轮）
//   modules: [{ code, file, write, failures: [{ id, output }], plan: [{ id, cause, fix }] }]
//   concurrency, devAgentType, checkerAgentType

const cfg = args || {}
const MODE = cfg.mode || 'round'
const ROOT = cfg.projectRoot || '.'
const P = cfg.pluginRoot || '${CLAUDE_PLUGIN_ROOT}'
const ROUND = cfg.round || 1
const MODULES = (Array.isArray(cfg.modules) ? cfg.modules : []).filter(m => Array.isArray(m.failures) && m.failures.length)
const LIMIT = cfg.concurrency || 3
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
        properties: { id: { type: 'string' }, cause: { type: 'string' }, location: { type: 'string' }, fix: { type: 'string' } },
        required: ['id', 'cause', 'fix'],
      },
    },
  },
  required: ['module', 'items'],
}

function failureText(m) {
  return m.failures.map(f => `- ${f.id}：${(f.output || '').trim() || '（无输出）'}`).join('\n')
}

function triagePrompt(m) {
  return `模式：判定失败原因。项目根：${ROOT}。第 ${ROUND} 轮。
模块：${m.code}。需求文件：${ROOT}/${m.file.replace(/^\.\//, '')}。检测脚本目录：${ROOT}/.cc-code/test/check/${m.code}/。
应用已由主会话启动，地址在环境变量 CC_BASE_URL（没有就用 _index.md「项目命令」里的地址）。
失败的断言与脚本输出：
${failureText(m)}
逐条判定，可以单独运行该断言的脚本（在项目根运行，带上环境变量：CC_BASE_URL=<应用地址> CC_BROWSER_CHANNEL="$CC_BROWSER_CHANNEL" node <脚本路径>），也可以读业务代码定位；⛔ 运行 playwright install 或任何安装命令：
- code：代码没满足断言原文 → 写清期望、实际、证据（脚本输出或请求结果）、涉及文件
- script：脚本本身写错（选择器、地址、等待时机、与断言原文不符）→ 直接修好脚本并重新登记：bash ${P}/scripts/check-scope.sh covers-write ${m.code} <断言号> <脚本路径>；⛔ 放宽断言原文要求的任何东西
- spec：断言原文自相矛盾或无法判定 → 写清哪里矛盾
⛔ 改业务代码、⛔ 改需求文件。按结构化格式交回 module 与 items。`
}

function fixPrompt(m, items) {
  const plan = (m.plan || []).length ? `\n诊断给出的原因与方案（按此修）：\n${m.plan.map(p => `- ${p.id}：原因 ${p.cause}；方案 ${p.fix}`).join('\n')}` : ''
  return `模式：检测修复。项目根：${ROOT}。第 ${ROUND} 轮。
模块：${m.code}。需求文件：${ROOT}/${m.file.replace(/^\.\//, '')}（修复依据是断言原文）。
只准写：${(m.write || []).join('、') || '（见 _index.md 模块表本模块行）'}；范围外的文件写进 outOfScope，不动。
不符合清单：
${items.map(i => `- ${i.id}：期望 ${i.expected || '见断言'}；实际 ${i.actual || '见证据'}；证据 ${i.evidence || '-'}；疑似位置 ${(i.files || []).join('、') || '-'}`).join('\n')}${plan}
只改代码，⛔ 改需求文件与检测脚本，⛔ 写测试。
纪律：⛔ 运行任何安装命令（npm / pnpm / yarn install、playwright install 等）、⛔ 启动服务、⛔ 跑任何检查或测试；新增依赖只写进依赖声明文件，安装与重跑检测由主会话统一做。
需要人决定的写进 questions。按结构化格式交回 module、files、fixed、outOfScope、questions。`
}

function diagPrompt(m) {
  return `模式：诊断。项目根：${ROOT}。
模块：${m.code}。需求文件：${ROOT}/${m.file.replace(/^\.\//, '')}。检测脚本目录：${ROOT}/.cc-code/test/check/${m.code}/。
以下断言已连续两轮修复后仍然失败：
${failureText(m)}
只诊断不修：运行脚本（带上环境变量 CC_BASE_URL 与 CC_BROWSER_CHANNEL，⛔ 运行 playwright install 或任何安装命令）、读代码（有 codegraph 索引就用它查调用关系），定位到「文件:行，期望 X，实际 Y」，给出根本原因与修复方案（业务语言 + 改哪里）。⛔ 改任何文件。按结构化格式交回 module 与 items。`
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
