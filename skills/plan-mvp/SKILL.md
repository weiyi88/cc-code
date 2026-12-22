---
name: plan-mvp
description: 新项目入口：规划模式里把想法切成模块、功能点、断言与页面原型；第一次确认只确认需求，第二次单独确认全量检测标准并执行后自动开发、检测、独立验收，在 pr 前停下交报告
allowed-tools: Read, Glob, Grep, Write, Agent, AskUserQuestion, EnterPlanMode, ExitPlanMode, Skill, Workflow, Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/*), mcp__codegraph__codegraph_explore
---

# /cc-code:plan-mvp — 新项目

> 共用规则唯一出处：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`（已在本命令末尾「规划资料」里注入，⛔ 再读）。本文件只写 plan-mvp 独有的步骤。
> **调用本命令不等于授权写入或执行**：只在开发者确有规划意图且当前无活动任务时显式启动链路；首次确认只确认需求，第二次看到全量精确标准并明确「确认检测标准并执行」后才写入并自动接续。

## 步骤

```
 ① 前置（加载时 plan-pack 只注入只读资料，不启动任务、不写状态；看末尾「规划资料」第一行）：
         PACK=no-project → 告诉开发者先运行 /cc-code:init（先取得明确确认），结束
         context 显示已有模块表且模块都已完成 → 建议改用 /cc-code:plan-feature，结束
 ② 显式启动：仅在开发者确有规划意图且当前无活动任务时运行
      node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs start plan-mvp
     拒绝 / 已有活动任务 → 原话告诉开发者，结束；⛔ 绕过、⛔ 把 plan-pack 当已启动
 ③ 进入规划模式（还没在规划模式就调用 EnterPlanMode；没有这个工具 → 见下文「没有规划模式时」）
 ④ 资料：plan-pack 已注入只读资料——chain.md、frontend.md、assertions.md、确认包模板 plan.md、
        prd-index.md、prd-module.md、design.md 模板全文，spec.mjs context 的概览，项目文件清单与 .gitignore
        ⛔ 再读这些文件、再跑 context、ls 或读 status.md / check-lib；⛔ 读插件源码（hooks/、scripts/）
        第一轮回复就开始写（有要问的先问）
 ⑤ 推断：端与形态、技术栈、组件库、三旋钮（frontend.md），写进「待确认」
 ⑥ 访谈：只问推断不了、只有开发者知道的；一次问全（最多 4 题，附推荐答案）
 ⑦ 切分（见下表）；保留逻辑 ASCII、原型 ASCII、范围表三要素
 ⑧ 写候选确认包到规划模式指定的计划文件：动笔前先对照「规划资料」plan-rules.md 第一节的自查规则，一次写完整份（脚本生成区那行原样保留）
        → 同一条回复里先 Write，紧接着跑 node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs summary <计划文件> --write
          脚本把范围表（修改对比表）+ 执行预估写进计划并自查：PLAN=ok 即可提交；SUMMARY=fail / PLAN=fail 会一次列全，一次改完再跑
          design.md 的对比度在写的时候就选达标的颜色（≥4.5:1），⛔ 写完再调色多跑一轮
        确认包里的断言是候选标准，不是检测脚本；范围表完整列出改动与影响范围
 ⑨ 第一次提交（ExitPlanMode；没有规划模式时用 state.mjs submit 第一步，见下文）
       只确认需求：本次批准只冻结草案，不授权写入与执行；⛔ 把第一次批准当最终授权
       钩子打回 → 按原因补齐再提交；开发者要修改 → 改完只说明改了哪里，再提交
       通过后输出 STANDARDS=ready 与可直接提交的完整第二份正文（含脚本提取的全量精确标准明细）；
       正文若丢失，运行 node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs standards 重印；⛔ 自行删改、抽样或重写
 ⑩ 第二次确认（必须单独一步）：
       单独、完整展示脚本提取的全量精确标准明细（全量标准，⛔ 只给摘要或子集），请开发者明确确认「确认检测标准并执行」
       开发者同意需求 ≠ 同意检测标准；没有第二次明确确认，⛔ apply、⛔ 执行
       把第二份正文原样交给 ExitPlanMode（若已离开规划模式，先 EnterPlanMode）；钩子打回 → 按原因处理后再提交
 ⑪ 第二次确认通过后钩子才 apply、沿用规划开始时分配的 state.taskId 并存档 state.plan 并进入执行中；随后自动接续：
       生成检测脚本（全量标准）→ spec.mjs preflight → 开发 → spec.mjs gate-start → 独立验收
       按钩子输出的下一步进入对应执行入口 agent-mvp（由执行 skill 显式运行 exec-entry）；⛔ 等开发者再说“继续”
```

## 切分

| 产物 | 要求 |
| --- | --- |
| 模块表 | 第一个模块是「公共」（模块码 COM）：脚手架、依赖、全局布局、路由注册、主题生成、检测依赖；业务模块按业务边界切，能独立开发、互相依赖少；写入路径互不重叠 |
| 写入路径 | 有页面（P 小节）的前端模块必须含本模块自己的样式文件（如 `public/td.css`、`src/<模块>/styles/`），「公共」只放令牌与基础样式——实测样式文件归「公共」时业务模块只能写内联样式；项目要改 `.gitignore` 时放进「公共」（init 已补 `node_modules/`） |
| 模块间约定 | 写进「公共」模块需求（被多个模块用的）或被依赖模块需求：共享函数（名称、入参、返回）、路由约定、数据格式、登录态怎么取；有前端时 design.md 的**全部**令牌（色彩、字号、行高、间距、圆角、阴影）都由「公共」的主题文件定义成变量，变量名逐个写进「公共」需求——业务模块只能引用、改不了公共文件，漏一个就会在开发时卡成疑问。所有模块同时开工，依赖方只照这份约定写 |
| 功能点与断言 | 每个模块按 chain.md 第五章的格式写；逐模块过一遍五类场景与 assertions.md（文案用「」、写明错误码与状态码；隔离状态前置写「全新实例」） |
| 「公共」模块的断言 | 至少：应用能启动并打开首页；不存在的地址显示 404；主要页面无控制台报错 |
| 页面 | 每个页面一个 P 编号：路由、ASCII 原型、元素与 testid |
| 接口 | 每个模块的接口表：方法 / 路径 / 用途 / 关键入参 / 关键出参 |
| design.md | 有前端就写完整数值表（模板 design.md），按三旋钮与 frontend.md 第五节去 AI 味清单定值 |
| 项目命令 | `_index.md` 第七章：安装 / 构建 / 启动 / 地址 / 检测依赖，必须是技术栈对应的真实命令 |
| 全部模块状态 | 待开发 |

## 确认包

按 `templates/plan.md`：头部 `链路：plan-mvp`、`执行：agent-mvp`、`前端改动：有/无`；三要素保留——逻辑 ASCII（产品主流程 + 模块依赖图）、原型 ASCII（页面原型写在模块文件 P 编号下，这一节可省略或只放流程级示意）、范围表（脚本生成的修改对比表 + 执行预估，⛔ 手写数字）；待确认、需求明细（`prd/_index.md`、每个模块文件、有前端时的 `design.md`）。断言是候选标准，不是检测脚本；全部断言在第二次确认时作为全量精确标准展示。

## 没有规划模式时

无交互模式（如 `claude -p`）等场景没有 EnterPlanMode / ExitPlanMode，也就没有批准界面和批准钩子。**两次 `state.mjs submit` 必须严格对应两次人工确认，⛔ 默认自动批准**：

```
 确认包写进项目内的 .cc-code/.runtime/plan-mvp.md（被 git 忽略、每个项目各一份，⛔ 用 /tmp 等共用路径——多个项目同时规划会互相覆盖；⛔ 写进 .cc-code/ 的其它位置）
   │  同一条回复里 Write 后紧接着跑 spec.mjs summary <文件> --write（写入并自查）
   ▼
 在对话里展示三要素：原型 ASCII（纯视觉也展示改前/改后，无界面标明不适用）、纯业务 ASCII 逻辑图、修改范围和内容表（修改对比表）与执行预估、待确认
   │  提问工具不可用时，访谈也在对话里一次问全
   ▼
 第一次人工确认：开发者在同一会话单独回复「确认需求」或「需求没问题」，只对应当前稿件
   │  ⛔ 没有明确确认就运行 submit；⛔ 把调用本命令或讨论当确认；⛔ 读钩子源码找别的办法
   ▼
 第一步：node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs submit <计划文件>
   │  只冻结需求草案 → 阶段 standards；返回 STANDARDS=ready 与可直接提交的完整第二份正文
   ├─ 退出 1：按原因修正需求，再走第一次确认与第一步 submit
   └─ 成功：把第二份正文原样保存到 .cc-code/.runtime/plan-mvp-standards.md（丢失可用 state.mjs standards 重印；⛔ 改写）
   ▼
 第二次单独展示：在对话里完整展示全量精确标准明细，请开发者明确回复「确认检测标准并执行」
   │  第一次同意需求 ≠ 第二次同意标准；开发者只说“批准”而没看到/确认标准时，⛔ 自动当成第二次确认
   │  ⛔ 默认自动批准；⛔ 没有第二次明确确认就运行第二步 submit
   ▼
 第二步：node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs submit <.cc-code/.runtime/plan-mvp-standards.md>
   │  检查通过才写入需求与视觉、存档 state.plan、绑定原 state.taskId、推进阶段，并输出下一步
   ├─ 退出 1：说明没通过，⛔ apply；按原因处理后重新获得第二次明确确认再提交
   └─ 成功：自动接续，按输出进入 agent-mvp（由执行 skill 显式运行 exec-entry；⛔ 等开发者再输入）
```

## ⛔

- 规划模式里⛔ 写业务代码、⛔ 直接写 `.cc-code/` 下的需求文件（只写计划文件，第二次确认后由脚本写入）。
- ⛔ 把第一次需求确认当最终授权；⛔ 第一次确认后 apply、派 dev 或执行。
- ⛔ 发问卷式提问；⛔ 问能推断的事。
- ⛔ 读插件源码（hooks、scripts）；⛔ 逐个读需求文件——资料一律从「规划资料」与 `spec.mjs context` 取。

## 规划资料（加载时只读运行，无副作用）

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack mvp 1`

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack mvp 2`
