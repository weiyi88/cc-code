# 实现方式 · How it works

## 中文

### 分层

```text
 你（开发者）
  │  斜杠命令、一次需求确认、交付授权
  ▼
 ┌────────────────────────────────────────────────────────────┐
 │ Skill（入口）  15 个入口，用户与模型都可选择；调用不等于授权  │  人只碰这一层
 ├────────────────────────────────────────────────────────────┤
 │ 主会话   规划、访谈、决策、编排、小修复、写报告              │
 ├────────────────────────────────────────────────────────────┤
 │ 子 Agent  开发（写代码）· 检测（写/判脚本/独立验收）· 执行员（跑命令） │
 ├────────────────────────────────────────────────────────────┤
 │ 工作流   先测后写 → 开发 → 检测 → 修复 → 收尾的固定循环      │
 ├────────────────────────────────────────────────────────────┤
 │ 钩子 + 状态脚本   阶段注入、确认与核定核对、停止守护，不靠模型记忆 │
 ├────────────────────────────────────────────────────────────┤
 │ 脚本   需求检查与写入 · 静态预检 · 门禁 · 失败账本 · 事实索引 · 派发去重 · 配置 │
 ├────────────────────────────────────────────────────────────┤
 │ 项目 .cc-code/   需求 · 断言 · 检测脚本 · 进度 · 配置 · 运行证据 │
 └────────────────────────────────────────────────────────────┘
```

### 谁负责什么

| 角色 | 是什么 | 做什么 | 不做什么 |
| --- | --- | --- | --- |
| 主会话 | 你正在对话的 Claude | 规划、访谈、决策、编排、小修复、写报告 | 不自己跑门禁、不读检测脚本放水、不数轮数 |
| 开发 | 子 agent | 只在预检通过后按模块需求一次完整实现；按不符合清单只改业务代码 | 不改需求、不写测试、不跑检测、不自证通过、不越出任务写入路径 |
| 检测 | 子 agent | 只按完整标准与断言原文写脚本；前端先写声明式视觉方案并逐图独立验收；判定失败原因；独立验收；诊断根因 | 不改业务代码、不改需求、不放宽断言 |
| 执行员 | 子 agent | 在项目根原样运行给定命令并交回输出 | 不判断、不修改、不重试、不安装 |
| 工作流 | 一段固定流程的脚本 | 控制生成脚本、预检、开发、检测、修复、收尾的循环 | 不是模型，不会跳步骤 |
| 钩子 | 会话事件上的脚本 | 注入阶段、拦住中途停下、核对一次需求确认、核定状态与完整标准 | 不调用 LLM |

**关键判断：写代码的人（开发）和判定结果的人（检测）必须分开。** 自己证明自己做完了，等于没有验收。

### 一次需求确认（脚本核对，不只是口头流程）

```text
 需求确认包（候选需求）
   │
   ▼
 唯一一次人工确认：开发者看逻辑图、原型、范围表、待确认项
   │  规划模式确认一次，或在当前对话中单独确认同一份需求稿
   │  冻结：原文哈希、项目号、任务号、链路、输入文件哈希
   │  这一次确认即授权：在批准范围内自动开发与验收
   ▼
 内部标准核定：同次提交中 Agent 借助脚本从冻结稿生成、重算并核定完整检测标准
   │  保存完整检测标准，可只读查看
   │  任一漂移 → 拒绝核定，保持阶段与冻结草案不变
   │  中断后仅恢复新版已授权且无漂移的任务
   ▼
 核定通过才写入需求 / 设计、归档计划、沿用原任务号、记录批准基线、生成执行参数并自动接续
```

| 环节 | 开发者必须看到 | 通过后发生什么 | 明确不做什么 |
| --- | --- | --- | --- |
| 唯一一次人工确认：业务需求 | 逻辑图（纯逻辑 ASCII）、原型图（前端改动必须有 ASCII 原型；纯视觉改动给修改前后或受影响页面）、范围表（脚本生成修改对比与执行预估，不手写改数）、待确认项；修错链路另含修复方案 | 冻结草案与哈希；计划模式一次 `ExitPlanMode`，普通对话回退要求当前会话单独一条「确认需求」/「需求没问题」后执行 `state.mjs submit <需求稿>` 一次；同次提交进入内部标准核定 | 不写需求或业务文件，不派开发，不做静态预检，不增加人工标准审批 |
| 内部标准核定（不是人工确认） | Agent 借助脚本从冻结稿生成、重算并核定完整检测标准；内容写入 `.cc-code/.runtime/standards.md`，标题 `# 检测标准`；`state.mjs standards` 从核定中起可只读查看，直到重置或开始新任务 | 核定通过才写入需求/设计、归档计划、沿用原任务号、记录批准基线、生成执行参数（`SUBMIT=ok`），并自动接续工作流；核定不通过或漂移则停止，不改业务 | 不是审批点，不要求开发者再次确认标准；不改业务、不派开发 |

3.0.1 没有第二次人工标准审批。计划模式原生只退出一次 `ExitPlanMode`；普通对话回退只认当前会话：用户单独发一条「确认需求」或「需求没问题」后，`state.mjs submit <需求稿>` 只执行一次；换会话或混合在长消息里的确认都不沿用。需求确认即授权在批准范围内自动开发与验收，其余人工点只有提交、推送、合并、部署的独立授权。

内部核定在同一次提交中由 Agent 借助脚本从冻结稿生成、重算完整检测标准并写入 `.cc-code/.runtime/standards.md`（标题 `# 检测标准`）；`state.mjs standards` 只读；`standards` 仅表示内部核定中阶段。中断时可用 `state.mjs resume`，但仅续核新版已批准且无漂移任务；3.0.0 仅冻结而未授权执行的旧待批任务不能自动升级，应重新规划并按新规则授权一次。

文件工具边界：`Write` / `Edit` / `NotebookEdit` 的写入经钩子按阶段、批准路径、角色与符号链接检查；受管子任务不能写项目外，规划阶段只能写当前阶段稿件，核定阶段禁止文件工具写入，冻结稿和标准只读，执行员或阻塞阶段禁止写，受管任务不经符号链接写入。该检查只覆盖文件工具，不是 Bash 或 OS 级隔离。

