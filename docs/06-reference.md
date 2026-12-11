# 相关资料 · Reference

## 中文

### 命令速查

| 我想…… | 命令 |
| --- | --- |
| 从零做一个项目 | `/cc-code:plan-mvp` |
| 给现有项目加功能 / 改功能 / 改视觉 | `/cc-code:plan-feature` |
| 修一个错误 | `/cc-code:plan-debug` |
| 让项目接入 cc-code | `/cc-code:init` |
| 检测通过后交付 | `/cc-code:pr` |
| 上线 | `/cc-code:deploy` |
| 看版本 | `/cc-code:version` |
| 一句话小改动 | `/cc-code:just-do-it` |
| 中断后继续检测 | `/cc-code:check-fix` |

### 一条命令的完整生命周期

```
 init（新项目一次）
   │
 plan-mvp / plan-feature / plan-debug
   │  规划模式：访谈 → 切分 → 原型 → 确认包 → 自检
   ▼
 批准（一次）
   │  脚本写入需求、记下批准前版本、阶段推进
   ▼
 agent-* / check-fix（自动）
   │  开发 ║ 写脚本 → gate 检测 → 修复循环 → 收尾
   ▼
 四段报告（PR 前停下）
   │
   ├─ 通过 → /cc-code:pr → /cc-code:deploy
   └─ 未通过 → 按报告建议用 plan-feature 或 plan-debug 继续
```

### 插件文件地图

```
 .claude-plugin/   plugin.json · marketplace.json
 CLAUDE.md         宪法唯一源（init 注入生成项目）
 agents/           dev · checker · runner
 hooks/            hooks.json · chain.mjs（五个事件，零 LLM）
 references/       共用规则 · 执行步骤 · 断言清单 · 前端默认值 · 三个工作流
 scripts/          状态 · 需求 · 检测 · 配置 · 零注释 · 初始化 · 版本
 skills/           15 个命令
 templates/        需求 / 设计 / 确认包模板 · 检测共用库
 tests/            脚本与钩子的测试
 docs/             架构说明
```

### 版本演进（2.x）

| 版本 | 重点 |
| --- | --- |
| 2.0.0 | 单脑规划 + 状态机链路 + 并发开发与检测；删除多角色架构 |
| 2.1.0 | 检测员只写不跑、统一登记、共享检测库、脚本核对、先红后绿 |
| 2.2.0 | gate 一条命令、空环境反证、规划资料一次拿全、主会话轮数减半 |
| 2.3.0 | `profile.json` 动态配置、gate 零注释检查、修复轮数累计 |
| 2.4.0 | 执行阶段整体交给工作流、runner 执行员、收尾报告 |
| 2.5.0 | 基准测试、规划资料分段注入、确认包草稿 |
| 2.6.0 | 确认包补丁拼装、批准直达工作流、检测员自查记号、脚本排报告、先攻前提 |

1.x 的多角色架构保留在标签 `v1.27.8-final`。

### 安装

```
/plugin marketplace add https://github.com/weiyi88/cc-code.git
/plugin install cc-code
/cc-code:init
```

建议：

- 在 `/config` 里把工作流规模调大，模块多时并发不会被压缩。
- 批准确认包时选「批准，并切换到自动模式」。
- 装了 codegraph 的话，在项目里运行一次 `codegraph init`，规划与诊断会更快。

### 常见问题

| 现象 | 处理 |
| --- | --- |
| 确认包被钩子打回 | 按给出的原因补齐再提交；提交前先跑一次自检 |
| 检测脚本被判不合格 | 检测员按提示重写：补上被漏掉的文案 / 错误码 / testid，或改成真的请求应用 |
| 先红后绿出现「旧版本也通过」 | 脚本太松就收紧重写；功能早已存在则列进报告，不算失败 |
| 修错时旧版本也通过修复断言 | 没复现问题，模块挂起，由开发者决定 |
| 工作流中断 | 同一会话续跑；换会话运行 `/cc-code:check-fix` |
| 项目命令跑不通 | 检测结果标「未验证」；先在项目里把安装 / 构建 / 启动命令跑通 |

