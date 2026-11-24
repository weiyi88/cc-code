---
name: plan-uiux
description: 先把前端风格定下来：出数值表与关键页构图，静态自检全过就直接锁定并往下跑，不等你；想看样板板或要改版，随时说
allowed-tools: Read, Write, Edit, Agent, SendMessage, Skill
disable-model-invocation: true
---

# /cc-code:plan-uiux — 风格定稿与改版编排器（两种模式，一个视觉门）

> **定位：出「设计规格（数值表 + 关键页 ASCII 图）」，样板板按需才出，不是画原型、不是写项目代码。** 本命令由主控编排、`uiux` agent 执行；主控只传话，不写 `active/global/design.md`、不写 `.cc-code/design/`、不做任何设计判断。
> **视觉门（1.25.0 起不阻塞）：** 默认不开浏览器、不渲染样板板——uiux 出 `active/global/design.md` 数值表与关键页 ASCII 图，经静态自检（spec-lint + ui-check）全过后**直接锁定**并自动接执行命令（模式一 → `agent-mvp`；模式二 → `agent-uiux`），摘要里写明「已按默认锁定、想看效果说一声、想改走模式二」。主人随时可以回「看样板板」（按需渲染一次）或「改」（走模式二）；⛔ 主控不因等主人而停。
> **规则唯一出处**：视觉规则、规则号与锁定前自检组 = `skills/cc-code/references/ui-gates.md`；形态、默认栈、家族、三旋钮、灵感配额、原话翻译 = `skills/cc-code/references/frontend-forms.md`；`design.md` 章节结构 = `templates/design.md`（生成项目里的 `.cc-code/active/global/design.md`）。本命令只写编排纪律，⛔ 不复述规则内容。

## 一、定位

| 项 | 说明 |
| --- | --- |
| 解决什么 | 把「这个项目长什么样」定成可判的规格：全项目一份 `active/global/design.md` + 一套看得见的风格样板板 |
| 不解决什么 | 业务逻辑与页面清单（`plan-mvp` / `plan-feature` 管）、项目代码与主题生成（`agent-mvp` / `agent-uiux` 管）、验收判词（不在本命令范围） |
| 前置 | 有前端；`active/global/ux-flow.md` 已有前端形态表与页面清单（`plan-mvp` / `plan-feature` 由 uiux 落盘）；`active/global/project.md` 第一章第1节 已登记前端组件库家族与主题入口（缺失 → 停下交回主控，先由 architect 补，⛔ 不猜家族） |
| 产出 | `.cc-code/active/global/design.md`（第0章 状态行 + 第一章~第十一章 + 附录）；方向卡与风格样板板（含截图）**仅在主人要看时**才出，放 `.cc-code/design/` |
| 配对 | 模式一 → `/cc-code:agent-mvp`（先做「公共」任务）；模式二 → `/cc-code:agent-uiux` |
| 出场 | 只在 `plan-mvp` / `plan-feature` / 本命令；⛔ 不出现在任何 `agent-*` 命令里 |

## 二、两种模式与入口分流

```
入口（主控只读 status 的「风格：」行与坐标，不读 ux.md / design.md 内容）
   ├─「无前端」─────────────────────────────────► 不跑本命令（design.md 已写「不适用（无前端）」）
   ├─「未锁」/「未锁（冷启动豁免）」──────────────► 模式一 定风格
   ├─「已锁」，主人要改长相 ─────────────────────► 模式二 改版
   ├─「已定未实现」──────────────────────────────► 不重复定风格：走 /cc-code:agent-uiux
   └─ 该行缺失 ──────────────────────────────────► 先派 uiux 按 design.md 第0章 补齐 status 行，再按上面重判
```

| 模式 | 什么时候用 | 谁先动 | 结束状态 | 接下来 |
| --- | --- | --- | --- | --- |
| **模式一 定风格** | 项目还没有锁定的设计规格 | uiux | `active/global/design.md` = 已锁定（写日期） | `agent-mvp`（开工检查 `global/design.md`「已锁定」，先做「公共」任务） |
| **模式二 改版** | 已锁定，主人要改长相 | uiux | `active/global/design.md` = 改版待实现（写本次范围） | `agent-uiux` |

