---
name: plan-feature
description: 加新功能前先扫现有代码和已锁的视觉规格查冲突，列出改哪建哪，边问边写成方案文档；全程不设批准关卡，机器不等你
allowed-tools: Read, Write, Edit, Bash, Agent, SendMessage, AskUserQuestion, Skill
disable-model-invocation: true
---

# /cc-code:plan-feature — 增量需求规划编排器（边问边写，机器不等人）

> **适用场景：MVP 已交付，在既有实现上做功能迭代。** 0→1 定全量请用 `/cc-code:plan-mvp`。
> **本命令的主控只是传话员**：问需求、判冲突的是 `pm` agent；问页面、布局与已锁视觉规格的是 `uiux` agent；读代码、算爆炸半径、问技术的是 `architect` agent。主控不读代码、不读技术文档、不跑 codegraph、不思考需求、不替主人回答。
> **没有批准关卡，也不进规划模式**：冲突裁决与逐点交谈本身就是主人的确认；每个角色把一个模块敲定就立刻经 `spec-write.mjs` 写进 active，主人的回答随时到达、到达后就地改写那一小节。

## ⛔ 铁律（违反任一即本次规划无效）

### 铁律 1：模块是唯一单位，写入只走 spec-write
问、读、写、对账都按模块（受本次需求影响的模块）。内容只经标准输入传给 `spec-write.mjs`，⛔ 不写草稿文件，⛔ 不用 Write / Edit 直接改 active。第一次写 active 之前，必须先完成「任务分支」一节的分支动作。

### 铁律 2：主控只传话，不扮演任何角色
主控能做 / 不能做的清单单一出处 = `active/Agent.md` 第一章、第五章，本命令不复述。本命令只加一条：体检（Step0）主控只看目录与规范形态，不读内容；codegraph 侦察归 architect。**两处例外**：体检可读 `active/Agent.md` 判断宪法版本（只为判版本形态，不是 `src/`、不是 L3）；风格门可读 `active/global/status.md`「风格：」行（该行缺失时才回退读 `active/global/design.md` 第0章 状态行；只读状态，不读数值与内容）。

### 铁律 3：codegraph 只准校准 L3，永不许生成 L1 / L2 / L4
本命令最易踩的坑 —— **迭代场景下代码已存在，会本能地「读代码推需求」，那是需求层被实现层反向污染**。谁能用 codegraph、产出能流向哪里，单一出处 = `active/Agent.md` codegraph 权限矩阵，本命令不复述。本命令的落点：codegraph 只由 architect 使用；新需求的逻辑只能从【pm 与主人的对话】长出来，页面与原型只能从【uiux 与主人的对话】长出来。

> 结构上的保证：pm 全程不接触代码；代码事实只能以「业务语言的冲突描述」经主控原样问主人，再由主人的话回到 pm，永远不会作为「需求建议」流向 pm。

### 铁律 4：契约漂移禁沉默
architect 撞出「代码 ≠ 对应模块 `active/modules/<模块码>-<中文名>/api.md` / `data.md` 契约」时，**立即交回主控，逐条请主人二选一**：改代码回归契约 / 修契约并记录。禁止默默按代码算、也禁止默默按契约算。

### 铁律 5：机器永不因等主人而停，单队列逐题
pm / uiux / architect 异步工作，各自把模糊点或冲突 `offer` 进队列；主控每次只向主人提出一个就绪的问题。未答的问题不挡路：机器按默认值继续写，默认项标「待确认」；回答只影响一个模块 → 该角色就地改写那一小节，回答改了模块边界 → `invalidate` 作废受影响问题并重做相关模块。**问题个数没有上限**，影响模块边界的排最前。主控不轮询、不同步等待其他 agent。提问队列用法（`offer --module --scope --default` / `next` / `answer --changed-default` / `invalidate --modules` / `pending`）与「主控只在节点说话」的唯一出处 = `active/Agent.md` 第五章。

队列机械操作只用 `scripts/plan-queue.mjs`：候选问题 `offer`，需求稳定 `ready-prd`，页面摘要就绪 `ready-ux`，取下一问 `next`，主人回答后 `answer`，局部作废 `invalidate`，需求基线改变时先 `reset` 清空旧问题与依赖状态；主控不手编 JSON。

### 铁律 6：禁塞单一文件，越权红线
⛔ 禁止把所有产出一股脑写进 `active/global/prd.md` 或任一模块 `prd.md`。按内容性质路由到对应层文件；每个 active 文件的唯一写者与禁写边界只看 `active/Agent.md` 第二章、第三章，本命令不抄副本。主控只写 `status.md`，不改 `Agent.md`、`gates.md`、`bugs.md`、src 或测试目录；已锁 `design.md` 只能按本命令免门档补构图，其余视觉修改回 `plan-uiux`。

