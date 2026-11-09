---
name: plan-mvp
description: 做新项目前逐条问清需求，顺手替你定好前端形态与技术栈，画出页面原型，一次确认后写成方案文档
allowed-tools: Read, Write, Edit, Bash, Agent, SendMessage, AskUserQuestion, EnterPlanMode, ExitPlanMode, Skill
disable-model-invocation: true
---

# /cc-code:plan-mvp — MVP 规划编排器（第一动作即 plan 模式）

> ⭐⭐⭐ **触发后第一动作 = call `EnterPlanMode` 工具。**
> ⚙️ 引擎分支（双端同一条规则）：无 `EnterPlanMode` 工具的引擎（如 Codex）→ 第一动作改跑 Bash `mkdir -p .cc-code/.runtime && touch .cc-code/.runtime/plan-lock` 开护栏（此后写盘被 gate.sh 拦）。**一次批准窗口只解锁一次**：每个「主人批准」之后 `rm .cc-code/.runtime/plan-lock`，把这一批该落的全部落完（批准一：先 pm 落 prd、再 uiux 落 ux；批准二：冲突修订先落 prd / ux，再落 L3），落完立刻 `touch` 回锁；进入技术阶段前保持锁定。**规划结束（批准二落完）⛔ 不再回锁**：锁要放开给接下来的执行命令写盘。
> **本命令的主控只是传话员**：问需求的是 `pm` agent，问界面、布局与交互原型的是 `uiux` agent，问技术的是 `architect` agent。主控不读代码、不读技术文档、不思考需求、不替主人回答。
> **产出全部规划产物**：prd（pm）+ ux（uiux）+ project / tasks / data / api（architect）。`design.md` 的视觉内容本命令不写（留给 `/cc-code:plan-uiux` 定风格）；仅无前端项目由 uiux 把 §0 状态行改写为「不适用（无前端）」。
> **主人批准两次**：需求与原型一次、技术方案一次。批准即定稿，落盘后无二次验收；想改直接改对应文件或重跑本命令。

## ⛔ 五条铁律（违反即失败）

### 铁律 1：第一动作 call EnterPlanMode
触发后，在 call `EnterPlanMode` 之前，**不许做任何动作**：
- ❌ 不许先 Read 任何文件
- ❌ 不许先派 agent
- ❌ 不许先输出任何内容
- ✅ 唯一允许的第一动作：call `EnterPlanMode` 工具

### 铁律 2：主控只传话
主控能做 / 不能做的清单单一出处 = `active/Agent.md` §一、§五，本命令不复述；本命令一个字不改 Agent.md。

### 铁律 3：异步产出，单队列逐题
pm / uiux / architect 可异步工作并各自交回**一个**候选问题；主控按输入依赖把就绪问题放入 `.cc-code/.runtime/context/questions.json`，每次只向主人提出一个，不合并、不拆分、不追加。输入未就绪的问题先缓存；主人回答改变前提时，作废受影响的问题与结论。主控不轮询、不同步等待其他 agent。

队列机械操作只用 `scripts/plan-queue.mjs`：候选问题 `offer`，需求稳定 `ready-prd`，页面摘要就绪 `ready-ux`，取下一问 `next`，主人回答后 `answer`，局部作废 `invalidate`，需求基线改变时先 `reset` 清空旧问题与依赖状态；主控不手编 JSON。

### 铁律 4：逐点循环至通顺
pm 问业务逻辑、uiux 问页面布局与交互、architect 问技术方案，各问自己范围内的事。「通顺」= 本角色本次涉及的每个小节都有具体结论，尺子是项目类型 + 功能模块 + 经验，常见做法用默认不问、只问主人需求特有的；定义唯一出处 = `active/Agent.md` §四第 10 条，本命令不复述。主控只看它交回的是「问题」还是「已通顺」。

> **前端形态不发问卷**：pm 按 `skills/cc-code/references/frontend-forms.md` 从主人的产品雏形推断「有哪几端、每端什么形态」，连同默认技术栈与组件库家族写进需求摘要（格式：我替你选了……原因……想改就说）；真推不出才问一句。

### 铁律 5：启动预热，pm 后双轨，最终按依赖合并
进入规划模式后先由脚本生成最小上下文包，再在同一条消息里并发创建 pm / uiux / architect 三个持久 agent：pm 立即正式工作，uiux 与 architect 只做固定资料和稳定现有规格的预热并返回 READY。pm 交回稳定需求摘要后，同时续接 uiux 与 architect：uiux 做页面与交互；architect 先做不依赖页面的技术工作，收到页面摘要后再补齐依赖。最终落盘前 architect 必须读取已批准并落盘的 prd / ux 校准；architect ⛔ 不读 design.md。

