---
name: agent-feature
description: plan-feature 一次需求确认并核定后由主会话显式调用的执行入口：按全量标准生成新增或改动断言的检测脚本并工作流内部预检，只开发受影响模块，再完成 gate、独立验收、先红后绿、修复与收尾，最后交报告
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:agent-feature — 功能开发

> **调用不视为授权**：只在 plan-feature 一次需求确认并授权范围内自动执行、内部核定通过（`SUBMIT=ok`）、确认包已 apply 且自动接续明确进入本入口时运行；调用本命令本身⛔ 触发写入或派发。
> 下文 `$P` = `${CLAUDE_PLUGIN_ROOT}`，`<名称>` = `agent-feature`。先 Read `${CLAUDE_PLUGIN_ROOT}/references/execute.md`（共用执行步骤），再按下表与本入口命令执行。

本命令的特点：

| 项 | 内容 |
| --- | --- |
| 范围 | 只开发确认包里标为「待开发」的模块；依赖的已完成模块视为就绪 |
| mode | `feature` |
| 全量标准 | 按脚本提取的全量精确标准生成检测脚本；只写新增（NEW）与原文改了（STALE）的断言，没改的已有脚本直接复用并由 gate 重跑做回归 |
| 先测后写 | 检测员先对照全量标准制定正式测试与视觉方案，并生成全部检测脚本；再运行工作流内部预检 `node $P/scripts/spec.mjs preflight`；`PREFLIGHT=fail` 时不派任何业务开发，保守终止交人（`HUMAN_REQUIRED`）；`PREFLIGHT=ok` 才能开发 |
| 验收与修复 | 开发后由独立检测员验收；检查是先红后绿（expected RED 不计入失败轮次）；检测按任务全局累计：首次失败即第 1 轮，至多 2 次修复，第 3 次失败 `NEXT=stop 3/3` 立即 `HUMAN_REQUIRED`，不能另起预算 |
| 已有实现 | dev 先读现有代码再改，只动本模块写入路径；⛔ dev 自证通过或修改检测脚本 |
| 并发与收尾 | 脚本默认串行，只有显式声明隔离后才按 `check.parallelism` 并行；全程自动接续（scripts → preflight → dev → gate-start → 独立验收 → 修复/报告），在 pr 前停下交报告 |

## 入口

本入口由执行 skill 显式调用，不在加载时做任何事：

```
node $P/scripts/spec.mjs exec-entry agent-feature
```

按入口输出与 `references/execute.md` 的流程推进；入口拒绝或当前阶段不符时，原话告诉开发者并停下，⛔ 绕过。
