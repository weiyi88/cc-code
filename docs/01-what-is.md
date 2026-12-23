# 它是什么 · What it is

## 中文

### 定义

cc-code 是 **Claude Code 的开发链路插件**。它不替你写代码，而是给「AI 写代码」这件事加上一层工程约束：

- 需求先写成**可执行的断言**，断言与内部核定的检测标准是验收的唯一尺子；
- 每个任务只人工**确认一次业务需求**；检测标准由 Agent 在同次提交中借助脚本从冻结稿生成并核定，不再需要人工二次确认；
- 写代码的人和判定结果的人**不是同一个**；
- 判定结果**不靠模型说，靠脚本跑**；
- 阶段推进**不靠模型记，靠状态脚本与钩子**；
- 失败不无限重试：全任务累计第 3 次失败立即停止并交还开发者。

一句话：把 AI 从「会聊天的代码生成器」变成「按需求交货、按断言验收的施工队」。

### 它长什么样

你面对的是 15 个斜杠入口；入口背后是插件里的一整套 skill、agent、脚本、钩子与模板。15 个入口既可以由你输入 `/cc-code:<名称>` 调用，也可以由模型按场景选中；**能被调用不等于获得执行授权**，加载技能本身没有副作用。

```text
 你（开发者）
   │  输入命令、确认一次需求、决定是否交付
   ▼
 ┌──────────────────────────────────────────────────────────┐
 │ 三条主链路入口                                            │
 │   规划：新项目规划 / 功能规划 / 修错规划                   │
 │   执行：新项目执行 / 功能执行 / 界面执行 / 检测修复        │
 │   交付与辅助：初始化 / 交付 / 部署 / 版本 /                │
 │              小改动分流 / 登录方案 / 项目介绍 / 简短回答   │
 └──────────────────────────────────────────────────────────┘
   │
   ▼
 规划 → 一次确认 → 内部核定标准 → 工作流内写正式测试并预检 → 开发/修复 → 门禁与独立验收 → 报告 → PR → 部署
```

### 一次任务怎么走

```text
 规划（只读）
   │
   ▼
 唯一一次人工确认：业务需求
   │  开发者看纯业务逻辑 ASCII、原型 ASCII、修改范围内容表与待确认项
   │  规划模式确认一次，或在当前对话中单独确认同一份需求稿
   │  这次确认即授权批准范围内自动开发与验收
   ▼
 内部标准核定：同次提交中，Agent 借助脚本从冻结稿生成、重算并核定完整检测标准
   │  保存完整检测标准，可只读查看
   │  中断后仅恢复新版已授权且无漂移的任务
   │  核定通过才写需求存档与执行参数并自动接续
   │  3.0.0 仅冻结、未授权执行的旧待批任务不能自动升级，须重新规划并按新规则确认一次
   ▼
 启动工作流：检测员按核定标准先制定正式测试与适用视觉方案 → 工作流内部静态预检
   │  预检不通过：撤销开发资格，停止交人
   │
   ▼
 开发或修复 → 门禁 → 独立验收 → 交付前复核 → 最终报告
   │  交付前复核：检测符合时核对当前任务与实测证据，不一致判过期
   ▼
 待 pr：提交、推送、部署由开发者另行确认
```

### 四个核心概念

