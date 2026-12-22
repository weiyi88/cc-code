# 为什么用它 · Why use it

## 中文

### 问题：AI 写代码的三种常见方式

| 方式 | 怎么做 | 缺什么 |
| --- | --- | --- |
| 直接 Chat | 把需求丢给对话，AI 写完自己说「好了」 | 没有独立验收；换个会话就断片；改动会悄悄弄坏旧功能 |
| Vibe Coding | 快速生成、边看边改、凭感觉推进 | 需求不留档；没有回归；结果对不对全靠人眼；团队无法复用 |
| cc-code | 需求先确认、检测标准再确认，第二次确认后启动工作流，先制定检测脚本与适用视觉方案并在工作流内预检，独立检测与门禁验收，状态机推进 | 需要先花一次时间完成两次确认；断言写不好会成为瓶颈 |

**核心差别不在「AI 会不会写代码」，而在「谁来判定写对了、标准会不会被悄悄放宽、改坏了会不会被发现、失败会不会无限重试」。**

### 一张对比表

| 能力 | 直接 chat | vibe coding | cc-code |
| --- | --- | --- | --- |
| 需求是否留档 | 对话里，通常不留 | 通常不留 | 落在 `.cc-code/`，可追溯、可续跑 |
| 谁判定「做完了」 | AI 自己 | 人眼 | 独立检测角色 + 脚本跑结果 |
| 需求与检测标准 | 混在一起，容易默认放宽 | 靠人现场判断 | 分开两次确认；第二次完整展示全部精确标准 |
| 测试与开发的顺序 | 先代码后补测试 | 通常没有测试 | 第二次确认后先启动工作流，检测脚本与适用视觉方案先于业务生成并在工作流内静态预检，通过才派开发 |
| 回归保护 | 无 | 无 | 检测脚本永久保留，按反向依赖重跑受影响模块 |
| 跨会话 / 断线 | 断片 | 断片 | 状态脚本 + 钩子按阶段续跑（执行中由原 `agent-*`、检测中用 `check-fix`；同会话可按运行号恢复），失败账本跨会话保持 |
| 影响面判断 | 靠人回忆与搜索 | 凭感觉 | `facts.mjs` 只读文件名与模块表，按反向依赖算受影响模块；不读业务内容、不写文件、不缓存 |
| 重复派发 | 无约束 | 无约束 | `dispatch.mjs` 对同一任务原子独占领取，其他会话拒绝重复派发；不按时间抢占活任务 |
| 交付前核对 | 无 | 无 | `verify` 在符合时再跑 `gate-proof delivery`；任务与实测证据不一致判过期 |
| 长任务稳定性 | 容易忘步骤 | 容易跑偏 | 工作流固定流程，循环与轮次由脚本控制 |
| 失败处理 | 反复重试 | 反复重试 | 全任务最多 2 次修复，第 3 次失败立即停止交人 |
| 改动边界 | 直接改主线 | 直接改主线 | 批准基线限定允许改动路径；停在 PR 前，交报告由人决定 |
| 最适合 | 问答、小脚本 | 原型、演示 | 要长期维护、要验收的功能 |

### 重点一：自动化与明确的确认点

批准并完成两次确认之后，人不再需要盯着每一步。

```text
 提出需求
   │
   ├─ 规划：只读访谈、切分、画逻辑与原型、写确认包
   ├─ 第一次确认：只确认业务需求
   ├─ 第二次确认：确认完整检测标准并执行
   ├─ 启动工作流：检测员制定全部检测脚本与适用视觉方案 → 工作流内静态预检
   ├─ 开发或修复：只在预检通过后派发；预检失败撤销开发资格并停止交人
   ├─ 门禁：安装、登记、覆盖、空环境反证、零注释、构建、启动、检测、先红后绿
   ├─ 失败循环：按失败账本修复、重写脚本或诊断；第 3 次失败停止
   └─ 收尾：证据齐全才标记完成，出报告，在 PR 前停下
```

- 人只在关键点出现：**第一次确认业务需求**、**第二次确认检测标准**、**决定是否 PR 与部署**。
- 中间的循环由工作流与脚本控制，不靠模型「记得下一步」。
- 不擅自提交、不擅自部署；PR 与部署始终由人另行触发和确认。

