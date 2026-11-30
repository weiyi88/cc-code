# 执行器步骤（agent-mvp / agent-feature / agent-uiux 共用，唯一出处）

> 由 plan-* 批准后自动调用；开发者也可以手动运行（只在阶段是「执行中」时生效）。运行中零提问。
> 下文 `$P` = 插件根目录（本文件所在 `references/` 目录的上一级，用绝对路径），命令在项目根运行；`<名称>` = 当前执行命令名。

```
 ① 入口校验
      node $P/scripts/state.mjs require executing --exec <名称>
      不通过 → 原话告诉开发者，结束（⛔ 改状态绕过）
 ② 取要开发的模块（脚本算）
      node $P/scripts/spec.mjs modules --status 待开发
      → 模块 JSON（码 / 名称 / 依赖 / 写入路径 / 需求文件 / 断言 / 是否公共）
 ③ 取要写的检测脚本（脚本算）
      bash $P/scripts/check-scope.sh assertions
      bash $P/scripts/check-scope.sh covers
      → 只取 NEW 与 STALE，按模块码归组成 scriptWork
 ④ 调 Workflow（后台运行）
      scriptPath: $P/references/build.workflow.js
      args: projectRoot（项目根绝对路径）· pluginRoot（$P）· chain · planArchive（state.mjs get 的 plan）
            designFile（有 .cc-code/design.md 就给绝对路径）· modules（②）· scriptWork（③）
            concurrency 3 · checkerConcurrency 6 · devAgentType cc-code:dev · checkerAgentType cc-code:checker
      → 本轮回复到此结束，等完成通知（钩子允许在工作流运行时停下）
      → Workflow 不可用：一条消息同时派多个 Agent，提示词与 build.workflow.js 里的相同，dev 按依赖分批
 ⑤ 处理结果（见下表）
 ⑥ node $P/scripts/state.mjs advance checking
 ⑦ 立即调用 Skill：cc-code:check-fix
```

## ⑤ 处理结果

| 返回 | 主会话做什么 |
| --- | --- |
| `questions`（dev 的疑问） | 先用自己的规划上下文与需求文件回答：能答的写成 answers，只对这些模块再调一次 build.workflow.js（只补一轮）；答不了的（需要开发者定业务规则）→ `spec.mjs set-status <码> 挂起`，记进最终报告 |
| `outOfScope`（越界） | 判断该文件归谁：归正在开发的模块 → 小改动主会话自己补上；需要调整模块写入路径 → 记进最终报告，⛔ 改需求文件 |
| `suspended`（因依赖挂起） | 依赖解决后在补跑那一轮一起跑；仍不行 → set-status 挂起，记进报告 |
| `scriptReports.blocked`（断言写不成脚本） | 记进最终报告「需求要补」，该断言本次算未验证 |
| 子 agent 没有返回 | 对该模块再调一次；仍失败 → set-status 挂起，记进报告 |

⛔ 主会话不在这一步跑检测、不评判代码好坏；结果只由 check-fix 的脚本判定。
