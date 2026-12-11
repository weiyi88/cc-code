# cc-code

> 简体中文 ｜ [English](./README.en.md)

给 Claude Code 用的开发工作流。**开发者只运行三条命令**：`plan-mvp`、`plan-feature`、`plan-debug`。规划时一个脑子把需求切成模块、功能点和断言，开发者确认一次；之后开发、检测、修复全自动，在 pr 前停下交报告。

## 一、它解决什么

| 直接和 AI 对话的问题 | cc-code 怎么补 |
| --- | --- |
| AI 自己写、自己说「做完了」 | 独立的检测员只拿断言当尺子，写脚本、跑脚本判结果 |
| 换个会话就忘了做到哪 | 需求、断言、进度都落在 `.cc-code/`，钩子在每次会话开始时注入当前阶段 |
| 改 B 弄坏 A 没人发现 | 检测脚本永久保留，改到哪个模块就重跑哪个模块的脚本，不用 AI |
| 长对话里忘了下一步 | 链路阶段由状态脚本推进，钩子拦住中途停下 |

## 二、整体流程

```
 init（新项目一次）
   │
 plan-mvp / plan-feature / plan-debug
   │  规划模式（只读）：一条命令拿全资料 → 访谈 → 切分模块、功能点、断言 → 原型图 → 写确认包
   │  钩子：脚本检查确认包，不完整就打回
   ▼
 开发者确认：逻辑图 / 原型图 / 修改对比表
   │  选「批准，并切换到自动模式」（无交互模式：对话里明确批准后由 state.mjs submit 提交）
   │  钩子 / submit：脚本把需求写入 .cc-code/，阶段 → 执行中
   ▼
 agent-mvp / agent-feature / agent-uiux（plan-debug 为 check-fix，自动）
   │  主会话只调一次执行工作流，循环由脚本控制：
   │  开发：所有模块按约定同时开发，检测员同时按断言写脚本（每份条数取 build-args）
   │        共用槽位池 = profile 并发上限（auto = min(16, CPU − 2)），dev 优先
   │  检测：gate 分两段：安装 → 登记并核对脚本 → 空环境反证 → 零注释 → 构建；启动 → 跑检测脚本
   │        → 先红后绿（plan-feature / plan-debug：新断言在旧版本上必须失败）
   │  没过：按 gate 给出的下一步判定（代码错 / 脚本错 / 需求矛盾）→ 修复，轮数上限取 profile，再跑 gate
   │  收尾：一条命令改状态、记指纹、写 report.json
   ▼
 最终报告，在 pr 前停下
   │
 开发者决定：/cc-code:pr → /cc-code:deploy
```

## 三、命令

| 命令 | 谁运行 | 做什么 |
| --- | --- | --- |
| `/cc-code:init` | 开发者 | 建 `.cc-code/`、项目入口、权限白名单、版本戳；可重复运行，零删除 |
| `/cc-code:plan-mvp` | 开发者 | 新项目 |
| `/cc-code:plan-feature` | 开发者 | 加功能、改功能、改视觉 |
| `/cc-code:plan-debug` | 开发者 | 修错误：先定位与写回归断言，批准后直接修，用先红后绿证明复现与修好 |
| `/cc-code:agent-mvp` · `agent-feature` · `agent-uiux` | 自动 | 按模块并发开发，同时写检测脚本 |
| `/cc-code:check-fix` | 自动 | 一条 gate 命令完成构建与检测，不过就修复，最后收尾 |
| `/cc-code:pr` | 开发者 | 检测通过后交付：规范 commit、推送、建合并请求 |
| `/cc-code:deploy` | 开发者 | 按部署契约上线，冒烟，可回滚 |
| `/cc-code:just-do-it` | 开发者 | 一句话小改动，不规划不检测 |
| `/cc-code:version` | 开发者 | 核对插件、项目、线上版本 |
| `/cc-code:login_auto` · `project_resume` · `short` | 开发者 | 登录方案、项目介绍、一句话回答 |

