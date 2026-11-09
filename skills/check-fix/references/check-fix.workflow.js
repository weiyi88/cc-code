export const meta = {
  name: 'cc-code-check-fix',
  description: 'cc-code check-fix：按模块并发检测（运行取证）并汇总 gates.md / 复判失败模块 / 按模块并发修复；只做机械调度，规则在 SKILL.md',
  phases: [
    { title: '检测' },
    { title: '汇总' },
    { title: '修复' },
  ],
}

// 宿主契约：Workflow 把脚本体放进 async 上下文执行，顶层 return 是合法返回值。
// 因此裸跑 node --check 会报「Illegal return statement」，这不是语法错误；静态自查请先把脚本体
// 整段包进 async function(){} 再 node --check。

// ── 参数（主控在前置检查与 ①②③ 之后传入；脚本无文件系统、取不到时间）──
const cfg = args || {}
const MODE = cfg.mode || 'detect'
const ROOT = cfg.projectRoot || '.cc-code'
const ACTIVE = `${ROOT}/active`
const LIMIT = cfg.concurrency || 3
const CHECKER_TYPE = cfg.checkerAgentType || 'checker'
const DEV_TYPE = cfg.devAgentType || 'dev'
const BROWSER = cfg.browserTool || 'playwright'
const BASE_URL = cfg.baseUrl || ''
const CHANGED = cfg.changedList || ''
const DEPS = cfg.depsList || ''
const ASSERTIONS = cfg.assertionsList || ''
const BUGS = Array.isArray(cfg.bugs) ? cfg.bugs : []
const EVIDENCE = cfg.evidence || '（无）'
// SHARDS = 模块数组（分模块 = 主控跑 tasks-plan.sh owners，按 project.md「模块归属」表归出；
// slug = 模块码，脚本落 .cc-code/test/check/<模块码>/；改到公共路径 → 主控拿到 ESCALATE = 全部模块断言）
const SHARDS = Array.isArray(cfg.shards) ? cfg.shards : []
const SKILL = '$CLAUDE_PLUGIN_ROOT/skills/check-fix/SKILL.md'
const BUGS_TXT = BUGS.length ? `待修复工单（复现脚本必须转绿）：${JSON.stringify(BUGS)}` : '（无）'

const COMMON = `你是 cc-code 工作流里的子角色。项目状态目录：${ROOT}。
角色权限唯一出处：${ACTIVE}/Agent.md 第三章；流程与口径唯一出处：${SKILL}；项目约定一律读 ${ACTIVE}/project.md，不要假设。
subagent 不能问主人：需要人决策的事写进返回值的 escalate / suspended 字段。
不采信 dev 的完成报告；尺子只来自 prd.md / ux.md / api.md / data.md。`

const BROWSER_RULE = `浏览器协议（全流程单实例复用，规则出处：$CLAUDE_PLUGIN_ROOT/skills/cc-code/references/modules.md 第九章）：
唯一实例，逻辑名 ${BROWSER}（以宿主实际可用的工具名为准，⛔ 不混用第二套）；实例已存在就复用，不存在才建立；
自己建 tab、每次调用前切回自己的 tab、收工只关自己的 tab；⛔ 非汇总者不关闭整个浏览器；实例失联写进 escalate。
应用地址：${BASE_URL || '（读 project.md 第六章 启动命令的输出）'}`

// ── 结构化输出（shard 字段 = 模块）──
const SHARD_SCHEMA = {
  type: 'object',
  properties: {
    shard: { type: 'string' },
    scriptDir: { type: 'string' },
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          verdict: { type: 'string' },
          kind: { type: 'string' },
          expected: { type: 'string' },
          actual: { type: 'string' },
          evidence: { type: 'string' },
          repro: { type: 'string' },
          files: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'verdict'],
      },
    },
    escalate: { type: 'array', items: { type: 'string' } },
  },
  required: ['shard', 'results'],
}

const REDUCE_SCHEMA = {
  type: 'object',
  properties: {
    total: { type: 'number' },
    failed: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          shard: { type: 'string' },
          kind: { type: 'string' },
          expected: { type: 'string' },
          actual: { type: 'string' },
          evidence: { type: 'string' },
          repro: { type: 'string' },
          files: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'shard'],
      },
    },
    suspended: { type: 'array', items: { type: 'string' } },
    unverified: { type: 'array', items: { type: 'string' } },
    gatesUpdated: { type: 'boolean' },
  },
  required: ['total', 'failed', 'gatesUpdated'],
}

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    shard: { type: 'string' },
    fixed: { type: 'array', items: { type: 'string' } },
    suspended: { type: 'array', items: { type: 'string' } },
    files: { type: 'array', items: { type: 'string' } },
    note: { type: 'string' },
  },
  required: ['shard', 'files'],
}

// ── 分批并发（分模块 = 按 cfg.shards，每模块一个 agent）：每批不超过并发上限，批内并行，批间串行 ──
async function inBatches(items, fn) {
  const out = []
  for (let i = 0; i < items.length; i += LIMIT) {
    const group = items.slice(i, i + LIMIT)
    const res = await parallel(group.map(it => () => fn(it)))
    out.push(...res)
  }
  return out
}