### 铁律 7：启动即并行，pm 先行，其余按模块流水追
规范预检（只跑脚本）之后，同一条消息并发创建 pm / uiux / architect 三个持久 agent，只创建这一次。pm 立即工作；uiux 与 architect 读完预热包后，architect 趁空闲做不依赖页面的代码侦察，待 pm 交出受影响模块清单即开始。三者按模块流水各自写入；architect 的 project / data / api 三件只依赖 prd，可与 uiux 并行，tasks 的前端任务行等 ux 页面清单到达后再补（⛔ 不阻塞其余三件，页面清单长期缺失则挂起并在报告说明）；architect ⛔ 不读 design.md。读规格也按模块切片：只读「目录 + 当前模块 / 页面目录」，按目录命中（`active/modules/<模块码>-*` / `active/pages/<页码>-*`），经 `context-pack.mjs --stage module --module <模块码> --page <页码>` 产出的切片包（规则单一出处 = `active/Agent.md` 第四章第 11 条），⛔ 不整份读 prd / ux / api / data。
> **多实例边界**：以上「只创建这一次」指三个**主实例**；主实例先定稿全局文件，再按文件另派工作实例（pm 按模块 / uiux 按页）。实例拆分、并发上限、失败挂起与回退的唯一出处 = `skills/cc-code/references/modules.md` 第十章，本命令不复述。

> **视觉门两端同源**：规划与执行器都按 `status.md`「风格：」行判，缺失时才回退 `design.md` 第0章；状态映射唯一出处 = `templates/design.md` 第0.2节，本命令只在 第三章 写一次流程路由。

---

## 一、生命周期总览

```
触发 /cc-code:plan-feature "<新需求>"
  │
Step0 规范体检门（主控只跑脚本，不读内容）
  │     node "$CLAUDE_PLUGIN_ROOT/scripts/spec-lint.mjs" "$(pwd)" --mode draft
  │     目录形态偏离 → ⛔停手，要求主人自己先跑 /cc-code:init（主控不代跑）
  │     宪法为旧版   → ⚠️只提醒主人自己跑 /cc-code:init，不阻断；⛔ 主控不代跑 init、不改任何 active 文件
  │     有前端但风格未锁 → ⚠️ 记一条提醒（不阻断）：本次若涉及页面，开工前按 `status.md`「风格：」补门（未锁 → plan-uiux；已定未实现 → agent-uiux）
  │
Step1 任务分支判定（第一次写 active 之前；分支本身留到 Step6 对账通过后才建；规则见下方「任务分支」一节）
  │     主控跑 team-check.sh branch plan-feature <内容短名>，照抄 ACTION：
  │       new  → 按 PREP 回到主干基线（none：pull 只快进；detach：fetch 后游离到主干顶端），此时不建分支 → 继续
  │       keep → 沿用当前分支（COMMIT_PREV=yes 时先把上一任务已存在的改动提交一次）→ 继续
  │       stop → 原话告知主人 REASON，本次不写入
  │
Step2 脚本准备并同消息并发创建三个持久 agent
  │     node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-feature --role pm --stage requirements --mode feature --project "$(pwd)" --print
  │     node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-feature --role uiux --stage bootstrap --mode feature --project "$(pwd)" --print
  │     node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-feature --role architect --stage bootstrap --mode feature --project "$(pwd)" --print
  │     pm：读需求包 + 新需求原文；uiux、architect 读预热包，architect 趁空闲做不依赖页面的代码侦察；后两者回一行 READY，不问主人
  │
Step3 pm 先交「受影响模块清单」（三态判定 + 冲突源 1~5），经 spec-write 写入 prd，主控 plan-queue ready-prd
  │     同一条消息续接 uiux 与 architect
  │
Step4 按文件并行，三条线各写各的文件，机器不等主人（拆分、并发上限与失败挂起见 modules.md 第十章）
  │   ├─ pm        主实例先定受影响模块清单与契约卡三行元数据（契约卡交 architect 落盘）；随后按模块派工作实例写各模块 prd；三态、冲突逐条 offer 进队列；F 号由 spec-write next-batch 取；收尾做一次只读冲突扫描
  │   ├─ uiux      先判视觉门与新页两档；主实例出页面清单（ready-ux）；随后按页派工作实例写各页 ux；design.md 永远单实例（免门档构图也只由主实例补）
  │   └─ architect 代码侦察后，project / data / api 三件只依赖 prd 与 uiux 并行；tasks 前端行等页面清单到达后补（⛔ 不阻塞其余三件）
  │   每次写入都经 spec-write.mjs（内容只走标准输入），写后自动体检，只回违规项
  │
Step5 主控逐题把队列里就绪的问题交给主人（plan-queue next）；冲突硬门控与契约漂移同样走队列
  │     主人回答 → plan-queue answer → 原话续接给提问角色，就地改写受影响的小节
  │     未答的问题不挡路：机器按默认继续，默认项标「待确认」
  │
Step6 全部写完 → 脚本总对账（spec-lint draft；architect 跑 tasks-lint.sh 到 LINT=ok）
  │     对账通过且 Step1 是 new → 此时才 git switch -c <BRANCH>（已写好的 active 文件原样带到新分支；keep 不用建）
  │
Step7 主控更新 status.md（点名 F-n + 新断言号，下一步 = 「F-n 已规划未开发」，agent-feature 只认这一态）
  │      给主人一屏摘要：「我替你定了」清单 + 各模块一句话 + 仍待确认的问题；⛔ 不等批准
  │      → 直接调用 /cc-code:agent-feature 自动开工（⛔ 不再停下等主人敲命令；入口检查不过它会自己拒跑；
  │        运行中零提问，规格缺口挂起、结尾一次交人，规则见 `../cc-code/references/handoff.md` 第九章）
  │      结尾交人报告里 agent-feature 会附「当前分支 + 下一步建议」（检测 → 提交审查 → 上线）
```