> 模式由 `active/global/status.md`「风格：」决定，⛔ 不靠主控猜、不靠对话记忆；它与 `active/global/design.md` 第0章 的一一对应关系单一出处 = `templates/design.md` 第0.2节，本命令不复述。主控 ⛔ 不读 `global/design.md` 数值内容。
> **团队名单守卫（1.19.0）**：启动第一步跑 `bash "$CLAUDE_PLUGIN_ROOT/scripts/team-check.sh" role 设计负责人`；`ROLE=denied` → 原话告知主人（找名单里的设计负责人处理），⛔ 本次不开工；`ROLE=open`（没有 `team.md`）或 `ROLE=ok` → 放行。规则唯一出处 = `active/Agent.md` 第四章第 9 条。分支约定（1.27.7）：全流程零 git 动作——不切、不建任务分支，沿用当前所在分支。

## 三、与 `pages/<页码>-<页面名>/ux.md` + `global/ux-flow.md` 的分工（SSOT，零重叠）

```
  ux.md（行为 + 布局半边，uiux 写）           design.md（风格与长相，uiux 写）
  ───────────────────────────────           ─────────────────────────────
  前端形态表（按端一行）                       色彩 / 字体与排版
  页面清单 / ASCII 布局原型                    间距与栅格 / 形状与深度
  可交互元素 testid / 交互五态                  动效 / 图标与图像 / 组件长相
  断点布局变化 / 跨页流转                       各端主题映射 / 页面构图
```

- **判据一句话**：换一套皮肤仍然成立 → `pages/<页码>/ux.md` 与 `global/ux-flow.md`；换皮肤就会变 → `global/design.md`。
- ⛔ 页面 `ux.md` 不出现任何色值、字体、圆角、阴影、样式实现；⛔ `global/design.md` 不写页面结构、testid、交互五态、流转。
- 本命令只在模式二允许 uiux 微调 `pages/<页码>/ux.md` 的**布局段**（ASCII 原型、断点）；碰流转 / 五态 / 接口 → 停下交回主控，转 `pm` / `architect`。

## 四、铁律（违反任一即本次风格工作无效）

1. **视觉门不阻塞**：静态自检全过即锁定并开工；⛔ 不等主人、⛔ 不为锁定打开浏览器。主人事后要改，只走模式二。
2. **主控只传话、只写 status**：⛔ 主控不写 `active/global/design.md`、不写 `.cc-code/design/`、不做审美判断、不替主人选方向；本命令的产物一律派 `uiux`。
3. **一个项目只许一个主风格 skill**：数量、可选清单、冲突处理单一出处 = `skills/cc-code/references/frontend-forms.md` 第十三章；主人一次给了多个名字 → 主控原样问一句「只许一个，用哪个」。
4. **轮次可数，不许无限改**：同方向最多 3 轮；换方向一次、重计 3 轮；再不定停下交人（细则见 第五章第5节）。
5. **锁前自检全过才锁定**：自检查什么、什么组、什么时机 = `ui-gates.md`（「锁定前 · 自检」）；自检只跑静态脚本，修复轮只改数值表重跑脚本，⛔ 不为此重渲染样板板；⛔ 不拿主人的眼睛当自检工具。
6. **不做任何版本库操作**：本命令 ⛔ 不跑任何 git 命令；提交由主人自己决定。
7. **不发明判据**：A / U / V 编号各归其主（各模块 `prd.md` / `pages/<页码>/ux.md` / `global/gates.md`），本命令 ⛔ 不新建编号、⛔ 不写验收判词。
8. **单实例边界**：`global/design.md` 永远单实例写、⛔ 并行；本命令不按页派工作实例（页面的按页并行只在 `plan-mvp` / `plan-feature`）。规划阶段的主实例 / 工作实例拆分、并发上限、失败挂起与回退唯一出处 = `skills/cc-code/references/modules.md` 第十章，本命令不复述。

