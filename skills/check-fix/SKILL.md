---
name: check-fix
description: 交付前闸门（一次跑完）：按远端主干圈定本次改动，先顺延撞号再检测；检测员运行取证比对需求，不符合当场修（最多 3 轮，含诊断），符合才许 pr；也被 plan-debug 自动调起修错误工单
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, TaskCreate, TaskUpdate, TaskList, mcp__codegraph__codegraph_explore
disable-model-invocation: true
---

# /cc-code:check-fix — 交付前闸门（一次跑完：圈范围 → 顺编号 → 检测 → 当场修 → 收口）

> **定位**：出口侧命令，和 `pr` / `deploy` 同组，排在它们前面。**只比对本次改动是否符合需求**，有问题当场修（最多 3 轮，修不动先诊断再修），符合才许交付。人手动触发；**也被 `/cc-code:plan-debug` 在第 ⑧ 步自动调起**（修错误工单）——两种触发走同一条流程。
> **一次跑完**：修复、诊断、重跑都在同一次调用里完成，主人不需要跑第二次。收口只有两种结果：符合（可 pr）或交人（附现成的续跑命令）。
> **一个要点：能用脚本、工具完成的，就不用 agent**——范围、断言 diff、工单计数、编号、依赖面、起应用、构建 / 类型 / 静态检查、检测脚本重跑，全是脚本或 Bash 命令；agent 只做脚本做不了的（读规格、把断言翻成脚本、诊断、改代码）。
> **主控是编排者，不扮演任何角色**：派哪个 agent 就是哪个角色，权限唯一出处 = `active/Agent.md` §三；主控只写 `status.md` 的「开发」「检测」两行与里程碑，经 Bash 调脚本，⛔ 不读 `src/`、⛔ 不替检测员判断。
> **运行中零提问**：规格矛盾 / 缺口的条目挂起，其余照跑，结尾一次交人（唯一出处 = `../cc-code/references/dev-qa-loop.md` §九）。
> **边界**：只测本次改动 + 依赖面 + 待修复工单，不测全量；不做视觉层；⛔ 不改断言、不改规格——尺子不能动。

| 用法 | 场景 |
| --- | --- |
| `/cc-code:check-fix` | 开发完成后、`pr` 之前跑一次；改动后状态自动「过期」，再跑即可 |
| 自动调起 | plan-debug 第 ⑧ 步；有「待修复」工单时即使代码没改也开跑 |

## 两个状态（分开记，不采信 dev 的完成声明）

| 行（`status.md` 当前坐标） | 取值 | 谁写 |
| :--- | :--- | :--- |
| 开发 | `完成 · 范围 · 日期` ／ `进行中 · 范围` | 主控，执行器结算时写；dev 的报告只供参考，检测员的输入里没有它 |
| 检测 | `未检测` ／ `符合 · 范围 · 指纹 · 日期` ／ `不符合（n 项）· …` ／ `过期` | 主控，**只在本命令收口**，把脚本打印的 `STATUS_LINE=` 一行原样写入 |

`pr` 开工前跑 `verify`（符合且指纹一致才放行，只改文档的 pr 免检）；`deploy` 不看这个状态，改为主干上重跑全部检测（见 deploy 命令）。**指纹** = 当前全部源文件 + 规格文件内容摘要，只看内容，commit 前后不变；代码或规格一变，状态自动「过期」（由 `verify` 现算）。机器真值在脚本的 `state` 文件，`status.md` 那行是给人看的镜像，冲突以 `verify` 输出为准。

## 本次改动与检测点（脚本算，主控照抄）

| # | 来源 | 脚本 | 是什么 |
| :-- | :-- | :-- | :-- |
| ① | 本次改动文件 | `check-scope.sh scope` | 当前工作区（含未提交）vs **远端主干**已交付版本；无远端回退本机基线。各分支各测各的 |
| ② | 新需求检测点 | `check-scope.sh assertions` | 本次规格改动里新增 / 改写的断言号 |
| ③ | 错误检测点 | `check-scope.sh bugs` | `active/bugs.md` 里「待修复」工单（B-n）：复现脚本必须转绿 |
| ④ | 回归检测点 | `tasks-plan.sh owners` | 改动文件按泳道归属 → 泳道覆盖断言（ESCALATE → 全阶段断言） |
| ⑤ | 稳定性材料 | `check-scope.sh deps` | 依赖改动文件的文件（2 层）：不扩断言，只作检测员读材料 |

