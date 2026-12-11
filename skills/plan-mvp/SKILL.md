---
name: plan-mvp
description: 新项目入口：在规划模式里把想法切成模块、功能点、断言与页面原型，交给开发者确认；批准后自动开发、检测、修复，在 pr 前停下交报告
allowed-tools: Read, Glob, Grep, Write, Agent, AskUserQuestion, EnterPlanMode, ExitPlanMode, Skill, Workflow, Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/*), mcp__codegraph__codegraph_explore
disable-model-invocation: true
---

# /cc-code:plan-mvp — 新项目

> 共用规则唯一出处：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`（已在本命令末尾「规划资料」里注入，⛔ 再读）。本文件只写 plan-mvp 独有的步骤。
> 运行本命令即同意：批准后 agent-mvp 会自动运行，调一次执行工作流，由它用多个子 agent 并发开发、检测、修复与收尾。

> 生效配置（加载时读取 profile，改了下次运行就生效）：
!`node ${CLAUDE_PLUGIN_ROOT}/scripts/profile.mjs inject plan`

## 步骤

```
 ① 前置（加载时已运行 plan-pack，看末尾「规划资料」第一行）：
         PACK=no-project → 告诉开发者先运行 /cc-code:init，结束
         PACK=refused（上一条链路未结束）→ 原话告诉开发者，结束
         context 显示已有模块表且模块都已完成 → 建议改用 /cc-code:plan-feature，结束
 ② PACK=ok 即已运行 state.mjs start plan-mvp，⛔ 再运行
 ③ 进入规划模式（还没在规划模式就调用 EnterPlanMode；没有这个工具 → 见下文「没有规划模式时」）
 ④ 资料：已全部在「规划资料」里——chain.md、frontend.md、assertions.md、确认包模板 plan.md、
        prd-index.md、prd-module.md、design.md 模板全文，spec.mjs context 的概览，项目文件清单与 .gitignore
        ⛔ 再读这些文件、再跑 context、ls 或读 status.md / check-lib；⛔ 读插件源码（hooks/、scripts/）：要用的命令与输出本文件都写了
        第一轮回复就开始写（有要问的先问）
 ⑤ 推断：端与形态、技术栈、组件库、三旋钮（frontend.md），写进「待确认」
 ⑥ 访谈：只问推断不了、只有开发者知道的；一次问全（最多 4 题，附推荐答案）
 ⑦ 切分（见下表）
 ⑧ 写确认包到规划模式指定的计划文件：动笔前先对照「规划资料」plan-rules.md 第一节的自查规则，一次写完整份（脚本生成区那行原样保留）
        → 同一条回复里先 Write，紧接着跑 node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs summary <计划文件> --write
          脚本把修改对比表 + 执行预估写进计划并自查：PLAN=ok 即可提交；SUMMARY=fail / PLAN=fail 会一次列全，一次改完再跑
          design.md 的对比度在写的时候就选达标的颜色（≥4.5:1），⛔ 写完再调色多跑一轮
 ⑨ 提交（ExitPlanMode；没有规划模式时改用 state.mjs submit，见下文）
       钩子打回 → 按原因补齐再提交
       开发者要修改 → 改完只说明改了哪里，再提交
 ⑩ 批准后钩子写入需求、阶段变为执行中，并提示下一步
       → 按输出的下一步：本轮立即调用 Workflow（参数已在输出的 ARGS 里，⛔ 再调用 Skill：cc-code:agent-mvp；输出没有 ARGS 时才调用该 Skill）（不等开发者再输入）
```

## 切分

| 产物 | 要求 |
| --- | --- |
| 模块表 | 第一个模块是「公共」（模块码 COM）：脚手架、依赖、全局布局、路由注册、主题生成、检测依赖；业务模块按业务边界切，能独立开发、互相依赖少；写入路径互不重叠 |
| 写入路径 | 有页面（P 小节）的前端模块必须含本模块自己的样式文件（如 `public/td.css`、`src/<模块>/styles/`），「公共」只放令牌与基础样式——实测样式文件归「公共」时业务模块只能写内联样式；项目要改 `.gitignore` 时放进「公共」（init 已补 `node_modules/`） |
| 模块间约定 | 写进「公共」模块需求（被多个模块用的）或被依赖模块需求：共享函数（名称、入参、返回）、路由约定、数据格式、登录态怎么取；有前端时 design.md 的**全部**令牌（色彩、字号、行高、间距、圆角、阴影）都由「公共」的主题文件定义成变量，变量名逐个写进「公共」需求——业务模块只能引用、改不了公共文件，漏一个就会在开发时卡成疑问。所有模块同时开工，依赖方只照这份约定写 |
| 功能点与断言 | 每个模块按 chain.md 第四章的格式写；逐模块过一遍五类场景与 assertions.md（文案用「」、写明错误码与状态码；隔离状态前置写「全新实例」） |
| 「公共」模块的断言 | 至少：应用能启动并打开首页；不存在的地址显示 404；主要页面无控制台报错 |
| 页面 | 每个页面一个 P 编号：路由、ASCII 原型、元素与 testid |
| 接口 | 每个模块的接口表：方法 / 路径 / 用途 / 关键入参 / 关键出参 |
| design.md | 有前端就写完整数值表（模板 design.md），按三旋钮与 frontend.md 第五节去 AI 味清单定值 |
| 项目命令 | `_index.md` 第七章：安装 / 构建 / 启动 / 地址 / 检测依赖，必须是技术栈对应的真实命令 |
| 全部模块状态 | 待开发 |

## 确认包

按 `templates/plan.md`：头部 `链路：plan-mvp`、`执行：agent-mvp`、`前端改动：有/无`；逻辑图（产品主流程 + 模块依赖图）、原型图（页面原型只写在模块文件的 P 编号下，这一节省略或只放流程级示意）、修改对比表与执行预估（`spec.mjs summary --write` 写入，⛔ 手写数字）、待确认、需求明细（`prd/_index.md`、每个模块文件、有前端时的 `design.md`）。

## 没有规划模式时

无交互模式（如 `claude -p`）等场景没有 EnterPlanMode / ExitPlanMode，也就没有批准界面和批准钩子。改为：

```
 确认包写进项目内的 .cc-code/.runtime/plan-mvp.md（被 git 忽略、每个项目各一份，⛔ 用 /tmp 等共用路径——多个项目同时规划会互相覆盖；⛔ 写进 .cc-code/ 的其它位置）
   │  同一条回复里 Write 后紧接着跑 spec.mjs summary <文件> --write（写入并自查）
   ▼
 在对话里把要点交给开发者：逻辑图、修改对比表与执行预估、待确认
   │  提问工具不可用时，访谈也在对话里一次问全
   ▼
 开发者明确批准（如「批准」「可以，开始」）
   │  ⛔ 没有明确批准就提交；⛔ 去读钩子源码找别的办法；批准后直接 submit，⛔ 先重新核对文件
   ▼
 node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs submit <文件>
   │  与批准钩子做的事完全相同：检查 → 写入需求与存档 → 记下批准前版本 → 推进阶段 → 输出下一步
   ├─ 退出 1：输出不通过的原因，什么都没改 → 按原因改确认包，再 submit
   └─ 通过：按输出的下一步：本轮立即调用 Workflow（参数已在输出的 ARGS 里，⛔ 再调用 Skill：cc-code:agent-mvp；输出没有 ARGS 时才调用该 Skill）
```

## ⛔

- 规划模式里⛔ 写业务代码、⛔ 直接写 `.cc-code/` 下的需求文件（只写计划文件，批准后由脚本写入）。
- ⛔ 发问卷式提问；⛔ 问能推断的事。
- ⛔ 读插件源码（hooks、scripts）；⛔ 逐个读需求文件——资料一律从「规划资料」与 `spec.mjs context` 取。

## 规划资料（加载时运行）

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack mvp 1`

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs plan-pack mvp 2`
