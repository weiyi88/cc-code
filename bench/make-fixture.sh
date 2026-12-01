#!/usr/bin/env bash
# 把一次 S1 运行的结果冻结成固定项目：bash bench/make-fixture.sh <S1 工作目录> [fixture 名，缺省 todo]
# 只在 S1 通过（report.json result=pass）时冻结；排除依赖、运行时目录、git 与基准记录。
set -euo pipefail
SRC="${1:?用法: bash bench/make-fixture.sh <S1 工作目录> [名称]}"
NAME="${2:-todo}"
BENCH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
R="$(node -e 'try{console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).result)}catch{console.log("")}' "$SRC/.cc-code/.runtime/report.json")"
[ "$R" = "pass" ] || { echo "S1 没有通过（result=$R），不冻结"; exit 1; }
DST="$BENCH/fixtures/$NAME"
rm -rf "$DST"
mkdir -p "$DST"
rsync -a --exclude node_modules --exclude .git --exclude .bench --exclude .claude --exclude '.cc-code/.runtime' --exclude '.cc-code/status.md' "$SRC/" "$DST/"
echo "FIXTURE=$DST files=$(find "$DST" -type f | wc -l | tr -d ' ')"
