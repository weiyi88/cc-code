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
2. **调度异步化** — 启动即并行创建 pm / uiux / architect；pm 先出模块清单，uiux 与 architect 按模块追，机器不因等主人而停。派哪个 agent 就是哪个角色，主控是编排者、不扮演任何角色、不代写任何角色文件，禁止越权。
3. **记忆外部化** — 进度/踩坑/归档全部落到 `.cc-code/` 静态文件，AI 不在 prompt 中维护状态。

## 会话开启协议（每次必执行）

1. **导航挂载** — `.cc-code/docs/INDEX.md` 存在时先读它，按当前角色与任务读取指定片段；不存在时只读 `.cc-code/active/Agent.md` 的主控职责、文件分层与当前角色卡，不默认通读全部协议。
2. **状态同步** — Read `.cc-code/active/global/status.md`（当前坐标）。
3. **业务执行** — 仅按 `Agent.md` 第三章 对应 agent 的权限读写文件，禁止越权；固定资料由上下文生成器机械提取，不为找规则全量读取。

## 文件分层（先认层，再认谁写）

| 层 | 文件 | 装什么 |
| --- | --- | --- |
| **L0 控制** | `Agent.md` / `global/status.md` | agent 分工与权限 / 当前坐标 |
| **L1 意图** | `global/prd.md` + `modules/<模块码>-<中文名>/prd.md` | 需求摘要 / 模块清单 / 全局规则 / 不做清单；模块业务逻辑 + 规则 + 断言 `A-<模块码>-<序>` |
| **L2 表现** | `pages/<页码>-<页面名>/ux.md` + `global/ux-flow.md` | 每页 ASCII 原型 / 组件清单 / 五态矩阵 / 断点 / 边界；形态表 / 页面清单 / 跨页流转 |
| | `global/design.md` | 风格与长相：色彩 / 字体排版 / 间距栅格 / 形状深度 / 动效 / 组件长相 / 各端主题映射 |
| **L3 实现** | `global/project.md` / `global/tasks.md` / `modules/<模块码>/contract.md` / `data.md` / `api.md` / `global/api.md` | 架构 / 任务清单（功能、模块、任务，architect 写，本机文件）/ 契约卡 / 数据契约 / 接口契约；`project.md` 另含 第一章第1节 前端组件库家族、第六章 视觉检查基建、「模块归属」表（模块码 ｜ 只准写 ｜ 依赖模块）、第九章 指针 |
| **L4 验收** | `global/gates.md`（另有 `global/bugs.md`） | 本次检测明细（check-fix 的检测员就地更新，只留最新态）/ 错误工单（检测员唯一写者，plan-debug 登记、check-fix 收口归档，常态为空） |

> 每个文件归谁写：只看 `active/Agent.md` 第二章（单一出处）。
> **L2 两条判据**：换一套皮肤仍成立 → `pages/<页码>/ux.md` + `global/ux-flow.md`（交互与布局，uiux 写）；换皮肤就会变 → `global/design.md`（风格与长相，uiux 写）。页面 `ux.md` ⛔ 不出现色值、字体、圆角、阴影；视觉数值唯一出处 = `global/design.md`。

**信息流铁律**：`L1 → L2（ux + design）→ L3 → 代码`，`L4` 只拿 `L1`/`L2` 当尺子。**codegraph 只准校准 L3，永不生成 L1/L2（含 design）/L4** —— 否则 QA 退化为「拿代码验代码」。

## agent 权限

6 个 agent：`pm` / `architect` / `dev` / `checker` / `uiux` / `curator`。**每个 agent 的必读 / 可写 / 禁读只以 `.cc-code/active/Agent.md` 第三章 为准、codegraph 权限只以其 codegraph 权限矩阵为准**，本 skill 不抄副本。
> `uiux` 只在 `plan-mvp` / `plan-feature` / `plan-uiux` 出场，⛔ 不出现在任何 `agent-*` 命令；风格落地由 `agent-uiux` 编排 dev，不派 uiux。`checker`（检测员）不进日常执行流水线，服务 `/cc-code:check-fix`（检测 / 汇总 / 复判）与 `/cc-code:plan-debug`（诊断模式，工单唯一写者）。

