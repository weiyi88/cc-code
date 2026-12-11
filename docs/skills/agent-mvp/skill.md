---
name: agent-mvp
description: plan-mvp 批准后自动运行：调一次执行工作流，按模块并发开发全部模块并同时写检测脚本，再由工作流完成检测、修复与收尾，最后交报告
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:agent-mvp — 新项目开发

下文 `$P` = `${CLAUDE_PLUGIN_ROOT}`，`<名称>` = `agent-mvp`。共用执行步骤（已在加载时注入，⛔ 再去读文件）：

!`cat "${CLAUDE_PLUGIN_ROOT}/references/execute.md"`

本命令的特点：

| 项 | 内容 |
| --- | --- |
| 范围 | 模块表里全部「待开发」模块；「公共」模块没有依赖，最先开工 |
| mode | `mvp` |
| 检测脚本 | 全部断言都是 NEW，和开发同时写；plan-mvp 没有旧版本，不做先红后绿 |
| 并发 | 依赖链越短并发越高；开工前用一行告诉开发者：模块数、最长依赖链、预计并发 |

## 入口结果（加载时运行）

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs exec-entry agent-mvp`