## 前置检查（启动时一次性，不过即拒跑并出报告）

| # | 检查 | 不过 |
| :--- | :--- | :--- |
| 1 | 项目根有 `.cc-code/` | 提示先 `/cc-code:init` |
| 2 | `dev`、`qa` agent 可用 | 拒跑 |
| 3 | `status.md`「开发」行不是「进行中」**且**没有「待修复」工单（有工单即放行——plan-debug 自动调起的形态） | 拒跑，指路对应 `agent-*` |
| 4 | 本次范围含运行类断言或工单时，`project.md` §六 有「启动命令」 | 拒跑，一句话说清缺什么，下一步 `/cc-code:plan-feature`（补 §六 归 architect） |
| 5 | 本次范围含前端项时，可用浏览器工具恰好一套（规则 `../cc-code/references/parallel-lanes.md` §九，主控只检查唯一性，⛔ 不代开代关） | 拒跑 |
| 6 | codegraph 索引静默体检：`codegraph status --json`，`pendingChanges` 非 0 → 静默 `codegraph sync`；`initialized:false` → 报一行，⛔ 不自动重建；CLI 未装静默跳过 | 不拒跑；依赖面降级为只测改动文件本身 |
| 7 | 执行 `/cc-code:cc-code` 完成会话开启协议 | — |

## 生命周期总览

```
 人手动 /cc-code:check-fix（或 plan-debug 自动调起）
  ⓿ 前置检查
  ① 脚本定范围（零 LLM）   scope → 改动清单 + 指纹；assertions → 新断言；bugs → 待修复工单
        └ 无改动、无新断言、无工单且 verify=符合 → 报「无需检测，当前已符合」→ 结束
  ② 编号先行（撞号先顺延）  团队项目：fetch 主干 → team-check.sh collide
        └ 有撞号 → 对应写者 agent 顺延编号 → 重查（≤3 轮）；⛔ 不留到 pr 才发现
  ③ 分片（脚本）           tasks-plan.sh owners <改动清单> → 片 + status 点名的 F-n
  ④ 硬证据（主控 Bash）     起应用 + §六 构建 / 类型 / 静态检查命令；失败即记「不符合（构建失败）」
  ⑤ 检测员并发（每片一个，全新上下文）
        范围 = ①改动文件 ②新断言 ③工单复现脚本 ④泳道断言；把断言翻成脚本落 .cc-code/test/check/<片>/
        → 脚本跑 → 结论只认脚本结果
  ⑥ 汇总（一个检测员）     各片报告 → 就地更新 gates.md
  ⑦ 判定 ─┬─ 无「不符合」「挂起」 ─► check-scope.sh pass → 收口
          └─ 有 ─► ⑧
  ⑧ 修复回环（一次跑完，最多 3 轮）
        第 1 轮：dev 按片并发修（只给不符合清单原样，不给脚本）→ 栅栏归属核对
              → 主控 Bash 重跑 ④ + 全部片的 run.sh（零 LLM）
        仍失败：失败集合与上轮相同 → 检测员「诊断」模式出原因与方案（写回报告原样给 dev）
              → 第 2、3 轮：dev 按方案修 → 重跑
        提前停：失败集合连续两轮相同且诊断也无新方案；3 轮仍不过 → check-scope.sh fail <n> → 收口
  收口：写检测行 · 里程碑 · 工单归档（全过时检测员把 B-n 改「已修复」搬 retired）· 后台派 curator · 交人报告
```

## ① 脚本定范围

```
bash "$CLAUDE_PLUGIN_ROOT/scripts/check-scope.sh" scope
bash "$CLAUDE_PLUGIN_ROOT/scripts/check-scope.sh" assertions
bash "$CLAUDE_PLUGIN_ROOT/scripts/check-scope.sh" bugs
bash "$CLAUDE_PLUGIN_ROOT/scripts/check-scope.sh" deps
```

