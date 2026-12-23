# 三条链路 · The three chains

## 中文

### 一张图看懂三条链路

三条主链路共享同一套地基：一次确认、内部标准核定、状态机、钩子、断言尺子、全任务失败账本、检测脚本库、只读事实索引与派发去重。

```text
                       共同地基：一次确认 · 内部核定标准 · 状态机 · 钩子 · 断言尺子 · 失败账本 · 检测脚本库
 ┌───────────────────────────────────────────────────────────────────────────┐
 │  链路一  新项目        规划入口（新项目）→ 执行入口（全模块）→ 验收      │
 │  链路二  功能 / 视觉   规划入口（功能）  → 执行入口（功能或界面）→ 验收  │
 │  链路三  修错          规划入口（修错）  → 检测修复入口（直接）→ 验收    │
 └───────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
                         全部通过 → 最终报告（PR 前停下）
                                    │
                                    ▼
                         开发者另行确认：PR → 部署
```

三条链路的分岔只在「规划做什么」和「执行派谁」，**一次需求确认、内部核定标准、先测后写、门禁、独立验收与失败账本共用**。

### 每条链路共有的顺序

```text
 规划（只读）：访谈 → 切分 → 纯业务逻辑 ASCII / 原型 ASCII / 修改范围内容表 → 需求稿 → 自检
   │  三要素：纯业务逻辑 ASCII、原型 ASCII、修改范围内容表；纯视觉改动也必须给受影响页面原型或改前/改后示意
   ▼
 唯一一次人工确认：业务需求
   │  计划模式：确认一次
   │  普通对话：在当前会话中单独确认同一份需求稿
   │  这次确认即授权批准范围内自动开发与验收
   ▼
 内部标准核定：同次提交中，Agent 借助脚本从冻结稿生成、重算并核定完整检测标准
   │  保存完整检测标准，可只读查看
   │  中断后仅恢复新版已授权且无漂移的任务
   │  核定通过才写需求存档与参数并自动接续
   │  3.0.0 仅冻结、未授权执行的旧待批任务不能自动升级，须重新规划并按新规则确认一次
   ▼
 启动工作流：检测员按核定标准先制定正式测试与适用视觉方案
   │  前端方案核对静态路由与每页 390×844、1440×900 两视口
   ▼
 工作流内部静态预检（不运行测试、不启动应用）
   │  受管任务先预检再开发；预检凭证绑定任务号
   │  不通过 → 撤销开发资格，停止交人；已冻结视觉方案保留摘要防替换，不删除全部凭证
   ▼
 派发前校验与独占领取（同一任务只允许一个会话；其他会话重复派发被拒绝）
   │
   ▼
 开发或修复（只改批准范围内的业务代码）
   │
   ▼
 门禁（安装 → 登记与覆盖 → 空环境反证 → 零注释 → 构建 → 启动 → 跑脚本 → 先红后绿）
   │  失败 → 计入任务失败账本 → 最多 2 次修复 → 第 3 次失败停止交人
   ▼
 独立验收与收尾（前端在功能通过后真实浏览器实测并逐图审阅）→ 交付前复核（复校图片）→ 报告 → 待 PR
   │  交付前复核：检测符合时核对当前任务与实测证据，不一致判过期
```

### 链路一：新项目（MVP）

**什么时候用**：从零开始，或项目还没有 cc-code 需求文件。

```text
 新项目规划入口
   │
   ▼
 规划（只读，规划模式完成）
   │  访谈：一次问全，能推断的不问
   │  推断：端与形态 / 技术栈 / 组件库 / 视觉方向
   │  切分：模块表 → 功能点 → 断言
   │  页面：原型 ASCII + 元素测试标识；接口表；视觉数值
   │  写需求稿 → 自检（格式、依赖成环、每功能点有断言、页面有原型）
   ▼
 唯一一次人工确认（看纯业务逻辑 ASCII / 原型 ASCII / 修改范围内容表 / 待确认项）
   │  规划模式确认一次，或在当前对话中单独确认同一份需求稿
   ▼
 内部标准核定：同次提交中 Agent 借助脚本从冻结稿生成、重算并核定完整检测标准
   │  保存完整检测标准，可只读查看
   │  核定通过 → 沿用任务号，记录需求、设计、批准基线与执行参数，自动接续
   ▼
 工作流内部生成正式测试与适用视觉方案 → 静态预检
   ▼
 执行入口（新项目）：按模块契约并行开发全部模块
   │  检测员按核定标准写正式测试，开发角色只写业务代码
   ▼
 门禁与独立验收
   │  安装、登记、覆盖、空环境反证、零注释、构建、启动、跑全部脚本
   │  没有旧版本，明确跳过先红后绿
   │  失败 → 判定（代码错 / 脚本错 / 需求矛盾）→ 修复或重写 → 再检测
   ▼
 最终报告（证据齐全才标记通过；在 PR 前停下）
   │
   ▼
 开发者另行确认：PR → 部署
```

