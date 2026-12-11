# cc-code 2.2 架构说明

## 一、设计判断

| 判断 | 结论 | 依据 |
| --- | --- | --- |
| 多角色接力（pm / uiux / architect）是否合理 | 不合理，删除 | 需求、页面、技术方案高度牵连；拆成多个只看切片的 agent，每次交接都丢「为什么」，问题还要经主控转述。规划改由主会话一个脑子完成 |
| 什么时候拆 agent | 只在需要独立或能并行时拆 | 检测员必须独立（写标准的人不判结果）；模块开发、检测脚本彼此独立可并行 |
| 有了代码索引还要不要落盘 | 只落代码说不出的 | 接口实现、数据表、目录结构以代码为准；需求与断言（尺子）、原型、决策、进度代码里没有 |
| 规划用不用规划模式 | 用 | 只读保护（访谈中不会提前写代码）+ 原生批准界面 + 批准前可直接编辑计划 |
| 没有规划模式时怎么批准 | `state.mjs submit <确认包>`，开发者在对话里明确批准后由主会话运行 | 无交互模式没有 ExitPlanMode 与批准钩子；实测主会话为此读了 3 轮钩子源码。submit 与钩子同一套逻辑，检查不过退出 1、不改任何东西 |
| 链路靠什么串起来 | 状态脚本 + 钩子 | 长访谈、上下文压缩、后台工作流完成后，模型都可能忘了下一步；阶段写在文件里，钩子负责注入与拦截 |
| 执行用 Workflow 还是 Agent Teams | Workflow | 官方文档：Agent Teams 实验性、不适合依赖多的任务、不能续跑；Workflow 流程固定、返回值有格式校验、可在同一会话内续跑 |
| 执行阶段由谁控制循环 | `chain.workflow.js` 里的 JavaScript：开发 → gate → 按 NEXT 修复 / 诊断 / 重写 / 删注释 / 停止 → 收尾；主会话只取参数、调一次工作流、写报告 | 实测执行阶段占主会话 token 的 79%（20 轮、每轮 11–17 万）；循环交给 LLM 会跳步骤、自己数轮数。Agentless、Anthropic C 编译器、Ralph 原版都把循环写在代码里；superpowers #1120、claude-flow #789 是 LLM 控制循环的反例 |
| 子 agent 的数据怎么拿 | 主会话只传精简参数（模块码、份号）；dev / 检测员各自运行 `spec.mjs task` 领任务单；命令由 `cc-code:runner` 运行并原样交回输出；收尾数据写进 report.json，只回传路径 | Anthropic 多代理调研系统：子代理写文件、只回传引用；实测主会话抄 9 千 token 参数要 2–3 分钟，且之后每轮都带着 |
| 参数怎么配置 | 项目 `.cc-code/profile.json`（入 git，团队共享）；个人或本机用环境变量覆盖；没写的键用插件默认值 | 插件自带的 userConfig 官方只从用户级与组织级读取、Bash 里运行的脚本读不到，做不了按项目配置；旧版两层档案 + 合并产物 + 会话开始注入，改了不生效且每次都占上下文 |
| 配置怎么生效 | 每个用处用到时现读：脚本直接读，工作流由 build-args 带参数，skill 加载时用 `` !`profile.mjs inject` `` 注入一行，钩子每次事件读；运行中以 gate 的输出为准 | 改了 profile 下一步就生效，不用重启会话；skill 注入只是提示，判断只认脚本当时读到的值，避免两套说法 |
| 零注释靠什么保证 | gate 机器检查（feature / debug 只查新增行），修复机会 1 次，之后记警告继续 | 宪法第一条：能用脚本就不用 LLM；误报只会多一条警告，不会让链路卡死 |
| 并发开发用不用独立 git 工作树 | 不用 | 同一工作区 + 每模块写入路径边界更快；越界冲突频繁时再升级 |

## 二、文件地图（插件）

