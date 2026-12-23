# 执行步骤（agent-mvp / agent-feature / agent-uiux / check-fix 共用，唯一出处）

> 一次需求确认并授权本次范围内自动执行、内部核定通过后自动接续，无标准审批；开发者也可以显式运行对应入口（只在对应阶段生效）。运行中零提问，只报一行进度，结尾一次交报告。
> 下文 `$P` = 插件根目录（本文件所在 `references/` 目录的上一级，用绝对路径），命令在项目根运行；`<名称>` = 当前执行命令名。
> **调用入口不等于授权**：没有完成一次需求确认、没有通过入口校验，一律拒绝。所有链路统一：**检测员先制定正式测试与视觉方案 → 按全量标准（完整检测标准见 `.cc-code/.runtime/standards.md`）生成检测脚本 → 工作流内部预检 → 开发 → gate-start → 独立验收**；⛔ 跳步、⛔ 先开发后补脚本。核定通过才输出 `SUBMIT=ok` 并进入执行。
> **全量标准与全局三轮**：检测员按全量标准写脚本与独立验收；检测失败按 `state.taskId` 在任务全局累计，首次失败即第 1 轮、至多 2 次修复，第 3 次失败 `NEXT=stop 3/3` 立即 `HUMAN_REQUIRED`，⛔ 另起预算；expected RED 不计入。

## 流程

```
 ① 入口（执行 skill 加载时不做任何有副作用动作；核定后已有 EXEC=ok 与 ARGS 时直接沿用，不重复运行本步）：
      node $P/scripts/spec.mjs exec-entry <名称>
      EXEC=refused … → 原话告诉开发者，结束（⛔ 改状态绕过、⛔ 再手动跑一遍）
      EXEC=ok mode=<mode> → ARGS= 后面的一行 JSON 是精简执行参数；完整任务单在 .cc-code/.runtime/build-args.json，按 state.taskId、state.plan 与全量标准摘要绑定；完整正文在 .cc-code/.runtime/standards.md；
                              完整任务数据已写进 .cc-code/.runtime/build-args.json（dev 与检测员自己领取），
                              三个工作流脚本已复制到 .cc-code/.runtime/workflows/
 ② 读本文件后进入执行（自动接续，⛔ 等开发者再说“继续”）：
      执行阶段按工作流控制，顺序固定：
        a. 先测后写：只派检测员，对照全量标准先制定正式测试与视觉方案，再按全量标准生成检测脚本（⛔ 此时不派任何 dev、不写业务代码）
        b. 工作流通过 runner 运行工作流内部预检：node $P/scripts/spec.mjs preflight（主会话不提前预检）
             PREFLIGHT=fail 并列出具体缺口 → 不派任何业务开发，保守终止交人（HUMAN_REQUIRED），⛔ 带缺口硬开发
             PREFLIGHT=ok → 才允许进入开发
        c. 开发：工作流派 dev 按全量标准实现（plan-debug 按修复方案修；agent-uiux 只改视觉）
        d. 运行 node $P/scripts/spec.mjs gate-start
        e. 独立验收：独立检测员/runner 按全量标准验收；⛔ dev 自证、⛔ 主会话自己宣布通过
 ③ 调 Workflow（后台运行；参数取入口 ARGS，⛔ 自己重写）：
      scriptPath: .cc-code/.runtime/workflows/chain.workflow.js
      args: ARGS 的 JSON 原样，再加 mode（取 EXEC 行）与 scope（一句本次范围，如「加按标题搜索」）
      调后直接结束本轮回复；完成通知会自动到来，⛔ 用 Bash / Monitor 轮询进度。
      若工作流在脚本生成后把控制交回主会话，主会话按 ②b 运行 preflight：
        - fail → 不派任何业务开发，直接保守终止并交人；
        - ok → 用同一 taskId、同一份全量标准继续调用工作流进入开发与验收（⛔ 新开预算）。
 ④ 按返回的 status 处理（见下表）
 ⑤ 最终报告：返回的 report 以「## 」开头 = 脚本已排好的四段报告，原样转述（只补下文「最终报告」允许补的两处），⛔ 再读 report.json；
      report 只是路径（收尾异常时）才 Read 一次 .cc-code/.runtime/report.json，按下文四段写。
```

### 前端任务的额外要求（含手动回退）

```
已核定需求与视觉标准（完整检测标准在 `.cc-code/.runtime/standards.md`）
          |
检测员制定页面场景和功能测试
          |
预检并冻结视觉场景 -> 开发 -> 功能实测
                                  |
                         双视口浏览器实测
                                  |
                         独立检测员逐图复核
                           /            \
                    完整且符合         不符或证据不足
                         |                   |
                     核对后交付         停止并交人
```

`visualPlan` 指定本任务的本地 JSON 文件名。按工作流的视觉制定提示交给 checker，覆盖回归页面和相关状态；禁止用真实敏感数据。功能通过后，`VISUAL=` 给出运行目录里的本轮证据子目录。另派 checker 只读索引并打开每张 PNG，核对原型和标准。通过时由 runner 把本轮回执传给 `finish pass --visual <回执>`；审图拒绝则 `finish fail --visual reject`。不接受功能通过代替视觉验收，不由主会话自行抄回执。

## 按 status 处理

