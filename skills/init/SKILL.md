---
name: init
description: 首次使用建好整个管理文件夹和核心文档；已有项目自动升级，全程零删除
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, SendMessage
disable-model-invocation: true
---

# /cc-code:init — 项目场域初始化 / 版本升级

执行 cc-code 工作流的入场协议。**同时负责把旧版场域升级到当前插件规范。**

## 第 1 步：三轨判定

扫描当前工作区，由 `.cc-code/.cc-code_version` 版本戳分流：

| 探测条件 | 轨道 | 行为 |
| --- | --- | --- |
| 无 `active/Agent.md`，且存在 `src/` / `package.json` / `go.mod` 等旧代码或根目录已有 `CLAUDE.md` | **Track A** 旧项目接管 | ⭐1.20.0 起走**第 2T 步「接管取证」**：脚本从代码取全部事实写进 active，写者只补业务语义，收尾给带 `http://` 地址的结果表；旧 `CLAUDE.md` 仍走第 2A 步原文分拣 |
| 无 `active/Agent.md`，全空目录 | **Track B** 新项目 | 直接搭场域 + 盖版本戳，等待需求（规划时由主控派 pm agent，init 不扮演角色） |
| 有 `active/Agent.md`，且版本戳 **==** 插件版本 | **Track C** 已最新 | 跳过脚手架，搬散落物 + ⭐**跑 D4 骨架格式体检**（0.9.0 起），再进第 3 步 |
| 有 `active/Agent.md`，但版本戳**缺失或更旧** | **Track D** ⭐升级迁移 | 脚本做 D1 归档 + D2 清点 + 规范文件机械覆盖，**主控按第 2C 步按文件派写者 agent 做 D3~D5（主控只派不写），D6 / D7 是脚本机械动作，D8 接第 2T 步补取证** |

> ⭐ 版本戳是升级的唯一判据。**戳未盖 = 迁移未完成**，下次 `init` 仍判 Track D，不会把半成品误认为已完成。

> ⚠️ **Track C 也必须体检**（0.9.0 修正）：0.8.0 及以前 Track C「仅搬散落物」，**零格式体检**。一旦某文件盖戳时格式没归位，之后每次 `init` 都判 Track C 跳过检查 → **旧格式永久留存，永无自愈机会**。
> Track C 体检为**轻量版**：只检 D4 骨架清单，发现缺失即报主人并给归位建议，**不自动改写**（已最新的项目不该被 init 悄悄动内容）。

## 第 2 步：执行脚手架

```bash
bash "$CLAUDE_PLUGIN_ROOT/scripts/init.sh" "$(pwd)"
```

脚本按三轨自动分流。Track B/A 生成 `active/ backup/ docs/check/ images/ scripts/ references/ design/` + **目录化 active 模板骨架**（按 L0~L4 分层：`active/Agent.md`；`active/global/` 下 `status` / `prd` / `design` / `project` / `tasks` / `gates` / `api` / `ux-flow`；`active/modules/<模块码>-<中文名>/` 下 `prd` / `contract` / `api` / `data`；`active/pages/<页码>-<页面名>/` 下 `ux`）+ `bugs.md`（错误工单，检测员唯一写者，常态为空）+ `references/` 经验库骨架（`INDEX.md` + `archive/` + `log/`，见下「经验库与权限」）+ **根目录 `CLAUDE.md` 入口引导** + **`.cc-code/README.md` 使用手册**（每次 init 无条件刷新到最新版，版本号取插件版本）+ **`.cc-code/docs/INDEX.md` 渐进披露导航**（由上下文生成器机械生成，不含规则正文）+ **版本戳**。Track C 搬散落物 + 补建缺失的 `bugs.md` + 刷新手册 + 补建经验库骨架与权限 + 补建设计目录 + **主控跑 D4 轻量骨架体检（只读报告，不改文件）**。Track D 见第 2C 步（脚本 D2 阶段自动补建缺失的经验库骨架与 `bugs.md`，D2.5 之后合并权限）。

子命令（供 AI 在升级阶段调用）：

| 命令 | 用途 |
| --- | --- |
| `bash init.sh --relocate <相对路径...>` | 冗余归位：`mv` 进 `backup/YYYY-MM/superseded/`。**零删除**，且拒绝归位规范 9 文件 |
| `bash init.sh --stamp` | 盖版本戳。**仅在 D5 校验门全过后才允许调用** |

### 经验库与权限（⭐1.10.0 新增，三轨通用，脚本机械动作，幂等）

经验沉淀由 curator 静默完成，init 只负责把它要用的地方和权限一次配好。规则出处 `Agent.md` 第四章 第 7 条，整理细则见 `agents/curator.md`，本命令不复述。

| 脚本动作 | 位置 | 说明 |
| --- | --- | --- |
| 建项目经验库 | `.cc-code/references/` | `INDEX.md` + `archive/` + `log/`（`adoption.md` `active-days.md` `processed.md` `started` `reminded`）；缺什么补什么，已有的一个字不动；旧主题文件原样保留 |
| 建个人经验库 | `~/.cc-code/lessons/` | 同结构（`log/` 里改为 `adoption.md` `active-days.md` `team-pull.md`）；建失败只告警，不挡 init |
| 合并项目权限 | `.claude/settings.local.json`（含本机绝对路径，只对本机生效，默认不入 git） | 加入 `permissions.additionalDirectories` 的 `$HOME/.cc-code`（展开后的绝对路径），以及 `permissions.allow` 的 `~/.cc-code/**` 读与改、项目库 `.cc-code/references/**` 的改、`printf` 追加（追加目标另按改文件规则检查）、团队库克隆与精确匹配的快进拉取两条 git 命令。已有设置原样保留，重复运行不重复加 |

- 合并工具：有 `jq` 用 `jq`，没有退 `python3`；两者都没有就只告警并打印要手动加的条目，不动文件。
- 改动已有 `settings.local.json` 前，原文件快照到 `backup/YYYY-MM/settings.local.json.pre-merge`；文件不是合法 JSON 则不碰，只告警。
- 团队库 `~/.cc-code/team/<仓库名>/` 不由脚本建，主人给出 git 地址时由 curator 克隆。
- `log/started` 是 curator 的开工时间戳，`log/reminded` 是 Stop hook 的「已提醒」记号；插件 Stop hook（`hooks/hooks.json` → `hooks/curator-reminder.sh`，随插件注册，不由 init 安装）只比它们与 `gates.md` 的修改时间。

