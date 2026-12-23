# Skill 与 Agent · Skills and agents

## 中文

### Skill（入口）

15 个入口全部支持**双调用**：既可以由开发者输入 `/cc-code:<名称>` 调用，也可以由模型按场景选中。**调用不等于授权**：加载技能本身没有副作用——不会因为加载就启动执行、派子任务、写状态、写业务文件或注入运行配置；真正动作必须满足各入口自己的确认与授权边界。

**主链路规划（三条）**

| 命令 | 谁运行 | 做什么 | 授权与副作用边界 |
| --- | --- | --- | --- |
| `/cc-code:plan-mvp` | 开发者 | 新项目入口：规划模式里把想法切成模块、功能点、断言与页面原型，交你一次确认需求；核定通过后自动接续，由检测员按核定标准制定正式测试与适用视觉方案，工作流内预检后开发、检测与独立验收 | 需明确规划意图且当前无进行中任务；确认与核定前不写业务文件、不派开发；无第二次人工标准审批 |
| `/cc-code:plan-feature` | 开发者 | 加功能 / 改功能 / 改视觉入口：读现有代码与需求、找冲突、只改受影响模块；一次确认需求并核定通过后自动接续，工作流内预检后开发、回归、独立验收 | 同上；已有代码时先从代码整理模块表，只写涉及模块；确认包含逻辑 ASCII、原型 ASCII、范围表，纯视觉改动也给受影响页面原型或改前/改后示意 |
| `/cc-code:plan-debug` | 开发者 | 修错误入口：定位问题、算影响范围、写回归断言与修复方案；一次确认需求并核定通过后自动接续，工作流内预检后修复并证明复现与修好 | 同上；额外给出问题位置、原因、改法、影响范围与回归断言 |

**执行（核定通过后输出 `SUBMIT=ok`。已有执行参数时直接派发工作流，不再调用执行入口；缺参数或中断时才按提示使用对应入口。同会话可按运行号恢复，跨会话按阶段恢复）**

| 命令 | 谁运行 | 做什么 | 授权与副作用边界 |
| --- | --- | --- | --- |
| `/cc-code:agent-mvp` | 核定通过后 / 执行中阶段续跑 | 按核定标准生成正式检测脚本与适用视觉方案并在工作流内预检，再按模块并发开发全部模块，完成门禁、独立验收、修复与收尾 | 只在核定通过后或阶段续跑时由脚本进入；未授权时拒绝执行 |
| `/cc-code:agent-feature` | 核定通过后 / 执行中阶段续跑 | 按核定标准为新增或改动断言生成脚本与适用视觉方案并在工作流内预检，只开发受影响模块，完成回归、先红后绿、独立验收与收尾 | 同上；按批准范围开发 |
| `/cc-code:agent-uiux` | 核定通过后 / 执行中阶段续跑 | 只改视觉时：按核定标准在工作流内生成声明式视觉方案并预检，按新 `design.md` 重新生成主题、调整受影响页面的长相，完成检测与收尾 | 仅用于纯视觉改动；不改功能与测试标识；确认包仍须给出受影响页面原型或改前/改后示意 |
| `/cc-code:check-fix` | 核定通过后 / 「检测中」阶段续跑 | 执行修错链路，或在检测中阶段续跑同一任务：按核定标准在工作流内生成脚本并预检、按修复方案修、门禁、独立验收、先红后绿与失败账本控制 | 核定通过后进入检测中；可跨会话继续同一任务，不重置失败账本；第 3 次失败立即停止交人 |

> 跨会话续跑按阶段：内部核定中用 `state.mjs resume` 仅续核新版已批准且无漂移任务；3.0.0 仅冻结未授权执行的旧待批任务不能自动升级，应重新规划并按新规则确认一次；执行中由原 `agent-*` 恢复，仅重派未交接或交接失效的模块；检测中用 `/cc-code:check-fix`；失败账本不重置；同会话可按运行号恢复。

**交付与辅助（八个）**

