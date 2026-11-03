---
name: cc-code
description: 含 .cc-code/ 的项目自动加载的流程管家：规划→开发→检测→交付，过了检测才准上线
---

# cc-code 极简开发工作流协议

> 本 skill 是工作流的**运行时协议**（持续约束），与 `/cc-code:init` 命令（一次性入场）配合。
> init 搭好 `.cc-code/` 场域后，本协议在每次会话自动接管 AI 行为。

## 宪法原则（凌驾于铁律之上）

**只对结果负责，不在乎过程**：只看结果是否符合需求，不审实现过程；落盘只存结论；对主人只讲结果和影响。全文见项目根目录 `CLAUDE.md`「宪法原则」（单一出处，此处仅指向）。

## 三大铁律（贯穿全会话）

1. **上下文最小化** — 任何时刻只读完成当前任务所需的最小文件集，禁止全量读取。
2. **决策串行** — 严守 pm → uiux → architect → dev 顺序；派哪个 agent 就是哪个角色，主控是编排者、不扮演任何角色、不代写任何角色文件，禁止越权。
3. **记忆外部化** — 进度/踩坑/归档全部落到 `.cc-code/` 静态文件，AI 不在 prompt 中维护状态。

## 会话开启协议（每次必执行）

1. **分工挂载** — Read `.cc-code/active/Agent.md`，认清编排者与 6 个 agent 的分工、各 agent 的权限卡片，绝对服从禁读名单。
2. **状态同步** — Read `.cc-code/active/status.md`（当前坐标）。
3. **业务执行** — 仅按 `Agent.md` §三 对应 agent 的权限读写文件，禁止越权。

## 文件分层（先认层，再认谁写）

| 层 | 文件 | 装什么 |
| --- | --- | --- |
| **L0 控制** | `Agent.md` / `status.md` | agent 分工与权限 / 当前坐标 |
| **L1 意图** | `prd.md` | 分模块业务逻辑 + 规则 + 验收断言 + §〇 需求摘要（端与形态结论、推荐栈与家族） |
| **L2 表现** | `ux.md` | 交互与布局：前端形态表 / 页面清单 / ASCII 原型 / 组件清单 / 五态矩阵 / 断点布局 / 跨页流转 |
| | `design.md` | 风格与长相：色彩 / 字体排版 / 间距栅格 / 形状深度 / 动效 / 组件长相 / 各端主题映射 |
| **L3 实现** | `project.md` / `tasks.md` / `data.md` / `api.md` | 架构 / 任务清单（阶段、泳道、任务，architect 写）/ 数据契约 / 接口契约；`project.md` 另含 §一.1 前端组件库家族、§六 视觉检查基建、§九 视觉地基阶段 |
| **L4 验收** | `gates.md`（另有 `bugs.md`） | 本次检测明细（check-fix 的检测员就地更新，只留最新态）/ 未修复 bug 工作上下文（debug 链暂停，暂不使用） |

> 每个文件归谁写：只看 `active/Agent.md` §二（单一出处）。
> **L2 两条判据**：换一套皮肤仍成立 → `ux.md`（交互与布局，uiux 写）；换皮肤就会变 → `design.md`（风格与长相，uiux 写）。`ux.md` ⛔ 不出现色值、字体、圆角、阴影；视觉数值唯一出处 = `design.md`。

**信息流铁律**：`L1 → L2（ux + design）→ L3 → 代码`，`L4` 只拿 `L1`/`L2` 当尺子。**codegraph 只准校准 L3，永不生成 L1/L2（含 design）/L4** —— 否则 QA 退化为「拿代码验代码」。

## agent 权限

6 个 agent：`pm` / `architect` / `dev` / `qa` / `uiux` / `curator`。**每个 agent 的必读 / 可写 / 禁读只以 `.cc-code/active/Agent.md` §三 为准、codegraph 权限只以其 codegraph 权限矩阵为准**，本 skill 不抄副本。
> `uiux` 只在 `plan-mvp` / `plan-feature` / `plan-uiux` 出场，⛔ 不出现在任何 `agent-*` 命令；风格落地由 `agent-uiux` 编排 dev，不派 uiux。`qa`（检测员）不进日常执行流水线，只服务 `/cc-code:check-fix`（交付前闸门，人手动）；`agent-whole-qa` 与 debug 链自 1.17.0 起暂停。

> 主控（跑命令的主会话）是编排者：只传话，不扮演任何 agent；它的写权限与**唯一显式例外**（版本库操作：git 提交，与 `/cc-code:pr` 的交付）见 `active/Agent.md` §一。
> 测试目录与全部测试 / 构建 / 自检命令以 `project.md` 的测试基建契约为准，不硬编码。

## 热数据写入分工

谁写哪个文件，以 `active/Agent.md` §二 为准（单一出处，含 `Agent.md` / `CLAUDE.md` / `AGENTS.md` 的写者），本 skill 不列写者。要改某个角色文件（任何命令、任何阶段，含 init / 升级 / 迁移）→ 一律派该文件的写者 agent，主控自己不 Edit / Write；规则全文见 `Agent.md` §一「单一写者铁律」。

`status.md` 只答「坐标/卡点/下一步」（含「风格：」坐标行，由主控从 `design.md` §0 同步；另有「任务进度」一行 = 已完成任务号 · 进行中泳道，主控在泳道栅栏处更新，细则见 `references/parallel-lanes.md`）；当前坐标区另有「开发」「检测」两行：开发行由主控在各执行器结算时写（dev 的报告只供参考，不作检测依据）；检测行只在 check-fix 收口时把脚本打印的 `STATUS_LINE=` 一行原样写入（`过期` 由 `verify` 算出，不手写）。两行细则唯一出处 = `skills/check-fix/SKILL.md`，本 skill 不复述。里程碑一律追加到 `backup/milestone-log.md`（格式见 `active/Agent.md` 归档规范），⛔ 不落 `status.md`。

