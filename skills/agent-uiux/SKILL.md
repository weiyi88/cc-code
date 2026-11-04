---
name: agent-uiux
description: 把已定的新风格落到代码里：重新生成主题、调长相与布局，dev 一次完整实现
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, TaskCreate, TaskUpdate, TaskList, mcp__codegraph__codegraph_explore
---

# agent-uiux — 「风格已定未实现」落地执行器

> **纯执行器**：只执行已批准的改版（`status.md`「风格：」= `已定未实现`，且 `design.md` §0 = 改版待实现），**不定风格、不规划**。判据以 `status.md` 为准（`design.md` §0 只在 status 缺失时兜底）。风格由 `/cc-code:plan-uiux`（模式二 改版）经主人「定了」落盘，本命令只把它落进代码。
> **主控是编排者，不扮演任何角色**：派哪个 agent 就是哪个角色，角色权限唯一出处 = `active/Agent.md` §三；主控的写权限见 `active/Agent.md` §一，⛔ 不写 L1~L3 文件。
> **运行中零提问**：碰「不可改」的部分挂起，其余照跑，结尾一次交人（唯一出处 = `../cc-code/references/dev-qa-loop.md` §九）。
> **⛔ 本命令不派 uiux**：uiux 只在 `plan-mvp` / `plan-feature` / `plan-uiux` 出场；本命令的执行角色只有 `dev`（改实现，一次完整实现）。
> **单一出处**：形态、栈、家族与三旋钮 = `../cc-code/references/frontend-forms.md`；并行泳道 = `../cc-code/references/parallel-lanes.md`。

## 与 plan-uiux / agent-feature 的分工（两两配对）

```
 plan-uiux 模式二（人参与）                     agent-uiux（本命令，纯机器）
 目标 design.md → 样板板                         读已定稿的 design.md
 「定了」→ design.md = 改版待实现 + status         Dev 重生成主题 → 调长相与布局 → 结算
 → 交回并指路 agent-uiux                ──►
```

> 与 agent-feature 的分界：feature 是「按新需求加功能 / 加页面」（需求变了）；本命令是「需求不变、长相与布局按新风格变」（视觉变了）。功能与长相都改 → 拆两次，先本命令后 `agent-feature`。

## 前置检查（启动时一次性，六项）

1. 确认项目根存在 `.cc-code/`（否则提示先 `/cc-code:init`）。
2. 确认角色可用：`dev`（⛔ 不派 uiux）。
3. **开工定位（⭐第一动作，见下节）**——定位失败即拒跑，后续检查全免。
4. **设计规格**：**先读 `status.md`「风格：」并以它为准**——`已锁` → ⛔ 报「风格已落地，无事可做」并结束（`design.md` §0 待 uiux 下次出场补写，以 status 为准）；`未锁 / 未锁（冷启动豁免）` → ⛔ 拒跑（未定 → `plan-uiux`）；`无前端` → ⛔ 拒跑，本命令不适用；`已定未实现` → 继续核对 `active/design.md` §0 = `改版待实现` 且「本次改版范围」写清受影响页面与改动面，不符 → ⛔ 拒跑（未规划 → `plan-feature`；缺陷 → `agent-debug`）。status 缺失时才回退按 `design.md` §0 判。
5. **家族与主题**：`project.md` §一.1 有家族 / 各端组件库 / 主题入口 / 图标库 / 片段白名单。缺任一 → ⛔ 拒跑，按 `../cc-code/references/dev-qa-loop.md` §九 出交人报告（下一步 `/cc-code:plan-feature`，补契约归 `architect`），⛔ 不自带命令。
6. 执行 `/cc-code:cc-code` 完成会话开启协议，锁定当前坐标。
7. **团队名单守卫（1.19.0）**：`bash "$CLAUDE_PLUGIN_ROOT/scripts/team-check.sh" role 设计负责人`；`ROLE=denied` → ⛔ 拒跑，原话告知主人找名单里的设计负责人；`open` / `ok` 放行（规则唯一出处 = `active/Agent.md` §四第 9 条）。

## ⭐ 开工定位（第一动作，先读 status）