> 主控（跑命令的主会话）是编排者：只传话，不扮演任何 agent；它的写权限与**唯一显式例外**（版本库操作：git 提交，与 `/cc-code:pr` 的交付）见 `active/Agent.md` 第一章。
> 测试目录与全部测试 / 构建 / 自检命令以 `global/project.md` 的测试基建契约为准，不硬编码。

## 热数据写入分工

谁写哪个文件，以 `active/Agent.md` 第二章 为准（单一出处，含 `Agent.md` / `CLAUDE.md` / `AGENTS.md` 的写者），本 skill 不列写者。要改某个角色文件（任何命令、任何阶段，含 init / 升级 / 迁移）→ 一律派该文件的写者 agent，主控自己不 Edit / Write；规则全文见 `Agent.md` 第一章「单一写者铁律」。

`active/global/status.md` 只答「坐标/卡点/下一步」（含「风格：」坐标行，由主控从 `global/design.md` 第0章 同步；任务进度不在这里——进度就是 `active/global/tasks.md` 的「状态」列，由脚本在每模块完成时更新，细则见 `references/modules.md`）；当前坐标区另有「开发」「检测」两行：开发行由主控在各执行器结算时写（dev 的报告只供参考，不作检测依据）；检测行只在 check-fix 收口时把脚本打印的 `STATUS_LINE=` 一行原样写入（`过期` 由 `verify` 算出，不手写）。两行细则唯一出处 = `skills/check-fix/SKILL.md`，本 skill 不复述。里程碑一律追加到 `backup/milestone-log.md`（格式见 `active/Agent.md` 归档规范），⛔ 不落 `active/global/status.md`。

> ⭐ **写 active 前必过「就地更新 + 搬运归档」**：规则单一出处 = `active/Agent.md` 第四章第 5 条，本 skill 不复述。

## 共用参考（唯一出处，各命令 / 角色只留指针）

| 文件 | 管什么 | 谁用 |
| --- | --- | --- |
| `references/ui-gates.md` | 视觉规则号（VH / VM / VS）、检查时机、允许值集合、测量口径 | plan-uiux 锁前自检（视觉检测层暂停，1.21.0 随 agent-whole-qa 删除收口） |
| `references/frontend-forms.md` | 十种前端形态、默认技术栈与组件库家族、三旋钮、格调范式卡、视口集合、片段五步、原话→数值翻译 | pm 推断端与形态、uiux 写规格、architect 落家族 |
| `references/handoff.md` | 挂起与交人报告（运行中零提问）；旧回环协议已删 | 全部执行命令、check-fix、plan-debug |
| `references/assertions.md` | 页面五态 / 元素 9 类 / 接口 5 类 / 全局的断言最小必测集（视觉规则不在此，只留指针） | 检测员（check-fix 检测、plan-debug 定位与半径） |
| `references/modules.md` | 模块拆分、依赖驱动并发（公共先行、前置就绪即开工）、归属核对、浏览器单实例 | agent-mvp / agent-feature / agent-uiux / check-fix |

⛔ 各命令正文不复述上表内容；冲突时按各文件头的「冲突裁决」那一句办。

## 拒绝协议

- 被要求越权时，礼貌拒绝，说明该文件归哪个 agent，由主控按命令另派。
- 不向用户报告归档/进度流转细节。
- 进度以 `active/global/status.md` 为准，禁止凭记忆作答。

## 配套 agent 与命令配对（可选增强）

规划与执行两两配对，单一职责：