| 命令 | 做什么 | 授权与副作用边界 |
| --- | --- | --- |
| `/cc-code:init` | 初始化 `.cc-code/`、项目入口、`.gitignore`、权限白名单与版本戳 | 先只读预览将写入或合并的内容与权限，需开发者明确确认；可重复运行，不删除；项目版本高于插件时拒绝 |
| `/cc-code:pr` | 准备分支、规范提交、推送与合并请求 | 先展示动作清单，需明确确认；不直接改主分支、不强推、不擅自合并 |
| `/cc-code:deploy` | 按部署约定执行部署 | 先展示部署约定、目标与变更，需明确确认；生产部署、迁移、域名、删除、回滚逐项单独确认 |
| `/cc-code:version` | 只读核对插件 / 项目 / 线上版本并给建议 | 只读；不自动升级、不自动运行 init、不改文件 |
| `/cc-code:just-do-it` | 把一句需求在确认后路由到合适规划入口 | 只分流：不直接开发、不跳过需求确认与独立验收；确认后转 `plan-feature` 或 `plan-debug` |
| `/cc-code:login_auto` | 只读盘点并整理一套登录注册方案（密码 / 谷歌 / 邮箱验证码 + 改密） | 只读整理，不写文件；明确确认改动清单并同意转规划后，才交 `plan-feature`；不适用于非 Supabase 认证项目 |
| `/cc-code:project_resume` | 读取代码库并写一段项目介绍或汇报当前进度 | 只读，不写文件、不推进任务、不执行 |
| `/cc-code:short` | 简单问题只回一句话（≤50 字） | 只读回答，不构成文件、任务或命令授权 |

> 三条主链路之外没有第四条捷径：`just-do-it` 只负责路由；`agent-uiux` 不改变功能和测试标识；`pr` 与 `deploy` 在交付链路之后单独触发，链路结束时停在「待 pr」，不会自动提交、推送、合并或部署。

### Agent（子角色）

| Agent | 模型 | 工具 | 职责 | 边界 |
| --- | --- | --- | --- | --- |
| `cc-code:dev` | sonnet | Read / Write / Edit / Bash / Glob / Grep | 只在全量脚本生成且静态预检通过后，按模块需求一次完整实现；按不符合清单只改业务代码 | 不改需求文件、不写测试、不跑检测、不自证通过、不越出任务写入路径 |
| `cc-code:checker` | sonnet | Read / Write / Edit / Bash / Glob / Grep / codegraph | 只按完整标准与断言原文写脚本；前端先写声明式视觉方案并逐图独立审阅 PNG；判定失败原因；独立验收；诊断根因（含旧版 GREEN 诊断） | 不改业务代码与需求，不放宽断言，不采信任何人的完成声明 |
| `cc-code:runner` | haiku | Bash | 在项目根原样运行任务单给出的命令（含工作流派发的模块检查点落盘）并交回要求输出 | 不判断、不修改、不重试、不安装、不绕过 |

> 子 agent 使用专用 `cc-code:dev` / `cc-code:checker` / `cc-code:runner` 类型并限制工具，不加载无关项目说明，避免使用 `general-purpose` 这类全工具角色。

### References（规则，唯一出处）

| 文件 | 作用 |
| --- | --- |
| `chain.md` | 主会话共用规则：总流程、阶段、文件写入、需求格式、确认包、访谈、并发 |
| `execute.md` | 执行命令共用步骤：调工作流、按状态处理、写四段报告 |
| `plan-rules.md` | 确认包自查规则与补丁写法 |
| `assertions.md` | 写断言的检查清单 |
| `frontend.md` | 前端默认值、技术栈与视觉方向、去模板化清单 |
| `chain.workflow.js` | 执行链路：工作流内检测员生成脚本与适用视觉方案 → 预检 → 开发 → 检测（功能通过后视觉实测与独立审阅）→ 修复 → 收尾 |
| `build.workflow.js` | 开发 + 写检测脚本的顺序与隔离、注释约束 |
| `fix.workflow.js` | 判定 + 修复 / 诊断 |

### Scripts（脚本，能力落在机器上）