| 输出 | 含义 |
| :--- | :--- |
| `BASELINE=trunk(origin/<主干>)` | 对比远端主干已交付版本（本分支各测各的，含未提交改动） |
| `BASELINE=exists` / `none` | 无远端：回退本机基线（上次「符合」）；`none` = 首次，范围是全部 |
| `ASSERTIONS=n` + `assertions.list` | 本次规格改动新增 / 改写的断言号（新需求检测点） |
| `BUGS_PENDING=n` | 待修复工单数；>0 → 即使 CHANGED_CODE=0 也开跑，每条工单的复现脚本必须转绿 |
| `FINGERPRINT` | 当前指纹 |
| `LIST` | `changed.list`（A 新增 / M 修改 / D 删除 / S 规格变了）与 `deps.list`，在 `.cc-code/docs/qa/artifacts/check/` |

| 情形 | 范围 |
| :--- | :--- |
| `BUGS_PENDING>0` 且代码无改动 | 只测工单复现脚本 + 工单「范围」字段点名的断言（小而快，紧急修复靠这个） |
| `BASELINE=none`（首次，MVP） | 已开发阶段的全部泳道各一片 |
| 有改动，且 `status.md` 点名了 F-n | F-n 的泳道 + 脚本归属出的泳道 |
| 只有规格变（`CHANGED_CODE=0`）且无工单、有新断言 | 测新断言本身；无新断言 → 报「规格有改动但没有对应的开发范围」，下一步 `/cc-code:plan-feature`，结束 |

- 依赖面（`deps.list`）**不扩大断言范围**，只作「系统稳定性」的读材料：检测员读这些文件，判断是否被改坏；已落盘的检测脚本覆盖到的会一并重跑。
- 每片并发不超过 `tasks.md` 头部的并发上限（缺省 3），片多则分批；能合并的小片就合并。

## ② 编号先行（1.21.0 新增）

撞号在检测**之前**处理，避免「检测完了 pr 才改编号 → 指纹过期 → 白测」：

```
 团队项目：git fetch origin <主干>（只取，⛔ 不合并）
        → bash scripts/team-check.sh collide origin/<主干>
   ├─ CHECK=ok → 继续 ③
   ├─ 有撞号 → 派对应写者 agent 顺延编号（prd→pm；ux→uiux；tasks→architect，主控不自己改）
   │            → 重查（≤3 轮仍撞 → 交人）
   │            ⚠ 编号改名发生在检测前：检测脚本、报告、工单引用的都是新号，无过期问题
   └─ GUARD（规范文件 / 名单被越权改）→ 原话告知主人，本次不跑
```

> 检测通过之后到 pr 之间若主干又合入了新撞号（罕见）：pr 里顺延编号后**自动重跑**全部检测脚本（`check-scope.sh rerun`，零 LLM），全过则自动重新收口继续交付，不过才停下交人——⛔ 不提醒主人重跑。

## ④⑤ 检测员（每片一个，全新上下文）

任务单固定格式，只写「读哪些文件 + 本片断言号 + 要交回什么」，⛔ 主控不夹带自己的理解、⛔ 不摘取内容代读：

| 项 | 内容 |
| :--- | :--- |
| 读 | 本片断言号（原文自己去 `prd.md` / `ux.md` / `api.md` / `data.md` 读）；`changed.list` 里本片的文件；`deps.list`；`assertions.list` 中落在本片的断言；工单（B-n）的「出处」「复现脚本」「范围」；④ 的硬证据；`project.md` §六 的启动命令 / 浏览器工具 / 日志契约；最小必测集 `$CLAUDE_PLUGIN_ROOT/skills/cc-code/references/assertions.md`（命中类别才读） |
| 做 | 把范围内断言翻成可执行脚本，落 `.cc-code/test/check/<片>/`，每片一个入口 `run.sh`（退出码 0 = 全过；非 0 时每行打印一个失败的断言号和一句原因），修复轮零 LLM 重跑它；工单的复现脚本已落 `test/check/bugs/B-n/`，纳入本片 run.sh 一起跑，**必须转绿**；接口真请求；前端用浏览器真点击，核对 `ux.md` 的 testid 与五态；结论只认脚本结果，读代码才判出的标「疑似」；代码里有、规格没有的记「多做」 |
| 三个维度 | 需求正确性（是否满足断言）／实现一致性（入参出参是否与 `api.md`、`data.md` 一致）／系统稳定性（依赖面是否被改坏） |
| 输出 | 每条断言：断言号 + 判定（通过 / 不符合〔没做·做一半·做反〕/ 挂起 / 疑似 / 多做 / 未验证）+ 证据 + 业务语言复现步骤 + 涉及文件 + 脚本位置 |
| 汇总（⑥） | 一个检测员把各片报告汇总，就地更新 `gates.md`（只留最新态）；浏览器实例由它在最后关闭（规则 `parallel-lanes.md` §九） |

