---
name: plan-mvp
description: 做新项目前逐条问清需求，顺手替你定好前端形态与技术栈，边问边写成方案文档；全程不设批准关卡，机器不等你
allowed-tools: Read, Write, Edit, Bash, Agent, SendMessage, AskUserQuestion, Skill
disable-model-invocation: true
---

# /cc-code:plan-mvp — MVP 规划编排器（边问边写，机器不等人）

> **本命令的主控只是传话员**：问需求的是 `pm` agent，问界面、布局与交互原型的是 `uiux` agent，问技术的是 `architect` agent。主控不读代码、不读技术文档、不思考需求、不替主人回答。
> **产出全部规划产物**：prd（pm）+ ux（uiux）+ project / tasks / data / api（architect）。`active/global/design.md` 的视觉内容本命令不写（留给 `/cc-code:plan-uiux` 定风格）；仅无前端项目由 uiux 把 第0章 状态行改写为「不适用（无前端）」。
> **没有批准关卡，也不进规划模式**：每个角色把一个模块敲定就立刻经 `spec-write.mjs` 写进 active；有合理默认的先按默认写并标「待确认」，主人的回答随时到达，到达后就地改写那一小节。主人想改直接说，或改文件，或重跑本命令。

## 铁律（违反即失败）

### 铁律 1：模块是唯一单位
问、读、写、对账都按模块。pm 先交一张「模块清单」（模块码 / 一句话 / 依赖 / 顺序），之后每个工作实例一次只处理一个模块 / 页面（拆分见 `skills/cc-code/references/modules.md` 第十章）；写入一律走 `spec-write.mjs`，内容只经标准输入传入，⛔ 不写草稿文件，⛔ 不用 Write / Edit 直接改 active。

### 铁律 2：主控只传话
主控能做 / 不能做的清单单一出处 = `active/Agent.md` 第一章、第五章，本命令不复述。

### 铁律 3：机器永不因等主人而停
主人未答的问题进队列，机器按默认值继续写后面的模块；主人的回答到达后，由对应角色就地改写受影响的小节。队列机械操作只用 `scripts/plan-queue.mjs`：候选问题 `offer`（带 `--module` / `--scope boundary|module` / `--default`），需求稳定 `ready-prd`，页面清单就绪 `ready-ux`，取下一问 `next`，主人回答后 `answer --changed-default yes|no`，按模块作废 `invalidate --modules`，未答清单 `pending`，需求基线改变时先 `reset`；主控不手编 JSON。主控只在节点说话、提问队列的完整规则唯一出处 = `active/Agent.md` 第五章。**问题个数没有上限**；影响模块边界的问题排最前，其余按模块序。回答只改一个模块内的内容 → 只重写该模块那一小节；回答改了模块边界 → 作废并重做受影响模块。

### 铁律 4：逐点循环至通顺
pm 问业务逻辑、uiux 问页面布局与交互、architect 问技术方案，各问自己范围内的事。「通顺」= 本角色本次涉及的每个小节都有具体结论，尺子是项目类型 + 功能模块 + 经验，常见做法用默认不问、只问主人需求特有的；定义唯一出处 = `active/Agent.md` 第四章第 10 条，本命令不复述。

> **前端形态不发问卷**：pm 按 `skills/cc-code/references/frontend-forms.md` 从主人的产品雏形推断「有哪几端、每端什么形态」，连同默认技术栈与组件库家族写进需求摘要（格式：我替你选了……原因……想改就说）；真推不出才问一句。

### 铁律 5：启动即并行，pm 先行，其余按模块流水追
先由脚本生成最小上下文包，再在同一条消息里并发创建 pm / uiux / architect：pm 立即正式工作；uiux 与 architect 读完预热包后，一旦 pm 交出模块清单就开始。三者全程只创建一次，后续一律 SendMessage 续接原实例。uiux 与 architect 按 pm 的模块顺序各自流水落盘；architect 的 project / data / api 三件只依赖 prd，可与 uiux 同时推进，tasks 的前端任务行等 ux 页面清单到达后再补（⛔ 不阻塞其余三件；页面清单长期缺失则挂起前端任务行并在报告说明）。architect ⛔ 不读 design.md。
> **多实例边界**：以上「只创建这一次」指三个**主实例**；主实例先定稿全局文件，再按文件另派工作实例（pm 按模块 / uiux 按页）。实例拆分、并发上限、失败挂起与回退的唯一出处 = `skills/cc-code/references/modules.md` 第十章，本命令不复述。

