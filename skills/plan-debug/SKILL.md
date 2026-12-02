---
name: plan-debug
description: 修错误入口：在规划模式里定位问题、算影响范围、写回归断言与修复方案，交给开发者确认；批准后自动修复、回归，并在旧版本上用先红后绿证明复现与修好，在 pr 前停下交报告
allowed-tools: Read, Glob, Grep, Write, Agent, AskUserQuestion, EnterPlanMode, ExitPlanMode, Skill, Workflow, Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/*), Bash(bash ${CLAUDE_PLUGIN_ROOT}/scripts/check-scope.sh *), mcp__codegraph__codegraph_explore
disable-model-invocation: true
---

# /cc-code:plan-debug — 修错误

> 共用规则唯一出处：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`（已在本命令末尾「规划资料」里注入，⛔ 再读）。本文件只写 plan-debug 独有的步骤。
> 运行本命令即同意：批准后 check-fix 会自动运行（调一次执行工作流，由它用多个子 agent 修复与回归）。
> **开发者报的就是事实**：⛔ 质疑报案；诊断阶段只读，不启动应用、不改代码。

## 步骤

```
 ① 前置（加载时已运行 plan-pack，看末尾「规划资料」第一行）：PACK=no-project 或 context 显示还没有 prd/_index.md
       → 告诉开发者先 init，并用 plan-feature 建需求，结束
 ② PACK=refused → 原话告诉开发者，结束；PACK=ok 即已运行 state.mjs start plan-debug，⛔ 再运行
 ③ 进入规划模式（还没在就调用 EnterPlanMode；没有这个工具 → 见下文「没有规划模式时」）
 ④ 访谈：三要素能从原话推断的不问；缺的一次问全，答不上标「未知」，不卡住
       问题在哪（页面 / 接口 / 命令）· 怎么出现（操作步骤与条件）· 想要什么效果
 ⑤ 资料：「规划资料」里已有 chain.md、assertions.md、确认包与模块模板，以及 context --diff 的概览（模块表、项目命令、最近提交）
        还要展开模块时一次跑：node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs context <相关模块码...>
       → 模块表、项目命令、所列模块的断言原文 / 页面元素 / 接口 / 规则、脚本覆盖情况、
         最近一次提交的改动文件与归属模块（常常就是出错的地方）；末尾一行是确认包模板路径，以它为准
       ⛔ 逐个读需求文件、⛔ 为写确认包去拿 --full 原文（draft --print 会带上）；⛔ 读插件源码（hooks/、scripts/）
 ⑥ 定位（只读）：codegraph / 搜索找候选代码 → 并发读候选与直接调用方
       → 定案「文件:行，期望 X，实际 Y」
       锁不定 → 写「未锁定」+ 最可能的方向，照样往下
 ⑦ 影响范围：codegraph 查调用方与受影响文件；没有索引就按搜索结果写，标「估算」
       node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs owners <受影响文件...> → 要回归的模块
 ⑧ 修复断言：在该模块需求里新增一条或改写已有一条（场景按实际选），该模块状态改为「待开发」
        必须写到能在修复前的旧版本上复现问题（见下文「先红后绿」）
        只有新增 / 改写的断言进先红后绿；沿用已有断言就没有复现证明，所以默认新增，
        确需沿用时在修复方案里写明「沿用，复现未验证」
        修复改动了模块间约定（共享函数、路由、数据格式）→ 同步写进被依赖模块的需求
 ⑨ 写确认包（补丁写法，见「规划资料」plan-rules.md 第二节；动笔前先对照第一节的自查规则）：
        先 node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs draft plan-debug <受影响模块码...> --out <计划文件> --print
        （打出这些需求文件的当前全文，状态已改待开发；可与定位同一轮并发跑）
        → 同一条回复里：Write 补丁文件 .cc-code/.runtime/patch-debug.md（只写标题、逻辑图、待确认、修复方案、修复断言段）
          → node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs assemble plan-debug <同样的模块码...> --patch .cc-code/.runtime/patch-debug.md --out <计划文件>
          （拼装 + 写修改对比表与执行预估 + 自查；PLAN=ok 才往下；不通过一次列全，一次改完补丁再跑）
        ⛔ Read 草稿、⛔ 逐处 Edit、⛔ 整份重写需求文件
        → 提交（ExitPlanMode；没有规划模式时改用 state.mjs submit，见下文）
 ⑩ 批准后钩子写入需求、阶段变为检测中
       → 按输出的下一步：本轮立即调用 Workflow（参数已在输出的 ARGS 里，⛔ 再调用 Skill：cc-code:check-fix；输出没有 ARGS 时才调用该 Skill）（工作流会补脚本、按修复方案修，再用 gate 完成回归与先红后绿，收尾交报告）
```

## 先红后绿

批准时脚本记下批准前的版本与本次新增 / 改动的断言。check-fix 修完后跑 gate，检测全过就在旧版本上跑修复断言的当前脚本。修复前不再单独跑一遍复现：旧版本 RED + 新版本通过，就同时证明了「复现了问题」与「修好了」。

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

按 `templates/plan.md`：头部 `链路：plan-debug`、`执行：check-fix`；逻辑图（修前 / 修后两段）；原型图（有界面改动时，修后原型写在模块文件 P 编号下，这一节只放修前对照示意）；修改对比表与执行预估（`spec.mjs summary --write` 写入，⛔ 手写数字）；**修复方案**（问题在哪、原因、改法、影响范围、回归断言——要能在旧版本上复现）；需求明细（`prd/_index.md` + 改动的模块文件）。

## 没有规划模式时

无交互模式（如 `claude -p`）等场景没有 EnterPlanMode / ExitPlanMode，也就没有批准界面和批准钩子。改为：

```
 确认包写进项目内的 .cc-code/.runtime/plan-debug.md（被 git 忽略、每个项目各一份，⛔ 用 /tmp 等共用路径——多个项目同时规划会互相覆盖；⛔ 写进 .cc-code/ 的其它位置）
   │  同样用 draft --print + assemble 生成（--out 就是这个文件）
   ▼
 在对话里把要点交给开发者：修前 / 修后逻辑图、修复方案、修改对比表与执行预估、待确认
   │  提问工具不可用时，访谈也在对话里一次问全
   ▼
 开发者明确批准（如「批准」「可以，开始」）
   │  ⛔ 没有明确批准就提交；⛔ 去读钩子源码找别的办法；批准后直接 submit，⛔ 先重新核对文件
   ▼
 node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs submit <文件>
   │  与批准钩子做的事完全相同：检查 → 写入需求与存档 → 记下批准前版本 → 推进阶段 → 输出下一步
   ├─ 退出 1：输出不通过的原因，什么都没改 → 按原因改确认包，再 submit
   └─ 通过：按输出的下一步：本轮立即调用 Workflow（参数已在输出的 ARGS 里，⛔ 再调用 Skill：cc-code:check-fix；输出没有 ARGS 时才调用该 Skill）
```

## ⛔

- 规划模式里⛔ 改代码、⛔ 启动应用、⛔ 直接写 `.cc-code/` 下的需求文件。
- ⛔ 把「现在能跑」当期望；期望只来自开发者原话与已有断言。
- ⛔ 读插件源码（hooks、scripts）；⛔ 逐个读需求文件——资料一律从「规划资料」与 `spec.mjs context` 取。

## 规划资料（加载时运行）

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack debug 1`

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack debug 2`
