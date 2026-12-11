# 为什么用它 · Why use it

## 中文

### 问题：AI 写代码的三种常见方式

| 方式 | 怎么做 | 缺什么 |
| --- | --- | --- |
| 直接 Chat | 把需求丢给对话，AI 写完自己说「好了」 | 没有独立验收；换个会话就断片；改动会悄悄弄坏旧功能 |
| Vibe Coding | 快速生成、边看边改、凭感觉推进 | 需求不留档；没有回归；结果对不对全靠人眼；团队无法复用 |
| cc-code | 需求写成断言，独立检测员写脚本判定，状态机推进 | 需要先花一次时间规划；断言写不好会成为瓶颈 |

**核心差别不在「AI 会不会写代码」，而在「谁来判定写对了，以及改坏了会不会被发现」。**

### 一张对比表

| 能力 | 直接 chat | vibe coding | cc-code |
| --- | --- | --- | --- |
| 需求是否留档 | 对话里，通常不留 | 通常不留 | 落在 `.cc-code/`，可追溯、可续跑 |
| 谁判定「做完了」 | AI 自己 | 人眼 | 独立检测员 + 脚本跑结果 |
| 回归保护 | 无 | 无 | 检测脚本永久保留，按模块重跑 |
| 跨会话 / 断线 | 断片 | 断片 | 状态脚本 + 钩子续跑 |
| 长任务稳定性 | 容易忘步骤 | 容易跑偏 | 工作流固定流程，循环由脚本控制 |
| 并发 | 基本串行 | 基本串行 | 模块按契约并发，共用槽位池 |
| 质量门 | 靠提示词 | 靠自觉 | 断言核对、空环境反证、先红后绿、零注释 |
| 交付前 | 直接改主线 | 直接改主线 | 停在 PR 前，交报告由人决定 |
| 最适合 | 问答、小脚本 | 原型、演示 | 要长期维护、要验收的功能 |

### 重点一：自动化

批准一次之后，人不再需要盯着每一步。

```
 批准一次
   │
   ├─ 开发：所有模块按契约并发开工
   ├─ 检测：检测员同时按断言写脚本
   ├─ 检测：一条 gate 命令做完安装、登记、核对、反证、构建、启动、跑脚本、先红后绿
   ├─ 失败：按 gate 给出的下一步自动修复 / 重写脚本 / 诊断（有轮数上限）
   └─ 收尾：改状态、记指纹、出报告，在 PR 前停下
```

- 人只在两个点出现：**批准需求**、**决定是否 PR**。
- 中间的循环由工作流里的脚本控制，不靠模型「记得下一步」。
- 不擅自提交、不擅自部署；PR 与部署始终由人触发。

### 重点二：效率

| 机制 | 省在哪 |
| --- | --- |
| 一个脑子规划 | 没有 pm / uiarchitect 之类角色接力，每次交接都丢「为什么」 |
| 规划资料一次拿全 | 一条命令给出模块表、断言原文、页面元素、接口、规则，不用逐个读文件 |
| 契约先行并发 | 被依赖模块先写清约定，所有模块同时开工，不等对方完成 |
| 脚本与开发同时写 | 检测员不等代码写完，先按断言把脚本写好 |
| gate 一条命令 | 安装、登记、核对、反证、构建、启动、检测、先红后绿一次完成，主会话轮数减半 |
| 重跑不需要 AI | 检测脚本是普通脚本，回归时直接跑，不消耗模型 |
| 子 agent 限工具 | 只开必要工具、不加载无关说明，单个子 agent 的初始开销大幅下降 |

实测层面的两个结论：**主会话占全部 token 的约 99%**，所以把执行循环整体交给工作流；**主会话每多一轮就多付一次全部上下文**，所以能合并的命令合并、能一条命令做完的绝不拆成多轮。

### 重点三：质量

质量不是靠「让 AI 更仔细」，而是靠四道机器闸门：

```
 ① 断言是尺子        需求里写不清「合理提示」，必须写具体文案、状态码、testid
 ② 独立写脚本        检测员先于代码按断言写脚本，不看代码、不放宽断言
 ③ 机器核对脚本      脚本是否真的校验了文案 / 错误码 / 状态码 / testid，由 lint 核对
 ④ 空环境反证        应用不在时脚本仍通过 = 永远通过，判为不合格，重写
 ⑤ 先红后绿          新断言必须在旧版本上失败；旧版本也通过说明脚本太松或功能早已存在
```

再加两条长期保护：

- **脚本永久保留**：改动到哪个模块，就重跑哪个模块的脚本，回归不需要 AI。
- **零注释由机器检查**：源码与测试不许有任何注释，由扫描器在 gate 里检查，不靠人提醒。

### 为什么这些机制真能生效

| 判断 | 依据 |
| --- | --- |
| 检测必须独立 | 写标准的人不判结果；自己证明自己做完了，等于没有验收 |
| 判定必须靠脚本 | 模型会说「已完成」，脚本只认状态码、页面元素、文案 |
| 循环必须写进代码 | 让模型自己数轮数、记下一步，会跳步骤；工作流流程固定、可续跑 |
| 阶段必须落盘 | 长访谈、压缩、后台任务之后模型会忘；写进文件并由钩子注入才稳 |
| 能用脚本就不用模型 | 范围、编号、对比表、执行预估、报告数字都由脚本生成，不靠模型算 |

### 适用边界（诚实说）