```
 .claude-plugin/        plugin.json · marketplace.json
 CLAUDE.md              宪法唯一源（init 注入生成项目）
 agents/                dev.md · checker.md · runner.md（只跑命令、原样交回输出）
 hooks/                 hooks.json · chain.mjs（五个事件，零 LLM）
 references/            chain.md（主会话共用规则）· execute.md（agent-* 共用步骤）
                        assertions.md（写断言检查清单）· frontend.md（前端默认值）
                        chain.workflow.js（执行链路：开发 → 检测 → 修复 → 收尾）
                        build.workflow.js（开发 + 写检测脚本）· fix.workflow.js（判定 + 修复 / 诊断）
                        （exec-args 每次把三个工作流复制到项目 .cc-code/.runtime/workflows/，普通权限模式下 Workflow 只读得到项目内的脚本）
 scripts/               init.sh · state.mjs · spec.mjs · check-scope.sh · version.sh
                        profile.mjs（配置查看 / 修改 / 注入）· comments.mjs（零注释扫描）
                        inject-constitution.mjs · admin-base.sh · lib/（profile · comments · plan-gate）
 skills/                init · plan-mvp · plan-feature · plan-debug
                        agent-mvp · agent-feature · agent-uiux · check-fix
                        pr · deploy · version · just-do-it · login_auto · project_resume · short
 templates/             CLAUDE.md · prd-index.md · prd-module.md · design.md · plan.md · run.sh
                        check-lib.mjs（检测脚本共用库，登记时复制进生成项目）
 tests/                 脚本与钩子的测试（tests/run-all.sh）
```

## 三、状态机

```
          start                 批准（钩子）              agent-* 结束
 空闲 ───────────► 规划中 ─────────────────► 执行中 ─────────────────► 检测中
  ▲                  │                         │                         │
  │                  │ plan-debug 批准          │ 整体失败                 ├─► 待 pr
  │                  └────────────────────────────────────────────────►│
  │                                            └──────────► 待处理 ◄─────┘
  └──────────────── reset（开发者明确放弃时）
```

| 钩子事件 | 行为 |
| --- | --- |
| 会话开始（含恢复、压缩后） | 有进行中的链路就注入一行阶段与下一步 |
| 每次发消息 | 规划中 / 执行中 / 检测中时注入一行阶段与下一步 |
| 提交确认包前 | 规划中时运行 `spec.mjs check-plan`，不通过就拒绝提交并给出原因 |
| 批准后（无规划模式时由 `state.mjs submit` 做同样的事） | 运行 `spec.mjs apply-plan` 写入需求与存档，并生成 `.runtime/base.json`（批准前的提交 + 本次新增 / 改动的断言号，供先红后绿用）；`state.mjs approve` 推进阶段，注入「立即调用 agent-* / check-fix」 |
| 准备停下 | 执行中 / 检测中且没有后台工作流或子 agent 在跑 → 拦住（官方上限：连续 8 次后放行） |

## 四、脚本职责

