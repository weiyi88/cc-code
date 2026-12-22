# cc-code

> 面向 Claude Code 的开发链路插件 · A development-chain plugin for Claude Code
>
> 版本 3.0.0 · MIT

## 中文

### 一句话

cc-code 把「和 AI 聊天写代码」变成一条可核对、可回归、可续跑的交付链路：你先确认业务需求，再单独确认全部检测标准；第二次确认后先启动工作流，由检测员制定检测脚本与适用视觉方案，工作流内静态预检通过后再开发、独立验收和回归。全任务累计第 3 次失败立即停止并交还开发者。

### 三条主线

| 场景 | 入口 | 执行 | 说明 |
| --- | --- | --- | --- |
| 新项目 / 全模块 | `/cc-code:plan-mvp` | `agent-mvp` | 没有旧版本，不做先红后绿；仍要两次确认、先测后写、预检与独立验收 |
| 加功能 / 改功能 / 改视觉 | `/cc-code:plan-feature` | `agent-feature` / `agent-uiux` | 只改受影响模块；新增或改动断言做先红后绿，旧断言回归 |
| 修错误 | `/cc-code:plan-debug` | `check-fix` | 给出修复方案与修复断言；先红后绿同时证明复现与修复 |

第二次确认后启动工作流：检测员制定检测脚本与适用视觉方案 → 工作流内静态预检 → 开发或修复 → 门禁与独立验收 → 最终报告；之后由你另行决定 `/cc-code:pr`、`/cc-code:deploy`。

### 一条流水线

```text
 开发者提出需求
      │
      ▼
 规划（只读）：访谈 → 切分模块 / 功能点 / 断言 → 画逻辑与原型 → 写确认包
      │
      ▼
 第一次确认：只确认业务需求
      │  冻结草案与哈希，输出全部精确检测标准原文
      ▼
 第二次确认：确认检测标准并执行
      │  核对原文、哈希、项目与链路后写入需求，生成任务号与批准基线
      ▼
  启动工作流：检测员按标准制定全部检测脚本与适用视觉方案 → 工作流内静态预检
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
 开发者决定：/cc-code:pr → /cc-code:deploy
```

### 四个重点

| 重点 | 靠什么做到 |
| --- | --- |
| 两次确认 | 第一次只确认业务需求；第二次完整展示全部精确检测标准并明确确认后才执行。任何哈希或范围漂移都会拒绝应用 |
| 先测后写、独立验收 | 第二次确认后先启动工作流，检测脚本与适用视觉方案先于业务开发生成并在工作流内静态预检；预检失败撤销开发资格；门禁与检测角色独立于开发者，开发不能自证通过 |
| 失败升级 | 全任务共用一份失败账本，跨模块、跨入口、跨阶段、跨会话有效；第 3 次失败立即停止并标记需要人，续跑不重置预算 |
| 调用不等于授权 | 15 个入口均可由用户或模型选择，加载无副作用；写文件、派开发、提交、推送与部署仍须对应确认 |

补充边界机制：

- `facts.mjs` 只读 Git 文件名与模块表，算受影响模块与反向影响；不读业务文件内容、不写文件、不缓存。
- `dispatch.mjs` 派发前核对批准契约与任务，并以原子独占领取阻止同一任务被其他会话重复派发；不按时间抢占活任务，正常结束自动释放，异常用 `inspect` / `release` 人工核对。
- 交付前的 `verify` 在检测符合后再运行 `gate-proof delivery`；当前任务与实测证据不一致就判过期。报告包含逐项断言、最近失败历史与验收指纹短指纹。
- 普通对话回退只认同会话、同任务、当前稿件原文：第一份明确「确认需求」或「需求没问题」，第二份明确「确认检测标准并执行」。
- 文件工具按阶段、路径、角色与符号链接检查写入，只约束 `Write` / `Edit` / `NotebookEdit`，不是 Bash 或 OS 级隔离。
- 跨会话续跑按阶段：执行中由原 `agent-*` 恢复，仅重派未交接或交接失效的模块；检测中用 `/cc-code:check-fix`；失败账本不重置；同会话可按运行号恢复。
- 前端（含纯视觉）第二次标准列出视觉规格；确认后工作流启动，独立检测员先写声明式 JSON，工作流内预检核对静态路由及每页 390×844、1440×900 两视口，通过后才开发；预检失败撤销开发资格，已冻结方案保留摘要防替换，不删除全部凭证；功能通过后真实浏览器实测样式计算值、坐标与尺寸（1 CSS px 容差）、相对布局与点击或填表，并逐张审阅 PNG。缺证据或拒绝不放行，视觉失败记任务失败账本，可提前交人，交付时复校图片。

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

先运行 `/cc-code:init` 查看只读预览与权限变更，明确确认后再初始化。旧版「批准，并切换到自动模式」已不再使用；现在按两次明确确认推进：先确认业务需求，再确认完整检测标准。

---

## English

