# 🧭 CLAUDE.md — cc-code 工作流入口

> 本项目由 **cc-code 极简开发工作流系统**管控。本文件是入口引导，**不存业务状态**；状态机在 `.cc-code/active/`。
> 本文件与 `active/Agent.md` 同为插件规范文件，唯一写者 = init 脚本（升级先快照、再机械覆盖）。⛔ 主控 / 任何 agent 不手改，项目差异写进 `active/project.md`。
> ⚠️ 每次会话先执行下方「会话开启协议」，再回答任何问题。

## 🚪 会话开启协议（每次必执行，顺序不可变）

1. **先读导航** — `.cc-code/docs/INDEX.md` 存在时只读它；不存在时读 `.cc-code/active/Agent.md` 的主控职责、文件分层与当前角色卡，不默认通读。
2. Read `.cc-code/active/status.md` → 取当前坐标。
3. 按 `Agent.md` 第三章 对应 agent 的权限读写，禁止越权；主控不扮演任何 agent、不代写任何角色文件。
4. **刷新场域档案** — `node scripts/profile-merge.mjs <项目根>`（失败按缺省值继续，⛔ 不阻断）；各 agent 只读 `.cc-code/.runtime/profile.effective.md` 里自己那一节。

<!-- CONSTITUTION:BEGIN -->
<!-- 本段由 scripts/inject-constitution.mjs 从插件根 CLAUDE.md 机械注入，⛔ 不手改 -->
<!-- CONSTITUTION:END -->

## ⚖️ 五大铁律（贯穿全会话）

1. **上下文最小化** — 只读当前任务所需最小文件集。
2. **调度异步化** — 启动即并行创建 pm / uiux / architect；派哪个 agent 就是哪个角色，⛔ 禁止主控代笔。
3. **记忆外部化** — 进度 / 踩坑 / 归档全落 `.cc-code/` 静态文件，⛔ 禁止凭记忆作答。
4. **active 三判据** — 最新 + 最完整 + 最纯净；细则见 `Agent.md` 第四章第 5 条。
5. **就地更新 + 搬运归档** — 只动有变化的行；过期内容整段搬 `backup/retired/`，⛔ 不删内容。细则见 `Agent.md` 第四章第 5 条。

> 🗣️ **对用户说话**：说人话，逻辑用图、数据用表，不出现编号与内部术语，不贴代码。细则见 `Agent.md` 第四章第 6 条。

## 🔁 agent 流水线

```
规划:  并行创建 pm / uiux / architect → pm 先出模块清单 → uiux ∥ architect 按模块追
执行:  dev 一次完整实现（无验收环节）
结算:  curator 后台静默整理经验
出口:  check-fix（人手动）──► pr ──► deploy
错误:  plan-debug（人触发）──► check-fix（自动调起）
风格:  plan-uiux 定风格 ──► agent-uiux 落地（不派 uiux）
```

## 🗂️ 文件索引（按层查，按需读）

| 层 | 文件 | 用途 |
| :-- | :--- | :--- |
| **L0** | `active/Agent.md` · `active/status.md` | 最高宪法 + 权限卡片 · 当前坐标 / 卡点 / 下一步 |
| **L1** | `active/prd.md` | 业务逻辑 + 规则 + 验收断言 + 第0章 需求摘要 |
| **L2** | `active/ux.md` · `active/design.md` | 交互与布局 · 风格与长相（视觉数值唯一处） |
| **L3** | `active/project.md` · `data.md` · `api.md` · `tasks.md` | 技术宪法 · 数据契约 · 接口契约 · 本机任务清单 |
| **L4** | `active/gates.md` · `active/bugs.md` | 本次检测明细 · 错误工单 |

> 每个文件归谁写、谁能读 → `active/Agent.md` 第二章 / 第三章（单一出处）。

## 🧭 唯一真相源

规则 → `prd.md` · 风格 → `design.md` · 进度 → `status.md` · 契约 → `data.md` / `api.md` · 实测 → `gates.md` · 宪法 → 本文件 + `Agent.md`。禁止凭记忆作答。

> **命令怎么选**：需求模糊 → `plan-feature`；出错 → `plan-debug`；定风格 → `plan-uiux` → `agent-uiux`；交付前 → `check-fix`；交付审查 → `pr`；上线 → `deploy`。完整用法见 `.cc-code/README.md`。
