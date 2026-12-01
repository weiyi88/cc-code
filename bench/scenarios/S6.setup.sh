#!/usr/bin/env bash
set -euo pipefail
W="$1"
REPO="$2"
cd "$W"
node - <<'JS'
const fs = require('fs');
const idx = fs.readFileSync('.cc-code/prd/_index.md', 'utf8').replace(/^(\| TD \|.*\| )已完成( \|)$/m, '$1待开发$2');
let td = fs.readFileSync('.cc-code/prd/TD-待办.md', 'utf8');
const feat = `### F-TD-5 统计

| 断言 | 场景 | 前置 | 操作 | 期望 |
| --- | --- | --- | --- | --- |
| A-TD-36 | 正常 | 全新实例，经接口新增两条待办并把其中一条设为完成 | GET /api/stats | 状态码 200，返回 {"total":2,"done":1} |
| A-TD-37 | 空数据 | 全新实例 | GET /api/stats | 状态码 200，返回 {"total":0,"done":0} |

`;
td = td.replace('## 三、页面', `${feat}## 三、页面`);
td = td.replace(/(\| DELETE \| \/api\/todos\/:id \|[^\n]*\n)/, `$1| GET | /api/stats | 待办统计 | - | 200，{total, done} |\n`);
const plan = `# 确认包：待办统计接口

链路：plan-feature
执行：agent-feature
前端改动：无

## 一、逻辑图

\`\`\`
请求统计 → 返回总数与已完成数
\`\`\`

<!-- 脚本生成区 -->

## 三、待确认

| 我替你定了 | 依据 | 想改就说 |
| --- | --- | --- |

## 四、需求明细

<!-- cc-code:file prd/_index.md -->
${idx.trimEnd()}
<!-- cc-code:end -->

<!-- cc-code:file prd/TD-待办.md -->
${td.trimEnd()}
<!-- cc-code:end -->
`;
fs.writeFileSync('/tmp/cc-bench-s6-plan.md', plan);
JS
node "$REPO/scripts/state.mjs" start plan-feature >/dev/null
node "$REPO/scripts/spec.mjs" summary /tmp/cc-bench-s6-plan.md --write >/dev/null
node "$REPO/scripts/state.mjs" submit /tmp/cc-bench-s6-plan.md
rm -f /tmp/cc-bench-s6-plan.md
