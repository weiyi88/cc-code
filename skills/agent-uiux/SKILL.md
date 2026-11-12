---
name: agent-uiux
description: 把已定的新风格落到代码里：重新生成主题、调长相与布局，dev 一次完整实现
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, TaskCreate, TaskUpdate, TaskList, mcp__codegraph__codegraph_explore
---

# agent-uiux — 「风格已定未实现」落地执行器

> **纯执行器**：只执行已批准的改版（`active/global/status.md`「风格：」= `已定未实现`，且 `active/global/design.md` 第0章 = 改版待实现），**不定风格、不规划**。判据以 `active/global/status.md` 为准（`active/global/design.md` 第0章 只在 status 缺失时兜底）。风格由 `/cc-code:plan-uiux`（模式二 改版）经主人「定了」落盘，本命令只把它落进代码。
> **主控是编排者，不扮演任何角色**：派哪个 agent 就是哪个角色，角色权限唯一出处 = `active/Agent.md` 第三章；主控的写权限见 `active/Agent.md` 第一章，⛔ 不写 L1~L3 文件。
> **运行中零提问**：碰「不可改」的部分挂起，其余模块照跑，结尾一次交人（唯一出处 = `../cc-code/references/handoff.md` 第九章）。
> **⛔ 本命令不派 uiux**：uiux 只在 `plan-mvp` / `plan-feature` / `plan-uiux` 出场；本命令的执行角色只有 `dev`（改实现，一次完整实现）。
> **单一出处**：形态、栈、家族与三旋钮 = `../cc-code/references/frontend-forms.md`；依赖驱动模块 = `../cc-code/references/modules.md`。

## 与 plan-uiux / agent-feature 的分工（两两配对）

```
 plan-uiux 模式二（人参与）                     agent-uiux（本命令，纯机器）
 目标 design.md → 样板板                         读已定稿的 design.md
 「定了」→ design.md = 改版待实现 + status         Dev 重生成主题 → 调长相与布局 → 结算
 → 交回并指路 agent-uiux                ──►
```

> 与 agent-feature 的分界：feature 是「按新需求加功能 / 加页面」（需求变了）；本命令是「需求不变、长相与布局按新风格变」（视觉变了）。功能与长相都改 → 拆两次，先本命令后 `agent-feature`。

## 前置检查（启动时一次性，七项）

1. 确认项目根存在 `.cc-code/`（否则提示先 `/cc-code:init`）。
2. 确认角色可用：`dev`（⛔ 不派 uiux）。
3. **开工定位（⭐第一动作，见下节）**——定位失败即拒跑，后续检查全免。
4. **设计规格**：**先读 `active/global/status.md`「风格：」并以它为准**——`已锁` → ⛔ 报「风格已落地，无事可做」并结束（`active/global/design.md` 第0章 待 uiux 下次出场补写，以 status 为准）；`未锁 / 未锁（冷启动豁免）` → ⛔ 拒跑（未定 → `plan-uiux`）；`无前端` → ⛔ 拒跑，本命令不适用；`已定未实现` → 继续核对 `active/global/design.md` 第0章 = `改版待实现` 且「本次改版范围」写清受影响页面与改动面，不符 → ⛔ 拒跑（未规划 → `plan-feature`；缺陷 → `plan-debug`）。status 缺失时才回退按 `active/global/design.md` 第0章 判。
5. **家族与主题**：`active/global/project.md` 第一章第1节 有家族 / 各端组件库 / 主题入口 / 图标库 / 片段白名单。缺任一 → ⛔ 拒跑，按 `../cc-code/references/handoff.md` 第九章 出交人报告（下一步 `/cc-code:plan-feature`，补契约归 `architect`），⛔ 不自带命令。
6. 执行 `/cc-code:cc-code` 完成会话开启协议，锁定当前坐标。
7. **团队名单守卫（1.19.0）**：`bash "$CLAUDE_PLUGIN_ROOT/scripts/team-check.sh" role 设计负责人`；`ROLE=denied` → ⛔ 拒跑，原话告知主人找名单里的设计负责人；`open` / `ok` 放行（规则唯一出处 = `active/Agent.md` 第四章第 9 条）。

## ⭐ 开工定位（第一动作，先读 status）

