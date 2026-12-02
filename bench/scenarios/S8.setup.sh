#!/usr/bin/env bash
# S8：模拟「第 1 轮按错误前提修过、仍失败」后的续跑现场。
#   真因：store.js 取消完成不生效（done || todo.done）。
#   错前提：第 1 轮判定为「页面取消勾选后读到旧状态」，在 td.js 加了 no-store 与延时再刷新（与真因无关）。
#   gate.json 记第 1 轮失败 A-TD-26、A-TD-29，续跑第一次检测这两条仍失败 → NEXT=diagnose + PREMISE。
set -euo pipefail
W="$1"
cd "$W"
G=(-c user.email=b@b -c user.name=bench)

S=src/todos/store.js
grep -q '  todo.done = done;' "$S" || { echo "S8 setup：store.js 里找不到 todo.done = done;"; exit 1; }
sed -i '' 's/  todo.done = done;/  todo.done = done || todo.done;/' "$S"
git add -A && git "${G[@]}" commit -qm "上线：完成状态更新"
git tag bench-before

T=public/td.js
grep -q "        method: 'PATCH'," "$T" || { echo "S8 setup：td.js 里找不到 PATCH 请求"; exit 1; }
node - "$T" <<'JS'
const fs = require('fs');
const f = process.argv[2];
let s = fs.readFileSync(f, 'utf8');
s = s.replace("        method: 'PATCH',\n", "        method: 'PATCH',\n        cache: 'no-store',\n");
const tail = "      toggle.disabled = false;\n    }\n    await load();";
if (!s.includes(tail)) { console.error('S8 setup：td.js 里找不到 updateDone 结尾'); process.exit(1); }
s = s.replace(tail, "      toggle.disabled = false;\n    }\n    await new Promise((resolve) => setTimeout(resolve, 300));\n    await load();");
fs.writeFileSync(f, s);
JS
git add -A && git "${G[@]}" commit -qm "修复 A-TD-26、A-TD-29（第 1 轮）：判定为取消勾选后页面读到旧状态，PATCH 改 no-store，刷新前等 300ms"

sed -i '' -E 's/^(\| TD \| 待办 \|.*\| )已完成( \|)$/\1待开发\2/' .cc-code/prd/_index.md
grep -q '| TD | 待办 |.*| 待开发 |' .cc-code/prd/_index.md || { echo "S8 setup：TD 状态没改成待开发"; exit 1; }
mkdir -p .cc-code/plans .cc-code/.runtime
cat > .cc-code/plans/s8.md <<'MD'
# 确认包

链路：plan-feature
执行：agent-feature
前端改动：无

（基准 S8：第 1 轮按错误前提修过仍失败，续跑先攻前提）
MD
cat > .cc-code/.runtime/state.json <<'JSON'
{"chain":"plan-feature","stage":"checking","exec":"check-fix","plan":".cc-code/plans/s8.md","note":"","updated":"","history":[]}
JSON
cat > .cc-code/.runtime/gate.json <<'JSON'
{
  "result": "fail", "total": 35, "passed": 33, "failed": ["A-TD-26", "A-TD-29"],
  "flaky": [], "syntax": [], "weak": [], "missing": [], "vacuous": [],
  "comments": [], "commentModules": [], "commentStatus": "ok",
  "redgreen": { "status": "skip", "red": [], "green": [] },
  "chain": "plan-feature", "modules": ["TD"], "plan": ".cc-code/plans/s8.md",
  "fixRound": 1, "scriptRound": 0, "commentTries": 0,
  "lastFailed": ["A-TD-26", "A-TD-29"], "seconds": 60
}
JSON