### In one sentence

cc-code turns "chatting with an AI to write code" into a checkable, regression-protected, resumable delivery chain: you confirm the business requirements first, then separately confirm the full set of check standards; after the second confirmation the workflow starts first, with the checker drafting check scripts and any applicable visual plan, and development begins only after static preflight inside the workflow, followed by independent acceptance and regression. On the third cumulative failure of the whole task, it stops immediately and hands back to the developer.

### Three mainlines

| Scenario | Entry | Execution | Notes |
| --- | --- | --- | --- |
| New project / all modules | `/cc-code:plan-mvp` | `agent-mvp` | No old version, so no red-then-green; two confirmations, tests before code, preflight and independent acceptance still apply |
| Add / change a feature or the visual design | `/cc-code:plan-feature` | `agent-feature` / `agent-uiux` | Change only affected modules; new or changed assertions run red-then-green, old assertions regress |
| Fix a bug | `/cc-code:plan-debug` | `check-fix` | Produces a fix plan and a fix assertion; red-then-green proves both reproduction and resolution |

After the second confirmation the workflow starts: the checker drafts check scripts and any applicable visual plan → static preflight inside the workflow → develop or repair → gate and independent acceptance → final report. You then separately decide whether to run `/cc-code:pr` and `/cc-code:deploy`.

### One pipeline

```text
 Developer gives requirements
      │
      ▼
 Plan (read-only): interview → split modules / features / assertions → draw logic and prototypes → write the approval package
      │
      ▼
 First confirmation: business requirements only
      │  Freeze the draft and its hashes; print the full exact check standards
      ▼
 Second confirmation: confirm the check standards and execute
      │  Verify the text, hashes, project and chain, then write requirements, task id and approval baseline
      ▼
 Start the workflow: the checker drafts all check scripts and any applicable visual plan from the standards → static preflight inside the workflow
      │  Preflight fails: revoke development qualification, no development, stop and hand back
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
 Developer decides: /cc-code:pr → /cc-code:deploy
```

### Four highlights

| Highlight | How it is achieved |
| --- | --- |
| Two confirmations | The first confirms business requirements only; the second shows all exact check standards in full and executes only after an explicit confirmation. Any hash or scope drift rejects the apply |
| Tests before code and independent acceptance | After the second confirmation the workflow starts first; check scripts and any applicable visual plan are drafted before any business development and statically preflighted inside the workflow; a failed preflight revokes development qualification; the gate and checker are independent of the developer, who cannot certify its own work |
| Failure escalation | One task-wide failure ledger across modules, entries, stages and sessions; the 3rd failure stops and marks "human required", and resuming never resets the budget |
| Calling is not authorization | All 15 entries can be selected by the user or the model, and loading has no side effects; writing files, dispatching development, committing, pushing and deploying still require their own confirmation |

Additional boundary mechanisms:

- `facts.mjs` reads only Git file names and the module table to compute affected modules and reverse impact; it does not read business file content, write files or cache.
- `dispatch.mjs` verifies the approved contract and task before dispatch and uses an atomic exclusive claim to stop another session from dispatching the same task twice; it never preempts a live task by time, releases automatically on a normal session end, and leaves abnormal cases to manual `inspect` / `release`.
- Before delivery, `verify` reruns `gate-proof delivery` after checks are compliant; if the current task and measured evidence disagree, the result is stale. The report contains per-assertion checks, recent failure history and a short acceptance fingerprint.
- The plain-chat fallback accepts only the same session, same task and the original text of the current draft: the first reply explicitly says "confirm requirements" or "requirements are fine", and the second says "confirm check standards and execute".
- File tools are checked by stage, path, role and symlink for writes; this covers only `Write` / `Edit` / `NotebookEdit` and is not Bash-level or OS-level isolation.
- Cross-session resume follows the stage: in executing the original `agent-*` resumes and re-dispatches only modules not handed over or with an invalid handoff; in checking use `/cc-code:check-fix`; the failure ledger is never reset; the same session can resume by run id.
- For frontend work, including visual-only changes, the second confirmation's standards include visual specifications; after confirmation the workflow starts and the independent checker first writes declarative JSON; preflight inside the workflow checks static routes and both 390×844 and 1440×900 viewports per page, and development starts only after passing; a failed preflight revokes development qualification, while the frozen plan keeps its digest to prevent substitution rather than deleting all vouchers; after functional checks pass, a real browser measures computed CSS values, coordinates and sizes (1 CSS px tolerance), relative layout and click or form actions, followed by per-image PNG review. Missing evidence or rejection blocks passing; visual failures count in the task failure ledger and may hand back early; delivery rechecks the images.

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

Run `/cc-code:init` to see a read-only preview and permission changes first, and confirm explicitly before initializing. The old "approve and switch to auto mode" prompt is gone; the flow now advances through two explicit confirmations: business requirements first, then the full check standards.

---

[下一页：它是什么 →](01-what-is.md)