> 两段输入别混：uiux 在**问答期**吃主控原样转交的 pm 待落盘摘要（plan 模式写不了盘，此时 prd 还没落）；在**落盘期**读已落盘的 prd，再写 `ux.md`。

---

## 一、流程

```
触发 /cc-code:plan-mvp
     ↓
Step0 ⭐ 进入规划模式（第一动作）
     ↓ ════════ 需求与原型阶段（规划模式内，只读 + 文字）════════
Step1 生成最小上下文包
      主控只跑下列脚本，不代替角色读规则全文：
      node "$CLAUDE_PLUGIN_ROOT/scripts/spec-lint.mjs" "$(pwd)" --mode draft
      node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-mvp --role pm --stage requirements --mode mvp --project "$(pwd)" --print
      node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-mvp --role uiux --stage bootstrap --mode mvp --project "$(pwd)" --print
      node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-mvp --role architect --stage bootstrap --mode mvp --project "$(pwd)" --print
     ↓
Step2 同一条消息并发创建三个持久 agent
      pm：正式读需求上下文包 + 主人原话，开始问答
      uiux：只读预热包，返回 READY，不问主人
      architect：只读预热包与通用代码事实，返回 READY，不问主人
     ↓
Step3 pm 问答（主控只传话）
      pm 每轮交回一个问题；主人原话续接同一个 pm
      等待期间 uiux / architect 的预热在后台完成，主控不空等
     ↓
Step4 pm 交回「需求已通顺 + 稳定摘要」
      主控把摘要存为运行时 input，并分别生成 layout / technical 包：
      node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-mvp --role uiux --stage layout --mode mvp --project "$(pwd)" --input .cc-code/.runtime/context/pm-summary.md --print
      node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-mvp --role architect --stage technical --mode mvp --project "$(pwd)" --input .cc-code/.runtime/context/pm-summary.md --print
      同一条消息续接两个原 agent：
      ├─ uiux：正式做页面与交互，交回页面摘要或一个候选问题
      └─ architect：先做不依赖页面的技术工作，交回独立结论或一个候选问题
      主控把就绪问题逐题交给主人；未就绪的问题缓存，不批量提问
     ↓
Step5 uiux 交回「原型已通顺 + 页面摘要」
      主控把页面摘要存为运行时 input，并刷新 architect technical 包：
      node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-mvp --role architect --stage technical --mode mvp --project "$(pwd)" --input .cc-code/.runtime/context/ux-summary.md --print
      主控把页面摘要续接给原 architect，补齐页面相关技术部分
     ↓
Step6 ⭐ 退出规划模式，需求与页面摘要交主人批准【批准一：需求与原型】
     ├─ 不批 → 回对应循环：需求问题回 pm、页面问题回 uiux，主人原话续接
     └─ 批准 ↓
Step7 落盘（同一解锁窗口内按序全部落完）
      ① 续接同一个 pm 落盘：prd.md（旧版归档）
      ② 续接同一个 uiux 落盘：ux.md（读①刚落盘的 prd）
         无前端项目：uiux 同时把 design.md §0 状态写「不适用（无前端）」
      回报落盘清单 → 主控更新 status.md 坐标与「风格：」行
     ↓ ════════ 技术阶段 ════════
Step8 ⭐ 重新进入规划模式
Step9 续接原 architect（⛔ 不新派）
      读取已落盘 prd / ux 校准完整技术方案（⛔ 不读 design.md）
      独立技术结论已在 pm 摘要后并行形成；此处只补页面依赖与最终校准
     ↓
Step10 问答循环（单队列逐题，对象换成 architect）
      architect 交回「技术方案已通顺 + 待落盘摘要」才出循环
      （摘要含：差异点表、选型与架构、模块拆分与依赖（落 project.md §六.1 模块归属表）与任务行（落 tasks.md）、§一.1 家族、§六 视觉检查基建）
      ├─ architect 发现需求冲突 ──► 走「冲突回流」（见第二节）后继续
          （plan 模式写不了盘：pm / uiux 只交修订摘要，prd / ux 在批准二之后才落）
     ↓
Step11 ⭐ 退出规划模式，把摘要原样交主人批准【批准二：技术方案】
     ├─ 主人不批 → 回 Step10，主人原话续接 architect
     └─ 批准 ↓
Step12 落盘（同一解锁窗口内按序，全部落完再回锁）
      ① 若有冲突回流产生的修订摘要 → 先续接 pm 落 prd、再续接 uiux 落 ux
      ② 再续接同一个 architect 落 project + tasks + data + api
      （模块归属表写进 project.md §六.1，MVP 全量任务行写进 tasks.md；
        落盘由对应角色调用 spec-write.mjs 原子写入并自动检查，只回违规项）
     ↓
Step13 主控更新 status.md 坐标（含「风格：」行）→ 按有无前端分流提示
       有前端 → 提示走 /cc-code:plan-uiux（定风格；定完由它自动接 agent-mvp）
       无前端 → 直接调用 /cc-code:agent-mvp 自动开工（⛔ 不再停下等主人敲命令；入口检查不过它会自己拒跑；
               运行中零提问，规格缺口挂起、结尾一次交人，规则见 `../cc-code/references/handoff.md` §九）
```

