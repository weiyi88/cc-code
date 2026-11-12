---
name: agent-feature
description: 只写新功能涉及的代码，dev 一次完整实现，又快又稳；模块依赖驱动异步并发
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, TaskCreate, TaskUpdate, TaskList, mcp__codegraph__codegraph_explore
---

# agent-feature — dev agent × cc-code 驱动功能增量执行编排器

> **纯执行器**：只执行增量需求，**不规划**。需求与契约由 `/cc-code:plan-feature` 商讨定稿落盘，本命令读定稿文档直接开发，**运行中零提问**：撞上需求 / 契约缺口的部分挂起，其余模块照跑，结尾一次交人（唯一出处 = `../cc-code/references/handoff.md` 第九章）。
> **主控是编排者，不扮演任何角色**：派哪个 agent 就是哪个角色，角色权限唯一出处 = `active/Agent.md` 第三章；主控的写权限见 `active/Agent.md` 第一章，⛔ 不写 L1~L3 文件。
> **增量铁律**：只做 status「下一步」点名的 F-n 断言，绝不重推存量需求、绝不扩范围；重复开工的防护 = 结算时主控清空 status 的 F-n 指向。
> **与 agent-mvp 的分工**：mvp 是「盖整栋楼」；feature 是「在楼里加一个房间」（无全量清算）。交付闸门 = `/cc-code:check-fix`（人手动，不在本命令流水线内）。
> **视觉门（开工判定）**：有前端且本功能涉及页面时，`active/global/design.md` 状态必须「已锁定」——判据与 `agent-mvp` 完全同一套（判据唯一出处 = `skills/agent-mvp/SKILL.md` 前置检查第 6 条），本命令不另立判据、不另设豁免。⛔ 本命令不派 uiux。
> **风格延用铁律**：新页只沿用已锁定的 `active/global/design.md` 数值 / 已锁组件 / 已知构图范式；⛔ 不现场发明新数值、新组件、新视觉母题——那属 `plan-uiux`（两档规则唯一出处 = `/cc-code:plan-feature` 命令正文）。
> **依赖驱动模块（1.23.0）**：模块划分与依赖唯一出处 = `active/global/project.md`「模块归属」表，任务行 = `active/global/tasks.md` 单表（⛔ 不自行拆）；开工前主控跑 `tasks-plan.sh plan <status 点名的 F 号>` 取模块清单与依赖序（进度由 tasks.md 状态列自带，脚本直接算），**照抄输出做调度，不自己推理**。细则唯一出处 = `../cc-code/references/modules.md`（本 skill 目录的同级，插件内单一出处）。

## 前置检查（启动时一次性）
1. 确认项目根存在 `.cc-code/`（否则提示先 `/cc-code:init`）。
2. 确认 `dev` agent 可用（⛔ 不派 uiux）。
3. **增量定位（⭐第一动作，见下节）**——定位失败即拒跑，后续检查全免。
4. **视觉门（开工判定）**：判据与 `agent-mvp` 前置检查第 6 条完全同一套，**先读 `active/global/status.md`「风格：」**（`active/global/design.md` 第0章 只在 status 缺失时兜底）——本次功能涉及页面时 `active/global/design.md` 状态必须「已锁定」：`已定未实现` → ⛔ 拒跑，指路 `/cc-code:agent-uiux`；`未锁 / 草稿 / 缺失` → ⛔ 拒跑，指路 `/cc-code:plan-uiux`；`已锁` → 放行（`active/global/design.md` 第0章 仍写「改版待实现」属 uiux 尚未补写的滞后，以 status 为准）；`无前端` / 纯后端 → 放行并标「不适用」。
5. 读 `active/global/project.md` 第七章「日志契约」：不存在或未填实（老项目常见）→ ⛔ 拒跑，按 `handoff.md` 第九章 出交人报告（下一步 `/cc-code:plan-feature`，补契约归 `architect`）；契约已填实但基建未落地 → 把「按契约搭日志基建」并入 Dev 段首个任务。
   视觉契约前三项与缺项处置同 `agent-mvp` 前置检查第 4 条（`active/global/ux-flow.md` 第1.1节 / `active/global/project.md` 第一章第1节 / `active/global/design.md` 第0章）。
6. 执行 `/cc-code:cc-code` 完成会话开启协议，锁定当前坐标。

## ⭐ 增量定位（第一动作，纯查表，零推理）