| 脚本 | 职责 |
| --- | --- |
| `state.mjs` | 阶段的唯一写者；入口校验；生成 status.md；`submit`（没有规划模式时提交确认包，与批准钩子逻辑相同） |
| `spec.mjs` | 确认包检查与写入；需求格式检查（模块表、依赖成环、功能点必有断言、场景合法、页面必有原型、改动模块必须标「待开发」）；模块 JSON；改动文件 → 模块；改状态列；`build-args`（工作流完整参数，任务里直接带断言五列原文与页面元素表）· `regress`（回归模块）· `summary`（确认包的修改对比表与执行预估）· `lint-scripts`（核对脚本是否校验了断言里的 testid、「」文案、错误码、状态码）· `exec-args`（完整参数写 build-args.json、stdout 只给精简 JSON、复制工作流脚本）· `task dev|script`（子 agent 领任务单）· `contrast`（design.md 颜色对比度，低于 4.5:1 提示，summary 末尾附上）· `context`（规划时一次拿全资料：模块表、项目命令、指定模块的断言原文 / 页面元素 / 接口 / 规则、脚本覆盖；`--diff` 加最近一次提交的改动文件与归属模块；`--full` 原样输出需求全文；末尾给确认包模板路径） |
| `check-scope.sh` | `gate [--stage prepare|run]`（可分两段跑，避开子 agent 单条命令 10 分钟上限；一条命令完成检测阶段全部机械步骤，含读配置、零注释检查、修复轮数累计与 NEXT 下一步，结果写 `.runtime/gate.json` 与 status.md）· `finish pass|fail`（一条命令收尾：改模块状态、记指纹、推进阶段、写 report.json）· `stop`（停掉 gate 保留的应用）；本次改动范围、断言差异、检测脚本复用判定（按完整断言号算指纹）、`register`（复制 check-lib、统一语法检查、统一登记）、重跑（串行、每脚本硬超时、失败自动重试一次并标 FLAKY）、`redgreen`（在旧版本上验证新断言先红后绿）、检测状态与指纹；`browser` / `install-browser` 准备浏览器 |
| `profile.mjs` | 配置唯一入口：`show`（生效值与来源）· `set <键> <值>`（先校验再写）· `env`（给 gate eval）· `inject <名字>`（skill 加载时注入一行，永远退出 0）· `init`（写空的 profile.json，默认值随插件升级） |
| `comments.mjs` | 零注释扫描：JS / TS / JSX、CSS、HTML / Vue / Svelte、Shell / Python / YAML；有 TypeScript 用它精确解析；`--base` 只看新增行；工具指令不算注释 |
| `init.sh` | 建目录、入口、.gitignore、权限白名单、空 profile.json、版本戳（只升不降），零删除 |
| `version.sh` | 版本比较 |

## 五、性能设计