```
 ① 读 status.md「下一步」+ status.md「风格：」（design.md §0 只在 status 缺失时兜底）
      └─ 按「风格：」分流：
           ├─ 已锁                     → ⛔ 报「风格已落地，无事可做」，结束
           │                               （design.md §0 仍 = 改版待实现 属 uiux 尚未补写的滞后，以 status 为准）
           ├─ 未锁 / 未锁（冷启动豁免） → ⛔ 拒跑：「风格还没定，请先走 /cc-code:plan-uiux」
           ├─ 无前端                   → ⛔ 拒跑：本命令不适用
           ├─ 已定未实现               → 继续核对 design.md §0（下一段）
           └─ status 缺失              → 按 design.md §0 兜底：草稿 → 拒跑（plan-uiux）；
                                          已锁定 → 报「风格已落地，无事可做」；不适用（无前端）→ 拒跑
      design.md §0 核对（status = 已定未实现 时必须）：
           ├─ = 改版待实现     → 通过
           ├─ = 草稿           → ⛔ 拒跑：「风格还没定，请先走 /cc-code:plan-uiux」
           ├─ = 已锁定         → ⛔ 报「风格已实现，无事可做」，结束（与 status 不一致，主控核对）
           └─ = 不适用（无前端）→ ⛔ 拒跑：本命令不适用
      另：下一步指向 F-n / B-n → ⛔ 拒跑：走 /cc-code:agent-feature 或 /cc-code:agent-debug
 ② 取范围：design.md §0「本次改版范围」= 受影响页面清单 + 改动面
      ⛔ 不自行扩范围；范围外的页面不动
```

## 生命周期总览

```
启动校准 → 开工定位 → ①Dev 一次完整实现（重生成主题 + 调长相/布局）→ 校准 → 结算
```

> 有泳道时按下方「调度」表并发；细则唯一出处 = `../cc-code/references/parallel-lanes.md`，本节不复述。

## 调度（开工前，主控照抄脚本输出，⛔ 不自己推理）

```
 读 status.md「任务进度」取已完成任务号
    → 跑 tasks-plan.sh plan 改版 --done <已完成任务号>
    → 按 STATE / PARALLEL 分支（照抄输出）
```

| 输出 | 动作 |
| :--- | :--- |
| `ok` + `ALLDONE=yes` | 本次改版任务已全部完成 → 跳过 |
| `ok` + `PARALLEL=yes` | 按 `LAYER` 逐层调 Workflow（`$CLAUDE_PLUGIN_ROOT/skills/cc-code/references/lanes.workflow.js`，一次调用一层）；层间做栅栏归属核对并更新 `status.md`「任务进度」；Workflow 不可用 → 回退同层单条消息并发派多个 Agent（任务单与口径完全相同） |
| `ok` + `PARALLEL=no` | 按 `LAYER` 顺序，每条 `todo` 泳道各派一次 dev，串行（泳道模式任务单；只剩一条 `todo` 就派一次） |
| `none`（含 `tasks.md` 没有改版行） | 单线程派 dev，开工前报一行「本次改版单线程（无泳道）」 |
| `invalid` | **响亮降级**：单线程跑完，交人报告第一行写明「本次未并发：\<ERROR 的人话\>；修表走 /cc-code:plan-feature」，并在 `status.md` 卡点写一行；⛔ 不修表、⛔ 不静默 |

> 改版泳道行的补写见 `active/tasks.md` §二（主控开工前派 architect 就地补写；`tasks.md` 无改版行 = 默认单线程，⛔ 执行器不自行拆泳道）。栅栏归属核对、Workflow 编排与回退细则唯一出处 = `../cc-code/references/parallel-lanes.md`。

## 阶段执行规范

### ① Dev 段（agent: dev）

