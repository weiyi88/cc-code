---
name: agent-mvp
description: 按定好的方案一次完整写完；模块依赖驱动异步并发
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, TaskCreate, TaskUpdate, TaskList, mcp__codegraph__codegraph_explore
---

# agent-mvp — dev × cc-code 驱动 MVP 执行编排器

> **纯执行器**：需求与契约**只读不产**——一切规划产物（prd / ux / design / project / data / api）由 `/cc-code:plan-mvp`（有前端时再接 `/cc-code:plan-uiux`）商讨定稿。本命令读定稿文档直接开发，**运行中零提问**：撞上需求 / 契约缺口的部分挂起，其余模块照跑，结尾一次交人（唯一出处 = `../cc-code/references/handoff.md` 第九章）。
> **校准铁律**：每一个模块完成与功能结算后，**必须**先执行 `/cc-code:cc-code` 校准当前状态（重读 `Agent.md`/`status.md`，重锁坐标），确认无误后再推进。未校准禁止推进。校准静默进行，**不以「请确认」的姿态打扰人**。
> **串行铁律**：只派 `dev`，一条模块一个 dev 一次完整实现；主控只按依赖序派活。**主控是编排者，不扮演任何角色**：派哪个 agent 就是哪个角色，角色权限唯一出处 = `active/Agent.md` 第三章；主控的写权限见 `active/Agent.md` 第一章，⛔ 不写 L1~L3 文件。
> **视觉门（开工判定）**：判据先读 `active/global/status.md`「风格：」并以它为准（`active/global/design.md` 第0章 只在 status 缺失时兜底）。有前端的项目，开工检查 `active/global/design.md` 状态必须「已锁定」——`未锁 / 草稿 / 缺失` → ⛔ 拒跑，提示走 `/cc-code:plan-uiux`；`已定未实现` → ⛔ 拒跑，提示走 `/cc-code:agent-uiux`；`无前端` / 纯后端放行并在视觉段标「不适用」。⛔ 本命令不派 uiux（风格归 `plan-uiux`，风格落地归 `agent-uiux`）。
> **依赖驱动模块（1.23.0）**：模块划分与依赖唯一出处 = `active/global/project.md`「模块归属」表，任务行 = `active/global/tasks.md` 单表（⛔ 不自行拆）；开工前主控跑 `tasks-plan.sh plan MVP` 取模块清单与依赖序，**照抄输出做调度，不自己推理**。细则唯一出处 = `../cc-code/references/modules.md`（本 skill 目录的同级，插件内单一出处）。

## 与规划命令的分工（两两配对，单一职责）

```
 plan-mvp（人参与）                       plan-uiux（有前端时）              agent-mvp（本命令，纯机器）
 商讨 → 逐点循环至通顺                        定方向 → 样板板 →「定了」              读定稿文档
 落盘 prd/ux/design/project/data/api  ──►    锁 design.md               ──►   dev 按模块依赖并发开发 → 结算
```

## 前置检查（启动时一次性）
1. 确认项目根存在 `.cc-code/`（否则提示先 `/cc-code:init`）。
2. **定稿体检**：`active/global/prd.md` 的需求摘要 / 模块清单 / 全局规则 / 不做齐备，且本次涉及模块的 `active/modules/<模块码>-<中文名>/prd.md` 断言表（`A-<模块码>-<序>`）齐备；`active/global/ux-flow.md` 页面清单与相关 `active/pages/<页码>-<页面名>/ux.md`、`active/global/project.md`、各模块 `data.md` / `api.md` 齐备（有前端时另需 `active/global/design.md`，无前端须为「不适用（无前端）」）。缺任一 → ⛔ 拒跑，报「规划产物未定稿，请先走 `/cc-code:plan-mvp`」，**绝不现场补需求**。
3. 确认 `dev` 可用（⛔ 本命令不派 uiux——风格未定回 `plan-uiux`，风格落地走 `agent-uiux`）。
4. 读 `active/global/project.md` 第七章「日志契约」：选库 / 配置值未填实 → ⛔ 拒跑，按 `handoff.md` 第九章 出交人报告（下一步 `/cc-code:plan-feature`，补契约归 `architect`）；契约已填实但门面与 requestId 入口未落地 → 把「按契约搭日志基建」并入 Dev 首个任务。
   **视觉契约三项**（缺任一 → ⛔ 拒跑，同上出交人报告，补契约归 `architect`）：
   ① `active/global/ux-flow.md` 第1.1节 前端形态表（按端一行）② `active/global/project.md` 第一章第1节 前端组件库家族 / 各端组件库 / 主题入口 / 图标库 ③ `active/global/design.md` 第0章 状态行。
   无前端项目：`active/global/design.md` 第0章 = 不适用（无前端）→ 视觉段整段标「不适用」，其余照跑。
