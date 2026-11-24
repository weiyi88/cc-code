# cc-code 架构说明

## 双层清单（参考 claude-seo marketplace 模式）

- `.claude-plugin/marketplace.json` — marketplace 元数据 + plugins 列表，供 `/plugin marketplace add` 消费。
- `.claude-plugin/plugin.json` — 单插件清单，声明 name/version/author。

两者并存：marketplace.json 让仓库可作为「插件市场」被添加，plugin.json 描述插件本身。

## 资产分布

```
skills/      17 个目录  → /cc-code:<name> 显式调用 或 自然语言自动触发
agents/       6 个 .md → pm / architect / dev / checker / uiux / curator（角色 = agent：主控只编排、派谁谁就是当前角色；uiux 为 L2 三件写者（`pages/<页码>-<页面名>/ux.md` / `global/ux-flow.md` / `global/design.md`），只在规划侧出场；curator 为经验整理 agent，后台静默，是经验库唯一写者；checker 自 1.17.0 起改造为检测员——check-fix 检测 / 汇总 / 复判、plan-debug 诊断，bugs.md 工单唯一写者，1.23.0 起由 `qa` 更名 `checker`、名字与职责对齐；agent-whole-qa 与 agent-debug 已于 1.21.0 删除）
hooks/        hooks.json + curator-reminder.sh（唯一的 Stop hook：经验整理保底提醒，只比时间戳，不调 AI、不联网；日常执行已不写验收记录，hook 仅在验收记录变化时触发）
scripts/     init.sh + sync-codex.sh（codex 生成器）+ verify-codex.sh（codex 漂移校验）+ check-scope.sh（check-fix 的范围 / 指纹复用判定 REUSE·STALE·NEW / 依赖面 / 检测状态，零 LLM）+ tasks-lint.sh（tasks.md 体检，零 LLM）+ team-check.sh（团队协作：编号撞车与名单守卫 / 版本比较；1.27.7 起 branch 子命令退役——全流程零 git 动作，不切不建任务分支，零 LLM；1.23.0 起 tasks.md 本机、撞号检查不含 T 号）+ takeover-*（1.20.0 旧项目接管取证全家桶，零 LLM）+ tasks-plan.sh（plan / owners 调度：依赖就绪模块 / 并发上限 / 已完成 / 模块归属分片，零 LLM）+ profile-merge / profile-lint / profile-set（1.26.0 场域档案：个人 + 项目两层合并 / 校验 / 机械写入，零 LLM）
templates/   目录化 md 骨架：`global-prd` / `global-api` / `global-ux-flow` / `module-prd` / `module-api` / `module-data` / `page-ux` + `design.md` / `project.md` / `status.md` / `tasks.md` / `gates.md` / `bugs.md` 等 + team.md 团队名单（1.19.0）+ profile.json 场域档案默认值模板（1.26.0，init 整份生成到项目）+ review.md 审查规则模板（1.26.0）+ cc-code-README.md 使用手册 + references-INDEX.md（init 时 cp 进 .cc-code/references/）+ references-example-async-queue.md（主题文件写法范本，不拷贝）
skills/cc-code/references/  共用参考（modules.md 模块协议唯一出处（1.23.0 起为模块化拆分 + 依赖驱动异步）+ modules.workflow.js 模块 Workflow 脚本（一次 Workflow 调用跑完一个功能）等，执行器正文一行指针引用）
assets/codex/  codex 侧生成物与分发源（hooks 模板 + agents toml）→ init.sh --codex 落用户项目

轻量上下文与渐进披露见 [`CONTEXT.md`](./CONTEXT.md)。
```