唯一一次人工确认必须看到三要素：

| 要素 | 要求 |
| --- | --- |
| 逻辑图 | 纯逻辑 ASCII，不写函数或代码 |
| 原型图 | 前端改动必须有 ASCII 原型；只改视觉（`agent-uiux`）也必须给受影响页面原型或改前/改后示意 |
| 范围表 | 脚本生成的修改对比表与执行预估，不允许手写改数 |

### 核定通过后的固定执行顺序

```text
 唯一一次需求确认通过
   │  规划模式确认一次，或在当前对话中单独确认同一份需求稿
   ▼
 内部标准核定：从冻结稿生成、重算并核定完整检测标准
   │  标准只读；核定通过才写需求存档与参数
   ▼
 自动接续：写入需求 / 设计、归档计划、沿用原任务号并记录批准基线
   │
   ▼
 启动工作流：检测员按核定标准制定正式测试与适用视觉方案
   │
   ▼
 工作流内静态预检（纯静态：不运行测试、不启动应用）
   │
   ├─ 不通过 → 撤销开发资格 → 不派任何业务开发 → 保守停止交人
   │           已冻结视觉方案保留摘要防替换，不删除全部凭证
   │
   └─ 通过 → 写入带任务号的预检凭证
              │
              ▼
        开发或修复（只改任务给出的业务写入路径）
              │
              ▼
        门禁（准备段 + 运行段）
              │
              ├─ 通过 → 独立验收与收尾 → 待 PR
              └─ 不通过 → 计入失败账本 → 修复 / 重写脚本 / 诊断 / 停止
```

受管任务先预检再开发：静态预检凭证绑定任务号；没有本次任务凭证，或预检前业务文件已经变化，就不会派发业务开发。预检失败撤销开发资格、停止交人；已冻结的视觉方案保留摘要防替换，不删除全部凭证。

为什么循环不交给模型：模型会跳步骤、自己数错轮数；流程写进脚本才可复现、可续跑。

### 跨会话续跑与模块检查点

| 情形 | 恢复方式 |
| --- | --- |
| 同会话中断 | 可按运行号恢复 |
| 内部核定中 | `state.mjs resume` 仅续核新版已批准且无漂移任务；3.0.0 仅冻结未授权执行的旧待批任务不能自动升级，应重新规划并按新规则确认一次 |
| 跨会话，执行中 | 由原 `agent-*` 恢复；仅重派未交接或交接失效的模块；失败账本不重置 |
| 跨会话，检测中 | 用 `/cc-code:check-fix` 恢复；失败账本不重置 |

开发模块成功完成、没有待答问题且未越界时，工作流派 `runner` 通过 `spec.mjs checkpoint` 保存 `.runtime/checkpoint-<模块码>.json`。检查点绑定任务、批准契约、预检脚本、答复和模块写入路径的内容摘要，只用于开发派单去重：缺失、损坏或漂移时重派。检查点不代表验收，不得跳过预检和回归。

### 静态预检

静态预检检查「有没有可执行、对得上标准的脚本」，不是「功能是否做对」。

| 结果 | 含义 |
| --- | --- |
| `MISSING` | 断言没有对应脚本 |
| `EMPTY` | 去掉注释后脚本没有实际执行体 |
| `SYNTAX` | Node 静态语法检查不通过 |
| `WEAK` | 缺少必需的检测库引用、运行入口、页面/接口访问或断言，或缺少测试标识、指定文案、错误状态等必要检查 |
| `STALE` | 标准已变化，脚本仍是旧哈希 |

同时核对批准范围与基线、任务号与构建参数、回归集合非空、需求文字规范。`VACUOUS` 不在静态预检里，它是门禁阶段的空环境反证：应用启动前先运行脚本，若仍然通过，说明它可能永远通过。预检成功才写入预检凭证；失败撤销开发资格、不派业务开发、停止交人，已冻结视觉方案保留摘要防替换、不删除全部凭证，不允许「带着缺口先做」。

前端（包括纯视觉改动）另有视觉预检：核定标准的完整标准列出视觉规格；核定通过并自动接续后工作流启动，独立检测员先写声明式 JSON 视觉方案；工作流内预检核对静态路由，并核对每条路径都同时覆盖 390×844、1440×900 两个视口，通过后才派开发。动态路由与语义覆盖由检测员核对，静态预检不做这两项判断。

### 门禁：准备与运行两段

门禁分两段执行，避免单个子任务命令超时。

```text
 准备段：停止旧应用 → 安装依赖 → 登记脚本 → 检查覆盖 → 空环境反证 → 零注释扫描 → 构建
    │
 运行段：浏览器准备 → 启动应用 → 重跑脚本 → 先红后绿 → 停止应用
    │
 结果行：通过 / 脚本问题 / 失败 / 未核实 / 需要人 / 安装失败 / 构建失败 / 端口或启动失败 / 配置错误
    │
    └─ 不通过 → 下一步：修代码 / 重写脚本 / 诊断 / 删注释 / 停止交人
```

| 检查 | 防的是什么 |
| --- | --- |
| 登记并核对脚本 | 脚本是否真的校验了断言里的测试标识、「」文案、错误码、状态码等必需内容 |
| 空环境反证 | 应用不在时仍通过 = 永远通过的假脚本 |
| 零注释 | 生成项目源码与测试里出现任何形式的注释（工具指令除外） |
| 先红后绿 | 新断言在旧版本上也通过 = 脚本太松，或功能早已存在；不能由模型直接豁免 |
| 硬超时 + 失败重试 | 单个脚本卡住拖垮整轮；超时清理整个进程组；偶发失败如实标为不稳定 |
| 覆盖检查 | 断言缺脚本或回归集合为空 |

门禁只给结果和下一步，不替开发者改业务代码。

### 失败账本与停止条件

```text
 门禁或验收失败
   │
   ▼
 读取任务账本并加锁更新
   │
   ├─ 第 1 次 → 派修复
   ├─ 第 2 次 → 派修复
   └─ 第 3 次 → 立即停止 · 标记需要人 · 不再派修复 · 不新开预算
```

