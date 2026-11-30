---
name: init
description: 初始化 cc-code：建好 .cc-code/ 目录、项目入口、权限白名单与版本戳；可重复运行，零删除
allowed-tools: Read, Bash(bash ${CLAUDE_PLUGIN_ROOT}/scripts/init.sh *), Bash(bash ${CLAUDE_PLUGIN_ROOT}/scripts/init.sh)
disable-model-invocation: true
---

# /cc-code:init — 初始化

在项目根目录运行一次（新项目、或第一次在已有代码里用 cc-code）。之后插件升级了再运行一次即可，⛔ 删除任何文件。

## 做什么

```
bash ${CLAUDE_PLUGIN_ROOT}/scripts/init.sh "$(pwd)"
```

脚本做的事（零 LLM）：

| 步骤 | 内容 |
| --- | --- |
| 建目录 | `.cc-code/prd/`、`.cc-code/test/check/`、`.cc-code/plans/`、`.cc-code/.runtime/` |
| 写入口 | `.cc-code/CLAUDE.md`（含宪法）；根目录 `CLAUDE.md` 只追加一行 `@.cc-code/CLAUDE.md` 引入它，不改原有内容 |
| .gitignore | 追加 `.cc-code/.runtime/`、`.cc-code/status.md`、`.codegraph/` |
| 权限白名单 | `.claude/settings.json` 合并允许 agent-mvp / agent-feature / agent-uiux / check-fix 被自动调用（链路自动串联需要） |
| 版本戳 | `.cc-code/.cc-code_version`；项目版本比插件新时拒绝（退出码 3），先更新插件 |

## 输出给开发者

把脚本输出翻成一张表，再给一句下一步：

| 输出 | 怎么说 |
| --- | --- |
| `MODE=new / upgrade / current` | 新建 / 已升级 / 已是最新 |
| `CODE=empty` | 下一步：`/cc-code:plan-mvp <你的想法>` |
| `CODE=existing` 且 `PRD=none` | 已有代码：下一步 `/cc-code:plan-feature <要做的事>`；第一次会从代码推出模块表，只给本次涉及的模块写需求 |
| `CODE=existing` 且 `PRD=exists` | 下一步按需运行 plan-feature 或 plan-debug |
| `CODEGRAPH=not-indexed` | 建议在终端运行一次 `codegraph init` 建代码索引（可选，装了规划与诊断更快更准） |
| `CODEGRAPH=absent` | 不提（可选增强） |
| `SETTINGS=skipped` | 提醒开发者 `.claude/settings.json` 不是合法 JSON，链路自动串联时可能会弹权限确认 |

最后提醒一次：批准确认包时选「批准，并切换到自动模式」，之后开发、检测、修复全自动。