> 历史沿革：早期版本有 `commands/` 目录，现已全部并入 `skills/`。
> 0.5.0 起删除 `hooks/`（Stop Hook 机制废除）与 `templates/errors.md` —— 所有 `.cc-code/` 文件由 AI 顺手写，无自动化机械活。
> 1.1.0 起 `assets/codex/` 回归 hooks —— 性质不同：0.5.0 删的是「自动写文件」的机械活，1.1.0 加的是「拦写操作」的守门护栏。
> 1.10.0 起重新引入**唯一的 Stop hook**（`hooks/`，经验整理保底：只比 `gates.md` 与 curator 开工时间戳，不调 AI、不联网、同一次改动最多提醒一次）；0.5.0 的废除沿革保留，该 hook 不写任何文件内容。
> 1.11.0 起新增**前端与视觉子系统**：`plan-uiux` ⇄ `agent-uiux` 一对新命令、`templates/design.md`、四份共用参考（`ui-gates` / `frontend-forms` / `handoff` / `assertions`，后者由 agent-whole-qa 参考迁址）；pen 主链降级为方向卡可选介质。
> 1.12.0 起新增**交付命令** `pr`（与 `deploy` 同为出口命令，配 `skills/pr/references/mr-template.md` 格式唯一出处）；主控的唯一显式例外改称「版本库操作」，交付只限该命令内；checker 新增「提交证据」一节。外部审查平台与 cc-code 的边界：pr 是唯一出口，打回与线上 bug 照常走 debug / feature 链。
> 1.13.0 起 **plan 批准后自动开工**：`agent-mvp` / `agent-feature` / `agent-uiux` 执行命令去掉触发闸门（1.21.0 起 plan-debug 亦自动调起 check-fix；`agent-debug` 已删除），由对应 plan 命令在批准（或「定了」）后直接调起；没批准的规划由执行命令自己的入口检查拒跑。plan / 出口（`deploy` / `pr`）/ `just-do-it` / `init` / `agent-whole-qa` 等其余命令闸门不变。Codex 侧 plan 结束不再回锁，放开给执行命令写盘。
> 1.14.0 起 **执行命令运行中零提问**：plan-mvp / plan-feature 收尾加「开工前断言体检」（编排 = `templates/Agent.md` 第五章，判据 = `agents/checker.md`），缺口趁主人在场问完才开工；agent-* 运行中的规格缺口一律挂起（不问、不发明，其余照跑），结尾一份交人报告附下一步命令与可直接粘贴的完整 prompt（单一出处 = `skills/cc-code/references/handoff.md` 第九章；能自己定 / 必须挂起的分界只在 `agents/dev.md`）。
> 1.15.0 起 **零注释铁律**：生成项目的源码与测试代码一律不写注释（唯一出处 = `templates/project.md` 第二章第 6 条），dev 交付前自查一行只指向该条（`agents/dev.md` Step 4），checker 不新增审查职责。
> 1.16.0 起 **执行去验收**：plan 断言之后 dev 一次完整实现，取消除 `agent-whole-qa` 外全部 checker 参与（规划、执行、出口命令）、自检、自修与 dev↔checker 回环——plan-mvp / plan-feature 的「开工前断言体检」（1.14.0 引入）与 plan-uiux 模式二的现状体检整步删除，日常链收敛为 pm → uiux → architect → dev；执行命令不写测试、不跑检查、无轮次、无回归，规格缺口仍按 `handoff` 第九章挂起、结尾一次交人。agent-whole-qa、bug 链（plan-debug / agent-debug / bugs.md）、gates.md、checker agent（`agents/checker.md`）、curator 失败教训通道、截图基线暂缓，原样保留，待另行安排；deploy / pr 出口已去 checker。
> 1.17.0 起 **交付前闸门 check-fix**：新增 `/cc-code:check-fix`（人手动触发，出口侧与 `pr` / `deploy` 同组、排在其前）——主链收敛为 plan（人批准）→ agent-*（dev 一次完整实现）→ check-fix（人手动）→ pr / deploy（只认「检测＝符合」）。开发状态与检测状态在 `status.md` 分开记，出口命令只认检测状态；检测指纹绑定当前代码，改动后由 `check-scope.sh verify` 判「过期」。范围 / 指纹 / 依赖面由 `scripts/check-scope.sh` 机械产出（零 LLM）。checker 改造为**检测员**（agent 不变）：只比对本次改动、写脚本跑脚本取证。`agent-whole-qa`、bug 链（plan-debug / agent-debug / bugs.md）由「暂缓」改标「暂停」，原样保留待重新设计；Codex 端本版未同步（流程图见下节）。
> 1.18.0 起 **任务清单 + 脚本化调度 + Workflow 模块并发**：新增 `templates/tasks.md`（L3，architect 唯一写者，阶段 / 模块 / 任务三张表 + 并发上限与五条铁律），`project.md` 第九章 就地改成一句指针（原文迁 backup/retired/）；新增零 LLM 脚本 `scripts/tasks-lint.sh`（体检，architect 落盘前必过）与 `tasks-plan.sh`（`plan` 出分层 / 并发 / 已完成，`owners` 按「只准写」归属 check-fix 分片），主控照抄输出不推理；新增 `skills/cc-code/references/modules.workflow.js`（模块 Workflow 脚本，一次调用一层，一条模块一个 dev subagent；Workflow 不可用回退单条消息并发 Agent）；模块表不合规规划期拦截、执行期**响亮降级**（单线程跑完，报告首行明说「本次未并发」）；进度只记 `status.md`「任务进度」一行，续跑粒度 = 模块、可跨会话；旧项目升级缺 tasks.md 由 init 补建、第九章 有实质内容则派 architect 迁入；Codex 端本版未同步（调度图现见「模块化拆分与依赖驱动调度」节）。

> 1.23.0 起 **任务清单按模块重做 + 检测脚本可复用 + agent qa 更名 checker**：「泳道」概念废除，拆分单位统一为 prd 模块清单的模块码；模块间依赖记在 `project.md`「模块归属」表（模块码 | 只准写 | 依赖模块，入 git——check-fix 分片与 deploy 主干重跑都按它圈范围）；`tasks.md` 改为**本机文件**单表（任务号 | 功能 | 模块 | 内容 | 覆盖断言 | 状态），状态列由脚本改、`pr` 时脚本把「完成」行归档进 `backup/retired/tasks.md`，`status.md` 不再记「任务进度」行；开发改为**依赖驱动异步**（一次 Workflow 调用跑完一个功能，失败只挂起依赖者）；检测脚本按模块目录组织（`test/check/<模块码>/`，run.sh + covers.list + bug-* 复现脚本），check-fix 由 `check-scope.sh` 判 REUSE / STALE / NEW，只重写后两类；`bugs.md` 改为本机文件；agent `qa` 更名 `checker`；视觉门改为开工判定（`design.md` 已锁定）；`init` 升级迁移把 tasks/bugs 摘出 git 索引、旧任务表派 architect 迁入模块归属表。Codex 端本版未逐条同步（生成链照常）。（其中 bug-* 复现脚本于 1.28.0 废止，改为断言锚点）

