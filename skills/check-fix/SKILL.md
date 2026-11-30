---
name: check-fix
description: agent-* 完成后或 plan-debug 批准后自动运行：补检测脚本，用一条 gate 命令完成安装、登记与核对脚本、空环境反证、构建启动、跑检测、先红后绿，不通过就判定原因并修复（轮数上限取 profile），全部通过后标记完成，在 pr 前停下交最终报告
allowed-tools: Read, Write, Edit, Bash, Glob, Grep, Agent, Workflow, Skill, mcp__codegraph__codegraph_explore
---

# /cc-code:check-fix — 检测与修复

> 共用规则：`${CLAUDE_PLUGIN_ROOT}/references/chain.md`。下文 `$P` = `${CLAUDE_PLUGIN_ROOT}`，命令在项目根运行。
> 由 agent-* 或 plan-debug 的批准自动调用；开发者也可以手动运行（只在阶段是「检测中」时生效）。运行中零提问、只报一行进度，结尾一次交报告。
> **尺子不动**：⛔ 改断言、⛔ 放宽检测脚本让结果变绿；结果只认脚本输出。
> 生效配置（本次加载时读取 profile；运行中轮数、次数、下一步一律以 gate 输出的 NEXT 为准）：
!`node ${CLAUDE_PLUGIN_ROOT}/scripts/profile.mjs inject check-fix`

> **省轮数**：主会话每一轮都要带上全部上下文（实测占全部 token 的 99%）。每一步尽量合并在一次 Bash 调用里（命令用 `&&` 串起来），减少轮数；⛔ 把 gate 已经做的事（安装、登记、核对、找端口、启动、重跑、先红后绿、停应用）拆开逐条运行。

## 流程

```
 ① 入口校验 ② 定范围并取补脚本参数 —— 三条命令串在一次 Bash 里：
      node $P/scripts/state.mjs require checking
      && node $P/scripts/spec.mjs regress
      && node $P/scripts/spec.mjs build-args --scripts-only > .cc-code/.runtime/build-args.json
      require 不通过 → 原话告诉开发者，结束
      regress → MODULES=回归模块（逗号分隔，已是最终名单；ESCALATE=yes 表示已扩到全部非挂起模块）
                SUSPENDED=挂起的模块（不回归，记进报告）
 ③ 补脚本：build-args.json 的 scriptWork 非空 → 以它为 args 调 build.workflow.js（后台）；为空 → 跳过
 ④ 仅 plan-debug：按确认包存档里的「修复方案」修（与 ③ 的工作流同时进行）
      改动小 → 主会话自己改
      跨模块 → 调 fix.workflow.js mode=round，把方案作为 plan 传入
      ⛔ 修复前先跑一遍复现：⑤ 里的先红后绿就是复现证明（旧版 RED + 新版通过）
 ⑤ gate：bash $P/scripts/check-scope.sh gate <MODULES 的模块，空格分隔>
      （链路缺省取当前状态，需要时用 --chain <链路> 指定；模块缺省也按 regress 算）
      一条命令按序完成：读 profile → 停掉上次残留应用 → 安装 → 登记 → 核对脚本 → 空环境反证
        → 零注释检查 → 构建 → 浏览器 → 后台启动并等健康 → 重跑检测
        → 先红后绿（仅 plan-feature / plan-debug，且检测全过）→ 停应用
      stdout 只有结果行，最后一行是 GATE=…；需要处理时它前面还有一行 NEXT=…（下一步做什么、第几轮 / 上限），按下文「gate 结果怎么处理」走
 ⑥ 收尾（见下文「收尾」）
```

### 循环（一图看懂）

```
 补脚本（plan-debug 同时按修复方案修）
        │
        ▼
      gate ◄───────────────────────────────────────────┐
        │                                              │
        ├─ scripts ──► 检测员重写脚本（按 NEXT）──────────┤
        ├─ comments ─► 删掉注释（只有 1 次机会）─────────┤
        ├─ fail ─────► 判定 → 修复（按 NEXT，应用还开着）─┤
        ├─ green ────► 检测员诊断，太松就重写（1 次）─────┤
        ├─ 安装 / 构建 / 启动失败 ─► 定位并修（按 NEXT）──┘
        ├─ NEXT=stop / port-busy / profile-bad ─► 报告开发者
        │
        └─ pass ─────► 收尾：标记完成 → 最终报告
```

### gate 结果怎么处理

