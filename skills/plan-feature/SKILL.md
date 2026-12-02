---
name: plan-feature
description: 加功能 / 改功能 / 改风格入口：在规划模式里读现有代码与需求、找冲突、只改受影响的模块，交给开发者确认；批准后自动开发、检测、回归、修复，在 pr 前停下交报告
allowed-tools: Read, Glob, Grep, Write, Agent, AskUserQuestion, EnterPlanMode, ExitPlanMode, Skill, Workflow, Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/*), Bash(bash ${CLAUDE_PLUGIN_ROOT}/scripts/check-scope.sh *), mcp__codegraph__codegraph_explore
disable-model-invocation: true
---

# /cc-code:plan-feature — 加功能 / 改功能 / 改风格

> 共用规则唯一出处：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`（已在本命令末尾「规划资料」里注入，⛔ 再读）。本文件只写 plan-feature 独有的步骤。
> 运行本命令即同意：批准后 agent-feature（或 agent-uiux）会自动运行，调一次执行工作流，由它用多个子 agent 并发开发、检测、修复与收尾。

> 生效配置（加载时读取 profile，改了下次运行就生效）：
!`node ${CLAUDE_PLUGIN_ROOT}/scripts/profile.mjs inject plan`

## 步骤

```
 ① 前置（加载时已运行 plan-pack，看末尾「规划资料」第一行）：PACK=no-project → 告诉开发者先运行 /cc-code:init，结束
 ② PACK=refused → 原话告诉开发者，结束；PACK=ok 即已运行 state.mjs start plan-feature，⛔ 再运行
 ③ 进入规划模式（还没在就调用 EnterPlanMode；没有这个工具 → 见下文「没有规划模式时」）
 ④ 资料：「规划资料」里已有 chain.md、assertions.md、确认包与模块模板，以及 context --diff 的概览（模块表、项目命令、最近提交）
        还要展开模块时一次跑：node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs context <相关模块码...>（已确定受影响模块时直接跑 ⑧ 的 draft --print，它带全文，不必再跑 context）
        → 模块表、项目命令、所列模块的断言原文 / 页面元素 / 接口 / 规则、脚本覆盖情况、
          最近一次提交的改动文件与归属模块；末尾一行是确认包模板路径，以它为准
        有前端改动再读 references/frontend.md 与 .cc-code/design.md
        ⛔ 逐个读需求文件、⛔ 为写确认包去拿 --full 原文（draft --print 会带上）；⛔ 读插件源码（hooks/、scripts/）
 ⑤ 读代码（并发）：有 codegraph 用它查相关符号与影响面；
       涉及目录多 → 一条消息同时派 2~4 个 Explore 子 agent 分目录读，只要结论
 ⑥ 找冲突（见下表），有冲突用业务语言问开发者，一次问全
 ⑦ 改需求：只改受影响模块；新增功能点与断言，改动的断言改原文；受影响模块状态改为「待开发」
        模块间新增或改动的约定（共享函数、路由、数据格式）写进被依赖模块的需求
 ⑧ 写确认包（补丁写法，见「规划资料」plan-rules.md 第二节；动笔前先对照第一节的自查规则）：
        只改视觉（agent-uiux）→ ⛔ draft --print，直接按规划资料末尾的 design.md 写补丁，再 assemble（见 plan-rules.md 第二节开头）
        先 node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs draft plan-feature <受影响的已有模块码...> --out <计划文件> --print
        （打出这些需求文件的当前全文，状态已改待开发；可与读代码同一轮并发跑）
        → 同一条回复里：Write 补丁文件 .cc-code/.runtime/patch-feature.md（只写标题、头部「执行 / 前端改动」、逻辑图、待确认、改动的需求段）
          → node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs assemble plan-feature <同样的模块码...> --patch .cc-code/.runtime/patch-feature.md --out <计划文件>
          （拼装 + 写修改对比表与执行预估 + 自查；PLAN=ok 才往下；ASSEMBLE=fail / PLAN=fail 一次列全，一次改完补丁再跑）
        ⛔ Read 草稿、⛔ 逐处 Edit、⛔ 整份重写需求文件
        → 提交（ExitPlanMode；没有规划模式时改用 state.mjs submit，见下文）
       钩子打回 → 补齐再提交；开发者要修改 → 改补丁再 assemble，再提交
 ⑨ 批准后钩子写入需求、阶段变为执行中
       → 按输出的下一步：本轮立即调用 Workflow（参数已在输出的 ARGS 里，⛔ 再调用 Skill：cc-code:agent-feature / agent-uiux；输出没有 ARGS 时才调用该 Skill）
```

## 冲突与影响

| 情况 | 怎么办 |
| --- | --- |
| 新需求与已有断言矛盾 | 问开发者：保留旧行为 / 改成新行为；选新行为就改那条断言原文 |
| 代码现状与已有需求不一致 | 问开发者：以需求为准（顺便修代码）/ 以代码为准（改需求）；⛔ 默默选一个 |
| 改动会波及别的模块 | 把它们列进对比表「影响模块」；它们的已有检测脚本会在检测时重跑 |
| 需要新模块 | 加进模块表，写入路径不与已有模块重叠 |
| 新模块或改动模块有页面 | 写入路径必须含本模块自己的样式文件（如 `public/td.css`、`src/<模块>/styles/`），「公共」只放令牌与基础样式——实测样式文件归「公共」时业务模块只能写内联样式；已有模块缺的顺手补上 |
| 要改 `.gitignore` | 放进「公共」模块的写入路径（init 已补 `node_modules/`） |
| 新增或改动的断言 | 检测阶段会在批准前的旧版本上跑一遍，应当失败（先红后绿）；旧版本已经满足的断言会被列进报告「旧版本已具备」。期望文案用「」、写明错误码与状态码 |
| 项目还没有需求文件（第一次用 cc-code） | 从代码结构推出模块表，只给本次涉及的模块（与「公共」模块，如有必要）写需求文件；没涉及的模块先不进模块表 |

## 执行哪个

| 本次改动 | 「执行：」 |
| --- | --- |
| 只改视觉数值（design.md），不改任何功能 | agent-uiux；「公共」与受影响页面所在模块改为「待开发」 |
| 有功能改动（可同时改视觉） | agent-feature |

## 确认包

按 `templates/plan.md`：头部 `链路：plan-feature`；逻辑图（新流程，改动处标注）；原型图（改动页面的改后原型写在模块文件 P 编号下，这一节只在需要对照时放改前示意，⛔ 重复抄改后）；修改对比表与执行预估（assemble 自动写入，⛔ 手写数字）；待确认；需求明细（`prd/_index.md` + 改动的模块文件，改视觉时含 `design.md`）。

## 没有规划模式时

无交互模式（如 `claude -p`）等场景没有 EnterPlanMode / ExitPlanMode，也就没有批准界面和批准钩子。改为：

```
 确认包写进项目内的 .cc-code/.runtime/plan-feature.md（被 git 忽略、每个项目各一份，⛔ 用 /tmp 等共用路径——多个项目同时规划会互相覆盖；⛔ 写进 .cc-code/ 的其它位置）
   │  同样用 draft --print + assemble 生成（--out 就是这个文件）
   ▼
 在对话里把要点交给开发者：逻辑图、修改对比表与执行预估、冲突的选择、待确认
   │  提问工具不可用时，冲突与访谈也在对话里一次问全
   ▼
 开发者明确批准（如「批准」「可以，开始」）
   │  ⛔ 没有明确批准就提交；⛔ 去读钩子源码找别的办法；批准后直接 submit，⛔ 先重新核对文件
   ▼
 node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs submit <文件>
   │  与批准钩子做的事完全相同：检查 → 写入需求与存档 → 记下批准前版本 → 推进阶段 → 输出下一步
   ├─ 退出 1：输出不通过的原因，什么都没改 → 按原因改确认包，再 submit
   └─ 通过：按输出的下一步：本轮立即调用 Workflow（参数已在输出的 ARGS 里，⛔ 再调用 Skill：cc-code:agent-feature / agent-uiux；输出没有 ARGS 时才调用该 Skill）
```

## ⛔

- 规划模式里⛔ 写业务代码、⛔ 直接写 `.cc-code/` 下的需求文件。
- ⛔ 从代码现状反推需求；期望只来自开发者原话与已有需求。
- ⛔ 读插件源码（hooks、scripts）；⛔ 逐个读需求文件——资料一律从「规划资料」与 `spec.mjs context` 取。

## 规划资料（加载时运行）

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack feature 1`

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack feature 2`