| 场景 | 规划命令（人参与，落盘即定稿） | 执行命令（纯机器，中途零确认） |
| --- | --- | --- |
| 0→1 MVP | `/cc-code:plan-mvp` | `/cc-code:agent-mvp`（dev 一次完整实现，不测不修） |
| 功能迭代 | `/cc-code:plan-feature` | `/cc-code:agent-feature`（增量定位 → dev 一次完整实现） |
| 出错误 | `/cc-code:plan-debug`（访谈 → 逻辑点 → 半径 → 一屏结论） | 自动接 `/cc-code:check-fix`（修复回环） |
| 前端风格（定风格 / 改版） | `/cc-code:plan-uiux`（两模式：定风格 / 改版；唯一视觉门「定了」） | `/cc-code:agent-uiux`（只接 `active/global/status.md`「风格：」= 已定未实现 → dev 一次完整实现） |

> **开工分流（不阻断）**：plan 命令收尾时，若有前端则由主控直接调用 `/cc-code:plan-uiux`；`active/global/status.md`「风格：」= 已定未实现时由主控直接调用 `/cc-code:agent-uiux`。视觉门的放行 / 拒跑判据只在 `agent-mvp` / `agent-feature` 命令正文写一次，本表不复述。
>
> **并行模块**：`active/global/tasks.md` 写了任务行时，执行命令按模块依赖驱动并发——「公共」先行，每个模块前置一完成即开工（在飞 ≤ 并发上限，缺省 3；调度由脚本 `tasks-lint.sh` / `tasks-plan.sh` 算，主控照抄，协议见本 skill 的 `references/modules.md`）；没写则单模块串行。

> 上线：`/cc-code:deploy`（单命令，读 `active/global/project.md` 第八章 部署契约；`rollback` 子命令回退）。
>
> 交付审查平台：`/cc-code:pr`（改动 → 规范 commit → 推送功能分支 → 带描述建合并请求；提交后停手，打回视性质走 `/cc-code:check-fix` 或 `/cc-code:plan-feature`）。

> **交付前闸门**：`/cc-code:check-fix`——只比对本次改动是否符合需求，有问题当场修（最多 3 轮），通过后才许 pr / deploy。出口侧、人手动触发，排在 pr / deploy 前面；流程唯一出处 = `skills/check-fix/SKILL.md`，本 skill 不复述。
>
> debug 链（1.21.0 重设计）：**需求模糊**走 plan-feature；**出错误**走 plan-debug——访谈（三要素）→ 定位逻辑点 → 一条影响面查询算半径 → 一屏结论（错误 / 原因 / 方案 / 效果 / 怎么验）→ 自动调起 check-fix 修好；报案即事实，访谈之后零交互；工单 `bugs.md` 由检测员唯一写，修完搬 retired。唯一转出口：要新页面 / 新模块 / 新接口 = 新功能 → plan-feature。

规划命令（plan-mvp / plan-feature）启动时**同一条消息并发创建 pm / uiux / architect 三个持久 agent**，只创建这一次，后续一律 SendMessage 续接原 agent。pm 先交模块清单，uiux 与 architect 按模块并行追；各角色把一个模块敲定就经 `spec-write.mjs`（内容只走标准输入、不留草稿）写入，顺序 `prd.md`（pm）→ `ux.md` / `design.md`（uiux）→ L3（architect），下游只读上游刚写入的**模块小节**。**没有批准关卡、不进规划模式**：未答的问题进队列，机器按默认继续，主人回答后就地改写。`dev` agent 服务执行命令（一次完整实现），`uiux` 只服务 `plan-mvp` / `plan-feature` / `plan-uiux`，`curator` 只服务执行器与 check-fix 的收口结算、architect 写入后的采纳记账与团队经验导入（后台静默整理经验库，规则见 `Agent.md` 第四章第 7 条）。主控不扮演任何 agent，派发约定见 `Agent.md` 第五章。

全量验收 `/cc-code:agent-whole-qa` 与旧执行器 `/cc-code:agent-debug` 已于 1.21.0 **删除**；交付前检测一律走 `/cc-code:check-fix`。