| 最后一行 | 含义 | 主会话做什么 |
| --- | --- | --- |
| `GATE=pass <n>/<n>` | 全部通过（含先红后绿没有 GREEN），应用已停 | 收尾「全部通过」 |
| `GATE=scripts`（前一行 `NEXT=rewrite k/n` 或 `NEXT=exclude`） | 有 `SYNTAX` / `WEAK` / `MISSING` / `VACUOUS` 行（多在启动应用前就停下；先红后绿缺脚本时也会出 `MISSING`） | `rewrite`：调 fix.workflow.js mode=round，failures 取这些原文行（整行作为 output），检测员按 script 类重写；⛔ 为过核对塞无效字符串。再跑 gate。不占修复轮数。`exclude`：把这些断言所在模块排除，用 `gate <其余模块>` 继续，排除的断言记为失败（报告写「脚本不合格」） |
| `GATE=comments <n>`（前一行 `NEXT=fix 1/1`） | 有 `COMMENT <文件>:<行> <原文>` 行：代码或检测脚本里写了注释 | 调 fix.workflow.js mode=round：先用 `spec.mjs owners <这些文件>` 按归属模块分组，failures 取这些原文行（id = 文件:行，整行作为 output）；`.cc-code/test/` 下的归检测员删，其余归 dev 删（只删注释，不改逻辑）。再跑 gate。只有这 1 次机会：之后仍有的注释，gate 输出 `WARN COMMENT …` 并继续检测，列进报告 |
| `GATE=fail <失败数>/<总数>`（前面是 `NEXT=…` 与 `CC_BASE_URL=<地址>`） | 有 `FAIL` 行，**应用保持运行** | 按 NEXT：`fix k/n` → 调 fix.workflow.js mode=round（检测员连着运行中的应用判定 → 代码错交 dev 修；脚本错检测员改脚本；需求矛盾记下），round = k；`diagnose k/n`（失败集合与上一轮相同）→ 先调 mode=diagnose 拿原因与方案，再调 mode=round。然后再跑 gate（它会先停掉旧应用，重新安装、登记、核对、构建）。`stop n/n` → 修复轮数用完，gate 已停掉应用、不再给 CC_BASE_URL，收尾「有失败」（先红后绿记「跳过」） |
| `GATE=green <n>` | 检测全过，但 n 条新断言在旧版本上也通过 | 见下文「GREEN 的处理」 |
| `GATE=install-failed` / `build-failed` / `app-down`（前一行 `NEXT=…`，后附日志末 20 行） | 安装、构建或启动失败 | `fix k/n`：见下文「构建失败」，然后再跑 gate；`stop n/n`：收尾「有失败」 |
| `GATE=lint-failed`（附原文） | 需求文件本身检查不过（回归范围或脚本核对算不出来） | 原文进报告，收尾「有失败」；⛔ 在链路里直接改需求文件，交开发者用 plan-feature 修 |
| `GATE=port-busy <端口>` | 端口被别的进程占着 | 直接报告开发者（哪个端口、建议关掉占用进程），收尾「有失败」；⛔ 自己杀进程 |
| `GATE=profile-bad`（前面是 `BAD <键> <原因>` 行） | `.cc-code/profile.json` 或对应环境变量写错了 | 原文进报告，收尾「有失败」，告诉开发者用 `node $P/scripts/profile.mjs set <键> <值>` 改正；⛔ 自己改配置 |

- 结果同时写进 `.cc-code/.runtime/gate.json`（result、total、passed、failed、flaky、syntax、weak、missing、vacuous、comments、commentStatus、redgreen{status, red, green}、plan、fixRound、scriptRound、commentTries、seconds），并自动写进 status.md 的最近结果；最终报告的数字直接取它，⛔ 自己数。
- `FLAKY` 行 = 重试一次才通过，算通过，列进报告。
- 轮数按确认包（state.json 的 plan）累计，换了新确认包自动从 0 开始；⛔ 主会话自己数轮数、自己比较失败集合。
- gate 内部准备浏览器：按 profile 的 check.browserChannel，auto 时优先系统 Chrome，没有才走 install-browser；⛔ 任何人直接运行 playwright install（会清理本机其它浏览器缓存）。
- 修复轮里 dev 加了依赖、检测员改了脚本都不用单独处理：下一次 gate 会重新安装、登记、核对。

### VACUOUS（空环境下仍通过）

gate 在启动应用之前，把地址指向一个没有人监听的端口、让 `freshApp` 也起不来，再跑一遍脚本：仍然通过的脚本根本没有请求被测应用，永远通过，输出 `VACUOUS <断言号>`。按 script 类交检测员重写：脚本必须真的请求被测应用，并依据返回结果判定。

