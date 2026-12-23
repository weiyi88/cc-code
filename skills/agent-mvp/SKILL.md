---
name: agent-mvp
description: plan-mvp 一次需求确认并核定后由主会话显式调用的执行入口：按全量标准生成检测脚本并工作流内部预检，按模块并发开发全部模块，再完成 gate、独立验收、修复与收尾，最后交报告
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:agent-mvp — 新项目开发

> **调用不视为授权**：只在 plan-mvp 一次需求确认并授权范围内自动执行、内部核定通过（`SUBMIT=ok`）、确认包已 apply 且自动接续明确进入本入口时运行；调用本命令本身⛔ 触发写入或派发。
> 下文 `$P` = `${CLAUDE_PLUGIN_ROOT}`，`<名称>` = `agent-mvp`。先 Read `${CLAUDE_PLUGIN_ROOT}/references/execute.md`（共用执行步骤），再按下表与本入口命令执行。

本命令的特点：

| 项 | 内容 |
| --- | --- |
| 范围 | 模块表里全部「待开发」模块；「公共」模块没有依赖，最先开工 |
| mode | `mvp` |
| 全量标准 | 按脚本提取的全量精确标准生成检测脚本；全部断言都是 NEW；plan-mvp 没有旧版本，不做先红后绿 |
| 先测后写 | 检测员先对照全量标准制定正式测试与视觉方案，并生成全部检测脚本；再运行工作流内部预检 `node $P/scripts/spec.mjs preflight`；`PREFLIGHT=fail` 时不派任何业务开发，保守终止交人（`HUMAN_REQUIRED`）；`PREFLIGHT=ok` 才能开发 |
| 验收与修复 | 开发后由独立检测员验收；检测按任务全局累计：首次失败即第 1 轮，至多 2 次修复，第 3 次失败 `NEXT=stop 3/3` 立即 `HUMAN_REQUIRED`，不能另起预算 |
| 并发 | 依赖链越短并发越高；开工前用一行告诉开发者：模块数、最长依赖链、预计并发；检测脚本默认串行，只有显式声明隔离后才按 `check.parallelism` 并行 |
| 收尾 | 全程自动接续（scripts → preflight → dev → gate-start → 独立验收 → 修复/报告），在 pr 前停下交报告 |

## 入口

本入口由执行 skill 显式调用，不在加载时做任何事：

```
node $P/scripts/spec.mjs exec-entry agent-mvp
```

按入口输出与 `references/execute.md` 的流程推进；入口拒绝或当前阶段不符时，原话告诉开发者并停下，⛔ 绕过。