---

## 一·五、任务分支（1.19.0，多人各持一条分支）

> 谁在做什么，看分支名就知道：`作者码/类型/内容-年月日`（如 `rongyeliu/feature/order-filter-261103`）。**卡就是这条分支**，不另建卡片文件。命名与判定规则唯一出处 = `scripts/team-check.sh branch`，本节只讲主控怎么走，⛔ 不复述规则。
> 时机：判定在体检之后、第一次写 active 之前；**分支本身在 Step6 对账通过后才建**（规划中途放弃的想法不留空分支）。主控在这一步的 git 权限见 `active/Agent.md` 第一章 的例外表。

```
 Step0 体检通过
   ▼
 主控跑 bash "$CLAUDE_PLUGIN_ROOT/scripts/team-check.sh" branch plan-feature <内容短名>
   │   <内容短名> = 需求一句话译成英文小写加连字符，≤20 字符
   ▼
 ACTION=？
   ├─ new  ─► 先按 PREP 回到主干基线（BASE = 主干名）：
   │            PREP=none   → 已在主干（含游离在主干顶端）：git pull origin <BASE>（只快进）
   │            PREP=detach → git fetch origin <BASE> → git switch --detach FETCH_HEAD
   │                          （游离不占用主干分支名；工作区干净已由脚本核过）
   │            拉取失败（断网 / 无远端 / 无法快进）→ 停，告知主人原因，本次不写入
   │            此时不建分支，继续 Step2 规划；Step6 对账通过后 git switch -c <BRANCH>
   ├─ keep ─► 不切分支，在当前分支继续（上一个任务还没交付，多个提交最后一起 pr）
   │            COMMIT_PREV=yes → 先把上一任务已存在的改动提交一次（不推送、不改文件内容）
   └─ stop ─► 原话告知主人 REASON，本次不写入（规划结论留在对话里，处理完再跑本命令）
   ▼
 继续 Step2
```

| 提交 | 规则 |
| :--- | :--- |
| 中间提交说明 | `feat(<范围>): <上一任务一句话>`，沿用 `skills/pr/references/mr-template.md` 的 commit 格式，不带决策日志 |
| 中间提交不推送 | 只有 `/cc-code:pr` 才推送 |
| 密钥 | 中间提交前同样过 `pr` 的密钥检查（只看文件名与真实凭据形态的长串，命中即停） |
| 不是 git 仓库 / 没有远端 | `team-check.sh` 会给 `stop`，告知主人先 `git init` 并配置远端 |
| 「已合并」的判据 | 满足任一条：① 本分支已被主干包含（普通合并）；② 本分支曾推送过、现在远端已不存在（压缩合并或合并时勾了删除分支）。第 ② 条的边界：推送后被人在远端直接删掉但没合并，也会被当成已处理——此时用 `git branch -a` 自查即可 |
| 刚从主干切出、还没有任何新提交 | 不算「已合并」，按「上一个任务还没交付」处理（继续用这条分支） |

## 二、冲突回流（architect → pm / uiux → architect）

architect 在技术阶段发现需求写不通（代码已有等价实现而 prd 当新增、契约冲突无法共存、选了「放弃 / 延后」需要改需求），**不许自行改需求**：

