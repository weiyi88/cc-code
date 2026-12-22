# 相关资料 · Reference

## 中文

### 命令速查

| 我想…… | 命令 |
| --- | --- |
| 从零做一个项目 | `/cc-code:plan-mvp` |
| 给现有项目加功能 / 改功能 / 改视觉 | `/cc-code:plan-feature` |
| 修一个错误 | `/cc-code:plan-debug` |
| 让项目接入 cc-code | `/cc-code:init` |
| 检测通过后准备交付 | `/cc-code:pr` |
| 上线 | `/cc-code:deploy` |
| 看版本 | `/cc-code:version` |
| 一句话小改动（确认后转规划） | `/cc-code:just-do-it` |
| 中断后继续（执行中 / 检测中） | `/cc-code:agent-*`（执行中）/ `/cc-code:check-fix`（检测中）；同会话按运行号恢复 |
| 只看项目进度 / 介绍 | `/cc-code:project_resume` |
| 只问一个简单问题 | `/cc-code:short` |

### 一次任务的完整生命周期

```text
 初始化（先只读预览，确认后执行；新项目与已有项目都先做）
   │
   ▼
 规划入口（新项目 / 功能改动 / 修错）
   │  规划模式只读：访谈 → 切分 → 逻辑图、原型、范围表 → 确认包 → 自检
   ▼
 第一次确认：只确认业务需求
   │  冻结草案与哈希，完整展示全部精确检测标准
   ▼
 第二次确认：确认检测标准并执行
   │  核对原文、哈希、项目与链路；写入需求、任务号、批准基线
   ▼
 启动工作流：检测员制定全部检测脚本与适用视觉方案 → 工作流内静态预检
   │  前端方案核对静态路由与每页 390×844、1440×900 两视口
   │  预检失败：撤销开发资格，停止交人；已冻结视觉方案保留摘要防替换，不删除全部凭证
   ▼
 派发前校验并独占领取（同一任务只允许一个会话）→ 开发或修复 → 门禁 → 功能通过后前端真实浏览器实测与逐图审阅 → 独立验收 → 修复循环（最多 2 次，第 3 次失败停止）
   │
   ▼
 交付前复核：检测符合后核对当前任务与实测证据（前端复校图片）
   │  不一致：判为过期，不能交付
   ▼
 四段报告（PR 前停下；含逐项断言、最近失败历史与验收指纹）
   │
   ├─ 通过 → 待 pr → 开发者另行确认：/cc-code:pr → /cc-code:deploy
   └─ 未通过 / 需要人 → 开发者按报告处理，明确复位后再开始新任务
```

普通对话回退只认同会话、同任务、当前稿件原文：第一份明确「确认需求」或「需求没问题」，第二份明确「确认检测标准并执行」。

续跑按阶段：同会话可按运行号恢复；跨会话执行中由原 `agent-*` 恢复、仅重派未交接或交接失效的模块，检测中用 `/cc-code:check-fix`；失败账本不重置。

### 插件文件地图

```text
 .claude-plugin/   plugin.json · marketplace.json
 CLAUDE.md         宪法唯一源（初始化时机械注入生成项目）
 agents/           dev · checker · runner
 hooks/            hooks.json · chain.mjs（会话、提示、计划确认、文件工具写入边界与停止钩子，零 LLM）
 references/       链路规则 · 执行步骤 · 计划规则 · 断言清单 · 前端默认值 · 三个工作流
 scripts/          状态 · 只读事实索引 · 需求与预检（含文件写入边界与视觉预检）· 门禁 · 配置 · 零注释 · 初始化 · 版本 · 注入宪法
 scripts/lib/      两次确认 · 标准校验 · 派发独占 · 视觉方案与复核 · 证据指纹 · 反向依赖 · 失败账本 · 共用实现
 skills/           15 个用户/模型双调用入口
 templates/        入口与宪法 · 需求 / 设计 / 确认包模板 · 检测共用库与运行脚本
 tests/            状态、确认、预检、门禁预算、分片、工作流与文档契约测试
 docs/             架构说明
```

### 版本演进