### 重点二：效率来自减少返工与不必要消耗

| 机制 | 省在哪 |
| --- | --- |
| 一个脑子规划 | 没有多角色轮流接力，减少交接中丢失「为什么」 |
| 规划资料一次拿全 | 模块表、断言原文、页面元素、接口、规则由脚本整理，不用逐个文件翻找 |
| 契约先行并发 | 依赖关系先写清，可并行模块按契约开工，不等依赖模块完成 |
| 脚本与开发分工 | 检测脚本只依赖标准原文，先于业务写好并预检，减少「代码写完才发现脚本迁就实现」的返工 |
| 门禁分准备与运行两段 | 避免单个子任务命令超时；门禁只给结果与下一步，不靠主会话手工拼步骤 |
| 重跑不需要模型 | 检测脚本是普通脚本，回归时直接运行 |
| 子 agent 只开必要工具 | 使用专用角色并限制工具，不加载无关项目说明 |
| 静态预检挡在开发前 | 缺脚本、空脚本、语法错误、过弱脚本不进入业务开发，减少带缺口开工 |

不对并发数或并行度承诺具体耗时收益；实际耗时取决于项目、环境和用例。耗时历史只用于给**明确隔离**的并行用例排序，不改变通过或失败判定。

### 重点三：质量靠机器闸门，不靠「让 AI 更仔细」

```text
 ① 两次确认          需求与全部精确检测标准分开确认，模型不能把「同意需求」当成「同意标准」
 ② 先测后写          全部检测脚本先于业务生成，写脚本只看标准原文，不迁就实现
 ③ 静态预检          工作流内检查缺脚本、空体、语法、过弱、过期；不通过撤销开发资格、停止交人
 ④ 空环境反证        应用不在时脚本仍通过 = 永远通过的假脚本，判不合格并要求重写
 ⑤ 先红后绿          新断言在旧版本上必须失败；旧版通过需诊断，模型不能直接豁免
 ⑥ 独立验收          门禁与检测角色独立于开发，开发不能自证通过
 ⑦ 零注释扫描        生成项目源码与测试不许出现注释，工具指令除外
 ⑧ 失败账本          全任务累计第 3 次失败立即停止并标记需要人，跨会话不复位
 ⑨ 只读影响面        只读文件名与模块表，不读业务内容、不写文件、不缓存
 ⑩ 派发去重          同任务原子独占领取，其他会话拒绝重复派发；不按时间抢占
 ⑪ 交付前复核        检测符合时核对当前任务与实测证据；报告含逐项断言、失败历史与短指纹
 ⑫ 回退确认          普通对话只认同会话、同任务、当前稿件原文；第一份确认需求，第二份确认标准
 ⑬ 写入边界          文件工具按阶段、路径、角色、符号链接检查；不是 Bash 或 OS 级隔离
 ⑭ 前端独立验收      视觉规格随第二份标准确认；第二次确认后工作流启动，声明式方案在工作流内预检两视口，通过后才开发，真实浏览器实测并逐图审阅
```

再加两条长期保护：

- **脚本永久保留**：改动到哪个模块，就按反向依赖重跑受影响模块的脚本，回归不需要 AI。
- **批准基线与范围对账**：第二次确认时记录允许改动路径与基线；超出批准路径、出现无凭证的事前改动或标准漂移都会拒绝继续。

### 为什么这些机制真能生效

