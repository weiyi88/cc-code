---
name: just-do-it
description: 小改动一句话就干：dev 一次写完，记一笔就完事
allowed-tools: Read, Bash, Glob, Grep, Agent
disable-model-invocation: true
---

# /cc-code:just-do-it — 小改动直通车

> 开发者一句话说清的小活（改文案、调样式、小工具），不规划、不检测，dev 一次写完。快是拿深度换的：不写断言、不做回归。
> 说不清、要动需求或接口、要追溯已有断言 → 拒绝，建议改用 `/cc-code:plan-feature`。

## 前置

| 检查 | 不过时 |
| --- | --- |
| 需求一句话说得清 | 拒绝，指路 plan-feature |
| 项目有 `.cc-code/` 时，链路阶段不是「规划中 / 执行中 / 检测中」（`node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs get`） | 拒绝：等当前链路结束 |
| 改动命中由 `.cc-code/design.md` 生成的主题文件 | 只能改生成它的地方，或改走 plan-feature 改视觉 |

## 流程

```
 开发者一句话
   → 派 dev（cc-code:dev）：只按原话改，读最小文件集，⛔ 顺手重构、⛔ 扩大范围；
     与已有需求明显冲突 → 停下交回，由主会话告诉开发者
   → 报告
```

## 报告

| 项 | 内容 |
| --- | --- |
| 需求原话 | 一字不改 |
| 改动文件 | 每个文件一行说明 |
| 遗留 | 没做完 / 没验到的；没有写「无」 |
| 提醒 | 项目有 `.cc-code/` 时：这次改动没经过检测，交付前用 `/cc-code:plan-feature` 或 `/cc-code:plan-debug` 走一遍链路，否则 pr 的检测闸会判「过期」 |

⛔ 改 `.cc-code/` 下任何文件；⛔ 在项目根另起记录文件。