| 版本 | 重点 |
| --- | --- |
| 2.0.0 | 单脑规划 + 状态机链路 + 并发开发与检测；删除多角色架构 |
| 2.1.0 | 检测员只写不跑、统一登记、共享检测库、脚本核对、先红后绿 |
| 2.2.0 | 门禁一条命令、空环境反证、规划资料一次拿全 |
| 2.3.0 | `profile.json` 动态配置、门禁零注释检查、修复轮数累计 |
| 2.4.0 | 执行阶段整体交给工作流、命令执行员、收尾报告 |
| 2.5.0 | 基准测试、规划资料分段注入、确认包草稿 |
| 2.6.0 | 确认包补丁拼装、批准直达工作流、检测员自查记号、脚本排报告、先攻前提 |
| 3.0.0 | 15 个入口双调用且调用不等于授权；两次明确确认（先需求、后检测标准）；先写全部脚本再静态预检；门禁准备/运行两段；全任务失败账本第 3 次失败停止并跨会话保持需要人标记；反向依赖与批准基线对账；检测默认串行、仅首行隔离声明可并行；旧版 GREEN 须诊断、环境未核实不算业务 RED |

1.x 的多角色架构保留在标签 `v1.27.8-final`。

### 安装

```text
/plugin marketplace add https://github.com/weiyi88/cc-code.git
/plugin install cc-code
/cc-code:init
```

建议：

- 先运行 `/cc-code:init` 查看只读预览，确认将写入或合并的文件与最小权限后再执行。
- 新项目从 `plan-mvp` 开始；已有代码的项目也先 `init`，再用 `plan-feature` 描述改动。
- 旧版「批准，并切换到自动模式」已不再使用；按两次明确确认推进，第二次明确说「确认检测标准并执行」。
- 浏览器检测优先使用系统 Chrome；没有可用系统 Chrome 时用插件提供的浏览器安装入口，不要直接执行裸 Playwright 安装命令。
- 如果装了 codegraph，可在项目中运行一次 `codegraph init`；它是可选增强，不是执行前提，不承诺速度提升。

### 常见问题

| 现象 | 处理 |
| --- | --- |
| 第一次确认后还没看到全部标准 | 标准可随时重新取回；第二次确认必须展示完整精确检测标准，不能摘要或抽子集 |
| 只说「批准」没有确认标准 | 不算第二次确认；需明确「确认检测标准并执行」，脚本会核对原文、哈希、项目与链路 |
| 标准或范围发生变化后被拒绝应用 | 冻结草案保留、阶段不变；重新走确认，不能用旧批准执行新内容 |
| 静态预检不通过 | 撤销开发资格、不派业务开发，保守停止交人；已冻结视觉方案保留摘要防替换，不删除全部凭证；按缺口补脚本或需求后再处理，不能「带着缺口先做」 |
| 检测脚本被判过弱或空环境反证失败 | 检测角色按提示重写：补上漏掉的文案 / 错误码 / 测试标识，或改成真的请求被测应用 |
| 先红后绿出现旧版本通过（绿） | 不能由模型直接豁免；检测角色诊断是脚本太松（重写）还是功能原本已存在（记入报告）；修错链路确认原本存在则模块挂起 |
| 旧版本无法启动 / 缺旧提交 / 超时 / 脚本故障 | 记为未核实，不是业务失败的红，也不通过；不会冒充 RED |
| 修错时旧版本也通过修复断言 | 经诊断确认功能原本已存在则模块挂起，由开发者决定 |
| 累计第 3 次失败 | 立即停止并标记需要人；不再派修复、不新开预算；续跑、重试、换入口都不重置账本，只有开发者明确复位才清空 |
| 工作流中断 | 同会话可按运行号恢复；跨会话按阶段：执行中由原 `agent-*` 恢复，仅重派未交接或交接失效的模块，检测中用 `/cc-code:check-fix`；失败账本不重置 |
| 同一任务被重复派发 | `lib/dispatch.mjs` 在派发前核对批准契约与任务并原子独占领取；同一会话可重入，其他会话被拒；不按时间抢占活任务，正常结束自动释放，异常用 `inspect` / `release` 人工核对 |
| 影响面是怎么算的 | `facts.mjs` 只读 Git 文件名与 `.cc-code/prd` 模块表，输出模块、依赖、文件归属与反向影响；不读业务文件内容、不写文件、不缓存，不是语义分析 |
| 检测结果与当前任务不一致 | `verify` 的交付前 `gate-proof delivery` 复核判为过期（退出 3），需重新检测，不能用旧证据交付 |
| 报告如何呈现断言、失败与短指纹 | `report.json` 含逐项断言 `checks`（pass / flaky / fail / unverified）、最近 3 条 `failureHistory`（不含脚本内容）与 `inputHash`；文字报告显示 `inputHash` 前 12 位作为验收指纹 |
| 普通对话回退如何认可确认 | 只认同会话、同任务、当前稿件原文：第一份明确「确认需求」或「需求没问题」，第二份明确「确认检测标准并执行」；换会话、换任务或稿件变化不沿用 |
| 文件工具检查是不是沙箱 | 不是。`Write` / `Edit` / `NotebookEdit` 按阶段、批准路径、角色与符号链接检查；不是 Bash 或 OS 级隔离 |
| 前端视觉方案如何预检 | 第二次确认的完整标准列出视觉规格；确认后工作流启动，独立检测员先写声明式 JSON；工作流内预检核对静态路由及每条路径 390×844、1440×900 两视口，通过后才开发；预检失败撤销开发资格，已冻结方案保留摘要防替换，不删除全部凭证；动态路由与语义覆盖由检测员核对 |
| 前端视觉如何实测与复核 | 功能通过后真实浏览器核对 CSS 计算值、坐标与尺寸（允许 1 CSS px）、相对布局、点击或填表并生成 PNG；检测员逐图独立审阅，缺证据或拒绝不放行；视觉失败记任务失败账本，可提前交人；交付前复校图片；截图用安全测试数据留在忽略的本地运行目录；回执绑定证据，不是身份认证 |
| 并发没有生效 | 默认串行；只有检测脚本第一行独立写 `export const isolated = true;` 且真正满足数据隔离，才会按 `check.parallelism` 并行；脚本互相依赖或依赖全局状态必须保持串行 |
| 项目命令跑不通 | 检测结果标「未核实」，未核实不算通过；先在项目里把安装 / 构建 / 启动命令跑通 |
| 初始化会改我的设置吗 | 先只读预览；只为 `.claude/settings.json` 补缺失的 4 条执行类 Skill 允许项，保留现有 allow / deny / ask 与其他设置；文件不是合法 JSON 时跳过并提示 |

