# 它是什么 · What it is

## 中文

### 定义

cc-code 是 **Claude Code 的开发工作流插件**。它不替你写代码，而是给「AI 写代码」这件事加上一层工程约束：

- 需求先写成**可执行的断言**，断言是验收的唯一尺子；
- 写代码的人和判定结果的人**不是同一个**；
- 判定结果**不靠模型说，靠脚本跑**；
- 阶段推进**不靠模型记，靠状态脚本与钩子**。

一句话：把 AI 从「会聊天的代码生成器」变成「按需求交货、按断言验收的施工队」。

### 它长什么样

你面对的是几条斜杠命令；命令背后是插件里的一整套 skill、agent、脚本、钩子与模板。

```
 你（开发者）
   │  只敲这几条命令
   ▼
 ┌──────────────────────────────────────────────┐
 │ plan-mvp / plan-feature / plan-debug          │  三条主链路入口
 │ agent-mvp / agent-feature / agent-uiux        │  批准后自动执行
 │ check-fix                                     │  检测与修复
 │ init / pr / deploy / version / just-do-it ... │  辅助命令
 └──────────────────────────────────────────────┘
   │
   ▼
 规划 → 批准 → 开发 → 检测 → 修复 → 报告 → PR → 部署
```

### 四个核心概念

| 概念 | 含义 |
| --- | --- |
| 模块 → 功能点 → 断言 | 需求被切成三层：模块是并行开发单位，功能点是可描述的行为，断言是「前置 / 操作 / 期望」三列能直接翻成脚本的验收条件 |
| 独立检测员 | 检测员只按断言原文写脚本，不看代码、不放宽断言；写代码的 dev 不能自己证明自己做完了 |
| 状态机 | 空闲 → 规划中 → 执行中 → 检测中 → 待 PR / 待处理；阶段只由状态脚本改，钩子在关键时刻注入与拦截 |
| 可续跑 | 需求、断言、脚本、进度都落在项目的 `.cc-code/` 里；换会话、断线、压缩上下文后都能接着跑 |

### 谁适合用

| 适合 | 不适合 |
| --- | --- |
| 需要长期维护的项目：改动多、怕回归 | 一次性脚本、随手试验 |
| 有明确验收标准的功能：接口、页面、数据规则 | 纯开放式探索、没有「对错」的创意工作 |
| 团队要统一交付质量：PR 前的硬门槛 | 只想快速看个效果的原型（可用 `just-do-it`） |

### 它和「直接把需求丢给 AI」的区别

| 直接把需求丢给 AI | cc-code |
| --- | --- |
| AI 自己写、自己说「做完了」 | 独立检测员只拿断言当尺子，脚本跑出结果 |
| 换个会话就忘了做到哪 | 需求、断言、进度落在 `.cc-code/`，钩子每次会话开始时注入阶段 |
| 改 B 弄坏 A 没人发现 | 检测脚本永久保留，改到哪个模块就重跑哪个模块的脚本 |
| 长对话里忘了下一步 | 阶段由状态脚本推进，钩子拦住中途停下 |

## English

### Definition

cc-code is a **development workflow plugin for Claude Code**. It does not write code for you; it adds an engineering layer around "AI writes code":

- Requirements are first written as **executable assertions**, and assertions are the only ruler for acceptance;
- The party who writes the code and the party who judges the result are **not the same**;
- Results are **not decided by the model's claim, but by scripts that run**;
- Stage transitions are **not remembered by the model, but driven by a state script and hooks**.

In one line: it turns the AI from "a code generator that chats" into "a construction crew that delivers against requirements and is accepted against assertions".

### What it looks like

You interact with a few slash commands; behind them is a full set of skills, agents, scripts, hooks and templates.

```
 You (developer)
   │  only these commands
   ▼
 ┌──────────────────────────────────────────────┐
 │ plan-mvp / plan-feature / plan-debug          │  entry points of the three main chains
 │ agent-mvp / agent-feature / agent-uiux        │  run automatically after approval
 │ check-fix                                     │  checking and fixing
 │ init / pr / deploy / version / just-do-it ... │  auxiliary commands
 └──────────────────────────────────────────────┘
   │
   ▼
 plan → approve → build → check → fix → report → PR → deploy
```

### Four core concepts

| Concept | Meaning |
| --- | --- |
| Module → feature → assertion | Requirements are split into three layers: modules are parallel units of work, features are describable behaviors, assertions are acceptance conditions (precondition / action / expectation) that translate directly into scripts |
| Independent checker | The checker writes scripts only from the assertion text, never reads the code and never relaxes an assertion; the dev who wrote the code cannot certify its own work |
| State machine | Idle → planning → executing → checking → ready for PR / needs attention; only the state script changes the stage, and hooks inject or intercept at key moments |
| Resumable | Requirements, assertions, scripts and progress live in the project's `.cc-code/`; a new session, a disconnect or context compaction can resume |

### Who it is for

| Good fit | Poor fit |
| --- | --- |
| Long-lived projects with many changes and regression risk | One-off scripts and quick experiments |
| Features with explicit acceptance criteria: APIs, pages, data rules | Open-ended exploration with no right or wrong |
| Teams that want a consistent quality gate before PR | Prototypes where you only want to see an effect (use `just-do-it`) |

### Difference from "just giving the requirement to an AI"

| Giving the requirement directly to an AI | cc-code |
| --- | --- |
| The AI writes and claims it is done | An independent checker uses assertions as the ruler and scripts produce the verdict |
| A new session forgets where it was | Requirements, assertions and progress live in `.cc-code/`, and hooks inject the stage at session start |
| Changing B silently breaks A | Check scripts are kept forever; touching a module reruns that module's scripts |
| A long conversation forgets the next step | The state script advances the stage, and hooks block stopping mid-chain |
