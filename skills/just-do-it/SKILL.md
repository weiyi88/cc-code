---
name: just-do-it
description: 小改动不绕开链路：转 plan-feature 或 plan-debug，同样经过两次确认、全量标准、先测后写与独立验收
allowed-tools: Read, Bash, Glob, Grep, AskUserQuestion
---

# /cc-code:just-do-it — 小改动转主线

> 小改动也⛔ 绕过需求确认、检测与独立验收。本命令只做分流：**不直接派 dev、不改文件、不执行**。
> **调用不视为授权**：是否开始规划、是否执行以开发者明确确认为准。

## 流程

```
 开发者一句话
   │  先判断是否已初始化：没有 .cc-code/ → 建议先 /cc-code:init
   │  （init 必须先取得开发者明确确认；⛔ 自动运行）
   ▼
 判类型：新增或改行为 / 改视觉 → /cc-code:plan-feature
         修错误                 → /cc-code:plan-debug
   │  告诉开发者将转入哪条主线及原因，经开发者明确确认后调用对应命令
   ▼
 走同一条完整链路：三要素确认包 → 第一次确认只确认需求 → 第二次单独展示全量精确标准
   → 明确「确认检测标准并执行」→ 生成检测脚本 → preflight
   → 开发 → gate-start → 独立验收 → 检测与修复（全局三轮）→ pr 前交报告
```

## 前置

| 检查 | 不过时 |
| --- | --- |
| 有 `.cc-code/` | 先说明并征得明确确认后运行 `/cc-code:init`；⛔ 未确认就初始化 |
| 当前链路阶段不是「规划中 / standards / 执行中 / 检测中」（`node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs get`） | 拒绝：等当前链路结束 |
| 一句话能说清 | 能说清也⛔ 跳过链路；直接转 plan-feature 或 plan-debug 补齐确认包 |
| 改动命中由 `.cc-code/design.md` 生成的主题文件 | 转 plan-feature 改视觉，⛔ 直接手改 |

## ⛔

- ⛔ 直接派 dev、直接改代码或 `.cc-code/` 文件。
- ⛔ 用“小改动”为理由跳过两次确认、全量标准、先测后写、preflight 或独立验收。
- ⛔ 替开发者决定走哪条主线或自动调用规划命令；先说明并取得明确确认。
