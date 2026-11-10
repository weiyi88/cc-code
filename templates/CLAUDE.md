# 🧭 CLAUDE.md — cc-code 工作流入口

> 本项目由 **cc-code 极简开发工作流系统**管控。
> 本文件是入口引导，**不存业务状态**。真正的状态机在 `.cc-code/active/`。
> 本文件（及软链 `AGENTS.md`）与 `active/Agent.md` 同为**插件规范文件**，唯一写者 = init 脚本（升级时先快照、再机械覆盖为插件模板新版）；⛔ 主控 / 任何 agent 都不手改，项目差异一律写进 `active/project.md`（architect 写）。
> ⚠️ 每次会话开启，必须先执行下述「会话开启协议」，再回答任何问题。

## 🚪 会话开启协议（每次必执行，顺序不可变）

1. **先读导航** — `.cc-code/docs/INDEX.md` 存在时只读它，按当前角色与任务打开指定片段；不存在时，Read `.cc-code/active/Agent.md` 的主控职责、文件分层与当前角色卡，不默认通读无关角色和全部协议。
2. Read `.cc-code/active/status.md` → 获取当前坐标（现在在做什么、卡在哪）
3. 仅按 `Agent.md` 第三章 对应 agent 的权限读写文件，禁止越权；主控不扮演任何 agent、不代写任何角色文件。固定资料由上下文生成器机械提取，禁止为找规则而全量读取。
4. **刷新场域档案快照** — 运行 `node scripts/profile-merge.mjs <项目根>`（失败按缺省值继续，⛔ 不阻断）；各 agent 只读 `.cc-code/.runtime/profile.effective.md` 里自己那一节。

## 🏛️ 宪法原则（凌驾于下列铁律之上，冲突时以此为准）

**只对结果负责，不在乎过程。** agent 写代码很快，唯一要问的是：结果符合需求吗？

**不允许有任何形式的代码注释，人不会codereview。** 代码自己说明自己；细则唯一出处 = `project.md` 第二章第 6 条（工具读取的指令：shebang、lint / 编译器指令，不算注释）。

```
   尺子   ── 结果对照需求（prd / ux / design / api / data）；不审实现过程
   落盘   ── 只存结论（是什么、错在哪、影响什么、怎么修）；过程不落盘
   对主人 ── 只讲结果和影响（业务语言），不讲怎么实现
   人介入 ── 只在结果对不上需求、或需求本身要改时；其余流程自行推进
```

## ⚖️ 五大铁律（贯穿全会话）

1. **上下文最小化** — 只读当前任务所需最小文件集，禁止全量读取。
2. **调度异步化** — 启动即并行创建 pm / uiux / architect；pm 先出模块清单，uiux 与 architect 按模块追，机器不因等主人而停。派哪个 agent 就是哪个角色，禁止越权、禁止主控代笔（含 init / 升级 / 迁移：要改某角色文件，一律派它的写者 agent，主控自己不 Edit / Write）。
3. **记忆外部化** — 进度/踩坑/归档全部落到 `.cc-code/` 静态文件，禁止凭记忆作答。
4. **active 三判据** — `active/` 永远保持**最新 + 最完整 + 最纯净**：

```
   最新   ── 同一对象只有一处描述且是当前态 ⛔禁新开「增量 F-n」章节, 就地改写
   最完整 ── 每个待验维度都有稳定编号: A(prd 第1.5节) 管逻辑/链路/接口,
             U(ux 第2.3节) 管 UI/五态；视觉 V 编号随视觉层暂停，gates.md 已无 V 段
   最纯净 ── 只答「现在是什么」; 过程不落盘(change-log 留痕), 交付前检测→gates.md, 机器产物→.cc-code/docs/check/
             过期内容 → backup/retired/<源文件名>.md（原文整段搬走, 一字不丢）
```

写入前三问：① 已有对应小节吗？→ 就地改写。② 在答「现在是什么」吗？→ 否则落 `docs/`。③ 别的层有了吗？→ 只留指针。

5. **就地更新 + 搬运归档** — 写 `active/` 只动有变化的那几行；新增插进它该在的小节；过期内容原文整段搬进 `backup/retired/` 后从 active 移除。⛔ 不整份重写、⛔ 不往末尾追加、⛔ 不删内容、⛔ 不碰别人负责的文件。细则见 `Agent.md` 第四章第 5 条（单一出处，此处仅指向）。

> 🗣️ **对用户说话**：给用户的话一律说人话——逻辑用图、数据用表、不出现编号和内部术语、不贴代码。细则见 `Agent.md` 第四章第 6 条（单一出处，此处仅指向）。

## 🔁 agent 异步流水线

```
启动即并行创建 pm / uiux / architect
        │
pm 先出模块清单
        ├──────────────┬─────────────────┐
        ▼              ▼                 │
      uiux          architect            │
   按模块写页面    先写页面无关契约        │
        │              │                 │
        └──── 页面清单到达补页面相关契约 ───┘
                       ▼
                      dev（一次完整实现，无验收环节）
                              主控 = 编排者，只传话、只写 status / 里程碑行
                              结算后：curator 后台静默整理经验（唯一写者）
                              风格实现：agent-uiux 编排 dev（不派 uiux）
   出口:  check-fix（人手动，一次跑完）──► pr（可后台）──► deploy（主干重跑全过）
   错误:  plan-debug（人触发）──► check-fix（自动调起）──► pr / deploy
```

