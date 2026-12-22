---
name: plan-feature
description: 加功能 / 改功能 / 改风格入口：规划模式里只改受影响模块并保留逻辑 ASCII、原型 ASCII、范围表；第一次确认只确认需求，第二次单独确认全量检测标准并执行后自动开发、检测、独立验收，在 pr 前停下交报告
allowed-tools: Read, Glob, Grep, Write, Agent, AskUserQuestion, EnterPlanMode, ExitPlanMode, Skill, Workflow, Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/*), Bash(bash ${CLAUDE_PLUGIN_ROOT}/scripts/check-scope.sh *), mcp__codegraph__codegraph_explore
---

# /cc-code:plan-feature — 加功能 / 改功能 / 改风格

> 共用规则唯一出处：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`（已在本命令末尾「规划资料」里注入，⛔ 再读）。本文件只写 plan-feature 独有的步骤。
> **调用本命令不等于授权写入或执行**：只在开发者确有规划意图且当前无活动任务时显式启动链路；首次确认只确认需求，第二次看到全量精确标准并明确「确认检测标准并执行」后才写入并自动接续。

## 步骤

```
 ① 前置（plan-pack 只注入只读资料；看末尾「规划资料」第一行）：PACK=no-project → 告诉开发者先运行 /cc-code:init（先取得明确确认），结束
 ② 显式启动：仅在开发者确有规划意图且当前无活动任务时运行
      node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs start plan-feature
     拒绝 / 已有活动任务 → 原话告诉开发者，结束；⛔ 绕过、⛔ 把 plan-pack 当已启动
 ③ 进入规划模式（还没在就调用 EnterPlanMode；没有这个工具 → 见下文「没有规划模式时」）
 ④ 资料：「规划资料」里已有 chain.md、assertions.md、确认包与模块模板，以及 context --diff 的概览（模块表、项目命令、最近提交）
        还要展开模块时一次跑：node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs context <相关模块码...>（已确定受影响模块时直接跑 ⑧ 的 draft --print，它带全文，不必再跑 context）
        → 模块表、项目命令、所列模块的断言原文 / 页面元素 / 接口 / 规则、脚本覆盖情况、
          最近一次提交的改动文件与归属模块；末尾一行是确认包模板路径，以它为准
        需要精简文件清单、写入归属或反向影响时，再按当前范围按需跑：
          node ${CLAUDE_PLUGIN_ROOT}/scripts/facts.mjs --module <相关模块码...>
          node ${CLAUDE_PLUGIN_ROOT}/scripts/facts.mjs --path <相关文件或目录...>
        （只取本次相关范围，⛔ 默认常驻全量；只读实时重建、不读业务内容、不触发执行；不替代 context / draft --print 里的需求原文）
        有前端改动再读 references/frontend.md 与 .cc-code/design.md
        ⛔ 逐个读需求文件、⛔ 为写确认包去拿 --full 原文（draft --print 会带上）；⛔ 读插件源码（hooks/、scripts/；按需运行 facts.mjs / spec.mjs 命令不算读源码）
 ⑤ 读代码（并发）：有 codegraph 用它查相关符号与影响面；只知路径时用 `facts.mjs --path <路径...>` 查归属与反向影响；
       涉及目录多 → 一条消息同时派 2~4 个 Explore 子 agent 分目录读，只要结论
 ⑥ 找冲突（见下表），有冲突用业务语言问开发者，一次问全
 ⑦ 改需求：只改受影响模块；新增功能点与断言，改动的断言改原文；受影响模块状态改为「待开发」
        模块间新增或改动的约定（共享函数、路由、数据格式）写进被依赖模块的需求
        保留三要素：逻辑 ASCII、原型 ASCII、范围表（脚本生成）；改视觉也保留受影响页面的原型或改前/改后 ASCII 示意
 ⑧ 写候选确认包（补丁写法，见「规划资料」plan-rules.md 第二节；动笔前先对照第一节的自查规则）：
        只改视觉（agent-uiux）→ ⛔ draft --print，直接按规划资料末尾的 design.md 写补丁，再 assemble（见 plan-rules.md 第二节开头）
        先 node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs draft plan-feature <受影响的已有模块码...> --out <计划文件> --print
        （打出这些需求文件的当前全文，状态已改待开发；可与读代码同一轮并发跑）
        → 同一条回复里：Write 补丁文件 .cc-code/.runtime/patch-feature.md（只写标题、头部「执行 / 前端改动」、逻辑图、受影响页面原型或改前/改后示意、待确认、改动的需求段）
          → node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs assemble plan-feature <同样的模块码...> --patch .cc-code/.runtime/patch-feature.md --out <计划文件>
          （拼装 + 写范围表（修改对比表）与执行预估 + 自查；PLAN=ok 才往下；ASSEMBLE=fail / PLAN=fail 一次列全，一次改完补丁再跑）
        ⛔ Read 草稿、⛔ 逐处 Edit、⛔ 整份重写需求文件
        断言是候选标准，不是检测脚本
 ⑨ 第一次提交（ExitPlanMode；没有规划模式时用 state.mjs submit 第一步，见下文）
       只确认需求：本次批准只冻结草案，不授权写入与执行；⛔ 把第一次批准当最终授权
       钩子打回 → 补齐再提交；开发者要修改 → 改补丁再 assemble，再提交
       通过后输出 STANDARDS=ready 与可直接提交的完整第二份正文（含脚本提取的全量精确标准明细）；
       正文若丢失，运行 node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs standards 重印；⛔ 自行删改、抽样或重写
 ⑩ 第二次确认（必须单独一步）：
       单独、完整展示脚本提取的全量精确标准明细（全量标准，⛔ 只给摘要或子集），请开发者明确确认「确认检测标准并执行」
       开发者同意需求 ≠ 同意检测标准；没有第二次明确确认，⛔ apply、⛔ 执行
       把第二份正文原样交给 ExitPlanMode（若已离开规划模式，先 EnterPlanMode）；钩子打回 → 按原因处理后再提交
 ⑪ 第二次确认通过后钩子才 apply、沿用规划开始时分配的 state.taskId 并存档 state.plan 并进入执行中；随后自动接续：
       生成检测脚本（全量标准）→ spec.mjs preflight → 开发 → spec.mjs gate-start → 独立验收
       按钩子输出的下一步进入对应执行入口 agent-feature / agent-uiux（由执行 skill 显式运行 exec-entry）；⛔ 等开发者再说“继续”
```

## 冲突与影响

| 情况 | 怎么办 |
| --- | --- |
| 新需求与已有断言矛盾 | 问开发者：保留旧行为 / 改成新行为；选新行为就改那条断言原文 |
| 代码现状与已有需求不一致 | 问开发者：以需求为准（顺便修代码）/ 以代码为准（改需求）；⛔ 默默选一个 |
| 改动会波及别的模块 | 把它们列进范围表「影响模块」；它们的已有检测脚本会在检测时重跑 |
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

按 `templates/plan.md`：头部 `链路：plan-feature`；三要素保留——逻辑 ASCII（新流程，改动处标注）、原型 ASCII（改动页面的改后原型写在模块文件 P 编号下，这一节可放改前/改后对照示意，⛔ 重复抄改后）、范围表（assemble 自动生成的修改对比表 + 执行预估，⛔ 手写数字）；待确认；需求明细（`prd/_index.md` + 改动的模块文件，改视觉时含 `design.md`）。断言是候选标准，不是检测脚本；第二次确认展示全量精确标准。

## 没有规划模式时

无交互模式（如 `claude -p`）等场景没有 EnterPlanMode / ExitPlanMode，也就没有批准界面和批准钩子。**两次 `state.mjs submit` 必须严格对应两次人工确认，⛔ 默认自动批准**：

```
 确认包写进项目内的 .cc-code/.runtime/plan-feature.md（被 git 忽略、每个项目各一份，⛔ 用 /tmp 等共用路径——多个项目同时规划会互相覆盖；⛔ 写进 .cc-code/ 的其它位置）
   │  同样用 draft --print + assemble 生成（--out 就是这个文件）
   ▼
 在对话里展示三要素：原型 ASCII（纯视觉也展示改前/改后，无界面标明不适用）、纯业务 ASCII 逻辑图、修改范围和内容表（修改对比表）与执行预估、冲突的选择、待确认
   │  提问工具不可用时，冲突与访谈也在对话里一次问全
   ▼
 第一次人工确认：开发者在同一会话单独回复「确认需求」或「需求没问题」，只对应当前稿件
   │  ⛔ 没有明确确认就运行 submit；⛔ 把调用本命令或讨论当确认；⛔ 读钩子源码找别的办法
   ▼
 第一步：node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs submit <计划文件>
   │  只冻结需求草案 → 阶段 standards；返回 STANDARDS=ready 与可直接提交的完整第二份正文
   ├─ 退出 1：按原因修正需求，再走第一次确认与第一步 submit
   └─ 成功：把第二份正文原样保存到 .cc-code/.runtime/plan-feature-standards.md（丢失可用 state.mjs standards 重印；⛔ 改写）
   ▼
 第二次单独展示：在对话里完整展示全量精确标准明细，请开发者明确回复「确认检测标准并执行」
   │  第一次同意需求 ≠ 第二次同意标准；开发者只说“批准”而没看到/确认标准时，⛔ 自动当成第二次确认
   │  ⛔ 默认自动批准；⛔ 没有第二次明确确认就运行第二步 submit
   ▼
 第二步：node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs submit <.cc-code/.runtime/plan-feature-standards.md>
   │  检查通过才写入需求与视觉、存档 state.plan、绑定原 state.taskId、推进阶段，并输出下一步
   ├─ 退出 1：说明没通过，⛔ apply；按原因处理后重新获得第二次明确确认再提交
   └─ 成功：自动接续，按输出进入 agent-feature / agent-uiux（由执行 skill 显式运行 exec-entry；⛔ 等开发者再输入）
```

## ⛔

- 规划模式里⛔ 写业务代码、⛔ 直接写 `.cc-code/` 下的需求文件。
- ⛔ 从代码现状反推需求；期望只来自开发者原话与已有需求。
- ⛔ 把第一次需求确认当最终授权；⛔ 第一次确认后 apply、派 dev 或执行。
- ⛔ 读插件源码（hooks、scripts；按需运行 facts.mjs / spec.mjs 命令不算读源码）；⛔ 逐个读需求文件——资料一律从「规划资料」、`spec.mjs context` 与按需 `facts.mjs` 取；⛔ 把 facts.mjs 输出当需求原文或常驻全量。

## 规划资料（加载时只读运行，无副作用）

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack feature 1`

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack feature 2`
