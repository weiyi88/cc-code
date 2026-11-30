---
name: agent-uiux
description: plan-feature 只改视觉时自动运行：按新的 design.md 重新生成主题并调整受影响页面的长相，完成后自动接 check-fix（gate）回归
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:agent-uiux — 视觉改版

按 `${CLAUDE_PLUGIN_ROOT}/references/execute.md` 执行，`<名称>` = `agent-uiux`。

本命令的特点：

| 项 | 内容 |
| --- | --- |
| 范围 | 「公共」模块重新生成主题（只改令牌与主题入口）；其余标为「待开发」的模块只调整页面长相，⛔ 改功能与交互 |
| 依据 | `.cc-code/design.md` 的新数值；给 dev 的任务单额外说明「本次只改视觉，功能与 testid 不变」（写进 build.workflow.js 的 answers 参数） |
| 检测脚本 | 断言没改就没有要写的；check-fix 的 gate 重跑受影响模块的已有脚本，确认改版没把功能弄坏 |