### 链路二：功能 / 视觉改动（已有项目）

**什么时候用**：加功能、改功能、改视觉；项目已有需求文件。

```text
 功能规划入口
   │
   ▼
 规划（只读）
   │  读现有代码，整理模块表
   │  找冲突：新需求与旧断言矛盾？代码与需求不一致？是否波及其它模块？
   │        有冲突用业务语言问开发者
   │  只改受影响模块：新增/改功能点与断言，受影响模块标「待开发」
   │  写补丁 → 拼装需求稿 → 自检
   ▼
 唯一一次人工确认（纯业务逻辑 ASCII / 原型 ASCII / 修改范围内容表）
   │  规划模式确认一次，或在当前对话中单独确认同一份需求稿
   ▼
 内部标准核定：同次提交中 Agent 借助脚本从冻结稿生成、重算并核定完整检测标准
   │  不再人工确认标准；核定通过才写需求存档与参数，记录批准前提交位置与新增/改动的断言编号，自动接续
   ▼
 启动工作流：检测员按核定标准制定正式测试（全量标准；新增/改动断言逐条有脚本）与适用视觉方案 → 工作流内部静态预检
   ▼
 本次只改视觉？
   ├─ 是 → 界面执行入口：需求稿须有受影响页面原型或改前/改后示意；核定标准列视觉规格；
   │        检测员先写声明式视觉方案，工作流内部预检核对静态路由与两视口，通过后才按新视觉数值重生成主题，
   │        只调受影响页面的长相，不改功能与测试标识；功能通过后真实浏览器实测并逐图审阅
   └─ 否 → 功能执行入口：只开发受影响模块
   ▼
 门禁与独立验收
   │  回归：按反向依赖找出受影响模块，旧检测脚本全部重跑
   │  新断言：在批准前旧版本上必须失败（先红后绿）
   │  旧版本通过（绿）→ 检测角色诊断：脚本太松则重写；功能原本存在则记入报告，不能由模型直接豁免
   │  旧版本无法启动 / 缺提交 / 超时 / 脚本故障 → 未核实，不等于业务失败的红
   │  失败 → 判定 → 修复 → 再检测
   ▼
 报告 → 开发者另行确认：PR → 部署
```

> 回归是链路二的关键：改动只波及部分模块，但**受影响模块的旧脚本必须重跑**，改 B 弄坏 A 会在这里被抓住。公共模块改动或影响面无法判断时，升级为全部未挂起模块回归。

### 链路三：修错（已有项目）

**什么时候用**：修一个具体错误；项目已有需求文件。

```text
 修错规划入口
   │
   ▼
 规划（只读）
   │  访谈三要素：问题在哪 / 怎么出现 / 想要什么效果
   │  定位：找候选代码与调用方 → 定案「文件:行，期望 X，实际 Y」
   │  影响范围：要回归哪些模块
   │  写修复断言：必须能在修复前的旧版本上复现问题
   │  写修复方案：问题在哪、原因、改法、影响范围、回归断言
   ▼
 唯一一次人工确认（业务需求与修复方案；看纯业务逻辑 ASCII / 原型 ASCII / 修改范围内容表）
   │  规划模式确认一次，或在当前对话中单独确认同一份需求稿
   ▼
 内部标准核定：同次提交中 Agent 借助脚本从冻结稿生成、重算并核定完整检测标准
   │  核定通过才写需求存档与参数，阶段直接进入检测中并自动接续
   ▼
 工作流内部生成正式测试与适用视觉方案 → 静态预检
   ▼
 检测修复入口
   │  按修复方案修业务代码，检测角色独立判定与验收
   ▼
 门禁与独立验收
   │  检测全过后，在旧版本上运行修复断言的当前脚本：
   │      旧版本失败（红）+ 新版本通过 = 复现了，也修好了
   │      旧版本通过（绿）= 需诊断；确认功能原本存在则模块挂起交开发者
   │      旧版本无法启动 / 缺提交 / 超时 / 脚本故障 = 未核实，不当作红
   ▼
 报告 → 开发者另行确认：PR → 部署
```

