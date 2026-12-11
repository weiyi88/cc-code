---
name: agent-uiux
description: plan-feature 只改视觉时自动运行：调一次执行工作流，按新的 design.md 重新生成主题并调整受影响页面的长相，再由工作流完成回归、修复与收尾，最后交报告
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:agent-uiux — 视觉改版

下文 `$P` = `${CLAUDE_PLUGIN_ROOT}`，`<名称>` = `agent-uiux`。共用执行步骤（已在加载时注入，⛔ 再去读文件）：

!`cat "${CLAUDE_PLUGIN_ROOT}/references/execute.md"`

本命令的特点：

| 项 | 内容 |
| --- | --- |
| 范围 | 「公共」模块重新生成主题（只改令牌与主题入口）；其余标为「待开发」的模块只调整页面长相，⛔ 改功能与交互 |
| mode | `uiux` |
| 依据 | `.cc-code/design.md` 的新数值；入口已自动带上「本次只改视觉，功能与 testid 不变」，dev 的任务单里会带上 |
| 检测脚本 | 断言没改就没有要写的；工作流里的 gate 重跑受影响模块的已有脚本，确认改版没把功能弄坏 |

## 入口结果（加载时运行）

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs exec-entry agent-uiux`
