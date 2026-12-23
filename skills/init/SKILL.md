---
name: init
description: 初始化 cc-code：建好 .cc-code/ 目录、项目入口、权限白名单与版本戳；可重复运行，零删除
allowed-tools: Read, Bash(bash ${CLAUDE_PLUGIN_ROOT}/scripts/init.sh --dry-run "$(pwd)"), Bash(bash ${CLAUDE_PLUGIN_ROOT}/scripts/init.sh "$(pwd)")
---

# /cc-code:init — 初始化

> **调用不视为授权**：仅在开发者明确要求初始化或升级时运行；先只读预览，再说明将写入或合并的文件（`.cc-code/` 目录、`.cc-code/CLAUDE.md`、根目录 `CLAUDE.md` 追加引入行、`.gitignore`、`.claude/settings.json` 权限白名单、版本戳）并取得开发者明确确认后才安装。⛔ 把加载本 skill、运行预览、模型选择或泛泛讨论当授权。

流程（先预览 → 明确确认 → 安装）：

```
读取现状（--dry-run，只读） → 向开发者展示将写入/合并的变更 → 开发者明确确认 → 执行安装
```

## 1. 只读预览（先做）

```
bash ${CLAUDE_PLUGIN_ROOT}/scripts/init.sh --dry-run "$(pwd)"
```

预览不创建、不修改任何文件，也不写设置或权限。已有项目按增量接入：已有的 `.cc-code/profile.json`、`CLAUDE.md` 内容与用户权限规则都保留，只补缺失部分。

## 2. 明确确认后安装

把预览输出翻成表格给开发者，说明本次将创建/追加/合并哪些内容，得到明确确认后再运行：

```
bash ${CLAUDE_PLUGIN_ROOT}/scripts/init.sh "$(pwd)"
```

⛔ 未得到明确确认不得运行安装命令；⛔ 删除任何文件。

## 做什么

脚本做的事（零 LLM，零删除）：

| 步骤 | 内容 |
| --- | --- |
| 建目录 | `.cc-code/prd/`、`.cc-code/test/check/`、`.cc-code/plans/`、`.cc-code/.runtime/` |
| 写入口 | `.cc-code/CLAUDE.md`（含宪法）；根目录 `CLAUDE.md` 只追加一行 `@.cc-code/CLAUDE.md` 引入它，不改原有内容 |
| .gitignore | 追加 `.cc-code/.runtime/`、`.cc-code/status.md`、`.codegraph/`、`node_modules/` |
| 最小权限 | `.claude/settings.json` 只补缺失的 4 条执行类 Skill 允许项；保留现有 allow / deny / ask 与其他设置，不扩宽授权；已有规则（含通配）已覆盖或 deny / ask 命中的条目不重复添加 |
| 版本戳 | `.cc-code/.cc-code_version`；项目版本比插件新时拒绝（退出码 3），先更新插件 |

## 输出给开发者

预览输出 `INIT=dry-run`，安装输出 `INIT=ok`；把输出翻成一张表，再给一句下一步：

| 输出 | 怎么说 |
| --- | --- |
| `INIT=dry-run` | 只读预览，尚未写入任何文件；列出下面计划项并等明确确认 |
| `MODE=new / upgrade / current` | 新建 / 已升级 / 已是最新 |
| `ROOT_CLAUDE=create / append / created / appended / kept` | 根 `CLAUDE.md` 将创建 / 将追加引入行 / 已创建 / 已追加 / 已含引入行 |
| `GITIGNORE_ADDED=n` | 计划或实际向 `.gitignore` 追加 n 行（0 表示无需追加） |
| `SETTINGS=add n / added n / kept / skipped` | 将补 / 已补 n 条最小 Skill 授权；kept 表示无缺失；skipped 表示 `.claude/settings.json` 不是合法 JSON 未改动 |
| `PROFILE_INIT=create / exists / created` | profile 将创建 / 已存在不覆盖 / 已创建 |
| `CODE=empty` | 下一步：`/cc-code:plan-mvp <你的想法>` |
| `CODE=existing` 且 `PRD=none` | 已有代码：下一步 `/cc-code:plan-feature <要做的事>`；首次规划会从代码推出模块表，只给本次涉及的模块写需求 |
| `CODE=existing` 且 `PRD=exists` | 下一步按需运行 plan-feature 或 plan-debug |
| `CODEGRAPH=not-indexed` | 建议在终端运行一次 `codegraph init` 建代码索引（可选，装了规划与诊断更快更准） |
| `CODEGRAPH=absent` | 不提（可选增强） |
| `SETTINGS=skipped` | 提醒开发者 `.claude/settings.json` 不是合法 JSON，链路自动串联时可能会弹权限确认 |

最后提醒：链路只做一次需求确认，无标准审批；检测标准由 Agent 借助脚本从冻结稿生成、重算并内部核定，核定通过后自动生成检测脚本、工作流内部预检、开发、检测与独立验收。
