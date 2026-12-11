# 实现方式 · How it works

## 中文

### 分层

```
 你（开发者）
  │  斜杠命令
  ▼
 ┌─────────────────────────────────────────────────────────┐
 │ Skill（命令）   plan-* · agent-* · check-fix · 辅助命令    │  人只碰这一层
 ├─────────────────────────────────────────────────────────┤
 │ 主会话   规划、访谈、决策、编排、小修复、写报告            │
 ├─────────────────────────────────────────────────────────┤
 │ 子 Agent  dev（写代码）· checker（写/判脚本）· runner（跑命令）│
 ├─────────────────────────────────────────────────────────┤
 │ 工作流    开发 → 检测 → 修复 → 收尾 的循环（脚本控制）      │
 ├─────────────────────────────────────────────────────────┤
 │ 钩子 + 状态脚本   阶段注入与拦截，不靠模型记忆              │
 ├─────────────────────────────────────────────────────────┤
 │ 脚本    需求检查与写入 · gate 检测 · 配置 · 零注释扫描       │
 ├─────────────────────────────────────────────────────────┤
 │ 项目 .cc-code/   需求 · 断言 · 检测脚本 · 进度 · 配置       │
 └─────────────────────────────────────────────────────────┘
```

### 谁负责什么

| 角色 | 是什么 | 做什么 | 不做什么 |
| --- | --- | --- | --- |
| 主会话 | 你正在对话的 Claude | 规划、访谈、决策、编排、小修复、写报告 | 不自己跑 gate、不读检测脚本、不数轮数 |
| dev | 子 agent | 按模块需求一次完整实现；按不符合清单修 | 不改需求、不写测试、不跑检测、不装不跑 |
| checker | 子 agent | 只按断言原文写脚本；判定失败原因；诊断根因 | 不改业务代码、不改需求、不放宽断言 |
| runner | 子 agent | 在项目根原样运行给定命令并交回输出 | 不判断、不修改、不重试 |
| 工作流 | 一段固定流程的脚本 | 控制开发 → 检测 → 修复 → 收尾的循环 | 不是模型，不会跳步骤 |
| 钩子 | 会话事件上的脚本 | 注入阶段、拦住中途停下、提交前检查确认包 | 不调用 LLM |

**关键判断：写代码的人（dev）和判定结果的人（checker）必须分开。** 自己证明自己做完了，等于没有验收。

### 执行工作流

主会话只做两件事：**调一次工作流、写报告**。循环本身在脚本里。

```
 主会话：拿到参数 → 调一次工作流 → 等完成 → 原样转述报告
                       │
 工作流 ───────────────┼──────────────────────────────────────────────
                       ▼
              开发：dev 写代码  ║  checker 只写脚本
                       │   （各自领取任务单，任务单自带断言原文）
                       ▼
                 ┌─► 检测（gate）
                 │     │
                 │     ├─ 通过 → 收尾：改状态、记指纹、写报告
                 │     ├─ 脚本不合格 → 检测员重写（按 gate 的下一步）
                 │     ├─ 失败 → 判定 → 修复（轮数有上限）
                 │     ├─ 先红后绿异常 → 检测员诊断
                 │     └─ 停止条件 → 收尾为未通过
                 └─────┘
```

为什么循环不交给模型：模型会跳步骤、自己数错轮数；流程写进代码才可复现、可续跑。

### gate：一条命令做完检测

```
 准备段：安装依赖 → 登记并核对脚本 → 空环境反证 → 零注释 → 构建
    │
 检测段：启动应用 → 串行跑脚本（每个有硬超时）→ 先红后绿 → 停应用
    │
 结果行：通过 / 脚本不合格 / 失败 / 先红后绿异常 / 安装失败 / 构建失败 / 应用起不来
    │
    └─ 不通过 → 下一步：修代码 / 重写脚本 / 诊断 / 删注释 / 停止
```

