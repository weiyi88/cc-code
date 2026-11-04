---
name: agent-mvp
description: 按定好的方案一次完整写完；阶段串行，阶段内同角色并发
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, TaskCreate, TaskUpdate, TaskList, mcp__codegraph__codegraph_explore
---

# agent-mvp — dev × cc-code 驱动 MVP 执行编排器

> **纯执行器**：需求与契约**只读不产**——一切规划产物（prd / ux / design / project / data / api）由 `/cc-code:plan-mvp`（有前端时再接 `/cc-code:plan-uiux`）商讨定稿。本命令读定稿文档直接开发，**运行中零提问**：撞上需求 / 契约缺口的部分挂起，其余阶段照跑，结尾一次交人（唯一出处 = `../cc-code/references/dev-qa-loop.md` §九）。
> **校准铁律**：每一个阶段完成后，**必须**先执行 `/cc-code:cc-code` 校准当前状态（重读 `Agent.md`/`status.md`，重锁坐标），确认无误后再进入下一阶段。未校准禁止推进。校准静默进行，**不以「请确认」的姿态打扰人**。
> **串行铁律**：每阶段只派 `dev`，一次完整实现；阶段之间串行，禁止跳序。**主控是编排者，不扮演任何角色**：派哪个 agent 就是哪个角色，角色权限唯一出处 = `active/Agent.md` §三；主控的写权限见 `active/Agent.md` §一，⛔ 不写 L1~L3 文件。
> **视觉门（按阶段判定）**：判据先读 `status.md`「风格：」并以它为准（`design.md` §0 只在 status 缺失时兜底）。本阶段涉及页面且风格未锁 → ⛔ 拒跑，提示走 `/cc-code:plan-uiux`；`已定未实现` → ⛔ 拒跑，提示走 `/cc-code:agent-uiux`；`无前端` / 纯后端阶段放行并在视觉段标「不适用」；老项目冷启动只豁免一次（判据唯一出处 = 下方「前置检查」第 6 条）。⛔ 本命令不派 uiux（风格归 `plan-uiux`，风格落地归 `agent-uiux`）。
> **并行泳道（1.18.0）**：阶段 / 泳道拆分来源 = `active/tasks.md`（⛔ 不再读 `project.md` §九，也不自行拆）；每阶段开工前主控按下方「调度」表取调度，**照抄脚本输出做调度，不自己推理**。细则唯一出处 = `../cc-code/references/parallel-lanes.md`（本 skill 目录的同级，插件内单一出处）。

## 与规划命令的分工（两两配对，单一职责）

```
 plan-mvp（人参与）                       plan-uiux（有前端时）              agent-mvp（本命令，纯机器）
 商讨 → 逐点循环至通顺                        定方向 → 样板板 →「定了」              读定稿文档
 落盘 prd/ux/design/project/data/api  ──►    锁 design.md               ──►   dev 一次完整实现 → 阶段结算
```

## 前置检查（启动时一次性）
1. 确认项目根存在 `.cc-code/`（否则提示先 `/cc-code:init`）。
2. **定稿体检**：`active/prd.md` 有 §1.5 验收断言主表，且 `ux.md` / `project.md` / `data.md` / `api.md` 齐备（有前端时另需 `design.md`，无前端须为「不适用（无前端）」）。缺任一 → ⛔ 拒跑，报「规划产物未定稿，请先走 `/cc-code:plan-mvp`」，**绝不现场补需求**。
3. 确认 `dev` 可用（⛔ 本命令不派 uiux——风格未定回 `plan-uiux`，风格落地走 `agent-uiux`）。
4. 读 `project.md` §七「日志契约」：选库 / 配置值未填实 → ⛔ 拒跑，按 `dev-qa-loop.md` §九 出交人报告（下一步 `/cc-code:plan-feature`，补契约归 `architect`）；契约已填实但门面与 requestId 入口未落地 → 把「按契约搭日志基建」并入 Dev 首个任务。
   **视觉契约三项**（缺任一 → ⛔ 拒跑，同上出交人报告，补契约归 `architect`）：
   ① `ux.md` §1.1 前端形态表（按端一行）② `project.md` §一.1 前端组件库家族 / 各端组件库 / 主题入口 / 图标库 ③ `design.md` §0 状态行。
   无前端项目：`design.md` §0 = 不适用（无前端）→ 视觉段整段标「不适用」，其余照跑。