> 读规格也按模块切片：角色只读「目录 + 当前模块 / 页面目录」，按目录命中（`active/modules/<模块码>-*` / `active/pages/<页码>-*`），经 `context-pack.mjs --stage module --module <模块码> --page <页码>` 产出的切片包（规则单一出处 = `active/Agent.md` 第四章第 11 条），⛔ 不整份读 prd / ux / api / data。

---

## 一、流程

```
触发 /cc-code:plan-mvp
     ↓
Step1 脚本准备（零 LLM，毫秒级）
      node "$CLAUDE_PLUGIN_ROOT/scripts/spec-lint.mjs" "$(pwd)" --mode draft
      node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-mvp --role pm --stage requirements --mode mvp --project "$(pwd)" --print
      node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-mvp --role uiux --stage bootstrap --mode mvp --project "$(pwd)" --print
      node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-mvp --role architect --stage bootstrap --mode mvp --project "$(pwd)" --print
     ↓
Step2 同一条消息并发创建 pm / uiux / architect（只创建这一次）
      pm：读需求上下文包 + 主人原话，立刻开工
      uiux、architect：读预热包；主人若点名了旧项目 / 外部资料，architect 趁空闲读并记要点；回一行 READY，不问主人、不写文件
     ↓
Step3 pm 先出「模块清单」（模块码 / 一句话 / 依赖 / 顺序）
      经 spec-write 写入 prd.md，主控 plan-queue ready-prd
      同一条消息续接 uiux 与 architect，把模块清单交给它们
     ↓
Step4 按文件并行，三条线各写各的文件，机器不等主人（拆分、并发上限与失败挂起见 modules.md 第十章）
      ┌─ pm        主实例先定模块清单与契约卡三行元数据（契约卡交 architect 落盘）；随后按模块派工作实例写各模块 prd.md；收尾由主实例做一次只读冲突扫描
      ├─ uiux      主实例先出页面清单（ready-ux）；随后按页派工作实例写各页 ux.md；design.md 永远单实例
      └─ architect project / data / api 三件只依赖 prd，与 uiux 并行；tasks 前端行等页面清单到达后补（⛔ 不阻塞其余三件，缺失则挂起并在报告说明）
      每次写入都经 spec-write.mjs（内容只走标准输入）；写后自动体检，只回违规项
     ↓
Step5 主控逐题把队列里就绪的问题交给主人（plan-queue next）
      主人回答 → plan-queue answer → 原话续接给提问的角色
      ├─ 只影响一个模块内的内容 → 该角色就地改写那一小节
      └─ 改了模块边界 → plan-queue invalidate 作废受影响问题，相关模块重做
      未答的问题不挡路：机器照默认值继续，默认项在摘要里标「待确认」
     ↓
Step6 全部模块写完 → 脚本总对账
      node "$CLAUDE_PLUGIN_ROOT/scripts/spec-lint.mjs" "$(pwd)" --mode draft
      对账内容：模块码 / 页码 / 编号 / 接口覆盖；architect 落盘后跑 tasks-lint.sh 到 LINT=ok
     ↓
Step7 主控更新 status.md 坐标（含「风格：」行），给主人一屏摘要：
      「我替你定了」清单 + 各模块一句话 + 仍待确认的问题；⛔ 不等批准，直接往下
      摘要按「固定输出」（见下方说明）给出三件套，结尾给完整版（含全生命周期图）
     ↓
Step8 分流
      有前端 → 直接调用 /cc-code:plan-uiux（定风格；定完由它自动接 agent-mvp）
      无前端 → 直接调用 /cc-code:agent-mvp 自动开工（入口检查不过它会自己拒跑；
              运行中零提问，规格缺口挂起、结尾一次交人，规则见 `../cc-code/references/handoff.md` 第九章）
```

