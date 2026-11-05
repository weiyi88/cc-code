---
name: check-fix
description: 交付前闸门：只比对本次改动是否符合需求，有问题当场修（最多 3 轮），符合才许 pr / deploy
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, TaskCreate, TaskUpdate, TaskList, mcp__codegraph__codegraph_explore
disable-model-invocation: true
---

# /cc-code:check-fix — 交付前闸门（脚本圈范围 → 检测员运行取证 → dev 当场修）

> **定位**：出口侧命令，和 `pr` / `deploy` 同组，排在它们前面。**只比对本次改动是否符合需求**，有问题当场修（最多 3 轮），符合才许上线。人手动触发，plan 之后的 `agent-*` 不会自动接它。
> **主链**：`plan（人批准）→ agent-*（自动，dev 一次完整实现，不测不修）→ check-fix（人手动）→ pr / deploy（人手动，只认「检测＝符合」）`。
> **一个要点：能用脚本、工具完成的，就不用 agent**——省上下文、时间、token。范围、指纹、依赖面、起应用、构建 / 类型 / 静态检查、检测脚本重跑，全是脚本或 Bash 命令；agent 只做脚本做不了的（读规格、把断言翻成脚本、读代码判「疑似」、改代码）。
> **主控是编排者，不扮演任何角色**：派哪个 agent 就是哪个角色，权限唯一出处 = `active/Agent.md` §三；主控只写 `status.md` 的「开发」「检测」两行与里程碑，经 Bash 调 `scripts/check-scope.sh`，⛔ 不读 `src/`、⛔ 不替检测员判断。
> **运行中零提问**：规格矛盾 / 缺口的条目挂起，其余照跑，结尾一次交人（唯一出处 = `../cc-code/references/dev-qa-loop.md` §九）。
> **边界**：只测本次改动 + 依赖面，不测全量；不做视觉层（不碰 `ui-gates` / 基线 / 合集板）；不写 `bugs.md`；⛔ 不改断言、不改规格——尺子不能动。

| 用法 | 场景 |
| --- | --- |
| `/cc-code:check-fix` | 开发完成后、`pr` / `deploy` 之前跑一次；改动后状态自动「过期」，再跑即可 |

## 两个状态（分开记，不采信 dev 的完成声明）

| 行（`status.md` 当前坐标） | 取值 | 谁写 |
| :--- | :--- | :--- |
| 开发 | `完成 · 范围 · 日期` ／ `进行中 · 范围` | 主控，执行器结算时写；dev 的报告只供参考，检测员的输入里没有它 |
| 检测 | `未检测` ／ `符合 · 范围 · 指纹 · 日期` ／ `不符合（n 项）· …` ／ `过期` | 主控，**只在本命令收口**，把脚本打印的 `STATUS_LINE=` 一行原样写入；`过期` 由 `verify` 算出，不手写 |

`pr` / `deploy` 开工前跑 `verify`：退出码 0（符合且指纹一致）才放行。**指纹** = 当前全部源文件 + 规格文件内容摘要，只看内容，commit 前后不变；代码或规格一变，状态自动「过期」。机器真值在脚本的 `state` 文件，`status.md` 那行是给人看的镜像，冲突以 `verify` 输出为准。

## 前置检查（启动时一次性，不过即拒跑并出报告）

| # | 检查 | 不过 |
| :--- | :--- | :--- |
| 1 | 项目根有 `.cc-code/` | 提示先 `/cc-code:init` |
| 2 | `dev`、`qa` agent 可用 | 拒跑 |
| 3 | `status.md`「开发」行不是「进行中」（没有该行视为完成） | 拒跑，指路对应 `agent-*` |
| 4 | 本次范围含运行类断言时，`project.md` §六 有「启动命令」 | 拒跑，一句话说清缺什么，下一步 `/cc-code:plan-feature`（补 §六 归 architect） |
| 5 | 本次范围含前端项时，可用浏览器工具恰好一套（规则 `../cc-code/references/parallel-lanes.md` §九，主控只检查唯一性，⛔ 不代开代关） | 拒跑 |
| 6 | codegraph 索引静默体检：`codegraph status --json`，`pendingChanges` 非 0 → 静默 `codegraph sync`；`initialized:false` → 报一行，⛔ 不自动重建；CLI 未装静默跳过 | 不拒跑；依赖面降级为只测改动文件本身 |
| 7 | 执行 `/cc-code:cc-code` 完成会话开启协议 | — |