5. 执行 `/cc-code:cc-code` 完成会话开启协议，锁定当前阶段与坐标。
6. **阶段来源与视觉门（按阶段判定）**：阶段拆分来源 = `active/tasks.md` 阶段表。首个阶段固定为「视觉地基」（主题入口 + 全局框架 + 组件陈列页，不上线路由；`design.md` §0 = 不适用（无前端）的项目不设视觉地基）。有阶段 → 按阶段逐段推进；无 → 整体作单阶段跑完。每阶段开工前按下方「调度」表跑 `tasks-plan.sh plan <阶段名> --done <已完成任务号>` 取本阶段调度（⛔ 不自行拆阶段 / 拆泳道，拆分是规划的职责）。
   开工前对**本阶段**判定视觉门。判据**先读 `status.md`「风格：」**（`design.md` §0 只在 status 缺失时兜底）：
   ```
   design.md §0 = 不适用（无前端）？
     ├─ 是 ──► 放行，本阶段视觉段整段「不适用（无前端）」（无前端项目不设视觉地基）
     └─ 否 ↓
   老项目冷启动豁免？（三条件同时满足，只用一次）
     ├─ 是 ──► 放行，范围仅存量未改页面；本阶段仍建主题与组件陈列页，⛔ 不再二次豁免
     │          ① design.md 缺失或为草稿
     │          ② status.md「风格：」当前是 `未锁`（从未锁过风格）
     │          ③ 项目刚跨插件版本升级
     │          三条件通过 → 本命令报告交回主控，由主控把 status「风格：」写成 `未锁（冷启动豁免）`
     │          （⛔ 本命令不写 status.md；发放后本阶段照常开工）
     └─ 否 ↓
   按 status.md「风格：」分流（status 缺失才读 design.md §0）：
     ├─ 已定未实现 /（status 缺失时）design.md §0 = 改版待实现
     │     → ⛔ 拒跑：「风格已定未实现，是落地活，请走 /cc-code:agent-uiux」
     ├─ 已锁 /（status 缺失时）design.md §0 = 已锁定
     │     → 放行（design.md §0 若仍写「改版待实现」属 uiux 尚未补写的滞后，以 status 为准）
     ├─ 无前端 → 放行，本阶段视觉段整段「不适用（无前端）」
     ├─ 未锁（冷启动豁免）→ 放行，范围仅存量未改页面（本阶段仍建主题与组件陈列页；⛔ 不再二次豁免）
     └─ 其余（未锁 / 草稿 / 缺失）↓
   本阶段是视觉地基？
     ├─ 是 ─────► ⛔ 拒跑：「视觉地基要按已锁定的设计规格搭，请先走 /cc-code:plan-uiux」
     └─ 否 ↓
   本阶段要动页面？（覆盖 ux.md §1.1 页面清单任一页）
     ├─ 是 ─────► ⛔ 拒跑：「本阶段要动页面但风格未定，请先走 /cc-code:plan-uiux」
     └─ 否（纯后端 / 无 UI）──► 放行，本阶段视觉段标「不适用」
   ```
   - 冷启动豁免阶段仍须建主题与组件陈列页；结算时主控把「补 `design.md` 并锁定（走 `plan-uiux`）」写进下一步，⛔ 第二次开工不再豁免。

## 调度（每阶段开工前，主控照抄脚本输出，⛔ 不自己推理）

```
 读 status.md「任务进度」取已完成任务号
    → 跑 tasks-plan.sh plan <阶段名> --done <已完成任务号>
    → 按 STATE / PARALLEL 分支（照抄输出）
```

