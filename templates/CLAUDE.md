# CLAUDE.md — cc-code 项目入口

> 本项目由 cc-code 管理。本文件由 `/cc-code:init` 生成，⛔ 不手改；项目的需求与命令写在 `.cc-code/prd/`。

<!-- CONSTITUTION:BEGIN -->
<!-- CONSTITUTION:END -->

## 会话开始

1. 进行中的链路由 cc-code 钩子自动注入（阶段与下一步），照着做，⛔ 不凭记忆推进。
2. 需要了解进度时读 `.cc-code/status.md`（状态脚本生成）；当前任务的 `state.taskId` 标识单次任务，`state.plan` 是确认包存档路径。
3. 需要了解需求时先读 `.cc-code/prd/_index.md`，再只读当前模块的 `.cc-code/prd/<模块码>-<名称>.md`。
4. 15 个入口模型与用户都可以选择；**调用任何 skill 不等于授权**，尤其是 `init`、`pr`、`deploy`、`just-do-it`；写文件、开分支、推送、建合并请求、发布、回滚都须开发者明确确认。

## 三条规划主线

```
 plan-mvp      新项目
 plan-feature  加功能 / 改功能 / 改风格
 plan-debug    修错误

 有规划意图且无活动任务 → 显式 state.mjs start plan-xxx → 规划模式（只读）
   │  写确认包（候选需求与候选标准，含逻辑 ASCII / 原型 ASCII / 范围表三要素）
   ▼
 第一次确认（仅需求）→ 阶段 standards，返回 STANDARDS=ready 与完整第二份正文
   │  单独展示脚本提取的全量精确标准明细 → 开发者明确「确认检测标准并执行」
   ▼
 第二次确认（标准并执行）→ 写入需求并自动接续：
   先生成检测脚本 → spec.mjs preflight → 开发 → spec.mjs gate-start → 独立验收
   │  执行阶段由 agent-mvp / agent-feature / agent-uiux / check-fix 触发，入口显式调用 exec-entry
   ▼
 自动开发、检测、修复 → 在 pr 前停下交报告
```

- 全量标准：脚本提取并展示全部断言标准；生成脚本、开发与独立验收都以全量标准为准。
- 先测后写：脚本生成后必须 `node <插件根>/scripts/spec.mjs preflight`；`PREFLIGHT=fail` 时不派任何业务开发，保守终止交人（`HUMAN_REQUIRED`）；`PREFLIGHT=ok` 才能开发。
- 检测按任务全局累计：首次失败即第 1 轮，至多 2 次修复；第 3 次失败 `NEXT=stop 3/3` 立即 `HUMAN_REQUIRED`，不能另起预算；先红后绿预期失败（expected RED）除外。
- 角色独立：dev 只写业务代码，检测员只按标准写脚本/判定/独立验收，runner 只跑命令；⛔ dev 自证通过。
- 检测脚本默认串行；只有脚本显式声明隔离后，才可按 profile 的 `check.parallelism` 并行。
- 小改动（`just-do-it`）不绕过链路：转 `plan-feature` 或 `plan-debug`，同样经过两次确认、先测后写、检测与独立验收。

## 文件

| 文件 | 内容 | 谁写 |
| :--- | :--- | :--- |
| `.cc-code/prd/_index.md` | 需求摘要、端与形态、模块表、全局规则、不做什么、关键决策、项目命令 | 只经确认包写入 |
| `.cc-code/prd/<模块码>-<名称>.md` | 功能点、断言、页面原型、接口清单、规则与边界 | 只经确认包写入 |
| `.cc-code/design.md` | 视觉数值（有前端才有） | 只经确认包写入 |
| `.cc-code/status.md` | 链路进度 | 状态脚本 |
| `.cc-code/test/check/<模块码>/` | 检测脚本与 `covers.list` | 检测员；`covers.list` 只经脚本登记 |
| `.cc-code/plans/` | 已确认的确认包存档（`state.plan`） | 脚本 |

## 规则

- 需求文件、视觉数值只在第一次确认需求、第二次确认「确认检测标准并执行」后由脚本写入；⛔ 在链路之外直接改。模块表的状态列只由脚本改。
- 第一阶段（第一次确认后、第二次确认前）只允许重印和展示全量精确标准，⛔ 改业务代码、⛔ 执行；第二次确认前不 apply。
- 没有规划模式时，`state.mjs submit <文件>` 是已获人工确认后的两步回退：第一次只对应确认需求，第二次才对应确认标准并执行；⛔ 默认自动批准。
- 接口、数据表、目录结构以代码为准，⛔ 另写文档描述代码。
- 生成的主题文件⛔ 手改；改视觉走 plan-feature。
- 对开发者说人话：逻辑用 ASCII 图，数据用表格，不贴代码。
