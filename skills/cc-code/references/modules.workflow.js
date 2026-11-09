export const meta = {
  name: 'cc-code-modules',
  description: 'cc-code 模块依赖驱动异步开发：依赖全部完成的模块立即派 dev（一条模块一个 subagent，在飞不超过并发上限），某模块失败只挂起依赖它的模块，整个功能一次调用跑完；只做机械调度，规则在 modules.md',
  phases: [
    { title: '开发' },
  ],
}

// 宿主契约：Workflow 把脚本体放进 async 上下文执行，顶层 await / return 是合法返回值。
// 因此裸跑 node --check 会报「Illegal return statement」，这不是语法错误；静态自查请先把
// 脚本体整段包进 async function(){} 再 node --check。
//
// 脚本里不能读写文件、不能跑命令：模块清单由主控跑 tasks-plan.sh 算好后经 args 传入。
// 一次调用跑完整个功能：内部是依赖驱动事件循环（规则唯一出处 = modules.md 第三章 / 第四章）。

const cfg = args || {}
const ROOT = cfg.projectRoot || '.cc-code'
const ACTIVE = `${ROOT}/active`
const LIMIT = cfg.concurrency || 3
const DEV_TYPE = cfg.devAgentType || 'dev'
const SELECTOR = cfg.selector || ''
const MODULES = Array.isArray(cfg.modules) ? cfg.modules : []
const DONE_TASKS = cfg.doneTasks || '（无）'
const EXTRA = Array.isArray(cfg.extraReads) ? cfg.extraReads : []
const RULES = cfg.rules || '$CLAUDE_PLUGIN_ROOT/skills/cc-code/references/modules.md'

const COMMON = `你是 cc-code 工作流里的子角色 dev。项目状态目录：${ROOT}。
角色权限唯一出处：${ACTIVE}/Agent.md 第三章；项目约定一律读 ${ACTIVE}/project.md，不要假设；模块协议唯一出处：${RULES}。
subagent 不能问主人：需要人决策的事写进返回值的 suspended / outOfScope 字段。`

const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    module: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    doneTasks: { type: 'array', items: { type: 'string' } },
    outOfScope: { type: 'array', items: { type: 'string' } },
    suspended: { type: 'array', items: { type: 'string' } },
    adopted: { type: 'string' },
    note: { type: 'string' },
  },
  required: ['module', 'files', 'doneTasks'],
}

function modulePrompt(m) {
  const tasks = Array.isArray(m.tasks) && m.tasks.length ? m.tasks.join('、') : '（见 tasks.md 本模块任务行）'
  const asserts = Array.isArray(m.asserts) && m.asserts.length ? m.asserts.join('、') : '（无）'
  return `${COMMON}
任务类型：模块模式。功能：${SELECTOR}；模块：${m.name}。
读：${ACTIVE}/tasks.md 里「功能 = ${SELECTOR}、模块 = ${m.name}」的任务行（本模块任务号：${tasks}；按任务号顺序实现；已完成的任务号不要重做：${DONE_TASKS}）；模块归属（依赖模块、只准写）以 ${ACTIVE}/project.md「模块归属」表本模块行为准。
规格只读切片，⛔ 不整份读 prd / ux / api / data（规则：Agent.md 第四章第 11 条）：先跑 node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command ${cfg.packCommand || 'plan-feature'} --role dev --stage module --module ${m.name} [--page <本模块涉及的页码，查切片包里的 ux-toc>] --project "$(pwd)" --print，再按 manifest 读 prd-module / ux-page / api-module / data-module 与各目录；覆盖断言 ${asserts} 的原文在 prd-module 里。需要看别的模块就换编码再出一份。${EXTRA.length ? '另读：' + EXTRA.join('、') + '。' : ''}
只准写：${m.write || '（读 project.md「模块归属」表本模块行）'}；必须动范围外的文件（哪怕一行）→ 不动，写进 outOfScope（文件 + 原因）。
需求或契约（prd / ux / design / api / data）有缺口或冲突 → 挂起该部分及依赖它的部分，其余照做。
工作区里若已有本模块任务的实现（上次中断留下的），先核对再只补缺的，不要整条重写。
完成报告（固定字段）：module（本模块名）、files（列全本次改动的每个文件）、doneTasks（完成的任务号）、outOfScope、suspended（一句业务语言问题 + 推荐答案）、adopted（采纳经验一行）、note。`
}

phase('开发')

const st = new Map()
for (const m of MODULES) st.set(m.name, m.status === '完成' || m.status === '挂起' ? m.status : '待做')

const dependents = new Map()
for (const m of MODULES) {
  for (const d of m.deps || []) {
    if (!dependents.has(d)) dependents.set(d, [])
    dependents.get(d).push(m.name)
  }
}

function cascadeSuspend(name) {
  for (const dep of dependents.get(name) || []) {
    if (st.get(dep) === '待做') {
      st.set(dep, '挂起')
      cascadeSuspend(dep)
    }
  }
}

const reports = []
const inFlight = new Map()

async function runOne(m) {
  const res = await agent(modulePrompt(m), {
    agentType: DEV_TYPE,
    label: `模块:${m.name}`,
    phase: '开发',
    schema: REPORT_SCHEMA,
  })
  if (!res) {
    st.set(m.name, '挂起')
    cascadeSuspend(m.name)
    log(`模块 ${m.name} 没有返回结果，按挂起处理，依赖它的模块一并挂起，不静默当作完成`)
    return
  }
  const report = {
    module: m.name,
    files: Array.isArray(res.files) ? res.files : [],
    doneTasks: Array.isArray(res.doneTasks) ? res.doneTasks : [],
    outOfScope: Array.isArray(res.outOfScope) ? res.outOfScope : [],
    suspended: Array.isArray(res.suspended) ? res.suspended : [],
    adopted: res.adopted || '',
    note: res.note || '',
  }
  reports.push(report)
  if (report.suspended.length) {
    st.set(m.name, '挂起')
    cascadeSuspend(m.name)
  } else {
    st.set(m.name, '完成')
  }
}

while (true) {
  for (const m of MODULES) {
    if (st.get(m.name) !== '待做' || inFlight.has(m.name)) continue
    const deps = m.deps || []
    if (!deps.every(d => st.get(d) === '完成')) continue
    if (inFlight.size >= LIMIT) break
    inFlight.set(m.name, runOne(m).finally(() => inFlight.delete(m.name)))
  }
  if (inFlight.size === 0) break
  await Promise.race([...inFlight.values()])
}

const stuck = MODULES.filter(m => st.get(m.name) === '待做')
for (const m of stuck) {
  st.set(m.name, '挂起')
  cascadeSuspend(m.name)
}
if (stuck.length) log(`有 ${stuck.length} 条模块的依赖无法满足（${stuck.map(m => m.name).join('、')}），按挂起处理`)

const suspended = MODULES.filter(m => st.get(m.name) === '挂起').map(m => m.name)
const doneCount = MODULES.length - suspended.length
const note = `完成 ${doneCount}/${MODULES.length} 个模块；挂起 ${suspended.length} 个（${suspended.join('、') || '无'}）；每模块完成后的 tasks-plan.sh done 落账与 git 归属核对由主控执行`

return { reports, suspended, note }