| 输出 | 动作 |
| :--- | :--- |
| `ok` + `ALLDONE=yes` | 本阶段任务已全部完成 → 跳过 |
| `ok` + `PARALLEL=yes` | 按 `LAYER` 逐层调 Workflow（`$CLAUDE_PLUGIN_ROOT/skills/cc-code/references/lanes.workflow.js`，一次调用一层）；层间做栅栏归属核对并更新 `status.md`「任务进度」；Workflow 不可用 → 回退同层单条消息并发派多个 Agent（任务单与口径完全相同） |
| `ok` + `PARALLEL=no` | 按 `LAYER` 顺序，每条 `todo` 泳道各派一次 dev，串行（泳道模式任务单；只剩一条 `todo` 就派一次） |
| `none` | 单线程派 dev，开工前报一行「本阶段单线程（无泳道）」 |
| `invalid` | **响亮降级**：单线程跑完，交人报告第一行写明「本次未并发：\<ERROR 的人话\>；修表走 /cc-code:plan-feature」，并在 `status.md` 卡点写一行；⛔ 不修表、⛔ 不静默 |

> 栅栏归属核对、Workflow 编排与回退细则唯一出处 = `../cc-code/references/parallel-lanes.md`。

## 生命周期总览

```
启动校准 → 视觉门判定（按阶段，先读 status「风格：」）
                 ├─ 已定未实现                    → 拒跑 → /cc-code:agent-uiux
                 ├─ 涉及页面且风格未锁            → 拒跑 → /cc-code:plan-uiux
                 ├─ 无前端 / 纯后端阶段           → 标「不适用」放行
                 └─ 已锁（或冷启动豁免本次）      → 通过 ↓
调度（读「任务进度」→ tasks-plan plan → 按「调度」表分支）
                 ↓
①Dev 一次完整实现（视觉地基阶段：主题 + 全局框架 + 陈列页）→ 校准
                 ↓
阶段结算 → 校准
                 ↓
          还有阶段未做？
             ├─ 是 → 回 ①（每阶段开工前重新判定视觉门 + 取调度）
             └─ 否 → MVP 收口 → 结尾交人报告
```

> 调度输出 `PARALLEL=yes` 时，Dev 段变成按 `LAYER` 逐层 Workflow 并发 + 栅栏（一泳道一个 dev subagent）；细则与回退唯一出处 = `../cc-code/references/parallel-lanes.md`，本节不复述。

## 阶段执行规范

每阶段严格按「读 / 做 / 输出 / 写」执行，完成即校准。

### Dev 段（agent: dev）
| 项 | 内容 |
| --- | --- |
| 读 | 派单明确列出 `.cc-code/references/INDEX.md`（经验索引，命中主题才打开；规则见 `Agent.md` §四第 7 条）；本阶段涉及页面时读 `design.md` 全文件（生成主题与画页面的唯一视觉依据）、`ux.md` §1.1 + 本阶段页章、`project.md` §一.1（家族 / 主题入口 / 图标库） |
| 做 | 按规格一次完整实现代码；遵循 project.md 约定；实现细节缺信息可自行决定并写进报告。有页面时：按 `design.md` 生成各端主题（**生成物禁手改**），页面只引用主题数值、只用 §一.1 登记的一个家族与一套图标，⛔ 不在主题入口外写色值 / 圆角 / 阴影 / 字号字面量 |
| 视觉地基（首阶段） | 写主题入口 + 全局框架 + 组件陈列页（项目内**不上线**路由，逐项呈现 `design.md` §八 全部状态）；组件陈列页不进导航、不进生产公开路由、不进 sitemap；无复核、无基线 |
| 挂起 | 需求或契约（prd / ux / design / api / data）有缺口或冲突 → 挂起该部分及依赖它的部分，不动，在报告「挂起」里用业务语言写（技术细节另列），其余照做；主控按 `dev-qa-loop.md` §九 记进挂起清单，后续阶段照跑、挂起清单随任务单转给 dev（依赖挂起项的部分一并挂起），⛔ 运行中不问主人。视觉规格矛盾（`design.md` 内部或与 `ux.md` 布局相抵）同样挂起，改规格归 `uiux`（`plan-uiux`），⛔ dev 不自改数值 |
| 输出 | 业务代码 + 完成报告（文件清单 + 主题再生成清单 + 组件陈列页影响 + 「完成任务号」+ 「采纳经验」一行，格式见 `Agent.md` §四第 7 条） |
| ✅ 完成后 | 执行 `/cc-code:cc-code` 校准 |