| 概念 | 含义 |
| --- | --- |
| 模块 → 功能点 → 断言 | 需求被切成三层：模块是开发与回归单位，功能点是可描述的行为，断言是「前置 / 操作 / 期望」能直接翻成检测脚本的验收条件 |
| 独立检测员 | 检测角色只按核定标准与断言原文写正式测试，不看业务实现来放宽断言，也不改业务代码；写代码的开发不能自己证明自己做完 |
| 一次确认与内部核定 | 唯一一次人工确认只确认业务需求并授权批准范围内自动开发与验收。计划模式只退出一次原生 `ExitPlanMode`；普通对话在当前会话单独发「确认需求」或「需求没问题」后，由 `state.mjs submit <需求稿>` 提交一次。同次提交中，Agent 借助脚本从冻结稿生成、重算并核定完整检测标准，写入 `.cc-code/.runtime/standards.md`（标题 `# 检测标准`）；`state.mjs standards` 只读。核定通过才写需求存档和参数（`SUBMIT=ok`）并自动接续，阶段只由状态脚本改 |
| 可续跑与失败账本 | 需求、断言、脚本、进度、失败账本落在项目的 `.cc-code/` 里；换会话、断线、压缩上下文后都能接着跑，失败账本跨会话保持、不因续跑复位；同会话可按运行号恢复。跨会话按阶段：标准核定中用 `state.mjs resume` 仅续核新版已批准且无漂移任务；3.0.0 仅冻结、未授权执行的旧待批任务不能自动升级，须重新规划并按新规则确认一次；执行中由原 `agent-*` 恢复、仅重派未交接或交接失效模块，检测中用 `/cc-code:check-fix` |
| 只读事实索引 | `facts.mjs` 只读 Git 文件名与 `.cc-code/prd` 模块表，按反向依赖算受影响模块与反向影响；不读业务文件内容、不写文件、不缓存、不触发执行 |
| 派发独占 | `dispatch.mjs` 在派发前核对批准契约、任务、基线、漂移与执行参数，并以原子独占领取阻止同一任务被其他会话重复派发；不按时间抢占活任务，正常结束自动释放，异常用 `inspect` / `release` 人工核对 |
| 交付前复核 | 检测结果为「符合」时，`verify` 再运行 `gate-proof delivery` 核对当前任务、批准范围、检测脚本与实测证据；不一致输出「检测：过期（当前任务与实测证据不一致）」。报告含逐项断言、最近 3 条失败历史与验收指纹的 12 位短指纹 |
| 普通对话回退 | 没有计划模式时，只认当前会话：用户单独发一条「确认需求」或「需求没问题」后，`state.mjs submit <需求稿>` 提交一次；不再有第二份人工标准确认 |
| 文件写入边界 | 文件工具按阶段、路径、角色与符号链接检查；只覆盖文件工具，不是 Bash 或 OS 级隔离 |
| 前端视觉验收 | 前端含纯视觉：核定标准列出视觉规格；核定通过并自动接续后，检测员先写声明式 JSON，工作流内部预检核对静态路由与每页 390×844、1440×900，通过后才开发；预检失败撤销开发资格，已冻结方案保留摘要防替换，不删除全部凭证；功能通过后真实浏览器实测计算样式、坐标尺寸（1 CSS px 容差）、相对布局与点击或填表并逐图审阅 PNG，缺证据或拒绝不放行 |

### 谁适合用

| 适合 | 不适合 |
| --- | --- |
| 需要长期维护的项目：改动多、怕回归 | 一次性脚本、随手试验 |
| 有明确验收标准的功能：接口、页面、数据规则 | 纯开放式探索、没有「对错」的创意工作 |
| 团队要统一交付质量：PR 前的硬门槛 | 只想快速看个效果的原型 |

即使是小改动，`just-do-it` 也只负责在确认后把需求转给 `plan-feature` 或 `plan-debug`，不跳过确认、检测与独立验收。

### 它和「直接把需求丢给 AI」的区别

| 直接把需求丢给 AI | cc-code |
| --- | --- |
| AI 自己写、自己说「做完了」 | 独立检测角色只拿断言当尺子，脚本跑出结果 |
| 需求和检测标准混在一起，由模型自行把握 | 只人工确认一次业务需求；检测标准由 Agent 借助脚本从冻结稿内部核定，不再二次审批 |
| 先写代码再补测试，测试迁就实现 | 核定通过并自动接续后，检测员按核定标准先制定正式测试与适用视觉方案，工作流内部静态预检通过才开发；预检不通过撤销开发资格、不派开发 |
| 换个会话就忘了做到哪，失败次数从头算 | 需求、断言、进度、失败账本落在 `.cc-code/`，钩子每次会话注入阶段，续跑不重置预算 |
| 改 B 弄坏 A 没人发现 | 检测脚本永久保留，按反向依赖找受影响模块并回归，公共模块改动升级为全量回归 |
| 失败后换着办法反复试 | 第 1、2 次失败各修复一次；第 3 次失败立即停止并标记需要人 |

### 调用不等于授权

| 说法 | 实际含义 |
| --- | --- |
| 入口被用户或模型选中 | 只是准备按该入口的边界处理，不代表可以立即动手 |
| 加载技能 | 没有副作用：不启动执行、不派子任务、不写状态、不写业务文件、不注入运行配置 |
| 写文件 / 派开发 | 需要完成一次需求确认（计划模式一次 `ExitPlanMode`；普通对话当前会话单独确认后提交一次），或处于同一任务的阶段续跑 |
| 提交 / 推送 / 合并 / 部署 | 不在自动链路中，`pr` 与 `deploy` 都需另行明确确认 |
| 初始化 | 先只读预览将写入或合并的文件与权限，得到明确确认后才执行，可重复运行、不删除 |

