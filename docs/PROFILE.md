# 场域档案（profile）

> 1.26.0 新增。一句话：**把「跟着人和项目变的默认值与开关」收进档案，规则正文只留指针。**
> 规则正文（`Agent.md`、模板、命令）回答「怎么做」；场域档案回答「这次按哪套参数做」。

## 一、它是什么，不是什么

| 是 | 不是 |
| :--- | :--- |
| 技术选型的**默认值**与**允许集合**（栈、家族、基座、认证、部署平台） | 本项目**已经选了什么** —— 那写 `project.md`（唯一项目事实） |
| 流程数值与开关（并发、轮数、取证上限、视觉层启停） | 规则条文本身（`Agent.md`、模板、`frontend-forms.md`、`ui-gates.md`） |
| 编码范式开关（注释、函数长度、测试谁写） | 审美判词与阈值（圆角档数、色相跨度、性能门限） |
| 协作格式（分支名、作者码、守卫强度） | 团队名单本体（`team.md`） |
| 交付偏好（pr 平台、审查规则路径、部署目标） | 应用运行时配置（生成项目自己的 `config.json`） |

> ⛔ 不叫 `config.json`：`project.md` 第二章第 5 条已把「生成项目自己的 `config.json`」定义为运行时配置（API 地址、端口、超时）。两个同名会在同一项目里制造两个 config.json。

## 二、两层：个人 + 项目

```
 项目档案  <项目>/.cc-code/profile.json    ← 基准：默认值整份生成，入 git，团队共享
        │ 被覆盖（仅个人作用键）
 个人档案  ~/.cc-code/profile.json        ← 跟人走，所有项目共用，不入任何仓库
        │
        ▼
 profile.effective.{json,md,env}            ← 运行时合并产物（.cc-code/.runtime/）
```

| 文件 | 入 git | 谁写 | 说明 |
| :--- | :--- | :--- | :--- |
| `~/.cc-code/profile.json` | 否 | 人（init 首次建骨架） | 个人偏好：本机并发上限、你自己的注释口味、作者码 |
| `.cc-code/profile.json` | 是 | init 首次从 `templates/profile.json` **整份生成默认值**；之后人改，或主控经 `profile-set` 按主人明确指令改 | 项目级场域规则（含全部团队策略键） |
| `.cc-code/.runtime/profile.effective.{json,md,env}` | 否 | `scripts/profile-merge.mjs` | 合并产物，每轮命令启动重建；⛔ 禁手改 |

覆盖规则：**项目档案是基准；个人档案只在「个人作用键」上覆盖项目**。

| 个人作用键（个人可覆盖） | 只认项目档案（个人写了会被忽略并告警） |
| :--- | :--- |
| `workflow.concurrency`、`workflow.takeover.*`、`workflow.visual`、`workflow.wholeQa` | `stack.*`（栈 / 家族 / 基座 / 认证 / 数据 / 测试 / i18n） |
| `coding.comments`、`coding.selfCheck`、`coding.maxFunctionLines` | `delivery.*`（pr 平台 / 部署目标 / 审查路径） |
| `collab.authorCode`、`collab.docLanguage`、`paths.*` | `workflow.rounds.*`、`workflow.checkfixAutoFix`、`workflow.deployRequireMainRerun`、`workflow.prRequireCheckPass` |
| | `collab.branchFormat`、`collab.guardStrength`、`collab.commitTypes`、`constraints.*` |

理由：团队策略必须全员一致，个人不能悄悄改掉认证方式或部署目标；而并发上限这类只跟机器有关，个人覆盖才对。

项目还没有档案时（老项目 / 未 init）：按插件 `templates/profile.json` 运行，合并输出行会标 `template-only`，不静默。

## 三、分节与键

