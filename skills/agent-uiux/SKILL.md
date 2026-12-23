---
name: agent-uiux
description: plan-feature 只改视觉且一次需求确认并核定后由主会话显式调用的执行入口：按全量标准生成或核对检测脚本并工作流内部预检，按新的 design.md 重新生成主题并调整受影响页面的长相，再完成 gate、独立验收、修复与收尾，最后交报告
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:agent-uiux — 视觉改版

> **调用不视为授权**：只在 plan-feature 一次需求确认并授权范围内自动执行、内部核定通过（`SUBMIT=ok`）、确认包已 apply 且自动接续明确进入本入口时运行；调用本命令本身⛔ 触发写入或派发。
> 下文 `$P` = `${CLAUDE_PLUGIN_ROOT}`，`<名称>` = `agent-uiux`。先 Read `${CLAUDE_PLUGIN_ROOT}/references/execute.md`（共用执行步骤），再按下表与本入口命令执行。

本命令的特点：

| 项 | 内容 |
| --- | --- |
| 范围 | 「公共」模块重新生成主题（只改令牌与主题入口）；其余标为「待开发」的模块只调整页面长相，⛔ 改功能与交互与 testid |
| mode | `uiux` |
| 依据 | `.cc-code/design.md` 的新数值；入口/任务单带「本次只改视觉，功能与 testid 不变」约束 |
| 全量标准与先测后写 | 检测员先对照全量标准制定正式测试与视觉方案，按全量精确标准生成或核对检测脚本，并运行工作流内部预检 `node $P/scripts/spec.mjs preflight`；`PREFLIGHT=fail` 时不派任何业务开发，保守终止交人（`HUMAN_REQUIRED`）；`PREFLIGHT=ok` 才能改视觉 |
| 检测脚本 | 断言没改可沿用已有脚本，但必须实跑。预检前由检测员按标准单独制定视觉方案；功能通过后用真实浏览器实测 390×844、1440×900，独立检测员逐张核对截图和原型。缺实测、截图或有效回执均不交付 |
| 三轮与收尾 | 检测按全局累计至多 2 次修复，第 3 次失败 `NEXT=stop 3/3` 立即 `HUMAN_REQUIRED`，不能另起预算；脚本默认串行，显式隔离后才按 `check.parallelism`；全程自动接续，在 pr 前停下交报告 |

## 入口

本入口由执行 skill 显式调用，不在加载时做任何事：

```
node $P/scripts/spec.mjs exec-entry agent-uiux
```

按入口输出与 `references/execute.md` 的流程推进；入口拒绝或当前阶段不符时，原话告诉开发者并停下，⛔ 绕过。