## 四、生成项目里落什么

**判据：代码能回答的不落盘。** 接口实现、数据表、目录结构以代码为准；只记代码说不出的。

```
 项目根/
 ├── CLAUDE.md                 只追加一行 @.cc-code/CLAUDE.md
 ├── .claude/settings.json     合并权限白名单（允许链路自动调用 agent-* 与 check-fix）
 └── .cc-code/
     ├── CLAUDE.md             入口与宪法（init 生成）
     ├── prd/_index.md         需求摘要、端与形态、模块表、全局规则、不做什么、关键决策、项目命令
     ├── prd/<码>-<名>.md      功能点、断言、页面原型与 testid、接口清单、规则
     ├── profile.json          项目配置（init 写空对象，没写的键用插件默认值）
     ├── design.md             视觉数值（有前端才有）
     ├── plans/                已批准的确认包存档
     ├── test/check/           check-lib.mjs（检测脚本共用库）
     ├── test/check/<码>/      检测脚本、covers.list、run.sh（入 git，永久回归）
     ├── status.md             进度（脚本生成，不入 git）
     └── .runtime/             状态与检测中间产物（不入 git）
```

## 五、快、稳、准靠什么

| 目标 | 机制 |
| --- | --- |
| 快 | 规划一个脑子，没有角色接力，资料一条命令拿全；开发按依赖并发；检测脚本与开发同时写，检测员只写不跑、统一登记；检测阶段一条 gate 命令做完，主会话轮数减半（实测主会话占 99% 的 token）；重跑检测不用 AI |
| 可配 | 并发、修复轮数、重写脚本次数、检测超时、等待上限、浏览器、技术栈默认值写在 `.cc-code/profile.json`；`node <插件>/scripts/profile.mjs show` 看生效值与来源，`profile.mjs set <键> <值>` 校验后修改；个人或本机用环境变量覆盖（如 `CC_FIX_ROUNDS=5`）；改了下一步就生效 |
| 稳 | 链路阶段只经状态脚本改；钩子在会话开始、每次发消息、压缩后注入阶段，执行中拦住中途停下；Workflow 流程固定，可续跑 |
| 准 | 模块 → 功能点 → 断言三层切分，脚本检查每个功能点都有断言、每个模块有非正常场景；确认包不完整就打回；检测员在看到代码前就按断言写好脚本；脚本核对是否真的校验了断言里的 testid、文案、错误码、状态码；空环境下仍通过的脚本（永远通过）打回重写；新断言要在旧版本上先红后绿，防止脚本太松；零注释由 gate 机器检查；尺子不许动 |

## 六、角色

| 角色 | 是什么 | 做什么 |
| --- | --- | --- |
| 主会话 | 你正在对话的 Claude | 规划、访谈、决策、编排、小修复、写报告 |
| `dev` | 子 agent | 按模块需求一次完整实现；有疑问交回主会话 |
| `checker` | 子 agent | 按断言写检测脚本；判定失败原因；诊断。不改代码、不改需求 |

## 七、安装与开始

```
/plugin marketplace add http://git.domob-inc.cn/ai-builder-project/cc-code.git
/plugin install cc-code
```

```
/cc-code:init
/cc-code:plan-mvp 我想做一个……
```

建议：
- 在 `/config` 里把工作流规模调大，模块多时并发不会被压缩
- 批准确认包时选「批准，并切换到自动模式」
- 装了 [codegraph](https://github.com/colbymchenry/codegraph) 的话，在项目里运行一次 `codegraph init`，规划与诊断会更快

## 八、宪法

唯一源在仓库根 `CLAUDE.md`，init 时注入生成项目：① 能用脚本就不用 LLM ② 只看结果是否符合需求 ③ 开发者只操心业务逻辑与前端原型 ④ 生成项目零注释。

当前版本 2.6.0。设计说明见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)。旧版（多角色架构）保留在标签 `v1.27.8-final`。

## License

MIT