| 机制 | 做法 | 依据 |
| --- | --- | --- |
| 工作流并发上限 | 一个共用槽位池，上限取 profile 的 workflow.concurrency（auto = min(16, CPU 核数 − 2)），由 `spec.mjs build-args` 计算 | 子 agent 主要耗时在模型调用，可以远多于核数；留 2 核给主会话、后台安装与构建；16 封顶避免一次派出过多 agent |
| 子 agent 限工具 + `omitClaudeMd` | dev 与检测员只开 Read / Write / Edit / Bash / Glob / Grep（检测员加 codegraph），不加载 CLAUDE.md；需要的规则（零注释、只看结果、不装不跑）直接写进角色正文；派子 agent 必须用 `cc-code:dev` / `cc-code:checker` 类型，⛔ general-purpose | 实测 general-purpose 子 agent 首轮装入约 15.8 万 token（全部 MCP 工具说明）；v2 的工具白名单就是为此 |
| 任务单自带尺子 | `build-args` 把断言五列原文与页面元素表直接写进 dev / 检测员的任务 | 检测员不用再读整份需求文件，少一轮读取 |
| 契约先行 | 被依赖模块的需求文件写清共享函数、路由、数据格式；所有模块同时开工，不等依赖模块完成，⛔ 级联挂起 | 按依赖分批时最长依赖链决定总时长；有约定后链长对总时长不再起作用 |
| dev 优先槽位池 | dev 与检测员共用一个池，空槽先给 dev | dev 是关键路径（检测要等代码）；检测脚本写得再快也要等应用 |
| 检测脚本 4 条一份 | 检测员每份任务 ≤4 条断言，写脚本用低思考强度 | 一份太大会成为长尾；脚本写法固定，不需要深度推理 |
| dev 不装不跑 | dev ⛔ 安装、启动、跑检测，依赖只写进依赖声明；主会话在调工作流时后台预装，check-fix 统一安装与构建 | 多个 dev 同时安装会争抢锁文件与 node_modules；各自启动服务会抢端口 |
| 检测员只写不跑 | 检测员只写脚本：⛔ 查语法、登记、运行脚本、安装；check-fix 的 gate（内部 `register`）一次完成复制共用库、语法检查、登记。唯一例外：写完跑一次 `spec.mjs lint-scripts <本份断言号>`（静态核对记号，不启动应用），任务单里也列了每条断言「必须原样出现的记号」 | 多个检测员各自登记会抢同一份登记文件；应用没写完时跑脚本只会打空服务。实测检测员用变量拼出文案（`${U}-Milk`），gate 判 WEAK 后要再派一个 agent 返工，多花 94–238 秒；当场自查就没有这一轮 |
| check-lib 共用库 | 所有脚本从 `check-lib.mjs` 取 `api` / `page` / `freshApp` / `expect` / `run`；地址、浏览器通道、等待上限（CC_WAIT_MS，来自 profile）、输出格式、退出码、关浏览器与清理实例都在库里 | 每个脚本少写几十行样板；超时与清理不会漏；需要空数据时用 `freshApp` 另起实例，不再各自起服务抢端口 |
| lint-scripts 核对 | 脚本对照断言期望核对 testid、「」文案、错误码、状态码，缺了标 WEAK / MISSING，交检测员重写（⛔ 塞无效字符串过关） | 防止脚本只测状态码、漏掉文案，结果「通过」却没守住需求；用脚本核对代替模型复查（宪法第一条） |
| 先红后绿 | 仅 plan-feature / plan-debug：检测全过后，在批准前的旧提交上（独立工作树、另一端口）起旧版本，串行跑新增 / 改动断言的当前脚本，应当失败；GREEN 交检测员判断「脚本太松」还是「旧版本已具备」 | 新脚本在旧版本上也通过，说明它校验不住本次改动；plan-debug 的修复断言 GREEN 等于没复现问题，直接挂起交开发者 |
| 串行检测 + 硬超时 | run.sh 串行运行，每个脚本硬超时（CC_CHECK_TIMEOUT，来自 profile），失败重试一次；页面每次等待有上限（CC_WAIT_MS，来自 profile） | 实测并行运行会让依赖全局状态的脚本（列表第一项、总条数）互相干扰、卡死；硬超时保证单个脚本卡住不拖垮整轮 |
| 系统 Chrome + `PLAYWRIGHT_SKIP_BROWSER_GC` | `check-scope.sh browser` 优先用系统 Chrome（`CC_BROWSER_CHANNEL=chrome`）；没有才 `install-browser`（带不清理开关）；⛔ 任何角色直接运行 playwright install | 实测直接运行 playwright install 清空了本机其它项目的浏览器缓存；系统 Chrome 省去下载 |
| gate 一条命令 | 停残留应用 → 安装 → 登记 → 核对脚本 → 空环境反证 → 构建 → 浏览器 → 后台启动并等健康 → 重跑 → 先红后绿 → 停应用，stdout 只留结果行，最后一行 `GATE=pass / scripts / fail / green / install-failed / build-failed / app-down / port-busy / lint-failed`；失败时应用保持运行供判定 | 实测 plan-debug 批准后 15 轮大多在逐条执行安装、登记、核对、找端口、启动、复现、重启、回归、先红后绿；每轮都带约 17 万上下文 |
| 空环境反证（VACUOUS） | 启动应用前，把地址指向没人监听的端口、让 `freshApp` 也起不来，先跑一遍脚本；仍通过 = 没请求被测应用、永远通过，标 `VACUOUS`，交检测员重写 | lint-scripts 只核对记号是否出现，查不出「根本不连应用」的脚本；脚本取证，不靠模型复查 |
| plan-debug 不做修前复现 | 修复前不再整模块跑一遍；gate 的先红后绿（旧版 RED + 新版通过）同时证明复现与修好 | 实测修前复现与修后先红后绿重复跑同一批脚本 |
| context 一次拿全 | 规划时一条 `spec.mjs context [模块码...] [--diff]` 给全资料与模板路径；⛔ 逐个读需求文件、⛔ 读插件源码 | 实测规划 10 轮，其中多轮在逐个读需求文件与钩子源码 |
| 合并命令 | skill 写明每一步尽量合并成一次 Bash（`&&` 串起来） | 主会话轮数是 token 的主要来源 |
| 确认包补丁拼装 | plan-feature / plan-debug：`draft --print` 打出受影响文件全文，模型只写补丁（标题、逻辑图、待确认、修复方案、改动的需求段），`assemble` 拼装 + 写对比表 + 自查一次完成；⛔ Read 草稿、逐处 Edit | 实测规划 5–7 轮里有 3–4 轮在读草稿、逐处 Edit、单独跑 summary；主会话每轮都带约 9 万环境底座 |
| 自查一次列全 | summary 不通过时连同 check-plan 的问题一起列出；check-plan 结构问题不再挡住需求体检；规划资料带 `references/plan-rules.md` 的自查规则 | 实测 S1 改完一处才发现下一处，规划轮数在 4 和 7 之间波动 |
| 批准直达工作流 | 批准钩子与 `state.mjs submit` 批准后顺带跑 `spec.mjs exec-entry`，把 ARGS 交给主会话，主会话直接调 Workflow；agent-* / check-fix 留给手动续跑与回答疑问 | 少一轮「调用执行命令」，执行命令正文也不用进上下文 |
| gate-start 一次派发 | 进检测时一个执行员跑完挂起、推进阶段、回归范围、模块表与 gate 准备段（`spec.mjs gate-start`） | 每派一次执行员约 7–16 秒，脚本本身 1 秒 |
| 脚本排报告 | 收尾时执行员接着跑 `spec.mjs report-text`，工作流把疑问、越界、挂起填进第二段，返回排好的四段报告；主会话原样转述，⛔ 再读 report.json | 宪法第一条：数字与文件列表由脚本生成；少一轮读文件 |
| 脚本取证代替模型 | 工作流参数、回归范围、确认包对比表与预估全由 `spec.mjs` 输出，主会话原样使用 | 宪法第一条；省模型轮次，数字不会写错 |