散落物迁移采用**「默认不动」判定链**（任一命中即跳过）：① 保护白名单 → ② **git 已追踪**（最强判据：人 commit 过 = 不是垃圾）→ ③ 被 package.json/CI/Dockerfile/源码引用 → 三关全过才做正向识别（名字像临时物/过程报告才搬）→ ④ 都不匹配则**原地保留**并记入 `backup/YYYY-MM/needs_review.md` 交人工判断。搬走的记入 `migration_manifest.md`。同时把 `.cc-code/backup/` 追加进根 `.gitignore`。

> ⚠️ 判定链宁可漏搬也绝不误杀 —— `setup.py` / `manage.py` / `conftest.py` / `AGENTS.md` / `build.sh` / `logo.png` 这类项目基建必须原地不动。

CLAUDE.md 处理（init.sh 自动完成，机械活）：

- **Track B 新项目**：直接 `cp templates/CLAUDE.md → 根目录/CLAUDE.md`。
- **Track A 旧项目**：先把旧 `CLAUDE.md` 备份至 `.cc-code/backup/YYYY-MM/CLAUDE.md.legacy`，再用入口模板覆盖根目录 `CLAUDE.md`。
- **Track D 升级**：D1 快照之后，脚本把 `active/Agent.md`、根目录 `CLAUDE.md`、`AGENTS.md` 机械覆盖为插件模板新版，旧版快照进 `backup/YYYY-MM/pre-upgrade-<旧版>/spec/`。这三件是插件规范文件，唯一写者 = init 脚本，项目不自定义 `Agent.md` 权限，项目差异一律写进 `project.md`；脚本不改任何其它已存在文件的内容。

> 新生成的 `CLAUDE.md` 是**纯入口引导**（会话开启协议 + 三铁律 + 文件索引），不含任何业务状态。Claude Code 原生会自动加载它，从而被引导进 `.cc-code/` 状态机。

## 第 2B 步：codegraph 装载引导（⭐0.10.0 新增，三轨通用）

`init.sh` 的 `ensure_codegraph()` 已做完**探测与建索引**（静默，不阻塞）。AI 只需处理一种情况：脚本输出 `CODEGRAPH_MISSING`。

### 静默五铁则（AI 必须遵守）

```
① 零新增用户命令   人永不需要敲 codegraph 任何子命令
② 零阻塞           建索引后台跑，init 绝不等它
③ 零噪音           已就绪时一个字都不提（⛔ 禁报「索引正常」这类废话）
④ 只在异常说一行   未装 / 库损坏 / 建议重建
⑤ 永不自动全量重建 index 可能耗时数分钟，只提示不执行
```

### 命中 `CODEGRAPH_MISSING` 时：用 `AskUserQuestion` 弹一次选择框

⛔ 禁止静默跳过（人会永远不知道自己少了什么），⛔ 禁止脚本自动 `npm i -g`（改全局环境是高风险操作，必须人点头）。

选择框必须讲清**装了得到什么**：

| 能力 | 装了 | 不装（降级形态） |
| :--- | :--- | :--- |
| 增量规划爆炸半径 | `impact` 算传递闭包，改一处知道炸到哪 | Glob/Grep 表层猜测，半径估偏 |
| 冗余检测 | 自动扫死代码 / 孤儿文件 / 重复实现 | 全量冗余清点基本瞎（该用途的命令 1.17.0 起暂停） |
| 精准回归 | `affected` 算出只需跑的测试 | 全量跑，QA 时间成本高 |
| 契约校准 | Architect 自动核对各模块 `api.md` / `data.md` 实现状态 | 手工 Grep 核对，易漏 |

- 选项 A「安装（推荐）」→ 执行 `npm i -g @colbymchenry/codegraph`（**注意包名带 scope**，裸 `codegraph` 是另一个包），装完依次跑 `codegraph install -y`（注册 MCP）→ `codegraph init`（建索引，后台）。
- 选项 B「跳过」→ 记一行到 `status.md`「当前卡点」，本次会话不再问。

> 安装是**一次性**动作。之后 watcher 自动追写 + daemon 复活时 catch-up 补账，人永不需要手动 sync。

### 索引体检（库已存在时，AI 读 `codegraph status --json` 三字段）

| 字段 | 命中 | 动作 |
| :--- | :--- | :--- |
| `initialized: false` | 库损坏 | 报一行，⛔ 不自动重建 |
| `pendingChanges` 非 0 | 有未追写改动 | 静默跑一次 `codegraph sync`（新鲜度保险） |
| `reindexRecommended: true` | 引擎版本升级过 | 报一行建议 `codegraph index -f`，⛔ 不自动执行 |

### `.cc-code/test/` 是测试代码目录（⛔ 绝不 ignore）

`init.sh` 新建 `.cc-code/test/`，且 `update_gitignore()` 只 ignore `backup/` 与**临时产物子目录**（`.cc-code/docs/check/artifacts/`、`coverage/`、`test-results/`），并写入注释警告。**测试代码是源码，被 ignore 就不进 codegraph 索引 → `affected` 永久失效**。同样必须入库的还有：`.cc-code/design/`（方向卡与样板板）与 `.cc-code/test/check/`（检测与断言脚本）；`.cc-code/test/visual/` 为暂停层（1.21.0 起不再新建）；⛔ 不许用 `*.png` / `screenshots/` 全局通配忽略截图。测试 glob 由 Architect 登记在 `project.md` 第六章。

## 第 2B' 步：前端风格与视觉目录（⭐1.11.0 改）

**本命令不问、不建任何设计稿文件。** 前端风格一律走 `/cc-code:plan-uiux`（模式一 定风格 / 模式二 改版），唯一视觉事实源是 `active/global/design.md`；旧项目根目录的 `design.pen` **原地保留：不读、不写、不转换**，也不再是视觉事实源。

`init.sh` 只做两件机械事，三轨通用：

| 目录 | 写者 | 入库 | 说明 |
| :--- | :--- | :--- | :--- |
| `.cc-code/design/` | uiux | ✅ 必须入 git | 方向卡、风格样板板与样板板截图（不是项目代码） |
| `.cc-code/test/check/` | 检测员独占 | ✅ 必须入 git | 检测脚本与断言脚本（修复轮零 LLM 重跑、deploy 主干重跑的数据基础） |