| 项目 | 规则 |
| --- | --- |
| 键 | 任务号；没有任务号时回退计划键或默认键 |
| 范围 | 同一任务跨模块、跨阶段、跨入口、跨会话共享 |
| 复位 | 普通重试、续跑、换入口、按阶段跨会话恢复都不复位；只有开发者明确复位任务才清空 |
| 上限 | 配置里的修复轮数只能把有效上限调低，硬上限永远是 3 次失败 |
| 计入项 | 业务检测失败、脚本问题、零注释、安装/构建/启动失败、需要修复才能变绿、未核实等 |
| 排除项 | 先红后绿中的预期 RED，它是证明旧版本失败的证据，不是任务失败 |
| 锁定后 | 任何门禁入口只报告停止状态与需要人，不启动应用、不改写结果、不派修复 |

### 先红后绿：旧版 GREEN 不能被模型豁免，环境失败不是业务 RED

只用于 `plan-feature` 和 `plan-debug` 中新增或改动的断言；`plan-mvp` 没有旧版本，明确跳过。

| 顺序 | 动作 |
| --- | --- |
| 1 | 批准时记录写入前提交位置与新增/改动断言编号 |
| 2 | 需要时在临时 git 工作区检出旧版本，另开端口启动 |
| 3 | 用当前检测脚本运行新/改断言 |
| 4 | 只有旧版业务断言明确失败才记为预期 RED，不计失败账本；普通异常退出不算 |
| 5 | 旧版本通过记为 GREEN，检测员诊断脚本是否过松。过松要重写；确认功能原本存在则记入报告并交人核对，不判通过 |
| 6 | 缺脚本、旧提交缺失、旧版本启动失败、超时或脚本故障记为 UNVERIFIED；它不等于 RED，不能冒充 RED，也不通过 |

结果优先级为 GREEN > UNVERIFIED > MISSING > 通过；只有通过或明确跳过能收尾。缺陷修复主线的修复断言在旧版本变绿同样触发诊断与模块挂起，防止把「本来就有」当作修复。

### 反向依赖与批准基线

```text
 反向依赖：从改动模块沿「谁依赖它」反向传播 → 受影响模块 + 间接模块 → 排除挂起模块
 批准基线：核定通过并写入需求与参数时记录允许写入路径与基线 → 之后每次预检、门禁启动比对当前范围与哈希
```

| 情形 | 回归范围 |
| --- | --- |
| 普通改动 | 改动文件所属模块 + 断言涉及模块 + 必需回归模块 + 合同约定回归模块，以及它们的反向依赖 |
| 缺少依赖声明、未知模块、无归属改动文件、公共模块改动 | 升级为全量回归，覆盖所有未挂起模块 |

| 对账 | 行为 |
| --- | --- |
| 只改批准范围内的文件 | 通过 |
| 改到批准范围外，或出现无凭证的事前业务改动 | 拒绝，提示超出批准范围或预检前业务文件已变化 |
| 批准前本来就有未提交改动 | 记入基线，不误判为本次越界 |
| 需求、标准、归档计划、合同、任务号发生漂移 | 拒绝继续，防止拿旧批准执行新内容 |

反向依赖决定「要回归哪些」；批准基线决定「允许改哪些」。

### 只读事实索引与派发去重

| 能力 | 行为与边界 |
| --- | --- |
| 事实索引 `facts.mjs` | 只读、实时重建；仅用 Git 文件名与 `.cc-code/prd` 模块表；排除点文件/点目录、`.cc-code`、`AGENTS.md`、敏感路径；不读业务文件内容、不写文件、不缓存、不触发执行；输出模块码、依赖、写入路径、文件归属与反向影响 |
| 派发去重 `dispatch.mjs` | 派发前核对已批准契约、任务、基线、需求/设计/标准漂移、执行参数与 `mode` / `taskId` / `standardsHash`；同一任务以原子独占领取记录只允许一个会话（同一会话可重入，其他会话拒绝）；不按时间抢占活任务；正常 SessionEnd 自动释放，异常或记录损坏保守拒绝并需人工 `inspect` / `release` |

### 实测证据与历史预测

预检记录断言脚本的内容摘要。登记时只保留已批准断言的有效映射，历史脚本文件不删除。准备、实跑与收尾核对任务、标准、业务文件、检测清单、运行器和配置。改动输入后不能用旧结果交付。

历史通过记录只做影子验证，不用于跳测。实跑前生成输入指纹，完成后对照真实结果，预测不一致时撤销命中。报告区分完整实测与未完成，复用数为 0。缓存异常不影响真实验收结论。

### 前端视觉验收

功能通过不等于页面符合视觉规格；前端视觉验收独立进行，不以功能通过代替。

| 阶段 | 规则 |
| --- | --- |
| 标准与方案 | 核定标准的完整标准列出本次视觉规格；核定通过并自动接续后工作流启动，由独立检测员先写声明式 JSON 方案，不读实现、不启动应用 |
| 静态预检 | 工作流内核对静态路由，且每条路径同时覆盖 390×844、1440×900 两视口；通过后开发；预检失败撤销开发资格，已冻结方案保留摘要防替换，不删除全部凭证；动态路由与语义覆盖由检测员核对 |
| 实测 | 功能通过后由真实浏览器核对 CSS 计算值、坐标与尺寸（允许 1 CSS px 舍入误差）、相对布局、点击或填表，并生成 PNG |
| 独立审阅 | 检测员逐张审阅 PNG；缺浏览器、实测、截图或复核回执，或拒绝，均不放行 |
| 失败与交付 | 视觉失败记入任务失败账本，可提前交人；交付前复核再次核对图片摘要与复核回执；截图用安全测试数据，留在被忽略的本地运行目录；回执绑定证据，不是身份认证 |

### 交付前复核与报告

```text
 检测状态为「符合」 → 交付前复核 → 核对当前任务、批准范围与实测证据
   ├─ 一致 → 检测：符合
   └─ 不一致或已漂移 → 检测：过期（当前任务与实测证据不一致），停止交付
```