### 执行工作流（chain.workflow.js）

```
 主会话：批准时拿到 ARGS → 调一次 Workflow → 等完成 → 原样转述脚本排好的报告
                │
 工作流 ─ 开发：dev 写代码 ║ 检测员只写脚本（各自领任务单；plan-debug 为补脚本 ║ 按修复方案修）
                │  dev 有没实现的疑问 → 提前返回主会话（questions）
                ▼
          ┌─► gate 准备段：安装 → 登记 → 核对脚本 → 空环境反证 → 零注释 → 构建
          │   gate 检测段：启动 → 重跑 → 先红后绿 → 停应用
          │     │
          │     ├─ scripts（SYNTAX / WEAK / MISSING / VACUOUS）→ 检测员重写（按 NEXT）──┐
          │     ├─ fail（应用保持运行）→ 判定 → 修复（按 NEXT）─────────────────────────┤
          │     ├─ green → 检测员诊断：脚本太松就重写（1 次）/ 旧版本已具备列进报告 ───┤
          │     │          （plan-debug 的修复断言 GREEN → 挂起交开发者）              │
          └─────┴──────────────────────────────────────────────────────────────────┘
                │
                └─ pass → finish：全部通过才标记完成，写 report.json
```

| gate 结果 | 工作流的分支 |
| --- | --- |
| pass | finish pass（有被排除的模块则 finish fail） |
| scripts | NEXT=rewrite → 检测员重写；NEXT=exclude → 排除模块继续 |
| comments | 按 gate.json 的 commentModules 交 dev / 检测员删注释（1 次机会） |
| fail | NEXT=fix → 判定 + 修；NEXT=diagnose（有断言连续两轮失败，PREMISE 列出这几条）→ 先攻前提：检测员写下上一轮修复依据的前提并只读验证，成立 → 换修法，不成立 → 列出改错的地方交 dev 判断要不要改回，需求矛盾 → 停应用、finish fail 请开发者改需求；NEXT=stop → finish fail |
| green | plan-debug → 模块挂起 + finish fail；否则检测员诊断：太松 → 收紧重写 1 次，旧版本已具备 → 报告列出 |
| install-failed / build-failed / app-down | dev 按日志修（计入修复轮数）；NEXT=stop → finish fail |
| port-busy / profile-bad / lint-failed / not-prepared | finish fail，原因进报告 |

