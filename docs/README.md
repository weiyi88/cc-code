# cc-code

> 面向 Claude Code 的开发链路插件 · A development-chain plugin for Claude Code
>
> 版本 3.0.1 · MIT

## 中文

### 一句话

cc-code 把「和 AI 聊天写代码」变成一条可核对、可回归、可续跑的交付链路：每个任务只人工确认一次业务需求；同一次提交中，Agent 借助脚本从冻结的需求稿生成、重算并核定完整检测标准。核定通过后才写入需求存档与执行参数（`SUBMIT=ok`）并自动接续，由检测员按核定标准先制定正式测试与适用视觉方案，工作流内部静态预检通过后再开发或修复，随后独立验收与回归。全任务累计第 3 次失败立即停止并交还开发者。

### 三条主线

| 场景 | 入口 | 执行 | 说明 |
| --- | --- | --- | --- |
| 新项目 / 全模块 | `/cc-code:plan-mvp` | `agent-mvp` | 没有旧版本，不做先红后绿；仍要一次需求确认、内部核定标准、先测后写、预检与独立验收 |
| 加功能 / 改功能 / 改视觉 | `/cc-code:plan-feature` | `agent-feature` / `agent-uiux` | 只改受影响模块；新增或改动断言做先红后绿，旧断言回归 |
| 修错误 | `/cc-code:plan-debug` | `check-fix` | 给出修复方案与修复断言；先红后绿同时证明复现与修复 |

核定通过并自动接续后：检测员按核定标准制定正式测试与适用视觉方案 → 工作流内部静态预检 → 开发或修复 → 门禁与独立验收 → 最终报告；之后由你另行决定 `/cc-code:pr`、`/cc-code:deploy`。检测标准不再需要人工二次确认。

### 一条流水线

```text
 开发者提出需求
      │
      ▼
 规划（只读）：访谈 → 切分模块 / 功能点 / 断言 → 纯业务逻辑 ASCII、原型 ASCII、修改范围内容表 → 需求稿
      │
      ▼
 唯一一次人工确认：只确认业务需求
      │  计划模式：确认一次
      │  普通对话：在当前会话中单独确认同一份需求稿
      ▼
 内部标准核定：同次提交中，Agent 借助脚本从冻结稿生成、重算并核定完整检测标准
      │  保存完整检测标准，可只读查看
      │  中断后仅恢复新版已授权且无漂移的任务
      │  核定通过 → 写需求存档与执行参数并自动接续
      │  3.0.0 仅冻结、未授权执行的旧待批任务不能自动升级：重新规划并按新规则确认一次
      ▼
  启动工作流：检测员按核定标准先制定正式测试与适用视觉方案 → 工作流内部静态预检
      │  预检不通过：撤销开发资格，不派开发，停止交人
      ▼
 开发或修复（独立检测角色同时可判定与诊断）
      │
      ▼
 门禁：安装 → 登记与覆盖 → 空环境反证 → 零注释 → 构建 → 启动 → 跑脚本 → 先红后绿
      │  失败计入任务失败账本；最多 2 次修复，第 3 次失败停止交人
      ▼
 独立验收与收尾：证据齐全才进入待 pr，出最终报告
      │
      ▼
 开发者决定：提交与推送 -> 部署
```

### 四个重点

| 重点 | 靠什么做到 |
| --- | --- |
| 一次确认，内部核定标准 | 唯一一次人工确认只确认业务需求，即授权批准范围内自动开发与验收；同一次提交中 Agent 借助脚本从冻结稿生成、重算并核定完整检测标准，写入 `.cc-code/.runtime/standards.md`（标题 `# 检测标准`），不再需要人工二次确认；`state.mjs standards` 只读，任何漂移都会拒绝继续 |
| 先测后写、独立验收 | 核定通过（`SUBMIT=ok`）后自动接续；检测员按核定标准先制定正式测试与适用视觉方案，工作流内部静态预检先于业务开发；预检失败撤销开发资格；门禁与检测角色独立于开发者，开发不能自证通过 |
| 失败升级 | 全任务共用一份失败账本，跨模块、跨入口、跨阶段、跨会话有效；第 3 次失败立即停止并标记需要人，续跑不重置预算 |
| 调用不等于授权 | 15 个入口均可由用户或模型选择，加载无副作用；写文件、派开发需完成一次需求确认或阶段续跑，提交、推送与部署仍须对应确认 |

补充边界机制：