| 判断 | 依据 |
| --- | --- |
| 需求与标准必须分开确认 | 同意需求不等于同意检测标准；标准在未展示时被默认批准，就会失去约束力 |
| 检测必须独立 | 写标准的人不判结果；自己证明自己做完了，等于没有验收 |
| 判定必须靠脚本 | 模型会说「已完成」，脚本只认状态码、页面元素、文案、数据与检测库结果 |
| 循环必须写进代码 | 让模型自己数轮数、记下一步，会跳步骤；工作流流程固定、可续跑 |
| 阶段必须落盘 | 长访谈、压缩、后台任务之后模型会忘；写进文件并由钩子注入才稳 |
| 能用脚本就不用模型 | 范围、编号、对比表、执行预估、报告数字由脚本生成，不靠模型算 |
| 失败必须有限额 | 没有共享账本，换模块、换入口、换会话就会重新计次；共享账本让失败必然升级到人 |
| 影响面必须只读可核对 | 只读 Git 文件名与模块表就足以定位模块与反向影响，读取业务内容既无必要也扩大敏感面；`facts.mjs` 明确不读、不写、不缓存 |
| 派发需要防重 | 同一任务被两个会话同时领取会重复写代码与计数；原子独占领取把并发收敛到一个会话，且不按时间误抢活任务 |
| 交付必须对得上实测 | 检测通过后代码、需求或证据仍可能漂移；`gate-proof delivery` 核对任务、范围、脚本与实测证据，对不上就判过期 |
| 口头确认必须绑定当前稿件 | 只说「确认」可能与已改过的草案错位；回退确认把会话、任务与当前稿件原文指纹绑定，第一份和第二份分别对应需求与标准 |
| 前端视觉也要独立判 | 功能通过不代表页面与规格一致；第二次确认后工作流启动，检测员先写声明式方案并在工作流内预检，真实浏览器实测样式、尺寸、相对布局与交互，再逐图审阅，缺证据不放行 |

### 适用边界（诚实说）

- 规划仍需人参与：两次确认都需要人看懂业务与标准；断言写得含糊，检测就守不住。
- 检测依赖可运行的应用：项目命令跑不通时，结果只能标「未核实」，未核实不算通过。
- 静态预检不运行测试、不启动应用：它只证明脚本在结构和覆盖上可用，真实执行由门禁完成。
- 前端视觉独立验收不等于像素级全自动：它核对计算样式、坐标尺寸（允许 1 CSS px）、相对布局、点击或填表与 PNG；动态路由与语义覆盖仍由检测员核对，不能替代人的设计判断。截图使用安全测试数据，留在忽略的本地运行目录；复核回执只绑定证据，不是身份认证。
- 文件写入检查只覆盖文件工具：按阶段、路径、角色与符号链接拦截，不是 Bash 或 OS 级隔离，不能当作系统沙箱。
- 普通对话回退只认同会话、同任务、当前稿件原文：换会话、换任务或稿件已变，都不能沿用旧回复作为确认。
- 没有旧版本就没有先红后绿：`plan-mvp` 明确跳过；旧版本无法启动、缺少旧提交、超时或脚本故障记为未核实，不能当作预期 RED。
- 它不是「零思考」：你仍要决定做什么、验收标准是什么；cc-code 保证的是「做了之后有人按标准验收，失败有限度」。

---

## English

### The problem: three common ways to have an AI write code

| Way | How it works | What is missing |
| --- | --- | --- |
| Direct chat | Give the requirement to the chat; the AI writes and says "done" | No independent acceptance; a new session loses context; changes silently break old features |
| Vibe coding | Generate fast, tweak by eye, move by feel | Requirements are not recorded; no regression; correctness depends on human eyes; hard to reuse across a team |
| cc-code | Confirm requirements, then confirm check standards; after the second confirmation the workflow starts, drafts check scripts and any applicable visual plan and preflights them inside the workflow; independent checking and gate acceptance; state machine advances | You must spend time on two confirmations first; weak assertions become the bottleneck |

**The core difference is not "whether the AI can write code", but "who decides it is correct, whether the standards are silently relaxed, whether breakage is detected, and whether failures retry forever".**

### Side-by-side

| Capability | Direct chat | Vibe coding | cc-code |
| --- | --- | --- | --- |
| Requirements recorded | Usually not | Usually not | Stored in `.cc-code/`, traceable and resumable |
| Who decides "done" | The AI itself | Human eyes | Independent checker + scripts |
| Requirements vs check standards | Mixed; tends to be relaxed | Judged on the spot | Two separate confirmations; the second shows all exact standards in full |
| Order of tests and code | Code first, tests patched later | Usually no tests | After the second confirmation the workflow starts first; check scripts and any applicable visual plan are drafted before business code and statically preflighted inside the workflow; development is dispatched only after passing |
| Regression protection | None | None | Check scripts kept forever; reverse dependencies select affected modules to rerun |
| Cross-session / reconnect | Lost | Lost | State script + hooks resume by stage (executing: original `agent-*`; checking: `check-fix`; same session by run id); the failure ledger survives sessions |
| Impact analysis | Human memory and search | Guesswork | `facts.mjs` reads only file names and the module table to compute affected modules through reverse dependencies; no business content, no writes, no cache |
| Duplicate dispatch | Unrestricted | Unrestricted | `dispatch.mjs` atomically claims a task exclusively; other sessions are denied a second dispatch, and live tasks are never preempted by time |
| Pre-delivery verification | None | None | `verify` reruns `gate-proof delivery` when compliant; a task/evidence mismatch is stale |
| Stability of long tasks | Forgets steps | Drifts | Fixed workflow; loops and rounds controlled by scripts |
| Failure handling | Retries repeatedly | Retries repeatedly | At most 2 repairs per task; the 3rd failure stops and hands back |
| Change boundary | Edits the main line | Edits the main line | Approval baseline limits allowed paths; stops before PR with a report |
| Best for | Q&A, small scripts | Prototypes, demos | Features that must be maintained and accepted |

