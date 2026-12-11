# Skill 与 Agent · Skills and agents

## 中文

### Skill（命令）

Skill 是你直接调用的斜杠命令。按用途分三组。

**主链路（三条）**

| 命令 | 谁运行 | 做什么 |
| --- | --- | --- |
| `/cc-code:plan-mvp` | 开发者 | 新项目入口：规划模式里把想法切成模块、功能点、断言与页面原型，交你确认；批准后自动开发、检测、修复 |
| `/cc-code:plan-feature` | 开发者 | 加功能 / 改功能 / 改风格入口：读现有代码与需求、找冲突、只改受影响模块；批准后自动开发、回归、修复 |
| `/cc-code:plan-debug` | 开发者 | 修错误入口：定位问题、算影响范围、写回归断言与修复方案；批准后自动修复并证明复现与修好 |

**执行（批准后自动，也可在对应阶段手动续跑）**

| 命令 | 谁运行 | 做什么 |
| --- | --- | --- |
| `/cc-code:agent-mvp` | 自动 | 按模块并发开发全部模块，同时写检测脚本 |
| `/cc-code:agent-feature` | 自动 | 只开发受影响模块，为新增/改动断言写脚本 |
| `/cc-code:agent-uiux` | 自动 | 只改视觉时：按新 design 重生成主题、调整受影响页面 |
| `/cc-code:check-fix` | 自动 / 手动 | 检测与修复；中断后在「检测中」阶段续跑 |

**辅助**

| 命令 | 做什么 |
| --- | --- |
| `/cc-code:init` | 建 `.cc-code/`、项目入口、权限白名单、版本戳；可重复运行，零删除 |
| `/cc-code:pr` | 检测通过后交付：规范 commit、推送功能分支、带描述建合并请求 |
| `/cc-code:deploy` | 按部署契约上线、冒烟，可回滚 |
| `/cc-code:version` | 只读核对插件 / 项目 / 线上三处版本 |
| `/cc-code:just-do-it` | 小改动一句话直通，不规划不检测 |
| `/cc-code:login_auto` | 一套现成登录注册方案：密码 / 谷歌 / 邮箱验证码 + 改密 |
| `/cc-code:project_resume` | 扫描代码库，写一段项目介绍 |
| `/cc-code:short` | 简单问题只回一句话（≤50 字） |

### Agent（子角色）

| Agent | 模型 | 工具 | 职责 | 边界 |
| --- | --- | --- | --- | --- |
| `cc-code:dev` | sonnet | Read / Write / Edit / Bash / Glob / Grep | 按模块需求一次完整实现；按不符合清单只改代码 | 不改需求与检测脚本，不写测试、不跑检测、不装不跑 |
| `cc-code:checker` | sonnet | Read / Write / Edit / Bash / Glob / Grep / codegraph | 只按断言原文写脚本；判定失败原因；诊断根因 | 不改业务代码与需求，不放宽断言 |
| `cc-code:runner` | haiku | Bash | 在项目根原样运行给定命令并交回输出 | 不判断、不修改、不重试 |

> 子 agent 必须用 `cc-code:dev` / `cc-code:checker` / `cc-code:runner` 类型；不用 `general-purpose`，因为它首轮会装入全部工具说明，开销大得多。

### References（规则，唯一出处）

| 文件 | 作用 |
| --- | --- |
| `chain.md` | 主会话共用规则：总流程、阶段、文件写入、需求格式、确认包、访谈、并发 |
| `execute.md` | 执行命令共用步骤：调工作流、按状态处理、写四段报告 |
| `plan-rules.md` | 确认包自查规则与补丁写法 |
| `assertions.md` | 写断言的检查清单 |
| `frontend.md` | 前端默认值、技术栈与视觉三旋钮、去 AI 味清单 |
| `chain.workflow.js` | 执行链路：开发 → 检测 → 修复 → 收尾 |
| `build.workflow.js` | 开发 + 写检测脚本 |
| `fix.workflow.js` | 判定 + 修复 / 诊断 |

### Scripts（脚本，能力落在机器上）

| 脚本 | 职责 |
| --- | --- |
| `state.mjs` | 阶段的唯一写者；入口校验；生成进度；提交确认包 |
| `spec.mjs` | 确认包检查与写入；需求格式检查；模块 JSON；工作流参数；脚本核对；规划资料一次拿全 |
| `check-scope.sh` | gate 检测、收尾、范围与断言差异、登记、先红后绿、浏览器准备 |
| `profile.mjs` | 配置查看 / 修改 / 注入 |
| `comments.mjs` | 零注释扫描 |
| `init.sh` | 建目录、入口、权限白名单、配置、版本戳 |
| `version.sh` | 版本比较 |

### Templates（模板）