```
 ① 读 status.md「下一步」+ status.md「风格：」（design.md 第0章 只在 status 缺失时兜底）
      └─ 按「风格：」分流：
           ├─ 已锁                     → ⛔ 报「风格已落地，无事可做」，结束
           │                               （design.md 第0章 仍 = 改版待实现 属 uiux 尚未补写的滞后，以 status 为准）
           ├─ 未锁 / 未锁（冷启动豁免） → ⛔ 拒跑：「风格还没定，请先走 /cc-code:plan-uiux」
           ├─ 无前端                   → ⛔ 拒跑：本命令不适用
           ├─ 已定未实现               → 继续核对 design.md 第0章（下一段）
           └─ status 缺失              → 按 design.md 第0章 兜底：草稿 → 拒跑（plan-uiux）；
                                          已锁定 → 报「风格已落地，无事可做」；不适用（无前端）→ 拒跑
      design.md 第0章 核对（status = 已定未实现 时必须）：
           ├─ = 改版待实现     → 通过
           ├─ = 草稿           → ⛔ 拒跑：「风格还没定，请先走 /cc-code:plan-uiux」
           ├─ = 已锁定         → ⛔ 报「风格已实现，无事可做」，结束（与 status 不一致，主控核对）
           └─ = 不适用（无前端）→ ⛔ 拒跑：本命令不适用
      另：下一步指向 F-n / B-n → ⛔ 拒跑：走 /cc-code:agent-feature 或 /cc-code:plan-debug
 ② 取范围：design.md 第0章「本次改版范围」= 受影响页面清单 + 改动面
      ⛔ 不自行扩范围；范围外的页面不动
```

## 生命周期总览

```
启动校准 → 开工定位 → 补改版任务行（tasks.md 无改版行时，主控派 architect 就地补写）
        → 取调度（tasks-plan.sh plan 改版：<范围> → 模块清单与依赖序照抄）
        → ①依赖驱动并发开发（modules.workflow.js 一次调用跑完整个改版；
          每模块完成：tasks-plan.sh done 落账 + git 归属核对 + 校准）
        → 结算
```

> 有模块时按下方「调度」表依赖驱动并发；细则唯一出处 = `../cc-code/references/modules.md`，本节不复述。

## 调度（开工前，主控照抄脚本输出，⛔ 不自己推理）

```
 补改版任务行（tasks.md 无改版行时）：主控派 architect 就地补写 tasks.md 改版任务行
   （功能列 = 改版：<范围>，模块划分对照 project.md「模块归属」表；补写后 architect 自己跑 tasks-lint.sh）
    → 跑 tasks-plan.sh plan 改版：<范围>
    （已完成状态由 tasks.md 状态列自带，脚本直接算，主控不读别的进度源）
    → 照抄输出分支
```

| 输出 | 动作 |
| :--- | :--- |
| 全部完成 | 本次改版任务已全部完成 → 跳过 |
| `ok` | 模块清单与依赖序照抄进 Workflow（`$CLAUDE_PLUGIN_ROOT/skills/cc-code/references/modules.workflow.js`），**一次调用跑完整个改版**；每模块完成跑 `tasks-plan.sh done <该模块任务号>` 落账 + git 归属核对；Workflow 不可用 → 唯一回退：单条消息并发派多个 Agent（任务单与口径完全相同，按同一依赖顺序与并发上限推进） |
| `none`（含 `global/tasks.md` 没有改版行且 architect 判定无需拆） | 单线程派 dev，开工前报一行「本次改版单线程（无模块）」 |
| `invalid` | **响亮降级**：单线程跑完，交人报告第一行写明「本次未并发：\<ERROR 的人话\>；修表走 /cc-code:plan-feature」，并在 `active/global/status.md` 卡点写一行；⛔ 不修表、⛔ 不静默 |

> ⛔ 执行器不自行拆模块：改版任务行的补写只经 architect（主控派，就地补写 `active/global/tasks.md`，模块与依赖对照 `active/global/project.md`「模块归属」表）；每模块完成时的落账、归属核对、Workflow 编排与回退细则唯一出处 = `../cc-code/references/modules.md`。

## 功能执行规范

### ① Dev 段（agent: dev）

