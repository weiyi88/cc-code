---
name: check-fix
description: plan-debug 一次需求确认并核定后或「检测中」阶段由主会话显式调用的执行入口：按全量标准生成检测脚本并工作流内部预检，按修复方案修复，再由 gate 与独立检测员完成安装、核对、空环境反证、零注释、构建启动、检测与先红后绿，失败按全局三轮修复，第 3 次停止交人，收尾后在 pr 前停下交最终报告
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:check-fix — 检测与修复

> 共用规则：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`；先 Read `${CLAUDE_PLUGIN_ROOT}/references/execute.md` 的共用执行步骤。下文 `$P` = `${CLAUDE_PLUGIN_ROOT}`，`<名称>` = `check-fix`，命令在项目根运行。
> **调用不视为授权**：只在一次需求确认并授权范围内自动执行、内部核定通过（`SUBMIT=ok`）后的自动接续，或状态明确处于「检测中」且需要续跑时运行；⛔ 把调用当成改代码、执行或放宽标准的授权。
> **尺子不动**：⛔ 改断言、⛔ 放宽检测脚本让结果变绿；结果只认脚本输出。角色独立：dev 只写业务代码，检测员只写脚本/判定/独立验收，runner 只跑命令。
> **省轮数**：主会话每一轮都要带上全部上下文；⛔ 把 gate 已经做的事（安装、登记、核对、找端口、启动、重跑、先红后绿、停应用）拆开逐条运行，⛔ 主会话自己跑 gate、读检测脚本或需求原文。

## 流程

1. **显式入口**（不在加载时运行；入口负责要求处于检测阶段并给出本次 mode）：

   ```
   node $P/scripts/spec.mjs exec-entry check-fix
   ```

   链路是 plan-debug → `debug`（工作流按确认包存档里的「修复方案」修），否则 → `check`（只补缺的脚本，再检测；中断续跑也走这里）。

2. **全量标准、先测后写**：检测员对照全量标准先制定正式测试与视觉方案，再生成全部检测脚本，随后运行工作流内部预检 `node $P/scripts/spec.mjs preflight`；`PREFLIGHT=fail` 时不派任何业务开发，保守终止交人（`HUMAN_REQUIRED`）；`PREFLIGHT=ok` 才能开发/修复。
3. **开发后**：运行 `node $P/scripts/spec.mjs gate-start` 并由独立检测员验收；按入口与 `references/execute.md` 自动接续，⛔ 等开发者再说“继续”。
4. **检测轮次按任务全局累计**：首次失败即第 1 轮，至多 2 次修复；第 3 次失败 gate 输出 `NEXT=stop 3/3`，立即 `HUMAN_REQUIRED`，不能另起预算；先红后绿预期失败（expected RED）除外。
5. 检测脚本默认串行；只有脚本显式声明隔离后，才可按 profile 的 `check.parallelism` 并行。

## 工作流里的 gate 结果（参考，由脚本处理）

gate 是 `bash $P/scripts/check-scope.sh gate --stage prepare|run`，工作流按它的结果行分支：

| 结果行 | 工作流怎么做 |
| --- | --- |
| `GATE=pass <n>/<n>` | 收尾「全部通过」 |
| `GATE=scripts`（SYNTAX / WEAK / MISSING / VACUOUS） | `NEXT=rewrite` → 检测员重写脚本，保留全部模块；`NEXT=stop` → 交人 |
| `GATE=comments <n>` | 按归属交 dev 或检测员删注释，消耗同一任务预算，不转警告 |
| `GATE=unverified` | 未完成真实验证，不算通过；列出原因交人 |
| `GATE=fail <失败数>/<总数>` | `NEXT=fix` → 判定后修；`NEXT=diagnose` → 先诊断再修；`NEXT=stop 3/3` → 立即 `HUMAN_REQUIRED`，收尾「有失败」 |
| `GATE=green <n>` | 检测员诊断：脚本太松 → 收紧重写一次；旧版本已具备 → 列进报告并交人核对，不能判通过；plan-debug 的修复断言 GREEN → 模块挂起 |
| install-failed / build-failed / app-down | dev 按日志修，计入全局修复轮数 |
| port-busy / profile-bad / lint-failed | 直接收尾「有失败」，原因进报告 |

- VACUOUS：应用不在、新实例也起不来时脚本仍通过 = 永远通过，必须重写成真的请求被测应用。
- 结果写在 `.cc-code/.runtime/gate.json`，收尾写 `.cc-code/.runtime/report.json`；最终报告只取 report.json。
- 报告必含终态、`state.taskId` 与 `state.plan`、是否 `HUMAN_REQUIRED`、以及一行「先红后绿：RED n / GREEN n / 跳过」。