> 修错链路不做「修前单独复现」：旧版本红 + 新版本绿，同时证明了复现与修好，少跑一遍。

### 共用阶段：状态机

```text
 空闲 -> 规划 -> 确认一次需求 -> 内部核定标准
                                 |
                                 +-- 未通过 -> 不开发，保留冻结稿
                                 +-- 通过 -> 制定测试与预检
                                                 |
                                    +------------+------------+
                                    |                         |
                                预检失败                   预检通过
                                    |                         |
                                  交人             新建或修改 -> 开发后检测
                                                   修错 -> 在检测阶段修复
                                                              |
                                                      独立验收与回归
                                                              |
                                      +-----------------------+----------------+
                                      |                       |                |
                                     通过             第一次或第二次失败    第三次失败
                                      |                       |                |
                                交报告，待提交           修复并重新检测       停止交人

 待处理 -> 开发者明确复位 -> 空闲
```

| 阶段 | 进入条件 | 谁能推进 | 含义 |
| --- | --- | --- | --- |
| 空闲 | 未开始或明确复位 | 开发者 | 没有进行中任务 |
| 规划中 | 明确规划意图并建立需求稿 | 规划入口 + 唯一一次需求确认 | 只读；不改代码、不写需求文件 |
| 内部核定中（`standards`） | 需求确认通过、同次提交启动 | Agent 借助脚本自动重算核定 | 草案已冻结；从冻结稿生成完整检测标准，写入 `.cc-code/.runtime/standards.md`（标题 `# 检测标准`）；`state.mjs standards` 只读，不是人工审批；中断时 `state.mjs resume` 仅续核新版已批准且无漂移任务；3.0.0 仅冻结未授权执行的旧待批任务不能自动升级 |
| 执行中 | 标准核定通过（修错链路以外的执行入口） | 执行工作流 | 核定通过才写需求存档与参数（`SUBMIT=ok`）并自动接续；检测员先制定正式测试与适用视觉方案，工作流内部预检后开发/修复 |
| 检测中 | 修错链路核定通过，或开发后启动门禁 | 检测工作流 | 门禁、独立验收、修复轮次 |
| 待 PR | 门禁与验收通过、证据齐全 | 收尾动作 | 等开发者决定是否交付 |
| 待处理 | 预算用尽、阻塞或人工要求 | 开发者明确处理 | 停止并交还，不是可自动覆盖的警告 |

- 阶段只由**状态脚本**改，不许手改。
- 另有一个独立的「需要人」标记；标记后门禁不再启动应用或改写结果，后续入口只报告停止状态，不另开预算。
- 钩子在会话开始、每次消息、压缩后注入阶段；执行中 / 检测中会拦住中途停下（有等待中的后台工作流或子任务时放行）。
- 续跑按阶段：标准核定中用 `state.mjs resume` 仅续核新版已批准且无漂移任务；3.0.0 仅冻结、未授权执行的旧待批任务应重新规划并按新规则确认一次；同会话可按运行号恢复；跨会话时执行中由原 `agent-*` 恢复，仅重派未交接或交接失效的模块，检测中用 `/cc-code:check-fix`，失败账本不重置。

### 全任务失败账本

```text
 第 1 次失败 ──► 第 1 次修复
 第 2 次失败 ──► 第 2 次修复
 第 3 次失败 ──► 立即停止 · 标记需要人 · 交还开发者
                  ❌ 不再尝试  ❌ 不再派修复  ❌ 不新开预算
```

| 规则 | 说明 |
| --- | --- |
| 共享范围 | 以任务号为键，跨模块、跨入口、跨阶段、跨会话共用 |
| 是否复位 | 普通重试、续跑、重新进入都不复位；只有开发者明确复位任务才清空 |
| 上限 | 全任务最多 2 次修复，硬上限 3 次失败；配置只能把有效上限调低，不能调高 |
| 计入项 | 业务检测失败、脚本问题、零注释、安装 / 构建 / 启动失败、需要修复才能变绿、未核实等 |
| 不计入 | 先红后绿中的预期失败（红），它是证明旧版本失败的证据 |
| 存储 | 运行目录内的账本文件，读改写加锁并原子替换，避免并行或中断丢计数 |