| 复核项 / 报告字段 | 说明 |
| --- | --- |
| 交付前复核 | 只在阶段为 `done`、结果「符合」时运行；核对批准契约与范围、`gate.json` 摘要、任务号与计划、检测脚本、检测清单、运行器、配置与实测计数；任何一项不一致都判过期 |
| 逐项断言 | `report.json` 的 `checks` 为每条断言给出 `{id, status}`，状态为 `pass` / `flaky` / `fail` / `unverified` |
| 失败历史 | `report.json` 的 `failureHistory` 保留最近 3 条 `{round,result,next,ids,inputHash,updatedAt}`，不含脚本内容；文字报告压缩为「第 N 轮 结果 → 下一步」 |
| 短指纹 | `report.json` 的 `inputHash` 是 64 位 sha256；文字报告的「验收指纹」显示其前 12 位 |

### 检测调度与并发边界

默认串行。只有**明确声明隔离**的检测脚本才可按配置并行。

检测结果概览：

| 结果 | 判定条件 | 是否算通过 |
| --- | --- | --- |
| 通过（PASS） | 首次执行满足全部预期 | 是 |
| `FLAKY` | 首次失败，自动重试一次后通过 | 不判 `FAIL`，但报告单列为「重试才通过（不稳定）」 |
| `FAIL` | 首次失败且重试仍失败 | 否，计入任务失败账本 |
| `UNVERIFIED` / `INCOMPLETE` | 脚本未运行、环境无法核实、输出不完整或脚本故障 | 否，既不算业务失败的红，也不算通过 |

| 项目 | 规则 |
| --- | --- |
| 默认并行度 | `check.parallelism` 默认 `1`，范围 `1..16`；值为 `1`、空、非整数、越界或无效时回到串行 |
| 隔离声明 | 只有脚本文件**第一行**独立写 `export const isolated = true;`（严格第一行、不能用注释，分号可有可无；导入从第二行起）才视为声明隔离 |
| 未声明隔离 | 保持独占串行，不与任何脚本重叠；不能为了快而假定隔离 |
| 隔离前提 | 独立数据、随机后缀、无共享全局状态，必要时使用独立应用实例与端口；只判断自己造的数据，不依赖列表第一项、总条数等全局状态 |
| 单个脚本隔离 | 每个脚本有单独临时目录与硬超时（默认 60 秒）；首次失败可重试一次，重试通过记为 `FLAKY`，再次失败记为 `FAIL`；超时清理整个进程组 |
| 耗时历史 | 只存脚本哈希对应的纯数字毫秒，用原子替换写入；缺失或损坏忽略；仅用于明确隔离的并行用例排序，不改变通过/失败判定 |
| 统计 | 缺失或空列表如实统计，不跳过测试 |

模块任务的并发由另一项配置控制：`workflow.concurrency` 默认 `auto`（CPU 核数减 2，限制在 1..16），与检测脚本并行度不是同一个配置。普通模块开发不承诺互相隔离的工作区。

### 项目里落什么

```text
 项目根/
 ├── CLAUDE.md                 只追加一行入口引用
 ├── .claude/settings.json     合并执行类入口权限白名单
 └── .cc-code/
     ├── CLAUDE.md             入口与宪法副本（不手改）
     ├── prd/_index.md         需求摘要、模块表、全局规则、项目命令
     ├── prd/<码>-<名>.md      功能点、断言、原型与测试标识、接口、规则
     ├── profile.json          项目配置（默认空对象，默认值跟随插件）
     ├── design.md             视觉数值（有前端才有）
     ├── plans/                已批准确认包存档
     ├── test/check/           共享检测库 + 每个模块的检测脚本、覆盖清单、运行脚本（提交）
     ├── status.md             进度（脚本生成，不入 git）
     ├── deploy.md             部署约定（首次部署按需生成）
     └── .runtime/             状态、门禁结果、失败账本、预检凭证、模块检查点等（不入 git）
```

**判据：代码能回答的不落盘。** 接口实现、数据表、目录结构以代码为准；只记代码说不出的：要做什么、页面长什么样、接口约定、为什么这么定、不做什么、项目命令。运行目录整体忽略提交，检测脚本目录属于永久资产，必须提交。

### 初始化：先预览，再确认，权限最小化

```text
 只读预览（不改任何文件、不写设置或权限）
   │
   ▼
 向开发者展示：将创建 / 追加 / 合并的文件与权限变更
   │
   ▼
 开发者明确确认
   │
   ▼
 执行初始化（可重复运行，零删除）
```

| 步骤 | 内容 |
| --- | --- |
| 建目录 | `.cc-code/prd/`、`.cc-code/test/check/`、`.cc-code/plans/`、`.cc-code/.runtime/` |
| 写入口 | `.cc-code/CLAUDE.md`（注入宪法）；根目录 `CLAUDE.md` 只追加一行引用，不改原有内容 |
| 忽略文件 | `.gitignore` 追加运行与依赖相关条目（如 `.cc-code/.runtime/`、`.cc-code/status.md`、`.codegraph/`、`node_modules/`） |
| 最小权限 | `.claude/settings.json` 只补缺失的 4 条执行类 Skill 允许项：`agent-mvp`、`agent-feature`、`agent-uiux`、`check-fix`；保留现有 allow / deny / ask 与其他设置，不扩宽授权；已被现有规则（含通配）覆盖或被 deny / ask 命中的不重复添加；文件不是合法 JSON 时跳过并提示 |
| 配置 | `.cc-code/profile.json` 仅在缺失时创建空对象，不冻结当时默认值 |
| 版本戳 | `.cc-code/.cc-code_version`；项目版本高于插件时拒绝处理 |

### 配置

读取优先级：环境变量 > 项目 `.cc-code/profile.json` > 插件默认值；使用时实时读取，无效值报告并退回默认。