判定口径：

| 类别 | 含义 | 阻断 pr / deploy |
| :--- | :--- | :--- |
| 通过 | 脚本证明符合 | — |
| 不符合 | 没做 / 做一半 / 做反（脚本失败，或构建 / 类型 / 静态检查失败） | **阻断**，进修复回环 |
| 挂起 | 规格矛盾或缺口，无法判定 | **阻断**，不进回环、不计轮，交人 |
| 疑似 | 只读代码判出的可疑点 | 不阻断，列入报告 |
| 多做 | 代码里有、规格没有 | 不阻断，列入报告 |
| 未验证 | 因环境 / 第三方等无法运行取证 | 不阻断，但逐条列出，检测行注明「未验证 n 项」 |

### 编排方式

| 环境 | 做法 |
| :--- | :--- |
| Claude Code（优先） | `Workflow({ scriptPath: "<本 skill 目录>/references/check-fix.workflow.js", args })`；宿主不认路径时 Read 全文后用 `script` 传入。脚本只做机械调度（分批并发、栅栏），规则只来自本 skill 与 `Agent.md` |
| Workflow 不可用或报错 | 回退：单条消息里并发派多个 Agent（同 `parallel-lanes.md` §四），任务单与口径与 Workflow 分支完全相同 |

Workflow 的 `args`：

| 键 | 值 |
| --- | --- |
| `mode` | `detect`（⑤⑥）／`recheck`（⑧ 复判失败片 + 汇总）／`reduce`（⑧ 全过后只更新 `gates.md`）／`fix`（⑧ 修复） |
| `projectRoot` | 生成项目的 `.cc-code` 路径 |
| `changedList` / `depsList` / `assertionsList` | ① 产出的清单路径 |
| `bugs` | 待修复工单数组：`{ id, source, script, scope }`（工单字段原文） |
| `shards` | 片数组：`{ name, slug, assertions[], files[], failures[]（fix / recheck 用）, plan[]（第 2 轮起：诊断出的原因与方案） }` |
| `evidence` | ④ 硬证据摘要（含失败的构建 / 类型命令输出要点） |
| `concurrency` | 并发上限，读 `tasks.md` 头部，缺省 3 |
| `baseUrl` / `browserTool` | 应用地址 / 浏览器工具逻辑名（`project.md` §六 登记值） |
| `qaAgentType` / `devAgentType` | 与 Agent 工具可用名称一致（如 `qa` / `dev`；带命名空间时传带前缀的） |

## ⑧ 修复回环（一次跑完）

```
 第 r 轮（r = 1..3）
   ① dev 按片并发修（每个失败片一个 dev，≤ 并发上限）
        第 1 轮任务单：模式「检测修复」+ 不符合清单原样（断言号、期望、实际症状、证据、疑似位置）
        第 2 轮起任务单：上面清单 + 检测员诊断出的「原因」与「方案」（原样）
        ⛔ 不给检测脚本  ⛔ 不让读 gates.md / bugs.md  ⛔ 只改代码，不改断言 / 规格  ⛔ 不测不自检
        修不动 / 规格有问题 → 挂起（不计轮）
   ② 栅栏：dev 完成报告里的文件清单 vs 工作区实际改动，越界只记入交人报告（同 parallel-lanes.md §四）
   ③ 主控 Bash（零 LLM）：重跑 ④ 硬证据 + 全部片的 run.sh（check-scope.sh rerun）
   ④ 仍有失败 → 失败集合与上轮相同 → 检测员「诊断」模式：只诊断不修，交回原因与方案 → 下一轮带方案修
                失败集合变了 → 直接下一轮
                连续两轮集合相同且诊断无新方案 → 提前停
   ⑤ 全过 → 检测员汇总更新 gates.md → ⑦ 判定
 3 轮用完仍不过 → 收口为「不符合」
```