```
architect 交回「需求冲突」（只用业务语言，不带技术细节）
     ↓
主控放进提问队列（影响模块边界的排最前），机器不停，其余模块按默认继续
     ↓
主人回答
     ↓
主人原话 ──原样──► 原来那个 pm（续接，保留全部记忆）
     ↓
pm 就地改写 prd 对应模块小节（spec-write），并交回「修订摘要」（业务语言）
     ↓
修订涉及页面 / 布局 / 已锁视觉规格？
     ├─ 是 ──► 修订摘要原样续接给原来那个 uiux，uiux 就地改写 ux 对应页面小节
     └─ 否 ──► 跳过 uiux
     ↓
主控把修订摘要原样续接给 architect，architect 就地改写 L3 对应小节
```

> 写入顺序仍是先 pm 后 uiux 后 architect。若修订碰到已锁 `design.md` 的数值 / 组件 / 视觉母题 → 不在本命令改，走「回门档」转 `plan-uiux`（模式二）。

---

## 三、Step0 规范体检门与 architect 侦察分工

### 规范体检（主控做，只看形态）

以**插件规范为唯一标尺**，项目 `.cc-code/` 的形态不作为依据。

| 体检项 | 判据 | 命中时的动作 |
| --- | --- | --- |
| 目录形态 | `active/global/` 下 prd / project / status 齐备，`active/modules/`、`active/pages/` 目录存在 | 缺项 → ⛔ 停手（见下） |
| 宪法版本 | 项目 `active/Agent.md` 不再有「当前激活角色」字段，且角色条目齐全（pm / architect / dev / checker / uiux / curator） | 仍是旧版 → ⚠️ **只提醒主人自己跑 `/cc-code:init`**，不阻断，本次按插件规范推进；⛔ 主控不得代跑 init、不得为补救体检结果改任何 active 文件（`status.md` 仍只在 Step4 / Step10 按本命令写坐标） |
| 风格门 | 有前端（`active/global/ux-flow.md` 第1.1节 前端形态表有任一非「无前端」的端）且 `active/global/status.md`「风格：」≠ **已锁** | ⚠️ 只提醒不阻断（与执行器开工视觉门同源，status 优先）：本次需求涉及页面 → 按状态补门——`未锁` → 跑 `/cc-code:plan-uiux`；`已定未实现` → 跑 `/cc-code:agent-uiux`；`已锁` → 不提醒；纯后端需求 → 放行并标「视觉：不适用（纯后端）」。`status.md` 该行缺失 → 回退看 `active/global/design.md` 第0章；老项目无 `design.md` → 首次开工可走一次性冷启动豁免（由执行器发放、只用一次），建议先跑 `plan-uiux` 补锁 |

> 风格门只看 `status.md`「风格：」行（该行缺失时才回退看 `design.md` 第0章），⛔ 主控不读 `design.md` 内容、不判审美；「本次是否涉及页面」由 uiux 在 Step4 判（见第四节）。

提醒话术（命中即报，只报一次，不啰嗦；升级由主人自己触发，主控绝不顺手代劳）：

```
⚠️ 本项目 .cc-code 为旧版形态，缺 <项>。
   建议：/plugin update cc-code  →  请你自己重跑 /cc-code:init 升级
   本次规划仍按插件规范推进。
```

**目录形态偏离 → 停手**（防写坏文件）：

```
规范路径缺失（如无 `active/global/prd.md`、无 `active/global/ux-flow.md` 页面清单、`active/modules/<模块码>/` 或 `active/pages/<页码>/` 目录缺项、L3 契约文件缺项）
  ⛔ 停：「规范路径 <X> 不存在，请先跑 /cc-code:init 归正目录形态，
          否则增量章节会落错文件造成版本冲突。」
  → 仅当主人明示「就落 <实际文件>」才落——由对应写者 agent（pm / uiux / architect）落，主控不自己写；落完再提醒一次升级
```

### architect 代码侦察（技术阶段第一件事，主控不参与）

> 侦察哪几路、各回答什么、产出流向哪、索引新鲜度保险、`affected` 返回空的处置、契约漂移二选一的块格式，单一出处 = `agents/architect.md` 增量侦察一节；codegraph 权限与边界单一出处 = `active/Agent.md` codegraph 权限矩阵。本命令不复述，只守铁律 3：代码事实一个字都不许流向 L1 / L2 / L4。

---

## 四、需求判定与冲突源

### 需求逐点三态（pm 判业务侧，uiux 判页面侧，文档层）

每个需求点必须落进一格，**禁悬空、禁一点跨两格**（跨了就是需求点没拆够，先拆）。pm 只判自己读得到的 prd 侧（冲突源 1~5）；页面、布局与已锁视觉规格侧（冲突源 6 / 9）由 uiux 在 Step4 用同一套三态判。

