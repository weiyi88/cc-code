export const meta = {
  name: 'cc-code-chain',
  description: 'cc-code 执行链路：开发与写检测脚本 → gate 检测 → 按 gate 给出的下一步修复、诊断、重写脚本或停止 → 收尾写报告；循环由脚本控制，主会话只调用一次',
  phases: [
    { title: '开发', detail: '调 build 工作流：dev 与检测员共用槽位并发，各自用命令领取任务单' },
    { title: '检测', detail: 'runner 一次跑完推进阶段、回归范围、模块表与 gate 准备，再跑 gate 检测，只交回结果行' },
    { title: '修复', detail: '按 gate 的 NEXT 调 fix 工作流：判定、修代码、改脚本、删注释；有断言连续两轮失败先攻前提，需求矛盾就停下' },
    { title: '收尾', detail: 'runner 运行 finish：改模块状态、记指纹、推进阶段、写 report.json' },
  ],
}

// 宿主契约：脚本体在 async 上下文执行，可用 agent / parallel / workflow / phase / log；不能读写文件、不能运行命令（命令一律交 runner 子 agent）。
// args = spec.mjs exec-args 的精简 JSON，再加：
//   mode:  'mvp' | 'feature' | 'uiux'（先开发再检测）| 'debug'（按确认包修复方案修 + 补脚本，再检测）| 'check'（只补脚本再检测）
//   scope: 本次范围说明（进报告），可空
// 开发后：有没实现的疑问 → 返回 questions；模块没做完却没有疑问（如要改写入路径外的文件）→ 挂起该模块，照常检测其余模块，收尾 fail 并写明原因
//   suspended: 主会话本次刚挂起的模块码（答不了的疑问）；有它时检测照常做，但收尾一定是 fail
//   skipBuild: true 时 mvp / feature / uiux 不再开发（疑问处理完、没有要补跑的模块），直接推进阶段进检测
// 返回（主会话只看这个小对象，明细在 report.json）：
//   { status: 'pass' | 'fail' | 'questions' | 'error', report, reason, questions, decided, outOfScope, blockedScripts, existed, excluded, suspended }
//   收尾后 report 是脚本排好的最终报告全文（spec.mjs report-text + 第二段的疑问、越界、挂起），主会话原样转述；排不出时退回 report.json 路径
//   空的字段不返回；文字截短（questions 的 question 140 字、recommend 90 字；decided / outOfScope 压成一行字符串）

const cfg = args || {}
const MODE = cfg.mode || 'feature'
const ROOT = cfg.projectRoot || '.'
const P = cfg.pluginRoot || '${CLAUDE_PLUGIN_ROOT}'
const RUN_TYPE = cfg.runnerAgentType || 'cc-code:runner'
const DEV_TYPE = cfg.devAgentType || 'cc-code:dev'
const CHECK_TYPE = cfg.checkerAgentType || 'cc-code:checker'
const DEV_MODULES = Array.isArray(cfg.modules) ? cfg.modules : []
const SCRIPT_WORK = Array.isArray(cfg.scriptWork) ? cfg.scriptWork : []
const safe = s => String(s || '').replace(/["`$\\]/g, '＂').replace(/\s+/g, ' ').trim()
const SCOPE = safe(cfg.scope) || safe(`${MODE} ${DEV_MODULES.map(m => m.code).join(' ')}`)
const GUARD = 40
const WF = `${ROOT}/.cc-code/.runtime/workflows`
const BUILD = `${WF}/build.workflow.js`
const FIX = `${WF}/fix.workflow.js`
const CS = `bash "${P}/scripts/check-scope.sh"`
const SPEC = `node "${P}/scripts/spec.mjs"`

const OUT_SCHEMA = {
  type: 'object',
  properties: { out: { type: 'string' } },
  required: ['out'],
}

const GREEN_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, verdict: { type: 'string', enum: ['loose', 'existed'] }, reason: { type: 'string' } },
        required: ['id', 'verdict'],
      },
    },
  },
  required: ['items'],
}