> 1.24.0 起 **规划轻量上下文与持久异步角色**：固定资料由 `context-pack.mjs` 按唯一读取路由机械抽取，项目 docs 只存导航，精确片段落 `.cc-code/.runtime/context/`；plan-mvp / plan-feature 启动同消息创建 pm / uiux / architect 三个持久 agent，预热返回 READY 后保留上下文，pm 稳定摘要后 uiux 与 architect 双轨工作，architect 先做页面无关部分、收到页面摘要后补齐，最终落盘前读已批准 prd / ux 校准。多角色异步产出候选问题，主控按依赖单队列逐题交给主人，不批量提问、不轮询。`spec-lint.mjs` 负责结构、编号、状态与 UTF-8 检查，`spec-write.mjs` 负责角色授权的原子机械写入、全局批次号、归档与日志；不引入规划 Workflow。同步清理执行器遗留 `--done` / 任务进度、旧编号与暂停视觉职责。

> 1.25.0 起 **规划提速：边问边写、机器不等人、按模块切片、写入零草稿**：①plan-mvp / plan-feature 去掉规划模式、两次批准与 plan-lock 自动开关，pm 先出模块清单，uiux 与 architect 按模块并行追，每个角色敲定一个模块即经 `spec-write.mjs`（内容只走标准输入、不留草稿、每文件备份滚动留 3 份）写入；问题进队列（`plan-queue.mjs` 新增 module / scope / default / pending），未答的按默认先写并标「待确认」，回答到达就地改写，个数不设上限、边界类排最前；主控只在四种节点说话。②读规格按模块与页码切片（`context-pack.mjs` 新增 `--module` / `--page` 与 anchor 选择器，`Agent.md` 第四章第 11 条为唯一出处，无文件大小阈值）；实测 ux 234KB 切一页约 11.6KB、prd 81KB 切一模块约 2.3KB。③plan-uiux 视觉门不阻塞：静态自检全过即锁定，默认不开浏览器，样板板按需才出，改版保留「定了」；锁前自检分静态档 / 运行时档，并如实记录脚本覆盖缺口（静态可判 24 条，脚本已实现 10 条）。④新增 `spec-diagrams.mjs`（零 LLM）从 data / api 机械出 ER 图与接口文档，挂在执行器结算且不阻塞；架构图与时序图归 architect，写在 `project.md` 第十章。⑤文档去掉 § 与〇记号（改「第N章 / 第N.M节」「0」），脚本与页面清单首列新旧写法兼容。**选型**：五态矩阵脚本化经抽样（985 行，类型默认只能逐字覆盖约 60%，错误态与空态无可靠默认）后**暂不实施**；`plan-lock` 降为可选手动护栏，gate.sh 与 spec-write 锁检查原样保留；不做分页多开 uiux worker（token 翻倍）；Codex 端本版未逐条同步（生成链照常）。

> 1.26.0 起 **场域档案（profile）**：把「会随人和项目变的默认值与开关」收进两层档案——个人 `~/.cc-code/profile.json`（跟人走、不入仓库）与项目 `.cc-code/profile.json`（init 从 `templates/profile.json` 整份生成默认值、入 git），**项目为基准、个人只覆盖机器与口味类键**（个人作用键：并发 / 取证上限 / 视觉与 whole-qa 开关 / 注释与自检 / 函数长度 / 作者码 / 文档语言 / 路径；其余团队策略键只认项目档案）；由 `scripts/profile-merge.mjs` 合并成 `.runtime/profile.effective.{json,md,env}`（脚本直读 / agent 只读自己那一节 / bash source）；`profile-lint.mjs` 查枚举与范围，`profile-set.mjs` 按 `--scope project|personal` 做机械写入并记对应作用域的 change-log（主控仅在主人明确指令时调起）。已迁的消费者：并发上限（`tasks-plan.sh`）、检测与风格轮数、分支格式与作者码（`team-check.sh`）、接管取证上限（`takeover-*`）、零注释开关（`project.md` 第二章）、基座版本策略、认证提供方（`login_auto` 前置门）、部署平台、pr 平台与 `review.md` 审查规则路径（新增 `templates/review.md`）。边界：档案只装默认与开关，本项目实际值仍写 `project.md`；architect 只读、⛔ 不回写；生效语义是**每条命令启动时快照**，运行中改不影响本轮。老项目无项目档案时按 `templates/profile.json` 运行（合并输出标 `template-only`）。Codex 端本版未逐条同步（生成链照常）。

> 1.28.0 起 **debug 链提速**：`/cc-code:plan-debug` 收敛为「访谈 → 逻辑点 → 半径 → 一屏结论 → 自动接 check-fix」五段。①**报案即事实**：删去「复现必须失败」铁律与复现脚本，诊断阶段不起应用、不构建、不跑检测脚本，机器只在修完之后取证（锚定断言脚本转绿才算修好，占位不再另立「验收脚本」——避免规格外的野生脚本）。②**诊断两段化**：定位 = prd 缩模块 → `project.md` 缩目录 → 候选 1~3 并行读 + 直接上游 → 定案 `文件:行｜期望 X，实际 Y`（硬截止 5 分钟，到点写「未锁定」+ 方向 + 方案照样往下）；半径 = 一条 `codegraph impact` 查询（符号 / 文件 / 调用者），删除诊断阶段对 `tasks-plan.sh owners` / `check-scope.sh deps` 的调用（两者输入是「本次 git 改动」，诊断时为空，实测 `DEPS=0` / `shards=0`，属空转）。③**锚点脚本算**：影响面文件清单 → `tasks-plan.sh owners` 映射模块与覆盖断言（该命令新增「纯文件清单」入参，无制表符即视作 `M` 行），命中断言复用其脚本、无断言补记一条（标来源 B-n），LLM 不再翻规格找断言号。④**访谈唯一交互段**：三要素（问题点在哪 / 怎么出现 / 想要什么效果）+ 不限轮数 + 能推断的不问 + 缺项标「未知」不阻塞；之后零交互，只有修 3 轮不过才交人。⑤**顺序与并行**：分支挪到结论成形之后（转出口时零残留）；入口即派检测员异步预热（页面 / 路由 / 命令候选 + 索引体检），检索与访谈后半并行，结论与修复并行。`bugs.md` 字段瘦为五项（现象 / 逻辑点 / 断言锚点 / 方案 / 待裁决），状态机去掉复现分支。Codex 端本版未逐条同步（生成链照常）。