### 只读事实索引与派发去重

```text
 改动模块/路径 → 只读文件名与模块表 → 反向依赖 → 受影响模块
 任务派发 → 核对批准契约与执行参数 → 原子独占领取 → 其他会话拒绝重复派发
 会话正常结束 → 自动释放；异常或记录损坏 → 人工核对后再释放（不按时间抢占活任务）
```

| 能力 | 行为与边界 |
| --- | --- |
| 事实索引 `facts.mjs` | 只读、实时重建；只用 Git 文件名与 `.cc-code/prd` 模块表；排除点文件/点目录、`.cc-code`、`AGENTS.md`、敏感路径；不读业务文件内容、不写文件、不缓存、不触发执行；输出模块码、依赖、写入路径、文件归属与反向影响 `SEEDS` / `AFFECTED` / `ESCALATE` / `SUSPENDED` |
| 派发去重 `dispatch.mjs` | 派发前核对已批准契约、任务、基线、需求/设计/标准漂移、执行参数与 `mode` / `taskId` / `standardsHash`；同一任务用原子独占领取记录只允许一个会话，同会话可重入，其他会话拒绝；不按时间抢占活任务；正常结束自动释放，异常或记录损坏保守拒绝并需人工 `inspect` / `release` |

### 确认回退、文件边界与前端视觉验收

```text
 普通对话：在当前会话中单独确认同一份需求稿
 文件工具写入 → 阶段 / 路径 / 角色 / 符号链接检查 → 仅文件工具（不是 Bash 或 OS 隔离）
 前端含纯视觉 → 核定标准列视觉规格 → 核定通过自动接续 → 检测员写声明式方案 → 预检静态路由与两视口
               → 开发 → 功能通过 → 真实浏览器实测 + 逐图审阅 → 交付复校图片
```

| 机制 | 行为与边界 |
| --- | --- |
| 普通对话回退 | 只认当前会话：用户单独发一条「确认需求」或「需求没问题」后，`state.mjs submit <需求稿>` 提交一次；没有第二份人工标准确认；换会话或混合在长消息里的确认不沿用 |
| 一次确认与内部核定 | 计划模式原生只退出一次 `ExitPlanMode`；核定阶段由 Agent 借助脚本从冻结稿生成、重算完整标准，写入 `.cc-code/.runtime/standards.md`（标题 `# 检测标准`）；`state.mjs standards` 只读；核定通过才写需求存档和参数（`SUBMIT=ok`）并自动接续；`standards` 只是内部核定中阶段，不是人工审批点 |
| 文件工具边界 | `Write` / `Edit` / `NotebookEdit` 按阶段、批准路径、角色与符号链接检查写入；不是 Bash 或 OS 级隔离 |
| 前端视觉方案与预检 | 核定标准列出视觉规格；核定通过并自动接续后，独立检测员先写声明式 JSON；工作流内部预检核对静态路由及每条路径 390×844、1440×900 两视口，通过后才开发；预检失败撤销开发资格，已冻结方案保留摘要防替换，不删除全部凭证；动态路由与语义覆盖由检测员核对 |
| 视觉实测与复核 | 功能通过后真实浏览器核对 CSS 计算值、坐标与尺寸（允许 1 CSS px）、相对布局、点击或填表与 PNG；检测员逐图独立审阅，缺证据或拒绝不放行；回执绑定证据，不是身份认证；截图用安全测试数据，留在忽略的本地运行目录；视觉失败记任务失败账本，可提前交人；交付时复校图片 |

### 先红后绿的结果判定

| 结果 | 含义 | 是否算失败 |
| --- | --- | --- |
| RED | 旧版业务断言明确失败，符合预期 | 不算，证明断言能区分改动 |
| GREEN | 旧版本已经通过 | 检测员诊断：脚本太松要重写；功能原本已存在则记入报告并交人核对，不判通过 |
| MISSING | 找不到新断言脚本 | 不通过 |
| UNVERIFIED | 旧版本无法启动、缺少旧提交、超时或脚本故障 | 不等于 RED，也不通过，绝不能冒充 RED |

优先级为 GREEN > UNVERIFIED > MISSING > 通过；只有通过或明确跳过才能收尾。

### 三条链路差异