```
┌──────────────┬─────────────────────────────────────────────┐
│ ✅ 文档已有   │ prd / ux / design 已有等价规则                 │
│              │ → 报「已有，位置 <文件 第几章>」，问主人是否改口径│
├──────────────┼─────────────────────────────────────────────┤
│ ⚪ 未覆盖无冲突│ 不与任何已验收断言 / 规则 / Out of Scope 抵触  │
│              │ → 直接进新增逻辑                             │
├──────────────┼─────────────────────────────────────────────┤
│ ⛔ 未覆盖有冲突│ 与下表冲突源任一抵触 → 押进冲突硬门控           │
└──────────────┴─────────────────────────────────────────────┘
```

> 「代码是否已实现」是代码事实，由 architect 在技术阶段补；与 prd 判定不一致时走冲突回流。

### 冲突源必扫九处，一处不许跳

| # | 冲突源 | 在哪查 | 层 | 谁扫 |
| --- | --- | --- | --- | --- |
| 1 | 已验收模块及其断言 | `active/global/prd.md` 模块清单状态列（✅ 已验收）+ 本次涉及模块 `modules/<模块码>/prd.md` 断言表 | L1 | pm |
| 2 | 模块核心规则 R | 对应模块 `active/modules/<模块码>-<中文名>/prd.md` 逐模块规格 | L1 | pm |
| 3 | 全局规则 G | `active/global/prd.md` 全局规则 | L1 | pm |
| 4 | 明确不做 | `active/global/prd.md` Out of Scope | L1 | pm |
| 5 | 已作废/已删功能 | `backup/retired/global/prd.md` 与 `backup/retired/modules/<模块码>/prd.md` 原文 —— ⛔ active 里不留作废条目 | L1 | pm |
| 6 | 交互五态与断点布局 | `active/pages/<页码>-<页面名>/ux.md` 五态矩阵、页面布局与断点变化 | L2 | uiux |
| 7 | 数据契约 | `active/modules/<模块码>-<中文名>/data.md` interface ↔ DB 列 | L3 | architect |
| 8 | 接口契约 + 架构决策 | `active/modules/<模块码>-<中文名>/api.md` / `active/global/project.md` Needs Decision | L3 | architect |
| 9 | 已锁视觉规格 | `active/global/design.md` 第二章~第八章（数值、组件长相）、第十章（页面构图） | L2 | uiux |

### 冲突硬门控（pm 摆 1~5，uiux 摆 6 / 9，architect 摆 7~8；一次一条，四选一）

**未拿到裁决禁止出本阶段。** 主控把下面这个块原样展示，不改一个字：

```
⛔ 冲突 n/N 待裁决
   旧：<来源文件 第几章> <旧值原文>
   新：<需求点>
   四选一：
    [1] 以新替旧 → 旧内容整行原文搬 backup/retired/<源文件名>.md + 注明被谁取代，绝不重排绝不复用
    [2] 新旧共存 → 必须给出可判真假的分支判据，模糊判据不算裁决
    [3] 放弃新需求 → 本条移出范围，写进 prd.md Out of Scope
    [4] 延后       → 写进 prd.md Out of Scope 小节并标「延后」，不进本次断言
```

> 技术阶段（冲突源 7~8）若主人选 [3] / [4]，等于改需求，走第二节冲突回流让 pm 改 prd。页面侧（冲突源 6 / 9）选 [3] / [4] 同理，由 uiux 的修订摘要回流 pm。

### 新页版式两档（本命令唯一出处）

新页（或改版页面）在 Step4 由 uiux 判档；判据只有一条：**是否引入已锁设计规格之外的新东西**。

| 档 | 条件 | 怎么办 |
| --- | --- | --- |
| **免门档** | 新页只用已锁数值、已锁组件、已知构图范式（只是补一页，不引入新的视觉母题） | uiux 直接补对应 `pages/<页码>-<页面名>/ux.md`（新页新目录）与 `global/design.md` 第十章 构图；登记进本次改动范围（`backup/change-log.md` 一行 + `active/global/status.md` 点名 F-n），⛔ 不重走视觉门 |
| **回门档** | 引入新数值、新组件或新视觉母题（新色板 / 新字体 / 新圆角阴影阶 / 新组件长相 / 新构图母题） | ⛔ 主控停本命令的这部分：交回主人，转 `/cc-code:plan-uiux`（模式二）走「定了」；回来后再继续技术阶段 |

> 锁定后 `design.md` 只能经 `plan-uiux` 改；本命令在免门档只补 第十章 构图，⛔ 不写任何视觉数值。换主风格 skill = 换方向 = 回门档。

---

## 五、落盘路由表（唯一权责边界）

### ⛔ 落盘第一纪律：就地收敛，禁追加章节

> 规则单一出处 = `active/Agent.md` 第四章第 5 条（就地更新 + 搬运归档），本命令不复述；落盘的 agent 自己执行。增量场景只补三条：