## 阶段结算

- 每阶段完成，**主控**在 `backup/milestone-log.md` 追加一行（格式见 `active/Agent.md` 归档规范），⛔ 不写进 `status.md`。
- **任务进度**：主控在每层栅栏后与结算时更新 `status.md`「任务进度」（已完成任务号 · 进行中泳道）；MVP 全部交付后写「无」。
- 主控顺手更新 `status.md`「当前坐标 + 卡点 + 下一步」，并把「开发」行写成「完成 · <阶段> · <日期>」（「检测」行不动——由脚本 verify 与 `/cc-code:check-fix` 决定，代码一变自然过期）。本阶段走了冷启动豁免 → 下一步写「补 `design.md` 并锁定（走 `plan-uiux`）」，⛔ 不再二次豁免。
- 执行 `/cc-code:cc-code` 校准，确认进入下一阶段。
- **后台派 `curator`**（每阶段完成即派；规则见 `active/Agent.md` §四第 7 条、§五）；结果并入报告的方式见 `active/Agent.md` §五「派 curator」。

> ⭐ **写 active 前必过「就地更新 + 搬运归档」**（规则单一出处 = `active/Agent.md` §四第 5 条），各写者只动自己负责的文件。

## MVP 收口（全部阶段完成）

1. 执行 `/cc-code:cc-code` 校准，确认所有阶段完成（挂起清单里的项列为未收口项）。
2. 派 `dev` 产出 `SETUP.md`（启动与环境说明，内容取自 `project.md` §六 / §八，⛔ 不另立事实）；部署清单以 `project.md` §八 为准，上线走 `/cc-code:deploy`。
3. `backup/milestone-log.md` 追加一行记 MVP 里程碑；`status.md` 只刷新坐标 / 卡点 / 下一步，「任务进度」写「无」。
4. 报告：按 `dev-qa-loop.md` §九 四段出（结果 = 可部署 MVP / 未收口项；待你补答 = 挂起清单；下一步命令 + 完整 prompt；当前分支 + 建议，1.19.0 起），下一步同步写进 `status.md`。下一步可提示：交付前人手动 `/cc-code:check-fix`（通过后才许 pr / deploy）；上线走 `/cc-code:deploy`。

## 编排器行为准则

- **你是编排器**：按当前阶段派对应 agent，不在主控里替角色思考，不扮演任何角色。
- **纯执行定位**：发现需求/契约缺漏或自相矛盾 → 挂起该部分（§九），其余照跑，⛔ 绝不现场发明需求补洞（那是 `/cc-code:plan-mvp` 的职责）。主人结尾补答后经下一步命令按文件路由：契约问题 `architect` 改 L3、需求问题 `prd` 归 `pm`、`ux` 归 `uiux`（经 `plan-feature` / `plan-uiux`）、视觉规格走 `plan-uiux` 改 `design.md`；主控自己不改。
- **视觉门不可绕**：本阶段涉及页面而风格未锁 → 拒跑并指路 `plan-uiux`；`已定未实现` → 拒跑并指路 `agent-uiux`；⛔ 不用「先做再说」「差不多就行」放行；冷启动豁免只发一次，第二次拒跑。
- **角色分工不串线**：本命令不派 uiux；改长相 / 布局走 `agent-uiux`，新增需求走 `plan-feature`。
- **运行中零提问**：dev 不能问用户，主控运行中也不问；要人的事一律按 `dev-qa-loop.md` §九 挂起、结尾一次交人。
- **dev 完成报告缺「采纳经验」一行** → 续接同一个 dev 补（规则见 `active/Agent.md` §五）。
- **每次切阶段前必须 `/cc-code:cc-code` 校准**，禁止凭记忆推进。
- **agent 通用、cc-code 项目特定**：项目约定一律让 agent 读 `.cc-code/active/project.md`，不替它假设。
- 进度以 `status.md` 为准。
- 不向用户报告归档细节（Hook 静默）；只在结尾交人报告里报结果、待你补答与下一步。