```
 ⓪ 先看串线（只认一个方向，命中即分流，本命令不接）：
     读 status.md「下一步」+ status.md「风格：」（design.md 第0章 只在 status 缺失时兜底）
       ├─ 风格：已定未实现 /（status 缺失时）design.md 第0章 = 改版待实现
       │     → ⛔ 拒跑：「这是风格落地，走 /cc-code:agent-uiux」
       ├─ 风格：已锁 → 忽略 design.md 第0章 的「改版待实现」（uiux 尚未补写，以 status 为准），继续往下
       ├─ 主人在说「某功能坏了 / 显示不对 / 行为不符」，且能落到某页某断言
       │     → ⛔ 拒跑：「这是缺陷，走 /cc-code:plan-debug（它会自动接 check-fix）」
       └─ 都不是 → ①

 ① 读 status.md「下一步」
      └─ 期望形态（只认这一态）：「F-n <需求名>，已规划未开发」+ 点名断言号（如 A28.1~A28.10 / U23）
           ├─ 没有 F-n / 写的是「未规划」/「需求已落盘，技术待规划」/ 下一步是别的事
           │     → ⛔ 拒跑：「增量未规划完（或技术方案未定），请先走 /cc-code:plan-feature」
           │       （本命令绝不现场推需求——需求唯一来源 = 定稿文档）
           └─ 拿到 F 号 + 新断言清单
 ② 读本次 F-n 命中模块的 `active/modules/<模块码>-<中文名>/prd.md` 断言表 / 命中页的 `active/pages/<页码>-<页面名>/ux.md` 五态矩阵（该页 <页章号>.3）→ 取这些断言号的具体内容
 ③ 本次范围 = F-n 点名的全部断言，即本次执行范围，进 ④
      （重复开工防护：结算时主控清空 status 的 F-n 指向）
 ④ 新页风格核对（仅当本增量新增页面）：
       ├─ 只用已锁数值 / 已锁组件 / 已知构图范式 → 可执行，登记进本次改动范围
       └─ 引入新数值 / 新组件 / 新视觉母题 → ⛔ 拒跑：回 /cc-code:plan-uiux 过「定了」
           （两档规则唯一出处 = /cc-code:plan-feature 命令正文）
```

> 断言编号永久稳定（A 序列不重排不复用），本次范围天然精确——就是 F-n 点名清单本身。
> 三种增量不串线：风格落地 → `agent-uiux`；缺陷 → `plan-debug`；已规划未开发 → 本命令。

## 生命周期总览

```
启动 → 增量定位 → 取调度（tasks-plan.sh plan <F 号> → 模块清单与依赖序照抄）
     → ①依赖驱动并发开发（modules.workflow.js 一次调用跑完整个功能；
       每模块完成：tasks-plan.sh done 落账 + git 归属核对 + 校准）
     → 增量结算 → 结束
                              （⛔ 无全量清算）
```

> 增量定位之后：开工前按下方「调度」表取本次增量的调度，照抄脚本输出；细则不复述。

## 调度（开工前，主控照抄脚本输出，⛔ 不自己推理）

```
 跑 tasks-plan.sh plan <F 号>
 （已完成状态由 tasks.md 状态列自带，脚本直接算，主控不读别的进度源）
    → 照抄输出分支
```

| 输出 | 动作 |
| :--- | :--- |
| 全部完成 | 本功能任务已全部完成 → 跳过 |
| `ok` | 模块清单与依赖序照抄进 Workflow（`$CLAUDE_PLUGIN_ROOT/skills/cc-code/references/modules.workflow.js`），**一次调用跑完整个功能**；每模块完成跑 `tasks-plan.sh done <该模块任务号>` 落账 + git 归属核对；Workflow 不可用 → 唯一回退：单条消息并发派多个 Agent（任务单与口径完全相同，按同一依赖顺序与并发上限推进） |
| `none` | 单线程派 dev，开工前报一行「本增量单线程（无模块）」 |
| `invalid` | **响亮降级**：单线程跑完，交人报告第一行写明「本次未并发：\<ERROR 的人话\>；修表走 /cc-code:plan-feature」，并在 `active/global/status.md` 卡点写一行；⛔ 不修表、⛔ 不静默 |

> 每模块完成时的落账、归属核对、Workflow 编排与回退细则唯一出处 = `../cc-code/references/modules.md`。

## 功能执行规范

### ① Dev 段（agent: dev）
| 项 | 内容 |
| --- | --- |
| 范围 | prd 只读 F-n 命中模块的 `modules/<模块码>/prd.md` 断言表；ux 只读命中页 `pages/<页码>/ux.md` 的 U 项；design 只读 `global/design.md` 本次新页 / 改动页的构图与已锁数值（不整份改，⛔ 不写）；data / api 只读命中模块 `modules/<模块码>/data.md` / `api.md` 的契约小节（读写权限以 `Agent.md` 第三章 为准）；模块归属以 `global/project.md`「模块归属」表为准；派单另列 `.cc-code/references/INDEX.md`（经验索引，命中主题才打开；规则见 `Agent.md` 第四章第 7 条） |
| 做 | 只按增量范围实现：改写命中模块；遵循 `active/global/project.md` 约定；⛔ 不重构无关代码；实现细节缺信息可自行决定并写进报告。有页面时只引用已锁主题数值、只用 `active/global/project.md` 第一章第1节 登记的一个家族与一套图标；需要新数值 → 挂起该页 / 该元素（第九章，下一步 `plan-uiux`），其余照做 |
| 挂起 | 需求或契约（prd / ux / design / api / data）有缺口或冲突 → 挂起该部分及依赖它的部分，不动，在报告「挂起」里用业务语言写（技术细节另列），其余照做；主控按 `handoff.md` 第九章 记进挂起清单，⛔ 运行中不问主人。视觉规格矛盾同样挂起，改规格归 `uiux`（`plan-uiux`），⛔ dev 不自改数值 |
| 跑 | Agent(dev)，一条模块一个 subagent（调度细节 = `../cc-code/references/modules.md`） |
| 输出 | 增量代码 + 完成报告（文件清单 + 「完成任务号」+ 「采纳经验」一行，格式见 `Agent.md` 第四章第 7 条） |
| ✅ 每模块完成后 | 主控跑 `tasks-plan.sh done <该模块任务号>` + git 归属核对，再执行 `/cc-code:cc-code` 校准（静默） |