| 维度 | 链路一 新项目 | 链路二 功能 / 视觉 | 链路三 修错 |
| --- | --- | --- | --- |
| 规划入口 | `plan-mvp` | `plan-feature` | `plan-debug` |
| 前提 | 新项目或无需求 | 已有需求文件 | 已有需求文件 |
| 规划重点 | 全量切分 | 找冲突、只改受影响模块 | 定位 + 修复方案 |
| 执行入口 | `agent-mvp` 全模块 | `agent-feature` / `agent-uiux` 受影响模块 | `check-fix` 直接修复 |
| 核定通过后阶段 | 执行中 | 执行中 | 检测中 |
| 检测重点 | 全部脚本 | 旧脚本回归 + 新断言先红后绿 | 修复断言先红后绿 |
| 先红后绿 | 明确跳过（无旧版本） | 新增/改动断言执行 | 修复断言执行 |

---

## English

### Three chains at a glance

All three mainlines share the same foundation: one human requirements confirmation, the state machine, hooks, assertions as the ruler, the task-wide failure ledger, the check-script library, the read-only fact index and dispatch de-duplication.

```text
                       Shared foundation: one requirements confirmation · state machine · hooks · assertion ruler · failure ledger · check-script library
 ┌───────────────────────────────────────────────────────────────────────────┐
 │  Chain 1  New project    Plan entry (new project) → Execute entry (all modules) → Acceptance │
 │  Chain 2  Feature / UI   Plan entry (feature)     → Execute entry (feature or UI) → Acceptance │
 │  Chain 3  Bug fix        Plan entry (bug fix)     → Check-fix entry (direct) → Acceptance     │
 └───────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
                         all pass → final report (stop before PR)
                                    │
                                    ▼
                         developer separately confirms: PR → deploy
```

The chains differ only in "what planning does" and "which executor is dispatched"; **one requirements confirmation, internal standard ratification, tests before code, gate, independent acceptance and the failure ledger are shared**.

### Order shared by every chain

```text
 Plan (read-only): interview → split → logic / prototypes / scope table → approval package → self-check
   │  Three elements: logic ASCII, prototype ASCII, scope table; visual-only changes also need affected-page prototypes or before/after mockups
   ▼
 One human confirmation: business requirements
   │  Approve once in plan mode or confirm the same draft in a separate reply in this chat
   │  The single confirmation authorizes automatic development and acceptance within the approved scope
   ▼
 Internal standard ratification
   │  In the same submission the agent uses scripts to generate, recompute and ratify complete check standards from the frozen draft;
   │  Save the complete standards for read-only review
   │  Ratified → only then write requirement archives and execution parameters and continue automatically
   ▼
 Start the workflow: the checker drafts all formal tests and any applicable visual plan from the ratified standards
   │  For frontend work, the plan checks static routes and both 390×844 and 1440×900 viewports per page
   ▼
 Static preflight inside the workflow (does not run tests or start the app)
   │  Managed tasks preflight before development; the voucher is bound to the task id
   │  Fails → revoke development qualification, stop and hand back; the frozen visual plan keeps its digest to prevent substitution rather than deleting all vouchers
   ▼
 Pre-dispatch verification and exclusive claim (one session per task; other sessions' duplicate dispatch is denied)
   │
   ▼
 Develop or repair (only business code within approved paths)
   │
   ▼
 Gate (install → register and coverage → vacuity check → zero comments → build → start → run scripts → red-then-green)
   │  Failure → counts in the task ledger → at most 2 repairs → failure 3 stops and hands back
   ▼
 Independent acceptance and finish (frontend: after functional passing, real-browser measurement and per-image review) → pre-delivery verification (rechecks images) → report → ready for PR
   │  Pre-delivery verification: when compliant, reconcile the current task with measured evidence; a mismatch is stale
```

### Chain 1: New project (MVP)

**When**: starting from zero, or the project has no cc-code requirement files yet.

```text
 New-project planning entry
   │
   ▼
 Plan (read-only, in plan mode)
   │  Interview: ask everything at once; do not ask what can be inferred
   │  Infer: platform / stack / component library / visual direction
   │  Split: module table → features → assertions
   │  Pages: ASCII prototypes + element test ids; endpoint tables; visual tokens
   │  Write the approval package → self-check (format, dependency cycles, every feature has assertions, every page has a prototype)
   ▼
 Developer confirms once (business requirements: logic diagram / prototypes / scope table / open questions)
   │  Approve once in plan mode or confirm the same draft in a separate reply in this chat
   ▼
 Internal standard ratification
   │  Generate, recompute and ratify full check standards from the frozen draft; once verified, record requirement archives and parameters, then continue automatically
   ▼
 Generate all check scripts inside the workflow → static preflight
   ▼
 Execute entry (new project): develop all modules in parallel against contracts
   │  Checkers write scripts from standards; developers write business code only
   ▼
 Gate and independent acceptance
   │  Install, register, coverage, vacuity check, zero comments, build, start, run all scripts
   │  No old version, so red-then-green is explicitly skipped
   │  Failure → triage (code bug / script bug / requirement conflict) → repair or rewrite → check again
   ▼
 Final report (mark passed only with complete evidence; stop before PR)
   │
   ▼
 Developer separately confirms: PR → deploy
```