| 配置项 | 默认 | 范围 / 取值 | 说明 |
| --- | --- | --- | --- |
| `workflow.concurrency` | `auto` | `auto` 或正整数 | 模块任务并发，`auto` 为 CPU 核数减 2，限制 1..16 |
| `workflow.fixRounds` | `3` | 1..10 | 累计失败上限含首次失败，旧值超过 3 按 3 执行，最多自动修复 2 次 |
| `workflow.scriptRounds` | `2` | 1..5 | 旧版兼容项；脚本重写共用任务失败上限 |
| `check.parallelism` | `1` | 1..16 | 同一模块内检测脚本并行度；仅明确隔离用例生效 |
| `check.timeoutSeconds` | `60` | 1..600 | 单个检测脚本硬超时（秒） |
| `check.startTimeoutSeconds` | `120` | 1..900 | 应用启动等待（秒） |
| `check.waitMs` | `10000` | 1000..60000 | 页面等待时间（毫秒） |
| `check.browserChannel` | `auto` | `auto` / `chrome` / `msedge` / `bundled` | 浏览器通道 |

---

## English

### Layers

```text
 You (developer)
  │  slash commands, one requirements confirmation, delivery authorization
  ▼
 ┌────────────────────────────────────────────────────────────┐
 │ Skills (entries)  15 entries selectable by user and model; calling is not authorization │  the only layer you touch
 ├────────────────────────────────────────────────────────────┤
 │ Main session  planning, interview, decisions, orchestration, small fixes, report │
 ├────────────────────────────────────────────────────────────┤
 │ Subagents  developer (code) · checker (scripts/verdict/acceptance) · runner (commands) │
 ├────────────────────────────────────────────────────────────┤
 │ Workflow  fixed loop: tests before code → develop → check → fix → finish │
 ├────────────────────────────────────────────────────────────┤
 │ Hooks + state script  stage injection, confirmation and ratification checks, stop guard; not model memory │
 ├────────────────────────────────────────────────────────────┤
 │ Scripts  requirement validation/write · static preflight · gate · failure ledger · fact index · dispatch de-duplication · config │
 ├────────────────────────────────────────────────────────────┤
 │ Project .cc-code/  requirements · assertions · check scripts · progress · config · runtime evidence │
 └────────────────────────────────────────────────────────────┘
```

### Who does what

| Role | What it is | Does | Does not |
| --- | --- | --- | --- |
| Main session | The Claude you talk to | Plan, interview, decide, orchestrate, small fixes, report | Does not run the gate, relax scripts, or count rounds itself |
| Developer | Subagent | Only after preflight passes, implement a module completely from requirements; fix per defect list | Does not change requirements, write tests, run checks, self-certify, or write outside task paths |
| Checker | Subagent | Write scripts only from full standards and assertion text; for frontend, first write declarative visual cases and independently review every image; triage failures; independently accept; diagnose root cause | Does not change business code or requirements; never relaxes assertions |
| Runner | Subagent | Run the given command at the project root and return output verbatim | Does not judge, modify, retry or install |
| Workflow | A fixed scripted flow | Control script generation, preflight, development, checking, fixing and finishing | Is not a model; cannot skip steps |
| Hooks | Scripts on session events | Inject the stage, block mid-chain stops, check the single requirements confirmation, ratification state and full standards | Do not call an LLM |

**Key judgment: the party who writes code (developer) and the party who judges it (checker) must be separate.** Certifying your own work is no acceptance.

### One requirements confirmation (checked by scripts, not just conversation)

```text
 Requirements confirmation package (candidate requirements)
   │
   ▼
 One human confirmation: developer reviews logic diagram, prototypes, scope table, open questions
   │  Approve once in plan mode or confirm the same draft in a separate reply in this chat
   │  Freeze: text hashes, project id, task id, chain, input file hashes
   │  This single confirmation authorizes automatic development and acceptance within the approved scope
   ▼
 Internal standard ratification: in the same submission the agent uses scripts to generate, recompute and ratify complete check standards from the frozen draft
   │  Save the complete standards for read-only review
   │  Any drift → reject ratification; keep stage and frozen draft unchanged
   │  Resume only if the task was authorized under the new rules and nothing has changed
   ▼
 Only after ratification are requirements / design written, the plan archived, the existing task ID retained and the approval baseline recorded, and execution parameters generated; continuation is automatic
```

| Step | What the developer must see | What happens after passing | What it explicitly does not do |
| --- | --- | --- | --- |
| The single human confirmation: business requirements | Logic diagram (pure-logic ASCII), prototypes (frontend changes require ASCII prototypes; visual-only changes show before/after or affected pages), scope table (script-generated change comparison and effort estimate, never hand-edited), open questions; bug-fix chain also includes the fix plan | Freeze the draft and hashes; plan mode uses one native `ExitPlanMode`; plain-chat fallback requires a separate `确认需求` or `需求没问题` in the current session, then runs `state.mjs submit <draft>` once; the same submission enters internal standard ratification | No requirement or business file writes, no development dispatch, no static preflight, and no additional human standard approval |
| Internal standard ratification (not a human confirmation) | The agent uses scripts to generate, recompute and ratify complete check standards from the frozen draft; content goes to `.cc-code/.runtime/standards.md` titled `# 检测标准`; `state.mjs standards` is read-only from ratification until reset or the next task | Only after ratification are requirements/design written, the plan archived, the existing task ID retained and the approval baseline recorded, execution parameters generated (`SUBMIT=ok`), and the workflow continued automatically; a failed or drifted ratification stops without changing business code | It is not an approval point and never asks the developer to confirm standards again; no business edits, no development dispatch |

3.0.1 has no second human standard approval. Plan mode exits once through native `ExitPlanMode`; the plain-chat fallback accepts only the current session: after the developer sends a separate `确认需求` or `需求没问题`, `state.mjs submit <draft>` runs exactly once; confirmations from another session or mixed into long messages do not carry over. Confirming requirements authorizes automatic development and acceptance within the approved scope; the only other human points are separate authorizations for commit, push, merge and deploy.

Internal ratification happens in the same submission: the agent uses scripts to generate and recompute complete check standards from the frozen draft and writes `.cc-code/.runtime/standards.md` (title `# 检测标准`); `state.mjs standards` is read-only; `standards` names only the internal ratification stage. On interruption, `state.mjs resume` only resumes ratification for a new-version approved task with no drift; 3.0.0 tasks that only froze an unexecuted draft cannot upgrade automatically and must be re-planned and confirmed once under the new rules.

