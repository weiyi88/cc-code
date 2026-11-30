# 执行器步骤（agent-mvp / agent-feature / agent-uiux 共用，唯一出处）

> 由 plan-* 批准后自动调用；开发者也可以手动运行（只在阶段是「执行中」时生效）。运行中零提问，只报一行进度。
> 下文 `$P` = 插件根目录（本文件所在 `references/` 目录的上一级，用绝对路径），命令在项目根运行；`<名称>` = 当前执行命令名。

```
 ① 入口校验
      node $P/scripts/state.mjs require executing --exec <名称>
      不通过 → 原话告诉开发者，结束（⛔ 改状态绕过）
 ② 取工作流参数（一条脚本，⛔ 手拼）
      node $P/scripts/spec.mjs build-args > .cc-code/.runtime/build-args.json
      → 完整 args：模块（含契约）、按 4 条切分的 scriptWork、concurrency 等
        任务里已带断言五列原文与页面元素表，dev 与检测员不必再从需求文件里找
 ③ 预热依赖（可选，与 ④ 同时）
      项目根已有依赖声明文件（package.json 等）→ 后台运行「项目命令」里的安装命令
      没有 → 跳过（「公共」模块写完依赖声明后，check-fix 会安装）
 ④ 调 Workflow（后台运行）
      scriptPath: $P/references/build.workflow.js
      args: .cc-code/.runtime/build-args.json 的内容，原样传入
      → 本轮回复到此结束，等完成通知（钩子允许在工作流运行时停下）
      → Workflow 不可用：一条消息同时派多个 Agent，提示词与 build.workflow.js 里的相同
 ⑤ 处理结果（见下表）
 ⑥ ⑦ 一次完成：node $P/scripts/state.mjs advance checking，然后立即调用 Skill：cc-code:check-fix
      （check-fix 用一条 gate 命令完成安装、登记、核对、构建启动、检测、先红后绿）
```

## 检测员在这一步只写不跑

| 检测员做 | 检测员⛔ | 由谁统一做 |
| --- | --- | --- |
| 每条断言一个脚本，基于 check-lib（接口 `api`、页面 `page`、隔离状态 `freshApp`） | 运行 `node --check`、登记（covers-write）、运行脚本、安装任何东西 | check-fix 的 gate：一条命令完成安装 → 登记（含语法检查）→ 核对脚本 → 空环境反证 → 构建启动 → 重跑 → 先红后绿 → 停应用 |

原因：多个检测员各自查语法、登记、跑脚本，会抢同一份登记文件、在应用没写完时打空服务；集中到 check-fix 一次做完更快、结果唯一。

## ⑤ 处理结果

| 返回 | 主会话做什么 |
| --- | --- |
| `questions` 里 implemented 为 true 的 | dev 已按推荐实现：主会话同意就不补跑，只把这些「替你定了」的项列进最终报告；不同意才按下一行补跑 |
| `questions`（implemented 为 false，或主会话不同意推荐） | 先用自己的规划上下文与需求文件回答：能答的写进一个 JSON 文件，运行 `node $P/scripts/spec.mjs build-args --codes <码,码> --answers <文件> > .cc-code/.runtime/build-args.json`，再调一次 build.workflow.js（只补一轮）；答不了的（需要开发者定业务规则）→ `spec.mjs set-status <码> 挂起`，记进最终报告 |
| `outOfScope`（越界） | 判断该文件归谁：归正在开发的模块 → 小改动主会话自己补上；需要调整模块写入路径 → 记进最终报告，⛔ 改需求文件 |
| `scriptReports.blocked`（断言写不成脚本） | 记进最终报告「需求要补」，该断言本次算未验证 |
| 工作流里各 agent 的 note | 中文、120 字以内；主会话只取需要进报告的，⛔ 整段转贴 |
| 子 agent 没有返回 | 用 `build-args --codes <码>` 对该模块再调一次；仍失败 → set-status 挂起，记进报告 |

- 模块之间不级联挂起：一个模块有疑问或失败，只影响它自己，依赖它的模块照常按约定开发、照常进检测。
- 运行中只报一行进度，⛔ 贴工作流中间输出。
- ⛔ 主会话不在这一步跑检测、构建、启动，不评判代码好坏；结果只由 check-fix 的 gate 判定。
- 主会话轮数是 token 的主要来源（实测 99%）：能合并的命令用 `&&` 串在一次 Bash 里（如 ① 与 ②）。