> 1.20.0 起 **旧项目接管取证（takeover）**：`/cc-code:init` 的 Track A/Track D 在脚手架完成后走「第 2T 步接管取证」——全部事实由脚本从代码确定性取得（零 LLM）：`takeover-env.sh`（环境检查与降级说明）→ `takeover-buckets.mjs`（文件分桶恒等式）→ `takeover-static.mjs`（接口/页面/数据表/设计变量/环境变量/命令/依赖，规则+字面两路并集）→ `takeover-graph.mjs`（依赖图/模块聚类/循环依赖）→ `takeover-runtime.mjs`（只加载应用读框架路由表与 SQLite 只读内省，失败带原因降级）‖ `takeover-ux.mjs`（系统 Chrome 逐页三断点四态截图与实际样式，写请求全拦截）→ `takeover-accounts.mjs`（方案 A 建号）→ `takeover-merge.mjs`（多路并集）→ `takeover-write.mjs`（事实区块，区块内唯一写者=脚本，规则唯一出处=Agent.md 第一章）→ `takeover-audit.sh`（写回/幽灵项/占位）→ `takeover-docs-build.mjs`（六页自包含静态文档站）+ `takeover-serve.sh` + `takeover-report.sh`（收尾结果表）。`check-fix` 判「符合」后 `takeover-run.sh refresh` 重建。探针在 `scripts/takeover-probes/`。Codex 端本版未同步。

> 1.27.7 起 **同分支开发（任务分支机制退役）**：`plan-*` 全流程零 git 动作——不判定、不回基线、不切、不建任务分支，规划时在哪条分支，开发（`agent-*` / `check-fix`）就还在哪条分支；想各干各的由人自切分支，cc-code 不干预。`team-check.sh branch` 子命令与 `pr` 的 `delivered` 交付标记随之退役（唯一读方消失，YAGNI）；`collide` / `author` / `role` / `version` 保留——`collide` 的「本分支新增」口径在任意分支上都成立（在主干上开发时对比为空，天然无害），`author` 与 `collab.branchFormat` 只服务 `pr` 在主干上自开功能分支。多人协作的跨人唯一标识改为断言号 / 任务号里的模块码（`Agent.md` 第四章第 8 条）。同版起新增 **规划固定输出**：`plan-*` 设计改动必在对话里给三件套（原型图 / 逻辑图 / 对比表格），结尾给完整版含一次完整的生命周期图；只展示，⛔ 不落盘。Codex 端本版未逐条同步（生成链照常）。

> 1.19.0 起 **团队协作（按卡隔离、按项目汇合、按 git 记人）**：`plan-feature` / `plan-debug` 落盘前由主控（`Agent.md` 第一章 新增的第三个 git 例外）更新本地主干并切出任务分支 `作者码/类型/内容-年月日`，上一任务未交付则不切、同分支继续、多个提交最后一起 `pr`；卡就是这条分支，不新增卡片文件。分支判定、编号撞车与名单守卫、版本比较全部是零 LLM 的 `scripts/team-check.sh`。`status.md` 与 `gates.md` 改为本机文件（init 追加 `.gitignore` 并把已跟踪的从索引摘除，文件保留）。断言 / 任务 / 页面编号带模块码，存量编号原样保留（唯一出处 = `Agent.md` 第四章第 8 条）；新增团队名单 `.cc-code/team.md` 与三处出口守卫（`Agent.md` 第四章第 9 条，君子协定非权限系统）；`init` 只升不降；新增只读 skill `version`。**选型**：不新增卡片目录或卡片文件（分支名即看板，少一个要同步的账本）；不把 `active/` 拆成每功能一份（会拆掉「同一对象只有一处描述」与 active 三判据）；撞号不靠合并解决，只在 `pr` 前对照主干零 LLM 查出并顺延本分支新增的一个。Codex 端本版未同步。

> 1.20.0 起 **规划完整**：plan-mvp / plan-feature 里 pm / uiux / architect 的「通顺」定义收进 `Agent.md` 第四章第 10 条（单一出处）——本次涉及、本角色负责的每个模板小节都有具体结论；尺子是系统已有的三样：项目类型（`prd.md` 第0章 + `project.md` 第一章）、功能模块（`prd.md` 第一章）、经验（三处 INDEX）。每小节四步定结论（原话 → 经验 → 通用默认 → 才问；经验排在默认前，才能纠正踩过坑的默认做法），默认项进摘要「我替你定了」。pm / uiux 改为只读三处经验 INDEX，落盘小结带「采纳经验」一行，curator 采纳记账同步收这两行。**选型**：不新增维度清单文件或核对脚本——模板小节本身就是清单，另立清单就是副本；不让 pm / uiux 写经验库（这一层只读）。Codex 端本版未同步。

