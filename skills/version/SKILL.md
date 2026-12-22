---
name: version
description: 核对插件、项目、线上三处版本，告诉你该不该更新（只读，不改任何文件）
allowed-tools: Read, Bash(bash ${CLAUDE_PLUGIN_ROOT}/scripts/version.sh)
---

# /cc-code:version — 版本核对（只读，只升不降）

> **调用不视为授权**：本命令只做只读核对并给建议；⛔ 自动升级插件、⛔ 自动运行 init、⛔ 修改任何文件。建议是否执行由开发者另行明确确认。

运行：

```
bash ${CLAUDE_PLUGIN_ROOT}/scripts/version.sh
```

输出 `PLUGIN=`（本机插件）、`PROJECT=`（项目版本戳）、`VERSION_CMP=`（插件相对项目：newer / same / older / none）、`LATEST=`（线上最新标签，读不到时为「读取失败」）。

## 建议（每种情形只给一条）

| 情形 | 建议 |
| --- | --- |
| 插件 = 线上最新，且项目 = 插件或项目没有 `.cc-code/` | 无需动作 |
| 插件 < 线上最新 | 更新插件：`/plugin update cc-code`，再核对一次 |
| `VERSION_CMP=older`（项目比插件新） | 先更新插件，⛔ 运行 `/cc-code:init`（会被拒绝） |
| `VERSION_CMP=newer`（插件比项目新） | 运行一次 `/cc-code:init` 升级项目入口与版本戳 |
| 线上读取失败 | 只比较插件与项目，并说明「线上版本没读到，无法判断插件是否最新」 |

## 输出

一张三行表（本机插件 / 项目 / 线上最新）+ 一条建议。版本按 `x.y.z` 逐段按数字比较。⛔ 写任何文件、⛔ 代跑 init 或更新插件。
