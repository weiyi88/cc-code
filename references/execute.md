# 执行步骤（agent-mvp / agent-feature / agent-uiux / check-fix 共用，唯一出处）

> 由 plan-* 批准后自动调用；开发者也可以手动运行（只在对应阶段生效）。运行中零提问，只报一行进度，结尾一次交报告。
> 下文 `$P` = 插件根目录（本文件所在 `references/` 目录的上一级，用绝对路径），命令在项目根运行；`<名称>` = 当前执行命令名。
> **执行阶段整体交给工作流**：开发 → 检测（gate）→ 按 gate 给出的下一步修复 / 诊断 / 重写脚本 / 删注释 / 停止 → 收尾，全部由 `chain.workflow.js` 里的脚本控制。主会话只做两件事：调一次工作流、写报告（参数在加载时已取好）。⛔ 主会话自己跑 gate、读检测脚本、读需求原文、数轮数、查看工作区或 git 状态。

```
 ① 入口：加载本命令时已自动运行（state.mjs require + spec.mjs exec-args），结果在本命令末尾「入口结果」
      EXEC=refused … → 原话告诉开发者，结束（⛔ 改状态绕过、⛔ 再手动跑一遍）
      EXEC=ok mode=<mode> → ARGS= 后面的一行 JSON 就是工作流参数；完整任务数据已写进 .cc-code/.runtime/build-args.json
      （dev 与检测员自己领取），三个工作流脚本已复制到 .cc-code/.runtime/workflows/
 ② 第一轮回复就调 Workflow（后台运行）
      scriptPath: .cc-code/.runtime/workflows/chain.workflow.js
      args: ARGS 的 JSON 原样，再加 mode（取 EXEC 行）与 scope（一句本次范围，如「加按标题搜索」）
      调用后直接结束本轮回复；完成通知会自动到来，⛔ 用 Bash / Monitor 轮询进度
 ③ 按返回的 status 处理（见下表）
 ④ 最终报告：返回的 report 以「## 」开头 = 脚本已排好的四段报告，原样转述（只补下文「④」表里允许补的两处），⛔ 再读 report.json；
      report 只是路径（收尾异常时）才 Read 一次 .cc-code/.runtime/report.json，按下文四段写
```

## ③ 按 status 处理

| status | 含义 | 主会话做什么 |
| --- | --- | --- |
| `pass` / `fail` | 已收尾：模块状态、检测指纹、阶段都已写好 | 直接写最终报告 |
| `questions` | dev 有没实现的疑问（questions），还没进检测（模块没做完却没有疑问时，工作流自己挂起它并收尾，不会走到这里） | 疑问与推荐都在返回里，⛔ 先查看工作区、git 状态或读文件；直接用自己的规划上下文回答：能答的写进一个 JSON 文件，`spec.mjs exec-args --codes <码,码> --answers <文件>`，再调一次 ②（同一 mode）；答不了的（要开发者定业务规则）→ `spec.mjs set-status <码> 挂起`；没有要补跑的模块 → 用 `exec-args --scripts-only` 的 JSON 加 `skipBuild: true` 调 ②，直接进检测；本次挂起了模块时 args 再加 `suspended: [码…]`（工作流会照常回归，但收尾记 fail，报告写清要开发者定的事） |
| `error` | 工作流异常或收尾失败（reason 写了原因） | 原因进报告；建议开发者运行 `/cc-code:check-fix` 重跑（阶段是「检测中」时有效） |

返回只带非空字段（没有的就是空）。返回里还可能有：`decided`（dev 按推荐替你定了的，进报告「替你定了」）、`outOfScope`（越界文件）、`blockedScripts`（断言写不成脚本）、`existed`（旧版本已具备）、`excluded`（脚本不合格被排除的模块）、`suspended`（挂起的模块）。这些都进报告，⛔ 整段转贴。

- Workflow 不可用：Read `$P/references/chain.workflow.js`，按它的流程手动执行（同样的命令与子 agent 提示词）。
- 工作流中途断了：同一会话内用 `resumeFromRunId` 续跑（已完成的子 agent 直接命中缓存）；换了会话 → 运行 `/cc-code:check-fix`。
- 工作流内部怎么处理每种 gate 结果，见 `docs/ARCHITECTURE.md`「执行工作流」；主会话不需要知道细节。

## ④ 最终报告（四段，说人话，全文 1600 字以内；替补的疑问 / 越界 / 挂起每条一句、最多 5 条，⛔ 整段转贴）

常规情况 report 已由脚本排好（spec.mjs report-text + 工作流补的疑问、越界、挂起），原样转述，只可补两处：
有页面改动时在「三、怎么看效果」补改动后的 ASCII 示意；「二」里每条补一句业务语言的推荐做法。下表是 report 只是路径时的写法。

数字与改动文件一律取 report.json，启动命令与地址取 `.cc-code/prd/_index.md`「项目命令」；⛔ 自己数，⛔ 为写报告再去读工作流日志、检测脚本、业务代码或 git diff。

| 段 | 内容 |
| --- | --- |
| 结果 | 做了什么；断言通过几条 / 共几条（total、passed）；修了几轮（fixRound）；有重试才通过的不稳定检测（flaky）也列出；单独一行「先红后绿：RED n / GREEN n / 跳过」（跳过时写原因：plan-mvp、检测未全过、无新增断言）；「旧版本已具备」的断言（existed，只列断言号一行，⛔ 逐条解释）；注释警告（commentStatus 为 warn 时列 comments）；本次改动的文件（changedFiles，多于 10 个只写数量与目录） |
| 没通过或需要你定的 | 每条一句业务语言 + 推荐做法：修不好的（failed）、需求矛盾的、写不成脚本的（blockedScripts）、脚本不合格被排除的（excluded）、修复断言没复现问题的、端口被占的、挂起的（suspended）、替你定了的（decided）、越界文件（outOfScope） |
| 怎么看效果 | 启动命令、地址、测试账号、操作路径；有页面改动就画改动后的 ASCII 示意 |
| 下一步 | 全部通过：由你决定是否运行 `/cc-code:pr`；有未通过：用 `/cc-code:plan-feature`（改需求）或 `/cc-code:plan-debug`（继续修）并附建议的话术 |

⛔ 自动运行 pr、推送、合并或部署。
