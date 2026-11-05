export const meta = {
  name: 'cc-code-lanes',
  description: 'cc-code 泳道并发开发：同一层的泳道按并发上限分批同时派 dev（每条泳道一个 subagent），栅栏后把各泳道完成报告交回主控；只做机械调度，规则在 parallel-lanes.md',
  phases: [
    { title: '开发' },
  ],
}

// 宿主契约：Workflow 把脚本体放进 async 上下文执行，顶层 return 是合法返回值。
// 因此裸跑 node --check 会报「Illegal return statement」，这不是语法错误；静态自查请先把脚本体
// 整段包进 async function(){} 再 node --check。
//
// 一次调用只跑「一层」泳道：栅栏后的归属核对需要文件系统，脚本里没有，必须由主控在两层之间做。

const cfg = args || {}
const ROOT = cfg.projectRoot || '.cc-code'
const ACTIVE = `${ROOT}/active`
const LIMIT = cfg.concurrency || 3
const DEV_TYPE = cfg.devAgentType || 'dev'
const SELECTOR = cfg.selector || ''
const LAYER = cfg.layer || 1
const LANES = Array.isArray(cfg.lanes) ? cfg.lanes : []
const EXTRA = Array.isArray(cfg.extraReads) ? cfg.extraReads : []
const SUSPENDED = cfg.suspended || '（无）'
const DONE_TASKS = cfg.doneTasks || '（无）'
const RULES = '$CLAUDE_PLUGIN_ROOT/skills/cc-code/references/parallel-lanes.md'

const COMMON = `你是 cc-code 工作流里的子角色 dev。项目状态目录：${ROOT}。
角色权限唯一出处：${ACTIVE}/Agent.md §三；项目约定一律读 ${ACTIVE}/project.md，不要假设；泳道协议唯一出处：${RULES}。
subagent 不能问主人：需要人决策的事写进返回值的 suspended / outOfScope 字段。`

const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    lane: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    doneTasks: { type: 'array', items: { type: 'string' } },
    outOfScope: { type: 'array', items: { type: 'string' } },
    suspended: { type: 'array', items: { type: 'string' } },
    adopted: { type: 'string' },
    note: { type: 'string' },
  },
  required: ['lane', 'files', 'doneTasks'],
}

async function inBatches(items, fn) {
  const out = []
  for (let i = 0; i < items.length; i += LIMIT) {
    const group = items.slice(i, i + LIMIT)
    const res = await parallel(group.map(it => () => fn(it)))
    out.push(...res)
  }
  return out
}

function lanePrompt(l) {
  return `${COMMON}
任务类型：泳道模式。选择器：${SELECTOR}；泳道：${l.name}（第 ${LAYER} 层）。
读：${ACTIVE}/tasks.md 里「阶段 / 增量 / 改版 = ${SELECTOR}、泳道 = ${l.name}」的任务行（按任务号顺序实现；已完成的任务号不要重做：${DONE_TASKS}）；覆盖断言 ${l.assert || '（无）'} 的原文请自己去 ${ACTIVE}/prd.md、ux.md、api.md、data.md 读。${EXTRA.length ? '另读：' + EXTRA.join('、') + '。' : ''}
只准写：${l.write || '（读 tasks.md 本泳道的「只准写」）'}；必须动范围外的文件（哪怕一行）→ 不动，写进 outOfScope（文件 + 原因）。
挂起清单（依赖这些的部分一并挂起，其余照做）：${SUSPENDED}
工作区里若已有本泳道任务的实现（上次中断留下的），先核对再只补缺的，不要整条重写。
完成报告（固定字段）：文件清单（列全本次改动的每个文件）、完成的任务号 doneTasks、挂起 suspended（一句业务语言问题 + 推荐答案；超出「只准写」的越界文件也写进这一段，归 architect 调泳道）、采纳经验一行 adopted。`
}

phase('开发')
const raw = await inBatches(LANES, l =>
  agent(lanePrompt(l), { agentType: DEV_TYPE, label: `泳道:${l.name}`, phase: '开发', schema: REPORT_SCHEMA }))
const reports = raw.filter(Boolean)
const lost = LANES.filter((l, i) => !raw[i]).map(l => l.name)
if (lost.length) log(`有 ${lost.length} 条泳道没有返回结果（${lost.join('、')}），交回主控按挂起处理，不静默当作完成`)
return { layer: LAYER, selector: SELECTOR, reports, lost }