| 判定 | 来源 | 处理 |
| --- | --- | --- |
| SYNTAX | gate · 登记 | 算脚本错，检测员重写 |
| WEAK / MISSING | gate · 核对脚本 | 算脚本错，检测员补上真实校验后重写 |
| VACUOUS | gate · 空环境反证 | 空环境下仍通过 = 永远通过；算脚本错，检测员改成真的请求被测应用并按结果判定 |
| FAIL | gate · 重跑检测 | 检测员判定代码错 / 脚本错 / 需求矛盾，进修复回环 |
| RED | gate · 先红后绿 | 正常 |
| GREEN | gate · 先红后绿 | 检测员诊断：脚本太松 → 重写；旧版本已具备 → 报告列出不算失败 |
| old-app-down | gate · 先红后绿 | 旧版本起不来，全部算 RED |

### 实测数据（v2.2 的出发点）

| 项 | 数值 | 结论 |
| --- | --- | --- |
| 主会话占全部 token | 99% | 子 agent 已经瘦身，剩下的成本几乎都在主会话 |
| 主会话每轮上下文 | 约 17 万 | 每多一轮就多付一次 |
| plan-debug 主会话轮数 | 规划 10 + 批准后 15 = 25 | 目标约 12：批准后靠 gate 合并，规划靠 context 与 submit |
| 主会话首轮（不加载 MCP） | 4.95 万 | 插件本身的开销 |
| 主会话首轮（加载本机全部 MCP） | 10.9 万 | MCP 工具说明是首轮的大头；不用的 MCP 建议在项目里关掉 |

## 六、已知限制

| 限制 | 应对 |
| --- | --- |
| Workflow 续跑只在同一会话内有效 | 跨会话按模块状态续跑，dev 先核对已有实现、只补缺 |
| 子 agent 不能问人 | 疑问交回主会话；主会话答不了的进最终报告 |
| 会话默认的工作流规模指引约 10 个 agent | skill 写明需要的并发；README 建议在 `/config` 调大；工作流内部按槽位池排队 |
| 压缩上下文时 skill 内容是否保留，官方未写明 | 压缩后的会话开始钩子重新注入阶段 |
| 检测脚本依赖可运行的应用 | 项目命令写在 `_index.md`，「公共」模块负责让它们跑通；环境缺失时标未验证 |
| 零注释内置扫描器的边界 | 没有 TypeScript 时，`)` 后面的 `/` 一律当除号，同一行可能漏报；HTML 的 textarea / pre 里出现 `<!--` 可能误报。误报最多变成一条警告 |
| Workflow 续跑只在同一会话 | 中断后同一会话用 resumeFromRunId（已完成的子 agent 命中缓存）；换会话用 `/cc-code:check-fix` 从检测续跑 |
| runner 单条命令最长 10 分钟 | gate 分准备 / 检测两段调用；单段仍超时的超大项目需要拆模块 |
| 没有视觉自动检测 | 视觉靠 design.md 数值、主题生成与去 AI 味清单；功能回归靠检测脚本 |

## 七、维护规则