| 脚本 | 职责 |
| --- | --- |
| `state.mjs` | 任务状态、一次需求确认提交、内部标准核定（`standards` 在核定中及应用后可只读查看当前任务的标准，直到重置或新任务开始）、`resume` 续核、阶段推进、需要人标记与复位 |
| `facts.mjs` | 只读事实索引：仅用 Git 文件名与模块表输出模块、依赖、文件归属与反向影响；不读业务内容、不写文件、不缓存 |
| `spec.mjs` | 计划拼装、核定通过后写入需求存档与参数、静态预检、回归范围、门禁启动、模块检查点 `checkpoint`、交付前 `gate-proof` 复核、报告文字 |
| `check-scope.sh` | 范围清单、门禁准备 / 运行、先红后绿、收尾与报告 |
| `profile.mjs` | 配置查看 / 修改 / 校验 |
| `comments.mjs` | 零注释扫描 |
| `init.sh` | 建目录、入口、忽略项、权限白名单、配置、版本戳 |
| `version.sh` | 版本比较 |
| `inject-constitution.mjs` | 把根宪法机械注入生成项目 |
| `admin-base.sh` | 管理端基座辅助 |
| `lib/plan-gate.mjs` | 一次需求确认的检查、冻结、内部标准核定与推进 |
| `lib/dispatch.mjs` | 派发前校验批准契约与执行参数；同一任务原子独占领取、拒绝其他会话重复派发；`inspect` / `release` 人工核对 |
| `lib/standards.mjs` | 核定标准路径（`.cc-code/.runtime/standards.md`，标题 `# 检测标准`）、冻结稿与输入哈希、原文校验 |
| `lib/impact.mjs` | 反向依赖传播与范围清单差异比较 |
| `lib/gate-ledger.mjs` | 全任务失败账本的锁、读写、键与停止判断 |
| `lib/evidence.mjs` | 实测证据输入指纹与影子预测校准 |
| `lib/visual.mjs` | 声明式视觉方案校验、真实浏览器两视口实测、截图与复核回执复核 |
| `lib/profile.mjs`、`lib/comments.mjs` | 配置与注释扫描的共用实现 |

### Templates（模板）

| 文件 | 用途 |
| --- | --- |
| `CLAUDE.md` | 生成项目的入口与宪法 |
| `prd-index.md` | 需求总览模板 |
| `prd-module.md` | 模块需求模板 |
| `design.md` | 视觉数值模板 |
| `plan.md` | 确认包模板 |
| `check-lib.mjs` | 检测脚本共用库（接口、页面、隔离实例、断言、运行入口） |
| `run.sh` | 检测脚本运行入口：默认串行，只并行明确声明隔离的脚本 |

---

## English

### Skills (entries)

All 15 entries support **dual invocation**: the developer can run `/cc-code:<name>` and the model can also select them for a matching scenario. **Calling is not authorization**: loading a skill has no side effects—it does not start execution, dispatch subtasks, write state or business files, or inject runtime config; real actions must satisfy each entry's own confirmation and authorization boundaries.

**Mainline planning (three)**

| Command | Run by | What it does | Authorization and side-effect boundary |
| --- | --- | --- | --- |
| `/cc-code:plan-mvp` | Developer | New-project entry: in plan mode, split the idea into modules, features, assertions and page prototypes for one requirements confirmation; after ratification, continuation is automatic, the checker drafts formal tests and any applicable visual plan from the ratified standards, and after in-workflow preflight it develops, checks and independently accepts | Requires explicit planning intent and no active task; no business file writes or development dispatch before confirmation and ratification; no second human standard approval |
| `/cc-code:plan-feature` | Developer | Add / change feature or visual design: read existing code and requirements, find conflicts, change only affected modules; after one requirements confirmation and ratification, continuation is automatic, and after in-workflow preflight it develops, regresses and independently accepts | Same as above; with existing code, derive the module table from code first and write only involved modules; the confirmation pack includes logic ASCII, prototype ASCII and scope table, and pure visual changes still give affected-page prototypes or before/after sketches |
| `/cc-code:plan-debug` | Developer | Bug-fix entry: locate the problem, compute impact, write a regression assertion and fix plan; after one requirements confirmation and ratification, continuation is automatic, and after in-workflow preflight it fixes and proves reproduction and resolution | Same as above; additionally gives location, cause, approach, impact and regression assertion |

**Execution (after `SUBMIT=ok`, dispatch the workflow directly when arguments are present. Use the matching entry only for missing arguments or recovery. Resume by run ID in the same session, or by stage in a new one)**