## 交付前闸门 check-fix（1.17.0，1.23.0 按模块分片与脚本复用）

> 流程细则唯一出处 = `skills/check-fix/SKILL.md`，此处只放一张逻辑图。

```
 人手动 /cc-code:check-fix
        │
 ① 脚本定范围（零 LLM）──► 改动清单 + 依赖面 + 检测指纹
        │
 ② 分片由 tasks-plan.sh owners 读 project.md「模块归属」表给出 ──► 每片一个检测员并发
        │
 ③ 硬证据：构建 / 类型 / 静态检查（失败即记「不符合」）
        │
 ④ 检测员取证：断言翻成脚本 → 跑脚本 → 结论只认脚本结果
        │    检测脚本按模块目录组织（test/check/<模块码>/，run.sh + covers.list），
        │    check-scope.sh 按指纹判 REUSE / STALE / NEW，只重写后两类
        │
 ⑤ 汇总判定
   ┌────────────┴────────────┐
 通过                        不符合（或挂起）
   │                          │
 写「检测：符合」            当场修（最多 3 轮）──► 复跑检测 ──► 回判定
   │                          │（3 轮仍不过）
   ▼                          ▼
 pr / deploy 只认这一态     写「不符合」交人
 （改动后再动代码即「过期」，须重新检测）
```

## Codex 适配生成链（1.1.0）

**SSOT 纪律**：`skills/` `agents/` `.claude-plugin/` 是唯一源；一切 codex 侧文件是生成物，禁手改。

```
   唯一源(人改)                        生成物(sync-codex.sh 产出)          校验(verify-codex.sh)
   ────────────                        ──────────────────────────          ─────────────────────
   .claude-plugin/plugin.json    ──► .codex-plugin/plugin.json          ┐
   .claude-plugin/marketplace.json ► .agents/plugins/marketplace.json   │
   skills/*/SKILL.md frontmatter ──► skills/*/agents/openai.yaml        ├─ 快照→重生成→diff,
   agents/*.md                   ──► assets/codex/agents/*.toml         ┘   漂移即 FAIL exit 1
   templates/CLAUDE.md           ──► templates/AGENTS.md(软链)
```

映射规则：`disable-model-invocation: true` → `allow_implicit_invocation: false`，无闸门的命令 → `allow_implicit_invocation: true`（显式写出）；model 档位 haiku/sonnet/opus → gpt-5.3-codex-spark / gpt-5.4-mini / gpt-5.4(+effort high)，`inherit` 不写 model 行（继承父会话；本版不重设计 Codex 模型映射）。uiux 自 1.11.0 起为 **opus** 档（L2 双文件 + 方向卡与样板板），Codex 侧即 gpt-5.4 + effort high；dev 自 1.24.0 起明确为 **sonnet** 档，不再 inherit。角色沙箱 pm/architect/dev/checker/uiux/curator 六个一律 workspace-write（都要落盘）。源 `agents/*.md` 删除后，sync 清掉对应旧 toml，`init.sh --codex` 也会把用户项目里残留的旧 toml 搬走（零 rm）。

**闸门覆盖（1.11.0，1.13.0 修订）**：除协议体 `cc-code` 外，每个命令都必须在 frontmatter 显式声明 `disable-model-invocation: true`，并由 sync 生成 `skills/<name>/agents/openai.yaml`；唯一例外是 `verify-codex.sh` 里 `GATE_OPEN` 登记的执行命令（1.21.0 起为 `agent-mvp` / `agent-feature` / `agent-uiux` 三个）——它们必须**没有**闸门、Codex 配置必须放开隐式调用。`verify-codex.sh` 逐个命令核对，不符即 FAIL —— 漏写闸门会让 Codex 端可被隐式调用，误放开名单外的命令同样拦下。

**codex 插件不分发 custom agents 与 hooks** → 由 `init.sh --codex` 落盘到用户项目 `.codex/`（AGENTS.md 软链 + gate.sh plan 护栏 + agents toml）。写盘护栏（`plan-lock`）自 1.25.0 起降为**可选项**：plan-mvp / plan-feature 不再进规划模式、不再自动 `touch plan-lock`（边问边写，写入走 `spec-write.mjs`）；gate.sh 与 spec-write 里的锁检查原样保留，只在使用者手动 `touch plan-lock` 时生效，既有 Codex 项目不受影响。

## 寻址约定

- 插件内文件引用统一用 `$CLAUDE_PLUGIN_ROOT/...`。
- skill 内部配套文件用相对路径（如 `cc-code` 的 `references/*.md`）。

## 前端与视觉子系统（1.11.0）

> 目标：生成项目的前端**剔除 AI 味、有格调、视觉对齐**（元素在栅格、边缘、基线、间距上对整齐）。
> 基本单位是**项目**：一个项目可含网页 / 移动 / 后台多端：后台端固定 shadcn-admin 基座，非后台端合起来只用一个组件库家族、各端用家族对应版本；全项目一份 `active/global/design.md`，数值灌进各端主题。

### 日常链路