## 生命周期总览

```
人手动 /cc-code:check-fix
  ⓿ 前置检查
  ① 脚本定范围（零 LLM）   check-scope.sh scope → 改动清单 + 指纹
                           check-scope.sh deps  → 依赖这些文件的文件（2 层）
        └ 无改动且 verify=符合 → 报「无需检测，当前已符合」→ 结束
  ② 分片（脚本）           tasks-plan.sh owners <改动清单> → 片（来自 tasks.md 泳道）+ status 点名的 F-n
  ③ 硬证据（主控 Bash）     起应用 + §六 构建 / 类型 / 静态检查命令；失败即记「不符合（构建失败）」
  ④ 检测员并发（每片一个，全新上下文）
        把范围内断言翻成脚本落 .cc-code/test/check/<片>/ → 脚本跑 → 结论只认脚本结果
  ⑤ 汇总（一个检测员）     各片报告 → 就地更新 gates.md
  ⑥ 判定 ─┬─ 无「不符合」「挂起」 ─► check-scope.sh pass → 收口
          └─ 有 ─► ⑦
  ⑦ 修复回环（最多 3 轮）
        dev 按片并发修（只给不符合清单原样，不给脚本）→ 栅栏归属核对
        → 主控 Bash 重跑 ③ + 全部片的 run.sh（零 LLM）
        → 仍有失败 → 检测员复判失败片（写明细）→ 下一轮
        → 全过 → 检测员汇总更新 gates.md → ⑥
        提前停：某轮失败集合与上一轮相同；3 轮仍不过 → check-scope.sh fail <n> → 收口
  收口：写检测行 · 里程碑 · 后台派 curator · 交人报告
```

## ① 脚本定范围

```
bash "$CLAUDE_PLUGIN_ROOT/scripts/check-scope.sh" scope
bash "$CLAUDE_PLUGIN_ROOT/scripts/check-scope.sh" deps
```

| 输出 | 含义 |
| :--- | :--- |
| `BASELINE=none` | 首次（从未「检测符合」过）= 范围是全部 |
| `CHANGED_CODE` / `CHANGED_SPEC` | 本次改动的源文件数 / 规格文件数（相对上次「检测符合」的基线） |
| `FINGERPRINT` | 当前指纹 |
| `LIST` | `changed.list`（A 新增 / M 修改 / D 删除 / S 规格变了）与 `deps.list`（依赖改动文件的文件），在 `.cc-code/docs/qa/artifacts/check/` |

基线只在 `pass` 时前移：检测没过，这次的改动一直留在下次的范围里，不会被漏掉。`deps` 输出 `DEPS=skipped…` 即 codegraph 不可用，依赖面降级为空，只测改动本身。

## ② 分片（脚本，零 LLM）

```
bash "$CLAUDE_PLUGIN_ROOT/scripts/tasks-plan.sh" owners "<changed.list 的路径>"
```

| 输出 | 含义 |
| :--- | :--- |
| `SHARD <阶段/增量> | <泳道> | ASSERT … | FILES …` | 一片 = 一条泳道：该泳道的覆盖断言 + 本次改到的、归它的文件（按 `tasks.md`「只准写」最长前缀归属） |
| `UNOWNED <文件>` | 不属于任何泳道，并入一个「其他」片（读相关规格即可，不扩断言） |
| `ESCALATE <阶段/增量>` | 改到了「地基」泳道的共享文件 → 该阶段范围升级为全部断言（所有泳道各一片） |
| `OWNERS=empty` 或 `tasks.md` 不存在 / 无泳道 | 整体一片；报告注明「未按泳道分片」 |