const DEBUG_FIX_SCHEMA = {
  type: 'object',
  properties: {
    files: { type: 'array', items: { type: 'string' } },
    outOfScope: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, reason: { type: 'string' } }, required: ['file', 'reason'] } },
    note: { type: 'string', maxLength: 120 },
  },
  required: ['files'],
}

const out = {
  status: 'error', report: '', reason: '', questions: [], decided: [], outOfScope: [], blockedScripts: [], existed: [], excluded: [], suspended: [],
}
const NOW_SUSPENDED = new Set(Array.isArray(cfg.suspended) ? cfg.suspended : [])
out.suspended = [...NOW_SUSPENDED]

const cut = (t, n) => {
  const v = String(t || '').replace(/\s+/g, ' ').trim()
  return v.length > n ? `${v.slice(0, n)}…` : v
}

function pack() {
  const r = { status: out.status }
  if (out.report) r.report = out.report
  if (out.reason) r.reason = cut(out.reason, 160)
  if (out.questions.length) r.questions = out.questions.map(q => ({ module: q.module, question: cut(q.question, 140), recommend: cut(q.recommend, 90) }))
  if (out.report.startsWith('## ')) return r
  if (out.decided.length) r.decided = out.decided.map(q => `${q.module}：${cut(q.question, 50)} → ${cut(q.recommend, 30)}`)
  if (out.outOfScope.length) r.outOfScope = out.outOfScope.map(o => `${o.module}：${cut(o.file, 40)}（${cut(o.reason, 60)}）`)
  for (const k of ['blockedScripts', 'existed', 'excluded', 'suspended']) if (out[k].length) r[k] = out[k].map(x => (typeof x === 'string' ? x : `${x.id || ''} ${cut(x.reason, 40)}`.trim()))
  return r
}

let calls = 0
async function shRaw(cmd, label, ph) {
  calls++
  const res = await agent(
    `在项目根 ${ROOT} 运行下面这一条命令（Bash 传 timeout 600000），把它的 stdout 整段原样放进 out 交回（一个字符串，保留换行与空行），⛔ 删减、改写、加解释，⛔ 运行别的命令：\ncd "${ROOT}" && ${cmd} 2>/dev/null; echo "EXIT=$?"`,
    { agentType: RUN_TYPE, label: `${label}#${calls}`, phase: ph, schema: OUT_SCHEMA, effort: 'low' },
  )
  return res && typeof res.out === 'string' ? res.out : res && Array.isArray(res.lines) ? res.lines.join('\n') : ''
}
async function sh(cmd, label, ph) {
  const text = await shRaw(cmd, label, ph)
  return text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
}

const last = (lines, re) => {
  for (let i = lines.length - 1; i >= 0; i--) if (re.test(lines[i])) return lines[i]
  return ''
}
const moduleOfId = id => {
  const m = /^A-([A-Za-z0-9]+)-\d+/.exec(id || '')
  return m ? m[1] : ''
}

function parseGate(lines) {
  const gate = last(lines, /^GATE=/)
  const result = gate ? gate.slice(5).split(' ')[0] : 'error'
  const nextLine = last(lines, /^NEXT=/)
  const next = nextLine ? nextLine.slice(5).split(' ')[0] : ''
  const base = (last(lines, /^CC_BASE_URL=/) || '').slice(12)
  const gi = lines.lastIndexOf(gate)
  const pick = kw => lines.filter(l => l.startsWith(`${kw} `))
  return {
    result, next, nextLine, base, gate,
    fails: pick('FAIL'),
    scripts: [...pick('SYNTAX'), ...pick('WEAK'), ...pick('MISSING'), ...pick('VACUOUS')],
    comments: pick('COMMENT'),
    green: pick('GREEN').map(l => l.split(' ')[1]),
    premise: (last(lines, /^PREMISE /) || '').split(' ').slice(1).filter(Boolean),
    tail: gi >= 0 ? lines.slice(gi + 1).filter(l => !/^EXIT=/.test(l)) : [],
    bad: lines.filter(l => l.startsWith('BAD ')),
  }
}