| 节 | 装什么 | 主要读者 |
| :--- | :--- | :--- |
| `stack` | 前端默认栈 / 后台基座来源与版本策略 / 家族 / 文档框架 / 小程序 / 原生 App、后端默认、认证提供方与邮件、数据引擎与 ORM、测试框架、i18n | pm / uiux / architect / dev / `login_auto` |
| `workflow` | 并发上限、检测 / 风格 / 复查轮数、接管取证上限、视觉层与 whole-qa 开关、检测不过是否当场修、deploy 是否主干重跑、pr 是否认检测、冷启动豁免 | 全部脚本与命令 |
| `coding` | 注释开关、零硬编码、函数长度、测试由谁写、默认是否自检 | dev / checker |
| `collab` | 作者码、分支格式、守卫强度、commit 类型、文档语言 | `team-check.sh` / `pr` / `deploy` |
| `delivery` | pr 平台、模板路径、审查规则路径（`review.md`）、兜底开关、后台交付、部署目标 | `pr` / `deploy` |
| `paths` | 测试根、检测脚本目录、产物目录、设计目录、运行时目录、应用 config 路径、日志目录 | 脚本与各角色 |
| `constraints` | 依赖源、许可证黑名单、是否允许外部 CDN、数据外发策略（企业预留，首版只声明） | 人工审查 |

完整键与缺省值见插件 `templates/profile.json`；枚举与范围见 `scripts/profile-lint.mjs`。

## 四、生命周期

### 4.1 什么时候写

| 时机 | 写什么 | 谁写 | 覆盖已有值 |
| :--- | :--- | :--- | :--- |
| `init` 首次 | 项目档案：从模板整份生成默认值；个人档案：建 `{"schemaVersion":1}` 骨架 | init 脚本 | 文件不存在才建 |
| `init` 升级 | 只重建运行时产物 | init 脚本 | — |
| 主人要改项目规则 | 指名的那个键（`--scope project`，缺省） | `profile-set.mjs`（主控按主人明确指令调起） | 覆盖指名键，旧值进 `.cc-code/backup/change-log.md` |
| 主人要改自己的偏好 | 指名的那个键（`--scope personal`） | `profile-set.mjs` | 覆盖指名键，旧值进 `~/.cc-code/change-log.md` |
| 每条命令启动 | 只写 `.runtime/` 三件产物 | `profile-merge.mjs` | 每次重建 |

⛔ 不写档案的：pm / uiux / architect / dev / checker / curator，以及 `effective.*`（任何人手改）。

### 4.2 什么时候读

| 消费者 | 读什么 | 时刻 |
| :--- | :--- | :--- |
| `profile-merge.mjs` | 个人档案 + 项目档案 | 每条命令启动 |
| `tasks-plan.sh` | `profile.env` 的并发上限 | 调度时 |
| `team-check.sh` | 作者码、分支格式（1.27.8 起分支格式仅供 `pr` 在主干上自开功能分支时用） | `pr` 建分支时 |
| `takeover-ux.mjs` / `takeover-runtime.mjs` | 页数 / 深度 / 并发 / 超时 / 预算 | 取证时 |
| pm / uiux / architect / dev / checker | `profile.effective.md` 里自己那一节 | 开工前 |
| `pr` / `deploy` | `effective.md` 的 `## pr` / `## deploy` | 启动 |
| curator | ⛔ 不读 | — |

### 4.3 改了之后影响谁

| 改动位置 | 影响范围 | 生效时机 |
| :--- | :--- | :--- |
| 个人档案 | 本机所有项目 | 下一条命令启动 |
| 项目档案 | 本项目所有人（随 git 同步） | 下一条命令启动 / 队友拉取后 |
| 正在跑的命令 | **不受影响**（本轮用启动时的快照） | — |

## 五、动态生效语义（为什么是快照）

「变量」只存在于三个可靠展开点：**脚本直读键**、**合并脚本生成 `.md` 时展开成具体文字**、**`profile-set` 写入后重建**。

