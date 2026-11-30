#!/usr/bin/env bash
# cc-code 初始化（零 LLM，零删除）。用法: bash init.sh [项目根，缺省当前目录]
#   建 .cc-code/ 目录 → 没有 .cc-code/profile.json 就写入空对象 {}（默认值随插件） → 写入口 .cc-code/CLAUDE.md 并注入宪法 → 根 CLAUDE.md 引入它（不覆盖已有内容）
#   → .gitignore 补本机文件（含 node_modules/） → .claude/settings.json 合并权限白名单 → 盖版本戳 → 生成 status.md
# 输出 KEY=VALUE 行；退出码 0 成功 / 3 项目版本比插件新（只升不降）/ 2 环境不满足
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN="$(cd "$HERE/.." && pwd)"
case "${1:-}" in
  -h|--help) echo "用法: bash init.sh [项目根，缺省当前目录]"; exit 0 ;;
  -*) echo "ERROR=未知参数 $1（用法: bash init.sh [项目根]）"; exit 2 ;;
esac
if [ -n "${1:-}" ] && [ ! -d "$1" ]; then echo "ERROR=目录不存在：$1"; exit 2; fi
ROOT="$(cd "${1:-$(pwd)}" && pwd)"
CC="$ROOT/.cc-code"
STAMP="$CC/.cc-code_version"

command -v node >/dev/null 2>&1 || { echo "ERROR=需要 node"; exit 2; }

PV="$(node -e 'process.stdout.write(require(process.argv[1]).version)' "$PLUGIN/.claude-plugin/plugin.json")"

ver_cmp() {
  node -e '
    const [a, b] = process.argv.slice(1).map(v => v.split(".").map(n => parseInt(n, 10) || 0));
    for (let i = 0; i < 3; i++) { if ((a[i]||0) > (b[i]||0)) { console.log("newer"); process.exit(0) } if ((a[i]||0) < (b[i]||0)) { console.log("older"); process.exit(0) } }
    console.log("same")' "$1" "$2"
}

MODE="new"
if [ -f "$STAMP" ]; then
  SV="$(head -1 "$STAMP" | tr -d '[:space:]')"
  case "$(ver_cmp "$PV" "$SV")" in
    older) echo "ERROR=项目版本 $SV 比本机插件 $PV 新，先更新插件"; exit 3 ;;
    same) MODE="current" ;;
    newer) MODE="upgrade" ;;
  esac
fi

mkdir -p "$CC/prd" "$CC/test/check" "$CC/plans" "$CC/.runtime"

PROFILE_LINE="$(CC_ROOT="$ROOT" node "$HERE/profile.mjs" init 2>/dev/null || true)"
[ -n "$PROFILE_LINE" ] || PROFILE_LINE="PROFILE_INIT=failed"

cp "$PLUGIN/templates/CLAUDE.md" "$CC/CLAUDE.md"
node "$HERE/inject-constitution.mjs" "$PLUGIN/CLAUDE.md" "$CC/CLAUDE.md" >/dev/null

IMPORT_LINE="@.cc-code/CLAUDE.md"
if [ ! -f "$ROOT/CLAUDE.md" ]; then
  printf '# CLAUDE.md\n\n%s\n' "$IMPORT_LINE" > "$ROOT/CLAUDE.md"
  ROOT_CLAUDE="created"
elif grep -qxF "$IMPORT_LINE" "$ROOT/CLAUDE.md"; then
  ROOT_CLAUDE="kept"
else
  printf '\n%s\n' "$IMPORT_LINE" >> "$ROOT/CLAUDE.md"
  ROOT_CLAUDE="appended"
fi

GI="$ROOT/.gitignore"
touch "$GI"
ADDED=0
for line in ".cc-code/.runtime/" ".cc-code/status.md" ".codegraph/" "node_modules/"; do
  bare="${line%/}"
  bare="${bare#/}"
  if ! grep -qxE "/?${bare//./\\.}/?" "$GI"; then
    printf '%s\n' "$line" >> "$GI"
    ADDED=$((ADDED + 1))
  fi
done

mkdir -p "$ROOT/.claude"
node -e '
  const fs = require("fs");
  const file = process.argv[1];
  const want = ["Skill(cc-code:agent-mvp)", "Skill(cc-code:agent-feature)", "Skill(cc-code:agent-uiux)", "Skill(cc-code:check-fix)"];
  let cfg = {};
  if (fs.existsSync(file)) {
    try { cfg = JSON.parse(fs.readFileSync(file, "utf8")); } catch { console.log("SETTINGS=skipped（.claude/settings.json 不是合法 JSON，未改动）"); process.exit(0); }
  }
  cfg.permissions = cfg.permissions || {};
  const allow = Array.isArray(cfg.permissions.allow) ? cfg.permissions.allow : [];
  const add = want.filter(r => !allow.includes(r));
  cfg.permissions.allow = [...allow, ...add];
  if (add.length) fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n");
  console.log(`SETTINGS=${add.length ? "added " + add.length : "kept"}`);
' "$ROOT/.claude/settings.json"

printf '%s\n' "$PV" > "$STAMP"

(cd "$ROOT" && node "$HERE/state.mjs" render >/dev/null)

CODE="empty"
if git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  N="$(git -C "$ROOT" ls-files | { grep -v -e '^\.cc-code/' -e '^\.claude/' -e '^CLAUDE\.md$' -e '^\.gitignore$' || true; } | wc -l | tr -d ' ')"
  [ "$N" -gt 0 ] && CODE="existing"
else
  N="$(find "$ROOT" -mindepth 1 -maxdepth 1 ! -name '.*' ! -name 'CLAUDE.md' | wc -l | tr -d ' ')"
  [ "$N" -gt 0 ] && CODE="existing"
fi

if ! command -v codegraph >/dev/null 2>&1; then
  CG="absent"
elif [ -d "$ROOT/.codegraph" ]; then
  CG="ready"
else
  CG="not-indexed"
fi

PRD="none"
[ -f "$CC/prd/_index.md" ] && PRD="exists"

echo "INIT=ok"
echo "MODE=$MODE"
echo "VERSION=$PV"
echo "ROOT_CLAUDE=$ROOT_CLAUDE"
echo "GITIGNORE_ADDED=$ADDED"
echo "CODE=$CODE"
echo "PRD=$PRD"
echo "CODEGRAPH=$CG"
echo "$PROFILE_LINE"