| Command | Run by | What it does | Authorization and side-effect boundary |
| --- | --- | --- | --- |
| `/cc-code:agent-mvp` | After ratification / executing-stage resume | Draft formal check scripts and any applicable visual plan from the ratified standards and preflight them inside the workflow, develop all modules in parallel against contracts, complete gate, independent acceptance, repair and finish | Entered by scripts only after ratification or on stage resume; refuses without authorization |
| `/cc-code:agent-feature` | After ratification / executing-stage resume | Draft check scripts for new or changed assertions plus any applicable visual plan from the ratified standards and preflight them inside the workflow, develop only affected modules, complete regression, red-then-green, independent acceptance and finish | Same as above; development within approved scope |
| `/cc-code:agent-uiux` | After ratification / executing-stage resume | Visual-only changes: draft declarative visual cases inside the flow from the ratified standards and preflight them, regenerate theme from new `design.md`, adjust affected pages' look, complete checks and finish | For pure visual changes only; does not change features or test ids; the confirmation pack still gives affected-page prototypes or before/after sketches |
| `/cc-code:check-fix` | After ratification / resume in "checking" | Runs the bug-fix chain or resumes the same task in the checking stage: draft scripts and preflight inside the workflow from the ratified standards, fix per plan, gate, independent acceptance, red-then-green and failure-ledger control | Enters checking after ratification; can resume the same task across sessions without resetting the ledger; the 3rd failure stops and hands back |

> Cross-session resume follows the stage: during internal ratification `state.mjs resume` only resumes ratification for a new-version approved task with no drift; 3.0.0 tasks that only froze an unexecuted draft cannot upgrade automatically and should be re-planned and confirmed once under the new rules; in executing the original `agent-*` resumes and re-dispatches only modules not handed over or with an invalid handoff; in checking use `/cc-code:check-fix`; the failure ledger is never reset; the same session can resume by run id.

**Delivery and auxiliary (eight)**

| Command | What it does | Authorization and side-effect boundary |
| --- | --- | --- |
| `/cc-code:init` | Initialize `.cc-code/`, project entry, `.gitignore`, permission allowlist and version stamp | First show a read-only preview of files and permissions to write or merge; requires explicit developer confirmation; repeatable, never deletes; refuses when project version is newer than plugin |
| `/cc-code:pr` | Prepare branch, conventional commit, push and pull request | Show the action list first; requires explicit confirmation; never edits main directly, force-pushes or merges on its own |
| `/cc-code:deploy` | Deploy per the deployment contract | Show deployment contract, targets and changes first; requires explicit confirmation; production deploy, migration, domain, deletion and rollback are each confirmed separately |
| `/cc-code:version` | Read-only comparison of plugin / project / live versions with advice | Read-only; no auto-upgrade, no auto-init, no file changes |
| `/cc-code:just-do-it` | Route a one-sentence requirement to the right planning entry after confirmation | Routing only: no direct development, no skipping requirements confirmation or independent acceptance; after confirmation hands to `plan-feature` or `plan-debug` |
| `/cc-code:login_auto` | Read-only inventory and plan for a login/signup setup (password / Google / email code + password change) | Read-only planning, no file writes; only after explicit confirmation of the change list and agreement to plan does it hand to `plan-feature`; not applicable to non-Supabase auth projects |
| `/cc-code:project_resume` | Read the codebase and write a project introduction or progress report | Read-only: no file writes, no task advancement, no execution |
| `/cc-code:short` | Answer a simple question in one sentence (≤50 characters) | Read-only answer; grants no file, task or command authorization |

> There is no fourth shortcut: `just-do-it` only routes; `agent-uiux` does not change features or test ids; `pr` and `deploy` are triggered separately after the delivery chain, which stops at "ready for PR" and never auto-commits, pushes, merges or deploys.

### Agents (sub-roles)

| Agent | Model | Tools | Responsibility | Boundary |
| --- | --- | --- | --- | --- |
| `cc-code:dev` | sonnet | Read / Write / Edit / Bash / Glob / Grep | Only after all scripts are generated and static preflight passes, implement a module completely from requirements; fix per defect list | Does not change requirement files, write tests, run checks, self-certify, or write outside task paths |
| `cc-code:checker` | sonnet | Read / Write / Edit / Bash / Glob / Grep / codegraph | Write scripts only from full standards and assertion text; for frontend, first write declarative visual cases and independently review every PNG; triage failures; independently accept; diagnose root cause (including old-version GREEN) | Does not change business code or requirements, never relaxes assertions, never trusts any completion claim |
| `cc-code:runner` | haiku | Bash | Run the task sheet's command at the project root (including module checkpoint writes dispatched by the workflow) and return required output verbatim | Does not judge, modify, retry, install or bypass |

