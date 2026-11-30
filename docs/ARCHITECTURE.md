# cc-code 2.0 架构说明

## 一、设计判断

| 判断 | 结论 | 依据 |
| --- | --- | --- |
| 多角色接力（pm / uiux / architect）是否合理 | 不合理，删除 | 需求、页面、技术方案高度牵连；拆成多个只看切片的 agent，每次交接都丢「为什么」，问题还要经主控转述。规划改由主会话一个脑子完成 |
| 什么时候拆 agent | 只在需要独立或能并行时拆 | 检测员必须独立（写标准的人不判结果）；模块开发、检测脚本彼此独立可并行 |
| 有了代码索引还要不要落盘 | 只落代码说不出的 | 接口实现、数据表、目录结构以代码为准；需求与断言（尺子）、原型、决策、进度代码里没有 |
| 规划用不用规划模式 | 用 | 只读保护（访谈中不会提前写代码）+ 原生批准界面 + 批准前可直接编辑计划 |
| 链路靠什么串起来 | 状态脚本 + 钩子 | 长访谈、上下文压缩、后台工作流完成后，模型都可能忘了下一步；阶段写在文件里，钩子负责注入与拦截 |
| 执行用 Workflow 还是 Agent Teams | Workflow | 官方文档：Agent Teams 实验性、不适合依赖多的任务、不能续跑；Workflow 流程固定、返回值有格式校验、可在同一会话内续跑 |
| 并发开发用不用独立 git 工作树 | 不用 | 同一工作区 + 每模块写入路径边界更快；越界冲突频繁时再升级 |

## 二、文件地图（插件）

```
 .claude-plugin/        plugin.json · marketplace.json
 CLAUDE.md              宪法唯一源（init 注入生成项目）
 agents/                dev.md · checker.md
 hooks/                 hooks.json · chain.mjs（五个事件，零 LLM）
 references/            chain.md（主会话共用规则）· execute.md（agent-* 共用步骤）
                        assertions.md（写断言检查清单）· frontend.md（前端默认值）
                        build.workflow.js（开发 + 写检测脚本）· fix.workflow.js（判定 + 修复 / 诊断）
 scripts/               init.sh · state.mjs · spec.mjs · check-scope.sh · version.sh
                        inject-constitution.mjs · admin-base.sh
 skills/                init · plan-mvp · plan-feature · plan-debug
                        agent-mvp · agent-feature · agent-uiux · check-fix
                        pr · deploy · version · just-do-it · login_auto · project_resume · short
 templates/             CLAUDE.md · prd-index.md · prd-module.md · design.md · plan.md · run.sh
 tests/                 脚本与钩子的测试（tests/run-all.sh）
```

## 三、状态机

```
          start                 批准（钩子）              agent-* 结束
 空闲 ───────────► 规划中 ─────────────────► 执行中 ─────────────────► 检测中
  ▲                  │                         │                         │
  │                  │ plan-debug 批准          │ 整体失败                 ├─► 待 pr
  │                  └────────────────────────────────────────────────►│
  │                                            └──────────► 待处理 ◄─────┘
  └──────────────── reset（开发者明确放弃时）
```

| 钩子事件 | 行为 |
| --- | --- |
| 会话开始（含恢复、压缩后） | 有进行中的链路就注入一行阶段与下一步 |
| 每次发消息 | 规划中 / 执行中 / 检测中时注入一行阶段与下一步 |
| 提交确认包前 | 规划中时运行 `spec.mjs check-plan`，不通过就拒绝提交并给出原因 |
| 批准后 | 运行 `spec.mjs apply-plan` 写入需求与存档，`state.mjs approve` 推进阶段，注入「立即调用 agent-* / check-fix」 |
| 准备停下 | 执行中 / 检测中且没有后台工作流或子 agent 在跑 → 拦住（官方上限：连续 8 次后放行） |

## 四、脚本职责

| 脚本 | 职责 |
| --- | --- |
| `state.mjs` | 阶段的唯一写者；入口校验；生成 status.md |
| `spec.mjs` | 确认包检查与写入；需求格式检查（模块表、依赖成环、功能点必有断言、场景合法、页面必有原型、改动模块必须标「待开发」）；模块 JSON；改动文件 → 模块；改状态列 |
| `check-scope.sh` | 本次改动范围、断言差异、检测脚本复用判定（按完整断言号算指纹）、登记脚本、重跑（失败自动重试一次并标 FLAKY）、检测状态与指纹 |
| `init.sh` | 建目录、入口、.gitignore、权限白名单、版本戳（只升不降），零删除 |
| `version.sh` | 版本比较 |

## 五、已知限制

| 限制 | 应对 |
| --- | --- |
| Workflow 续跑只在同一会话内有效 | 跨会话按模块状态续跑，dev 先核对已有实现、只补缺 |
| 子 agent 不能问人 | 疑问交回主会话；主会话答不了的进最终报告 |
| 会话默认的工作流规模指引约 10 个 agent | skill 写明需要的并发；README 建议在 `/config` 调大；工作流内部按上限分批 |
| 压缩上下文时 skill 内容是否保留，官方未写明 | 压缩后的会话开始钩子重新注入阶段 |
| 检测脚本依赖可运行的应用 | 项目命令写在 `_index.md`，「公共」模块负责让它们跑通；环境缺失时标未验证 |
| 没有视觉自动检测 | 视觉靠 design.md 数值、主题生成与去 AI 味清单；功能回归靠检测脚本 |

## 六、版本

2.0.0 起为本架构，不兼容 1.x 生成的项目目录；1.x 最后版本保留在标签 `v1.27.8-final`。