---

## English

### Definition

cc-code is a **development-chain plugin for Claude Code**. It does not write code for you; it adds an engineering layer around "AI writes code":

- Requirements are first written as **executable assertions**, and assertions plus the internally ratified check standards are the only ruler for acceptance;
- Each task asks for **one human confirmation of business requirements only**; the agent uses scripts to generate and ratify check standards from the frozen draft in the same submission, with no second human confirmation;
- The party who writes code and the party who judges the result are **not the same**;
- Results are **not decided by the model's claim, but by scripts that run**;
- Stage transitions are **not remembered by the model, but driven by a state script and hooks**;
- Failures do not loop forever: on the third cumulative failure of the whole task, the chain stops and hands back to the developer.

In one line: it turns the AI from "a code generator that chats" into "a construction crew that delivers against requirements and is accepted against assertions".

### What it looks like

You interact with 15 slash entries; behind them is a full set of skills, agents, scripts, hooks and templates. All 15 can be called by you as `/cc-code:<name>` or selected by the model for a matching scenario; **being callable does not grant execution authority**, and loading a skill has no side effects.

```text
 You (developer)
   │  run commands, confirm requirements once, decide delivery
   ▼
 ┌──────────────────────────────────────────────────────────┐
 │ Three mainline entries                                    │
 │   Plan: new-project plan / feature plan / bug-fix plan     │
 │   Execute: new-project run / feature run / UI run / check-fix │
 │   Deliver & extras: initialize / deliver / deploy / version / │
 │                     small-change routing / login plan /    │
 │                     project intro / short answer           │
 └──────────────────────────────────────────────────────────┘
   │
   ▼
 plan → one confirmation → internal standards ratification → write formal tests and preflight inside the workflow → develop/repair → gate and independent acceptance → report → PR → deploy
```

### One task in motion

```text
 Plan (read-only)
   │
   ▼
 Single human confirmation: business requirements
   │  Developer reviews pure business-logic ASCII, prototype ASCII, modification scope/content table and open questions
   │  Approve once in plan mode or confirm the same draft in a separate reply in this chat
   │  This confirmation authorizes automatic development and acceptance within the approved scope
   ▼
 Internal standards ratification: in the same submission, the agent uses scripts to generate, recompute and ratify the full check standards from the frozen draft
   │  Save the complete standards for read-only review
   │  Resume only if the task was authorized under the new rules and nothing has changed
   │  Only after ratification are the requirement archive and execution parameters written, then continuation is automatic
   │  3.0.0 pending tasks that were only frozen and not authorized to execute cannot auto-upgrade; replan and confirm once under the new rules
   ▼
 Start the workflow: the checker first drafts formal tests and any applicable visual plan from the ratified standards → static preflight inside the workflow
   │  Preflight fails: revoke development qualification, stop and hand back
   │
   ▼
 Develop or repair → gate → independent acceptance → pre-delivery verification → final report
   │  Pre-delivery check: when checks are compliant, reconcile the current task with measured evidence; a mismatch is stale
   ▼
 Ready for PR: commit, push and deploy require separate developer confirmation
```

### Four core concepts