function detectPrompt(s, recheck) {
  const head = recheck
    ? `模式：复判。只判下面「失败项」，先重跑 ${ROOT}/test/check/${s.slug}/run.sh，脚本本身写错就改脚本；写出每条仍失败项的明细（期望 / 实际 / 证据 / 复现 / 涉及文件）。`
    : '模式：检测。covers.list 有 REUSE 项直接复用已有脚本（不重写），只把 STALE / NEW 的断言翻成可执行脚本并运行，写完跑 covers-write 登记。'
  const ids = recheck ? (s.failures || []).map(f => f.id || f).join('、') : (s.assertions || []).join('、')
  const planTxt = recheck && s.plan && s.plan.length ? `诊断结论（原因 / 方案，原样）：${JSON.stringify(s.plan)}` : ''
  return `${COMMON}
你是 checker（检测员）。模块：${s.name}。${head}
${planTxt}
读：断言 ${ids || '（空）'} 的原文请自己去 ${ACTIVE}/prd.md、ux.md、api.md、data.md 读（本次规格新增 / 改写断言清单：${ASSERTIONS}）；工单：${BUGS_TXT}；改动清单 ${CHANGED}（只看本模块文件：${(s.files || []).join('、') || '（未归属，读全表）'}）；依赖面清单 ${DEPS}（只作稳定性读材料）；硬证据：${EVIDENCE}。
做：检测脚本落 ${ROOT}/test/check/${s.slug}/（模块码目录），模块一个入口 run.sh（退出码 0 = 全过；非 0 时每行打印失败的断言号和一句原因），生成项目代码零注释；接口真请求；前端浏览器真点击，核对 ux.md 的 testid 与五态；结论只认脚本结果，只判断言原文写了的内容（⛔ 加码、⛔ 代码印象出判词）。
${BROWSER_RULE}
判定词只用：通过 / 不符合（kind：没做·做一半·做反）/ 挂起 / 未验证。⛔ 不改业务代码、不改规格、不写 gates.md（汇总者才写）。`
}

function reducePrompt(reports, note) {
  return `${COMMON}
你是 checker（检测员），模式：汇总。${note}
把下面各模块报告原样汇总，就地更新 ${ACTIVE}/gates.md（本次检测明细，结构见 $CLAUDE_PLUGIN_ROOT/templates/gates.md；只留最新态，保留「连续 / 回归」「根因类别」两列）。
统计：total（本次范围断言总数）、failed（不符合项逐条，带模块 / kind / expected / actual / evidence / repro / files）、suspended、unverified。
你是本次最后一个用浏览器的角色：全部写完后关闭浏览器实例（规则同 modules.md 第九章），实例不存在则跳过。
各模块报告（JSON）：
${JSON.stringify(reports)}`
}

function fixPrompt(s) {
  return `${COMMON}
你是 dev，任务类型：检测修复。模块：${s.name}。
输入：下面是检测员交来的「不符合清单」（原样），断言原文请自己去 ${ACTIVE}/prd.md、ux.md、api.md、data.md 读，尺子只认它们。
${JSON.stringify(s.failures || [])}
${s.plan && s.plan.length ? `诊断结论（原因 / 方案，原样，按方案修）：${JSON.stringify(s.plan)}` : ''}
只准写：${(s.owned || s.files || []).join('、') || '读 project.md 模块归属表本模块的「只准写」'}；超出范围的改动不要做；确需改动才能修好的，写进完成报告「挂起」段（归 architect 调模块）。
⛔ 只改代码，不改断言 / 规格 / 检测脚本；⛔ 不读 gates.md；⛔ 不测不自检（复判由检测员做）；规格矛盾或缺口 → 挂起该条，写进 suspended（一句业务语言问题 + 推荐答案）。
完成报告：文件清单 + 已处理的断言号 + 挂起。`
}

// ── 主流程 ──
if (MODE === 'detect' || MODE === 'recheck') {
  const recheck = MODE === 'recheck'
  phase('检测')
  const raw = await inBatches(SHARDS, s =>
    agent(detectPrompt(s, recheck), { agentType: CHECKER_TYPE, label: `${recheck ? '复判' : '检测'}:${s.name}`, phase: '检测', schema: SHARD_SCHEMA }))
  const reports = raw.filter(Boolean)
  const lost = SHARDS.filter((s, i) => !raw[i]).map(s => s.name)
  if (lost.length) log(`有 ${lost.length} 个模块没有返回结果（${lost.join('、')}），将按「未验证」交人，不静默缩范围`)
  phase('汇总')
  const reduce = await agent(
    reducePrompt(reports, lost.length ? `注意：这些模块没有返回结果，请在 unverified 逐个列出：${lost.join('、')}。` : ''),
    { agentType: CHECKER_TYPE, label: '汇总:gates.md', phase: '汇总', schema: REDUCE_SCHEMA })
  return { mode: MODE, reduce, reports, lost }
}

if (MODE === 'reduce') {
  phase('汇总')
  const reduce = await agent(
    reducePrompt([], `脚本已全部通过（硬证据与各模块 run.sh 均无失败）。不要重判，只据 ${ROOT}/test/check/ 现有结果与上一版 gates.md 把明细更新为最新态。${cfg.note || ''}`),
    { agentType: CHECKER_TYPE, label: '汇总:gates.md', phase: '汇总', schema: REDUCE_SCHEMA })
  return { mode: MODE, reduce, reports: [], lost: [] }
}

if (MODE === 'fix') {
  phase('修复')
  const targets = SHARDS.filter(s => Array.isArray(s.failures) && s.failures.length)
  const raw = await inBatches(targets, s =>
    agent(fixPrompt(s), { agentType: DEV_TYPE, label: `修复:${s.name}`, phase: '修复', schema: FIX_SCHEMA }))
  const fixes = raw.filter(Boolean)
  const lost = targets.filter((s, i) => !raw[i]).map(s => s.name)
  if (lost.length) log(`有 ${lost.length} 个模块的修复没有返回结果（${lost.join('、')}）`)
  return { mode: MODE, fixes, lost }
}

throw new Error(`未知 mode：${MODE}（只认 detect / recheck / reduce / fix）`)
