---
name: agent-feature
description: plan-feature 批准后自动运行：只开发受影响的模块，同时写新增或改动断言的检测脚本，完成后自动接 check-fix（gate）做回归
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:agent-feature — 功能开发

按 `${CLAUDE_PLUGIN_ROOT}/references/execute.md` 执行，`<名称>` = `agent-feature`。

本命令的特点：

| 项 | 内容 |
| --- | --- |
| 范围 | 只开发确认包里标为「待开发」的模块；依赖的已完成模块视为就绪 |
| 检测脚本 | 只写新增（NEW）与原文改了（STALE）的断言；没改的已有脚本直接复用，由 check-fix 的 gate 重跑做回归，并对新增 / 改动断言做先红后绿 |
| 已有实现 | dev 先读现有代码再改，只动本模块写入路径 |