### Chain 2: Feature / visual change (existing project)

**When**: adding a feature, changing a feature, or changing the visual design; the project already has requirement files.

```text
 Feature planning entry
   │
   ▼
 Plan (read-only)
   │  Read the existing code; build the module table
   │  Find conflicts: new requirement vs old assertion? code vs requirement? impact on other modules?
   │        ask the developer in business language when there is a conflict
   │  Change only affected modules: add/change features and assertions; mark affected modules "to build"
   │  Write a patch → assemble the approval package → self-check
   ▼
 Developer confirms once (business requirements)
   │  Approve once in plan mode or confirm the same draft in a separate reply in this chat
   ▼
 Internal standard ratification
   │  Generate, recompute and ratify full check standards from the frozen draft; once verified, record requirements and the pre-approval commit / assertion ids, then continue automatically
   ▼
 Start the workflow: generate check scripts (full standards; every new/changed assertion has a script) → static preflight inside the workflow
   ▼
 Visual only this time?
   ├─ Yes → UI execution entry: the approval package must include affected-page prototypes or before/after mockups; the ratified standards list visual specs;
   │        after ratification the workflow continues automatically; the checker first writes a declarative visual plan, preflight inside the workflow checks static routes and both viewports, then the theme is regenerated from new tokens;
   │        adjust only affected pages' look, not features or test ids; after functional passing, real-browser measurement and per-image review
   └─ No  → Feature execution entry: develop only affected modules
   ▼
 Gate and independent acceptance
   │  Regression: reverse dependencies find affected modules; rerun all their old check scripts
   │  New assertions: must fail on the pre-approval old version (red-then-green)
   │  Old version passes (green) → checker diagnoses: weak script gets rewritten; pre-existing feature is recorded in the report, never waived directly by the model
   │  Old version cannot start / missing commit / timeout / script fault → unverified, not a business RED
   │  Failure → triage → fix → check again
   ▼
 Report → developer separately confirms: PR → deploy
```

> Regression is the point of chain 2: only some modules change, but **all old scripts of affected modules must rerun**, so "changing B breaks A" is caught here. Public-module changes or unknown impact escalate to regression of all non-suspended modules.

### Chain 3: Bug fix (existing project)

**When**: fixing a specific bug; the project already has requirement files.

```text
 Bug-fix planning entry
   │
   ▼
 Plan (read-only)
   │  Interview: where is the problem / how does it appear / what is expected
   │  Locate: find candidate code and callers → settle on "file:line, expected X, actual Y"
   │  Impact: which modules must be regressed
   │  Write a fix assertion that must reproduce the bug on the pre-fix old version
   │  Write the fix plan: where, cause, approach, impact, regression assertion
   ▼
 Developer confirms once (business requirements and fix plan)
   │  Approve once in plan mode or confirm the same draft in a separate reply in this chat
   ▼
 Internal standard ratification
   │  Generate, recompute and ratify full check standards from the frozen draft; once verified, record requirements and stage goes directly to checking, then continue automatically
   ▼
 Generate check scripts inside the workflow → static preflight
   ▼
 Check-fix entry
   │  Fix business code per the fix plan; checker judges and accepts independently
   ▼
 Gate and independent acceptance
   │  After all checks pass, run the fix assertion's current script on the old version:
   │      old version fails (red) + new version passes = reproduced and fixed
   │      old version passes (green) = needs diagnosis; if confirmed pre-existing, the module is suspended for the developer
   │      old version cannot start / missing commit / timeout / script fault = unverified, not RED
   ▼
 Report → developer separately confirms: PR → deploy
```

> The bug-fix chain skips a separate pre-fix reproduction: red on the old version + green on the new one proves both reproduction and the fix at once.

### Shared stage: the state machine