| 项 | 内容 |
| --- | --- |
| 范围 | `design.md` 全文件（视觉唯一依据）；`project.md` §一.1（家族 / 主题入口 / 图标库）与 §六（视觉门命令 / 视口 / 亮暗）；`ux.md` 只读本次改版范围内的页章（仅在 `design.md` 要求调整布局时）；派单另列 `.cc-code/references/INDEX.md`（经验索引，命中主题才打开；规则见 `Agent.md` §四第 7 条） |
| 做 | ① 按 `design.md` **重新生成各端主题文件**（生成物，⛔ 禁手改）② 按 `design.md` 调组件长相与页面布局（栅格 / 间距 / 构图 / 图标图像 / 动效按已锁数值）③ 只改本次改版范围；⛔ 不新造数值、不引第二家族 / 第二图标库、不在主题入口外写色值字面量 |
| 挂起 | 碰到跨页流转 / 五态 / testid / 接口契约 / 数据契约 / 需要新增页面 → 挂起该部分及依赖它的部分，不动，在报告「挂起」里用业务语言写（技术细节另列），其余照做；`design.md` 自相矛盾或与 `ux.md` 布局相抵 → 同样挂起（规格归 uiux）。主控按 `../cc-code/references/dev-qa-loop.md` §九 记进挂起清单，⛔ 运行中不问主人 |
| 输出 | 主题再生成清单 + 改动页清单 + 完成报告（「完成任务号」+ 「采纳经验」一行，格式见 `Agent.md` §四第 7 条） |
| ✅ 完成后 | 执行 `/cc-code:cc-code` 校准（静默） |

## 改动边界（可改 / 不可改）

| 可改（按 `design.md` 已定值） | 不可改（碰即挂起，§九） |
| :--- | :--- |
| 各端主题文件（重新生成） | 跨页流转 / 路由结构 |
| 组件长相（§八 的覆盖值） | 该页交互五态判定项（`ux.md` 该页 <页章号>.3 五态矩阵） |
| 页面布局与构图（栅格 / 间距 / 断点表现 / 构图族） | 该页可交互元素与 testid（`ux.md` 该页 <页章号>.4 元素清单） |
| 图标与图像处理、动效时长与曲线 | 接口契约 / 数据契约 |
| 组件陈列页的状态呈现 | 新增页面（归 `plan-feature`） |
| — | 需求断言（`prd.md` §1.5）与设计数值本身（归 `plan-uiux`） |

> 需要动「不可改」列 → 挂起该部分，其余照做；结尾交人报告的下一步把它转给对应写者（uiux / pm / architect，经 `plan-feature` / `plan-uiux`），改完再回本命令；⛔ 边做边改。

## 视觉结算（dev 完成即结束）

```
 Dev 一次完整实现完成
    │
    ▼
 ① 主控追加 backup/milestone-log.md 一行
    ▼
 ② 主控更新 status.md：「风格：」已定未实现 → 已锁；下一步清空本改版指向
      「任务进度」写「无」（本次改版任务全部交付）
      「开发」行写成「完成 · 改版 · <日期>」（「检测」行不动——由脚本 verify
      与 /cc-code:check-fix 决定，代码一变自然过期）
      ⛔ 本命令不改 design.md §0（uiux 唯一写者，且 uiux 不出场）
      主控在下一步留一句「design.md §0 待 uiux 下次出场补写已锁定」，补写前执行器以 status.md 为准
    ▼
 ③ 后台派 curator（阶段完成即派；规则见 active/Agent.md §四第 7 条、§五）
    ▼
 ④ 报告：按 dev-qa-loop.md §九 四段出（结果 = 改了什么、看哪张截图；待你补答 = 挂起清单；当前分支 + 建议，1.19.0 起；
      下一步命令 + 完整 prompt，下一步含交付前人手动 /cc-code:check-fix），下一步同步写进 status.md
```

## 编排器行为准则

- **你是编排器**：派 `dev`，不替角色思考；⛔ 不派 uiux、不代写任何文件。
- **只认一态**：开工定位以 `status.md`「风格：」为准——`已锁` 报「风格已落地，无事可做」结束，不是「已定未实现」就拒跑并指路对应命令；⛔ 不用「顺手改改」开工。
- **不扩范围**：只改 `design.md` §0 登记的本次改版范围；发现范围写错 / 与其他需求冲突 → 挂起该部分（§九，下一步 `plan-uiux`）。
- **功能与长相都改 → 拆两次**：先本命令，再 `agent-feature`；⛔ 混在一次里跑。
- **运行中零提问**：dev 不能问用户，主控运行中也不问；要人的事一律按 `../cc-code/references/dev-qa-loop.md` §九 挂起、结尾一次交人。
- **每次切段前必须 `/cc-code:cc-code` 校准**，禁止凭记忆推进；校准静默。
- 进度以 `status.md` 为准；不向用户报告归档细节。
