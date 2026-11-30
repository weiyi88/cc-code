---
name: plan-mvp
description: 新项目入口：在规划模式里把想法切成模块、功能点、断言与页面原型，交给开发者确认；批准后自动开发、检测、修复，在 pr 前停下交报告
allowed-tools: Read, Glob, Grep, Write, Agent, AskUserQuestion, EnterPlanMode, ExitPlanMode, Skill, Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/*), mcp__codegraph__codegraph_explore
disable-model-invocation: true
---

# /cc-code:plan-mvp — 新项目

> 共用规则唯一出处：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`（先读它）。本文件只写 plan-mvp 独有的步骤。
> 运行本命令即同意：批准后 agent-mvp 与 check-fix 会自动运行，并使用 Workflow 与多个子 agent 并发开发与检测。

> 生效配置（加载时读取 profile，改了下次运行就生效）：
!`node ${CLAUDE_PLUGIN_ROOT}/scripts/profile.mjs inject plan`

## 步骤

```
 ① 前置：有 .cc-code/ 吗？没有 → 告诉开发者先运行 /cc-code:init，结束
         已有模块表且模块都已完成 → 建议改用 /cc-code:plan-feature，结束
 ② node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs start plan-mvp
         被拒绝（上一条链路未结束）→ 原话告诉开发者，结束
 ③ 进入规划模式（还没在规划模式就调用 EnterPlanMode；没有这个工具 → 见下文「没有规划模式时」）
 ④ 资料：先跑一次 node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs context
        → 概览（已有模块表、项目命令）与确认包模板路径（末尾一行），模板路径以它为准
        再读写作要用的：chain.md、references/frontend.md、references/assertions.md、
        templates/prd-index.md、prd-module.md、design.md（都在插件根目录下）
        ⛔ 读插件源码（hooks/、scripts/）：要用的命令与输出本文件都写了
 ⑤ 推断：端与形态、技术栈、组件库、三旋钮（frontend.md），写进「待确认」
 ⑥ 访谈：只问推断不了、只有开发者知道的；一次问全（最多 4 题，附推荐答案）
 ⑦ 切分（见下表）
 ⑧ 写确认包到规划模式指定的计划文件：先写需求明细
        → node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs summary <计划文件>，输出（修改对比表 + 执行预估）原样贴入
        → 能运行就先 spec.mjs check-plan 自查
 ⑨ 提交（ExitPlanMode；没有规划模式时改用 state.mjs submit，见下文）
       钩子打回 → 按原因补齐再提交
       开发者要修改 → 改完只说明改了哪里，再提交
 ⑩ 批准后钩子写入需求、阶段变为执行中，并提示下一步
       → 立即调用 Skill：cc-code:agent-mvp（不等开发者再输入）
```

## 切分

| 产物 | 要求 |
| --- | --- |
| 模块表 | 第一个模块是「公共」（模块码 COM）：脚手架、依赖、全局布局、路由注册、主题生成、检测依赖；业务模块按业务边界切，能独立开发、互相依赖少；写入路径互不重叠 |
| 写入路径 | 有页面（P 小节）的前端模块必须含本模块自己的样式文件（如 `public/td.css`、`src/<模块>/styles/`），「公共」只放令牌与基础样式——实测样式文件归「公共」时业务模块只能写内联样式；项目要改 `.gitignore` 时放进「公共」（init 已补 `node_modules/`） |
| 模块间约定 | 写进「公共」模块需求（被多个模块用的）或被依赖模块需求：共享函数（名称、入参、返回）、路由约定、数据格式、登录态怎么取。所有模块同时开工，依赖方只照这份约定写 |
| 功能点与断言 | 每个模块按 chain.md 第四章的格式写；逐模块过一遍五类场景与 assertions.md（文案用「」、写明错误码与状态码；隔离状态前置写「全新实例」） |
| 「公共」模块的断言 | 至少：应用能启动并打开首页；不存在的地址显示 404；主要页面无控制台报错 |
| 页面 | 每个页面一个 P 编号：路由、ASCII 原型、元素与 testid |
| 接口 | 每个模块的接口表：方法 / 路径 / 用途 / 关键入参 / 关键出参 |
| design.md | 有前端就写完整数值表（模板 design.md），按三旋钮与 frontend.md 第五节去 AI 味清单定值 |
| 项目命令 | `_index.md` 第七章：安装 / 构建 / 启动 / 地址 / 检测依赖，必须是技术栈对应的真实命令 |
| 全部模块状态 | 待开发 |

## 确认包

按 `templates/plan.md`：头部 `链路：plan-mvp`、`执行：agent-mvp`、`前端改动：有/无`；逻辑图（产品主流程 + 模块依赖图）、原型图（页面原型只写在模块文件的 P 编号下，这一节省略或只放流程级示意）、修改对比表与执行预估（`spec.mjs summary` 生成后原样贴入，⛔ 手写数字）、待确认、需求明细（`prd/_index.md`、每个模块文件、有前端时的 `design.md`）。

## 没有规划模式时

无交互模式（如 `claude -p`）等场景没有 EnterPlanMode / ExitPlanMode，也就没有批准界面和批准钩子。改为：

```
 确认包写进一个临时文件（如 /tmp/cc-plan-mvp.md；⛔ 写进 .cc-code/）
   │  同样先跑 spec.mjs summary 贴入、spec.mjs check-plan 自查
   ▼
 在对话里把要点交给开发者：逻辑图、修改对比表与执行预估、待确认
   │  提问工具不可用时，访谈也在对话里一次问全
   ▼
 开发者明确批准（如「批准」「可以，开始」）
   │  ⛔ 没有明确批准就提交；⛔ 去读钩子源码找别的办法
   ▼
 node ${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs submit <文件>
   │  与批准钩子做的事完全相同：检查 → 写入需求与存档 → 记下批准前版本 → 推进阶段 → 输出下一步
   ├─ 退出 1：输出不通过的原因，什么都没改 → 按原因改确认包，再 submit
   └─ 通过：按输出的下一步，立即调用 Skill：cc-code:agent-mvp
```

## ⛔

- 规划模式里⛔ 写业务代码、⛔ 直接写 `.cc-code/` 下的需求文件（只写计划文件，批准后由脚本写入）。
- ⛔ 发问卷式提问；⛔ 问能推断的事。
- ⛔ 读插件源码（hooks、scripts）；⛔ 逐个读需求文件——资料一律从 `spec.mjs context` 取。
