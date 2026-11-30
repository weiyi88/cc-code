---
name: check-fix
description: agent-* 完成后或 plan-debug 批准后自动运行：安装、登记与核对检测脚本、构建启动、跑检测脚本，不通过就判定原因并修复（最多 3 轮），plan-feature / plan-debug 再在旧版本上验证先红后绿，全部通过后标记完成，在 pr 前停下交最终报告
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:check-fix — 检测与修复

> 共用规则：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`。下文 `$P` = `${CLAUDE_PLUGIN_ROOT}`，命令在项目根运行。
> 由 agent-* 或 plan-debug 的批准自动调用；开发者也可以手动运行（只在阶段是「检测中」时生效）。运行中零提问、只报一行进度，结尾一次交报告。
> **尺子不动**：⛔ 改断言、⛔ 放宽检测脚本让结果变绿；结果只认脚本输出。

## 流程

```
 ① 入口校验：node $P/scripts/state.mjs require checking；不通过 → 原话告诉开发者，结束
 ② 定范围（一条脚本，内部已跑 scope 与 assertions）
      node $P/scripts/spec.mjs regress
      → MODULES=回归模块（逗号分隔，已是最终名单；ESCALATE=yes 表示已扩到全部非挂起模块）
        SUSPENDED=挂起的模块（不回归，记进报告）
 ③ 补脚本
      node $P/scripts/spec.mjs build-args --scripts-only > .cc-code/.runtime/build-args.json
      scriptWork 非空 → 用该文件内容作为 args 调 build.workflow.js，等完成；为空 → 跳过
 ④ 安装依赖：按 prd/_index.md「项目命令」跑安装
 ⑤ 登记：bash $P/scripts/check-scope.sh register <MODULES 的模块>
      → REGISTERED <n>；有 SYNTAX <断言号> <错误> → 算 script 类失败，进 ⑥a
 ⑥ 核对脚本：node $P/scripts/spec.mjs lint-scripts <MODULES 的模块>
      → LINT=ok 继续；WEAK / MISSING → 算 script 类失败，进 ⑥a
 ⑥a 脚本重写（⑤ ⑥ 有问题时，最多 2 次，不占修复回环的轮数）
      调 fix.workflow.js mode=round，modules 的 failures 取 SYNTAX / WEAK / MISSING 原文行（整行作为 output）
      → 检测员按 script 类重写：补上真实校验；⛔ 为过核对塞无效字符串（只打印、只写进变量、写在不会执行的分支里）
      重跑 ⑤ ⑥；2 次后仍不过 → 这些断言记为失败（报告写「脚本不合格」），其余照常往下
 ⑦ 起应用
      构建：按「项目命令」跑构建；失败 → 记为一个失败项（见下文「构建失败」）
      浏览器：「检测依赖」里的浏览器下载命令不跑，改为：
        eval "$(bash $P/scripts/check-scope.sh browser)"      → 有系统 Chrome 就用它
        输出提示没有系统 Chrome → bash $P/scripts/check-scope.sh install-browser
        ⛔ 直接运行 playwright install（会清理本机其它浏览器缓存）
      启动命令放后台运行；轮询「地址」直到可访问（最多 120 秒）；export CC_BASE_URL=<地址>
 ⑧ 仅 plan-debug：先跑本次回归断言所在模块
      失败 = 已复现，正常；通过 = 没复现，记进报告「修前未复现」，照常修（最终以 ⑪ 先红后绿为准）
      然后按确认包存档里的「修复方案」修（改动小主会话自己改；跨模块调 fix.workflow.js 并把方案作为 plan 传入）
 ⑨ 检测：bash $P/scripts/check-scope.sh rerun <MODULES 的模块，空格分隔>
      run.sh 串行运行脚本，每个脚本硬超时（CC_CHECK_TIMEOUT，缺省 60 秒），失败自动重试一次
      全过 → ⑪
 ⑩ 修复回环（最多 3 轮，第 r 轮）
      失败集合与上一轮相同 → 先调 fix.workflow.js mode=diagnose，拿到原因与方案
      调 fix.workflow.js mode=round（每个失败模块：检测员判定 → 代码错交 dev 修；脚本错检测员改脚本；需求矛盾记下）
      检测员改过脚本 → 重跑 ⑤ ⑥（登记与核对只在这里做，检测员自己不登记）
      dev 加了依赖 → 重跑 ④；应用不支持热更新时重新构建、重启
      重跑 ⑨；全过 → ⑪；3 轮用完仍失败 → ⑫（先红后绿记「跳过」）
 ⑪ 先红后绿：仅 plan-feature / plan-debug（plan-mvp 没有旧版本，记「跳过」）
      bash $P/scripts/check-scope.sh redgreen
      → 在批准前的旧提交上另起一份旧版本，用本次新增 / 改动断言的当前脚本去跑，应当失败
        RED = 正常；GREEN = 可疑；MISSING = 缺脚本，按 ⑥a 补写后重跑 ⑪
        结尾 REDGREEN=ok / green <n> / old-app-down（旧版起不来，全部算 RED）/ skip（记「跳过」）
      有 GREEN → 见下文「GREEN 的处理」
 ⑫ 收尾（见下表），停掉自己启动的应用进程