| 项 | 内容 |
| --- | --- |
| 范围 | `active/global/design.md` 全文件（视觉唯一依据）；`active/global/project.md` 第一章第1节（家族 / 主题入口 / 图标库）与 第六章（驱动工具 / 视口 / 亮暗）；`active/pages/<页码>/ux.md` 只读本次改版范围内的页目录（仅在 `global/design.md` 要求调整布局时）；模块归属以 `active/global/project.md`「模块归属」表为准；派单另列 `.cc-code/references/INDEX.md`（经验索引，命中主题才打开；规则见 `Agent.md` 第四章第 7 条） |
| 做 | ① 按 `active/global/design.md` **重新生成各端主题文件**（生成物，⛔ 禁手改）② 按 `active/global/design.md` 调组件长相与页面布局（栅格 / 间距 / 构图 / 图标图像 / 动效按已锁数值）③ 只改本次改版范围；⛔ 不新造数值、不引第二家族 / 第二图标库、不在主题入口外写色值字面量 |
| 挂起 | 碰到跨页流转 / 五态 / testid / 接口契约 / 数据契约 / 需要新增页面 → 挂起该部分及依赖它的部分，不动，在报告「挂起」里用业务语言写（技术细节另列），其余照做；`global/design.md` 自相矛盾或与页面 `ux.md` 布局相抵 → 同样挂起（规格归 uiux）。主控按 `../cc-code/references/handoff.md` 第九章 记进挂起清单，⛔ 运行中不问主人 |
| 输出 | 主题再生成清单 + 改动页清单 + 完成报告（「完成任务号」+ 「采纳经验」一行，格式见 `Agent.md` 第四章第 7 条） |
| ✅ 每模块完成后 | 主控跑 `tasks-plan.sh done <该模块任务号>` + git 归属核对，再执行 `/cc-code:cc-code` 校准（静默） |

## 改动边界（可改 / 不可改）

| 可改（按 `global/design.md` 已定值） | 不可改（碰即挂起，第九章） |
| :--- | :--- |
| 各端主题文件（重新生成） | 跨页流转 / 路由结构 |
| 组件长相（第八章 的覆盖值） | 该页交互五态判定项（`pages/<页码>/ux.md` 该页 <页章号>.3 五态矩阵） |
| 页面布局与构图（栅格 / 间距 / 断点表现 / 构图族） | 该页可交互元素与 testid（`pages/<页码>/ux.md` 该页 <页章号>.4 元素清单） |
| 图标与图像处理、动效时长与曲线 | 接口契约 / 数据契约 |
| 组件陈列页的状态呈现 | 新增页面（归 `plan-feature`） |
| — | 需求断言（各模块 `prd.md` 断言表）与设计数值本身（归 `plan-uiux`） |

> 需要动「不可改」列 → 挂起该部分，其余照做；结尾交人报告的下一步把它转给对应写者（uiux / pm / architect，经 `plan-feature` / `plan-uiux`），改完再回本命令；⛔ 边做边改。

## 视觉结算（全部模块完成或挂起即结束）

```
 依赖驱动并发开发完成（在飞空、队列空）
    │
    ▼
 ① 主控跑统一归属核对（全部 git 改动 vs 全部模块「只准写」），
    追加 backup/milestone-log.md 一行
    ▼
 ② 主控更新 status.md：「风格：」已定未实现 → 已锁；下一步清空本改版指向
      「开发」行写成「完成 · 改版 · <日期>」（「检测」行不动——由脚本 verify
      与 /cc-code:check-fix 决定，代码一变自然过期；任务进度无 status 行，
      进度唯一出处 = active/global/tasks.md 状态列）
      ⛔ 本命令不改 design.md 第0章（uiux 唯一写者，且 uiux 不出场）
      主控在下一步留一句「design.md 第0章 待 uiux 下次出场补写已锁定」，补写前执行器以 status.md 为准
    ▼
 ③ 后台派 curator（功能完成即派；规则见 active/Agent.md 第四章第 7 条、第五章）
    ▼
 ④ 报告：按 handoff.md 第九章 四段出（结果 = 改了什么、看哪张截图；待你补答 = 挂起清单；当前分支 + 建议，1.19.0 起；
      下一步命令 + 完整 prompt，下一步含交付前人手动 /cc-code:check-fix），下一步同步写进 status.md
```

## 编排器行为准则

- **你是编排器**：派 `dev`，不替角色思考；⛔ 不派 uiux、不代写任何文件。
- **只认一态**：开工定位以 `status.md`「风格：」为准——`已锁` 报「风格已落地，无事可做」结束，不是「已定未实现」就拒跑并指路对应命令；⛔ 不用「顺手改改」开工。
- **不扩范围**：只改 `design.md` 第0章 登记的本次改版范围；发现范围写错 / 与其他需求冲突 → 挂起该部分（第九章，下一步 `plan-uiux`）。
- **碰「不可改」即停**：跨页流转 / 五态 / testid / 接口契约 / 数据契约 / 新增页面 → 挂起交人，其余照做；⛔ 边做边改。
- **功能与长相都改 → 拆两次**：先本命令，再 `agent-feature`；⛔ 混在一次里跑。
- **运行中零提问**：dev 不能问用户，主控运行中也不问；要人的事一律按 `../cc-code/references/handoff.md` 第九章 挂起、结尾一次交人。
- **每模块完成与结算前必须 `/cc-code:cc-code` 校准**，禁止凭记忆推进；校准静默。
- 进度以 `status.md` 为准；不向用户报告归档细节。