| 增量专属约定 | 说明 |
| --- | --- |
| 过程产物不落盘 | 三态判定、冲突收敛、差异表的现状态都是对话内即用即弃；留痕 = `backup/change-log.md` 追加 1 行（⛔ active 文件内不留台账，⛔ 不新开 `## 增量 F-n` 章节） |
| 新断言续编 | 业务断言续编进本次涉及模块的 `modules/<模块码>/prd.md` 断言表（`A-<模块码>-<序>`）；交互五态 U 序列续编进 `pages/<页码>/ux.md` 对应页面的五态矩阵，编号永久稳定 |
| 落盘剥残留 | 就地改写时同步剥掉该文件内的历史残留：章节标题 `（F-n，日期）` 戳记、行内 `★ F-n：` 标记、「触发根因 / 就地收敛说明 / 主人裁决 D-n」过程引言、文末「编号续编（F-n）」台账注释、指向 `docs/plans/` 过程文档的指针行。作废内容原文整行搬 `backup/retired/<源文件镜像路径>.md` 再移除。落盘后自查 `grep -nE "★ F-|（F-[0-9]|触发根因|主人裁决|编号续编" .cc-code/active/global/*.md .cc-code/active/modules/*/*.md .cc-code/active/pages/*/*.md`，命中即回刀剥净 |

### 落哪个文件、谁写

> 谁能读写哪个文件，单一出处 = `active/Agent.md` 第二章 / 第三章，下表只列本命令会落盘的行。

| 层 | 规范文件 | 唯一写者 | 落什么（**就地改写**） | 绝不写 |
| --- | --- | --- | --- | --- |
| **L1** | `active/global/prd.md` + 各模块 `active/modules/<模块码>-<中文名>/prd.md` | pm | 全局：需求摘要 / 模块清单 / 全局规则 / 不做清单（就地改写）；模块：模块规则（改写对应模块小节）· 验收断言 `A-<模块码>-<序>` 续编进本模块断言表 · 业务状态机 | 页面结构、ASCII 原型、色值字体、字段类型、接口参数、**增量章节** |
| **L2** | `active/pages/<页码>-<页面名>/ux.md` + `active/global/ux-flow.md` | **uiux** | 页面文件：页面结构（新页新目录）· ASCII 布局原型 · 可交互元素 testid · 交互五态矩阵 U 序列续编 · 断点布局 · 边界；全局文件：前端形态表 / 页面清单 / 跨页流转（只留**目标态**） | 业务规则、字段类型、**色值 / 字体 / 圆角 / 阴影 / 样式实现**、**增量章节** |
| **L2** | `active/global/design.md` | **uiux** | 仅**免门档**：第十章 页面构图就地补，并登记进本次改动范围 | ⛔ 锁后任何视觉数值 / 组件 / 母题（→ 回 `plan-uiux` 模式二）；**增量章节** |
| **L3** | `active/global/project.md` | architect | 架构决策 · 技术选型 · 目录 · 第一章第1节 家族 · 第六章 视觉检查基建 · 第六章第1节 模块归属表（模块码 / 只准写 / 依赖，按新增或受影响模块就地改写） | 需求、线框、视觉审美值、**增量章节** |
| **L3** | `active/global/tasks.md` | architect | 本 F-n 的任务行（任务号 `T-<模块码>-<序>`，模块列只准写 prd 模块码或「公共」；pr 时脚本把「完成」行搬 `backup/retired/global/tasks.md`，architect 不手搬旧行；拆不出多模块就不拆——单模块也要有任务行） | 需求、线框、视觉审美值、任务状态（状态列由脚本改）、**增量章节** |
| **L3** | 各模块 `active/modules/<模块码>-<中文名>/data.md` | architect | 数据契约（改写该 interface / 该表小节） | 需求、线框、**增量章节** |
| **L3** | 各模块 `active/modules/<模块码>-<中文名>/api.md` + `active/global/api.md` | architect | method / path / 入参 / 出参 / 错误码（改写该 path 小节）；全局约定 / 错误码 / 覆盖总表改写 `global/api.md` | 需求、线框、验收断言、**增量章节** |
| L0 | `active/global/status.md` | 主控 | 坐标 + 下一步（**点名 F-n + 新断言号**；pm 落盘后写「需求已落盘，技术待规划」，architect 落盘后才改「已规划未开发」，agent-feature 的增量定位只认后者）·「风格：」行仅在出现未锁 / 无前端时按现状写 | 里程碑（落 `backup/milestone-log.md`，agent-feature 完成后才写） |
| `backup/change-log.md` | — | 各落盘 agent 各追加自己那批的行 | F 号 / 日期 / 层 / 文件 / 模块 / 改了什么 / 裁决 / 详情 | 改写已有行 |