每个 agent 的「必读 / 可写 / 禁读」只在 `.cc-code/active/Agent.md` 第三章 写一次（单一出处，此处仅指向）。

## 🗂️ 文件索引（按层查，按需读，不要全读）

> 每个文件归谁写、谁能读，只看 `active/Agent.md` 第二章 / 第三章（单一出处，此处不列写者）。

| 层 | 文件 | 用途 |
| :-- | :--- | :--- |
| **L0** | `active/Agent.md` | 最高宪法：agent 分工 + 权限卡片 + 谁写哪个文件 |
| | `active/status.md` | 当前坐标 + 卡点 + 下一步（含「风格：」「开发」「检测」坐标行，检测行由脚本写入；里程碑不落此文件） |
| **L1** | `active/prd.md` | 分模块业务逻辑 + 规则 + 验收断言 + 第0章 需求摘要（端与形态结论、推荐栈与家族） |
| **L2** | `active/ux.md` | 交互与布局：前端形态表 / 页面清单 / ASCII 原型 / 组件清单 / 五态矩阵 / 断点布局 / 跨页流转 |
| | `active/design.md` | 风格与长相：色彩 / 字体排版 / 间距栅格 / 形状深度 / 动效 / 图标图像 / 组件长相 / 各端主题映射 |
| **L3** | `active/project.md` | 技术宪法（架构 / 选型 / 目录 / 第一章第1节 前端组件库家族 / 第六章 视觉检查基建 / 测试基建契约 / 部署契约） |
| | `active/data.md` | 数据契约（interface ↔ DB 列） |
| | `active/api.md` | 接口契约（method/path/入参/出参/错误码） |
| | `active/tasks.md` | 本机任务清单：功能×模块×任务×状态（一张表；本机文件不入 git，architect 写；状态列由脚本改，pr 时脚本归档「完成」行） |
| **L4** | `active/gates.md` | check-fix 的本次检测明细（范围 + 结论 + 不符合清单；检测员写，就地更新只留最新态） |
| **L4** | `active/bugs.md` | 错误工单（检测员唯一写者；一个错误从确认到修好的结论，常态为空；**本机文件不入 git**，复现脚本仍入 git 永久留作回归） |
| — | `.cc-code/design/` | 方向卡、风格样板板与样板板截图（`plan-uiux` 产物，不是项目代码；uiux 写） |
| — | `.cc-code/test/visual/` | 未来视觉版目录——**暂停层，不再新建** |
| — | `.cc-code/test/check/` | check-fix 检测脚本（检测员写、入 git） |
| — | `.cc-code/docs/check/artifacts/check/` | check-fix / pr / team-check 的机器产物（范围 / 断言 / 工单 / 状态 / 已交付标记），不进 git，唯一写者 = 脚本 |
| — | `backup/` | 冷数据归档：change-log.md / milestone-log.md / `retired/` 退役原文（人看历史，AI 工作时禁读；格式见 `active/Agent.md` 归档规范） |
| — | `references/` | 项目级经验资料库（INDEX 渐进式披露 + 主题文件 + `archive/` + `log/`；curator 结算后全自动整理，architect / dev 按需读，规则见 `active/Agent.md` 第四章第 7 条） |
| — | `README.md` | 🧭 使用手册（每次 init 自动刷新到最新版，新手指南） |
| — | `docs/` | 活跃文档（规格 / 指南） |
| — | `images/` · `scripts/` | 截图（扁平存放）· 散落脚本归档 |
| — | `~/.cc-code/profile.json` · `.cc-code/profile.json` | 场域档案：项目档案为基准（默认值整份生成、入 git），个人档案（跟人走、不入仓库）只在机器与个人口味类键上覆盖项目；技术默认、流程数值、编码范式、协作格式、交付偏好。合并产物 `.runtime/profile.effective.*`，agent 只读自己那一节 |
| — | `.cc-code_version` | 场域版本戳（决定 init 是否升级迁移） |

> 🧭 **命令怎么选**：需求模糊 → `plan-feature`；出错误 → `plan-debug`（确认 → 诊断 → 自动接 check-fix）；定风格 / 改版 → `plan-uiux` → `agent-uiux`；交付前 → `check-fix`（人手动，先过它）；交付审查平台 → `pr`（可后台）；上线 → `deploy`（pr 认「检测＝符合」，deploy 认主干重跑全过）。各命令的流程与门只在命令正文，完整用法见 `.cc-code/README.md`。

### 信息流铁律

```
   L1 意图 ──► L2 表现 ──► L3 实现 ──► 代码
    ▲                                   │
    └───────── L4 检测（A + U） ◄────────┘

  L4 只拿 L1 / L2 当尺子（L2 含 ux.md 与 design.md）；codegraph 只准校准 L3，永不生成 L1 / L2 / design / L4
```

> 角色权限（pm 单产物边界、uiux 双文件边界等）唯一出处 = `active/Agent.md` 第三章，codegraph 谁能用到什么程度见其 codegraph 权限矩阵，此处不复述。索引由 init 静默建立、watcher 自动维护，人无需手动 sync。

## 📌 唯一真相源

规则 → `prd.md` · 风格 → `design.md`（视觉数值唯一处）· 进度 → `status.md` · 契约 → `data.md` / `api.md` · 实测 → `gates.md` · 宪法 → `Agent.md`（均在 `.cc-code/active/`）。禁止凭记忆作答；禁止向用户报告归档细节。