### 链接与许可

- 仓库：https://github.com/weiyi88/cc-code
- 架构说明：[docs/ARCHITECTURE.md](https://github.com/weiyi88/cc-code/blob/master/docs/ARCHITECTURE.md)
- 许可：MIT

---

## English

### Command cheat sheet

| I want to… | Command |
| --- | --- |
| Build a project from scratch | `/cc-code:plan-mvp` |
| Add / change a feature or the visual design | `/cc-code:plan-feature` |
| Fix a bug | `/cc-code:plan-debug` |
| Bring a project into cc-code | `/cc-code:init` |
| Prepare delivery after checks pass | `/cc-code:pr` |
| Deploy | `/cc-code:deploy` |
| Check versions | `/cc-code:version` |
| Make a one-sentence small change (routes to planning after confirmation) | `/cc-code:just-do-it` |
| Resume after an interruption (executing / checking) | `/cc-code:agent-*` (executing) or `/cc-code:check-fix` (checking); the same session resumes by run id |
| View project progress / introduction | `/cc-code:project_resume` |
| Ask a simple question | `/cc-code:short` |

### The full lifecycle of one task

```text
 Initialize (read-only preview first, execute after confirmation; for both new and existing projects)
   │
   ▼
 Planning entry (new project / feature change / bug fix)
   │  Plan mode read-only: interview → split → logic diagram, prototypes, scope table → approval package → self-check
   ▼
 First confirmation: business requirements only
   │  Freeze the draft and hashes; print all exact check standards in full
   ▼
 Second confirmation: confirm check standards and execute
   │  Verify text, hashes, project and chain; write requirements, task id, approval baseline
   ▼
 Start the workflow: the checker drafts all check scripts and any applicable visual plan → static preflight inside the workflow
   │  Visual plan checks static routes and both 390×844 and 1440×900 viewports per page
   │  Preflight fails: revoke development qualification, stop and hand back; the frozen visual plan keeps its digest to prevent substitution rather than deleting all vouchers
   ▼
 Validate and claim exclusively before dispatch (only one session per task) → develop or repair → gate → after functional passing, frontend real-browser measurement and per-image review → independent acceptance → repair loop (at most 2; failure 3 stops)
   │
   ▼
 Pre-delivery verification: after checks pass, reconcile the current task with measured evidence (frontend rechecks images)
   │  Mismatch: marked expired, not deliverable
   ▼
 Four-part report (stop before PR; includes per-check assertions, recent failure history and acceptance fingerprint)
   │
   ├─ Pass → ready for PR → developer separately confirms: /cc-code:pr → /cc-code:deploy
   └─ Fail / human required → developer handles per report, explicitly resets, then starts a new task
```

The plain-chat fallback accepts only the same session, same task and original draft text: the first reply explicitly says "confirm requirements" or "requirements are fine", the second says "confirm check standards and execute".

Resume follows the stage: the same session can resume by run id; across sessions, executing resumes through the original `agent-*` and re-dispatches only modules not handed over or with an invalid handoff, while checking uses `/cc-code:check-fix`; the failure ledger is never reset.

### Plugin file map

```text
 .claude-plugin/   plugin.json · marketplace.json
 CLAUDE.md         single source of the constitution (mechanically injected by init)
 agents/           dev · checker · runner
 hooks/            hooks.json · chain.mjs (session, prompt, plan confirmation, file-tool write boundary and stop hooks; zero LLM)
 references/       chain rules · execution steps · plan rules · assertion checklist · frontend defaults · three workflows
 scripts/          state · read-only fact index · requirements and preflight (including file-write boundary and visual preflight) · gate · config · zero comments · init · version · constitution injection
 scripts/lib/      two confirmations · standards verification · exclusive dispatch · visual cases and review · evidence fingerprints · reverse dependencies · failure ledger · shared implementations
 skills/           15 user/model dual-invocation entries
 templates/        entry and constitution · requirement / design / approval templates · shared check library and runner
 tests/            state, confirmation, preflight, gate budget, sharding, workflow and doc-contract tests
 docs/             architecture notes
```

### Version evolution

| Version | Focus |
| --- | --- |
| 2.0.0 | Single-brain planning + state-machine chain + concurrent build and check; dropped the multi-role architecture |
| 2.1.0 | Checker writes but does not run; unified registration; shared check library; script lint; red-then-green |
| 2.2.0 | One-command gate; vacuity check; all planning context in one command |
| 2.3.0 | Dynamic `profile.json` config; zero-comment gate; cumulative fix rounds |
| 2.4.0 | Execution handed to the workflow; command runner; finish report |
| 2.5.0 | Benchmark suite; staged planning-context injection; approval-package draft |
| 2.6.0 | Approval-package patch assembly; approval directly invokes the workflow; checker self-check markers; script-generated report; premise-first diagnosis |
| 3.0.0 | 15 dual-invocation entries where calling is not authorization; two explicit confirmations (requirements first, check standards second); all scripts written before static preflight; gate split into prepare/run; task-wide failure ledger stops at failure 3 and keeps the human-required mark across sessions; reverse dependencies and approval-baseline reconciliation; serial checks by default, parallel only with a first-line isolation declaration; old-version GREEN needs diagnosis, environment UNVERIFIED is not business RED |

The 1.x multi-role architecture is kept at tag `v1.27.8-final`.

### Install

```text
/plugin marketplace add https://github.com/weiyi88/cc-code.git
/plugin install cc-code
/cc-code:init
```

Recommendations:

- Run `/cc-code:init` first to review the read-only preview, then confirm the files and minimal permissions to write or merge.
- Start new projects with `plan-mvp`; for existing code, run `init` first, then describe the change with `plan-feature`.
- The old "approve and switch to auto mode" prompt is gone; advance through two explicit confirmations and say "confirm check standards and execute" at the second.
- Browser checks prefer system Chrome; when no system Chrome is available use the plugin's browser install entry rather than running bare Playwright install commands.
- If codegraph is installed, run `codegraph init` once in the project; it is an optional enhancement, not an execution prerequisite, and promises no speed gain.

### FAQ

| Symptom | Handling |
| --- | --- |
| After the first confirmation, the standards have not been shown | Standards can be reprinted at any time; the second confirmation must display all exact check standards in full, never a summary or subset |
| Saying "approve" without confirming standards | Not the second confirmation; explicitly say "confirm check standards and execute"; scripts verify text, hashes, project and chain |
| Apply rejected after standards or scope changed | Frozen draft stays and the stage does not change; confirm again rather than executing new content with an old approval |
| Static preflight fails | Revokes development qualification and dispatches no business development; stop conservatively and hand back; the frozen visual plan keeps its digest to prevent substitution rather than deleting all vouchers; fill the gaps before continuing, never "start with gaps" |
| A check script is judged weak or fails the vacuity check | The checker rewrites it per the message: add missing copy / error codes / test ids, or make it actually request the app under test |
| Old version passes (green) in red-then-green | Never waived directly by the model; the checker diagnoses a weak script (rewrite) vs a pre-existing feature (record in report); on the bug-fix chain, confirmed pre-existing suspends the module |
| Old version cannot start / missing old commit / timeout / script fault | Recorded as unverified; not a business RED and not passing; never poses as RED |
| On a bug fix, the old version also passes the fix assertion | After diagnosis confirms the feature pre-existed, the module is suspended for the developer |
| Third cumulative failure | Stop immediately and mark human required; no more repairs or new budget; resume, retry and changing entries never reset the ledger; only an explicit developer reset clears it |
| The workflow is interrupted | The same session can resume by run id; across sessions, resume by stage: executing resumes through the original `agent-*` and re-dispatches only modules not handed over or with an invalid handoff, while checking uses `/cc-code:check-fix`; the failure ledger is never reset |
| The same task is dispatched twice | `lib/dispatch.mjs` validates the approved contract and task before dispatch and atomically claims the task exclusively; the same session may re-enter, other sessions are rejected; live tasks are not preempted by time, normal exit releases automatically, anomalies use `inspect` / `release` for manual reconciliation |
| How is impact calculated | `facts.mjs` reads only Git file names and the `.cc-code/prd` module table to output modules, dependencies, file ownership and reverse impact; it reads no business file content, writes no files and caches nothing — not semantic analysis |
| Check results do not match the current task | The pre-delivery `gate-proof delivery` check in `verify` marks them expired (exit 3); rerun checks rather than delivering old evidence |
| How the report shows assertions, failures and the short fingerprint | `report.json` has per-check assertions `checks` (pass / flaky / fail / unverified), up to 3 recent `failureHistory` entries (no script content) and `inputHash`; the text report shows the first 12 characters of `inputHash` as the acceptance fingerprint |
| How the plain-chat fallback accepts confirmation | Only the same session, same task and original draft text: first explicitly says "confirm requirements" or "requirements are fine", second says "confirm check standards and execute"; old replies do not carry over across sessions, tasks or changed drafts |
| Is the file-tool check a sandbox | No. `Write` / `Edit` / `NotebookEdit` are checked by stage, approved path, role and symlink; not Bash-level or OS-level isolation |
| How frontend visual cases are preflighted | The second confirmation's full standards list visual specifications; after confirmation the workflow starts and the independent checker first writes declarative JSON; preflight inside the workflow checks static routes and both 390×844 and 1440×900 viewports for every path before development starts; a failed preflight revokes development qualification, while the frozen plan keeps its digest to prevent substitution rather than deleting all vouchers; dynamic routes and semantic coverage are checked by the checker |
| How frontend visuals are measured and reviewed | After functional passing, a real browser checks computed CSS values, coordinates and sizes (1 CSS px tolerance), relative layout, click or form actions and produces PNG images; the checker reviews each image, and missing evidence or rejection blocks passing; visual failures count in the task failure ledger and may hand back early; pre-delivery rechecks images; screenshots use safe test data and stay in an ignored local runtime directory; receipts bind evidence, not identity authentication |
| Parallelism has no effect | Serial by default; only check scripts whose first line independently declares isolation with `export const isolated = true;` and truly satisfy data isolation run in parallel under `check.parallelism`; scripts with shared state or dependencies stay serial |
| Project commands do not run | Result is marked "unverified", and unverified is not a pass; make install / build / start work in the project first |
| Will init change my settings? | Read-only preview first; it only adds the 4 missing execution-skill allow entries to `.claude/settings.json`, preserving existing allow / deny / ask and other settings; invalid JSON is skipped with a warning |

### Links and license

- Repository: https://github.com/weiyi88/cc-code
- Architecture notes: [docs/ARCHITECTURE.md](https://github.com/weiyi88/cc-code/blob/master/docs/ARCHITECTURE.md)
- License: MIT

---

[← 上一页：Skill 与 Agent](05-skills-agents.md) | [返回目录](README.md)
