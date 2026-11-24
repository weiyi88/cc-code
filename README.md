# cc-code

> 简体中文 ｜ [English](./README.en.md) ｜ 版本见 [Releases](https://github.com/weiyi88/cc-code/releases)

> **1.28.0 起 debug 链提速**：`/cc-code:plan-debug` 改为「访谈 → 逻辑点 → 半径 → 一屏结论 → 自动接 check-fix」：**报案即事实，不复核**（不跑复现、不起应用、不构建），机器只在修完之后取证（锚定断言脚本转绿才算修好）；诊断阶段半径由一条影响面查询给出，模块 / 断言由脚本映射，不再让 LLM 翻规格；访谈是三要素标准（问题点在哪 / 怎么出现 / 想要什么效果），能推断的不问、缺项标「未知」不阻塞、不限轮数，之后零交互；分支挪到结论成形之后，转出口时零残留。机器侧耗时 2.5–4 分钟。
>
> **1.27.0 起宪法单一源**：宪法只在插件根 `CLAUDE.md` 写一份（带 `CONSTITUTION` 标记），`scripts/inject-constitution.mjs` 在 init 时机械注入到每个生成项目的根 `CLAUDE.md`——宪法是 cc-code 系统的最高指令，同时约束插件本身与它生成的全部项目。本版同时精简模板：写入纪律表由 10 份收缩为单一指针、重复章节合并，模板总量 2622 → 2531 行。
>
> 1.26.0 起带**场域档案**：项目 `.cc-code/profile.json`（默认值整份生成、入 git）为基准，个人 `~/.cc-code/profile.json`（跟人走）只在机器与个人口味类键上覆盖项目；技术默认、流程数值与开关收口一处，脚本直读、agent 只读自己那一节。详见 [docs/PROFILE.md](./docs/PROFILE.md)。

> 极简开发工作流系统 —— 把 LLM 装进「认知沙盒」，让它成为精确、稳定、可溯源的自动化软件工业母机。

---

## 目录

- [系统架构](#系统架构)
- [三条链路：从开头就知道怎么用](#三条链路从开头就知道怎么用)
- [安装](#安装)
- [快速开始](#快速开始)
- [完整生命周期](#完整生命周期)
- [设计哲学](#设计哲学)
- [核心逻辑](#核心逻辑)
- [文件分层（L0~L4）](#文件分层l0l4)
- [Skill 一览（17 个）](#skill-一览17-个)
- [Agent（6 个）](#agent6-个)
- [目录架构](#目录架构)
- [前端与视觉](#前端与视觉)
- [旧项目接管取证](#旧项目接管取证)
- [团队协作](#团队协作)
- [经验沉淀（全自动）](#经验沉淀全自动)
- [唯一的 Stop hook](#唯一的-stop-hook)
- [散落物迁移](#散落物迁移)
- [Codex CLI 适配](#codex-cli-适配)
- [可选增强：codegraph](#可选增强codegraph)
- [新手入门](#新手入门)
- [版本历史](#版本历史)
- [License](#license)

---

## 系统架构

一句话：**主人只拍板，主控只传话，六个 agent 各干一层的活，一切状态落在文件里。**

```
                        主人（你）
          只在要改时出声：回答问题 / 看样板板 / 要改风格走改版 / 出错被问
                            │
                            ▼
               ┌─────── 主控（编排者）───────┐
               │  不扮演任何角色 · 不读代码   │
               │  只传话 · 只记状态坐标      │
               └──┬────┬────┬────┬────┬───┬┘
                  ▼    ▼    ▼    ▼    ▼   ▼
                 pm   uiux architect dev checker curator
                  │    │     │      │     │      │
                 问需求 定原型 定技术  写代码 跑检测  沉经验
                 定端与 画页面 出方案 与主题  取证   (后台
                 形态  与风格 定清单 一次实现 判合格  静默)
```

- **主控**不是角色：它把主人的话原样传给对应 agent，把 agent 的话原样带回，自己只往 `active/global/status.md` 写一行「现在在哪、卡在哪、下一步是什么」。
- **角色 = agent**：需求归 pm、视觉归 uiux、技术归 architect、代码归 dev、检测归 checker、经验归 curator，职责垂直、禁止越权——写标准的人不判结果，判结果的人不改标准。
- **主人全流程只在三种时刻出声**：回答问题（机器不等你，未答的按默认先写）、要看样板板或改版风格、出错被问。没有批准关卡。

## 三条链路：从开头就知道怎么用

cc-code 的全部使用方式 = **三对配对链路 + 一条出错支线**。每条链路都是同一个节奏：**规划（边问边写，不设批准）→ 自动执行 → 机器检测 → 交付**。

```
 链路一 新建项目   规划(pm 模块清单 → uiux ∥ architect 按模块边问边写) → 全量执行 → 机器检测 → 交付/上线
 链路二 加新功能   扫现有代码与规格查冲突(边问边写) → 增量执行 → 机器检测 → 交付
 链路三 定/改风格   数值表 → 静态自检全过即锁定 → 落码 → 机器检测 → 交付（样板板按需；改版才需要你说「定了」）
 出错支线 修错误   访谈 → 定位逻辑点 → 算半径 → 一屏结论 → 自动修复 → 机器检测
```

| 你想做什么 | 入口命令 | 后面自动发生 | 你要做的事 |
| :--- | :--- | :--- | :--- |
| 新建一个项目 | `/cc-code:plan-mvp` | pm 先出模块清单 → uiux、architect 按模块并行写 → 摘要后自动 `agent-mvp` 全量执行 → `check-fix` 机器检测 | 回答问题；没有批准环节 |
| 给项目加新功能 | `/cc-code:plan-feature` | 扫冲突 → 边问边写 → 自动 `agent-feature` 增量执行 → `check-fix` | 回答冲突裁决；没有批准环节 |
| 定前端风格 / 改版 | `/cc-code:plan-uiux` | 出数值表 → 静态自检全过自动锁定并接 `agent-mvp`；改版时对照样板板 → 你说「定了」后自动 `agent-uiux` 落码 | 首次定风格不用等；想看效果说「看样板板」，要改走改版 |
| 出了错误 | `/cc-code:plan-debug` | 访谈 → 逻辑点 → 半径 → 一屏结论 → 自动接 `check-fix` 修好 | 只在信息不足时答一句；之后零交互 |
| 改个文案小修小补 | `/cc-code:just-do-it` | dev 一次写完、记一笔 | 无 |

> 配对关系：plan-mvp ⇄ agent-mvp、plan-feature ⇄ agent-feature、plan-uiux ⇄ agent-uiux；出错误走 plan-debug，自动接 check-fix。执行命令运行中零提问（规格缺口挂起、结尾一次交人）。命令怎么选的速查见 `templates/CLAUDE.md` 文件索引一节。

## 安装

```bash
# 1. 添加本仓库为 marketplace
/plugin marketplace add http://git.domob-inc.cn/ai-builder-project/cc-code.git

# 2. 安装 cc-code 插件
/plugin install cc-code
```

安装后自动获得 `/cc-code:*` 命令族、17 个 skill、6 个配套 agent 与 1 个 Stop hook。

## 快速开始

在任意项目根目录：

```
/cc-code:init
```

- **新项目**：直接搭场域 + 盖版本戳，切 PM 等需求；**旧项目（无 `.cc-code/`）**：脚本确定性取证全部事实写进 `active/`，并生成六页可交互静态文档站（见[旧项目接管取证](#旧项目接管取证)）。
- **前端项目**：`init` 建好 `.cc-code/design/`；无前端时 `active/global/design.md` 只建骨架并标「不适用（无前端）」。
- **旧版场域（版本戳更旧）**：自动走升级迁移——归档 → 清点 → 迁移 → 校验 → 归位 → 盖戳，`init.sh` 中 `rm` 出现 0 次，零删除。

> 根目录 `CLAUDE.md` 是纯入口引导（会话开启协议 + 宪法四条 + 五铁律 + 文件索引 + 唯一真相源），不含业务状态；宪法段由 `scripts/inject-constitution.mjs` 从插件根 `CLAUDE.md` 机械注入。Claude Code 原生自动加载它，从而被引导进 `.cc-code/` 状态机。

## 完整生命周期

```
/cc-code:init          搭场域（规范骨架 + tasks/bugs 本机清单 + 迁移散落物 + 盖版本戳 + 刷新使用手册）；旧项目自动走接管取证；
                       升级迁移把 tasks/bugs 摘出 git 索引、旧任务表派 architect 迁入模块归属表
       ↓
会话开启(2步)          Read Agent.md(读权限表) → global/status.md(定坐标 + 「风格：」行)
       ↓
/cc-code:plan-mvp  脚本生成最小上下文包 → 同消息并发创建 pm / uiux / architect（全程复用原实例）
                       → pm 先出模块清单 → uiux ∥ architect 按模块追，各自边问边写
                       → 经 spec-write 写入（内容走标准输入，不留草稿）→ 脚本对账
                       → 一屏摘要后自动接下一步；没有批准环节，主人的回答随时到达、就地改写
       ↓
/cc-code:plan-uiux   （有前端必走）方向卡（有条件）→ global/design.md 草稿 → 风格样板板
                       → 静态自检全过即锁定（不等你；样板板按需，要看说一声）
       ↓
/cc-code:agent-mvp  纯执行（先公共模块：主题入口 + 全局框架 + 组件陈列页，不上线；业务模块依赖驱动并发，一次 Workflow 调用一个功能）
       ↓
/cc-code:check-fix   交付前闸门（一次跑完）：四个机器判定全过才算合格——
                       ① 能跑起来（构建 + 启动）② 本次断言检测脚本全过
                       ③ 错误工单锚定的断言脚本全过 ④ 已落盘检测脚本重跑全过；
                       检测脚本按模块目录组织（run.sh + covers.list 断言指纹表），
                       按指纹判定复用（REUSE）/ 过期（STALE）/ 新写（NEW），只重写后两类；
                       不过自动修（≤3 轮）；只有需求矛盾 / 缺口、3 轮修不好才交人
       ↓
/cc-code:pr         交付审查平台（同步段几秒，推送与建合并请求在后台）
       ↓
/cc-code:deploy     上线（主干上重跑全部已落盘检测，全过才发；出事一键回退）

────────── 迭代 / 改版 / 出错，三条支线 ──────────

/cc-code:plan-feature  扫冲突 → 边问边写 →（自动）agent-feature 增量纯执行 → check-fix
/cc-code:plan-uiux     模式二 改版：改前改后对照 →「定了」→（自动）agent-uiux
/cc-code:plan-debug    访谈 → 逻辑点 → 一条影响面查询算半径 → 一屏结论（五段，五段后零交互）
                       →（自动）check-fix（锚定断言脚本转绿才算修好，永久留作回归；3 轮修不动 → 交人）
```

## 设计哲学

LLM 写代码有三病：**写着写着忘了目标、上下文越滚越脏、凭记忆瞎答**。
cc-code 的处方：**把记忆、状态、规则全部外部寄存到 `.cc-code/` 静态文件**，AI 每次会话按协议读文件定位自己，而不是靠脑容量——
① 记忆/逻辑/状态全外部寄存；② 责任垂直化，每角色只掌一层、禁止越权；③ active 三判据（最新 + 最完整 + 最纯净）；④ 规则单一出处，一条规则只写在「受众必经之路」上一次，⛔禁复述。

**宪法四条**（唯一源 = 仓库根 `CLAUDE.md`，init 时机械注入每个生成项目）：
① 能用工具、脚本，就不要使用 LLM；② 只在乎结果，不在乎过程；③ 开发者心智负担只在项目逻辑与前端原型；④ 生成项目零注释（人不会 codereview，细则 = `templates/project.md` 第二章第 6 条）。
**基于四大铁律：上下文最小化 · 调度异步化 · 记忆外部化 · active 三判据。**

设计细节与规则归属判据表见 [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)。

## 核心逻辑

### 角色异步：角色 = agent，主控只传话

```
启动即并行创建 pm / uiux / architect（全程只创建一次，后续续接原实例）
   pm 先出「模块清单」
      ├──────────────┬─────────────────┐
      ▼              ▼                 │
    uiux          architect            │
 按模块写页面     先写页面无关契约       │
      │              │                 │
      └──── 页面清单到达，补页面相关契约 ──┘
                     ▼
                    dev（一次完整实现）
 主人 ◄──────────────► 主控（编排者：不扮演任何角色、不读代码、不替主人回答；只写 active/global/status.md 坐标行）
   规划（plan-mvp / plan-feature）        按模块边问边写，机器不等主人
     ① 问题进队列逐题交主人；未答的按默认继续，默认项标「待确认」
     ② 主人回答到达 → 该角色就地改写那一小节；改了模块边界才重做相关模块
   定风格（plan-uiux，有前端）→ 主人「定了」（唯一视觉门）→ 锁定
   执行（agent-*）→ 依赖驱动：模块前置一完成即开工，一次 Workflow 调用跑完一个功能
   debug（出错误）→ plan-debug 一屏结论 → 自动接 check-fix
```

各角色「必读 / 可写 / 禁读」权限唯一出处 = `templates/Agent.md` 第三章，此处不抄副本。

**主人参与点（全流程只有这几处）**：

| 时刻 | 你要做什么 | 不参与什么 |
| :--- | :--- | :--- |
| **回答问题**（plan-mvp / plan-feature） | pm、uiux、architect 的问题逐个到你这；机器不等你，未答的按默认先写并标「待确认」，你的回答到达就地改写；个数不设上限，影响模块边界的先问 | 不用通读文档，收尾给你一屏摘要 |
| **看样板板**（plan-uiux，按需） | 摘要里回「看样板板」才渲染一次；默认不开浏览器 | 视觉数值 |
| **风格改版「定了」**（plan-uiux 模式二） | 看改前改后对照，说「定了」才改；同方向最多 3 轮；首次定风格不等你 | 代码实现 |
| **方向卡**（按需） | 你明确要看才出；营销 / 品牌类没给方向时直接用推荐那张并在摘要里写明 | 具体色值 |
| **出错被问**（plan-debug / check-fix） | 只在访谈信息不足时回答（三要素：问题点在哪 / 怎么出现 / 想要什么效果；附推荐答案）；3 轮修不好时拿续跑命令 | 文件范围、修复过程 |

### 模块化拆分与依赖驱动调度

```
 拆分：architect 把任务清单按 prd 模块码拆开（共享文件归「公共」模块），
       模块间依赖记在 `active/global/project.md`「模块归属」表（模块码 | 只准写 | 依赖模块，入 git）
   ▼ 调度：tasks-plan.sh 零 LLM 算出依赖就绪的模块，主控照抄输出
   ▼ 执行：依赖驱动异步——模块前置一完成即开工，一次 Workflow 调用跑完一个功能；
       在飞 ≤ 并发上限（缺省 3），某模块失败只挂起依赖它的模块，其余照常
```

调度零 LLM 算出、主控照抄输出；Workflow 不可用回退单条消息并发 Agent。细则唯一出处 = [`skills/cc-code/references/modules.md`](./skills/cc-code/references/modules.md)。

## 文件分层（L0~L4）

```
┌ L0 控制 ─ Agent.md(宪法/权限)  global/status.md(坐标+卡点+下一步+风格) ─ 人/AI ┐
├ L1 意图 ─ global/prd.md(需求摘要+模块清单+全局规则+不做)  modules/<模块码>/prd.md(模块逻辑+规则+断言 A-<模块码>-<序>) ─ PM ─┤
├ L2 表现 ─ pages/<页码>/ux.md(每页交互与布局+五态矩阵, U 编号发号处)  global/ux-flow.md(形态表+页面清单+跨页流转) ─ uiux ─┤
│           global/design.md(设计规格: 色彩/字体/间距/形状/动效/各端映射) ─ uiux ┤
├ L3 实现 ─ global/project.md(含「模块归属」表)  modules/<模块码>/contract.md data.md api.md  global/api.md  global/tasks.md(本机任务清单: 功能×模块×任务×状态) ─ Architect ┤
├ L4 检测 ─ global/gates.md(本次检测明细, A + U, 标准在各模块 prd / pages ux) ─────────── 检测员 ─┤
└ backup/ ─ 冷归档：流水表 + retired/ 退役原文（默认不入库）────────────┘
```

### 信息流铁律（单向，违反即失效）

```
   L1 意图 ──► L2 表现（ux 交互布局 + design 设计规格）──► L3 实现 ──► 代码
    ▲                                                                │
    └──────────────── L4 检测（A + U）◄──────────────────────────────┘

  ① L4 只拿 L1/L2 当尺子，绝不拿 L3/代码当尺子
  ② codegraph 只准校准 L3（事实层），永不生成 L1/L2/L4
  ③ Dev/QA 禁改 prd/ux/design/api 让测试通过
  ④ 标准与结果永不同文件，写标准的人 ≠ 判结果的人
```

## Skill 一览（17 个）

**框架核心（管流程）**

| skill | 触发 | 用途 |
| --- | --- | --- |
| `init` | `/cc-code:init` | 首次使用建好整个管理文件夹和核心文档；已有项目自动升级，全程零删除 |
| `cc-code` | 自动 | 含 `.cc-code/` 的项目自动加载的流程管家：规划→开发（dev 一次完整实现），走完才准上线 |
| `plan-mvp` | `/cc-code:plan-mvp` | 做新项目：pm 逐条问清需求并推断端与形态（不发问卷），uiux 与 architect 按模块并行追，各自边问边写，没有批准环节 |
| `plan-feature` | `/cc-code:plan-feature` | 加新功能前先扫现有代码与已锁的视觉规格查冲突，列出改哪建哪；新页版式两档（免门登记 / 回门转 `plan-uiux`） |
| `plan-uiux` | `/cc-code:plan-uiux` | 定前端风格：方向卡（有条件）→ `global/design.md` 数值表 → 静态自检全过即锁定（样板板按需）；已上线界面要改版也走这里（模式二，改版保留你说「定了」） |
| `agent-mvp` | `/cc-code:agent-mvp` | 按定好的方案写码：先公共模块（主题入口 + 全局框架 + 组件陈列页，不上线），业务模块依赖驱动并发、一次 Workflow 调用一个功能；dev 一次完整实现，规格缺口结尾一次交人 |
| `agent-uiux` | `/cc-code:agent-uiux` | 把「风格已定未实现」落进代码：dev 重新生成主题、调长相与布局，一次完整实现；多模块时依赖驱动并发 |
| `agent-feature` | `/cc-code:agent-feature` | 只写新功能涉及的代码，增量范围 = status 点名的 F-n 断言清单，一次写完即结算；多模块时依赖驱动并发 |
| `plan-debug` | `/cc-code:plan-debug` | 出错误走这里：访谈（三要素）→ 定位逻辑点（`文件:行｜期望 X，实际 Y`）→ 一条影响面查询算半径 → 一屏结论（错误 / 原因 / 方案 / 效果 / 怎么验）→ 自动接 check-fix 修好；报案即事实，访谈之后零交互 |
| `check-fix` | `/cc-code:check-fix` | 交付前闸门（一次跑完）：按远端主干圈定本次改动，按模块归属表分片 → 检测员运行取证比对需求（判定只认脚本结果、只判断言原文）→ 不符合当场修（最多 3 轮，含诊断）→ 四个机器判定全过才许 `pr`；检测脚本按模块目录复用（covers.list 判 REUSE / STALE / NEW）；也被 plan-debug 自动调起 |
| `short` | `/cc-code:short` | 简单问题只回一句话（≤50 字），绝不啰嗦 |
| `just-do-it` | `/cc-code:just-do-it` | 小改动一句话就干：dev 一次写完、记一笔就完事；命中前端文件只做静态扫描、只记录 |
| `deploy` | `/cc-code:deploy` | 按部署契约把各组件发上线；上线前在合并后的主干重跑全部检测（全过才发），主控线上冒烟后才算数，出事一键回滚 |
| `pr` | `/cc-code:pr` | 同步段几秒（检查 + 提交 + 已交付标记）你即可离开；推送与带五项描述建合并请求在后台；只改文档免检测；撞号自动顺延并重跑检测；pr 时脚本把 `global/tasks.md`「完成」行归档进 `backup/retired/global/tasks.md` |
| `version` | `/cc-code:version` | 核对本机插件、项目、线上三处版本（只读、只升不降），告诉你该不该更新 |

**工具外挂（干活的，与状态机无关）**

| skill | 用途 |
| --- | --- |
| `project_resume` | 扫描代码库，替你写一段项目介绍文案 |
| `login_auto` | 一套现成方案装好登录注册：密码/谷歌/邮箱验证码+改密；登录页视觉只取项目主题 |

## Agent（6 个）

六个 agent 与 cc-code 角色一一对应（**角色 = agent**，主控只编排），独立于任何具体项目，所有项目约定一律 defer 到 `.cc-code/active/global/project.md`：

| agent | 模型 | cc-code 角色 | 职责 |
| --- | --- | --- | --- |
| `pm` | opus | PM | 逐点问需求至通顺；推断有哪几端、每端什么形态，把默认技术栈与组件库家族写进 `global/prd.md` 第0章（不发问卷）；先出模块清单，再逐模块写 `modules/<模块码>/prd.md`。不读 `pages/` 的 `ux.md` / `global/design.md` |
| `architect` | opus | Architect | codegraph 侦察 + 逐点问技术，按模块写 `global/project.md` 与各模块 `data.md` / `api.md`（含第十章架构图与时序图） 与 `global/project.md` 第一章第1节（组件库家族）、第六章（测试与视觉基建）、第八章（部署契约）、「模块归属」表（模块码 / 只准写 / 依赖模块，模块依赖唯一出处）与 `global/tasks.md`（本机任务清单单表，唯一写者）；不读 `global/design.md` |
| `dev` | sonnet | Dev | 按 global/modules 的 prd、pages 的 ux、global/design、modules 的 api/data 实现代码，一次完整实现；按 `global/design.md` **生成**各端主题文件（生成物禁手改）、先建公共模块（主题入口 + 全局框架 + 组件陈列页）、只引用主题数值；规格缺口挂起、结尾一次交人；依赖驱动下模块就绪即领指针式任务单，一次 Workflow 调用跑完一个功能 |
| `checker` | sonnet | QA（检测员，1.23.0 起由 `qa` 更名） | check-fix 中把范围内断言翻成脚本、跑脚本取证（接口真请求、浏览器真点击），**判定只认脚本结果、只判断言原文写了的内容**；四种模式：检测 / 汇总 / 复判 / 诊断；`global/gates.md` 与错误工单 `global/bugs.md`（本机文件）的唯一写者；不做视觉层、不改业务代码与规格 |
| `uiux` | opus | UIUX（L2 三件作者） | 写 `pages/<页码>/ux.md`（每页 ASCII 原型 / testid / 五态 / 断点 / 边界）与 `global/ux-flow.md`（形态表 / 页面清单 / 流转），以及 `global/design.md`（风格与长相）；`plan-uiux` 里出方向卡、风格样板板与截图；**不写项目代码**，只在 plan-mvp / plan-feature / plan-uiux 出场 |
| `curator` | sonnet | Curator（经验整理，后台静默） | 所有经验库的唯一写者：过三道筛、分级、追加、去重、休眠 / 归档、重建 INDEX；只回一行结果；不碰 active、源码与视觉段 |

> agent 定义「怎么干」，cc-code 定义「干什么+在哪干」，`.cc-code/active/` 是唯一耦合接口。

## 目录架构

### 插件侧（github.com/weiyi88/cc-code）

```
cc-code/
├── .claude-plugin/   marketplace.json + plugin.json
├── skills/           17 个 skill 目录（cc-code/references/ 含各细则文件与 modules.workflow.js）
├── agents/           6 个 agent（pm / architect / dev / checker / uiux / curator）
├── scripts/          context-pack.mjs + context-routes.json（按模块 / 页码切片取规格，零 LLM）/ plan-queue.mjs（提问队列：边界优先、按模块作废、待确认清单）/ spec-write.mjs（active 机械写入：标准输入、原子写、备份滚动 3 份）/ spec-lint.mjs（规格体检）/ spec-diagrams.mjs（从 data / api 机械出 ER 图与接口文档）/ init.sh（三轨脚手架 + 散落物迁移 + 升级归档/清点/归位，零 rm）/ sync-codex.sh / verify-codex.sh / check-scope.sh（check-fix 的范围 / 断言 / 工单计数 / 指纹复用判定 REUSE·STALE·NEW / 依赖面 / 全量重跑，零 LLM）/ tasks-lint.sh + tasks-plan.sh（任务清单体检与依赖就绪调度，零 LLM）/ team-check.sh（团队协作，零 LLM；tasks.md 本机后撞号检查不含 T 号）/ takeover-*（旧项目取证全家桶）
├── templates/        md 骨架（目录化：`global-prd` / `global-api` / `global-ux-flow` / `module-prd` / `module-api` / `module-data` / `page-ux` + L0~L4 全局件（含 design.md / tasks.md）+ bugs.md + 经验库 INDEX / 主题文件骨架）
├── docs/             ARCHITECTURE.md / CONTEXT.md / PROFILE.md / agent-audit-2026-10-24.md（历史存档）
└── hooks/            唯一的 Stop hook（经验整理保底提醒：只比时间戳，不调 AI、不联网）
```

### 项目侧（/cc-code:init 生成）

```
项目根/
├── CLAUDE.md              🧭 入口引导（Claude 原生自动加载，纯协议不含业务状态）
└── .cc-code/
    ├── README.md          🧭 使用手册（每次 init 刷新：项目逻辑 / Skill / 使用方案 / 示例）
    ├── active/          🔴 热数据（每次对话必读，按 L0~L4 分层，见上文「文件分层」）
    │   ├── Agent.md       L0 角色路由表 / 最高宪法；global/status.md L0 坐标（⭐本机文件不入 git）
    │   ├── global/        L0~L4 全局件：prd.md / ux-flow.md / design.md / project.md / tasks.md / api.md / status.md / gates.md / bugs.md
    │   ├── modules/<模块码>-<中文名>/   L1 模块 prd.md + L3 contract.md / data.md / api.md
    │   ├── pages/<页码>-<页面名>/       L2 每页 ux.md
    │   └── global/gates.md   L4 本次检测明细（A + U，⭐本机文件）；global/bugs.md 🐛 错误工单（⭐本机文件；锚定断言脚本在 test/check/<模块码>/ 永久留作回归）
    ├── design/          🎨 方向卡 / 样板板 / 截图（uiux 写，入 git）；docs/check/artifacts/check/ 🔵 check-fix / pr 机器产物（不进 git）
    ├── test/            ⭐ 检测脚本与断言脚本（源码，必须入库），按模块目录组织：test/check/<模块码>/（run.sh 入口 + covers.list 断言指纹表）；check-fix 零 LLM 重跑、deploy 主干重跑的数据基础
    ├── images/ · scripts/   🔵 截图（扁平存放）· 散落脚本归档
    ├── references/      🟢 项目级经验库（curator 全自动整理）
    ├── backup/          🧊 冷数据（change-log / milestone-log / retired/；默认不入库）
    ├── team.md          👥 团队名单（git 邮箱；入 git；没有 = 不设防）
    └── .cc-code_version 🔖 场域版本戳（决定 init 是否走升级迁移；只升不降）

跨项目经验库（不在 .cc-code/ 里，init 建好）：
~/.cc-code/
    ├── lessons/         🟢 个人库（curator 写，跟人走）
    └── team/<仓库名>/   🟢 团队库（只读，curator 只负责克隆与拉取）
```

> 忽略口径：只忽略临时产物（`.cc-code/docs/check/artifacts/`、`coverage/`、`test-results/`）与四个本机文件（`active/global/status.md`、`active/global/gates.md`、`active/global/tasks.md`、`active/global/bugs.md`）；⛔ 不许 `*.png` / `screenshots/` 全局通配忽略截图，`.cc-code/design/` 与 `.cc-code/test/check/` 必须入库。

## 前端与视觉

> 目标：生成项目的前端**剔除 AI 味、有格调、视觉对齐**。

- **十种前端形态**由 pm 从产品雏形推断（不发问卷）；默认栈 **React + Next.js**（所有后台端固定 **shadcn-admin 基座**，Vite 栈，规则见 `frontend-forms.md` 第3.4节）；非后台端合起来只用**一个组件库家族**（默认 shadcn 家族）；`active/global/design.md` 是全项目唯一视觉事实源，dev 生成的主题文件是生成物，禁手改。
- **两级门**：① 开工视觉门——有前端项目的 agent-* 开工检查 `global/design.md` 已锁定，未锁拒跑并指路 `plan-uiux`（冷启动豁免一次）；② 视觉门——首次定风格静态自检全过即锁定（不等主人），改版才需主人说「定了」。
- 视觉检测层为暂停层：`ui-gates.md` 保留为 plan-uiux 锁前自检资产，`test/visual/` 不再新建；检查时机只剩锁定前自检 + check-fix 交付前比对。

形态 / 默认栈 / 家族 / 三旋钮细则 = [`skills/cc-code/references/frontend-forms.md`](./skills/cc-code/references/frontend-forms.md)；判词 / 规则号 / 阈值 = [`skills/cc-code/references/ui-gates.md`](./skills/cc-code/references/ui-gates.md)。

## 旧项目接管取证

`/cc-code:init` 遇到旧项目：脚本从代码**确定性**取得全部事实——接口、数据表、页面与 UX（三断点四态截图）、设计变量、环境变量、命令、依赖、模块依赖图——逐行写进 `active/` 各文件的事实区块（每行带 `文件:行号`，区块内唯一写者 = 脚本），并生成六页可交互静态文档站（断网可用）。业务规则由写者标「逆向·待确认」交主人判断；check-fix 判「符合」后脚本自动重建事实与文档站。开发者只在开头回答一次「环境是否就绪」，之后零参与。细则 = `skills/init/SKILL.md` 与 `scripts/takeover-*.mjs`。

## 团队协作

> 一句话：**同分支开发，按项目汇合，按 git 记人。** 项目 = 主干上的 `active/`；人 = git 作者。

```
 ① 搭建   维护者：init → 自动建 team.md → 提交推送
 ② 入场   其他人：拉项目 → 装插件 → /cc-code:version → init（只补本机文件）
 ③ 开发   plan-feature / plan-debug 就在当前分支规划与开发（1.27.8 起全流程不切、不建任务分支）
 ④ 检测   check-fix（人手动）  ⑤ 交付 pr  ⑥ 汇合 审查通过合并主干  ⑦ 上线 deploy
```

`active/global/status.md` / `active/global/gates.md` / `active/global/tasks.md` / `active/global/bugs.md` 为本机文件不入 git，消除多人合并冲突（tasks.md 本机后跨人不再撞任务号，team-check.sh 撞号检查不含 T 号）；断言 / 任务 / 页面编号带模块码（`A-LG-3`），撞号由零 LLM 脚本对照最新主干检查、只顺延自己这边新增的；版本只升不降。细则唯一出处 = `scripts/team-check.sh` 与 `skills/plan-feature/SKILL.md`。

## 经验沉淀（全自动）

经验沉淀由 **curator** agent 全自动、静默完成：主人零操作、零确认、零裁决，只在最终报告看到一行结果（无变化不写），没有手动入口。失败教训来源 = 检测员就地维护的 `active/global/gates.md`（「连续 / 回归」与「根因类别」两列），过三道筛后按级别分入项目库（`.cc-code/references/`）、个人库（`~/.cc-code/lessons/`）、团队库（`~/.cc-code/team/<仓库名>/`，只读）；条目只追加，7 个活跃日未采纳休眠、14 个归档；各角色渐进式披露读 INDEX 并在落盘小结 / 完成报告写「采纳经验」一行。全部细则唯一出处 = [`agents/curator.md`](./agents/curator.md)。

## 唯一的 Stop hook

cc-code 只有**一个** Stop hook（`hooks/curator-reminder.sh`），职责单一：经验整理的保底提醒——只比「验收记录修改时间 vs curator 开工时间戳」两个时间戳，不调 AI、不联网、永不报错；漏派 curator 时提醒主会话补派一次，其余状态由 AI 在对话内顺手写。

## 散落物迁移

`/cc-code:init` 用「默认不动」判定链清理项目根散落文件，宁可漏搬绝不误杀：保护白名单 → git 已追踪 → 被引用 → 名字像临时物，四关全过才搬，否则原地保留 + 记 `needs_review.md`。细则 = `skills/init/SKILL.md`。

## Codex CLI 适配

同一仓库双端分发：`skills/`、`agents/`、`CLAUDE.md` 是**唯一源**（Claude Code 直接吃），Codex 侧全部是生成物（`scripts/sync-codex.sh` 产出，禁手改；`scripts/verify-codex.sh` 负责漂移报警）。

```bash
codex plugin marketplace add weiyi88/cc-code
codex plugin add cc-code@cc-code-marketplace
```

⚠️ **Codex 端版本号已对齐 1.26.0，但功能未逐条同步**（check-fix / tasks / 团队协作 / debug 链重做等均只在 Claude 端生效）；已知残余差异见 `scripts/verify-codex.sh` 输出与 git 历史。

## 可选增强：codegraph

[codegraph](https://github.com/colbymchenry/codegraph) 是代码知识图谱索引。cc-code **不依赖它也能全流程跑通**，装了则四项能力升级：增量规划爆炸半径（`impact` 传递闭包）、冗余检测、精准回归（`affected` 只跑该跑的测试）、契约校准；全静默设计：`init` 只探测不安装，装一次、watcher 自动保鲜，人零心智负担。**铁律：codegraph 只答「是什么」（事实层 L3），不答「应该是什么」**——PM 完全禁用；Architect 完全开放；Dev 只读定位；QA（检测员）仅用于找入口 / 算依赖面，永不当需求尺子。

## 新手入门

每个项目 init 后，`.cc-code/README.md` 会生成一份**使用手册**（项目逻辑 / Skill 一览 / 使用方案 / 使用示例），并且**每次 `/cc-code:init` 自动刷新到最新版**——不熟悉 cc-code 的协作者直接读它即可，无需翻本仓库。

## 版本历史

每版改动见 [GitHub Releases](https://github.com/weiyi88/cc-code/releases)。

## License

MIT
