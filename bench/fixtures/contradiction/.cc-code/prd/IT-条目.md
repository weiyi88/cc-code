# IT 条目

## 二、功能点与断言

### F-IT-1 新增条目

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
| A-IT-1 | 正常 | 服务已启动 | GET /health | 返回 200 |
| A-IT-2 | 边界 | 无 | POST /api/items，title 为 100 个字 | 返回 201 |
| A-IT-3 | 出错 | 无 | POST /api/items，title 为 101 个字 | 返回 400，错误码 TITLE_TOO_LONG |
| A-IT-4 | 边界 | 无 | POST /api/items，title 为 101 个字 | 返回 201，条目被创建 |

## 五、规则与边界

- 标题去掉首尾空格后按字符数计，最长 100 字。