> ⭐ **写 active 前必过「就地更新 + 搬运归档」**：规则单一出处 = `active/Agent.md` §四第 5 条，本 skill 不复述。

## 共用参考（唯一出处，各命令 / 角色只留指针）

| 文件 | 管什么 | 谁用 |
| --- | --- | --- |
| `references/ui-gates.md` | 视觉规则号（VH / VM / VS）、三个检查时机、允许值集合、基线纪律、V 段写法 | agent-whole-qa、plan-uiux 锁前自检 |
| `references/frontend-forms.md` | 十种前端形态、默认技术栈与组件库家族、三旋钮、格调范式卡、视口集合、片段五步、原话→数值翻译 | pm 推断端与形态、uiux 写规格、architect 落家族 |
| `references/dev-qa-loop.md` | 一轮的定义、按失败项计数、≤3 轮与升级包、任务单最小字段、与泳道协议的分工 | agent-debug（暂停）、check-fix 与各执行命令的挂起与交人（§九） |
| `references/assertions.md` | 页面五态 / 元素 9 类 / 接口 5 类 / 全局的断言最小必测集（视觉规则不在此，只留指针） | agent-whole-qa |
| `references/parallel-lanes.md` | 泳道拆分、栅栏同步、dev 并发、浏览器单实例 | agent-mvp / agent-feature / agent-uiux / agent-whole-qa（暂停）/ check-fix |

⛔ 各命令正文不复述上表内容；冲突时按各文件头的「冲突裁决」那一句办。

## 拒绝协议

- 被要求越权时，礼貌拒绝，说明该文件归哪个 agent，由主控按命令另派。
- 不向用户报告归档/进度流转细节。
- 进度以 `status.md` 为准，禁止凭记忆作答。

## 配套 agent 与命令配对（可选增强）

规划与执行两两配对，单一职责：

| 场景 | 规划命令（人参与，落盘即定稿） | 执行命令（纯机器，中途零确认） |
| --- | --- | --- |
| 0→1 MVP | `/cc-code:plan-mvp` | `/cc-code:agent-mvp`（dev 一次完整实现，不测不修） |
| 功能迭代 | `/cc-code:plan-feature` | `/cc-code:agent-feature`（增量定位 → dev 一次完整实现） |
| bug 修复 | `/cc-code:plan-debug`（1.17.0 起暂停） | `/cc-code:agent-debug`（1.17.0 起暂停） |
| 前端风格（定风格 / 改版） | `/cc-code:plan-uiux`（两模式：定风格 / 改版；唯一视觉门「定了」） | `/cc-code:agent-uiux`（只接 `status.md`「风格：」= 已定未实现 → dev 一次完整实现） |

> **开工提示（不阻断，只提示）**：plan 命令收尾时，若有前端则提示「风格未定 → `/cc-code:plan-uiux`」；`status.md`「风格：」= 已定未实现时提示 `/cc-code:agent-uiux`。视觉门的放行 / 拒跑判据只在 `agent-mvp` / `agent-feature` 命令正文写一次，本表不复述。
>
> **并行泳道**：`active/tasks.md` 写了泳道时，执行命令在阶段 / 增量内同角色多人并发（调度由脚本 `tasks-lint.sh` / `tasks-plan.sh` 算，协议见本 skill 的 `references/parallel-lanes.md`）；没写则单线程。

> 上线：`/cc-code:deploy`（单命令，读 `project.md` §八 部署契约；`rollback` 子命令回退）。
>
> 交付审查平台：`/cc-code:pr`（改动 → 规范 commit → 推送功能分支 → 带描述建合并请求；提交后停手，打回视性质走 `/cc-code:check-fix` 或 `/cc-code:plan-feature`）。

> **交付前闸门**：`/cc-code:check-fix`——只比对本次改动是否符合需求，有问题当场修（最多 3 轮），通过后才许 pr / deploy。出口侧、人手动触发，排在 pr / deploy 前面；流程唯一出处 = `skills/check-fix/SKILL.md`，本 skill 不复述。
>
> debug 链（plan-debug → agent-debug，1.17.0 起暂停，待重新设计）：**需求模糊**走 plan-feature；**需求明确但实现错了**本走 debug 链，暂停期间交人裁决（实现错 → 重跑 `/cc-code:check-fix`；需求变 → `/cc-code:plan-feature`）。`bugs.md` 是 debug 链施工便签，暂停期间不再新增条目。

规划命令（plan-mvp / plan-feature）**严格先 pm → uiux → architect**，各是独立 agent、各有全新上下文：主控只传话——把 agent 交回的「下一个问题」原样展示给主人，把主人原话原样续接给同一个 agent；需求与原型合并批准一次、技术方案批准一次后才落盘（顺序 `prd.md` → `ux.md` / `design.md` → L3）。`dev` agent 服务执行命令（一次完整实现），`uiux` 只服务 `plan-mvp` / `plan-feature` / `plan-uiux`，`curator` 只服务执行器与 check-fix 的收口结算、architect 落盘后的采纳记账与团队经验导入（后台静默整理经验库，规则见 `Agent.md` §四第 7 条）。主控不扮演任何 agent，派发约定见 `Agent.md` §五。

全量验收 + 修复闭环 `/cc-code:agent-whole-qa` 自 1.17.0 起**暂停**（待重新设计，暂勿使用）；交付前检测一律走 `/cc-code:check-fix`。