```
 启动即创建并预热 pm / uiux / architect（全程复用原实例）
 pm 稳定摘要 → uiux ∥ architect → 页面摘要补齐技术依赖 → dev
(推断端与形态)  (pages/ux + ux-flow + design)   (家族与视觉基建契约)   (生成主题/实现页面)
   │                    │                     │                     │
 prd.md (global + modules)  L2 三件      global/project.md 第一章第1节/第六章 + global/tasks.md   主题文件是生成物
                                      （不读 design.md）              （禁手改）
```

> 1.16.0 起日常链到 dev 为止；视觉规则库保留为 plan-uiux 锁前自检资产，视觉检测层暂停（1.21.0 随 agent-whole-qa 删除收口）。

| 边界 | 唯一出处 |
| :--- | :--- |
| 十种形态、默认栈、家族决策、三旋钮、翻译表 | 插件 `skills/cc-code/references/frontend-forms.md` |
| 后台基座（所有后台端固定 shadcn-admin，取用走 `scripts/admin-base.sh`） | 插件 `skills/cc-code/references/frontend-forms.md` §3.4 |
| 视觉判词、规则号、阈值、允许值集合、基线纪律、`gates.md` V 段写法 | 插件 `skills/cc-code/references/ui-gates.md` |
| 一轮定义、按失败项计轮、≤3 轮、升级包、任务单最小字段 | 插件 `skills/cc-code/references/handoff.md` |
| 页面 / 五态 / 断点 / 转场的断言写法 | 插件 `skills/cc-code/references/assertions.md`（检测员最小必测集） |
| 设计规格章节 | `templates/design.md`（生成项目 `.cc-code/active/global/design.md`） |

### 两个模式与一个视觉门

```
 plan-uiux（人参与）                              agent-uiux（纯机器）
 ─────────────────                              ────────────────
 模式一 定风格：方向卡（有条件）→ global/design.md 草稿    只接「风格：已定未实现」
        → 风格样板板 → 自检 → 主人「定了」→ 锁定     dev 重生成主题 + 调长相布局
 模式二 改版：uiux 依主人原话 + design/ux 出目标     dev 一次完整实现改版
        → 改前改后对照样板板 →「定了」→ 改版待实现
```

- **视觉门（1.25.0 起）**：模式一静态自检全过即锁定、不等主人、默认不开浏览器，样板板按需才出；模式二改版保留主人说「定了」；`active/global/design.md` 第0章 状态四值（草稿 / 已锁定 / 改版待实现 / 不适用（无前端））与 `active/global/status.md`「风格：」五值一一对应（对应关系只写在 `templates/design.md` 第0.2节）。
- **uiux 只在规划侧**：`plan-mvp` / `plan-feature` / `plan-uiux` 派它，任何 `agent-*` 都不派。风格落地与改版落地由 dev / `agent-uiux` 一次完整实现（1.16.0 起无验收环节）。
- **执行器的开工视觉门按开工判定（1.23.0 起）**：有前端项目 agent-* 开工检查 `active/global/design.md` 已锁定 → 未锁拒跑；纯后端 / 无 UI 模块放行并标「不适用」；老项目冷启动只豁免一次。
- **检查时机只剩锁定前的 uiux 自检**（模式一风格样板板）；现状体检与开发后检查随 1.16.0 去验收取消，日常无视觉判词。
- **pen 降级**：旧 `design.pen` 只作方向卡可选介质，**原地保留、不读不写不转换**；「加密禁读 / osascript 保存 / pen 底稿三步 / pen 导出格式」全部退役。

### 公共模块与基线（1.23.0 重定）

- 1.21.0 及以前「首阶段固定一套视觉铺垫模块」的做法已废除：主题入口 + 全局框架 + 组件陈列页（不上线路由）不再是固定首阶段，而是归入「公共」模块，与业务模块一样按依赖驱动排程；开工唯一前提是 `active/global/design.md` 已锁定（开工判定）。
- 模块归属（含「公共」模块覆盖哪些共享文件）唯一出处 = `active/global/project.md`「模块归属」表；任务落 `active/global/tasks.md` 本机单表。
- 视觉测试 `.cc-code/test/visual/`、截图基线：**暂停层**（1.17.0 起，1.21.0 不再新建目录）；`.cc-code/design/` 必须入库，⛔ 不许用 `*.png` / `screenshots/` 全局通配忽略截图。
- 运行时视觉检查（浏览器层）1.16.0 起日常不跑；视觉检测层暂停。

---

## 状态机

详见 `skills/cc-code/SKILL.md`。核心：所有 `.cc-code/` 文件都由 AI 在对话内顺手写（需理解力），无自动化机械活。`active/global/status.md` 只答坐标 / 卡点 / 下一步，长度恒定一屏；里程碑一律落 `backup/milestone-log.md`。

## 规则归属：单一出处（SSOT）分层 — 0.13.1 立规

> **铁律：规则只写在「受众的必经之路」上，且只写一次。**
> 副本是漂移的必要条件 —— 同一条规则一旦存在 N 份，改的时候必然漏改几份，
> 而提示词库**没有测试也没有 CI**，漂移不会报错，只能靠人肉 grep 发现。
> 所以治理方向永远是**删副本**，不是**补副本**。

一条新规则诞生时，按三问定位唯一出处：