```

### 检测顺序（一图看懂）

```
 安装依赖 ─► 登记 ─► 核对脚本 ─► 构建启动 ─► 重跑检测 ─► 先红后绿 ─► 全部通过才完成
             │        │                        │            │
             └────────┴─► 检测员重写脚本 ◄─────┘(脚本错)    └─► GREEN：检测员诊断
                          （≤2 次）                              （太松就重写重跑）
```

### GREEN 的处理

GREEN = 新断言的脚本在旧版本上也通过，要么脚本太松，要么功能旧版本就有。

| 检测员诊断 | 主会话做什么 |
| --- | --- |
| 脚本太松 | 按 script 类失败：检测员重写 → ⑤ ⑥ → ⑨ → ⑪，只重来 1 次；仍 GREEN → 记为失败（报告写「脚本校验不住」） |
| 功能在旧版本就已存在 | plan-feature：列进报告「旧版本已具备」，不算失败；plan-debug：见下一行 |
| plan-debug 的修复断言 GREEN（任一诊断） | 说明没复现问题，修了也证明不了修好：对该模块 `spec.mjs set-status <码> 挂起`，算失败，报告写明「修复断言在旧版本上没失败」并给出建议，交开发者定 |

诊断时主会话按模块派 `cc-code:checker`（诊断模式，一条消息并发），任务单附断言五列原文、脚本路径、redgreen 输出；检测员只读脚本与新旧代码差异，⛔ 改脚本。

### fix.workflow.js 参数

| 键 | 值 |
| --- | --- |
| scriptPath | `$P/references/fix.workflow.js` |
| mode | `round` 或 `diagnose` |
| projectRoot / pluginRoot / round | 项目根绝对路径 / `$P` / 第几轮 |
| modules | 每个失败模块：`{ code, file, write, failures: [{ id, output }], plan: [{ id, cause, fix }] }`；failures 从 rerun 输出的 `FAIL <断言号> <原因>` 行取（⑥a 时取 register / lint-scripts 输出的 `SYNTAX` / `WEAK` / `MISSING` 行），write 与 file 取自 `spec.mjs modules` |
| concurrency / devAgentType / checkerAgentType | ③ 生成的 `.cc-code/.runtime/build-args.json` 里的 concurrency（min(16, CPU − 2)）/ `cc-code:dev` / `cc-code:checker` |

Workflow 在后台运行，调完本轮回复即结束，等完成通知后继续；不可用时一条消息同时派多个 Agent，提示词与脚本里的相同。

### ⑩ dev 修复的约束

修复轮里的 dev 同样⛔ 运行安装命令、⛔ 启动服务、⛔ 跑检测；要新依赖只写进依赖声明，主会话下一轮重新安装、构建、重启后再检测。

### 构建失败

构建失败不对应某条断言：主会话读报错，定位到模块；小问题自己修，否则对该模块派一个 dev（检测修复模式，不符合清单 = 构建报错原文）。算一轮。

## 收尾

| 结果 | 主会话依次做 |
| --- | --- |
| 全部通过（含先红后绿没有未解决的 GREEN） | 对本次「待开发」的模块逐个 `spec.mjs set-status <码> 已完成`（先改状态，它会改需求文件）→ `check-scope.sh pass "<本次范围>"`（再记指纹，否则 pr 会判过期）→ `state.mjs advance done --note "<一句结果>"` → 最终报告 |
| 有失败或需求矛盾 | `check-scope.sh fail <n> "<本次范围>"`（n = 失败 + 矛盾条数）→ `state.mjs advance blocked --note "<一句原因>"` → 最终报告 |

## 最终报告（四段，说人话）

| 段 | 内容 |
| --- | --- |
| 结果 | 做了什么；断言通过几条 / 共几条；修了几轮；有重试才通过的不稳定检测、超时的脚本也列出；单独一行「先红后绿：RED n / GREEN n / 跳过」（跳过时写原因：plan-mvp、检测未全过、无新增断言）；「旧版本已具备」的断言也列出 |
| 没通过或需要你定的 | 每条一句业务语言 + 推荐做法：修不好的、需求矛盾的、写不成脚本的、脚本不合格的、修复断言没复现问题的、开发时挂起的疑问（regress 输出的 SUSPENDED） |
| 怎么看效果 | 启动命令、地址、测试账号、操作路径；有页面改动就画改动后的 ASCII 示意 |
| 下一步 | 全部通过：由你决定是否运行 `/cc-code:pr`；有未通过：用 `/cc-code:plan-feature`（改需求）或 `/cc-code:plan-debug`（继续修）并附建议的话术 |

⛔ 自动运行 pr、推送、合并或部署。