## 增量结算（全部模块完成或挂起即结束，⛔ 无全量清算）

- **主控**跑统一归属核对（全部 git 改动 vs 全部模块「只准写」），在 `backup/milestone-log.md` 追加一行（格式见 `active/Agent.md` 归档规范），⛔ 不写进 `active/global/status.md` 的里程碑位。
- **任务进度**：`active/global/status.md` 没有「任务进度」行——进度唯一出处 = `active/global/tasks.md` 状态列（每模块完成主控跑 `tasks-plan.sh done <该模块任务号>` 落账，`tasks-plan.sh plan` 直接从状态列算出已完成与待做）。
- 主控顺手更新 `active/global/status.md`「当前坐标 + 卡点 + 下一步」，并把「开发」行写成「完成 · F-n · <日期>」（「检测」行不动——由脚本 verify 与 `/cc-code:check-fix` 决定，代码一变自然过期；下一步清空 F-n 指向，或指向遗留待办）。
- **出规格图（零 LLM，不阻塞）**：本次改动涉及各模块 `modules/<模块码>/data.md` / `api.md` 时，结算跑 `node "$CLAUDE_PLUGIN_ROOT/scripts/spec-diagrams.mjs" "$(pwd)"` 重新生成 ER 图与接口文档（`.cc-code/.runtime/diagrams/site/`）；末行 `DIAGRAMS …` 原样并入报告「结果」。失败只记一行原因，⛔ 不挂起、不重试。
- **后台派 `curator`**（功能完成即派，每次结算都派；规则见 `active/Agent.md` 第四章第 7 条，派发与结果并入方式见 第五章「派 curator」）。
- 报告：按 `handoff.md` 第九章 四段出（结果 = 已实现的断言清单；待你补答 = 挂起清单；下一步命令 + 完整 prompt，下一步含交付前人手动 `/cc-code:check-fix`；当前分支 + 建议，1.19.0 起），下一步同步写进 `active/global/status.md`。
- **不跑全量验收、不做全量回归** —— 交付闸门 = `/cc-code:check-fix`（人手动，只比对本次改动，通过后才许 pr / deploy）。

> ⭐ **写 active 前必过「就地更新 + 搬运归档」**（规则单一出处 = `active/Agent.md` 第四章第 5 条），各写者只动自己负责的文件。

## 编排器行为准则

- **你是编排器**：按依赖序派对应 agent，不在主控里替角色思考，不扮演任何角色。
- **纯执行定位**：发现增量文档缺漏 / 自相矛盾 / 断言查无内容 → 挂起该部分（第九章），其余模块照跑，⛔ 绝不现场发明需求（那是 `/cc-code:plan-feature` 的职责）。主人结尾补答后经下一步命令按文件路由：契约问题 `architect` 改 L3、需求问题 `prd` 归 `pm`、`ux` 归 `uiux`、视觉规格走 `plan-uiux` 改 `active/global/design.md`；主控自己不改。
- **视觉门不可绕**：本功能涉及页面而风格未锁定 → 拒跑并指路 `plan-uiux`；`已定未实现` → 拒跑并指路 `agent-uiux`；⛔ 不用「先做再说」放行。
- **三种增量不串线**：风格落地 → `agent-uiux`；缺陷 → `plan-debug`；已规划未开发 → 本命令。⛔ 抢别的命令的活。
- **运行中零提问**：dev 不能问用户，主控运行中也不问；要人的事一律按 `handoff.md` 第九章 挂起、结尾一次交人。
- **dev 完成报告缺「采纳经验」一行** → 续接同一个 dev 补（规则见 `active/Agent.md` 第五章）。
- **每模块完成与结算前必须 `/cc-code:cc-code` 校准**，禁止凭记忆推进；校准静默，不打扰人。
- **agent 通用、cc-code 项目特定**：项目约定一律让 agent 读 `.cc-code/active/global/project.md`，不替它假设。
- 任务进度以 `active/global/tasks.md` 状态列为准（status.md 只管坐标 / 风格 / 卡点 / 下一步）。
- 不向用户报告归档细节；只在结尾交人报告里报结果、待你补答与下一步。