| 检查 | 防的是什么 |
| --- | --- |
| 登记并核对脚本 | 脚本是否真的校验了断言里的 testid、「」文案、错误码、状态码 |
| 空环境反证 | 应用不在时仍通过 = 永远通过的假脚本 |
| 零注释 | 生成项目里出现任何形式的注释 |
| 先红后绿 | 新断言在旧版本上也通过 = 脚本太松，或功能早已存在 |
| 硬超时 + 失败重试 | 单个脚本卡住拖垮整轮；偶发失败被标为不稳定 |

### 项目里落什么

```
 项目根/
 ├── CLAUDE.md                 只追加一行入口
 ├── .claude/settings.json     合并权限白名单
 └── .cc-code/
     ├── CLAUDE.md             入口与宪法
     ├── prd/_index.md         需求摘要、模块表、全局规则、项目命令
     ├── prd/<码>-<名>.md      功能点、断言、原型与 testid、接口、规则
     ├── profile.json          项目配置（并发、轮数、超时、技术栈默认值）
     ├── design.md             视觉数值（有前端才有）
     ├── plans/                已批准的确认包存档
     ├── test/check/           check-lib 共用库 + 每个模块的检测脚本
     ├── status.md             进度（脚本生成，不入 git）
     └── .runtime/             状态与检测中间产物（不入 git）
```

**判据：代码能回答的不落盘。** 接口实现、数据表、目录结构以代码为准；只记代码说不出的：要做什么、页面长什么样、接口约定、为什么这么定、不做什么、项目命令。

### 配置

| 层级 | 来源 | 优先级 |
| --- | --- | --- |
| 个人 / 本机 | 环境变量 | 最高 |
| 项目 | `.cc-code/profile.json`（入 git，团队共享） | 中 |
| 插件默认 | 插件内置默认值 | 最低 |

改了下一步就生效；运行中以 gate 当时读到的值为准。

可配置项包括：并发上限、修复轮数、重写脚本次数、检测超时、等待上限、浏览器通道、技术栈默认值。

### 三条机器闸门的原理

| 闸门 | 做法 |
| --- | --- |
| 空环境反证 | 启动应用前，把地址指向没人监听的端口，先跑一遍脚本；仍通过 = 没请求被测应用 |
| 先红后绿 | 在批准前的旧版本上跑新增/改动断言的当前脚本，应当失败；旧版本也通过则判为脚本太松或功能早已存在 |
| 零注释 | 扫描器解析源码与测试，任何形式的注释都判不合格；工具指令不算 |

## English

### Layers

```
 You (developer)
  │  slash commands
  ▼
 ┌─────────────────────────────────────────────────────────┐
 │ Skills (commands)  plan-* · agent-* · check-fix · extras  │  the only layer you touch
 ├─────────────────────────────────────────────────────────┤
 │ Main session  planning, interview, decisions, orchestration, small fixes, report │
 ├─────────────────────────────────────────────────────────┤
 │ Subagents  dev (code) · checker (scripts/verdict) · runner (commands)            │
 ├─────────────────────────────────────────────────────────┤
 │ Workflow  the build → check → fix → finish loop (script-controlled)              │
 ├─────────────────────────────────────────────────────────┤
 │ Hooks + state script  inject and intercept the stage; not model memory          │
 ├─────────────────────────────────────────────────────────┤
 │ Scripts  requirement validation/write · gate · config · zero-comment scanner    │
 ├─────────────────────────────────────────────────────────┤
 │ Project .cc-code/  requirements · assertions · check scripts · progress · config │
 └─────────────────────────────────────────────────────────┘
```

### Who does what

| Role | What it is | Does | Does not |
| --- | --- | --- | --- |
| Main session | The Claude you talk to | Plan, interview, decide, orchestrate, small fixes, report | Does not run the gate, read check scripts or count rounds itself |
| dev | Subagent | Implement a module completely from its requirements; fix per defect list | Does not change requirements, write tests, run checks, install or start |
| checker | Subagent | Write scripts only from assertion text; triage failures; diagnose root cause | Does not change business code or requirements, never relaxes assertions |
| runner | Subagent | Run the given command at the project root and return output verbatim | Does not judge, modify or retry |
| Workflow | A fixed scripted flow | Control the build → check → fix → finish loop | Is not a model; cannot skip steps |
| Hooks | Scripts on session events | Inject the stage, block mid-chain stops, validate the package before submission | Do not call an LLM |