> ⭐ **plan 模式下 agent 写不了文件**：落盘一律放在 ExitPlanMode 之后（Step7、Step12），规划模式内 agent 只问答不写盘。
> ⭐ **落盘前必过「就地更新 + 搬运归档」**：规则单一出处 = `active/Agent.md` §四第 5 条，本命令不复述；落盘 agent 自己执行。

---

## 二、冲突回流（architect → pm / uiux → architect）

architect 在技术阶段发现需求写不通（与已落盘的 prd / ux 矛盾、或需求在技术上无法成立），**不许自行改需求**，按下图走：

```
architect 交回「需求冲突」（只用业务语言，不带技术细节）
     ↓
主控原样问主人（选项卡片 / 文字）
     ↓
主人回答
     ↓
主人原话 ──原样──► 原来那个 pm（续接，保留它的全部记忆）
     ↓
pm 交回「修订摘要」（业务语言；规划模式下写不了盘，此时不改 prd / ux）
     ↓
修订涉及页面 / 布局 / 交互五态？
     ├─ 是 ──► 修订摘要原样续接给原来那个 uiux，uiux 交回页面侧的修订摘要
     └─ 否 ──► 跳过 uiux
     ↓
主控把修订摘要原样续接给 architect，architect 以该摘要为准继续问答
     ↓
……批准二之后，才落盘：先续接 pm 落 prd、再续接 uiux 落 ux，最后 architect 落 L3
```

> 落盘顺序始终是 pm → uiux → architect：修订摘要在批准二之前只是对话内的口径，落盘在批准二之后。

---

## 三、任务说明（轮次表）

任务说明的固定格式（读哪些文件 + 主人原话 + 本轮要交回什么，不夹带主控的理解与任何技术内容）单一出处 = `active/Agent.md` §五，本命令不复述，只列各轮「读什么、交回什么」：

| 轮次 | 读哪些文件 | 本轮要交回什么 |
| --- | --- | --- |
| 启动 pm | 生成器产出的需求上下文包（含 status、prd、角色权限与经验导航）+ 主人原话 | 一个问题；或「需求已通顺 + 稳定摘要」 |
| 启动 uiux（预热） | 生成器产出的 uiux 预热包 | 一行 READY；不问主人、不写文件 |
| 启动 architect（预热） | 生成器产出的技术预热包 + 通用代码事实 | 一行 READY；不问主人、不写文件 |
| 续接 pm | 原上下文 + 主人原话 | 下一问题；或稳定摘要；批准后由机械写入脚本落 prd 并回报 |
| 续接 uiux（pm 摘要后） | 原预热上下文 + pm 稳定摘要；落盘期加读刚落的 prd / ux | 一个页面问题；或「原型已通顺 + 页面摘要」；批准后由机械写入脚本落 ux / design 状态 |
| 续接 architect（pm 摘要后） | 原预热上下文 + pm 稳定摘要 | 页面无关的技术结论或一个技术问题 |
| 续接 architect（页面摘要后） | 原上下文 + uiux 页面摘要；最终加读已落盘 prd / ux | 完整技术方案；批准后由机械写入脚本落 project / tasks / data / api，附 LINT 行 |

> 三个角色只在启动时各创建一次；预热完成后上下文保留，后续全部 SendMessage 续接原实例。经验读取与「采纳经验」规则见 `active/Agent.md` §四第 7 条；architect 落盘后按该协议后台派 curator。

---

## 四、产物（谁写哪个文件见 `active/Agent.md` §二 / §三）