## 五、模式一 定风格

```
Step 0 入口
   主控只跑下列脚本，得到 uiux 当前模式的最小上下文包：
   node "$CLAUDE_PLUGIN_ROOT/scripts/spec-lint.mjs" "$(pwd)" --mode draft
   node "$CLAUDE_PLUGIN_ROOT/scripts/context-pack.mjs" --command plan-uiux --role uiux --stage bootstrap --mode mvp --project "$(pwd)" --print
   派一次 uiux（后续全程续接原实例，不重新创建）
   uiux 只读包内 ux.md 形态与页面清单、project.md 家族与主题入口、现有 design 及锁前规则片段
     ↓
Step 1 方向卡（仅在主人明确要看时，见 5.1）
   默认：⛔ 不出方向卡，直接按形态卡起步；营销 / 品牌类且主人没给方向时，用推荐那张并在摘要里写明
     ↓
Step 2 design.md 数值表（uiux 写，见 5.2）
   三旋钮先定；签名一招恰好 1 个；每个关键页给一张 ASCII 构图
     ↓
Step 3 锁定前自检（uiux，见 5.4）——只跑静态脚本
   spec-lint gate + ui-check gate；未过 → 就地改数值表重跑，≤3 轮
     ↓
Step 4 自检全过 → 直接锁定（见 5.6），不等主人
   uiux：design.md 第0章 状态改「已锁定」+ 日期；主控：status「风格：」= 已锁
     ↓
Step 5 摘要交主人（不等回复）：数值表要点 + 关键页 ASCII 图 + 「已按默认锁定，想看样板板说一声，想改走模式二」
   摘要按「固定输出」给三件套（原型图 = 关键页 ASCII；逻辑图只要逻辑；对比表格 = 改版前 / 改版后 / 影响面），结尾给完整版（含全生命周期图）；只展示，⛔ 不落盘
   主人回「看样板板」→ 续接同一个 uiux 渲染一次并截图（5.3），再交主人
     ↓
Step 6 分流：主控直接调用 /cc-code:agent-mvp 自动开工
   （先做「公共」任务：主题入口 + 全局框架 + 组件陈列页（不上线），做完即接着做业务任务，无复核无基线）
```

> **Step 编号只是本命令内部的步骤序号，⛔ 不是检查时机名。** 检查时机统一叫「锁定前」，单一出处 = `skills/cc-code/references/ui-gates.md`。

### 5.1 方向卡（什么时候要、给几张）

| 项 | 规则 |
| :--- | :--- |
| **要的情况** | 主人明确说要看方向卡；营销落地页 / 品牌类形态且主人没给方向时，不出卡，直接用推荐那张并在摘要里写明 |
| **不要的情况** | 主人已给参考图；主人已点名风格 skill；非营销 / 品牌类（SaaS、后台、文档）；模式二 |
| **给几张** | **推荐 1 + 对照 2**（共 3 张）；推荐那张写明推荐理由（业务语言） |
| **主人不说话** | 直接用推荐那张，⛔ 不连着追问，⛔ 不等 |
| **每张卡内容** | 方向名（一句人话）+ 1~3 张参考 + 一条借鉴句 + 三旋钮取值 + 主风格 skill 名 |
| **参考配额与借鉴句** | 单一出处 = `frontend-forms.md` 第九章；⛔ 参考图不入库；⛔ 禁用「高级感 / 氛围 / 质感 / 简洁 / 大气」 |
| **介质** | 参考板 / 图片即可；`pen` 只作可选介质，⛔ 不强制、⛔ 不作唯一载体 |

### 5.2 `active/global/design.md` 草稿