### GREEN 的处理

GREEN = 新断言的脚本在旧版本上也通过，要么脚本太松，要么功能旧版本就有。

| 检测员诊断 | 主会话做什么 |
| --- | --- |
| 脚本太松 | 按 script 类失败：检测员重写 → 再跑 gate，只重来 1 次；仍 GREEN → 记为失败（报告写「脚本校验不住」） |
| 功能在旧版本就已存在 | plan-feature：列进报告「旧版本已具备」，不算失败；plan-debug：见下一行 |
| plan-debug 的修复断言 GREEN（任一诊断） | 说明没复现问题，修了也证明不了修好：对该模块 `spec.mjs set-status <码> 挂起`，算失败，报告写明「修复断言在旧版本上没失败」并给出建议，交开发者定 |

诊断时主会话按模块派 `cc-code:checker`（诊断模式，一条消息并发），任务单附断言五列原文、脚本路径、gate 输出的 RED / GREEN 行；检测员只读脚本与新旧代码差异，⛔ 改脚本。

### fix.workflow.js 参数

| 键 | 值 |
| --- | --- |
| scriptPath | `$P/references/fix.workflow.js` |
| mode | `round` 或 `diagnose` |
| projectRoot / pluginRoot / round | 项目根绝对路径 / `$P` / 第几轮 |
| modules | 每个失败模块：`{ code, file, write, failures: [{ id, output }], plan: [{ id, cause, fix }] }`；failures 从 gate 输出的 `FAIL <断言号> <原因>` 行取（GATE=scripts 时取 `SYNTAX` / `WEAK` / `MISSING` / `VACUOUS` 行，GATE=comments 时取 `COMMENT` 行），write 与 file 取自 `spec.mjs modules` |
| concurrency / devAgentType / checkerAgentType | ② 生成的 `.cc-code/.runtime/build-args.json` 里的 concurrency（profile 的 workflow.concurrency）/ `cc-code:dev` / `cc-code:checker` |

Workflow 在后台运行，调完本轮回复即结束，等完成通知后继续；不可用时一条消息同时派多个 Agent，提示词与脚本里的相同。

### 修复轮里 dev 的约束

dev 同样⛔ 运行安装命令、⛔ 启动服务、⛔ 跑检测；要新依赖只写进依赖声明，下一次 gate 会重新安装、构建、启动。

### 构建失败

构建失败不对应某条断言：主会话读 gate 附带的日志末 20 行，定位到模块；小问题自己修，否则对该模块派一个 dev（检测修复模式，不符合清单 = 报错原文）。gate 已把它计入修复轮数。

## 收尾

收尾的命令同样串在一次 Bash 里。

| 结果 | 主会话依次做 |
| --- | --- |
| 全部通过（GATE=pass，或 GREEN 都已按上表处理且没有失败） | 对本次「待开发」的模块逐个 `spec.mjs set-status <码> 已完成`（先改状态，它会改需求文件）→ `check-scope.sh pass "<本次范围>"`（再记指纹，否则 pr 会判过期）→ `state.mjs advance done --note "<一句结果>"` → 最终报告 |
| 有失败或需求矛盾 | `check-scope.sh stop`（应用还开着时）→ `check-scope.sh fail <n> "<本次范围>"`（n = 失败 + 矛盾条数）→ `state.mjs advance blocked --note "<一句原因>"` → 最终报告 |

## 最终报告（四段，说人话）

| 段 | 内容 |
| --- | --- |
| 结果 | 做了什么；断言通过几条 / 共几条（取 gate.json）；修了几轮（取 gate.json 的 fixRound）；注释警告（commentStatus=warn 时列出 comments）；有重试才通过的不稳定检测、超时的脚本也列出；单独一行「先红后绿：RED n / GREEN n / 跳过」（跳过时写原因：plan-mvp、检测未全过、无新增断言）；「旧版本已具备」的断言也列出 |
| 没通过或需要你定的 | 每条一句业务语言 + 推荐做法：修不好的、需求矛盾的、写不成脚本的、脚本不合格的、修复断言没复现问题的、端口被占的、开发时挂起的疑问（regress 输出的 SUSPENDED） |
| 怎么看效果 | 启动命令、地址、测试账号、操作路径；有页面改动就画改动后的 ASCII 示意 |
| 下一步 | 全部通过：由你决定是否运行 `/cc-code:pr`；有未通过：用 `/cc-code:plan-feature`（改需求）或 `/cc-code:plan-debug`（继续修）并附建议的话术 |

⛔ 自动运行 pr、推送、合并或部署。
