# COM 公共

## 一、目标

让应用用 `npm start` 在指定端口启动，提供静态页面、主题与基础样式、404 处理，并把待办接口请求转交给待办模块。

## 二、功能点与断言

### F-COM-1 启动与首页

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
| A-COM-1 | 正常 | 应用已用 npm start 启动 | 请求 GET / | 状态码 200，响应头 content-type 包含「text/html」 |
| A-COM-2 | 边界 | 全新实例，以环境变量 PORT 设为一个空闲端口启动 | 请求该端口的 GET / | 状态码 200 |

### F-COM-2 静态文件与不存在的地址

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
| A-COM-3 | 正常 | 应用已启动 | 请求 GET /theme.css 与 GET /base.css | 两者状态码都为 200，content-type 都包含「text/css」 |
| A-COM-4 | 出错 | 应用已启动 | 请求 GET /no-such-page | 状态码 404，页面文字包含「页面不存在」 |
| A-COM-5 | 出错 | 应用已启动 | 请求 GET /api/no-such-api | 状态码 404，不是 500 |
| A-COM-6 | 权限 | 应用已启动 | 请求 GET /%2e%2e/package.json 与 GET /..%2fpackage.json | 状态码都为 404，响应正文不包含「"scripts"」 |

### F-COM-3 页面无报错

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
| A-COM-7 | 正常 | 应用已启动 | 打开首页，新增一条待办，勾选它，依次点「未完成」「已完成」「全部」，再点「删除」 | 全过程浏览器控制台没有 error 级别消息，没有状态码 ≥ 400 的请求 |

## 三、页面

本模块没有业务页面；首页由待办模块（TD）提供，本模块只负责把 / 映射到 public/index.html。

## 四、接口

| 方法 | 路径 | 用途 | 关键入参 | 关键出参 |
| --- | --- | --- | --- | --- |
| GET | / | 首页 | - | public/index.html，200 |
| GET | /<文件> | public/ 下的静态文件 | 文件名 | 200 与对应 content-type；不存在返回 404 |
| 任意 | /api/todos、/api/todos/* | 转交待办模块处理 | - | 由待办模块决定 |
| 任意 | 其他地址 | 不存在 | - | 404，正文含「页面不存在」 |

## 五、规则与边界

- 给其他模块的约定（待办模块只按这里写）：
  - package.json 设 `"type": "module"`；scripts：`start` = `node server.js`，`build` = `node --check server.js`；devDependencies 含 `playwright`（只装包，⛔ 装浏览器）。
  - server.js 从 `./src/todos/api.js` 引入具名导出 `handleTodos`。入参 `(req, res)`：Node 原生请求与响应对象；无返回值。路径为 `/api/todos` 或以 `/api/todos/` 开头（查询串不算路径）的请求，server.js 只调用 `handleTodos(req, res)`，由它完整写出响应（状态码、响应头、正文）。
  - 静态文件根目录为 public/；GET / 返回 public/index.html。content-type：.html → text/html; charset=utf-8，.css → text/css; charset=utf-8，.js → text/javascript; charset=utf-8。
  - public/index.html 按顺序引入 /theme.css、/base.css、/td.css、/td.js。
  - public/theme.css 按 design.md 生成，只含 :root 上的 CSS 变量，变量名为 `--` 加 design.md 色彩表的令牌名（如 `--primary`、`--muted-foreground`），另有 `--font-sans`、`--radius-sm`、`--radius-md`、`--space-1`~`--space-6`（对应间距阶梯 4/8/12/16/24/32）、`--duration`。
  - public/base.css 只放基础样式：盒模型、body 字族与底色、按钮与输入框的基础外观（引用主题变量）。
- 静态文件路径解析后必须仍在 public/ 内，否则返回 404。
- 端口：PORT 环境变量，缺省 3301。