- 由 uiux 写 `.cc-code/active/global/design.md`，章节与表格结构以 `templates/design.md` 为准，本命令不复述。
- 主人可在命令后点名一个主风格 skill（如 `/cc-code:plan-uiux gpt-taste`）：名字是合法加载依据，原样写进任务单、由 uiux 自己加载；写了多个 → 只许一个，主控原样问一句「用哪个」。
- 三旋钮的取值与书写顺序以 `frontend-forms.md` 第五章 与 `templates/design.md` 第一章 为准，本命令不复述。
- 主风格 skill 只填 1 个；签名一招必须恰好 1 个。
- 只写「本项目是什么样」；⛔ 不写页面结构 / testid / 交互五态 / 家族版本号 / 主题入口（分别在 `pages/<页码>/ux.md`、`global/ux-flow.md`、`global/project.md` 第一章第1节）。
- 暗色方案按 `ui-gates.md` 的规则处理；不做暗色必须在附录 B 登记放行（只有主人能批）。

### 5.3 风格样板板规格（按需才出：主人回「看样板板」时渲染一次并截图，其余时候不渲染、不开浏览器）

| 项 | 规则 |
| :--- | :--- |
| 是什么 | **静态展示页**，用来让主人用眼睛判风格；⛔ 不是项目代码、⛔ 不上线、⛔ 不进构建 |
| 放哪 | `.cc-code/design/`（uiux 写；截图同目录） |
| 怎么渲染 | 用家族官方静态包渲染真实组件；shadcn 家族用同一套主题变量近似并**在页上标注「近似」** |
| 数据 | 固定样例数据，⛔ 不接后端、⛔ 不写占位假名（Lorem / John Doe / Acme） |
| 含几块 | 五块，缺一不算完整（见下） |

**必须含的五块内容**：

| # | 块 | 看什么 |
| :-- | :--- | :--- |
| 1 | 色板 | 中性色阶、品牌主色、唯一的强调色、四个语义色；亮暗两套并排 |
| 2 | 字号阶梯 | 每级字号 / 字重 / 行高 / 字距各一行，中文与数字各示例一句 |
| 3 | 间距与栅格 | 间距阶梯可视化 + 栅格列数与槽宽 + 最大宽度 |
| 4 | 关键组件各状态 | 按钮 / 输入 / 表格行 / 卡片 / 导航，各给默认、悬停、按下、聚焦、禁用、加载 |
| 5 | 一屏关键页 | 按命中 `active/pages/<页码>/ux.md` 的 ASCII 原型拼 1 屏该形态最关键页面（营销 = 首页，SaaS = 工作台，后台 = 列表页，文档 = 文章页） |

> 样板板同时是「签名一招」的展示位：全站只出现这一招，⛔ 不叠加第二招。

### 5.4 锁定前自检（静态档）

- 谁查：uiux 自己；**脚本只覆盖静态规则的一部分**（覆盖现状与缺口见 `ui-gates.md` 第三章，锁定记录必须如实写「脚本检查 N 条全过 + 另 M 条由 uiux 自查」）。先跑 `node "$CLAUDE_PLUGIN_ROOT/scripts/spec-lint.mjs" "$(pwd)" --mode gate` 与 `node "$CLAUDE_PLUGIN_ROOT/scripts/ui-check.mjs" "$(pwd)" --mode gate`，机械项只读取违规清单，不替脚本通读阈值。**规划期不开浏览器**：运行时几何 / axe / 截图比对类规则不在静态档，写进锁定记录「待陈列页产出后补跑」，⛔ 不得写成「全部通过」。
- 锁前规则号、静态档 / 运行时档的划分、语义 / 审美人判项与修复原则 = `ui-gates.md` 的「检查时机」；脚本未覆盖的静态语义项仍由 uiux 判断。
- 检查对象：`active/global/design.md` 数值表与各关键页 ASCII 构图。
- 结果写进 `active/global/design.md` 的锁定记录 + 本轮设计报告；⛔ 静态档阻断项未全过不锁定。
- 性能与截图基线**不在**本时机；执行器开工检查通过后先做「公共」任务（主题入口 + 全局框架 + 组件陈列页，不上线），陈列页产出后补跑运行时档，做完即接着做业务任务，无基线。
- **自检修复轮 ≤3 轮**（回路顺序与上限细则单一出处 = `agents/uiux.md` 第七节）：只改数值表重跑静态脚本，不重渲染。uiux 交回「超限未过」时，主控 ⛔ 不让它继续改、⛔ 不带瑕疵锁定：把「卡在哪 + 推荐解法」原样转成一句问句给主人，默认建议 = uiux 的推荐解法。