> Subagents use dedicated `cc-code:dev` / `cc-code:checker` / `cc-code:runner` types with restricted tools and without unrelated project instructions, instead of full-tool roles such as `general-purpose`.

### References (rules, single source of truth)

| File | Purpose |
| --- | --- |
| `chain.md` | Shared main-session rules: overall flow, stages, file writes, requirement format, approval package, interview, concurrency |
| `execute.md` | Shared execution steps: invoke the workflow, handle state, write the four-part report |
| `plan-rules.md` | Approval-package self-check rules and patch format |
| `assertions.md` | Checklist for writing assertions |
| `frontend.md` | Frontend defaults, stack and visual direction, anti-template checklist |
| `chain.workflow.js` | Execution chain: the checker drafts scripts and any applicable visual cases inside the workflow → preflight → develop → check (after functional passing, visual measurement and independent review) → fix → finish |
| `build.workflow.js` | Order and isolation/comment constraints for development + check-script writing |
| `fix.workflow.js` | Triage + fix / diagnose |

### Scripts (capability lives in the machine)

| Script | Responsibility |
| --- | --- |
| `state.mjs` | Task state, single requirements-confirmation submission, internal standard ratification (`standards` shows the current task’s standards read-only during ratification and after application, until reset or the next task), `resume` ratification, stage transitions, human-required flag and reset |
| `facts.mjs` | Read-only fact index: uses only Git file names and the module table to output modules, dependencies, file ownership and reverse impact; reads no business content, writes no files, caches nothing |
| `spec.mjs` | Plan assembly, requirement archive and parameter write after ratification, static preflight, regression scope, gate start, module checkpoint `checkpoint`, pre-delivery `gate-proof` verification, report text |
| `check-scope.sh` | Scope list, gate prepare / run, red-then-green, finish and report |
| `profile.mjs` | View / set / validate configuration |
| `comments.mjs` | Zero-comment scanner |
| `init.sh` | Create directories, entry, ignore entries, permission allowlist, config, version stamp |
| `version.sh` | Version comparison |
| `inject-constitution.mjs` | Mechanically inject the root constitution into generated projects |
| `admin-base.sh` | Admin base helper |
| `lib/plan-gate.mjs` | Check, freeze, internal standard ratification and advance for the single requirements confirmation |
| `lib/dispatch.mjs` | Validates the approved contract and execution parameters before dispatch; atomically claims a task exclusively and rejects duplicate dispatch from other sessions; `inspect` / `release` for manual reconciliation |
| `lib/standards.mjs` | Ratified standards path (`.cc-code/.runtime/standards.md`, title `# 检测标准`), frozen-draft and input hashes, text verification |
| `lib/impact.mjs` | Reverse-dependency propagation and scope-list diff |
| `lib/gate-ledger.mjs` | Lock, read/write, keys and stop decision for the task-wide failure ledger |
| `lib/evidence.mjs` | Input fingerprints for measured evidence and shadow prediction calibration |
| `lib/visual.mjs` | Declarative visual-case validation, real-browser two-viewport measurement, screenshot and review-receipt verification |
| `lib/profile.mjs`, `lib/comments.mjs` | Shared implementations for config and comment scanning |

### Templates

| File | Purpose |
| --- | --- |
| `CLAUDE.md` | Entry and constitution for generated projects |
| `prd-index.md` | Requirement overview template |
| `prd-module.md` | Module requirement template |
| `design.md` | Visual token template |
| `plan.md` | Approval-package template |
| `check-lib.mjs` | Shared check-script library (API, page, isolated instance, assertions, run entry) |
| `run.sh` | Check-script runner: serial by default, parallel only for explicitly isolated scripts |

---

[← 上一页：实现方式](04-implementation.md) | [返回目录](README.md) | [下一页：相关资料 →](06-reference.md)