- 升级轨做一次**机械前端探测**（`package.json` 前端依赖，或源码里的页面组件文件）：无前端 → `design.md` 只建骨架并把状态标成「不适用（无前端）」，**不派 uiux**；有前端 → 建空骨架，交给 uiux 按审计迁移。
- 忽略口径：只忽略临时产物（`docs/check/artifacts/`、`coverage/`、`test-results/`）；⛔ 不许全局忽略截图，设计目录与基线必须入库。

## 第 2B'' 步：codex 护栏分发（⭐1.1.0 新增，可选）

主人声明用 **Codex CLI** 使用本项目时（或项目根已有 `.codex/`、主人主动提到 codex），补跑一次机械分发：

```
bash "$CLAUDE_PLUGIN_ROOT/scripts/init.sh" --codex
```

产物三件：`AGENTS.md → CLAUDE.md` 软链（宪法双端同源）｜`.codex/hooks.json + hooks/gate.sh`（可选写盘护栏，手动 `touch plan-lock` 才生效）｜`.codex/agents/*.toml`（pm/architect/dev/checker/uiux/curator 角色沙箱，唯一源 `agents/*.md` 的生成物；重跑会清掉源已删除的旧角色 toml，如 1.8.0 删除的旧综合规划角色）。

告知主人两件事（一次性）：① codex 首跑会在 `/hooks` 要求审查信任 gate.sh，trust 一次生效；② 写盘护栏是可选项：需要时 `touch .cc-code/.runtime/plan-lock` 开启、`rm` 关闭；1.25.0 起 plan 命令不再自动开启它，也不再进规划模式。⛔ 非.codex 用户不问不做（零打扰）。

## 写者分工与派发（2A / 2C 共用；⭐1.9.3）

> **主控只派不写。** 单一写者铁律的全文唯一出处 = `templates/Agent.md` 第一章（生成项目里的 `.cc-code/active/Agent.md` 第一章），本命令不复述，只列 init 里谁写哪个文件、按什么顺序派。

| 文件 | 唯一写者 | 派发顺序 |
| --- | --- | --- |
| `active/global/prd.md` + 各模块 `active/modules/<模块码>-<中文名>/prd.md` | **pm** | ① 先派 |
| `active/pages/<页码>-<页面名>/ux.md` / `active/global/ux-flow.md` / `active/global/design.md` | **uiux** | ② 再派（同一 agent 写 L2 三件） |
| `active/global/project.md` / `active/global/tasks.md` / 各模块 `active/modules/<模块码>-<中文名>/contract.md` / `data.md` / `api.md` / `active/global/api.md` | **architect** | ③ 再派 |
| `active/global/gates.md` / `active/global/bugs.md` | **checker** | ④ 最后派（无内容可迁则不派） |
| `active/global/status.md`、`backup/milestone-log.md` 行 | 主控 | 自己写 |
| `Agent.md` / 根 `CLAUDE.md` / `AGENTS.md` | init 脚本 | 机械覆盖，不派人 |

```
  主控（分拣 / 清点 / 派发 / 机械核对）
     │  任务说明 = 「读哪些文件 + 迁移要求 + 本轮要交回什么」（格式出处 Agent.md 第五章，不夹带主控的理解）
     ├─ 同一条消息并发创建四个持久写者
     ├─ pm        只收到：属于 prd 的内容 ──► 写 `global/prd.md` + 各模块 `modules/<模块码>/prd.md` ──► 交回报告
     ├─ uiux      只收到：属于 ux / ux-flow / design 的内容 ──► 写 `pages/<页码>/ux.md` / `global/ux-flow.md` / `global/design.md` ──► 交回报告
     ├─ architect 只收到：属于 project / data / api / tasks 的内容 ──► 写 `global/project.md` / `global/tasks.md` / 各模块 `contract.md` / `data.md` / `api.md` / `global/api.md` ──► 交回报告
     └─ checker   只收到：属于 gates / bugs 的内容（有才派）──► 写 `global/gates.md` / `global/bugs.md` ──► 交回报告
  ⛔ 各写各的文件、互不读对方文件；architect 需要页面依赖时只读 uiux 已交回的摘要，不重复冷启动
  ⛔ subagent 不能问主人：拿不准的点写进报告交回主控，由主控交人
```

## 第 2T 步：接管取证（⭐1.20.0，Track A 旧项目 + Track D 升级的收尾补取证；init 只跑这一次）

> 目标：旧项目 init 之后，`active/` 里**能由代码确定的事实 100% 完整、准确**，并生成可交互的静态文档站（架构图 / ER 图 / 时序图 / 接口文档 / UX 截图墙）。**开发者的心智负担只放在项目逻辑与前端原型**：事实全由脚本从代码取得，只有「业务规则对不对」才交人。规则出处：事实区块 = `templates/Agent.md` 第一章「事实区块」；取证与合并细则 = `scripts/takeover-*`，本节只讲编排。

### 与人的交互：只在开头问一次，之后零参与

```
  脚本：bash "$CLAUDE_PLUGIN_ROOT/scripts/takeover-env.sh" "$(pwd)"       （30ms，只读）
        │  输出每一项工具「有 / 缺 / 缺了怎么降级」
        ▼
  主控：把结果用一张表告诉主人，然后唯一一次询问：「环境是否就绪？允许启动项目取证吗？」
        │   就绪 / 允许 ──► TAKEOVER_ALLOW_START=1   全量取证
        │   未就绪 / 不允许 ──► TAKEOVER_ALLOW_START=0   只做静态，降级写进文档站首页
        ▼
  ⛔ 之后全程不再向主人提问、不再等确认（测试账号由 cc-code 自己建，不问主人要）
```

### 编排（主控照抄，机械活全在脚本里）