File-tool boundary: `Write` / `Edit` / `NotebookEdit` writes are checked by hooks by stage, approved path, role and symlink; managed subagents cannot write outside the project, planning may write only the current stage's draft, file tools cannot write during ratification and both the frozen draft and standards are read-only, runner or blocked stages cannot write, and managed tasks do not write through symlinks. This covers file tools only and is not Bash-level or OS-level isolation.

The single human confirmation must show three elements:

| Element | Requirement |
| --- | --- |
| Logic diagram | Pure-logic ASCII, no functions or code |
| Prototype | Frontend changes require ASCII prototypes; visual-only changes (`agent-uiux`) also need affected-page prototypes or before/after mockups |
| Scope table | Script-generated change comparison and effort estimate; hand-editing numbers is forbidden |

### Fixed order after ratification

```text
 The single requirements confirmation passes
   │  Approve once in plan mode or confirm the same draft in a separate reply in this chat
   ▼
 Internal standard ratification: generate, recompute and ratify complete check standards from the frozen draft
   │  standards are read-only; only after ratification are requirement archives and parameters written
   ▼
 Automatic continuation: write requirements / design, archive plan, reuse the existing task ID and record the approval baseline
   │
   ▼
 Start the workflow: the checker drafts all formal tests and any applicable visual plan from the ratified standards
   │
   ▼
 Static preflight inside the workflow (fully static: no test run, no app start)
   │
   ├─ Fails → revoke development qualification → dispatch no business development → stop and hand back conservatively
   │           the frozen visual plan keeps its digest to prevent substitution; not all vouchers are deleted
   │
   └─ Passes → write a task-bound preflight voucher
              │
              ▼
        Develop or repair (only task-approved business write paths)
              │
              ▼
        Gate (prepare + run)
              │
              ├─ Pass → independent acceptance and finish → ready for PR
              └─ Fail → count in failure ledger → repair / rewrite script / diagnose / stop
```

Managed tasks preflight before development: the static-preflight voucher is bound to the task id; without a voucher for this task, or if business files changed before preflight, no business development is dispatched. A failed preflight revokes development qualification and stops the hand-back; the frozen visual plan keeps its digest to prevent substitution rather than deleting all vouchers.

Why the loop is not left to the model: a model skips steps and miscounts rounds; a flow written in scripts is reproducible and resumable.

### Cross-session resume and module checkpoints

| Case | How to resume |
| --- | --- |
| Same-session interruption | Resume by run id |
| During internal ratification | `state.mjs resume` only resumes ratification for a new-version approved task with no drift; 3.0.0 tasks that only froze an unexecuted draft cannot upgrade automatically and should be re-planned and confirmed once under the new rules |
| Cross-session, executing | The original `agent-*` resumes; only modules not handed over or with an invalid handoff are re-dispatched; the failure ledger is not reset |
| Cross-session, checking | Resume with `/cc-code:check-fix`; the failure ledger is not reset |

When a development module succeeds with no pending questions and no out-of-bounds change, the workflow dispatches `runner` to save `.runtime/checkpoint-<module-code>.json` through `spec.mjs checkpoint`. The checkpoint binds the task, approved contract, preflight scripts, answers and content digests of the module's write paths; it is used only to de-duplicate development dispatch: missing, corrupt or drifted checkpoints are re-dispatched. A checkpoint does not represent acceptance and must never skip preflight or regression.

### Static preflight

Static preflight checks "are there executable scripts that match the standards", not "is the feature correct".

| Result | Meaning |
| --- | --- |
| `MISSING` | No script for an assertion |
| `EMPTY` | No executable body after removing comments |
| `SYNTAX` | Node static syntax check fails |
| `WEAK` | Missing required check-library import, run entry, page/API access or assertion, or missing required check of test id, exact copy, error state, etc. |
| `STALE` | Standards changed but the script still carries an old hash |

It also checks approved scope and baseline, task id and build args, non-empty regression set, and requirement text rules. `VACUOUS` is not in static preflight; it is the gate's vacuity check: run the script before starting the app, and if it still passes, it may pass forever. Only a passing preflight writes a voucher; failure revokes development qualification, dispatches no business development and stops the hand-back, while the frozen visual plan keeps its digest to prevent substitution rather than deleting all vouchers, and never allows "start with gaps".

Frontend work, including visual-only changes, has a separate visual preflight: the ratified standards list visual specifications; after ratification the workflow continues automatically and the independent checker first writes declarative JSON visual cases; preflight inside the workflow checks static routes and that every path covers both 390×844 and 1440×900 viewports, then dispatches development. Dynamic routes and semantic coverage are checked by the checker, not by static preflight.

### Gate: prepare and run phases

The gate runs in two phases to avoid single subtask command timeouts.

```text
 Prepare: stop old app → install dependencies → register scripts → check coverage → vacuity check → zero-comment scan → build
    │
 Run: browser prep → start app → rerun scripts → red-then-green → stop app
    │
 Result: pass / script issues / failure / unverified / human required / install failed / build failed / port or start failed / config error
    │
    └─ Not passing → next step: fix code / rewrite scripts / diagnose / remove comments / stop and hand back
```

| Check | What it prevents |
| --- | --- |
| Register and lint scripts | Scripts that do not actually check required content such as test ids, quoted copy, error codes or status codes |
| Vacuity check | Fake scripts that pass with no app running and would pass forever |
| Zero comments | Any form of comment in generated source and tests (tool directives excluded) |
| Red-then-green | New assertions passing on the old version = weak script, or the feature already exists; never waived directly by the model |
| Hard timeout + retry | One hung script dragging down the round; timeout kills the whole process group; flaky results are reported as unstable |
| Coverage check | Assertions without scripts or an empty regression set |

The gate only returns results and the next step; it never edits business code for the developer.

### Failure ledger and stop condition

```text
 Gate or acceptance failure
   │
   ▼
 Read the task ledger under a lock and update
   │
   ├─ Failure 1 → dispatch repair
   ├─ Failure 2 → dispatch repair
   └─ Failure 3 → stop immediately · mark human required · no more repairs · no new budget
```