| 写法 | 谁展开 | 采用 |
| :--- | :--- | :--- |
| 脚本读 `profile.env` / `effective.json` | 脚本 | ✅ |
| 规则正文写「读档案某键」，agent 看档案里的具体值 | 合并脚本 | ✅ |
| 规则正文写 `${键}` 让 LLM 自己替换 | LLM | ⛔ 不可靠（可能原样引用 / 漏展开），且 Codex 端无渲染器 |
| 规则正文先由脚本渲染成 md | 渲染器 | ⛔ 行号漂移、双端不一致 |

快照边界：**每条命令启动时重建一次**。运行中改档案不影响本轮——避免模块并发跑到一半换了规则、结论无法复现。事后要查「当时用的什么值」，读 `effective.json` 的 `_meta.hash` 与来源层。

## 六、校验与防漂移

| 闸 | 脚本 | 判什么 |
| :--- | :--- | :--- |
| 结构 / 枚举 / 范围 | `profile-lint.mjs` | 值非法即 FAIL；未知键只告警（向前兼容） |
| 写入类型 | `profile-set.mjs` | 新值类型必须与模板同名键一致；键必须已存在 |
| 迁移 | `init.sh` | 只补缺失文件，绝不覆盖已有值 |

规则正文只留键名指针，⛔ 不复述取值。改默认值只改档案，不改规则文字，这是漂移的根治方式。

## 七、个人 / 项目 / 企业怎么分工

| 诉求 | 写哪 |
| :--- | :--- |
| 我习惯让注释更啰嗦一点 | 个人档案 `coding.comments = allow-explanatory` |
| 这台机器并发上限调高 | 个人档案 `workflow.concurrency` |
| 我的分支作者码叫法 | 个人档案 `collab.authorCode` |
| 我想让检测只出报告、不自动修（全项目） | 项目档案 `workflow.checkfixAutoFix = false`（团队策略，个人不可改） |
| 本项目后台基座锁提交号 | 项目档案 `stack.frontend.adminBasePin = locked` |
| 本项目用公司 SSO | 项目档案 `stack.auth.provider = custom` + `stack.auth.skill`；`login_auto` 会因提供方不匹配整份拒用 |
| 本项目部署到自有平台 | 项目档案 `delivery.deployTargets` + 一份新的 `deploy/references/<平台>.md` |
| 全公司统一审查流程 | 公司级默认放进项目档案随 git 共享；跨项目统一后续按需再加 |
| 依赖与合规约束 | 项目档案 `constraints.*`（首版只声明，强制力交 CI） |

> 企业强制的正确位置是 CI 与平台分支保护；档案负责声明，不假装自己是权限系统。

## 八、老项目与升级

| 情形 | 行为 |
| :--- | :--- |
| 老项目没有项目档案 | 按插件 `templates/profile.json` 运行（与 1.25.0 行为一致）；跑一次 `init` 补建项目档案 + 个人骨架 |
| 档案缺新键 | 合并结果里该键为空，脚本按各自缺省值运行；`profile-lint` 未知键只告警 |
| 想回滚一次改动 | 对应作用域的 change-log 有「旧值 → 新值」一行，照它改回；无自动回滚 |
| 想让某项只对自己生效 | 写个人档案（只限个人作用键，见第二章） |
| 想让某项对全队生效 | 写项目档案并提交 |

## 九、与 `project.md` 的分界（最重要的一条）

| 问题 | 答案在哪 |
| :--- | :--- |
| 「我个人默认用 React + Next.js」 | 个人档案 `stack.frontend.webDefault` |
| 「这个项目实际用 Next.js 14 + shadcn」 | `project.md` 第一章 / 第一章第1节 |
| 「检测最多修几轮」 | 场域档案 `workflow.rounds.checkfix` |
| 「这个项目这次要不要带决策日志」 | `review.md` 命中判定（pr 读） |
| 「这个项目怎么部署」 | `project.md` 第八章 |

流向单向：**档案进 → architect 决策 → `project.md` 出**。architect ⛔ 不回写档案；要改默认值，交人。