| 情形 | 范围 |
| :--- | :--- |
| `BASELINE=none`（首次，MVP） | 已开发阶段的全部泳道各一片（选择器 = 各阶段名，`tasks-plan.sh plan` 取泳道清单） |
| 有改动，且 `status.md` 点名了 F-n | F-n 的泳道 + 脚本归属出的泳道 |
| 只有规格变（`CHANGED_CODE=0`）且无 F-n | 不判定，报「规格有改动但没有对应的开发范围」，下一步 `/cc-code:plan-feature` 或 `/cc-code:agent-feature`，结束 |

- 依赖面（`deps.list`）**不扩大断言范围**，只作「系统稳定性」的读材料：检测员读这些文件，判断是否被改坏；已落盘的检测脚本覆盖到的会一并重跑。
- 每片并发不超过 `tasks.md` 头部的并发上限（缺省 3），片多则分批；片越多 token 越多，能合并的小片就合并。

## ④⑤ 检测员（每片一个，全新上下文）

任务单固定格式，只写「读哪些文件 + 本片断言号 + 要交回什么」，⛔ 主控不夹带自己的理解、⛔ 不摘取内容代读：

| 项 | 内容 |
| :--- | :--- |
| 读 | 本片断言号（原文自己去 `prd.md` / `ux.md` / `api.md` / `data.md` 读）；`changed.list` 里本片的文件；`deps.list`；③ 的硬证据；`project.md` §六 的启动命令 / 浏览器工具 / 日志契约 |
| 做 | 把范围内断言翻成可执行脚本，落 `.cc-code/test/check/<片>/`，每片一个入口 `run.sh`（退出码 0 = 全过；非 0 时每行打印一个失败的断言号和一句原因），修复轮零 LLM 重跑它；接口真请求；前端用浏览器真点击，核对 `ux.md` 的 testid 与五态；结论只认脚本结果，读代码才判出的标「疑似」；代码里有、规格没有的记「多做」 |
| 三个维度 | 需求正确性（是否满足断言）／实现一致性（入参出参是否与 `api.md`、`data.md` 一致）／系统稳定性（依赖面是否被改坏） |
| 输出 | 每条断言：断言号 + 判定（通过 / 不符合〔没做·做一半·做反〕/ 挂起 / 疑似 / 多做 / 未验证）+ 证据 + 业务语言复现步骤 + 涉及文件 + 脚本位置 |
| 汇总（⑤） | 一个检测员把各片报告汇总，就地更新 `gates.md`（只留最新态）；浏览器实例由它在最后关闭（规则 `parallel-lanes.md` §九） |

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
| `mode` | `detect`（④⑤）／`recheck`（⑦ 复判失败片 + 汇总）／`reduce`（⑦ 全过后只更新 `gates.md`）／`fix`（⑦ 修复） |
| `projectRoot` | 生成项目的 `.cc-code` 路径 |
| `changedList` / `depsList` | ① 产出的两个清单路径 |
| `shards` | 片数组：`{ name, slug, assertions[], files[], failures[]（fix / recheck 用）}` |
| `evidence` | ③ 硬证据摘要（含失败的构建 / 类型命令输出要点） |
| `concurrency` | 并发上限，读 `tasks.md` 头部，缺省 3 |
| `baseUrl` / `browserTool` | 应用地址 / 浏览器工具逻辑名（`project.md` §六 登记值） |
| `qaAgentType` / `devAgentType` | 与 Agent 工具可用名称一致（如 `qa` / `dev`；带命名空间时传带前缀的） |

## ⑦ 修复回环