### Highlight 1: automation with explicit confirmation points

After two confirmations, nobody has to watch every step.

```text
 Give requirements
   │
   ├─ Plan: read-only interview, split, logic and prototypes, approval package
   ├─ First confirmation: business requirements only
   ├─ Second confirmation: full check standards and execute
   ├─ Start the workflow: the checker drafts all check scripts and any applicable visual plan → static preflight inside the workflow
   ├─ Develop or repair: dispatched only after preflight passes; failed preflight revokes development qualification and stops
   ├─ Gate: install, register, coverage, vacuity check, zero comments, build, start, run, red-then-green
   ├─ Failure loop: repair, rewrite scripts or diagnose per the ledger; stop at failure 3
   └─ Finish: mark complete only with complete evidence, print report, stop before PR
```

- A human appears at the key points: **first confirmation of business requirements**, **second confirmation of check standards**, and **deciding whether to open a PR or deploy**.
- The loop in between is controlled by the workflow and scripts, not by the model "remembering the next step".
- It never commits or deploys on its own; PR and deploy are always triggered and confirmed separately by a human.

### Highlight 2: efficiency comes from less rework and fewer wasted steps

| Mechanism | Where it saves |
| --- | --- |
| One planning brain | No multi-role relay where every handoff loses the "why" |
| All planning context in one command | Module table, assertion text, page elements, endpoints and rules are assembled by scripts; no file-by-file hunting |
| Contract-first concurrency | Dependencies are written down first; parallel modules start against contracts without waiting for dependencies |
| Separated script and code work | Check scripts depend only on the standard text and are written and preflighted before business code, avoiding tests that bend to implementation |
| Gate split into prepare and run | Avoids single subtask command timeouts; the gate returns results and next step instead of making the main session assemble steps |
| Reruns need no LLM | Check scripts are plain scripts and run directly for regression |
| Subagents enable only needed tools | Dedicated roles with restricted tools do not load unrelated project instructions |
| Static preflight before development | Missing, empty, syntactically broken or weak scripts never enter business development, reducing work started with gaps |

No specific time savings are promised for concurrency or parallelism; actual time depends on the project, environment and cases. Timing history only orders **explicitly isolated** parallel cases; it never changes pass or fail verdicts.

### Highlight 3: quality comes from machine gates, not "asking the AI to be careful"

```text
 1. Two confirmations   Requirements and all exact check standards are confirmed separately; the model cannot treat "requirements approved" as "standards approved"
 2. Tests before code   All check scripts are written from the standards before business code, never bent to implementation
 3. Static preflight    Inside the workflow checks missing scripts, empty bodies, syntax, weakness, staleness; failure revokes development qualification and stops
 4. Vacuity check       A script that still passes with no app running passes forever; it is rejected and rewritten
 5. Red-then-green      New assertions must fail on the old version; passing there needs diagnosis, not a model waiver
 6. Independent acceptance   Gate and checker are independent of the developer, who cannot certify its own work
 7. Zero-comment scan   No comments in generated source or tests, except tool directives
 8. Failure ledger      The 3rd cumulative failure stops and marks "human required"; resuming does not reset it
 9. Read-only impact    Reads only file names and the module table; no business content, file writes or caching
 10. Exclusive dispatch Atomically claims a task; other sessions are denied duplicate dispatch, with no time preemption
 11. Pre-delivery check Reconciles the current task with measured evidence when compliant; reports carry per-assertion checks, failure history and a short fingerprint
 12. Fallback confirmation Plain chat accepts only the same session, task and original draft text; the first confirms requirements, the second confirms standards
 13. Write boundary File tools are checked by stage, path, role and symlink; not Bash-level or OS-level isolation
 14. Independent frontend check Visual specs are confirmed with the second standards; after the second confirmation the workflow starts, declarative cases preflight both viewports inside the workflow, development follows only after passing, then a real browser measures and each image is reviewed
```