| Item | Rule |
| --- | --- |
| Key | Task id; falls back to plan key or default key when no task id exists |
| Scope | Shared across modules, stages, entries and sessions of the same task |
| Reset | Ordinary retry, resume, changing entries and cross-session stage resume never reset it; only an explicit developer reset clears it |
| Limit | Configured fix rounds can only lower the effective limit; the hard cap is always 3 failures |
| Counted | Business check failures, script issues, zero comments, install/build/start failures, passing only after repair, unverified, etc. |
| Excluded | Expected RED in red-then-green, which proves the old version fails and is not a task failure |
| Once locked | Any gate entry only reports the stopped state and human-required; it does not start the app, rewrite results or dispatch repairs |

### Red-then-green: GREEN is never waived by the model, environment failure is not business RED

Used only for new or changed assertions in `plan-feature` and `plan-debug`; `plan-mvp` has no old version and explicitly skips it.

| Step | Action |
| --- | --- |
| 1 | Record the pre-write commit position and ids of new/changed assertions at approval |
| 2 | When needed, check out the old version in a temporary git worktree and start it on another port |
| 3 | Run the new/changed assertions with the current check scripts |
| 4 | Only an explicit business assertion failure on the old version counts as expected RED. It does not consume a failure round. An exception is not RED. |
| 5 | A pass on the old version is GREEN. The checker tightens a weak script or records pre-existing behavior for human review. Neither counts as a pass. |
| 6 | Missing script, missing old commit, old app fails to start, timeout or script fault → UNVERIFIED; it is not RED, must never pose as RED, and is not passing |

Priority is GREEN > UNVERIFIED > MISSING > pass; only pass or explicit skip can finish. On the bug-fix chain, a fix assertion that turns green on the old version also triggers diagnosis and module suspension, preventing "it was always there" from counting as a fix.

### Reverse dependencies and approval baseline

```text
 Reverse dependency: from changed modules follow "who depends on it" backward → affected + indirect modules → exclude suspended modules
 Approval baseline: record allowed write paths and baseline when ratification passes and requirements and parameters are written → compare current scope and hashes at every preflight and gate start
```

| Case | Regression scope |
| --- | --- |
| Ordinary change | Changed-file modules + assertion-related modules + required regression modules + contract regression modules, plus their reverse dependencies |
| Missing dependency declaration, unknown module, unowned changed file, public-module change | Escalate to full regression over all non-suspended modules |

| Reconciliation | Behavior |
| --- | --- |
| Only files inside approved scope changed | Pass |
| Change outside approved scope, or unvouchered preflight business change | Reject: out of approved scope or business files changed before preflight |
| Uncommitted changes already existed before approval | Recorded in the baseline, not misjudged as this change's overreach |
| Requirement, standard, archived plan, contract or task id drifted | Reject continuation, preventing old approval from executing new content |

Reverse dependencies answer "what to regress"; the approval baseline answers "what may be changed".

### Read-only fact index and dispatch de-duplication

| Capability | Behavior and boundary |
| --- | --- |
| Fact index `facts.mjs` | Read-only and rebuilt live; uses only Git file names and the `.cc-code/prd` module table; excludes dotfiles/dot-directories, `.cc-code`, `AGENTS.md` and sensitive paths; reads no business file content, writes no file, caches nothing and triggers no execution; outputs module codes, dependencies, write paths, file ownership and reverse impact |
| Dispatch de-duplication `dispatch.mjs` | Before dispatch, verifies the approved contract, task, baseline, requirement/design/standard drift, execution arguments and `mode` / `taskId` / `standardsHash`; one atomic exclusive claim record allows only one session per task (the same session may re-enter, other sessions are denied); never preempts live tasks by time; auto-releases on a normal SessionEnd, while abnormal or corrupt records are denied conservatively and need manual `inspect` / `release` |

### Measured evidence and historical predictions

Preflight hashes the assertion scripts. Registration limits the active list to approved assertions without deleting historical scripts. Preparation, execution and completion check the task, standards, business files, script mapping, runner and configuration. A change to these inputs invalidates earlier results.

The cache runs in shadow mode. The gate fingerprints inputs before execution, then compares predictions with measured results and invalidates mismatches. No check is skipped. Reports distinguish a complete run from an incomplete one and show zero reuse. Cache errors cannot override actual acceptance results.

### Frontend visual acceptance

Functional passing does not mean the page matches the visual specification; frontend visual acceptance runs independently and is not replaced by functional passing.

| Stage | Rule |
| --- | --- |
| Standards and plan | The ratified standards list this task's visual specifications; after ratification the workflow continues automatically and the independent checker first writes a declarative JSON plan without reading implementation or starting the app |
| Static preflight | Inside the workflow checks static routes and that every path covers both 390×844 and 1440×900 viewports; development starts after passing; a failed preflight revokes development qualification, while the frozen plan keeps its digest to prevent substitution rather than deleting all vouchers; dynamic routes and semantic coverage are checked by the checker |
| Measurement | After functional passing, a real browser checks computed CSS values, coordinates and sizes (1 CSS px rounding tolerance), relative layout, click or form actions, and produces PNG images |
| Independent review | The checker reviews every PNG; missing browser, measurement, screenshot or review receipt, or a rejection, blocks passing |
| Failure and delivery | Visual failures count in the task failure ledger and may hand back early; pre-delivery verification rechecks image digests and the review receipt; screenshots use safe test data and stay in an ignored local runtime directory; receipts bind evidence, not identity authentication |

### Pre-delivery verification and report

```text
 Check state is compliant → pre-delivery verification → reconcile current task, approved scope and measured evidence
   ├─ Match → checks compliant
   └─ Mismatch or drift → checks stale (current task and measured evidence disagree), delivery blocked
```

| Check item / report field | Explanation |
| --- | --- |
| Pre-delivery verification | Runs only when the stage is `done` and the result is compliant; reconciles the approved contract and scope, `gate.json` digest, task id and plan, check scripts, check list, runner, configuration and measured counts; any mismatch makes it stale |
| Per-assertion checks | `checks` in `report.json` gives `{id, status}` for every assertion, with status `pass` / `flaky` / `fail` / `unverified` |
| Failure history | `failureHistory` in `report.json` keeps the latest 3 entries `{round,result,next,ids,inputHash,updatedAt}` without script content; the text report condenses them to "round N result → next" |
| Short fingerprint | `inputHash` in `report.json` is a 64-character sha256; the text report's "acceptance fingerprint" shows its first 12 characters |