```text
 Idle -> Plan -> Confirm requirements once -> Verify standards internally
                                              |
                                              +-- Failed -> Keep the draft; do not build
                                              +-- Passed -> Prepare tests and run preflight
                                                                    |
                                                  +-----------------+----------------+
                                                  |                                  |
                                           Preflight failed                   Preflight passed
                                                  |                                  |
                                              Hand off                New or changed work -> Build and check
                                                                      Bug fix -> Fix during checks
                                                                                     |
                                                                      Independent acceptance and regression
                                                                                     |
                                                      +------------------------------+----------------+
                                                      |                              |                |
                                                     Pass                    Failure 1 or 2       Failure 3
                                                      |                              |                |
                                             Report before commit              Fix and retest    Stop and hand off

 Needs attention -> Developer explicitly resets -> Idle
```

| Stage | Entry condition | Who advances it | Meaning |
| --- | --- | --- | --- |
| Idle | Not started or explicitly reset | Developer | No active task |
| Planning | Explicit planning intent and requirement draft created | Planning entry + the single human requirements confirmation | Read-only; no code edits, no requirement writes |
| Internal standard ratification (`standards`) | Requirements confirmation passed; started in the same submission | Agent uses scripts to recompute and ratify | Draft frozen; generate complete check standards from the frozen draft and write `.cc-code/.runtime/standards.md` (title `# 检测标准`); `state.mjs standards` is read-only, not a human approval point; on interruption `state.mjs resume` only resumes ratification for a new-version approved task with no drift; 3.0.0 tasks that only froze an unexecuted draft cannot upgrade automatically |
| Executing | Standard ratification passed (execution entries other than bug fix) | Execution workflow | Only after ratification are requirement archives and parameters written (`SUBMIT=ok`) and continuation is automatic; the checker first drafts formal tests and any applicable visual plan, then development/repair follows preflight inside the workflow |
| Checking | Bug-fix ratification passed, or gate start after development | Check workflow | Gate, independent acceptance, repair rounds |
| Ready for PR | Gate and acceptance passed with complete evidence | Finish action | Developer decides delivery |
| Needs attention | Budget exhausted, blocked, or human requested | Developer handles explicitly | Stopped and handed back; not a warning that auto-retries |

- Only the **state script** changes the stage; manual edits are forbidden.
- A separate "human required" flag exists; once set, the gate does not start the app or rewrite results, and later entries only report the stopped state without opening a new budget.
- Hooks inject the stage at session start, on every message and after compaction; during executing / checking they block stopping mid-chain (allowed while a background workflow or subtask is pending).
- Resume follows the stage: during standard ratification `state.mjs resume` resumes only a new-version approved task with no drift; 3.0.0 tasks that only froze an unexecuted draft should be re-planned and confirmed once under the new rules; the same session can resume by run id; across sessions, executing resumes through the original `agent-*` and re-dispatches only modules not handed over or with an invalid handoff, while checking uses `/cc-code:check-fix`; the failure ledger is never reset.

### Task-wide failure ledger

```text
 Failure 1 ──► Repair 1
 Failure 2 ──► Repair 2
 Failure 3 ──► stop immediately · mark human required · hand back to developer
                  no more tries  no more repair dispatch  no new budget
```

| Rule | Explanation |
| --- | --- |
| Shared scope | Keyed by task id; shared across modules, entries, stages and sessions |
| Reset | Ordinary retry, resume and re-entry never reset it; only an explicit developer reset clears it |
| Limit | At most 2 repairs per task and a hard cap of 3 failures; config can lower the effective limit, never raise the hard cap |
| Counted | Business check failures, script issues, zero comments, install / build / start failures, passing only after repair, unverified, etc. |
| Not counted | Expected failures (RED) in red-then-green, which are evidence that the old version fails |
| Storage | A ledger file in the runtime directory, read-modify-write under a lock with atomic replacement, so parallel work or interruption cannot lose counts |

### Read-only fact index and dispatch de-duplication

```text
 Changed module/path → read file names and module table only → reverse dependencies → affected modules
 Task dispatch → check approved contract and arguments → atomic exclusive claim → other sessions denied
 Normal session end → auto release; abnormal or corrupt record → manual check before release (never preempt by time)
```