```
  ① bash "$CLAUDE_PLUGIN_ROOT/scripts/takeover-run.sh" facts "$(pwd)"
        分桶恒等式 ─► 静态取证 ─► 依赖图 ─► 后端运行时 ‖ 前端运行时(并发) ─► 合并 ─► 事实逐行写入 active/
        │
  ② 同时派三个写者（一条消息并发，各写各的文件，互不读对方文件）
        ├─ pm        只写 `global/prd.md` + 各模块 `modules/<模块码>/prd.md` 区块外（业务规则 / 验收断言；代码反推的标「逆向·待确认」）
        ├─ uiux      只写 `pages/<页码>/ux.md` / `global/ux-flow.md` / `global/design.md` 区块外（交互五态、布局说明、风格方向；无前端不派）
        └─ architect 只写 `global/project.md` / `global/tasks.md` / 各模块 `contract.md` / `data.md` / `api.md` / `global/api.md` 区块外（用途、选型意图、错误码含义、动态写法补全）
           任务单 = 「读哪个路径 + 区块外补什么 + 交回什么」，路径是 `.cc-code/active/global/*.md`、`.cc-code/active/modules/<模块码>/*.md`、`.cc-code/active/pages/<页码>/*.md` 与 `.cc-code/.takeover/facts.json`；主控不摘取内容
        │
  ③ bash "$CLAUDE_PLUGIN_ROOT/scripts/takeover-audit.sh" "$(pwd)"
        事实区块被删改 → 脚本整块写回；幽灵项 / 占位 → 清单
        │   清单非空 ──► 只对涉及文件的写者续接补一轮，最多 3 轮；仍有缺口 ──► 在文档里标「逆向·待确认」，⛔ 不拦、不报告、不「下次再补」
        ▼
  ④ bash "$CLAUDE_PLUGIN_ROOT/scripts/takeover-run.sh" finish "$(pwd)"
        复核 ─► 生成静态文档站 `.cc-code/docs-site/` ─► 起只读静态服务 ─► 输出结果表（含完整 http:// 地址）
```

### 收尾输出（只给这个，⛔ 不报数量、不写对账报告、不写「全部着落」）

`takeover-run.sh finish` 的 stdout 就是给主人看的全部内容：一张「页面 / 地址 / 备注」表（备注只写降级原因，没有就空）；若 `.cc-code/.takeover/pending.json` 非空（主控把写者交回的「需要主人判断的业务问题」原文逐条写入），表后只列这些业务问题。**主控不重述、不总结、不加戏。**

### 降级（全部由脚本自动处理并写进文档站首页，⛔ 不向主人确认）

| 情况 | 脚本的处置 |
| --- | --- |
| 没有 node 18+ | 只产出文件清单；接口 / 页面 / 数据表 / 文档站全部跳过 |
| 没有 Chrome / Edge | 不出截图与实际样式；页面清单仍由静态扫描生成 |
| 没有 python3 | 不起 http 服务，结果表给 `file://` 地址 |
| 项目起不来 / 依赖没装 / 超时 | 后端、前端运行时降级为静态，原因写明；已完成的部分照样落盘 |
| 检测到非本机数据库连接 | 拒绝建测试账号，登录后的页面不取证 |
| 路由 / 表名不是字面量（动态注册） | 运行时取到则收录；取不到则记 `file:line` 交 architect 读这几处代码补全 |
| 语言暂无符号解析 | 按文件级收录，不丢 |

### 写者的硬规则

事实区块内的行**一个字都不许删改**（被删会被脚本写回）；只在区块外补业务语义。从代码反推出、脚本证明不了的业务规则（取消订单是否回补库存之类）**必须标「逆向·待确认」**。取证脚本做不到的（时序图的动态分发、消息队列消费者、定时任务）不假装有，由写者在区块外注明「静态链路未覆盖」。

## 第 2A 步：Track A 旧 CLAUDE.md 分拆协议（理解力活，由各文件的写者 agent 完成）

仅 Track A 执行。读取 `.cc-code/backup/YYYY-MM/CLAUDE.md.legacy` 的只有主控，**主控只做「原文分拣」**：按下表把旧内容的段落**原文**（不改写、不总结、不丢）分到各层，然后按上一节顺序派写者落盘。

```
  A1 主控读 legacy 全文 ──► 按下表分拣：每段原文 → 一个目标文件（拿不准归 project.md 兜底）
        │                   并列一张「段落 → 去向」清单，每段必有着落
        ▼
  A2 派 pm         只收到分拣给它的 prd 原文段落 + 模板路径 ──► 落 prd.md
        ▼             （pm 不读旧 CLAUDE.md 全文，只看任务说明里这几段）
  A3 派 uiux       只收到分拣给它的 ux / design 原文段落 + 模板路径 ──► 落 ux.md / design.md
        ▼
  A4 派 architect  只收到分拣给它的 project / data / api 原文段落 + 模板路径 ──► 落 L3 三件
        ▼
  A5 派 checker         只收到分拣给它的 gates / bugs 原文段落（有才派）──► 落 gates.md / bugs.md
        ▼
  A6 主控自己写 status.md（进度类）与 milestone-log 行（历史类）
```

| 旧 CLAUDE.md 中的内容 | 目标文件 | 写者 | 归并方式 |
| --- | --- | --- | --- |
| 项目角色定义、权限规则、工作流约定、agent 路由 | `active/global/project.md` 的「特殊约束」 | architect | `Agent.md` 是插件规范文件（脚本已用模板新建），不再接收项目内容；项目差异一律写进 `project.md` |
| 业务规则、功能逻辑、模块职责、边界约束 | `active/global/prd.md` + 各模块 `active/modules/<模块码>-<中文名>/prd.md` | pm | 全局内容填「需求摘要 / 模块清单 / 全局规则 / 不做」；模块内容按模块填入「核心规则 / 边界与异常」 |
| 验收标准、测试要求 | 各模块 `active/modules/<模块码>-<中文名>/prd.md` 的断言表 | pm | 填为**编号稳定**的验收断言（`A-<模块码>-<序>`）；`gates.md` 只装实测结果，不装标准 |
| 技术栈、框架、语言、目录结构、编码原则（KISS/SOLID 等） | `active/global/project.md` | architect | 填入「技术栈概览 / 目录规约 / 特殊约束」 |
| 数据模型 interface、字段规则、DB 列对齐 | 各模块 `active/modules/<模块码>-<中文名>/data.md` | architect | 填入「Interface / 字段规则矩阵 / DB 列对齐」 |
| API 路由、请求响应格式、错误码 | 各模块 `active/modules/<模块码>-<中文名>/api.md` + 全局 `active/global/api.md` | architect | 按模块填入接口契约 + 状态标记；全局约定 / 错误码 / 覆盖总表填 `global/api.md` |
| 当前进度、待办、卡点、正在做的模块 | `active/global/status.md` | 主控 | 填入「当前坐标 / 下一步目标」 |
| 历史变更、版本记录、里程碑 | `backup/milestone-log.md` | 主控 | 按 `Agent.md` 归档规范逐条追加流水行；全文已在 `CLAUDE.md.legacy` 快照留档；⛔ 不落 `active/global/status.md` |
| 已知 bug、待修清单 | `active/global/gates.md`（需要时同步 `active/global/bugs.md`） | checker | 填入 Critical / Minor Failures |
| 页面结构、ASCII 布局原型、组件清单、交互五态、响应式与断点 | `active/pages/<页码>-<页面名>/ux.md` | uiux | 按页目录填入（每页 2.1~2.6） |
| 跨页流转、前端形态表、页面清单 | `active/global/ux-flow.md` | uiux | 形态表 / 页面清单 / 跨页流转在全局文件写一次 |
| 视觉规格、色值、字体与排版、间距与栅格、圆角 / 阴影、动效、图标与图像、组件长相 | `active/global/design.md` | uiux | 按 `templates/design.md` 章节填入；⛔ 不留在页面 `ux.md` |
| 旧 pen 项目（根目录 `design.pen`） | 不迁移 | — | 原地保留，⛔ 不读不写不转换；视觉事实源改 `active/global/design.md`，主控在报告里登记一行 |
| 无法归类的杂项 / 项目背景 | `active/global/project.md` 的「特殊约束」 | architect | 兜底，绝不丢弃 |

铁律：分拣时每一段信息都要有着落，拿不准的归 `project.md` 兜底；落盘完成后主控用机械方式核对「段落 → 去向」清单无遗漏（清单里无「待定」行）；旧 `CLAUDE.md` 已被入口模板覆盖，无须保留原状。
**路径联动**：若 legacy 内容引用了被迁移的旧文件名（如 `PRODUCT_SPEC_V2.md`），主控把 `backup/YYYY-MM/migration_manifest.md` 里对应的映射行一并写进任务说明，由写者落盘时把原文里的旧路径改写为新相对路径（如 `.cc-code/docs/PRODUCT_SPEC_V2.md`）。

## 第 2C 步：Track D 升级迁移协议（理解力活，由各文件的写者 agent 完成）

仅 Track D 执行。**⛔ 全程零删除铁律：`init.sh` 里没有一句 `rm`。旧物只会被 `cp` 快照与 `mv` 归位，内容永远可回溯。**
**⛔ 主控全程不 Edit / Write 任何角色文件**：D3 ~ D5 按「写者分工与派发」逐文件派写者，每个 agent 只收到「自己文件的旧快照路径 + 对应模板路径 + 迁移要求」，只写自己的文件；先 pm、后 uiux、再 architect、最后 checker；status 主控自己写。

```
D1 归档快照   脚本已做：cp active/ + .cc-code 根层 md
              → backup/YYYY-MM/pre-upgrade-<旧版>/    ← 只读后悔药
              原位一个字未动，active/ 全程可用，中断也不瘸
     ▼
D1.5 规范文件 脚本已做：Agent.md / 根 CLAUDE.md / AGENTS.md 先快照进 spec/，
              再机械覆盖为插件模板新版（项目不自定义 Agent.md 权限）
     ▼
D2 清点       脚本已做：→ backup/YYYY-MM/upgrade_audit.md（四类差异表）
              并对缺失的角色文件补建模板空骨架（已存在的一个字不动）
     ▼
D3 迁移       ⭐写者 agent：读 audit → 按层判据把内容搬到规范位，一段不丢
     ▼
D4 补层       ⭐写者 agent：按 templates/ 骨架补齐自己文件的缺失段
     ▼
D5 ⛔校验门   ⭐各写者自检交回 → 主控只跑机械检查（grep / 计数 / cmp），未全命中即停手报清单，禁止归位
     ▼
D6 归位       脚本机械动作：init.sh --relocate（mv 进 superseded/，零删除）
     ▼
D7 盖戳       脚本机械动作：init.sh --stamp（仅校验全过才允许）
```

### D3 迁移映射表（按 audit 的四类分别处置；动作由对应文件的写者执行）

| audit 类别 | 判据 | 迁移动作 |
| --- | --- | --- |
| ① 规范位缺失 | `active/global/<canon>.md`、`active/modules/<模块码>-<中文名>/<file>.md` 或 `active/pages/<页码>-<页面名>/ux.md` 不存在 | 脚本已按 `templates/` 补建空骨架（只补缺的）；该文件的写者再找同层等价物（见下表）迁入填充；确实没有则保持骨架；`global/status.md` 由主控填 |
| ② 位置偏离 | 旧单文件躺在 `active/` 根或 `.cc-code/` 根层（`prd.md` / `ux.md` / `design.md` / `project.md` / `data.md` / `api.md` / `tasks.md` / `status.md` / `gates.md` / `bugs.md`） | 内容整体由写者迁入对应规范位（`active/global/<同名>`，`ux` 按页迁 `active/pages/<页码>-<页面名>/ux.md`、跨页流转迁 `active/global/ux-flow.md`，模块内容迁 `active/modules/<模块码>-<中文名>/`）；原件留待 D6 归位 |
| ③ 规范外多余 | 文件名不在规范集（`global/` 8 件 + 模块 `prd` / `contract` / `api` / `data` + 页面 `ux`）之列 | 主控按下表**整文件分拣**（只分派快照路径，不改写不摘抄），写者按下表归并；**兜底 `project.md` 的「特殊约束」，绝不丢弃** |
| ④ 规范位已就位 | 位置对 | ⚠️ **位置对不代表格式对** —— 转 D4 做骨架格式体检（0.9.0 起 8 个角色文件全检；`Agent.md` 由脚本覆盖，不在此列） |

**规范外文件的归并判据（按内容性质，不看文件名）：**

| 旧文件典型内容 | 归并目标 | 层 | 写者 |
| --- | --- | --- | --- |
| 页面结构 / ASCII 布局原型 / 组件清单 / 交互五态矩阵 / 断点 | `active/pages/<页码>-<页面名>/ux.md` 对应页目录 | L2 | uiux |
| 跨页流转 / 前端形态表 / 页面清单 | `active/global/ux-flow.md` | L2 | uiux |
| 视觉规格 / 色值 / 字体与排版 / 间距栅格 / 圆角阴影 / 动效 / 图标图像 / 组件长相 | `active/global/design.md` 对应小节 | L2 | uiux |
| 旧设计系统段（老 `ux.md` 里的色值、字体、圆角、阴影、样式实现） | `active/global/design.md` 对应小节（迁完从页面 `ux.md` 移除） | L2 | uiux |
| 旧 pen 项目（根目录 `design.pen`） | 不迁移：原地保留、⛔ 不读不写不转换；视觉事实源改为 `active/global/design.md` | — | 主控在报告里登记一行 |
| 业务规则 / 模块职责 | `active/global/prd.md`（跨模块）+ `active/modules/<模块码>-<中文名>/prd.md`（模块） | L1 | pm |
| 验收标准 / 断言 | `active/modules/<模块码>-<中文名>/prd.md` 断言表 | L1 | pm |
| 阶段实现方案 / 任务拆分 | `active/global/project.md` 对应章节 + `active/global/tasks.md` 任务行 | L3 | architect |
| 历史变更 / 版本记录 / 里程碑 | `backup/milestone-log.md` 逐条追加（格式见 `Agent.md` 归档规范），全文留在 D1 快照 | — | 主控 |
| 踩坑记录（`errors.md`，**0.5.0 已废除**） | 不并入 active/；D1 快照已存档，在 `project.md` 特殊约束留一行指针 | — | architect |
| 数据模型 / 字段规则 | `active/modules/<模块码>-<中文名>/data.md` | L3 | architect |
| 接口 / 错误码 | `active/modules/<模块码>-<中文名>/api.md` + `active/global/api.md` | L3 | architect |
| 旧 `Agent.md`（D1 快照）里模板没有的项目自定义段（如角色权限自定义） | `active/global/project.md` 特殊约束（原文并入；`Agent.md` 本体已被模板覆盖） | L3 | architect |
| 无法归类 | `active/global/project.md` 特殊约束（兜底） | L3 | architect |

> ⚠️ **拆分偏离**（旧版把 L2 拆成多个文件，如 `flow.md` + `front.md`）→ 按上表分别并入 `active/global/ux-flow.md` 与对应页面 `ux.md` 的不同段落，**不是二选一，是都要**（同一份快照路径可同时给多个写者，各取自己层的内容）。
> ⚠️ 断言编号迁移时**永久稳定**：旧编号原样保留，绝不重排、绝不复用。遇到已作废条目（含旧版的删除线条目）→ pm 原文整行搬 `backup/retired/modules/<模块码>/prd.md` 或 `backup/retired/global/prd.md`，⛔ 不留在 active（规则见 `Agent.md` 第四章第 5 条）。若旧版另起了字母段（如 `B1..Bn`），**写者在报告里交回主控报告主人由其定夺**沿用还是归正，写者不擅自改。

### D4 补层：各规范文件骨架格式体检（⭐0.9.0 扩容，1.11.0 加 design.md，1.29.0 目录化）

> ⚠️ **0.8.0 及以前只体检 `Agent.md`，另外几个文件「只要在 active/ 里就算 OK」** —— 内部是旧格式还是新格式无人过问。
> 后果：`gates.md` 停在旧的逐轮流水格式、`ux.md` 缺 `U` 编号、`design.md` 缺状态行与数值章节，盖戳后判 Track C 更不体检，**旧格式永久留存、永无自愈机会**。
> 0.9.0 起：**逐个比对规范文件 ⟷ `templates/` 对应模板的骨架**。1.9.3 起 `Agent.md` 由脚本机械覆盖为模板新版，不再由 AI 体检 / 补段；其余规范文件各由自己的写者体检。1.29.0 起规范位目录化：`active/global/` 下各件、`active/modules/<模块码>-<中文名>/` 下各件、`active/pages/<页码>-<页面名>/ux.md`。

```
for 每个规范文件 X（由 X 的写者自己做）:
  X ∈ { global/status, global/prd, modules/<模块码>/prd, pages/<页码>/ux, global/ux-flow, global/design, global/project, modules/<模块码>/contract, modules/<模块码>/data, modules/<模块码>/api, global/api, global/tasks, global/gates }
  ├─ 取 templates/ 对应模板的「骨架」= 全部 ## / ### 标题 + 关键表头 + 纪律段
  ├─ 检对应 active 规范位文件是否具备该骨架
  │    ├─ 具备 → 过
  │    └─ 缺失 → ⭐补齐骨架，并把项目原有内容按语义**填入对应段**
  │              （项目已填内容原位保留，只在缺失处补骨架）
  └─ 项目有、模板没有的段落 → 判性质：
       ├─ 过程性 / 历史性（「第 N 轮回归」「增量 F-n」「迁移清单」「漂移登记」）
       │    → 迁冷归档（checker 报告去 docs/check/，方案与裁决去 backup/YYYY-MM/）
       │      并在 `backup/change-log.md` 追加一行指针（⛔ 不在 active 文件内留台账）
       └─ 项目自定义业务内容 → 原样保留（不擅自删、不擅自搬）
```

**⛔ 零删除铁律照旧**：一律 `cp` / `mv`，无 `rm`。D1 快照是回滚点。

**各文件必检骨架项**（缺了会怎样）：

| 文件 | 写者 | 必检骨架 | 缺了会怎样 |
| --- | --- | --- | --- |
| `global/prd.md` + 各模块 `modules/<模块码>/prd.md` | pm | 全局：第0章 需求摘要（端与形态 / 默认栈与家族）· 模块清单 · 全局规则 · 不做清单；模块：本模块断言表（`A-<模块码>-<序>`）· 写入纪律段 | 断言散落各处，QA 拿不全尺子；端与形态无结论 |
| `pages/<页码>/ux.md` + `global/ux-flow.md` | uiux | 全局：第1.1节 前端形态表（按端一行）· 第1.2节 页面清单 · 跨页流转 · 写入纪律段；页面：每页 2.1~2.6 · 写入纪律段；⛔ 不出现任何色值 / 字体 / 圆角 / 阴影 | **UI/五态无判定编号 → gates 无法逐条溯源，覆盖率是黑洞**；视觉实现混进行为层 |
| `global/design.md` | uiux | 第0章 状态四值（与 `status.md`「风格：」对应）· 第一章~第十一章 章节 · 写入纪律段 | 视觉数值无源 → 执行器判不了视觉门，主题无从生成 |
| `global/gates.md` | checker（检测员） | 范围与结论摘要 · 逐条结果矩阵（含「连续 / 回归」「根因类别」两列）· 不符合清单 · 写入纪律段（1.17.0 起是 check-fix 的本次检测明细，不再设 V 段与五分母覆盖率） | **退化成逐轮流水日志** |
| 各模块 `modules/<模块码>/api.md` + `global/api.md` | architect | 写入纪律段；全局约定 / 错误码 / 覆盖总表在 `global/api.md` | 同一 path 散成 N 段补丁，Dev 得脑内拼接 |
| 各模块 `modules/<模块码>/data.md` | architect | 写入纪律段 | 同一张表散成主体 + N 个扩展段 |
| `global/project.md` | architect | 写入纪律段 · **第一章第1节 前端组件库家族** · 第六章 检测基建行 · **「模块归属」表**（模块码 ｜ 只准写 ｜ 依赖模块，「公共」行兜底共享文件）· 第九章 指针（任务清单见 `tasks.md`，模块依赖见模块归属表） | 家族 / 主题入口 / 启动与构建命令无处登记；check-fix 与 deploy 主干重跑圈不了范围 |
| `global/tasks.md`（1.18.0 起，缺则补建，不计入规范文件分母；1.23.0 起为**本机文件**，init 脚本已摘出 git 索引） | architect | 单一任务表（任务号 ｜ 功能 ｜ 模块 ｜ 内容 ｜ 覆盖断言 ｜ 状态）· 头部并发上限行 | 执行器拿不到调度，只能单模块串行跑（交人报告会明说「本次未并发」） |
| `global/status.md` | 主控 | 当前坐标 · 卡点 · 下一步 · **「风格：」行**；旧版残留的「当前激活角色」行清掉，「当前执行阶段」行改名「当前流程 / 步骤」（它是主控记录的坐标，不是角色） | 坐标丢失，AI 发散；风格门无判据 |

#### D4.1 存量归位（旧格式 → 新骨架，一次性）

体检发现下列形态时，按表归位（**内容零删除，只换位置**；动作由「谁做」列的写者执行）：

| 发现的旧形态 | 谁做 | 归位动作 |
| --- | --- | --- |
| 任意 active 文件有 `## 增量 F-n` 章节 | 该文件的写者 | 章节内的**当前态规格**就地合并进对应小节（同 interface / 同 path / 同模块 / 同页面合成一段）；**过程性内容**（需求清单 / 冲突收敛表 / 漂移登记 / 迁移清单）迁 `backup/YYYY-MM/`（冷归档）；`backup/change-log.md` 补一行 |
| `global/prd.md` 或各模块 `modules/<模块码>/prd.md` 断言散在多个增量小节 | pm | 全部**并回对应模块 `prd.md` 的断言表（`A-<模块码>-<序>` 原样，禁重排）**；原小节的过程内容迁 `backup/YYYY-MM/`（冷归档） |
| `global/gates.md` 有「第 N 轮回归 / 第 N 轮验收」章节 | checker | 各轮详情迁 `docs/check/<日期>-round-N.md`，原文整段搬 `backup/retired/global/gates.md`；结果**汇总进 第二章 追溯矩阵**（每断言一行，取最新一轮结论），章节从 active 移除 |
| active 文件文末有「附录 / 变更台账」章节 | 该文件的写者 | 台账行逐条迁 `backup/change-log.md`（格式见 `Agent.md` 归档规范），删除该附录章节；详情列指向旧 `docs/plans/` 的改指 `backup/change-log.md` 同 F 号行 |
| `pages/<页码>/ux.md` 五态矩阵无 `U` 编号 | uiux | 按 `U<页章号>.<元素序>.<态>` 补编号（**首次发号即永久固定**）；报告里交回本次发号范围，由主控报主人 |
| `pages/<页码>/ux.md` 里混有色值 / 字体 / 圆角 / 阴影 / 样式实现（旧「全局设计系统」段） | uiux | 原文整段迁入 `active/global/design.md` 对应小节；迁完从页面 `ux.md` 移除；`global/design.md` 第0章 状态按现状写（无前端写「不适用（无前端）」） |
| `global/project.md` 第九章 有真实的阶段表 / 模块表（非占位），而 `global/tasks.md` 是模板 / 空（1.18.0 起拆分来源改为 `tasks.md`） | architect | 把 第九章 的内容迁成 1.23.0 新格式：模块写进 `global/project.md`「模块归属」表（模块码 ｜ 只准写 ｜ 依赖模块；共享文件归「公共」行），任务写进 `global/tasks.md` 单表（任务号 ｜ 功能 ｜ 模块 ｜ 内容 ｜ 覆盖断言 ｜ 状态）；`global/project.md` 第九章 就地改成一句指针；第九章 原文整段 append 到 `backup/retired/global/project.md`；搬完跑 `bash "$CLAUDE_PLUGIN_ROOT/scripts/tasks-lint.sh"`，不到 `LINT=ok` 先交回清单由主控报主人，⛔ 不自行改拆法 |
| `global/tasks.md` 是 1.18~1.21 旧三张表（阶段表 / 模块表 / 任务表） | architect | 同上一行：模块表「只准写」列迁成 `global/project.md` 模块归属表，阶段 / 任务行压平成单表任务行（任务号原样保留，功能列补 `MVP`）；旧三张表原文整段 append 到 `backup/retired/global/tasks.md`；跑 tasks-lint.sh 到 `LINT=ok` |
| `.cc-code/test/check/` 下有旧片目录（按片命名）或 `bugs/B-n/` 旧复现目录（1.21 及以前；1.28.0 起不再新建） | checker | 按各脚本覆盖的断言与工单「范围」字段判模块，把目录**原样 `mv`** 进 `.cc-code/test/check/<模块码>/`（复现目录改名 `bug-<日期>-<简述>/`）；归不出模块的留在 `_legacy/` 并交回清单；归位后跑 `bash "$CLAUDE_PLUGIN_ROOT/scripts/check-scope.sh" rerun` 确认全部 run.sh 仍可跑，结果写进交回报告 |
| `global/gates.md` 视觉结果散在各轮流水里 | checker | 视觉层 1.17.0 起暂停：不迁、不补 V 段，遗留的视觉行原样留在原处（逐轮详情仍可迁 `docs/check/`，原文整段搬 `backup/retired/global/gates.md`） |
| 各模块 `modules/<模块码>/api.md` / `data.md` 混入验收断言 | architect → pm → architect | architect 先把混入的断言**原文**清单交回；主控原样转交 pm（pm 不读 L3，只看这份清单）确认对应模块 `prd.md` 确有对应断言，**没有则 pm 先补进该模块断言表**；pm 交回后，主控续接 architect 删除 `api.md` / `data.md` 里的副本（各模块 `prd.md` 断言表是唯一源） |

> ⛔ 归位量大时（如 `gates.md` 数百行流水），**写者先交回清单，主控报主人，逐文件请示后再动手**，禁止一次性批量重写。

#### D4.2 Agent.md 规范段 → 脚本机械覆盖（⭐1.9.3 改）

`Agent.md` 是插件规范文件，唯一写者 = init 脚本：D1.5 已把它整份覆盖为 `templates/Agent.md`（旧版快照在 `backup/YYYY-MM/pre-upgrade-<旧版>/spec/Agent.md`）。**不再逐段比对、不再由 AI 补段**——旧版里模板没有的项目差异，已在 D3 交 architect 并入 `global/project.md` 特殊约束。

主控的机械核对：`cmp active/Agent.md "$CLAUDE_PLUGIN_ROOT/templates/Agent.md"` 无差异；旧 `global/status.md` 里「当前激活角色」行的清理属 `global/status.md`（主控自己的文件），见上表。

### D5 校验门（⛔ 未过禁止进 D6）

**各写者先对自己的文件自检、把结果写进报告交回；主控只汇总清单与跑机械检查（grep / 计数 / cmp），不改任何文件。**

**校验一：内容不丢**

```
各写者逐条核对 D1 快照里属于自己文件的每个旧文件的每一节：
  ├─ 在新规范位找到对应内容？
  │    ├─ 是 → 记入迁移映射表
  │    └─ 否 → 记入「未着落清单」
  └─ 主控汇总各写者的未着落清单；非空
       ⛔ 停手：报清单给主人，禁止调 --relocate、禁止调 --stamp
       → 主人裁决每一条（补迁 / 确认可弃 / 延后）后才放行
         （补迁 = 续接对应写者去补，主控不自己补）
```

**校验二：骨架完备**（⭐0.9.0 新增，与校验一同为硬门）

```
各写者逐个核对自己文件的 D4 骨架清单：
  ├─ templates/ 对应模板的每个 ## / ### 标题与关键表头，在对应 active 规范位文件都能检索到？
  │    ├─ 是 → 过
  │    └─ 否 → 记入「骨架缺失清单」
  └─ 主控汇总；骨架缺失清单非空
       ⛔ 停手：报清单给主人，禁止盖戳
       → 这一门专治「文件在位置上、格式却停在旧版」（0.8.0 及以前 gates.md 的典型病灶）
```

`global/design.md` 额外硬条件：第0章 状态行取四值之一、且与 `global/status.md`「风格：」按 `templates/design.md` 第0.2节 一一对应；有前端但状态仍是「不适用（无前端）」→ 记入骨架缺失清单，⛔ 不盖戳。

辅助校验（主控机械跑，只读）：新规范位文件字节数 ≥ 对应旧文件之和的合理比例；旧文件的每个 `## ` 标题都能在新位置检索到；`grep -c '## 增量 F-' active/global/*.md active/modules/*/*.md active/pages/*/*.md` 应为 0（增量章节已就地收敛）；`cmp active/Agent.md` 与模板一致。

### D6 归位（零删除的「清理」，脚本机械动作）

```bash
bash "$CLAUDE_PLUGIN_ROOT/scripts/init.sh" --relocate \
     active/<已迁移的旧文件> ... <根层冗余.md> ...
```

| 类别 | 举例 | 归位么 |
| --- | --- | --- |
| 位置偏离的原件 | 旧 `active/prd.md` / `active/ux.md` 等单文件（已迁入 `active/global/prd.md`、`active/pages/<页码>/ux.md` 等规范位） | ✅ 归位 |
| 拆分偏离的分片 | `flow.md` `front.md`（已并入 `active/global/ux-flow.md` / 页面 `ux.md` / `active/global/design.md`） | ✅ 归位 |
| 规范外已归并 | `plan.md` `changelog.md` `index.md` | ✅ 归位 |
| 规范外已废除 | `errors.md` | ✅ 归位（内容在 D1 快照 + superseded） |
| 规范文件本体 | `active/global/prd.md` `active/modules/<模块码>/…` `active/pages/<页码>/…` **`active/global/design.md`** 等 | ❌ 脚本会**拒绝**，绝不归位（`global/design.md` 是 L2 视觉半边，归位即丢视觉源） |
| `design.pen`（根目录） | 旧 pen 项目 | ❌ 原地保留，不读不写不转换、不入 superseded |
| `backup/` | 全部 | ❌ 绝不动，冷数据是最后防线 |
| `references/` | 全部 | ❌ 经验资料库，绝不动（脚本 D2 只补建缺失的骨架，条目由 curator 写） |
| `.cc-code/design/` | 方向卡、样板板与截图 | ❌ uiux 产物，不是冗余；任何情况下都不归位 |
| `.cc-code/test/visual/`（暂停层） | 视觉测试与截图基线（1.21.0 起不再新建） | ❌ 历史产物必须入库，绝不归位 |
| `docs/` `images/` `scripts/` `tests/` | 全部 | ❌ 只在报告里清点，交主人处置 |
| 项目源码 / 测试目录 | `src/` 等 | ❌ Dev 域，绝不碰 |

### D7 盖戳 + 报告（脚本机械动作）

```bash
bash "$CLAUDE_PLUGIN_ROOT/scripts/init.sh" --stamp
```

最后向主人报三张表：**迁移映射表**（旧位 → 新位 → 校验结果）、**归位清单**（原位 → `superseded/`）、**未着落清单**（应为空）。并注明 D1 快照位置作为回滚点。

**D8 补取证（⭐1.20.0）**：盖戳后接着走**第 2T 步**（旧项目的接口 / 页面 / 数据表 / 设计变量事实写进 active、生成静态文档站）。D8 与 D1~D7 是两件事：迁移保护（戳未盖＝迁移未完成）不变，取证一次性做完，不留「下次再补」。

## 第 3 步：进入状态机循环

1. Read 根目录 `CLAUDE.md` → 按其「会话开启协议」执行。
2. Read `.cc-code/active/Agent.md` → 读文件路由权限表（角色 = 被派出的 agent，Agent.md 不再有「当前激活角色」字段）。
3. Read `.cc-code/active/global/status.md` → 同步坐标。
4. 按 `cc-code` skill 协议持续约束后续行为（热数据由各文件的唯一写者写，主控只写自己的文件，见 `Agent.md` 第一章 / 第二章）。