> 其余文件（`Agent.md`、`gates.md`、`bugs.md`、`src/`、测试目录）本命令一概不碰，归属见 `Agent.md` 第二章。

**判据速查：** 能脱离界面存在的 → L1；页面结构、交互与布局 → L2 `ux.md`；换一套皮肤就会变的视觉数值与长相 → L2 `design.md`（锁后只经 `plan-uiux` 改）；只有工程师关心的 → L3；**回答「当时怎么决定的」→ 不落盘（change-log 一行留痕）**。

**增量批次号（F-n）：** pm 落盘前跑 `node "$CLAUDE_PLUGIN_ROOT/scripts/spec-write.mjs" "$(pwd)" next-batch --role pm`，由脚本读取 `backup/change-log.md` 的全局最大 `F-n` 并取下一号（⛔ 不再由 LLM 只扫 L1 行）；pm 把 F 号与新断言号回报主控，主控写进 `status.md`，uiux 与 architect 从 status 读到同一个 F 号。同一需求在所有命中文件用同一个 F 号，`change-log.md` 一行即跨文件追溯链。⭐1.19.0 起 `change-log.md` 与 `status.md` 都是本机文件，F 号只是**本机**把同一次落盘串起来的批次号，**不再承担跨人唯一性**；跨人的唯一标识是任务分支名与断言号 / 任务号里的模块码（见「任务分支」一节与 `Agent.md` 第四章第 8 条）。

> ⚠️ **台账不是章节**：台账是 `backup/change-log.md` 全局流水表（列结构见 `Agent.md` 归档规范），每次增量只加**一行 / 每批**。

**三件套的落盘去向（避免重复，守 DRY）：**

| 三件套 | 落哪 | 说明 |
| --- | --- | --- |
| ① 逻辑图 · 业务状态机 | `prd.md`（**改写**对应模块状态机段） | pm |
| ① 逻辑图 · 页面流转 | `ux.md`（**改写**对应跨页流转与五态段） | uiux |
| ② 原型双联 · **目标态**（ASCII） | `ux.md`（**覆盖**原页面原型） | uiux，只留目标态 |
| ② 构图补充 · **目标态** | `design.md` 第十章（**改写**该页构图行） | uiux，仅免门档 |
| ② 原型双联 · **现状态** | ⛔ 不落盘 | 服务当轮对话裁决，裁决完即弃 |
| ③ 差异表 / 冲突收敛表 | ⛔ 不落盘 | 落盘结果已体现为 active 就地改写 + change-log 一行 |

---

## 六、任务说明（轮次表）

任务说明的固定格式（读哪些文件 + 主人原话 + 本轮要交回什么，不夹带主控的理解与任何技术内容）单一出处 = `active/Agent.md` 第五章，本命令不复述，只列各轮「读什么、交回什么」：

| 轮次 | 读哪些文件 | 本轮要交回什么 |
| --- | --- | --- |
| 启动 pm | 生成器产出的需求上下文包 + 新需求原文 | 受影响模块清单；逐模块写入 prd 并回报；或一个问题 / 一条冲突 |
| 启动 uiux（预热） | 生成器产出的 uiux 预热包（含稳定现有 ux / design 的必要小节） | 一行 READY；不问主人、不写文件；收到模块清单后才开工 |
| 启动 architect（预热） | 生成器产出的技术预热包 + 通用代码事实 | 一行 READY；不问主人、不写文件；空闲时做不依赖页面的代码侦察 |
| 续接 pm | 原上下文 + 主人原话 | 逐模块写入 prd，附 F 号与新断言号；或下一个问题 / 冲突 |
| 续接 uiux（模块清单后） | 原预热上下文 + 模块清单；之后读该模块在 prd 里刚写入的那一节 | 视觉门结果；页面清单；逐模块写入 ux / design 构图；或一个页面问题 / 冲突 |
| 续接 architect（模块清单后） | 原预热上下文 + 模块清单 | 代码现状、爆炸半径与 project / data / api 三件已并行写入；或一个技术问题 |
| 续接 architect（页面清单到达后补 tasks） | 原上下文 + uiux 页面清单；读已写入的 ux 对应模块节 | tasks.md 的前端任务行补齐（其余三件早已落盘，⛔ 不阻塞），附 LINT 行 |

> 三个角色只在启动时各创建一次；后续全部 SendMessage 续接原实例。经验读取与「采纳经验」规则见 `active/Agent.md` 第四章第 7 条；architect 写完后按该协议后台派 curator。

---

## 七、出关两门（缺一不进入自动开工）