> 回环成本靠脚本压住：检测脚本落盘留用，重跑不调 LLM；诊断只在「失败集合不变」时才派（避免每轮空转）；工单的复现脚本任何一轮都必须转绿，转不了即该轮失败。

## 收口

| 结果 | 主控做的事 |
| :--- | :--- |
| 符合 | `check-scope.sh pass "<范围说明>"` → 把 `STATUS_LINE=` 原样写入 `status.md` 检测行（有「未验证」则行尾注明 n 项）→ 有工单时检测员把 B-n 改「已修复」、条目原文搬 `backup/retired/bugs.md`（工单唯一写者 = 检测员）→ **重建事实**（见下，仅接管过旧项目时）→ `milestone-log.md` 一行 → 后台派 `curator`（规则 `Agent.md` §四第 7 条）→ 报告可 pr |
| 不符合 / 挂起未清 | `check-scope.sh fail <n> "<范围说明>"`（n = 不符合 + 挂起项数）→ 原样写检测行 → `milestone-log.md` 一行 → 后台派 `curator` → 交人报告 |

**重建事实（1.20.0，仅「符合」时，且项目存在 `.cc-code/.takeover/` 即做过旧项目接管才做）**：代码改了，`active/` 里的事实区块与静态文档站就该跟着变。主控 Bash 调 `bash "$CLAUDE_PLUGIN_ROOT/scripts/takeover-run.sh" refresh "$(pwd)"`——脚本重跑静态取证与合并，只改写事实区块（规则唯一出处 = `Agent.md` §一「事实区块」）并重建 `.cc-code/docs-site/`；这是纯脚本，⛔ 不派任何 agent，不向主人报数量。事实区块之外的业务语义由对应写者在下一次 `plan-*` 时更新，本步不碰。

**交人报告**（格式 = `dev-qa-loop.md` §九三段：结果 / 待你补答 / 下一步，去编号、说人话），额外列出「疑似」「多做」「未验证」三类，不隐去：

| 剩余情况 | 下一步 |
| :--- | :--- |
| 不符合超轮 | `/cc-code:plan-debug`（附未过项的人话清单作 prompt；它会诊断并自动再调起本命令） |
| 挂起（规格矛盾 / 缺口） | `/cc-code:plan-feature` + 每条一句问题加推荐答案 |
| 多做 | 补进规格 `/cc-code:plan-feature`，或删除 `/cc-code:agent-feature` |
| 全部符合 | `/cc-code:pr`；上线后 `/cc-code:deploy` |

下一步同步写进 `status.md`「下一步」。

## 编排器行为准则

- **你是编排器**：按步骤派 agent、跑脚本，不在主控里替检测员判断，不读 `src/`，不摘取内容代读；agent 自己按任务单里的路径去读原文。
- **脚本优先**：范围、断言 diff、工单计数、编号、依赖面、硬证据、检测脚本重跑，一律脚本 / Bash，⛔ 不为这些派 agent。
- **不采信 dev**：检测员的输入里没有 dev 的完成报告；dev 说「做完了」不构成证据。
- **尺子不动**：⛔ 不改 `prd.md` 断言让结果变绿；⛔ 不让 dev 改规格迁就实现；⛔ 把挂起当通过凑绿。
- **运行中零提问**：dev / 检测员不能问用户，主控运行中也不问；要人的事挂起、结尾一次交。
- **不静默缩范围**：未验证、无主文件、依赖面降级，都逐条写进报告。
- **每次结算前 `/cc-code:cc-code` 校准**，禁止凭记忆推进。
