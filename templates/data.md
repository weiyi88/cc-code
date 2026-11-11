# 📊 数据契约 (data.md)

> 本文件由 architect agent 维护。承载 interface 定义、字段规则与 DB 列对齐。
> **dev 必读；pm 禁读**（避免技术约束带偏需求纯粹性）。
> architect 须把散落的 interface 提炼至此，作为数据层唯一真相源。

### ⛔ 写入纪律（active = 最新 + 最完整 + 最纯净）

| 纪律 | 说明 |
| :--- | :--- |
| **通用四条** | 就地收敛 / 过程外置 / 台账外置 / 过期搬走不删 —— 单一定义 = `Agent.md` 第四章第 5 条。同一张表只留一段当前字段 |
| **不跨层重复** | 验收断言只在 `prd.md` 第1.5节，本文件 ⛔ 不复制 |

## 一、 数据模型 Interface

> 用 TypeScript interface 定义所有数据结构。**字段名即数据库列名，类型即列类型**。
> 新增字段时同步更新本段 + 第二节字段规则 + 第五节 DB 列对齐。

```typescript
// 示例结构（architect 按 V0 原型 api.md 填充）：
// interface Task {
//   id: string
//   type: 'brief' | 'single' | 'batch'
//   status: 'draft' | 'ai_splitting' | 'queued' | 'generating' | 'refining' | 'done' | 'paused'
//   ...
// }
```

[待 architect 填写]

## 二、 字段规则矩阵

| 字段 | 类型 | 必填 | 枚举/范围 | 备注 |
| --- | --- | --- | --- | --- |
| [待填写] | | | | |

## 三、 DB 列对齐表

> interface 字段与实际 schema 列的对齐关系。跨 ORM 栈（如 Prisma + Drizzle 并存）时尤其重要——
> architect 须保证两栈列名与本表一致，或在此记录差异。

| interface 字段 | schema 列 | 表 | ORM 栈 |
| --- | --- | --- | --- |
| [待填写] | | | A / B |
