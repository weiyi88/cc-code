# 三条链路 · The three chains

## 中文

### 一张图看懂三条链路

三条主链路共享同一套地基：状态机、钩子、断言尺子、检测脚本库。

```
                          共同地基：状态机 · 钩子 · 断言尺子 · 检测脚本库
 ┌───────────────────────────────────────────────────────────────────────┐
 │  链路一  MVP          plan-mvp      → agent-mvp        → check-fix     │
 │  链路二  功能 / 改版   plan-feature  → agent-feature     → check-fix     │
 │                       （只改视觉）    → agent-uiux        → check-fix     │
 │  链路三  修错          plan-debug    → check-fix（直接）  →             │
 └───────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
                         全部通过 → 最终报告（PR 前停下）
                                    │
                                    ▼
                          /cc-code:pr → /cc-code:deploy
```

三条链路的分岔只在「规划做什么」和「执行派谁」，**检测与交付是同一套**。

### 链路一：MVP（新项目）

**什么时候用**：从零开始，或项目还没有 cc-code 需求文件。

```
 /cc-code:plan-mvp
   │
   ▼
 规划（只读，规划模式完成）
   │  访谈：一次问全，能推断的不问
   │  推断：端与形态 / 技术栈 / 组件库 / 视觉三旋钮
   │  切分：模块表 → 功能点 → 断言
   │        每个功能点至少一条「正常」，每个模块至少一条非正常
   │  页面：ASCII 原型 + 元素 testid；接口表；视觉数值
   │  写确认包 → 自检（格式、依赖成环、每功能点有断言、页面有原型）
   ▼
 开发者批准（看逻辑图 / 原型 / 修改对比表）
   │  脚本写入需求与存档，记下批准前版本，阶段 → 执行中
   ▼
 agent-mvp（自动）
   │  开发：全部模块按契约并发开工，不等依赖模块完成
   │  检测员：同时按断言写检测脚本（每份份额有上限）
   ▼
 check-fix（自动）
   │  检测：安装 → 登记并核对脚本 → 空环境反证 → 零注释 → 构建
   │        启动 → 跑全部脚本
   │        失败 → 判定（代码错 / 脚本错 / 需求矛盾）→ 修 → 再检测
   ▼
 最终报告（全部通过才标记完成；在 PR 前停下）
   │
   ▼
 /cc-code:pr → /cc-code:deploy
```

### 链路二：功能 / 改版（已有项目）

**什么时候用**：加功能、改功能、改视觉；项目已有需求文件。

```
 /cc-code:plan-feature
   │
   ▼
 规划（只读）
   │  读现有代码（可并发派探索子 agent）
   │  找冲突：新需求与旧断言矛盾？代码与需求不一致？是否波及其它模块？
   │        有冲突用业务语言问开发者
   │  只改受影响模块：新增/改功能点与断言，受影响模块标「待开发」
   │  写补丁 → 拼装确认包 → 自检
   ▼
 开发者批准
   │  脚本写入需求，记下批准前版本 + 本次新增/改动的断言
   ▼
 本次只改视觉？
   ├─ 是 → agent-uiux：按新视觉数值重新生成主题，只调受影响页面的长相
   └─ 否 → agent-feature：只开发受影响模块
            检测员：只为新增/改动的断言写脚本
   ▼
 check-fix（自动）
   │  回归：受影响模块的旧检测脚本全部重跑
   │  新断言：在批准前的旧版本上必须失败（先红后绿）
   │  失败 → 判定 → 修 → 再检测
   ▼
 报告 → /cc-code:pr → /cc-code:deploy
```

> 回归是链路二的关键：改动只波及部分模块，但**受影响的旧脚本必须重跑**，改 B 弄坏 A 会在这里被抓住。

### 链路三：修错（已有项目）

**什么时候用**：修一个具体错误；项目已有需求文件。

```
 /cc-code:plan-debug
   │
   ▼
 规划（只读）
   │  访谈三要素：问题在哪 / 怎么出现 / 想要什么效果
   │  定位：找候选代码与调用方 → 定案「文件:行，期望 X，实际 Y」
   │  影响范围：要回归哪些模块
   │  写一条修复断言：必须能在修复前的旧版本上复现问题
   │  写修复方案：问题在哪、原因、改法、影响范围、回归断言
   ▼
 开发者批准
   │  脚本写入，阶段直接 → 检测中（跳过开发阶段）
   ▼
 check-fix（自动）
   │  补检测脚本 + 按修复方案修
   │  检测全过后，在旧版本上跑修复断言的当前脚本：
   │      旧版本失败（红）   + 新版本通过 = 复现了，也修好了
   │      旧版本也通过（绿） = 没复现问题 → 模块挂起，交开发者
   ▼
 报告 → /cc-code:pr → /cc-code:deploy
```