| 门 | 阶段 | 判据 |
| --- | --- | --- |
| 门 A | 需求与页面侧 | 每个需求点已落三态格；冲突源 1~5 由 pm、6 / 9 由 uiux 扫完，已得主人四选一裁决，或已按默认写入并标「待确认」；视觉门已判（按 status「风格：」：涉及页面且未锁 → 已停并转 `plan-uiux`；已定未实现 → 已停并转 `agent-uiux`；纯后端 → 已标不适用）；新页版式已判档（免门档登记 / 回门档已转）；差异表需求侧与页面侧每行填了「落盘文件」+「写者 agent」，无空格 |
| 门 B | 技术侧 | 契约漂移与冲突源 7~8 均已拿到主人裁决，或已按默认写入并标「待确认」；差异表技术列（爆炸半径 / 测试影响）与落盘列无空格 |
| 通顺（两门共用） | 各角色 | 本次涉及的小节都有具体结论，默认项已进「我替你定了」；定义见 `active/Agent.md` 第四章第 10 条 |

> 门是否过由 pm / uiux / architect 各自判自己那部分，交回「已通顺」即视为过；主控不替它们核对内容。**没有批准动作**：冲突裁决与逐点交谈本身就是主人的确认，写入即定稿；「待确认」项主人回答后就地改写。

---

## 八、与 `plan-mvp` 的分工

| 维度 | `plan-mvp` | `plan-feature`（本 skill） |
| --- | --- | --- |
| 场景 | 0→1 定 MVP 全量 | MVP 已交付，功能迭代 |
| 基线 | pm 读 status / prd | pm 锁 status + prd 模块状态 + 断言最大号 |
| 代码理解 | architect 表层探测 | architect 代码侦察四路（受铁律 3 约束） |
| 冲突处理 | 无（首版无历史） | 九处冲突源 + 逐条硬门控裁决 |
| 契约漂移 | 不涉及 | 撞出即停，逐条二选一 |
| 产出 | 覆写 `prd.md`（旧版归档 `backup/`） | **就地更新**命中层文件对应小节 + 过期内容搬 `backup/retired/` + `backup/change-log.md` 每批 1 行 |
| 落盘层 | L1 + L2 + L3 全量 | L1 + L2 + L3 动态命中 |
| 角色 | 启动三者，pm 先行，uiux ∥ architect 按模块追 | 启动三者，pm 先行，uiux ∥ architect 按模块追（同样不设批准） |
| 断言 | A-<模块码>-<序> 全新；U 全新 | A 序列续编进各模块断言表；U 序列续编进 `pages/<页码>/ux.md` 对应页面的五态矩阵 |
| 视觉 | ux 全量写；design 留给 `plan-uiux` | 新页版式两档（免门档登记 / 回门档转 `plan-uiux`） |
| 出关 | 逻辑 + 配置通顺 | 通顺 **且** 冲突已裁决或已标「待确认」（写入即定稿） |

---

## 九、唯一出处

| 内容 | 出处 |
| --- | --- |
| 主控权限、单写者、角色读写边界 | `active/Agent.md` 第一章、第二章、第三章 |
| codegraph 权限 | `active/Agent.md` codegraph 权限矩阵 |
| 任务格式与调度 | `templates/tasks.md`、`scripts/tasks-plan.sh`、`references/modules.md` |
| 规划阶段的实例拆分与按文件并行 | `references/modules.md` 第十章 |
| 视觉状态映射 | `templates/design.md` 第0.2节（本命令 第三章 只写流程路由） |
| 任务分支判定 | `scripts/team-check.sh` |
| 对主人说话与执行交人 | `active/Agent.md` 第四章第 6 条、`references/handoff.md` 第九章 |

---

## 十、与主线的关系

```
plan-feature（规划支线，边问边写）          cc-code 主线
──────────────────────                  ──────────────────────
体检 + 任务分支                            /cc-code:plan-mvp（0→1 规划）
pm 受影响模块清单 + 三态 + 冲突              /cc-code:agent-mvp（0→1 执行）
uiux 视觉门 + 两档判档 + 页面                  └─ dev 一次完整实现
architect 侦察 + 契约
  各自按模块写入；主人回答随时到达，就地改写
status.md 点名 F-n + 断言 ────────────►  /cc-code:agent-feature（增量执行：
                                          增量定位 → dev 一次完整实现；运行中零提问）
```

> 已锁风格但还没实现（`status.md`「风格：」= 已定未实现）时，先走 `/cc-code:agent-uiux`；本次要新页且回门档 → 先走 `/cc-code:plan-uiux`（模式二）。

---

## 十一、触发后首步动作

⭐ **第一个动作：跑 Step0 的规范体检脚本。** 不进规划模式，不先读 `active/global/prd.md` / `active/pages/*/ux.md` 全文。体检通过后按「任务分支」一节切分支，再按 Step2 起跑。