> ⭐ **落盘前必过「就地更新 + 搬运归档」**：规则单一出处 = `active/Agent.md` 第四章第 5 条，本命令不复述；写入的 agent 自己执行。
> ⭐ **固定输出（1.27.8，只展示，⛔ 不落盘）**：凡设计改动，摘要必含三件套——① 原型图（ASCII 界面原型；无界面改动 → 标「不适用」）② 逻辑图（ASCII，只要逻辑，⛔ 无函数无代码）③ 对比表格（改动前 / 改动后 / 影响面）；结尾给完整版（三件套汇总 ＋ 一次完整的生命周期图：规划 → 开发 → 检测 → 交付）。三件套与生命周期图只进对话展示，⛔ 写进 `active/` 任何文件。
> ⭐ **分支约定（1.27.8）**：全流程零 git 动作——不切、不建任务分支，规划与后续开发都在当前分支进行；规则见 `skills/plan-feature/SKILL.md`「一·五、分支约定与固定输出」。

---

## 二、冲突回流（architect → pm / uiux → architect）

architect 发现需求写不通（与已写入的 prd / ux 矛盾、或需求在技术上无法成立），**不许自行改需求**，按下图走：

```
architect 交回「需求冲突」（只用业务语言，不带技术细节）
     ↓
主控把它放进提问队列（影响模块边界的排最前）
     ↓
主人回答（机器此时不停，按默认继续其余模块）
     ↓
主人原话 ──原样──► 原来那个 pm（续接，保留它的全部记忆）
     ↓
pm 就地改写 prd 对应模块小节（spec-write），并交回「修订摘要」
     ↓
修订涉及页面 / 布局 / 交互五态？
     ├─ 是 ──► 修订摘要原样续接给原来那个 uiux，uiux 就地改写 ux 对应页面小节
     └─ 否 ──► 跳过 uiux
     ↓
主控把修订摘要原样续接给 architect，architect 就地改写 L3 对应小节
```

> 写入顺序仍是 pm → uiux → architect：下游读的是上游刚写入的模块小节。

---

## 三、任务说明（轮次表）

任务说明的固定格式（读哪些文件 + 主人原话 + 本轮要交回什么，不夹带主控的理解与任何技术内容）单一出处 = `active/Agent.md` 第五章，本命令不复述，只列各轮「读什么、交回什么」：

| 轮次 | 读哪些文件 | 本轮要交回什么 |
| --- | --- | --- |
| 启动 pm | 生成器产出的需求上下文包（含 status、prd、角色权限与经验导航）+ 主人原话 | 一个问题；或「需求已通顺 + 稳定摘要」 |
| 启动 uiux（预热） | 生成器产出的 uiux 预热包 | 一行 READY；不问主人、不写文件；收到模块清单后才开工 |
| 启动 architect（预热） | 生成器产出的技术预热包 + 通用代码事实 | 一行 READY；不问主人、不写文件 |
| 续接 pm | 原上下文 + 主人原话 | 模块清单；逐模块写入 prd 并回报；或一个候选问题 |
| 续接 uiux（模块清单后） | 原预热上下文 + 模块清单；之后读该模块在 prd 里刚写入的那一节 | 页面清单；逐模块写入 ux；或一个页面问题 |
| 续接 architect（模块清单后） | 原预热上下文 + 模块清单 | project / data / api 三件已并行写入；或一个技术问题 |
| 续接 architect（页面清单到达后补 tasks） | 原上下文 + uiux 页面清单；读已写入的 ux 对应模块节 | tasks.md 的前端任务行补齐（其余三件早已落盘，⛔ 不阻塞），附 LINT 行 |

> 三个角色只在启动时各创建一次；预热完成后上下文保留，后续全部 SendMessage 续接原实例。经验读取与「采纳经验」规则见 `active/Agent.md` 第四章第 7 条；architect 落盘后按该协议后台派 curator。

---

## 四、产物（谁写哪个文件见 `active/Agent.md` 第二章 / 第三章）

