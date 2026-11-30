#!/usr/bin/env bash
# cc-code 版本核对（零 LLM，只读）。输出 PLUGIN= / PROJECT= / VERSION_CMP=newer|same|older|none / LATEST=
#   VERSION_CMP 是「插件 相对 项目」：newer = 插件更新，older = 插件落后于项目
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PV="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$HERE/../.claude-plugin/plugin.json" | head -1)"

cmp() {
  awk -v a="$1" -v b="$2" 'BEGIN {
    na = split(a, x, "."); nb = split(b, y, ".");
    for (i = 1; i <= 3; i++) { p = x[i] + 0; q = y[i] + 0; if (p > q) { print "newer"; exit } if (p < q) { print "older"; exit } }
    print "same" }'
}

echo "PLUGIN=${PV:-unknown}"
ST="$(pwd)/.cc-code/.cc-code_version"
if [ -f "$ST" ]; then
  SV="$(head -1 "$ST" | tr -d '[:space:]')"
  echo "PROJECT=$SV"
  echo "VERSION_CMP=$(cmp "${PV:-0}" "${SV:-0}")"
else
  echo "PROJECT=无"
  echo "VERSION_CMP=none"
fi

REMOTE="${CC_CODE_REMOTE:-https://github.com/weiyi88/cc-code.git}"
LATEST="$(git ls-remote --tags "$REMOTE" 2>/dev/null | sed -n 's#.*refs/tags/v\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)$#\1#p' | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)"
echo "LATEST=${LATEST:-读取失败}"