- 规划仍需人参与：断言写得含糊，检测就守不住。
- 检测依赖可运行的应用：项目命令跑不通时，结果只能标「未验证」。
- 视觉没有自动验收：视觉靠设计数值、主题生成与去 AI 味清单，功能回归才靠脚本。
- 它不是「零思考」：你仍要决定做什么、验收标准是什么；cc-code 保证的是「做了之后有人按标准验收」。

## English

### The problem: three common ways to have an AI write code

| Way | How it works | What is missing |
| --- | --- | --- |
| Direct chat | Give the requirement to the chat; the AI writes and says "done" | No independent acceptance; a new session loses context; changes silently break old features |
| Vibe coding | Generate fast, tweak by eye, move by feel | Requirements are not recorded; no regression; correctness depends on human eyes; hard to reuse across a team |
| cc-code | Requirements become assertions, an independent checker writes scripts, a state machine advances | You must spend time planning once; weak assertions become the bottleneck |

**The core difference is not "whether the AI can write code", but "who decides it is correct, and whether breakage is detected".**

### Side-by-side

| Capability | Direct chat | Vibe coding | cc-code |
| --- | --- | --- | --- |
| Requirements recorded | Usually not | Usually not | Stored in `.cc-code/`, traceable and resumable |
| Who decides "done" | The AI itself | Human eyes | Independent checker + scripts |
| Regression protection | None | None | Check scripts kept forever, rerun per module |
| Cross-session / reconnect | Lost | Lost | State script + hooks resume |
| Stability of long tasks | Forgets steps | Drifts | Fixed workflow, loop controlled by scripts |
| Concurrency | Mostly serial | Mostly serial | Modules build in parallel against contracts, shared slot pool |
| Quality gate | Prompt-based | Self-discipline | Assertion lint, vacuity check, red-then-green, zero comments |
| Before delivery | Edits the main line | Edits the main line | Stops before PR with a report; a human decides |
| Best for | Q&A, small scripts | Prototypes, demos | Features that must be maintained and accepted |

### Highlight 1: Automation

After one approval, nobody has to watch every step.

```
 Approve once
   │
   ├─ Build: all modules start in parallel against contracts
   ├─ Check: checkers write scripts from assertions at the same time
   ├─ Check: one gate command does install, register, lint, vacuity check, build, start, run, red-then-green
   ├─ Failure: follow the gate's next step to fix / rewrite scripts / diagnose (with a round limit)
   └─ Finish: update state, record fingerprints, produce a report, stop before PR
```

- A human appears at exactly two points: **approve the requirements**, and **decide whether to open a PR**.
- The loop in between is controlled by scripts inside the workflow, not by the model "remembering the next step".
- It never commits or deploys on its own; PR and deploy are always triggered by a human.

### Highlight 2: Efficiency

| Mechanism | Where it saves |
| --- | --- |
| One planning brain | No pm / architect role relay, where every handoff loses the "why" |
| All planning context in one command | One command returns the module table, assertion text, page elements, endpoints and rules; no file-by-file reading |
| Contract-first concurrency | Dependent modules publish their contracts first, and all modules start together without waiting |
| Scripts written alongside code | Checkers do not wait for the code; they write scripts from assertions first |
| One gate command | Install, register, lint, vacuity check, build, start, run and red-then-green in one command, halving main-session turns |
| Reruns need no LLM | Check scripts are plain scripts and run directly for regression |
| Tool-limited subagents | Only necessary tools are enabled and irrelevant instructions are not loaded, greatly reducing each subagent's startup cost |

Two measured conclusions: **the main session accounts for about 99% of all tokens**, so the execution loop is handed entirely to the workflow; **every extra main-session turn pays for the full context again**, so commands are merged wherever possible and nothing that one command can do is split across turns.

### Highlight 3: Quality

Quality does not come from "asking the AI to be careful"; it comes from five machine gates:

```
 1. Assertions are the ruler   No vague "reasonable prompt"; concrete copy, status codes and test ids are required
 2. Independent scripts        Checkers write scripts from assertions before the code, never reading it and never relaxing it
 3. Machine lint               A lint verifies that each script really checks the copy / error code / status code / test id
 4. Vacuity check              A script that still passes with no app running passes forever; it is rejected and rewritten
 5. Red-then-green             New assertions must fail on the old version; passing there means the script is too weak
```

Plus two long-term protections:

- **Scripts are kept forever**: touching a module reruns that module's scripts; regression needs no LLM.
- **Zero comments checked by machine**: source and test code may contain no comments; a scanner checks this in the gate, not a human reminder.

### Why these mechanisms actually work

| Judgment | Basis |
| --- | --- |
| Checking must be independent | The party who writes the standard does not judge the result; self-certification is no acceptance |
| Judgment must come from scripts | A model says "done"; a script only accepts status codes, page elements and copy |
| The loop must live in code | A model counting rounds and remembering steps skips steps; a workflow has a fixed, resumable flow |
| The stage must be persisted | After a long interview, compaction or a background task the model forgets; writing it to a file and injecting it via hooks is stable |
| Use scripts instead of the model where possible | Scope, numbering, change tables, estimates and report numbers are produced by scripts, not computed by the model |

### Boundaries (honest)

- Planning still needs a human: vague assertions cannot be defended by checking.
- Checking depends on a runnable app: if project commands do not run, results can only be marked "unverified".
- There is no automated visual acceptance: visuals rely on design tokens, theme generation and an anti-AI-slop checklist; only functional regression is scripted.
- It is not "zero thinking": you still decide what to build and what acceptance means; cc-code guarantees that afterwards someone checks against the standard.
