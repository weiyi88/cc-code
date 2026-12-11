#!/usr/bin/env bash
set -uo pipefail
BENCH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$BENCH/.." && pwd)"
T="$(mktemp -d)"
cd "$T" && git init -q
MF=()
[ -n "${BENCH_MODEL:-}" ] && MF=(--model "$BENCH_MODEL")
N="$(claude -p ${MF[@]+"${MF[@]}"} --plugin-dir "$REPO" --settings '{"enabledPlugins":{"cc-code@cc-code-marketplace":false}}' --permission-mode bypassPermissions --output-format stream-json --verbose "只回复 ok" < /dev/null 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const l of s.split("\n")){try{const j=JSON.parse(l);if(j.type==="assistant"){const u=j.message.usage;console.log(u.input_tokens+u.cache_read_input_tokens+u.cache_creation_input_tokens);return}}catch{}}})')"
cd / && rm -rf "$T"
[ -n "$N" ] || { echo "环境基线测量失败"; exit 1; }
mkdir -p "$BENCH/results"
printf '{"firstTurn":%s}\n' "$N" > "$BENCH/results/env-baseline.json"
echo "ENV_BASELINE=$N"
