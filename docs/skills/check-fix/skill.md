---
name: check-fix
description: plan-debug 批准后自动运行（也可在「检测中」阶段手动运行续跑）：调一次执行工作流，补检测脚本（plan-debug 同时按修复方案修），再由工作流用 gate 完成安装、登记与核对脚本、空环境反证、零注释、构建启动、检测、先红后绿，不通过就按 gate 给出的下一步修复（轮数上限取 profile），收尾后在 pr 前停下交最终报告
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:check-fix — 检测与修复

> 共用规则：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`。下文 `$P` = `${CLAUDE_PLUGIN_ROOT}`，`<名称>` = `check-fix`，命令在项目根运行。
> 生效配置（本次加载时读取 profile；运行中轮数、次数、下一步一律以 gate 输出的 NEXT 为准，由工作流执行）：
!`node ${CLAUDE_PLUGIN_ROOT}/scripts/profile.mjs inject check-fix`

> **尺子不动**：⛔ 改断言、⛔ 放宽检测脚本让结果变绿；结果只认脚本输出。
> **省轮数**：主会话每一轮都要带上全部上下文；入口两条命令串在一次 Bash 里；⛔ 把 gate 已经做的事（安装、登记、核对、找端口、启动、重跑、先红后绿、停应用）拆开逐条运行，⛔ 主会话自己跑 gate、读检测脚本或需求原文。

## 流程

共用执行步骤（已在加载时注入，⛔ 再去读文件）：

!`cat "${CLAUDE_PLUGIN_ROOT}/references/execute.md"`

check-fix 的入口（加载时已运行）是 `state.mjs require checking` + `spec.mjs exec-args --scripts-only`，mode 由入口给出：链路是 plan-debug → `debug`（工作流同时补脚本、按确认包存档里的「修复方案」修），否则 → `check`（只补缺的脚本，再检测；中断后续跑也走这里）。

## 工作流里的 gate 结果（参考，由脚本处理）

gate 是 `bash $P/scripts/check-scope.sh gate --stage prepare|run`，工作流按它的结果行分支：

| 结果行 | 工作流怎么做 |
| --- | --- |
| `GATE=pass <n>/<n>` | 收尾「全部通过」 |
| `GATE=scripts`（SYNTAX / WEAK / MISSING / VACUOUS） | `NEXT=rewrite` → 检测员重写脚本；`NEXT=exclude` → 排除这些模块继续，最终算失败 |
| `GATE=comments <n>` | 按归属交 dev 或检测员删注释（只有 1 次机会，之后记警告） |
| `GATE=fail <失败数>/<总数>` | `NEXT=fix` → 判定后修；`NEXT=diagnose` → 先诊断再修；`NEXT=stop` → 收尾「有失败」 |
| `GATE=green <n>` | 检测员诊断：脚本太松 → 收紧重写一次；旧版本已具备 → 列进报告；plan-debug 的修复断言 GREEN → 模块挂起 |
| install-failed / build-failed / app-down | dev 按日志修，计入修复轮数 |
| port-busy / profile-bad / lint-failed | 直接收尾「有失败」，原因进报告 |

- VACUOUS：应用不在、新实例也起不来时脚本仍通过 = 永远通过，必须重写成真的请求被测应用。
- 结果写在 `.cc-code/.runtime/gate.json`，收尾写 `.cc-code/.runtime/report.json`；最终报告只取 report.json。
- 报告必含一行「先红后绿：RED n / GREEN n / 跳过」。

## 入口结果（加载时运行）

!`node ${CLAUDE_PLUGIN_ROOT}/scripts/spec.mjs exec-entry check-fix`