| status | 含义 | 主会话做什么 |
| --- | --- | --- |
| `pass` / `fail` | 已收尾：模块状态、检测指纹、阶段都已写好 | 直接写最终报告；第 3 次失败时报告标 `HUMAN_REQUIRED` |
| `scripts-ready` / `preflight` | 检测脚本已生成，等待预检（若工作流未自行运行） | 运行 `node $P/scripts/spec.mjs preflight`；`PREFLIGHT=fail` → 不派任何业务开发，保守终止交人；`PREFLIGHT=ok` → 继续开发阶段 |
| `preflight-fail` | 预检失败并给出具体缺口 | ⛔ 派任何业务开发；如实收尾并把缺口与 `HUMAN_REQUIRED` 交开发者；阶段按脚本推进到 blocked |
| `questions` | dev 有没实现的疑问（questions），模块没做完；仍在先测后写与预检之后 | 疑问与推荐都在返回里，⛔ 先查看工作区、git 状态或读文件；直接用自己的规划上下文回答：能答的写进一个 JSON 文件，`spec.mjs exec-args --answers <文件>`（受管任务保留已批准范围，不传 `--codes`），再按自动接续继续同一 taskId 的工作流（same mode）；答不了的（要开发者定业务规则）→ `spec.mjs set-status <码> 挂起`；没有要补跑的模块 → 用 `exec-args --scripts-only` 的 JSON 加 `skipBuild: true` 继续；本次挂起了模块时 args 再加 `suspended: [码…]`（工作流会照常回归，但收尾记 fail，报告写清要开发者定的事） |
| `error` | 工作流异常或收尾失败（reason 写了原因） | 原因进报告；建议开发者运行 `/cc-code:check-fix` 重跑（阶段是「检测中」时有效）；⛔ 重置检测轮次或新开预算 |

返回只带非空字段（没有的就是空）。返回里还可能有：`decided`（dev 按推荐替你定了的，进报告「替你定了」）、`outOfScope`（越界文件）、`blockedScripts`（断言写不成脚本）、`existed`（旧版本已具备）、`excluded`（脚本不合格被排除的模块）、`suspended`（挂起的模块）、`preflightErrors`（预检具体缺口）。这些都进报告，⛔ 整段转贴。

- Workflow 不可用：Read `$P/references/chain.workflow.js`，按它的流程手动执行（同样的命令与子 agent 提示词）；顺序仍为先测后写 → preflight → 开发 → gate-start → 独立验收。
- 工作流中途断了：同一会话内用 `resumeFromRunId` 续跑（已完成的子 agent 直接命中缓存）；换了会话 → 按阶段续跑：执行中重新取原 `agent-*` 入口的参数，只派未交接或交接已失效的模块；检测中运行 `/cc-code:check-fix`。交接记录只标记开发进度，⛔ 跳过预检与回归。同一 `state.taskId` 的全局轮次继续，⛔ 重置。
- 全局三轮：第一次检测失败即第 1 轮，给第 1 次修复；第 2 次失败给第 2 次修复；第 3 次失败 `NEXT=stop 3/3`，立即 `HUMAN_REQUIRED` 并停止，⛔ 再试、⛔ 重开入口、不能另起预算。先红后绿的 `expected RED` 不计入。
- 检测脚本并行优化：默认串行；仅当脚本显式声明隔离（独立数据、随机后缀、不共享全局状态、必要时 `freshApp`）后，才按 profile 的 `check.parallelism` 并行；工作流按此配置，主会话⛔ 手改。

## 最终报告（四段，说人话，全文 1600 字以内；替补的疑问 / 越界 / 挂起每条一句、最多 5 条，⛔ 整段转贴）

常规情况 report 已由脚本排好（spec.mjs report-text + 工作流补的疑问、越界、挂起），原样转述，只可补两处：
有页面改动时在「三、怎么看效果」补改动后的 ASCII 示意；「二」里每条补一句业务语言的推荐做法。下表是 report 只是路径时的写法。

数字与改动文件一律取 report.json，启动命令与地址取 `.cc-code/prd/_index.md`「项目命令」；⛔ 自己数，⛔ 为写报告再去读工作流日志、检测脚本、业务代码或 git diff。

| 段 | 内容 |
| --- | --- |
| 结果 | 做了什么；全量标准通过几条 / 共几条（total、passed）；当前是任务全局第几轮（fixRound，含此前轮次）；修了几轮；有重试才通过的不稳定检测（flaky）也列出；单独一行「先红后绿：RED n / GREEN n / 跳过」（跳过时写原因：plan-mvp、检测未全过、无新增断言）；「旧版本已具备」的断言（existed，只列断言号一行，⛔ 逐条解释）；注释警告（commentStatus 为 warn 时列 comments）；本次改动的文件（changedFiles，多于 10 个只写数量与目录）；taskId 与 state.plan 存档路径 |
| 没通过或需要你定的 | 每条一句业务语言 + 推荐做法：预检缺口（preflightErrors，明确 `HUMAN_REQUIRED`，未派任何业务开发）、第 3 次失败（`NEXT=stop 3/3`，`HUMAN_REQUIRED`，⛔ 另起预算）、修不好的（failed）、需求矛盾的、写不成脚本的（blockedScripts）、脚本不合格被排除的（excluded）、修复断言没复现问题的、端口被占的、挂起的（suspended）、替你定了的（decided）、越界文件（outOfScope） |
| 怎么看效果 | 启动命令、地址、测试账号、操作路径；有页面改动就画改动后的 ASCII 示意 |
| 下一步 | 全部通过：由你决定是否运行 `/cc-code:pr`；有未通过或已交人：说明需开发者处理的事项，按需用 `/cc-code:plan-feature`（改需求）或 `/cc-code:plan-debug`（继续修）并附建议的话术 |

⛔ 自动运行 pr、推送、合并或部署。⛔ 把失败说成通过；失败轮次与 HUMAN_REQUIRED 必须原样保留。