| 文件 | 用途 |
| --- | --- |
| `CLAUDE.md` | 生成项目的入口与宪法 |
| `prd-index.md` | 需求总览模板 |
| `prd-module.md` | 模块需求模板 |
| `design.md` | 视觉数值模板 |
| `plan.md` | 确认包模板 |
| `check-lib.mjs` | 检测脚本共用库（api / page / freshApp / expect / run） |
| `run.sh` | 检测脚本运行入口 |

## English

### Skills (commands)

Skills are the slash commands you call. They fall into three groups.

**Main chains (three)**

| Command | Run by | What it does |
| --- | --- | --- |
| `/cc-code:plan-mvp` | Developer | New-project entry: in plan mode, split the idea into modules, features, assertions and page prototypes for approval; after approval it builds, checks and fixes automatically |
| `/cc-code:plan-feature` | Developer | Add / change a feature or the visual design: read existing code and requirements, find conflicts, change only affected modules; then build, regress, fix |
| `/cc-code:plan-debug` | Developer | Bug-fix entry: locate the problem, compute impact, write a regression assertion and a fix plan; then fix and prove reproduction and resolution |

**Execution (automatic after approval; can also resume manually in the right stage)**

| Command | Run by | What it does |
| --- | --- | --- |
| `/cc-code:agent-mvp` | Automatic | Build all modules in parallel and write check scripts at the same time |
| `/cc-code:agent-feature` | Automatic | Build only affected modules; write scripts for new/changed assertions |
| `/cc-code:agent-uiux` | Automatic | Visual-only changes: regenerate the theme from the new design and adjust affected pages |
| `/cc-code:check-fix` | Automatic / manual | Checking and fixing; resumes in the checking stage after an interruption |

**Auxiliary**

| Command | What it does |
| --- | --- |
| `/cc-code:init` | Create `.cc-code/`, the project entry, permission allowlist and version stamp; repeatable, never deletes |
| `/cc-code:pr` | Deliver after checks pass: conventional commit, push a feature branch, open a pull request with a description |
| `/cc-code:deploy` | Deploy per the deployment contract, smoke test, roll back on failure |
| `/cc-code:version` | Read-only comparison of plugin / project / live versions |
| `/cc-code:just-do-it` | Small changes in one sentence, no planning and no checking |
| `/cc-code:login_auto` | A ready-made login/signup setup: password / Google / email code + password change |
| `/cc-code:project_resume` | Scan the codebase and write a project introduction |
| `/cc-code:short` | Answer a simple question in one sentence (≤50 characters) |

### Agents (sub-roles)

| Agent | Model | Tools | Responsibility | Boundary |
| --- | --- | --- | --- | --- |
| `cc-code:dev` | sonnet | Read / Write / Edit / Bash / Glob / Grep | Implement a module completely from its requirements; fix per the defect list | Does not change requirements or check scripts, write tests, run checks, install or start |
| `cc-code:checker` | sonnet | Read / Write / Edit / Bash / Glob / Grep / codegraph | Write scripts only from assertion text; triage failures; diagnose root cause | Does not change business code or requirements; never relaxes assertions |
| `cc-code:runner` | haiku | Bash | Run the given command at the project root and return output verbatim | Does not judge, modify or retry |

> Subagents must use the `cc-code:dev` / `cc-code:checker` / `cc-code:runner` types; never `general-purpose`, which loads all tool descriptions on the first turn and costs far more.

### References (rules, single source of truth)

| File | Purpose |
| --- | --- |
| `chain.md` | Shared main-session rules: overall flow, stages, file writes, requirement format, approval package, interview, concurrency |
| `execute.md` | Shared execution steps: invoke the workflow, handle status, write the four-part report |
| `plan-rules.md` | Approval-package self-check rules and patch format |
| `assertions.md` | Checklist for writing assertions |
| `frontend.md` | Frontend defaults, stack and three visual knobs, anti-AI-slop checklist |
| `chain.workflow.js` | Execution chain: build → check → fix → finish |
| `build.workflow.js` | Build + write check scripts |
| `fix.workflow.js` | Triage + fix / diagnose |

### Scripts (capability lives in the machine)

| Script | Responsibility |
| --- | --- |
| `state.mjs` | The only writer of the stage; entry validation; progress; submit the approval package |
| `spec.mjs` | Validate and write the approval package; requirement-format checks; module JSON; workflow args; script lint; all planning context in one command |
| `check-scope.sh` | gate checks, finish, scope and assertion diff, register, red-then-green, browser preparation |
| `profile.mjs` | View / set / inject configuration |
| `comments.mjs` | Zero-comment scanner |
| `init.sh` | Create directories, entry, permission allowlist, config, version stamp |
| `version.sh` | Version comparison |

### Templates

| File | Purpose |
| --- | --- |
| `CLAUDE.md` | Entry and constitution for generated projects |
| `prd-index.md` | Requirement overview template |
| `prd-module.md` | Module requirement template |
| `design.md` | Visual token template |
| `plan.md` | Approval-package template |
| `check-lib.mjs` | Shared check-script library (api / page / freshApp / expect / run) |
| `run.sh` | Check-script runner |
