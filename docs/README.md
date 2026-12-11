# cc-code

> 面向 Claude Code 的开发工作流插件 · A development workflow plugin for Claude Code
>
> 版本 2.6.0 · MIT

## 中文

### 一句话

cc-code 把「和 AI 聊天写代码」变成一条可验收、可回归、可续跑的流水线：你先批准一次需求，之后开发、检测、修复全自动，在提 PR 前停下交报告。

### 你只运行三条命令

| 场景 | 命令 |
| --- | --- |
| 新项目 | `/cc-code:plan-mvp` |
| 加功能 / 改功能 / 改视觉 | `/cc-code:plan-feature` |
| 修错误 | `/cc-code:plan-debug` |

批准之后自动接力：开发 → 检测 → 修复 → 最终报告；然后由你决定是否 `/cc-code:pr`、`/cc-code:deploy`。

### 一条流水线

```
 开发者一句话需求
      │
      ▼
 规划（只读）：访谈 → 切模块 / 功能点 / 断言 → 画原型 → 写确认包
      │  脚本检查确认包，不完整就打回
      ▼
 开发者批准一次（看逻辑图、原型、修改对比表）
      │  脚本把需求写进项目，记下批准前的版本
      ▼
 执行：全部模块按契约并发开发  ║  检测员同时按断言写检测脚本
      │
      ▼
 检测：安装 → 登记并核对脚本 → 空环境反证 → 零注释 → 构建 → 启动 → 跑脚本 → 先红后绿
      │  不通过 → 判定（代码错 / 脚本错 / 需求矛盾）→ 修复 → 再检测
      ▼
 收尾：全部通过才标记完成，出四段报告；在 PR 前停下
      │
      ▼
 开发者决定：/cc-code:pr → /cc-code:deploy
```

### 三个重点

| 重点 | 靠什么做到 |
| --- | --- |
| 自动化 | 批准一次，开发、检测、修复、收尾全自动；在 PR 前停下，不擅自提交 |
| 效率 | 一个脑子规划，没有角色接力；模块按契约并发；检测脚本与开发同时写；检测阶段一条 gate 命令做完；重跑检测不需要 AI |
| 质量 | 断言是唯一尺子；独立检测员先于代码写脚本；机器核对脚本是否真的校验；空环境反证；新断言在旧版本上必须先红后绿；脚本永久保留做回归 |

### 这本书怎么读

1. [它是什么](01-what-is.md)
2. [为什么用它：对比 chat 与 vibe coding](02-why.md)
3. [三条链路：完整链路图](03-chains.md)
4. [实现方式](04-implementation.md)
5. [Skill 与 Agent](05-skills-agents.md)
6. [相关资料](06-reference.md)

### 快速开始

```
/plugin marketplace add https://github.com/weiyi88/cc-code.git
/plugin install cc-code
/cc-code:init
/cc-code:plan-mvp 我想做一个……
```

批准确认包时选「批准，并切换到自动模式」。

---

## English

### In one sentence

cc-code turns "chatting with an AI to write code" into an acceptance-checked, regression-protected, resumable pipeline: you approve the requirements once, then development, checking and fixing run automatically and stop before the pull request with a report.

### You only run three commands

| Scenario | Command |
| --- | --- |
| New project | `/cc-code:plan-mvp` |
| Add / change a feature, or change the visual design | `/cc-code:plan-feature` |
| Fix a bug | `/cc-code:plan-debug` |

After approval the chain continues automatically: build → check → fix → final report; then you decide whether to run `/cc-code:pr` and `/cc-code:deploy`.

### One pipeline

```
 Developer gives one sentence of requirements
      │
      ▼
 Plan (read-only): interview → split into modules / features / assertions → ASCII prototypes → write the approval package
      │  a script validates the package and rejects it if incomplete
      ▼
 Developer approves once (logic diagram, prototypes, change table)
      │  a script writes the requirements into the project and records the pre-approval version
      ▼
 Build: every module is developed in parallel against written contracts  ║  checkers write check scripts alongside
      │
      ▼
 Check: install → register and lint scripts → vacuity check → zero-comment scan → build → start → run scripts → red-then-green
      │  on failure → triage (code bug / script bug / requirement conflict) → fix → check again
      ▼
 Finish: mark complete only when everything passes, print a four-part report; stop before PR
      │
      ▼
 Developer decides: /cc-code:pr → /cc-code:deploy
```

### Three highlights

| Highlight | How it is achieved |
| --- | --- |
| Automation | One approval, then build, check, fix and finish run automatically; stops before PR and never commits on its own |
| Efficiency | One planning brain, no role relay; modules build in parallel against contracts; check scripts are written while code is being written; the whole check stage is one gate command; reruns need no LLM |
| Quality | Assertions are the only ruler; an independent checker writes scripts before seeing the code; a machine verifies that each script really checks the assertion; vacuous scripts are rejected; new assertions must fail on the old version (red-then-green); scripts are kept forever as regression |

### How to read this book

1. [What it is](01-what-is.md)
2. [Why use it: compared with chat and vibe coding](02-why.md)
3. [The three chains: full chain diagrams](03-chains.md)
4. [How it works](04-implementation.md)
5. [Skills and Agents](05-skills-agents.md)
6. [Reference](06-reference.md)

### Quick start

```
/plugin marketplace add https://github.com/weiyi88/cc-code.git
/plugin install cc-code
/cc-code:init
/cc-code:plan-mvp <your idea>
```

When approving the package, choose "Yes, and use auto mode".