let MODINFO = new Map(DEV_MODULES.map(m => [m.code, m]))
function loadModules(lines) {
  const l = last(lines, /^MODULES_JSON=/)
  if (!l) return
  try {
    const list = JSON.parse(l.slice(13))
    MODINFO = new Map((Array.isArray(list) ? list : list.modules || []).map(m => [m.code, m]))
  } catch {}
}

function fixModules(entries, plan) {
  const by = new Map()
  for (const e of entries) {
    if (!e.code) continue
    if (!by.has(e.code)) {
      const info = MODINFO.get(e.code) || DEV_MODULES.find(m => m.code === e.code) || {}
      by.set(e.code, { code: e.code, file: info.file || `.cc-code/prd/${e.code}.md`, write: info.write || [], failures: [], plan: [] })
    }
    by.get(e.code).failures.push({ id: e.id, output: e.output })
  }
  for (const p of plan || []) {
    const m = by.get(p.module)
    if (m) m.plan.push(...(p.items || []))
  }
  return [...by.values()]
}

const fromIdLines = lines => lines.map(l => {
  const id = l.split(' ')[1] || ''
  return { code: moduleOfId(id), id, output: l }
})

async function commentEntries(lines) {
  const owners = await sh(
    `node -e 'const j=JSON.parse(require("fs").readFileSync(".cc-code/.runtime/gate.json","utf8"));(j.comments||[]).forEach((c,i)=>console.log("OWNER "+c+" "+((j.commentModules||[])[i]||"-")))'`,
    'runner:owners', '修复',
  )
  const map = new Map(owners.filter(l => l.startsWith('OWNER ')).map(l => l.split(' ').slice(1, 3)))
  return lines.map(l => {
    const id = l.split(' ')[1] || ''
    const code = map.get(id) || ''
    return { code: code === '-' ? '' : code, id, output: l }
  })
}

const LAST_FIX = new Map()
async function fixRound(entries, round, base, plan) {
  const modules = fixModules(entries, plan)
  if (!modules.length) return null
  const res = await workflow({ scriptPath: FIX }, {
    mode: 'round', round, projectRoot: ROOT, pluginRoot: P, baseUrl: base, modules,
    concurrency: cfg.concurrency, waitMs: cfg.waitMs, devAgentType: DEV_TYPE, checkerAgentType: CHECK_TYPE,
  })
  for (const r of (res && Array.isArray(res.results) ? res.results : [])) {
    const fx = r && r.fix ? r.fix : {}
    for (const t of (r && r.triage) || []) {
      LAST_FIX.set(t.id, { id: t.id, verdict: t.verdict, expected: cut(t.expected, 120), actual: cut(t.actual, 120), evidence: cut(t.evidence, 120), files: (fx.files || []).slice(0, 8), note: cut(fx.note, 120) })
    }
  }
  return res
}

function extraLines() {
  const l = []
  if (out.suspended.length) l.push(`- 挂起的模块：${out.suspended.join('、')}`)
  for (const o of out.outOfScope) l.push(`- 越界：${o.module} 要改 ${cut(o.file, 40)}（${cut(o.reason, 60)}）`)
  for (const q of out.decided) l.push(`- 替你定了：${q.module} ${cut(q.question, 50)} → ${cut(q.recommend, 30)}`)
  for (const b of out.blockedScripts) l.push(`- 写不成脚本：${typeof b === 'string' ? b : `${b.id || ''} ${cut(b.reason, 50)}`.trim()}`)
  if (out.excluded.length) l.push(`- 脚本不合格被排除的模块：${out.excluded.join('、')}`)
  return l
}

function renderReport(text) {
  const body = String(text || '').split(/\r?\n/).filter(l => !/^(FINISH=|EXIT=)/.test(l.trim())).join('\n').trim()
  if (!body.includes('%%EXTRA%%')) return ''
  const extra = extraLines()
  const hasFailed = /^- 修不好的断言/m.test(body)
  return body.replace('%%EXTRA%%', extra.length ? extra.join('\n') : hasFailed ? '' : '- 无').replace(/\n{3,}/g, '\n\n')
}

