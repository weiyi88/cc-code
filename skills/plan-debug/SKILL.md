---
name: plan-debug
description: 修错误入口：在规划模式里定位问题、算影响范围、写回归断言与修复方案，交给开发者确认；批准后自动复现、修复、回归，在 pr 前停下交报告
allowed-tools: Read, Glob, Grep, Write, Agent, AskUserQuestion, EnterPlanMode, ExitPlanMode, Skill, Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/*), Bash(bash ${CLAUDE_PLUGIN_ROOT}/scripts/check-scope.sh *), mcp__codegraph__codegraph_explore
disable-model-invocation: true
---

# /cc-code:plan-debug — 修错误

> 共用规则唯一出处：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`（先读它）。本文件只写 plan-debug 独有的步骤。
> 运行本命令即同意：批准后 check-fix 会自动运行，并使用 Workflow 与多个子 agent 复现、修复与回归。
> **开发者报的就是事实**：⛔ 质疑报案；诊断阶段只读，不启动应用、不改代码。

## 步骤

```
 ① 前置：有 .cc-code/ 且有 prd/_index.md 吗？没有 → 告诉开发者先 init，并用 plan-feature 建需求，结束
 ② node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs start plan-debug
 ③ 进入规划模式（还没在就调用 EnterPlanMode）
 ④ 访谈：三要素能从原话推断的不问；缺的一次问全，答不上标「未知」，不卡住
       问题在哪（页面 / 接口 / 命令）· 怎么出现（操作步骤与条件）· 想要什么效果
 ⑤ 定位（只读）：模块表缩到模块 → 读该模块需求 → codegraph / 搜索找候选代码
       → 并发读候选与直接调用方 → 定案「文件:行，期望 X，实际 Y」
       锁不定 → 写「未锁定」+ 最可能的方向，照样往下
 ⑥ 影响范围：codegraph 查调用方与受影响文件；没有索引就按搜索结果写，标「估算」
       node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs owners <受影响文件...> → 要回归的模块
 ⑦ 修复断言：默认在该模块需求里新增一条或改写已有一条（场景按实际选），该模块状态改为「待开发」
        必须写到能在修复前的旧版本上复现问题（见下文「先红后绿」）
        只有已有断言原文已精确覆盖这个错误才沿用；沿用的不进先红后绿，只靠修前复现
        修复改动了模块间约定（共享函数、路由、数据格式）→ 同步写进被依赖模块的需求
 ⑧ 写确认包：先写需求明细 → node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs summary <计划文件>，输出原样贴入
        → 能运行就先 spec.mjs check-plan 自查 → 提交（ExitPlanMode）
 ⑨ 批准后钩子写入需求、阶段变为检测中
       → 立即调用 Skill：cc-code:check-fix（它会先跑回归断言确认能复现，再修、再回归）
```

## 先红后绿

批准时脚本记下批准前的版本与本次新增 / 改动的断言。check-fix 修完、检测全过后，会在旧版本上跑修复断言的当前脚本：

| 旧版本上 | 含义 | 结果 |
| --- | --- | --- |
| 失败（RED） | 脚本确实抓得住这个错误，新版本通过 = 修好了 | 正常 |
| 通过（GREEN） | 修复断言没复现问题，修了也证明不了修好 | 该模块挂起，报告交开发者定 |

所以修复断言要写操作与期望的具体值（输入什么、点哪里、应看到「什么文案」或什么状态码），⛔ 只写「不再报错」这类旧版本也可能满足的期望。

## 转出口

| 情况 | 怎么办 |
| --- | --- |
| 其实是要新页面 / 新模块 / 新接口 | 告诉开发者这是新功能，改用 `/cc-code:plan-feature`（它会重新开始链路），本次不提交确认包 |
| 期望和已有断言矛盾 | 问开发者以哪个为准；以新期望为准就改那条断言原文 |

## 确认包

按 `templates/plan.md`：头部 `链路：plan-debug`、`执行：check-fix`；逻辑图（修前 / 修后两段）；原型图（有界面改动时，修后原型写在模块文件 P 编号下，这一节只放修前对照示意）；修改对比表与执行预估（`spec.mjs summary` 生成后原样贴入，⛔ 手写数字）；**修复方案**（问题在哪、原因、改法、影响范围、回归断言——要能在旧版本上复现）；需求明细（`prd/_index.md` + 改动的模块文件）。

## ⛔

- 规划模式里⛔ 改代码、⛔ 启动应用、⛔ 直接写 `.cc-code/` 下的需求文件。
- ⛔ 把「现在能跑」当期望；期望只来自开发者原话与已有断言。
