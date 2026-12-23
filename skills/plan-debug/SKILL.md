---
name: plan-debug
description: 修错误入口：规划模式里定位问题、算影响范围、写回归断言与修复方案；用户只确认一次需求并授权范围内自动执行，检测标准由 Agent 按冻结稿生成并内部核定，随后自动先测后写、预检、修复、独立验收，在 pr 前停下交报告
allowed-tools: Read, Glob, Grep, Write, Agent, AskUserQuestion, EnterPlanMode, ExitPlanMode, Skill, Workflow, Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/*), Bash(bash ${CLAUDE_PLUGIN_ROOT}/scripts/check-scope.sh *), mcp__codegraph__codegraph_explore
---

# /cc-code:plan-debug — 修错误

> 共用规则唯一出处：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`（已在本命令末尾「规划资料」里注入，⛔ 再读）。本文件只写 plan-debug 独有的步骤。
> **调用本命令不等于授权写入或执行**：只在开发者确有规划意图且当前无活动任务时显式启动链路；只做一次需求确认，无标准审批；确认后在本次范围内自动执行。
> **开发者报的就是事实**：⛔ 质疑报案；诊断阶段只读，不启动应用、不改代码。

## 步骤

```
 ① 前置（plan-pack 只注入只读资料；看末尾「规划资料」第一行）：PACK=no-project 或 context 显示还没有 prd/_index.md
       → 告诉开发者先 init（先取得明确确认），并用 plan-feature 建需求，结束
 ② 显式启动：仅在开发者确有规划意图且当前无活动任务时运行
      node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs start plan-debug
     拒绝 / 已有活动任务 → 原话告诉开发者，结束；⛔ 绕过、⛔ 把 plan-pack 当已启动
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
       node ${CLAUDE_PLUGIN_ROOT}/scripts/facts.mjs --path <受影响文件或目录> [--path ...] → 文件归属、无主/公共升级与反向影响
       （只按本次影响范围查，⛔ 常驻全量；只读实时重建、不读业务内容、不触发执行）
       node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs owners <受影响文件...> → 要回归的模块
 ⑧ 修复断言：在该模块需求里新增一条或改写已有一条（场景按实际选），该模块状态改为「待开发」
        必须写到能在修复前的旧版本上复现问题（见下文「先红后绿」）
        只有新增 / 改写的断言进先红后绿；沿用已有断言就没有复现证明，所以默认新增，
        确需沿用时在修复方案里写明「沿用，复现未验证」
        修复改动了模块间约定（共享函数、路由、数据格式）→ 同步写进被依赖模块的需求
 ⑨ 写候选确认包（补丁写法，见「规划资料」plan-rules.md 第二节；动笔前先对照第一节的自查规则）：
        先 node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs draft plan-debug <受影响模块码...> --out <计划文件> --print
        （打出这些需求文件的当前全文，状态已改待开发；可与定位同一轮并发跑）
        → 同一条回复里：Write 补丁文件 .cc-code/.runtime/patch-debug.md（只写标题、逻辑图（修前 / 修后）、待确认、修复方案、修复断言段）
          → node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs assemble plan-debug <同样的模块码...> --patch .cc-code/.runtime/patch-debug.md --out <计划文件>
          （拼装 + 写范围表（修改对比表）与执行预估 + 自查；PLAN=ok 才往下；不通过一次列全，一次改完补丁再跑）
        ⛔ Read 草稿、⛔ 逐处 Edit、⛔ 整份重写需求文件
        保留三要素：纯业务逻辑 ASCII（修前 / 修后）、原型 ASCII（有界面改动时在模块文件 P 编号下）、修改范围和内容表（由脚本生成）
        断言是候选标准，不是检测脚本
 ⑩ 唯一一次人工确认（原生一次 ExitPlanMode；没有规划模式时用下文单条 state.mjs submit）
       只确认一次需求并授权本次范围内自动执行；无标准审批，⛔ 请开发者确认检测标准
       钩子打回 → 补齐再提交；开发者要修改 → 改补丁再 assemble，再提交
       通过后同次提交由脚本从冻结稿生成、重算并核定完整检测标准（.cc-code/.runtime/standards.md，标题 # 检测标准）；
       standards 仅内部核定中阶段，不是审批；state.mjs standards 只读重印，⛔ 修改
       核定通过才应用需求与视觉、存档 state.plan、绑定 state.taskId、生成执行参数并输出 SUBMIT=ok，自动接续 Workflow：
       检测员对照全量标准先制定正式测试与视觉方案 → 工作流内部预检通过才修复 → 独立验收
       已有 ARGS 时按输出直接派发 Workflow，不重复调用执行入口；仅缺参数时由 check-fix 运行 exec-entry，⛔ 等开发者再说“继续”
```

## 先红后绿

需求确认通过、apply 时脚本记下确认前的版本与本次新增 / 改动的断言。检测阶段先生成检测脚本并完成预检，再按修复方案修复；修完后跑 gate，检测全过就在旧版本上跑修复断言的当前脚本。修复前不再单独跑一遍复现：旧版本 RED + 新版本通过，就同时证明了「复现了问题」与「修好了」。

| 旧版本上 | 含义 | 结果 |
| --- | --- | --- |
| 失败（RED） | 脚本确实抓得住这个错误，新版本通过 = 修好了 | 正常；expected RED 不计入检测失败轮次 |
| 通过（GREEN） | 修复断言没复现问题，修了也证明不了修好 | 该模块挂起，报告交开发者定 |

检测按任务全局累计：第一次失败即第 1 轮，最多 2 次修复；第三次失败 `NEXT=stop 3/3` 立即 `HUMAN_REQUIRED`，不能另起预算。所以修复断言要写操作与期望的具体值（输入什么、点哪里、应看到「什么文案」或什么状态码），⛔ 只写「不再报错」这类旧版本也可能满足的期望。

## 转出口

| 情况 | 怎么办 |
| --- | --- |
| 其实是要新页面 / 新模块 / 新接口 | 告诉开发者这是新功能，改用 `/cc-code:plan-feature`（它会重新开始链路），本次不提交确认包 |
| 期望和已有断言矛盾 | 问开发者以哪个为准；以新期望为准就改那条断言原文 |

## 确认包

按 `templates/plan.md`：头部 `链路：plan-debug`、`执行：check-fix`；三要素保留——纯业务逻辑 ASCII（修前 / 修后两段）、原型 ASCII（有界面改动时，修后原型写在模块文件 P 编号下，这一节只放修前/修后对照示意）、修改范围和内容表（`spec.mjs summary --write` / assemble 写入的修改对比表 + 执行预估，⛔ 手写数字）；**修复方案**（问题在哪、原因、改法、影响范围、回归断言——要能在旧版本上复现）；待确认；需求明细（`prd/_index.md` + 改动的模块文件）。断言是候选标准，不是检测脚本；同次提交由脚本据此生成、重算并内部核定完整检测标准。

## 没有规划模式时

无交互模式（如 `claude -p`）等场景没有 EnterPlanMode / ExitPlanMode，也就没有批准界面和批准钩子。**只做一次需求确认，确认后运行单条命令 `state.mjs submit`，无标准审批**：

```
 确认包写进项目内的 .cc-code/.runtime/plan-debug.md（被 git 忽略、每个项目各一份，⛔ 用 /tmp 等共用路径——多个项目同时规划会互相覆盖；⛔ 写进 .cc-code/ 的其它位置）
   │  同样用 draft --print + assemble 生成（--out 就是这个文件）
   ▼
 在对话里展示三要素：原型 ASCII（纯视觉也展示改前/改后，无界面标明不适用）、纯业务逻辑 ASCII 修前 / 修后逻辑图、修复方案、修改范围和内容表（修改对比表）与执行预估、待确认
   │  提问工具不可用时，访谈也在对话里一次问全
   ▼
 一次需求确认：开发者在同一会话单独回复「确认需求」或「需求没问题」，只对应当前稿件
   │  ⛔ 没有本会话的明确确认就运行 submit；⛔ 把调用本命令、讨论或别的会话的回复当确认；⛔ 读钩子源码找别的办法
   ▼
 单条命令：node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs submit .cc-code/.runtime/plan-debug.md
   │  脚本冻结草案，同次提交生成、重算并核定完整检测标准（.cc-code/.runtime/standards.md，标题 # 检测标准）；
   │  standards 仅内部核定中阶段，不是审批；state.mjs standards 只读重印，⛔ 修改
   │  核定通过才应用、存档 state.plan、绑定 state.taskId、生成执行参数，输出 SUBMIT=ok
   ├─ 退出 1：仍在规划中时修正草稿，改稿后重新确认需求；核定中按下文 resume 续核，不再请批或重复提交
   └─ 成功：与原生确认共用上述派发规则，自动接续 Workflow，⛔ 等开发者再输入
   │  核定中中断只按共享规则运行 node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs resume：
   │  仅续核新版已授权且无漂移的任务；⛔ 续跑 3.0.0 仅冻结未授权执行的旧待批任务，
   │  该任务不能直接升级，应重新规划并按新规则授权一次
```

## ⛔

- 规划模式里⛔ 改代码、⛔ 启动应用、⛔ 直接写 `.cc-code/` 下的需求文件。
- ⛔ 把「现在能跑」当期望；期望只来自开发者原话与已有断言。
- ⛔ 把调用本命令、讨论或一次需求确认之外的任何动作当授权；⛔ 在核定通过前 apply、派 dev 或执行。
- ⛔ 读插件源码（hooks、scripts；按需运行 facts.mjs / spec.mjs 命令不算读源码）；⛔ 逐个读需求文件——资料一律从「规划资料」、`spec.mjs context` 与按需 `facts.mjs` 取；⛔ 把 facts.mjs 输出当需求原文或常驻全量。

## 规划资料（加载时只读运行，无副作用）

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack debug 1`

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack debug 2`