- `facts.mjs` 只读 Git 文件名与模块表，算受影响模块与反向影响；不读业务文件内容、不写文件、不缓存。
- `dispatch.mjs` 派发前核对批准契约与任务，并以原子独占领取阻止同一任务被其他会话重复派发；不按时间抢占活任务，正常结束自动释放，异常用 `inspect` / `release` 人工核对。
- 交付前的 `verify` 在检测符合后再运行 `gate-proof delivery`；当前任务与实测证据不一致就判过期。报告包含逐项断言、最近失败历史与验收指纹短指纹。
- 普通对话回退只认当前会话：用户单独发一条「确认需求」或「需求没问题」后，`state.mjs submit <需求稿>` 提交一次；计划模式只使用原生一次 `ExitPlanMode`，不再有第二次人工标准确认。
- 文件工具按阶段、路径、角色与符号链接检查写入，只约束 `Write` / `Edit` / `NotebookEdit`，不是 Bash 或 OS 级隔离。
- 跨会话续跑按阶段：标准核定中用 `state.mjs resume` 仅续核新版已批准且无漂移任务；执行中由原 `agent-*` 恢复，仅重派未交接或交接失效的模块；检测中用 `/cc-code:check-fix`；失败账本不重置；同会话可按运行号恢复。3.0.0 仅冻结、尚未授权执行的旧待批任务不能自动升级，应重新规划并按新规则授权一次。
- 前端（含纯视觉）在核定标准中列出视觉规格；核定通过并自动接续后，独立检测员先写声明式 JSON，工作流内部预检核对静态路由及每页 390×844、1440×900 两视口，通过后才开发；预检失败撤销开发资格，已冻结方案保留摘要防替换，不删除全部凭证；功能通过后真实浏览器实测样式计算值、坐标与尺寸（1 CSS px 容差）、相对布局与点击或填表，并逐张审阅 PNG。缺证据或拒绝不放行，视觉失败记任务失败账本，可提前交人，交付时复校图片。

### 这本书怎么读

1. [它是什么](01-what-is.md)
2. [为什么用它：对比 chat 与 vibe coding](02-why.md)
3. [三条链路：完整链路图](03-chains.md)
4. [实现方式](04-implementation.md)
5. [Skill 与 Agent](05-skills-agents.md)
6. [相关资料](06-reference.md)

### 快速开始

```text
/plugin marketplace add https://github.com/weiyi88/cc-code.git
/plugin install cc-code
/cc-code:init
/cc-code:plan-mvp 我想做……
```

先运行 `/cc-code:init` 查看只读预览与权限变更，明确确认后再初始化。旧版「批准，并切换到自动模式」已不再使用；现在每个任务只人工确认一次业务需求：计划模式只退出一次 `ExitPlanMode`，普通对话在当前会话单独发「确认需求」或「需求没问题」后提交一次。检测标准由 Agent 内部核定，不再需要人工二次确认。3.0.0 仅冻结、未授权执行的旧待批任务需重新规划并按新规则确认一次。

---

## English

### In one sentence

cc-code turns "chatting with an AI to write code" into a checkable, regression-protected, resumable delivery chain: each task asks for only one human confirmation of the business requirements; in the same submission the agent uses scripts to generate, recompute and ratify the full check standards from the frozen requirement draft. Only after ratification are the requirement archive and execution parameters written (`SUBMIT=ok`) and the chain continues automatically; the checker first drafts formal tests and any applicable visual plan from the ratified standards, and development or repair starts only after static preflight inside the workflow, followed by independent acceptance and regression. On the third cumulative failure of the whole task, it stops immediately and hands back to the developer.

### Three mainlines

| Scenario | Entry | Execution | Notes |
| --- | --- | --- | --- |
| New project / all modules | `/cc-code:plan-mvp` | `agent-mvp` | No old version, so no red-then-green; one requirement confirmation, internally ratified standards, tests before code, preflight and independent acceptance still apply |
| Add / change a feature or the visual design | `/cc-code:plan-feature` | `agent-feature` / `agent-uiux` | Change only affected modules; new or changed assertions run red-then-green, old assertions regress |
| Fix a bug | `/cc-code:plan-debug` | `check-fix` | Produces a fix plan and a fix assertion; red-then-green proves both reproduction and resolution |

After ratification the chain continues automatically: the checker drafts formal tests and any applicable visual plan from the ratified standards → static preflight inside the workflow → develop or repair → gate and independent acceptance → final report. You then separately decide whether to run `/cc-code:pr` and `/cc-code:deploy`. Check standards no longer need a second human confirmation.

### One pipeline

```text
 Developer gives requirements
      │
      ▼
 Plan (read-only): interview → split modules / features / assertions → pure business-logic ASCII, prototype ASCII, modification scope/content table → requirement draft
      │
      ▼
 Single human confirmation: business requirements only
      │  Plan mode: confirm once
      │  Plain chat: confirm the same draft in a separate reply in this session
      ▼
 Internal standards ratification: in the same submission, the agent uses scripts to generate, recompute and ratify the full check standards from the frozen draft
      │  Save the complete standards for read-only review
      │  Resume only if the task was authorized under the new rules and nothing has changed
      │  Ratified → write the requirement archive and execution parameters and continue automatically
      │  3.0.0 pending tasks that were only frozen and not authorized to execute cannot auto-upgrade: replan and confirm once under the new rules
      ▼
 Start the workflow: the checker first drafts formal tests and any applicable visual plan from the ratified standards → static preflight inside the workflow
      │  Preflight fails: revoke development qualification, dispatch no development, stop and hand back
      ▼
 Develop or repair (the independent checker can triage and diagnose)
      │
      ▼
 Gate: install → register and coverage → vacuity check → zero-comment scan → build → start → run scripts → red-then-green
      │  Failures count in the task ledger; at most 2 repairs, the 3rd failure stops and hands back
      ▼
 Independent acceptance and finish: complete evidence is required before "ready for PR"; print the final report
      │
      ▼
 Developer decides: commit and push -> deploy
```