### 链接与许可

- 仓库：https://github.com/weiyi88/cc-code
- 设计说明：`docs/ARCHITECTURE.md`
- 许可：MIT

## English

### Command cheat sheet

| I want to… | Command |
| --- | --- |
| Build a project from scratch | `/cc-code:plan-mvp` |
| Add / change a feature or the visual design | `/cc-code:plan-feature` |
| Fix a bug | `/cc-code:plan-debug` |
| Bring a project into cc-code | `/cc-code:init` |
| Deliver after checks pass | `/cc-code:pr` |
| Deploy | `/cc-code:deploy` |
| Check versions | `/cc-code:version` |
| Make a one-sentence small change | `/cc-code:just-do-it` |
| Resume checking after an interruption | `/cc-code:check-fix` |

### The full lifecycle of one command

```
 init (once per project)
   │
 plan-mvp / plan-feature / plan-debug
   │  plan mode: interview → split → prototypes → approval package → self-check
   ▼
 Approve (once)
   │  a script writes requirements, records the pre-approval version, advances the stage
   ▼
 agent-* / check-fix (automatic)
   │  build ║ write scripts → gate checks → fix loop → finish
   ▼
 Four-part report (stop before PR)
   │
   ├─ pass → /cc-code:pr → /cc-code:deploy
   └─ fail → continue with plan-feature or plan-debug per the report
```

### Plugin file map

```
 .claude-plugin/   plugin.json · marketplace.json
 CLAUDE.md         the single source of the constitution (injected into projects by init)
 agents/           dev · checker · runner
 hooks/            hooks.json · chain.mjs (five events, no LLM)
 references/       shared rules · execution steps · assertion checklist · frontend defaults · three workflows
 scripts/          state · requirements · checks · config · zero comments · init · version
 skills/           15 commands
 templates/        requirement / design / approval templates · shared check library
 tests/            tests for scripts and hooks
 docs/             architecture notes
```

### Version evolution (2.x)

| Version | Focus |
| --- | --- |
| 2.0.0 | Single-brain planning + state-machine chain + concurrent build and check; dropped the multi-role architecture |
| 2.1.0 | Checker writes but does not run; unified registration; shared check library; script lint; red-then-green |
| 2.2.0 | One-command gate; vacuity check; all planning context in one command; main-session turns halved |
| 2.3.0 | Dynamic `profile.json` config; zero-comment gate; cumulative fix rounds |
| 2.4.0 | Execution handed to the workflow; the runner subagent; finish report |
| 2.5.0 | Benchmark suite; staged planning-context injection; approval-package draft |
| 2.6.0 | Approval-package patch assembly; approval directly invokes the workflow; checker self-check markers; script-generated report; premise-first diagnosis |

The 1.x multi-role architecture is kept at tag `v1.27.8-final`.

### Install

```
/plugin marketplace add https://github.com/weiyi88/cc-code.git
/plugin install cc-code
/cc-code:init
```

Recommendations:

- Raise the workflow size guideline in `/config` so concurrency is not capped when there are many modules.
- When approving the package, choose "Yes, and use auto mode".
- If you have codegraph installed, run `codegraph init` once in the project; planning and diagnosis get faster.

### FAQ

| Symptom | Handling |
| --- | --- |
| The hook rejects the approval package | Fix the stated cause and resubmit; run the self-check once before submitting |
| A check script is judged weak | The checker rewrites it: add the missing copy / error code / test id, or make it actually request the app |
| Red-then-green says "old version also passes" | Tighten and rewrite the script if it is weak; if the feature already exists, list it in the report and it is not a failure |
| On a bug fix, the old version also passes the fix assertion | The bug was not reproduced; the module is suspended for the developer |
| The workflow is interrupted | Resume in the same session; in a new session run `/cc-code:check-fix` |
| Project commands do not run | Mark the result "unverified"; make install / build / start work in the project first |

### Links and license

- Repository: https://github.com/weiyi88/cc-code
- Architecture notes: `docs/ARCHITECTURE.md`
- License: MIT
