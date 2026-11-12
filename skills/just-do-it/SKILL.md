---
name: just-do-it
description: 小改动一句话就干：dev 一次写完，记一笔就完事
allowed-tools: Read, Bash, Glob, Grep, Agent, TaskCreate, TaskUpdate, TaskList
disable-model-invocation: true
---

# just-do-it — 小改动直通车（零规划零责任）

> **纯执行器**：主人一句话说清的小活（微小改动 / 单个页面 / 小工具），不规划、不定位，dev 一次写完，记一笔就结束。
> **主控只编排**：不扮演任何角色，不写代码、不写需求文件（角色权限唯一出处 = `.cc-code/active/Agent.md` 第三章）。
> **零责任声明**：不做断言对账、不做全量回归——快，是拿深度换的。
> **与 agent-feature 的分界**：需求一句话说不清、要动契约/动架构、要追溯既有断言 → 拒绝执行，指路 `/cc-code:plan-feature`。

## 前置检查（启动时一次性）

1. 确认 `dev` 可用。
2. 需求可一句话说清（说不清 → 拒跑指路规划，⛔ 不现场推需求）。
3. ⛔ 不需要 `.cc-code/`、不读 prd/ux/project——需求唯一来源 = 主人原话；有 `.cc-code/` 时只在结算时写 `active/global/status.md` 的「开发」行，不读其内容。
4. 改动命中由 `active/global/design.md` 生成的主题文件 → 必须让 dev 改生成器 / 按项目约定重新生成，⛔ 不手改生成物。

## 运行逻辑

```
主人一句话需求
      │
      ▼
① dev 直接改（一次完整实现，⛔ 不跑任何检查 / 测试 / 构建）
      │
      ▼
② 记一笔：五件套（dev 产出）→ 主控原样呈给主人
      │
      ▼
    结束
```

## ① Dev 段（agent: dev）

| 项 | 内容 |
| --- | --- |
| 读 | 仅需求涉及的代码文件（最小集）；项目有 `.cc-code/` 时派单另列 `.cc-code/references/INDEX.md`（经验索引，命中主题才打开；规则见 `Agent.md` 第四章第 7 条），没有 `.cc-code/` 不列 |
| 做 | 只按主人原话实现；⛔ 不顺手重构无关代码、不擅自扩大范围 |
| 冲突 | 主人原话与项目既有需求 / 契约（若有）明显冲突 → 停下，交回主控，由主控交人，⛔ 不自己拍板 |
| 输出 | 改动文件清单 + 每个文件干了啥 + 五件套（见下节）；有 `.cc-code/` 时加「采纳经验」一行（格式见 `Agent.md` 第四章第 7 条），缺则主控续接 dev 补 |

## ② 记一笔（唯一善后，五件套由 dev 产出，主控原样呈给主人）

**落点**：项目有 `.cc-code/` → 主控把五件套原样呈进对话报告，**不再写 `active/global/gates.md`**（既有 just-do-it 记录不再更新）；同时主控追加 `backup/milestone-log.md` 一行并后台派 curator。主控顺手把 `active/global/status.md` 当前坐标区「开发」行写成「完成 · 小改动 · <日期>」（「检测」行不动——由脚本 verify 与 `/cc-code:check-fix` 决定，代码一变自然过期）。报告末尾提示下一步：交付前人手动 `/cc-code:check-fix`（通过后才许 pr / deploy）。项目没有 `.cc-code/` → ⛔ 不落盘、⛔ 不在项目根另起任何记录文件，对话即记录。

**结算后台派 curator（仅项目有 `.cc-code/` 时）**：dev 完成，主控即后台派一次（规则见 `.cc-code/active/Agent.md` 第四章第 7 条、第五章；结果并入报告的方式见 `active/Agent.md` 第五章「派 curator」）。没有 `.cc-code/` 不派。

五件套（dev 产出）：

```
## just-do-it YYYY-MM-DD HH:mm
- 需求原话：<主人原话，一字不改>
- 改动文件：<文件清单>
- 每个文件干了啥：<逐文件一行说明>
- 遗留：<没做完 / 没验到的；没有就写「无」>
```

## 铁律

- **不碰**：`global/prd.md` / 模块 `prd.md` / `pages/<页码>/ux.md` / `global/ux-flow.md` / `global/design.md` / 契约文档；`active/global/status.md` 只在项目有 `.cc-code/` 时写「开发」行一处；主控只追加 `backup/milestone-log.md` 一行，其余一个文件都不写。
- **主题生成物禁手改**：命中生成的主题文件 → 让 dev 改生成器或按项目约定重新生成，⛔ 手改成生成物。
- **不负责**：不改回滚方案、不做回归承诺、不测无关面——记录在案即免责。
- **subagent 不能问用户**：dev 要问人的事交回主控，由主控交人。
- **中途零确认**：跑完一次性报告结果；只有「需求说不清」和「与既有需求 / 契约冲突」才打断主人。