async function finish(result, note, extra) {
  phase('收尾')
  const mods = extra && extra.modules && extra.modules.length ? ` --modules "${extra.modules.join(' ')}"` : ''
  const text = await shRaw(`${CS} finish ${result} --scope "${SCOPE}" --note "${safe(note).slice(0, 200)}"${mods} 2>/dev/null; ${SPEC} report-text`, 'runner:finish', '收尾')
  const line = last(text.split(/\r?\n/).map(l => l.trim()), /^FINISH=/)
  out.status = /^FINISH=(pass|fail)/.test(line) ? line.slice(7).split(' ')[0] : 'error'
  out.report = (out.status !== 'error' && renderReport(text)) || '.cc-code/.runtime/report.json'
  out.reason = out.status === 'error' ? `${note}（收尾失败：${line || '无输出'}）` : note
  return pack()
}

let ADVANCE = false
const TO_SUSPEND = []
if (['mvp', 'feature', 'uiux'].includes(MODE) && cfg.skipBuild) {
  ADVANCE = true
} else if (['mvp', 'feature', 'uiux'].includes(MODE)) {
  phase('开发')
  const build = await workflow({ scriptPath: BUILD }, cfg)
  const reports = build && Array.isArray(build.devReports) ? build.devReports : []
  for (const r of reports) {
    for (const q of r.questions || []) (q.implemented === true ? out.decided : out.questions).push({ module: r.module, question: q.question, recommend: q.recommend })
    for (const o of r.outOfScope || []) out.outOfScope.push({ module: r.module, file: o.file, reason: o.reason })
  }
  for (const s of (build && build.scriptReports) || []) for (const b of s.blocked || []) out.blockedScripts.push(b)
  out.suspended = [...new Set([...out.suspended, ...((build && build.suspended) || [])])]
  for (const c of (build && build.suspended) || []) NOW_SUSPENDED.add(c)
  if (!build) {
    out.status = 'error'
    out.reason = '开发工作流没有返回结果'
    return pack()
  }
  if (out.questions.length) {
    out.status = 'questions'
    out.reason = `${[...new Set(out.questions.map(q => q.module))].join('、')} 有疑问待回答`
    return pack()
  }
  TO_SUSPEND.push(...out.suspended)
  if (out.suspended.length) log(`没做完、也没有疑问的模块已挂起：${out.suspended.join('、')}`)
  ADVANCE = true
} else {
  const jobs = []
  if (SCRIPT_WORK.length) jobs.push(() => workflow({ scriptPath: BUILD }, { ...cfg, modules: [] }))
  if (MODE === 'debug') {
    jobs.push(() => agent(
      `模式：检测修复（按确认包修复方案修）。项目根：${ROOT}。确认包存档：${ROOT}/${String(cfg.planArchive || '').replace(/^\.\//, '')}，读其中「修复方案」与修改对比表，按方案改代码；只改方案涉及模块的写入路径（见 ${ROOT}/.cc-code/prd/_index.md 模块表），⛔ 改需求文件与检测脚本，⛔ 写测试，⛔ 安装、启动服务、跑检测。按结构化格式交回 files、outOfScope、note（中文、120 字以内）。`,
      { agentType: DEV_TYPE, label: '修复:确认包方案', phase: '开发', schema: DEBUG_FIX_SCHEMA },
    ))
  }
  if (jobs.length) {
    phase('开发')
    const res = await parallel(jobs)
    for (const r of res) {
      if (r && Array.isArray(r.scriptReports)) for (const s of r.scriptReports) for (const b of s.blocked || []) out.blockedScripts.push(b)
      if (r && Array.isArray(r.outOfScope) && !r.devReports) for (const o of r.outOfScope) out.outOfScope.push({ module: '方案', file: o.file, reason: o.reason })
    }
  }
}