Plus two long-term protections:

- **Scripts are kept forever**: touching a module reruns the affected modules selected by reverse dependencies; regression needs no LLM.
- **Approval baseline and scope reconciliation**: the allowed write paths and baseline are recorded at the second confirmation; out-of-scope writes, unvouchered preflight changes or standard drift reject continuation.

### Why these mechanisms actually work

| Judgment | Basis |
| --- | --- |
| Requirements and standards need separate confirmations | Agreeing to requirements is not agreeing to check standards; standards approved by default without being shown lose their binding force |
| Checking must be independent | The party who writes the standard does not judge the result; self-certification is no acceptance |
| Judgment must come from scripts | A model says "done"; a script only accepts status codes, page elements, copy, data and check-library results |
| The loop must live in code | A model counting rounds and remembering steps skips steps; a workflow has a fixed, resumable flow |
| The stage must be persisted | After a long interview, compaction or a background task the model forgets; writing to a file and injecting via hooks is stable |
| Use scripts instead of the model where possible | Scope, numbering, change tables, estimates and report numbers are produced by scripts, not computed by the model |
| Failures need a finite budget | Without a shared ledger, changing module, entry or session resets the count; a shared ledger forces escalation to a human |
| Impact analysis must be read-only and checkable | Git file names plus the module table are enough to locate modules and reverse impact; reading business content is unnecessary and widens the sensitive surface, so `facts.mjs` never reads, writes or caches |
| Dispatch needs de-duplication | Two sessions claiming one task would duplicate code writes and failure counts; an atomic exclusive claim converges concurrency to one session without preempting a live task by time |
| Delivery must match measured evidence | Code, requirements or evidence can still drift after checks pass; `gate-proof delivery` reconciles task, scope, scripts and measured evidence, and calls a mismatch stale |
| A spoken confirmation must bind the current draft | Saying "confirm" can be misaligned with a changed draft; fallback confirmation binds session, task and original draft fingerprint, with the first reply for requirements and the second for standards |
| Frontend visuals need independent judgment too | Functional passing does not mean the page matches the spec; after the second confirmation the workflow starts, the checker first writes declarative cases and preflights them inside the workflow, a real browser measures styles, sizes, relative layout and interactions, then each image is reviewed; missing evidence blocks passing |

### Boundaries (honest)

- Planning still needs a human: both confirmations require a human to understand the business and standards; vague assertions cannot be defended by checking.
- Checking depends on a runnable app: if project commands do not run, results can only be marked "unverified", and unverified is not a pass.
- Static preflight does not run tests or start the app: it only proves scripts are structurally and coverage-wise usable; real execution belongs to the gate.
- Independent frontend visual acceptance is not fully automated pixel matching: it checks computed styles, coordinates and sizes (1 CSS px tolerance), relative layout, click or form actions and PNG images; dynamic routes and semantic coverage are still checked by the checker, and human design judgment remains essential. Screenshots use safe test data and stay in an ignored local runtime directory; review receipts bind evidence, not identity authentication.
- File-write checks cover file tools only: they intercept by stage, path, role and symlink, not Bash-level or OS-level isolation, and are not a system sandbox.
- The plain-chat fallback accepts only the same session, same task and original draft text: a new session, another task or a changed draft cannot reuse an old reply as confirmation.
- No old version means no red-then-green: `plan-mvp` explicitly skips it; an old version that cannot start, a missing old commit, timeout or script fault is "unverified", never expected RED.
- It is not "zero thinking": you still decide what to build and what acceptance means; cc-code guarantees that afterwards someone checks against the standard, with a bounded failure budget.

---

[← 上一页：它是什么](01-what-is.md) | [返回目录](README.md) | [下一页：三条链路 →](03-chains.md)
