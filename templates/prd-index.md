# 需求总览

## 一、需求摘要

一段话：做什么、给谁用、解决什么问题。

## 二、端与形态

| 端 | 形态 | 技术栈 | 组件库 |
| --- | --- | --- | --- |
| 网页 | SaaS 工具 | React + Next.js | shadcn |

## 三、模块表

> 模块码 2~6 位大写字母或数字；依赖写模块码，没有写 `-`；写入路径是该模块 dev 只准写的目录或文件，目录以 `/` 结尾；状态只有 待开发 / 已完成 / 挂起，由脚本修改。
> 名称为「公共」的模块放共享文件（脚手架、主题令牌与基础样式、全局布局、路由注册、检测依赖；项目要改 .gitignore 时也归它），改到它会触发全部模块回归。
> 有页面的模块，写入路径必须含本模块自己的样式文件（目录里，或单独列出如 public/td.css）；实测业务模块的样式文件归「公共」时只能写成内联样式。

| 模块码 | 名称 | 依赖 | 写入路径 | 状态 |
| --- | --- | --- | --- | --- |
| COM | 公共 | - | package.json, .gitignore, src/app/layout.tsx, src/styles/theme.css, src/styles/base.css | 待开发 |
| LG | 登录 | COM | src/app/login/, src/server/auth/, src/styles/login.css | 待开发 |

## 四、全局规则

- 跨模块都成立的规则，一条一行。

## 五、不做什么

- 本期明确不做的事，一条一行。

## 六、关键决策

| 日期 | 决策 | 理由 |
| --- | --- | --- |

## 七、项目命令

| 项 | 内容 |
| --- | --- |
| 安装 | pnpm install |
| 构建 | pnpm build |
| 启动 | pnpm dev |
| 地址 | http://localhost:3000 |
| 检测依赖 | 由 check-scope.sh browser 准备（优先系统 Chrome；没有才运行 check-scope.sh install-browser），⛔ 写浏览器安装命令 |