```
   ① 换个角色还成立吗？
        ├─ 成立   ──────► templates/Agent.md 第四章 强制执行协议（全员通用区）
        └─ 不成立 ──────► templates/Agent.md 第三章 对应那张角色卡
   ② pm / architect / dev / checker / uiux / curator 这六个 agent 需要吗？
        └─ 需要   ──────► 追加写进 agents/{pm,architect,dev,checker,uiux,curator}.md
                          （subagent 独立上下文，读不到 Agent.md，
                            自带系统提示词才是它的必经之路 → 不算副本）
   ③ 约束的是「产物长什么样」吗？
        └─ 是     ──────► 写进该文件的模板头部（`global/gates.md` / 各模块 `prd.md` 等）
   ⛔ 任何情况都不写进 skills/*/SKILL.md 正文
```

| 规则性质 | 唯一出处 | 覆盖谁 | 传导机制 |
| :--- | :--- | :--- | :--- |
| 全员行为 / 输出条款 | `templates/Agent.md` 第四章 | 所有角色 + 编排器主控 | 校准协议必读 `Agent.md` |
| 角色专属权限 / 能力 | `templates/Agent.md` 第三章 角色卡（角色权限只写这一处，其他地方一句指针） | 该角色 | 角色 = 被派出的 agent，各 agent 只读到自己那一张 |
| subagent 自带纪律 | `agents/{pm,architect,dev,checker,uiux,curator}.md` | 该 subagent | 系统提示词 |
| 产物格式纪律 | 该文件模板头部 | 写它的角色 | 写前必读该文件 |
| 编排纪律（串行 / 拒跑 / 增量定位） | `skills/*/SKILL.md` 正文 | 编排器主控自己 | 命令本体 |
| 多个执行器共用的编排纪律（模块化调度） | `skills/cc-code/references/modules.md` | agent-mvp / agent-feature / agent-uiux / check-fix 主控 | 执行器正文一行指针，⛔ 不复述 |
| 前端视觉判词 / 规则号 / 阈值 / 允许值集合 / 测量口径（1.11.0；1.21.0 起为暂停层，服务 plan-uiux 锁前自检） | `skills/cc-code/references/ui-gates.md` | uiux（锁前自检）；其余角色不读 | 各文件一行指针，⛔ 不复述规则内容 |
| 十种形态 / 默认栈 / 家族决策 / 三旋钮 / 格调范式卡 / 灵感配额 / 片段五步 / 原话→数值翻译（1.11.0） | `skills/cc-code/references/frontend-forms.md` | pm / uiux / architect / dev | 各文件一行指针 |
| 挂起与交人报告协议（运行中零提问；旧 dev↔checker 回环 第一章~第八章 已于 1.21.0 删除） | `skills/cc-code/references/handoff.md` | 全部执行命令 / check-fix / plan-debug 主控 | 一行指针 |
| 页面五态 / 元素 9 类 / 接口 5 类 / 全局断言最小必测集 | `skills/cc-code/references/assertions.md` | 检测员（check-fix 检测、plan-debug 定位与半径） | 一行指针 |
| 触发闸门 | frontmatter `disable-model-invocation` | Claude Code 引擎 | 引擎强制 |

**角色隔离靠「角色 = agent」（独立上下文），不靠开关、也不靠拆文件** —— 主控是编排者、不扮演任何角色，
只传话与写 status；每个角色在自己的 agent 里干活，别的角色的规则一个字都不会污染它。

### 触发闸门只认 frontmatter

`disable-model-invocation: true` 是唯一有效的「禁止模型自动调用」闸门。
正文里写「本命令仅由用户显式触发」**零作用** —— 正文的读者是**已经被调用起来的模型**，
它都跑起来了，再告诉它「你只能被手动调用」毫无意义。
⛔ 故正文不复述触发方式；闸门只在 frontmatter 声明一次。

### codegraph 的两条通道（别再往 allowed-tools 里加不存在的名字）

```
   codegraph status --json / affected / node / callers / impact / files
        └──► CLI 子命令，走 Bash ──► allowed-tools 只需 Bash

   自然语言问「X 怎么工作」
        └──► MCP 工具 ──────────► mcp__codegraph__codegraph_explore
```

codegraph MCP server **只暴露 `codegraph_explore` 一个工具**。
`codegraph_search` / `codegraph_node` / `codegraph_callers` **不是 MCP 工具**，
写进 `allowed-tools` 是死声明：不报错、不生效、只误导后续读者。

## 模块化拆分与依赖驱动调度（1.23.0）

> 串行锁的是角色顺序与派活顺序，不是「同一角色只能派一个人」。dashboard 的「进行中只放 1 张卡」是**卡片级**串行，模块只在一张卡内部。

| 部件 | 唯一出处 | 写者 / 读者 |
| :--- | :--- | :--- |
| 模块归属表（模块码 / 只准写 / 依赖模块，入 git） | `templates/project.md`「模块归属」表（生成项目 `active/global/project.md`，L3） | Architect 唯一写者 · check-fix 分片与 deploy 主干重跑按它圈范围 |
| 任务清单单表（任务号 / 功能 / 模块 / 内容 / 覆盖断言 / 状态） | `templates/tasks.md`（生成项目 `active/global/tasks.md`，L3，**本机文件不入 git**） | Architect 唯一写者；状态列由脚本改，`pr` 时脚本把「完成」行归档进 `backup/retired/global/tasks.md` |
| 模块体检 | `scripts/tasks-lint.sh`（零 LLM） | architect 落盘前必过（LINT=ok 才许交付）；主控执行期复跑 |
| 调度（依赖就绪模块 / 并发上限 / 已完成 / owners 分片） | `scripts/tasks-plan.sh plan / owners`（零 LLM） | 执行器主控 `plan` 照抄取调度；check-fix 主控 `owners` 读模块归属表取检测分片 |
| 依赖驱动异步纪律 / 写回纪律 / Workflow 编排 | `skills/cc-code/references/modules.md` | 三个执行器主控 |
| 模块 Workflow 脚本（一次调用跑完一个功能） | `skills/cc-code/references/modules.workflow.js` | 执行器主控传 args · Workflow 引擎执行；不可用回退单条消息并发 Agent |
| dev 模块纪律（只准写 / 自检范围 / 文件清单列全） | `agents/dev.md`「模块模式」 | dev subagent |