### 5.5 主人要看或要改（按需，可数）

```
摘要交出后（已按默认锁定、已自动开工）
   ├─ 主人不说话 ──────────────────────────► 无事，流程继续
   ├─ 主人回「看样板板」──► 续接同一个 uiux 渲染一次并截图 ──► 交主人看（不改锁定态）
   └─ 主人回「改」 ──────► 走模式二改版（见第六章）；不在本模式里反复微调
```

| 规则 | 说明 |
| :--- | :--- |
| 样板板渲染 | 主人要看才渲染，每次要看渲染一次；自检修复轮不触发渲染 |
| 改版轮次 | 在模式二里计（同方向 ≤3 轮；换方向一次重计 3 轮；再不定停下交人） |
| ⛔ 禁止 | 为锁定而等主人；把「看样板板」当成锁定前置；同一方向反复微调凑轮 |

> 主人的原话 → 该改哪个数值，单一出处 = `frontend-forms.md` 第十二章；uiux 照它诊断后**只改主题数值**，⛔ 不改单页。

### 5.6 锁定与分流

- uiux：自检全过后 `active/global/design.md` 第0章 状态改「已锁定」+ 写锁定日期；自检结果落锁定记录。
- 主控：`active/global/status.md`「风格：」写「已锁」（只写这一行，⛔ 不改其它 active 文件）。
- 主控直接调用 `/cc-code:agent-mvp` 自动开工（「公共」任务已由 `active/global/tasks.md` 任务表登记）；⛔ 不再停下等主人敲命令，入口检查不过它会自己拒跑。

## 六、模式二 改版

```
Step 0 uiux 写目标 design.md
   依据主人原话与现有 design.md / ux.md，就地改 第二章~第十一章；必要时调 ux.md 的布局段（ASCII / 断点）
   ⛔ 碰流转 / 五态 / 接口 → 停下交回主控，转 pm / architect
     ↓
Step 1 改前改后对照样板板（.cc-code/design/；改版是主人要看效果才发起的，这里要渲染，浏览器可以开）
     ↓
Step 2 锁定前自检（同 5.4）
     ↓
Step 3 主人看对照 → 逐点说改 → 续接同一个 uiux（改版是主人主动发起的，所以保留「看对照 → 说定了」；同方向 ≤3 轮，换方向一次重计 3 轮，再不定停下交人）
     ↓
Step 4 主人说「定了」→ uiux 把 第0章 状态改「改版待实现」+ 写本次改版范围
   主控把 status「风格：」改「已定未实现」（点名受影响页面）
     ↓
Step 5 分流：直接调用 /cc-code:agent-uiux 自动开工（重生成主题 + 调长相与布局，dev 一次完整实现）
     ↓
Step 6 改版任务行（开工前补写）
   主控派 architect 在 `active/global/tasks.md` 就地补写改版任务行
   （功能列写「改版：<本次改版范围>」，模块按 project.md 模块归属表受影响的行）
   architect 落盘后跑 tasks-lint.sh 到 LINT=ok；改版交付后由 architect 清掉这些行
   ⛔ plan-uiux 落盘本身不派 architect——补写发生在分流之后、agent-uiux 开工之前
```

> 同上：Step 编号只是内部步骤序号，⛔ 不是检查时机名——检查时机统一叫「锁定前」。
> `agent-uiux` 开工同样检查 `active/global/design.md`「已锁定」（改版态为「改版待实现」即视为放行）；改版任务行不补，`agent-uiux` 拒跑。