| Capability | Behavior and boundary |
| --- | --- |
| Fact index `facts.mjs` | Read-only and rebuilt live; uses only Git file names and the `.cc-code/prd` module table; excludes dotfiles/dot-directories, `.cc-code`, `AGENTS.md` and sensitive paths; reads no business file content, writes no file, caches nothing and triggers no execution; outputs module codes, dependencies, write paths, file ownership and reverse impact `SEEDS` / `AFFECTED` / `ESCALATE` / `SUSPENDED` |
| Dispatch de-duplication `dispatch.mjs` | Before dispatch, verifies the approved contract, task, baseline, requirement/design/standard drift, execution arguments and `mode` / `taskId` / `standardsHash`; one atomic exclusive claim record allows only one session for a task, the same session may re-enter and other sessions are denied; never preempts live tasks by time; auto-releases on a normal end, while abnormal or corrupt records are denied conservatively and need manual `inspect` / `release` |

### Fallback confirmation, file boundary and frontend visual acceptance

```text
 Plain chat: confirm the same draft in a separate reply in this session
 File-tool writes → stage / path / role / symlink checks → file tools only (not Bash or OS isolation)
 Frontend including visual-only → ratified standards list visual specs → automatic continuation after ratification → checker writes declarative cases
                                → preflight checks static routes and both viewports → develop → after functional passing
                                → real-browser measurement + per-image review → delivery rechecks images
```

| Mechanism | Behavior and boundary |
| --- | --- |
| Plain-chat fallback | Accepts only the current session: after the developer sends a separate `确认需求` or `需求没问题`, `state.mjs submit <draft>` submits once; there is no second human standard confirmation; confirmations from other sessions or mixed into long messages do not carry over |
| One confirmation and internal ratification | Plan mode exits once through native `ExitPlanMode`; during ratification the agent uses scripts to generate and recompute full standards from the frozen draft and writes `.cc-code/.runtime/standards.md` (title `# 检测标准`); `state.mjs standards` is read-only; only after ratification are requirement archives and parameters written (`SUBMIT=ok`) and continuation automatic; `standards` is only the internal ratification stage, not a human approval point |
| File-tool boundary | `Write` / `Edit` / `NotebookEdit` writes are checked by stage, approved path, role and symlink; not Bash-level or OS-level isolation |
| Frontend visual plan and preflight | Ratified standards list visual specifications; after ratification and automatic continuation the independent checker first writes declarative JSON; preflight inside the workflow checks static routes and both 390×844 and 1440×900 viewports for every path before development starts; a failed preflight revokes development qualification, while the frozen plan keeps its digest to prevent substitution rather than deleting all vouchers; dynamic routes and semantic coverage are checked by the checker |
| Visual measurement and review | After functional passing, a real browser checks computed CSS values, coordinates and sizes (1 CSS px tolerance), relative layout, click or form actions and PNG images; the checker independently reviews every image, and missing evidence or rejection blocks passing; receipts bind evidence, not identity authentication; screenshots use safe test data and stay in an ignored local runtime directory; visual failures count in the task failure ledger and may hand back early; delivery rechecks images |

### Red-then-green verdicts

| Result | Meaning | Counts as failure? |
| --- | --- | --- |
| RED | A business assertion explicitly fails on the old version | No; proves the assertion distinguishes the change |
| GREEN | Old version already passes | The checker tightens a weak script or records pre-existing behavior for human review. Neither is a pass. |
| MISSING | New assertion script not found | Not passing |
| UNVERIFIED | Old version cannot start, missing old commit, timeout or script fault | Not RED and not passing; must never pose as RED |

Priority is GREEN > UNVERIFIED > MISSING > pass; only pass or explicit skip can finish.

### How the chains differ

| Dimension | Chain 1 New project | Chain 2 Feature / UI | Chain 3 Bug fix |
| --- | --- | --- | --- |
| Plan entry | `plan-mvp` | `plan-feature` | `plan-debug` |
| Prerequisite | New project or no requirements | Existing requirement files | Existing requirement files |
| Planning focus | Full split | Find conflicts, change only affected modules | Locate + fix plan |
| Execution entry | `agent-mvp`, all modules | `agent-feature` / `agent-uiux`, affected modules | `check-fix` fixes directly |
| Stage after ratification | Executing | Executing | Checking |
| Check focus | All scripts | Old regression + new assertions red-then-green | Fix assertion red-then-green |
| Red-then-green | Explicitly skipped (no old version) | Runs for new/changed assertions | Runs for the fix assertion |

---

[← 上一页：为什么用它](02-why.md) | [返回目录](README.md) | [下一页：实现方式 →](04-implementation.md)