5. 执行 `/cc-code:cc-code` 完成会话开启协议，锁定当前坐标。
6. **取调度与视觉门（开工判定）**：跑 `tasks-plan.sh plan MVP` 取模块清单与依赖序（进度由 `active/global/tasks.md` 状态列自带，脚本直接算），**照抄脚本输出**（⛔ 不自行拆模块，拆分是规划的职责）。开工前判定视觉门：
   ```
   design.md 第0章 = 不适用（无前端）？
     ├─ 是 ──► 放行，视觉段整段「不适用（无前端）」
     └─ 否 ↓
   按 status.md「风格：」分流（status 缺失才读 design.md 第0章）：
     ├─ 已定未实现 /（status 缺失时）design.md 第0章 = 改版待实现
     │     → ⛔ 拒跑：「风格已定未实现，是落地活，请走 /cc-code:agent-uiux」
     ├─ 已锁 /（status 缺失时）design.md 第0章 = 已锁定
     │     → 放行（design.md 第0章 若仍写「改版待实现」属 uiux 尚未补写的滞后，以 status 为准）
     ├─ 无前端 → 放行，视觉段整段「不适用（无前端）」
     └─ 其余（未锁 / 草稿 / 缺失）→ ⛔ 拒跑：「本功能要动页面但风格未锁定，请先走 /cc-code:plan-uiux」
   ```
   MVP 有前端时「公共」模块的任务天然包含主题入口 + 全局框架 + 组件陈列页（不上线路由）——由「模块归属」表与 tasks.md 任务行表达，本命令不另设。

## 调度（开工前，主控照抄脚本输出，⛔ 不自己推理）

```
 跑 tasks-plan.sh plan MVP
 （已完成状态由 tasks.md 状态列自带，脚本直接算，主控不读别的进度源）
    → 照抄输出分支
```

| 输出 | 动作 |
| :--- | :--- |
| 全部完成 | 本功能任务已全部完成 → 跳过 |
| `ok` | 模块清单与依赖序照抄进 Workflow（`$CLAUDE_PLUGIN_ROOT/skills/cc-code/references/modules.workflow.js`），**一次调用跑完整个功能**；每模块完成跑 `tasks-plan.sh done <该模块任务号>` 落账 + git 归属核对；Workflow 不可用 → 唯一回退：单条消息并发派多个 Agent（任务单与口径完全相同，按同一依赖顺序与并发上限推进） |
| `none` | 单线程派 dev，开工前报一行「本次单线程（无模块）」 |
| `invalid` | **响亮降级**：单线程跑完，交人报告第一行写明「本次未并发：\<ERROR 的人话\>；修表走 /cc-code:plan-feature」，并在 `active/global/status.md` 卡点写一行；⛔ 不修表、⛔ 不静默 |

> 每模块完成时的落账、归属核对、Workflow 编排与回退细则唯一出处 = `../cc-code/references/modules.md`。

## 生命周期总览