### Four highlights

| Highlight | How it is achieved |
| --- | --- |
| One confirmation, internally ratified standards | The only human confirmation confirms business requirements and authorizes automatic development and acceptance within the approved scope; in the same submission the agent uses scripts to generate, recompute and ratify the full check standards from the frozen draft and writes `.cc-code/.runtime/standards.md` (heading `# 检测标准`), with no second human confirmation; `state.mjs standards` is read-only and any drift rejects continuation |
| Tests before code and independent acceptance | After ratification (`SUBMIT=ok`) the chain continues automatically; the checker first drafts formal tests and any applicable visual plan from the ratified standards, and static preflight inside the workflow precedes business development; a failed preflight revokes development qualification; the gate and checker are independent of the developer, who cannot certify its own work |
| Failure escalation | One task-wide failure ledger across modules, entries, stages and sessions; the 3rd failure stops and marks "human required", and resuming never resets the budget |
| Calling is not authorization | All 15 entries can be selected by the user or the model, and loading has no side effects; writing files and dispatching development require one requirement confirmation or a stage resume, while committing, pushing and deploying still require their own confirmation |

Additional boundary mechanisms:

- `facts.mjs` reads only Git file names and the module table to compute affected modules and reverse impact; it does not read business file content, write files or cache.
- `dispatch.mjs` verifies the approved contract and task before dispatch and uses an atomic exclusive claim to stop another session from dispatching the same task twice; it never preempts a live task by time, releases automatically on a normal session end, and leaves abnormal cases to manual `inspect` / `release`.
- Before delivery, `verify` reruns `gate-proof delivery` after checks are compliant; if the current task and measured evidence disagree, the result is stale. The report contains per-assertion checks, recent failure history and a short acceptance fingerprint.
- The plain-chat fallback accepts only the current session: after the user sends one standalone `确认需求` or `需求没问题`, run `state.mjs submit <requirement-draft>` once. Plan mode uses the native `ExitPlanMode` exactly once; there is no second human confirmation of standards.
- File tools are checked by stage, path, role and symlink for writes; this covers only `Write` / `Edit` / `NotebookEdit` and is not Bash-level or OS-level isolation.
- Cross-session resume follows the stage: during standards ratification, `state.mjs resume` only continues new-version approved tasks with no drift; in executing the original `agent-*` resumes and re-dispatches only modules not handed over or with an invalid handoff; in checking use `/cc-code:check-fix`; the failure ledger is never reset; the same session can resume by run id. 3.0.0 pending tasks that were only frozen and never authorized to execute cannot auto-upgrade; replan and authorize once under the new rules.
- For frontend work, including visual-only changes, the ratified standards include visual specifications; after ratification and automatic continuation the independent checker first writes declarative JSON, and preflight inside the workflow checks static routes and both 390×844 and 1440×900 viewports per page before development starts; a failed preflight revokes development qualification, while the frozen plan keeps its digest to prevent substitution rather than deleting all vouchers; after functional checks pass, a real browser measures computed CSS values, coordinates and sizes (1 CSS px tolerance), relative layout and click or form actions, followed by per-image PNG review. Missing evidence or rejection blocks passing; visual failures count in the task failure ledger and may hand back early; delivery rechecks the images.

### How to read this book

1. [What it is](01-what-is.md)
2. [Why use it: compared with chat and vibe coding](02-why.md)
3. [The three chains: full chain diagrams](03-chains.md)
4. [How it works](04-implementation.md)
5. [Skills and Agents](05-skills-agents.md)
6. [Reference](06-reference.md)

### Quick start

```text
/plugin marketplace add https://github.com/weiyi88/cc-code.git
/plugin install cc-code
/cc-code:init
/cc-code:plan-mvp <your idea>
```

Run `/cc-code:init` to see a read-only preview and permission changes first, and confirm explicitly before initializing. The old "approve and switch to auto mode" prompt is gone; each task now asks for one human confirmation of the business requirements only: plan mode exits `ExitPlanMode` once, while plain chat takes one standalone `确认需求` or `需求没问题` in the current session and submits once. Check standards are internally ratified by the agent and no longer need a second human confirmation. 3.0.0 pending tasks that were only frozen and never authorized to execute must be replanned and confirmed once under the new rules.

---

[下一页：它是什么 →](01-what-is.md)
