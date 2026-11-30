---
name: agent-mvp
description: plan-mvp 批准后自动运行：按模块依赖并发开发全部模块，同时写检测脚本，完成后自动接 check-fix（gate）
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:agent-mvp — 新项目开发

按 `${CLAUDE_PLUGIN_ROOT}/references/execute.md` 执行，`<名称>` = `agent-mvp`。

本命令的特点：

| 项 | 内容 |
| --- | --- |
| 范围 | 模块表里全部「待开发」模块；「公共」模块没有依赖，最先开工 |
| 检测脚本 | 全部断言都是 NEW，和开发同时写；跑检测交给 check-fix 的 gate（plan-mvp 没有旧版本，不做先红后绿） |
| 并发 | 依赖链越短并发越高；开工前用一行告诉开发者：模块数、最长依赖链、预计并发 |