本命令产出三批文件：pm 写 `prd.md`（含 §〇 需求摘要）；uiux 写 `ux.md`（§一 前端形态与页面清单、每页 ASCII 原型 / 组件清单 / 五态矩阵 / 可交互元素 / 断点布局 / 边界 Case、跨页流转）；architect 写 `project.md`（含 §一.1 前端组件库家族、§六 测试基建契约、§六.1 模块归属表、§七 日志契约、§八 部署契约、§九 指向 tasks.md 的指针）、`tasks.md`（MVP 全量任务行，一张表：任务号 / 功能 / 模块 / 内容 / 覆盖断言 / 状态）、`data.md`、`api.md`。主控只写 `status.md`（坐标 / 卡点 / 下一步 / 「风格：」行，业务语言）。

> `design.md` 的视觉内容不在本命令落盘（仅无前端项目由 uiux 把 §0 状态行改写为「不适用（无前端）」）：`/cc-code:plan-uiux` 定风格时由 uiux 写视觉内容并按需锁定（状态四值与 `status.md`「风格：」五值的对应关系以 `templates/design.md` §0.2 为准）。
> 判据：能脱离界面存在的 → `prd.md`；页面结构、布局与交互五态 → `ux.md`；换一套皮肤就会变的视觉数值与长相 → `design.md`（归 `plan-uiux`）。各文件的章节结构以 `templates/` 下同名模板为准，本命令不复述。
> uiux ⛔ 不在 `ux.md` 写任何色值、字体、圆角、阴影、样式实现。
> 角色权限（谁能读什么、写什么）唯一出处 = `active/Agent.md` §三，本命令不复述。
> 模块归属表并入 `project.md` §六.1、任务行并入 `tasks.md`，**不另建方案文件**；格式与铁律见 `templates/tasks.md`，模块协议见 `skills/cc-code/references/modules.md`。`agent-mvp` 是纯执行器，**不再细化任何规划产物**——缺什么本命令补齐。

---

## 五、三件套（谁出什么）

三件套是交谈辅助，**不是 ux.md**；全部由 agent 产出，主控原样展示。

| 件 | 产出者 | 出现阶段 | 内容 |
| --- | --- | --- | --- |
| 项目逻辑图（ascii） | pm | 需求阶段，随问题或摘要 | 业务生命周期、数据流向（只讲业务，不讲技术架构） |
| 页面 ASCII 原型（ascii） | uiux | 需求阶段，随问题或摘要 | 页面结构、布局骨架、主要元素位置与跨页流转（⛔ 不写色值、字体、样式实现） |
| MVP 差异点表（ascii 框线：模块 / 现状 / 目标 / gap / 风险） | architect | 技术阶段，随摘要 | 现状来自代码探测，gap 与风险为技术判断 |

> pm 在需求问答里也可以画 ASCII 草图帮主人确认，但那只是对话内的辅助、⛔ 不落盘、不进三件套；正式页面原型归 uiux。

---

## 六、唯一出处

| 内容 | 出处 |
| --- | --- |
| 主控权限、单写者、对主人说话 | `active/Agent.md` §一、§三、§四第 6 条 |
| 任务说明与批准落盘顺序 | `active/Agent.md` §五（本命令只写当前调度） |
| 前端形态与默认选型 | `skills/cc-code/references/frontend-forms.md` |
| 任务格式与模块协议 | `templates/tasks.md`、`skills/cc-code/references/modules.md` |
| 执行挂起与交人 | `skills/cc-code/references/handoff.md` §九 |

---

## 七、与主线的关系

```
plan-mvp（规划，人参与）                    cc-code 主线
────────────────────────                  ──────────────────
进入规划模式                                /cc-code:plan-uiux（定风格）
pm 问答 ─┐                                   └─ uiux 写 design.md + 样板板
uiux 问答 ┴─► 主人批准【需求与原型】             │
pm 落 prd、uiux 落 ux                          ▼
architect 问答 ─► 主人批准【技术方案】        /cc-code:agent-mvp（纯执行）
architect 落 project + tasks + data + api ──►  └─ dev 一次完整实现（「公共」任务 → 编码）
```

> 功能迭代不走本命令，走 `plan-feature`（规划）→ `agent-feature`（执行）。无前端项目跳过 `plan-uiux`，直接 `agent-mvp`。

---

## 八、触发后首步动作

⭐ **第一个动作：call `EnterPlanMode` 工具。不许先做任何其他事。**

进入规划模式后，按 Step1-13 执行。