phase('检测')
const start = await sh(`${SPEC} gate-start${ADVANCE ? ' --advance' : ''}${TO_SUSPEND.length ? ` --suspend ${TO_SUSPEND.join(',')}` : ''}`, 'runner:gate-start', '检测')
const regLine = last(start, /^MODULES=/)
let mods = regLine ? regLine.slice(8).split(',').filter(Boolean) : DEV_MODULES.map(m => m.code)
const susLine = last(start, /^SUSPENDED=/)
if (susLine) out.suspended = [...new Set([...out.suspended, ...susLine.slice(10).split(',').filter(Boolean)])]
loadModules(start)
let firstPrepare = regLine && mods.length && last(start, /^GATE=/) ? parseGate(start) : null

const suspendNote = () => {
  const now = [...NOW_SUSPENDED]
  if (!now.length) return ''
  const why = out.outOfScope.filter(o => now.includes(o.module)).map(o => `${o.file}：${o.reason}`)
  return `${now.join('、')} 没做完已挂起${why.length ? `（要改写入路径外的文件 ${why.join('；')}）` : ''}`
}

let greenTried = false
let round = 0
for (let guard = 0; guard < GUARD; guard++) {
  if (!mods.length) return finish('fail', suspendNote() || '没有可检测的模块（全部被排除）')
  phase('检测')
  let g = firstPrepare || parseGate(await sh(`${CS} gate --stage prepare ${mods.join(' ')}`, 'runner:gate-prepare', '检测'))
  firstPrepare = null
  if (g.result === 'prepared') g = parseGate(await sh(`${CS} gate --stage run ${mods.join(' ')}`, 'runner:gate-run', '检测'))
  log(`检测：${g.gate || '没有结果行'}${g.nextLine ? `｜${g.nextLine}` : ''}`)

  if (g.result === 'pass') {
    if (out.excluded.length) return finish('fail', `检测通过，但 ${out.excluded.join('、')} 的脚本不合格已排除`)
    if (NOW_SUSPENDED.size) return finish('fail', `回归检测通过，但${suspendNote()}`)
    return finish('pass', `检测全部通过${out.existed.length ? `；旧版本已具备：${out.existed.join('、')}` : ''}`, { modules: DEV_MODULES.map(m => m.code) })
  }

  if (g.result === 'fail') {
    if (g.next === 'stop') return finish('fail', `修复轮数用完仍有失败：${g.fails.map(l => l.split(' ')[1]).join('、')}`)
    round++
    phase('修复')
    let plan = []
    const entries = fromIdLines(g.fails)
    if (g.next === 'diagnose') {
      const want = new Set(g.premise.length ? g.premise : entries.map(e => e.id))
      const target = fixModules(entries.filter(e => want.has(e.id))).map(m => ({ ...m, last: m.failures.map(f => LAST_FIX.get(f.id)).filter(Boolean) }))
      const diag = await workflow({ scriptPath: FIX }, {
        mode: 'diagnose', projectRoot: ROOT, pluginRoot: P, baseUrl: g.base, modules: target,
        concurrency: cfg.concurrency, waitMs: cfg.waitMs, devAgentType: DEV_TYPE, checkerAgentType: CHECK_TYPE,
      })
      plan = diag && Array.isArray(diag.results) ? diag.results : []
      const specs = plan.flatMap(r => (r.items || []).filter(i => i.premiseHolds === 'spec'))
      if (specs.length) {
        await sh(`${CS} stop`, 'runner:stop', '修复')
        return finish('fail', `需求矛盾，修代码解决不了，要你改需求：${specs.map(i => `${i.id}（${cut(i.cause, 60)}）`).join('；')}`)
      }
      const wrong = plan.flatMap(r => (r.items || []).filter(i => i.premiseHolds === 'no').map(i => i.id))
      log(`先攻前提：${want.size} 条连续两轮失败${wrong.length ? `，其中 ${wrong.join('、')} 上一轮的前提不成立，换方向修` : '，前提成立，换修法'}`)
    }
    await fixRound(entries, round, g.base, plan)
    continue
  }

  if (g.result === 'scripts') {
    const entries = fromIdLines(g.scripts)
    if (g.next === 'exclude') {
      const bad = [...new Set(entries.map(e => e.code).filter(Boolean))]
      out.excluded.push(...bad)
      mods = mods.filter(m => !bad.includes(m))
      continue
    }
    phase('修复')
    await fixRound(entries, round + 1, '', [])
    continue
  }

  if (g.result === 'comments') {
    phase('修复')
    await fixRound(await commentEntries(g.comments), round + 1, '', [])
    continue
  }

  if (['install-failed', 'build-failed', 'app-down'].includes(g.result)) {
    if (g.next === 'stop') return finish('fail', `${g.result}，修复轮数用完`)
    round++
    phase('修复')
    await agent(
      `模式：检测修复（${g.result === 'install-failed' ? '安装依赖' : g.result === 'build-failed' ? '构建' : '应用启动'}失败）。项目根：${ROOT}。第 ${round} 轮。
日志末尾：
${g.tail.join('\n') || '（无）'}
按日志定位到出问题的模块（${ROOT}/.cc-code/prd/_index.md 模块表的写入路径），只改该模块写入路径内的文件，修到能安装、构建、启动。⛔ 改需求文件与检测脚本，⛔ 运行安装命令、启动服务、跑检测（下一次 gate 会统一做）。按结构化格式交回 files、outOfScope、note（中文、120 字以内）。`,
      { agentType: DEV_TYPE, label: `修复:${g.result}`, phase: '修复', schema: DEBUG_FIX_SCHEMA },
    )
    continue
  }

  if (g.result === 'green') {
    const ids = g.green
    if (MODE === 'debug' && ids.length) {
      const codes = [...new Set(ids.map(moduleOfId).filter(Boolean))]
      for (const c of codes) await sh(`${SPEC} set-status ${c} 挂起`, 'runner:suspend', '收尾')
      return finish('fail', `修复断言在旧版本上没失败（${ids.join('、')}），没有复现问题，模块已挂起`)
    }
    phase('修复')
    const diag = await agent(
      `模式：诊断（先红后绿出现 GREEN）。项目根：${ROOT}。下列新断言的脚本在改动前的旧版本上也通过了：${ids.join('、')}。脚本在 ${ROOT}/.cc-code/test/check/<模块码>/<断言号>.mjs，断言原文在需求文件里，旧版本 = ${ROOT}/.cc-code/.runtime/base.json 的 commit。逐条判断：脚本太松、校验不住断言原文（loose），还是这个功能旧版本就已具备（existed）。只读不改。按结构化格式交回 items（id、verdict、reason 一句话）。`,
      { agentType: CHECK_TYPE, label: '诊断:GREEN', phase: '修复', schema: GREEN_SCHEMA },
    )
    const items = diag && Array.isArray(diag.items) ? diag.items : ids.map(id => ({ id, verdict: 'loose' }))
    const loose = items.filter(i => i.verdict !== 'existed').map(i => i.id)
    const existed = items.filter(i => i.verdict === 'existed').map(i => i.id)
    out.existed.push(...existed)
    if (!loose.length) return finish('pass', `检测全部通过；旧版本已具备：${existed.join('、')}`, { modules: DEV_MODULES.map(m => m.code) })
    if (greenTried) return finish('fail', `脚本校验不住断言原文：${loose.join('、')}`)
    greenTried = true
    await fixRound(loose.map(id => ({ code: moduleOfId(id), id, output: `WEAK ${id} 缺少：在改动前的旧版本上也通过，脚本校验不住断言原文，按原文收紧判定` })), round + 1, '', [])
    continue
  }

  const reasons = {
    'port-busy': `端口被占用（${g.gate.split(' ')[1] || ''}），应用没启动`,
    'profile-bad': `profile 配置有误：${g.bad.join('；')}`,
    'lint-failed': '需求文件检查不过，没跑检测',
    'not-prepared': '检测两段之间状态不一致',
  }
  return finish('fail', reasons[g.result] || `检测异常：${g.gate || '没有结果行'}`)
}

return finish('fail', `检测循环超过 ${GUARD} 次仍未结束`)