> 修错链路不做「修前单独复现」：旧版本红 + 新版本绿，同时证明了复现与修好，少跑一遍。

### 共用阶段：状态机

```
 空闲 ──开始规划──► 规划中 ──批准──► 执行中 ──开发完成──► 检测中 ──通过──► 待 PR
   ▲                   │                 │                  │
   │                   │ 修错链路批准      │ 整体失败          │ 未通过
   │                   └─────────────────┴──────────────────┴──► 待处理
   └──────────────── 开发者明确放弃（重置）
```

| 阶段 | 谁能推进 | 含义 |
| --- | --- | --- |
| 空闲 / 待 PR / 待处理 | 开发者 | 可以开始新的规划 |
| 规划中 | 规划命令 + 批准动作 | 只读；不改代码、不写需求文件 |
| 执行中 | 执行工作流 | 开发与写脚本并行 |
| 检测中 | 检测工作流 | 检测、修复、先红后绿 |
| 待 PR | 收尾脚本 | 全部通过，等开发者决定是否交付 |

- 阶段只由**状态脚本**改，不许手改。
- 钩子在会话开始、每次消息、压缩后注入阶段；执行中 / 检测中会拦住中途停下。

### 三条链路差异

| 维度 | 链路一 MVP | 链路二 功能 / 改版 | 链路三 修错 |
| --- | --- | --- | --- |
| 入口 | `plan-mvp` | `plan-feature` | `plan-debug` |
| 前提 | 新项目或无需求 | 已有需求文件 | 已有需求文件 |
| 规划重点 | 全量切分 | 找冲突、只改受影响模块 | 定位 + 修复方案 |
| 执行 | `agent-mvp` 全模块 | `agent-feature` / `agent-uiux` 受影响模块 | `check-fix` 直接修 |
| 检测重点 | 全部脚本 | 旧脚本回归 + 新断言先红后绿 | 修复断言先红后绿 |
| 阶段路径 | 执行中 → 检测中 | 执行中 → 检测中 | 批准即检测中 |

## English

### Three chains at a glance

All three main chains share the same foundation: the state machine, hooks, assertions as the ruler, and the check-script library.

```
                     Shared foundation: state machine · hooks · assertion ruler · check-script library
 ┌───────────────────────────────────────────────────────────────────────┐
 │  Chain 1  MVP            plan-mvp      → agent-mvp        → check-fix  │
 │  Chain 2  Feature / UIUX plan-feature  → agent-feature     → check-fix  │
 │                          (visual only)  → agent-uiux        → check-fix  │
 │  Chain 3  Bug fix        plan-debug    → check-fix (direct) →           │
 └───────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
                         all pass → final report (stop before PR)
                                    │
                                    ▼
                         /cc-code:pr → /cc-code:deploy
```

The chains differ only in "what planning does" and "which executor is dispatched"; **checking and delivery are shared**.

### Chain 1: MVP (new project)

**When**: starting from zero, or the project has no cc-code requirement files yet.

```
 /cc-code:plan-mvp
   │
   ▼
 Plan (read-only, in plan mode)
   │  Interview: ask everything at once; do not ask what can be inferred
   │  Infer: platform / stack / component library / visual knobs
   │  Split: module table → features → assertions
   │         at least one "normal" case per feature, one abnormal case per module
   │  Pages: ASCII prototypes + element test ids; endpoint tables; design tokens
   │  Write the approval package → self-check (format, dependency cycles, every feature has assertions, every page has a prototype)
   ▼
 Developer approves (logic diagram / prototypes / change table)
   │  A script writes the requirements and archive, records the pre-approval version, stage → executing
   ▼
 agent-mvp (automatic)
   │  Build: all modules start in parallel against contracts, without waiting for dependencies
   │  Checkers: write check scripts from assertions at the same time (bounded per task)
   ▼
 check-fix (automatic)
   │  Check: install → register and lint scripts → vacuity check → zero-comment scan → build
   │         start → run all scripts
   │         on failure → triage (code bug / script bug / requirement conflict) → fix → check again
   ▼
 Final report (mark complete only when everything passes; stop before PR)
   │
   ▼
 /cc-code:pr → /cc-code:deploy
```