本命令产出三批文件：pm 写 `active/global/prd.md`（含 第0章 需求摘要）与各模块 `active/modules/<模块码>-<中文名>/prd.md`（模块规则 + 本模块断言）；uiux 写 `active/global/ux-flow.md`（第1.1节 前端形态表、第1.2节 页面清单、跨页流转）与各页 `active/pages/<页码>-<页面名>/ux.md`（每页 ASCII 原型 / 组件清单 / 五态矩阵 / 可交互元素 / 断点布局 / 边界 Case）；architect 写 `active/global/project.md`（含 第一章第1节 前端组件库家族、第六章 测试基建契约、第六章第1节 模块归属表、第七章 日志契约、第八章 部署契约、第九章 指向 tasks.md 的指针）、`active/global/tasks.md`（MVP 全量任务行，一张表：任务号 / 功能 / 模块 / 内容 / 覆盖断言 / 状态）、各模块 `data.md` / `api.md` 与 `active/global/api.md`（全局约定 / 错误码）。主控只写 `active/global/status.md`（坐标 / 卡点 / 下一步 / 「风格：」行，业务语言）。

> `active/global/design.md` 的视觉内容不在本命令落盘（仅无前端项目由 uiux 把 第0章 状态行改写为「不适用（无前端）」）：`/cc-code:plan-uiux` 定风格时由 uiux 写视觉内容并按需锁定（状态四值与 `active/global/status.md`「风格：」五值的对应关系以 `templates/design.md` 第0.2节 为准）。
> 判据：能脱离界面存在的 → `active/global/prd.md` 与各模块 `prd.md`；页面结构、布局与交互五态 → `active/pages/<页码>/ux.md` 与 `active/global/ux-flow.md`；换一套皮肤就会变的视觉数值与长相 → `active/global/design.md`（归 `plan-uiux`）。各文件的章节结构以 `templates/` 下同名模板为准，本命令不复述。
> uiux ⛔ 不在页面 `ux.md` 写任何色值、字体、圆角、阴影、样式实现。
> 角色权限（谁能读什么、写什么）唯一出处 = `active/Agent.md` 第三章，本命令不复述。
> 模块归属表并入 `active/global/project.md` 第六章第1节、任务行并入 `active/global/tasks.md`，**不另建方案文件**；格式与铁律见 `templates/tasks.md`，模块协议见 `skills/cc-code/references/modules.md`。`agent-mvp` 是纯执行器，**不再细化任何规划产物**——缺什么本命令补齐。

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
| 主控权限、单写者、对主人说话 | `active/Agent.md` 第一章、第三章、第四章第 6 条 |
| 任务说明与批准落盘顺序 | `active/Agent.md` 第五章（本命令只写当前调度） |
| 前端形态与默认选型 | `skills/cc-code/references/frontend-forms.md` |
| 任务格式与模块协议 | `templates/tasks.md`、`skills/cc-code/references/modules.md` |
| 规划阶段的实例拆分与按文件并行 | `skills/cc-code/references/modules.md` 第十章 |
| 执行挂起与交人 | `skills/cc-code/references/handoff.md` 第九章 |

---

## 七、与主线的关系

```
plan-mvp（规划，边问边写）                    cc-code 主线
────────────────────────                  ──────────────────
pm 模块清单 → 逐模块写 prd                    /cc-code:plan-uiux（有前端，定风格）
uiux 追模块写 ux                                └─ uiux 写 design.md
architect 契约写 project / tasks / data / api       │
主人的回答随时到达，就地改写                          ▼
        └──► 摘要 + 自动接 ────────────────►  /cc-code:agent-mvp（纯执行）
                                               └─ dev 一次完整实现（「公共」任务 → 编码）
```

> 功能迭代不走本命令，走 `plan-feature`（规划）→ `agent-feature`（执行）。无前端项目跳过 `plan-uiux`，直接 `agent-mvp`。

---

## 八、触发后首步动作

⭐ **第一个动作：运行 Step1 的脚本，取得三个角色的最小上下文包。** 不进规划模式，不先读 `active/global/prd.md` / `active/pages/*/ux.md` 全文，不先做任何判断。