```
 第 r 轮（r = 1..3）
   ① dev 按片并发修（每个失败片一个 dev，≤ 并发上限）
        任务单：模式「检测修复」+ 不符合清单原样（断言号、期望、实际症状、证据、疑似位置）
        ⛔ 不给检测脚本  ⛔ 不让读 gates.md  ⛔ 只改代码，不改断言 / 规格  ⛔ 不测不自检
        修不动 / 规格有问题 → 挂起（不计轮）
   ② 栅栏：dev 完成报告里的文件清单 vs 工作区实际改动，越界只记入交人报告（同 parallel-lanes.md §四）
   ③ 主控 Bash（零 LLM）：重跑 ③ 硬证据 + 全部片的 run.sh
   ④ 仍有失败 → 检测员复判失败片，写不符合明细 → 失败集合与上轮相同？是 → 提前停；否 → 第 r+1 轮
      全过 → 检测员汇总更新 gates.md → ⑥ 判定
 3 轮用完仍不过 → 收口为「不符合」
```

> 回环成本靠脚本压住：检测脚本落盘留用，重跑不调 LLM，只有仍失败的片才再用到检测员。

## 收口

| 结果 | 主控做的事 |
| :--- | :--- |
| 符合 | `check-scope.sh pass "<范围说明>"` → 把 `STATUS_LINE=` 原样写入 `status.md` 检测行（有「未验证」则行尾注明 n 项）→ **重建事实**（见下）→ `milestone-log.md` 一行 → 后台派 `curator`（规则 `Agent.md` §四第 7 条）→ 报告 |
| 不符合 / 挂起未清 | `check-scope.sh fail <n> "<范围说明>"`（n = 不符合 + 挂起项数）→ 原样写检测行 → `milestone-log.md` 一行 → 后台派 `curator` → 交人报告 |

**重建事实（1.20.0，仅「符合」时，且项目存在 `.cc-code/.takeover/` 即做过旧项目接管才做）**：代码改了，`active/` 里的事实区块与静态文档站就该跟着变。主控 Bash 调 `bash "$CLAUDE_PLUGIN_ROOT/scripts/takeover-run.sh" refresh "$(pwd)"`——脚本重跑静态取证与合并，只改写事实区块（规则唯一出处 = `Agent.md` §一「事实区块」）并重建 `.cc-code/docs-site/`；这是纯脚本，⛔ 不派任何 agent，不向主人报数量。事实区块之外的业务语义由对应写者在下一次 `plan-*` 时更新，本步不碰。

**交人报告**（格式 = `dev-qa-loop.md` §九三段：结果 / 待你补答 / 下一步，去编号、说人话），额外列出「疑似」「多做」「未验证」三类，不隐去：

| 剩余情况 | 下一步 |
| :--- | :--- |
| 不符合超轮 | `/cc-code:check-fix`（附未过项的人话清单作 prompt） |
| 挂起（规格矛盾 / 缺口） | `/cc-code:plan-feature` + 每条一句问题加推荐答案 |
| 多做 | 补进规格 `/cc-code:plan-feature`，或删除 `/cc-code:agent-feature` |
| 全部符合 | `/cc-code:pr` 或 `/cc-code:deploy` |

下一步同步写进 `status.md`「下一步」。

## 编排器行为准则

- **你是编排器**：按步骤派 agent、跑脚本，不在主控里替检测员判断，不读 `src/`，不摘取内容代读；agent 自己按任务单里的路径去读原文。
- **脚本优先**：范围、指纹、依赖面、硬证据、检测脚本重跑，一律脚本 / Bash，⛔ 不为这些派 agent。
- **不采信 dev**：检测员的输入里没有 dev 的完成报告；dev 说「做完了」不构成证据。
- **尺子不动**：⛔ 不改 `prd.md` 断言让结果变绿；⛔ 不让 dev 改规格迁就实现；⛔ 把挂起当通过凑绿。
- **运行中零提问**：dev / 检测员不能问用户，主控运行中也不问；要人的事挂起、结尾一次交。
- **不静默缩范围**：未验证、无主文件、依赖面降级，都逐条写进报告。
- **每次结算前 `/cc-code:cc-code` 校准**，禁止凭记忆推进。