```
启动校准 → 视觉门判定（开工判定，先读 status「风格：」）
                 ├─ 已定未实现                → 拒跑 → /cc-code:agent-uiux
                 ├─ 涉及页面且风格未锁定      → 拒跑 → /cc-code:plan-uiux
                 └─ 已锁（或无前端标不适用）  → 通过 ↓
取调度（tasks-plan.sh plan MVP → 模块清单与依赖序照抄）
                 ↓
①依赖驱动并发开发（modules.workflow.js 一次调用跑完整个功能；
  每模块完成：tasks-plan.sh done 落账 + git 归属核对 + 校准）
                 ↓
MVP 结算（统一归属核对 → status / 里程碑 / curator）→ 结尾交人报告
```

> 调度输出 `ok` 时，Dev 段变成依赖驱动并发（一条模块一个 dev subagent，在飞 ≤ 并发上限，失败只挂起依赖者）；细则与回退唯一出处 = `../cc-code/references/modules.md`，本节不复述。

## 功能执行规范

每条模块严格按「读 / 做 / 输出」执行；模块的全部任务完成 = 模块完成。

### Dev 段（agent: dev）
| 项 | 内容 |
| --- | --- |
| 读 | 派单明确列出 `.cc-code/references/INDEX.md`（经验索引，命中主题才打开；规则见 `Agent.md` 第四章第 7 条）；本模块涉及页面时读 `active/global/design.md` 全文件（生成主题与画页面的唯一视觉依据）、`active/global/ux-flow.md` 第1.1节 + 命中 `active/pages/<页码>/ux.md`、`active/global/project.md` 第一章第1节（家族 / 主题入口 / 图标库）与「模块归属」表本模块行 |
| 做 | 按规格一次完整实现代码；遵循 project.md 约定；实现细节缺信息可自行决定并写进报告。有页面时：按 `active/global/design.md` 生成各端主题（**生成物禁手改**），页面只引用主题数值、只用 第一章第1节 登记的一个家族与一套图标，⛔ 不在主题入口外写色值 / 圆角 / 阴影 / 字号字面量 |
| 「公共」模块（有前端） | 任务含主题入口 + 全局框架 + 组件陈列页（项目内**不上线**路由，逐项呈现 `active/global/design.md` 第八章 全部状态）；组件陈列页不进导航、不进生产公开路由、不进 sitemap；无复核、无基线 |
| 挂起 | 需求或契约（prd / ux / design / api / data）有缺口或冲突 → 挂起该部分及依赖它的部分，不动，在报告「挂起」里用业务语言写（技术细节另列），其余照做；主控按 `handoff.md` 第九章 记进挂起清单，后续模块照跑、挂起清单随任务单转给 dev（依赖挂起项的部分一并挂起），⛔ 运行中不问主人。视觉规格矛盾（`global/design.md` 内部或与页面 `ux.md` 布局相抵）同样挂起，改规格归 `uiux`（`plan-uiux`），⛔ dev 不自改数值 |
| 输出 | 业务代码 + 完成报告（文件清单 + 主题再生成清单 + 组件陈列页影响 + 「完成任务号」+ 「采纳经验」一行，格式见 `Agent.md` 第四章第 7 条） |
| ✅ 每模块完成后 | 主控跑 `tasks-plan.sh done <该模块任务号>` + git 归属核对，再执行 `/cc-code:cc-code` 校准 |

## 功能结算（全部模块完成或挂起）