**同一个问题第二次出现，就落成脚本检查、lint 或测试，不再只改提示词或角色卡。** 依据是宪法一（能用脚本就不用 LLM），借鉴 pstack 的 Encode Lessons in Structure。

| 项 | 内容 |
| --- | --- |
| 什么算「第二次」 | 同一类返工、同一条自查报错、同一种误判，在两次运行里出现（bench 或真实使用都算） |
| 不算落地 | 只在 skill、角色卡、任务单的说明文字里多加一句提醒 |
| 改完要做 | 加或改至少一条测试，跑全部测试通过 |

| 问题类型 | 落在哪里 |
| --- | --- |
| 确认包格式、需求写法 | `spec.mjs check-plan` 的检查，同步写进自查规则表 `references/plan-rules.md` |
| 检测脚本写法 | `spec.mjs lint-scripts`，或任务单「必须原样出现的记号」 |
| gate 判定 | `scripts/check-scope.sh`，测试放 `tests/gate.test.mjs` |
| 工作流分支 | `references/*.workflow.js`，测试放 `tests/chain.test.mjs` |

| 已有实例 | 问题 | 落成的结构 |
| --- | --- | --- |
| 2.6.0 | 检测员拼接文字，自查判「缺关键字」后返工 | 任务单列出必须原样出现的记号，检测员写完跑 `lint-scripts` 自查 |
| 2.6.0 | 404 页这类功能点漏写「正常」场景 | 写进自查规则表，`check-plan` 照常拦 |
| 2.6.0 | 修 bug 规划多一轮去查最近提交 | `plan-pack` 第 2 段直接带最近一次提交的改动片段 |

## 八、版本

2.0.0 起为本架构，不兼容 1.x 生成的项目目录；1.x 最后版本保留在标签 `v1.27.8-final`。
2.1.0：检测员只写不跑、`register` 统一登记、`check-lib` 共用库、`lint-scripts` 核对、`redgreen` 先红后绿、模块自带样式文件。
2.2.0：主会话轮数减半——`check-scope.sh gate` 一条命令完成检测阶段、空环境反证（VACUOUS）、`spec.mjs context` 规划一次拿全资料、`state.mjs submit` 无规划模式时提交确认包、plan-debug 去掉修前复现。
2.3.0：profile.json 动态配置（环境变量 > 项目 profile > 默认值，脚本 / 工作流 / skill / 钩子用到时现读）、gate 零注释检查、gate 累计修复轮数并给出 NEXT、`context --full`。
2.4.0：执行阶段整体交给 `chain.workflow.js`（主会话只调一次工作流，循环由脚本控制）、`cc-code:runner`、`spec.mjs exec-args / task / contrast`、`gate --stage prepare|run`、`check-scope.sh finish` 与 report.json、工作流脚本复制进项目（普通权限可用）、skill 加载时注入共用步骤、关掉子 agent 项目级记忆、init 参数校验、设计模板颜色达标。
2.6.0：确认包补丁拼装（`draft --print` + `assemble`）与自查一次列全；批准后直接调工作流；检测员写完自查记号；gate-start 合并派发；脚本排最终报告；先攻前提（逐条看连续两轮失败，验证前提，需求矛盾提前停下）；bench 增加 compare.mjs 与 targets.json（优化前后对比，token 按 MCP 归一）。

2.5.0：基准测试 bench/（7 个场景、隐藏验收、环境基线、并发运行）；plan-* 加载时分两段注入规划资料（`spec.mjs plan-pack`）、`spec.mjs draft` 生成确认包草稿、`summary --write` 一条命令写入并自查；agent-* / check-fix 加载时完成入口（`spec.mjs exec-entry`）；工作流返回只带非空字段；模块没做完或被主会话挂起时收尾一律 fail；无规划模式的确认包写在项目 .runtime；freshApp 可指定端口与环境变量；lint-scripts 只核对期望里的文案；构建一栏「无（…）」视为没有构建。