### Check scheduling and concurrency boundary

Serial by default. Only **explicitly isolated** check scripts may run in parallel under configuration.

Check result overview:

| Result | Condition | Counts as passing? |
| --- | --- | --- |
| Pass (`PASS`) | First run satisfies all expectations | Yes |
| `FLAKY` | First run fails, one automatic retry passes | Not `FAIL`, but the report lists it separately as "passed only on retry (unstable)" |
| `FAIL` | First run and the retry both fail | No; counts in the task failure ledger |
| `UNVERIFIED` / `INCOMPLETE` | Script did not run, environment unverifiable, output incomplete or script fault | No; neither business RED nor passing |

| Item | Rule |
| --- | --- |
| Default parallelism | `check.parallelism` defaults to `1`, range `1..16`; `1`, empty, non-integer, out-of-range or invalid values all fall back to serial |
| Isolation declaration | Only a script whose **first line** is exactly `export const isolated = true;` (strict first line, no comment, semicolon optional; imports start on line two) is treated as declaring isolation |
| No declaration | Remains exclusively serial, overlapping no other script; never assume isolation for speed |
| Prerequisites for isolation | Independent data, random suffixes, no shared global state, separate app instances and ports when needed; judge only data created by the script, never rely on global state such as the first list item or total count |
| Per-script isolation | Each script has its own temp directory and hard timeout (default 60 seconds); a failed script gets one retry, marked `FLAKY` if it passes and `FAIL` if it fails again; timeout kills the whole process group |
| Timing history | Stores only pure-number milliseconds keyed by script hash, written atomically; missing or corrupt history is ignored; used only to order explicitly isolated parallel cases, never to change pass/fail verdicts |
| Statistics | Missing or empty lists are reported honestly; tests are never silently skipped |

Module task concurrency is a separate setting: `workflow.concurrency` defaults to `auto` (CPU cores minus 2, clamped to 1..16), distinct from check-script parallelism. Ordinary module development does not promise mutually isolated worktrees.

### What is stored in the project

```text
 project root/
 ├── CLAUDE.md                 a single appended entry reference line
 ├── .claude/settings.json     merged permission allowlist for execution entries
 └── .cc-code/
     ├── CLAUDE.md             entry and constitution copy (do not hand-edit)
     ├── prd/_index.md         summary, module table, global rules, project commands
     ├── prd/<code>-<name>.md  features, assertions, prototypes and test ids, endpoints, rules
     ├── profile.json          project config (empty object by default; defaults follow the plugin)
     ├── design.md             visual tokens (only when there is a frontend)
     ├── plans/                approved approval-package archive
     ├── test/check/           shared check library + each module's check scripts, covers list, runner (committed)
     ├── status.md             progress (script-generated, not in git)
     ├── deploy.md             deployment contract (generated on demand at first deploy)
     └── .runtime/             state, gate results, failure ledger, preflight vouchers, module checkpoints (not in git)
```

**Rule: do not persist what the code can answer.** Implementation, data tables and directory structure are answered by code; only record what code cannot say: what to do, what a page looks like, endpoint contracts, why decisions were made, what not to do, project commands. The runtime directory is ignored as a whole; the check-script directory is a permanent asset and must be committed.

### Initialization: preview first, confirm, minimize permissions

```text
 Read-only preview (creates or modifies no file, setting or permission)
   │
   ▼
 Show the developer: files and permission changes to create / append / merge
   │
   ▼
 Developer confirms explicitly
   │
   ▼
 Run initialization (repeatable, zero deletion)
```

| Step | Content |
| --- | --- |
| Directories | `.cc-code/prd/`, `.cc-code/test/check/`, `.cc-code/plans/`, `.cc-code/.runtime/` |
| Entry | `.cc-code/CLAUDE.md` (constitution injected); root `CLAUDE.md` only appends one reference line, preserving existing content |
| Ignore file | `.gitignore` appends runtime and dependency entries (e.g. `.cc-code/.runtime/`, `.cc-code/status.md`, `.codegraph/`, `node_modules/`) |
| Minimal permissions | `.claude/settings.json` only adds missing allow entries for the 4 execution skills: `agent-mvp`, `agent-feature`, `agent-uiux`, `check-fix`; preserves existing allow / deny / ask and other settings without widening authorization; entries already covered by existing rules (including wildcards) or hit by deny / ask are not duplicated; invalid JSON is skipped with a warning |
| Config | `.cc-code/profile.json` is created as an empty object only when missing, so defaults keep following the plugin |
| Version stamp | `.cc-code/.cc-code_version`; refuses processing when the project version is newer than the plugin |

### Configuration

Priority: environment variables > project `.cc-code/profile.json` > plugin defaults; read in real time and invalid values are reported and fall back to defaults.

| Key | Default | Range / values | Notes |
| --- | --- | --- | --- |
| `workflow.concurrency` | `auto` | `auto` or positive integer | Module task concurrency; `auto` is CPU cores minus 2, clamped to 1..16 |
| `workflow.fixRounds` | `3` | 1..10 | The first failure counts. Values above 3 are capped at 3, allowing at most two automatic repairs. |
| `workflow.scriptRounds` | `2` | 1..5 | Legacy setting. Script rewrites share the task failure limit. |
| `check.parallelism` | `1` | 1..16 | Check-script parallelism within a module; only explicitly isolated cases use it |
| `check.timeoutSeconds` | `60` | 1..600 | Hard timeout per check script (seconds) |
| `check.startTimeoutSeconds` | `120` | 1..900 | App start wait (seconds) |
| `check.waitMs` | `10000` | 1000..60000 | Page wait (milliseconds) |
| `check.browserChannel` | `auto` | `auto` / `chrome` / `msedge` / `bundled` | Browser channel |

---

[← 上一页：三条链路](03-chains.md) | [返回目录](README.md) | [下一页：Skill 与 Agent →](05-skills-agents.md)