- **主控**跑统一归属核对（全部 git 改动 vs 全部模块「只准写」），在 `backup/milestone-log.md` 追加一行（格式见 `active/Agent.md` 归档规范），⛔ 不写进 `active/global/status.md` 的里程碑位。
- **任务进度**：`active/global/status.md` 没有「任务进度」行——进度唯一出处 = `active/global/tasks.md` 状态列（每模块完成主控跑 `tasks-plan.sh done <该模块任务号>` 落账，`tasks-plan.sh plan` 直接从状态列算出已完成与待做）。
- 主控顺手更新 `active/global/status.md`「当前坐标 + 卡点 + 下一步」，并把「开发」行写成「完成 · MVP · <日期>」（「检测」行不动——由脚本 verify 与 `/cc-code:check-fix` 决定，代码一变自然过期）。
- 执行 `/cc-code:cc-code` 校准。
- **出规格图（零 LLM，不阻塞）**：结算时跑 `node "$CLAUDE_PLUGIN_ROOT/scripts/spec-diagrams.mjs" "$(pwd)"`，从各模块 `modules/<模块码>/data.md` / `api.md` 机械生成 ER 图与接口文档（`.cc-code/.runtime/diagrams/site/`，本机产物不入库）；末行 `DIAGRAMS tables=N edges=N endpoints=N modules=N` 原样并入报告「结果」。失败（`DIAGRAMS_FAIL`）只在报告里记一行原因，⛔ 不因它挂起、不重试、不影响收口。架构图与时序图不在这里生成——它们在 `active/global/project.md` 第十章，由 architect 写。
- **后台派 `curator`**（功能完成即派；规则见 `active/Agent.md` 第四章第 7 条、第五章）；结果并入报告的方式见 `active/Agent.md` 第五章「派 curator」。

> ⭐ **写 active 前必过「就地更新 + 搬运归档」**（规则单一出处 = `active/Agent.md` 第四章第 5 条），各写者只动自己负责的文件。

## MVP 收口（全部模块完成）

1. 执行 `/cc-code:cc-code` 校准，确认所有模块完成（挂起清单里的项列为未收口项）。
2. 派 `dev` 产出 `SETUP.md`（启动与环境说明，内容取自 `active/global/project.md` 第六章 / 第八章，⛔ 不另立事实）；部署清单以 `active/global/project.md` 第八章 为准，上线走 `/cc-code:deploy`。
3. `backup/milestone-log.md` 追加一行记 MVP 里程碑；`active/global/status.md` 只刷新坐标 / 卡点 / 下一步（无「任务进度」行——进度在 `active/global/tasks.md` 状态列）。
4. 报告：按 `handoff.md` 第九章 四段出（结果 = 可部署 MVP / 未收口项；待你补答 = 挂起清单；下一步命令 + 完整 prompt；当前分支 + 建议，1.19.0 起），下一步同步写进 `active/global/status.md`。下一步可提示：交付前人手动 `/cc-code:check-fix`（通过后才许 pr / deploy）；上线走 `/cc-code:deploy`。

## 编排器行为准则

- **你是编排器**：按依赖序派 dev，不在主控里替角色思考，不扮演任何角色。
- **纯执行定位**：发现需求/契约缺漏或自相矛盾 → 挂起该部分（第九章），其余模块照跑，⛔ 绝不现场发明需求补洞（那是 `/cc-code:plan-mvp` 的职责）。主人结尾补答后经下一步命令按文件路由：契约问题 `architect` 改 L3、需求问题 `prd` 归 `pm`、`ux` 归 `uiux`（经 `plan-feature` / `plan-uiux`）、视觉规格走 `plan-uiux` 改 `active/global/design.md`；主控自己不改。
- **视觉门不可绕**：有前端而风格未锁定 → 拒跑并指路 `plan-uiux`；`已定未实现` → 拒跑并指路 `agent-uiux`；⛔ 不用「先做再说」「差不多就行」放行。
- **角色分工不串线**：本命令不派 uiux；改长相 / 布局走 `agent-uiux`，新增需求走 `plan-feature`。
- **运行中零提问**：dev 不能问用户，主控运行中也不问；要人的事一律按 `handoff.md` 第九章 挂起、结尾一次交人。
- **dev 完成报告缺「采纳经验」一行** → 续接同一个 dev 补（规则见 `active/Agent.md` 第五章）。
- **每模块完成与结算前必须 `/cc-code:cc-code` 校准**，禁止凭记忆推进。
- **agent 通用、cc-code 项目特定**：项目约定一律让 agent 读 `.cc-code/active/global/project.md`，不替它假设。
- 任务进度以 `active/global/tasks.md` 状态列为准（status.md 只管坐标 / 风格 / 卡点 / 下一步）。
- 不向用户报告归档细节（Hook 静默）；只在结尾交人报告里报结果、待你补答与下一步。
