---
name: agent-feature
description: plan-feature 批准后自动运行：调一次执行工作流，只开发受影响的模块并写新增或改动断言的检测脚本，再由工作流完成回归、先红后绿、修复与收尾，最后交报告
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:agent-feature — 功能开发

下文 `$P` = `${CLAUDE_PLUGIN_ROOT}`，`<名称>` = `agent-feature`。共用执行步骤（已在加载时注入，⛔ 再去读文件）：

!`cat "${CLAUDE_PLUGIN_ROOT}/references/execute.md"`

本命令的特点：

| 项 | 内容 |
| --- | --- |
| 范围 | 只开发确认包里标为「待开发」的模块；依赖的已完成模块视为就绪 |
| mode | `feature` |
| 检测脚本 | 只写新增（NEW）与原文改了（STALE）的断言；没改的已有脚本直接复用，由工作流里的 gate 重跑做回归，并对新增 / 改动断言做先红后绿 |
| 已有实现 | dev 先读现有代码再改，只动本模块写入路径 |

## 入口结果（加载时运行）

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs exec-entry agent-feature`