| 项 | 规则 |
| :--- | :--- |
| 改版期间 第0章 | 保持「已锁定」，直到主人说「定了」才改「改版待实现」（模式二是主人主动来改的，这道确认保留）；⛔ 中途改成草稿 |
| 改版范围 | 只改 `active/global/design.md` 的对应数值与长相；⛔ 不新开第二份设计规格、⛔ 不按端拆文件 |
| 锁后新增例外 | 只追加附录 B 并写日期；若豁免涉及改视觉数值 → 必须回本命令走改版，⛔ 不得边做边改锁 |

## 七、任务单固定格式（主控写给 uiux）

| 只写 | 不写 |
| :--- | :--- |
| 读哪些文件（命中 `pages/<页码>/ux.md`、`global/ux-flow.md`、`global/design.md`、`global/project.md` 第一章第1节） | 主控自己对风格、配色、布局的理解 |
| 主人原话（逐字）＋ 主人显式点名的风格 skill 名 | 任何视觉判断、token 值、布局建议 |
| 本轮要交回什么（模式一：方向卡 / 设计草稿 / 样板板 + 自检结果；模式二：目标 design.md + 对照样板板） | 模型或工具选择 |
| 当前轮次（同方向第几轮 / 第几个方向） | 「再改好看一点」这类无法判的话 |
| 固定一句：「锁前自检修复轮 ≤3 轮，超限交回卡点与推荐解法」 | 自检阈值与规则内容（归 `ui-gates.md`） |

## 八、越权红线

角色权限唯一出处 = `.cc-code/active/Agent.md` 第三章，本命令不抄副本。主控只写 `active/global/status.md` 的「风格：」行与坐标；uiux 写 `pages/<页码>/ux.md` 布局段、`global/ux-flow.md`、`global/design.md` 与 `.cc-code/design/`；任何角色都不在本命令做版本库操作。

## 九、唯一出处

| 内容 | 出处 |
| --- | --- |
| 角色权限与对主人说话 | `active/Agent.md` 第三章、第四章第 6 条 |
| 规划阶段的实例拆分与按文件并行 | `references/modules.md` 第十章 |
| 风格状态映射 | `templates/design.md` 第0.2节 |
| 锁前规则与阈值 | `references/ui-gates.md`（只含当前锁前活跃规则） |
| 形态、旋钮、灵感配额、主风格清单 | `references/frontend-forms.md` |
| 内部自检回路 | `agents/uiux.md` 第七节 |
| 任务清单写入与检查 | `scripts/spec-write.mjs`、`scripts/tasks-lint.sh` |

## 十、与主线的关系

```
plan-mvp / plan-feature                        cc-code 主线
──────────────────────                        ──────────────────
uiux 落 ux.md（形态 / 页面 / 原型）                 /cc-code:plan-uiux（本命令）
        │                                       ├─ 模式一 定风格 → design.md 已锁定
        ▼                                       │        └─► agent-mvp（「公共」任务 → dev 一次完整实现）
/cc-code:plan-uiux ────────────────────────────┤
        │                                       └─ 模式二 改版 → design.md 改版待实现
        ▼                                                └─► agent-uiux（dev 一次完整实现）
design.md + .cc-code/design/
```

> `active/global/status.md`「风格：」= 已定未实现 时，⛔ 不再跑本命令，直接 `/cc-code:agent-uiux`。功能与长相都要改时拆两次：先 `agent-uiux`，再 `agent-feature`。

## 十一、触发后首步动作

⭐ **第一个动作：运行上下文生成器与状态预检，取得当前模式所需的最小上下文包；随后按第二节分流创建一次 uiux。** 后续全部续接原实例，⛔ 主控不先读 `active/global/ux-flow.md` / `active/pages/*/ux.md` / `active/global/design.md` / `active/global/project.md` 内容、不先做任何设计判断。