**Key judgment: the party who writes code (dev) and the party who judges it (checker) must be separate.** Certifying your own work is no acceptance.

### Execution workflow

The main session does exactly two things: **invoke the workflow once, and write the report**. The loop itself lives in scripts.

```
 Main session: get args → invoke the workflow once → wait → relay the report verbatim
                       │
 Workflow ─────────────┼──────────────────────────────────────────────
                       ▼
              Build: dev writes code  ║  checker only writes scripts
                       │   (each claims its own task sheet, which carries the assertion text)
                       ▼
                 ┌─► Check (gate)
                 │     │
                 │     ├─ pass → finish: update state, record fingerprints, write report
                 │     ├─ weak scripts → checker rewrites (per the gate's next step)
                 │     ├─ failure → triage → fix (bounded rounds)
                 │     ├─ red-then-green anomaly → checker diagnoses
                 │     └─ stop condition → finish as failed
                 └─────┘
```

Why the loop is not left to the model: a model skips steps and miscounts rounds; a flow written in code is reproducible and resumable.

### gate: the whole check stage in one command

```
 Prepare: install deps → register and lint scripts → vacuity check → zero-comment scan → build
    │
 Run: start app → run scripts serially (hard timeout each) → red-then-green → stop app
    │
 Result: pass / weak scripts / failure / red-then-green anomaly / install failed / build failed / app down
    │
    └─ not passing → next step: fix code / rewrite scripts / diagnose / remove comments / stop
```

| Check | What it prevents |
| --- | --- |
| Register and lint scripts | Scripts that do not actually check the assertion's test ids, quoted copy, error codes or status codes |
| Vacuity check | Fake scripts that pass with no app running and would pass forever |
| Zero comments | Any form of comment in generated projects |
| Red-then-green | New assertions passing on the old version = weak script, or the feature already exists |
| Hard timeout + retry | One hung script dragging down the round; flaky failures marked as unstable |

### What is stored in the project

```
 project root/
 ├── CLAUDE.md                 a single appended entry line
 ├── .claude/settings.json     merged permission allowlist
 └── .cc-code/
     ├── CLAUDE.md             entry and constitution
     ├── prd/_index.md         summary, module table, global rules, project commands
     ├── prd/<code>-<name>.md  features, assertions, prototypes and test ids, endpoints, rules
     ├── profile.json          project config (concurrency, rounds, timeouts, stack defaults)
     ├── design.md             visual tokens (only when there is a frontend)
     ├── plans/                approved approval-package archive
     ├── test/check/           shared check-lib + each module's check scripts
     ├── status.md             progress (script-generated, not in git)
     └── .runtime/             state and check intermediates (not in git)
```

**Rule: do not persist what the code can answer.** Implementation, data tables and directory structure are answered by code; only record what code cannot say: what to do, what a page looks like, endpoint contracts, why decisions were made, what not to do, project commands.

### Configuration

| Level | Source | Priority |
| --- | --- | --- |
| Personal / machine | Environment variables | Highest |
| Project | `.cc-code/profile.json` (in git, team-shared) | Middle |
| Plugin default | Built-in defaults | Lowest |

Changes take effect on the next step; during a run the values read by the gate win.

Configurable items include: concurrency limit, fix rounds, script-rewrite count, check timeout, wait limit, browser channel and stack defaults.

### How the three machine gates work

| Gate | How |
| --- | --- |
| Vacuity check | Before starting the app, point the address at a port nobody listens on and run the scripts once; still passing = it never requests the app |
| Red-then-green | Run the new/changed assertions' current scripts on the pre-approval version; they must fail; passing there means a weak script or a pre-existing feature |
| Zero comments | A scanner parses source and test code; any form of comment fails; tool directives do not count |