### Chain 2: Feature / visual change (existing project)

**When**: adding a feature, changing a feature, or changing the visual design; the project already has requirement files.

```
 /cc-code:plan-feature
   │
   ▼
 Plan (read-only)
   │  Read the existing code (may fan out exploration subagents)
   │  Find conflicts: new requirement vs old assertion? code vs requirement? impact on other modules?
   │        ask the developer in business language when there is a conflict
   │  Change only the affected modules: add/change features and assertions, mark them "to build"
   │  Write a patch → assemble the approval package → self-check
   ▼
 Developer approves
   │  A script writes the requirements, records the pre-approval version + the new/changed assertions
   ▼
 Visual only this time?
   ├─ Yes → agent-uiux: regenerate the theme from the new tokens, adjust only the affected pages
   └─ No  → agent-feature: build only the affected modules
              checkers: write scripts only for the new/changed assertions
   ▼
 check-fix (automatic)
   │  Regression: rerun all old scripts of the affected modules
   │  New assertions: must fail on the pre-approval version (red-then-green)
   │  On failure → triage → fix → check again
   ▼
 Report → /cc-code:pr → /cc-code:deploy
```

> Regression is the point of chain 2: only some modules change, but **all old scripts of the affected modules must rerun**, so "changing B breaks A" is caught here.

### Chain 3: Bug fix (existing project)

**When**: fixing a specific bug; the project already has requirement files.

```
 /cc-code:plan-debug
   │
   ▼
 Plan (read-only)
   │  Interview: where is the problem / how does it appear / what is expected
   │  Locate: find candidate code and callers → settle on "file:line, expected X, actual Y"
   │  Impact: which modules must be regressed
   │  Write a fix assertion that must reproduce the bug on the pre-fix version
   │  Write the fix plan: where, cause, approach, impact, regression assertion
   ▼
 Developer approves
   │  A script writes it; stage goes directly to checking (build stage skipped)
   ▼
 check-fix (automatic)
   │  Add check scripts + apply the fix plan
   │  After all checks pass, run the fix assertion's current script on the old version:
   │      old version fails (red)  + new version passes = reproduced and fixed
   │      old version passes (green) = not reproduced → module suspended for the developer
   ▼
 Report → /cc-code:pr → /cc-code:deploy
```

> The bug-fix chain skips a separate pre-fix reproduction: red on the old version + green on the new one proves both reproduction and the fix at once.

### Shared stage: the state machine

```
 Idle ──start planning──► Planning ──approve──► Executing ──build done──► Checking ──pass──► Ready for PR
   ▲                        │                    │                        │
   │                        │ bug-fix approval   │ overall failure        │ not passed
   │                        └────────────────────┴────────────────────────┴──► Needs attention
   └──────────────── developer explicitly abandons (reset)
```

| Stage | Who advances it | Meaning |
| --- | --- | --- |
| Idle / ready for PR / needs attention | Developer | A new planning run may start |
| Planning | Planning command + approval | Read-only; no code edits, no requirement writes |
| Executing | Execution workflow | Building and script writing in parallel |
| Checking | Check workflow | Checking, fixing, red-then-green |
| Ready for PR | Finish script | Everything passed; the developer decides delivery |

- Only the **state script** changes the stage; manual edits are forbidden.
- Hooks inject the stage at session start, on every message and after compaction; during executing / checking they block stopping mid-chain.

### How the chains differ

| Dimension | Chain 1 MVP | Chain 2 Feature / UIUX | Chain 3 Bug fix |
| --- | --- | --- | --- |
| Entry | `plan-mvp` | `plan-feature` | `plan-debug` |
| Prerequisite | New project or no requirements | Existing requirement files | Existing requirement files |
| Planning focus | Full split | Find conflicts, change only affected modules | Locate + fix plan |
| Execution | `agent-mvp`, all modules | `agent-feature` / `agent-uiux`, affected modules | `check-fix` fixes directly |
| Check focus | All scripts | Old regression + new assertions red-then-green | Fix assertion red-then-green |
| Stage path | Executing → Checking | Executing → Checking | Checking right after approval |