| Concept | Meaning |
| --- | --- |
| Module → feature → assertion | Requirements are split into three layers: modules are units of development and regression, features are describable behaviors, and assertions are acceptance conditions (precondition / action / expectation) that translate directly into check scripts |
| Independent checker | The checker writes formal tests only from the ratified standards and assertion text, does not read business implementation to relax assertions and does not change business code; the developer cannot certify its own work |
| One confirmation and internal ratification | The only human confirmation confirms business requirements and authorizes automatic development and acceptance within the approved scope. Plan mode exits the native `ExitPlanMode` once; plain chat takes one standalone `确认需求` or `需求没问题` in the current session, then `state.mjs submit <requirement-draft>` once. In the same submission the agent uses scripts to generate, recompute and ratify the full check standards from the frozen draft and writes `.cc-code/.runtime/standards.md` (heading `# 检测标准`); `state.mjs standards` is read-only. Only after ratification are the requirement archive and execution parameters written (`SUBMIT=ok`) and the chain continues; only the state script changes stages |
| Resumable with a failure ledger | Requirements, assertions, scripts, progress and the failure ledger live in `.cc-code/`; a new session, disconnect or context compaction can resume, and resuming never resets the failure budget; the same session can resume by run id. Cross-session resume follows the stage: during standards ratification, `state.mjs resume` only continues new-version approved tasks with no drift; 3.0.0 pending tasks that were only frozen and never authorized to execute cannot auto-upgrade and must be replanned and confirmed once under the new rules; in executing the original `agent-*` resumes and re-dispatches only modules not handed over or with an invalid handoff, while checking uses `/cc-code:check-fix` |
| Read-only fact index | `facts.mjs` reads only Git file names and the `.cc-code/prd` module table to derive affected modules and reverse impact through reverse dependencies; it reads no business file content, writes no file, caches nothing and triggers no execution |
| Exclusive dispatch | `dispatch.mjs` verifies the approved contract, task, baseline, drift and execution arguments before dispatch, then uses an atomic exclusive claim to stop another session from dispatching the same task twice; it never preempts a live task by time, releases on a normal end, and leaves abnormal cases to manual `inspect` / `release` |
| Pre-delivery verification | When checks are compliant, `verify` reruns `gate-proof delivery` to check the current task, approved scope, check scripts and measured evidence; a mismatch reports "checks stale: current task and measured evidence disagree". The report carries per-assertion checks, the last 3 failure-history entries and the 12-character short acceptance fingerprint |
| Plain-chat fallback | Without plan mode, only the current session counts: after the user sends one standalone `确认需求` or `需求没问题`, `state.mjs submit <requirement-draft>` runs once; there is no second human standard confirmation |
| File-write boundary | File tools are checked by stage, path, role and symlink; this covers file tools only and is not Bash-level or OS-level isolation |
| Frontend visual acceptance | For frontend work including visual-only changes: the ratified standards list visual specifications; after ratification and automatic continuation the checker first writes declarative JSON, preflight inside the workflow checks static routes and both 390×844 and 1440×900 per page, and development starts only after passing; a failed preflight revokes development qualification, while the frozen plan keeps its digest to prevent substitution rather than deleting all vouchers; after functional checks pass, a real browser measures computed styles, coordinates and sizes (1 CSS px tolerance), relative layout and click or fill actions, with per-image PNG review; missing evidence or rejection blocks passing |

### Who it is for

| Good fit | Poor fit |
| --- | --- |
| Long-lived projects with many changes and regression risk | One-off scripts and quick experiments |
| Features with explicit acceptance criteria: APIs, pages, data rules | Open-ended exploration with no right or wrong |
| Teams that want a consistent quality gate before PR | Prototypes where you only want to see an effect |

Even for small changes, `just-do-it` only routes the requirement to `plan-feature` or `plan-debug` after confirmation; it does not skip confirmation, checking or independent acceptance.

### Difference from "just giving the requirement to an AI"

| Giving the requirement directly to an AI | cc-code |
| --- | --- |
| The AI writes and claims it is done | An independent checker uses assertions as the ruler and scripts produce the verdict |
| Requirements and check standards are mixed and left to the model | Only one human confirmation of business requirements; the agent internally ratifies check standards with scripts from the frozen draft, with no second approval |
| Code first, tests patched to match the implementation | After ratification and automatic continuation, the checker first drafts formal tests and any applicable visual plan from the ratified standards, and development starts only after static preflight inside the workflow; failed preflight revokes development qualification and dispatches no development |
| A new session forgets progress and resets failure counts | Requirements, assertions, progress and the failure ledger live in `.cc-code/`; hooks inject the stage, and resuming keeps the budget |
| Changing B silently breaks A | Check scripts are kept forever; reverse dependencies find affected modules for regression, and public-module changes escalate to full regression |
| Trying a different fix again and again | Failures 1 and 2 each get one repair; failure 3 stops immediately and marks "human required" |

### Calling is not authorization

| Statement | What it actually means |
| --- | --- |
| An entry is selected by the user or the model | It only means the entry is about to handle the request within its boundaries, not that actions may start immediately |
| Loading a skill | No side effects: it does not start execution, dispatch subtasks, write state or business files, or inject runtime config |
| Writing files / dispatching development | Requires one requirement confirmation (one `ExitPlanMode` in plan mode, or one standalone confirmation submitted once in plain chat), or a stage resume of the same task |
| Commit / push / merge / deploy | Not part of the automatic chain; `pr` and `deploy` each require separate explicit confirmation |
| Initialization | First show a read-only preview of files and permissions to write or merge, then execute only after explicit confirmation; repeatable and never deletes |

---

[← 返回目录](README.md) | [下一页：为什么用它 →](02-why.md)