```
 tasks.md 没写模块（STATE=none） ──► 单线程（合法答案，报一行「本次单线程」；老项目零影响）
 LINT=ok 且模块就绪 ───────────────► 依赖驱动异步：一次 Workflow 调用跑完一个功能（一模块一个 dev）
 LINT 不过（STATE=invalid） ────────► 响亮降级：单线程跑完，报告首行写明原因，不静默
```

执行器主控的调度分支（照抄 `tasks-plan.sh plan` 输出，不自己推理）：

```
 architect 落盘 `global/project.md`「模块归属」表 + `global/tasks.md` 本机单表（先过 tasks-lint.sh 体检）
        │
        ▼
 tasks-plan.sh plan <选择器> ──► 依赖就绪的模块清单（零 LLM）
        │
 ┌─ STATE 分支 ──────────────────────────────────────────────┐
 │  ALLDONE=yes ──► 整体跳过                                  │
 │  就绪 ≥1 ──────► 逐模块调 Workflow（一次调用一个功能）        │
 │  none ──► 单线程 dev（开工前报一行「本次单线程（无模块）」）    │
 │  invalid ─► 响亮降级：单线程跑完，交人报告首行写明未并发原因    │
 └───────────────────────────────────────────────────────────┘
        │
 依赖驱动异步：模块前置一完成即开工；在飞 ≤ 并发上限（缺省 3）；
 某模块失败 ──► 只挂起依赖它的模块，其余照常（不再分层等待）
        │
        ▼
 全部就绪 ──► 结算（curator 后台整理）
```

> 选型：依赖驱动异步（1.21.0 及以前的分层同步已废除——前置一完成就开工，进度不靠层坐标）；同一工作区 + 只准写边界（不选每模块一个 git worktree，免合并步骤；冲突多了再升级）。`just-do-it` 不并行。模块只服务 `agent-mvp` / `agent-feature` / `agent-uiux`，⛔ 不一任务一 subagent。进度不写 status.md（「任务进度」行已删），只看 `active/global/tasks.md` 状态列；续跑粒度 = 模块。

## 散落物迁移（init.sh 的判定链）

```
项目根文件 ──► ① 保护白名单？ ──► ② git 已追踪？ ──► ③ 被引用？ ──► ④ 名字像临时物？
                 (任一命中即 SKIP)                              (才搬)
                                                                  ↓ 都不匹配
                                                              原地保留 + 记 needs_review.md
```

旧版「默认搬走 + 排除两个已知文件」会误杀 `setup.py`/`manage.py`/`AGENTS.md`/`build.sh` 等基建 —— 已反转为「默认不动」。

## 场域版本戳与三轨升级

`.cc-code/.cc-code_version` 记录场域形态对应的插件版本，是 `init` 的分流判据。**只升不降**（1.19.0）：版本按 `x.y.z` 逐段按数字比（不用字符串比，否则 `1.9.0` 会大于 `1.18.0`），项目戳比本机插件新则一律拒绝——否则旧插件的人跑 `init` 会把 `Agent.md` / `CLAUDE.md` 与版本戳回退成旧版，再随 `pr` 带进主线：

```
active/Agent.md 存在？
  ├─ 否 ────────────────► Track A/B 新建 + 盖戳
  └─ 是 → 读版本戳
        ├─ 比插件版本新 ──► 拒绝（1.19.0 起只升不降），不改任何文件，退出码 3
        ├─ == 插件版本 ──► Track C 已最新，只搬散落物 + 补本机文件
        └─ 缺失 / 更旧 ──► Track D 升级迁移
```

Track D 的顺序是 **归档 → 清点 → 迁移 → 校验 → 归位 → 盖戳**：

```
D1 cp 快照 → backup/YYYY-MM/pre-upgrade-<旧版>/   原位不动，中断不瘸
D2 机械清点 → upgrade_audit.md（四类差异 + 前端与视觉探测）
D3 按文件派写者迁移（prd→pm；ux/design→uiux；project/data/api→architect；gates/bugs→checker）  理解力活
D4 各写者按 templates/ 骨架补段（Agent.md / CLAUDE.md / AGENTS.md 已由脚本机械覆盖）
D5 ⛔校验门：未着落清单 / 骨架缺失清单非空即停手
D6 mv 归位 → backup/YYYY-MM/superseded/
D7 盖戳（未过 D5 不许盖）
```

### 为何不裸删

`init.sh` 中 `rm` 出现 0 次。删除会让「迁移有 bug」等价于「用户数据蒸发」，
而 `mv` 让最坏情况退化为「文件位置不对，内容还在」。
配合 D1 只读快照，同一份内容有两处副本，D5 校验门再挡一层。

**戳未盖 = 迁移未完成。** 半成品不会被下次 `init` 误认为已完成 —— 这是幂等性与
「进度必须可信」的交点。
