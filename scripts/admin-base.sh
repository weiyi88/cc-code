#!/usr/bin/env bash
# cc-code Plugin - 后台基座取用（零 LLM）
# 用法: bash admin-base.sh <目标目录>
#   目标目录不存在或为空；上游地址可用环境变量 ADMIN_BASE_REPO 覆盖（缺省 shadcn-admin 官方仓库）
# 做什么: 取上游最新版（只要文件，不带 git 历史）放进目标目录，提交号写进 <目标目录>/.admin-base
# 输出（给 dev 剥离认证用）:
#   COMMIT=<上游最新提交号>
#   CLERK_COUNT=<引用 Clerk 的文件数>
#   CLERK=<相对路径>   （逐行，清零即认证剥离完成）
# 退出码: 0 成功 / 2 用法错误 / 3 目标目录非空 / 4 取用失败
set -u

REPO="${ADMIN_BASE_REPO:-https://github.com/satnaing/shadcn-admin.git}"
TARGET="${1:-}"

if [ -z "$TARGET" ]; then
  echo "用法: bash admin-base.sh <目标目录>" >&2
  exit 2
fi

if [ -e "$TARGET" ]; then
  if [ ! -d "$TARGET" ] || [ -n "$(ls -A "$TARGET")" ]; then
    echo "ERROR=目标目录非空: $TARGET" >&2
    exit 3
  fi
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/admin-base.XXXXXX")" || exit 4
trap 'rm -rf "$TMP"' EXIT

if ! git clone --depth 1 "$REPO" "$TMP/src" >/dev/null 2>&1; then
  echo "ERROR=取用失败: $REPO" >&2
  exit 4
fi

COMMIT="$(git -C "$TMP/src" rev-parse HEAD)" || exit 4

mkdir -p "$TARGET" || exit 4
git -C "$TMP/src" archive HEAD | tar -x -C "$TARGET" || exit 4
printf 'COMMIT=%s\nREPO=%s\n' "$COMMIT" "$REPO" > "$TARGET/.admin-base" || exit 4

echo "COMMIT=$COMMIT"

cd "$TARGET" || exit 4
LIST="$(grep -rIil clerk . \
  --exclude-dir=node_modules \
  --exclude=pnpm-lock.yaml --exclude=package-lock.json --exclude=yarn.lock \
  | sed 's|^\./||' | sort)"

if [ -n "$LIST" ]; then
  COUNT="$(printf '%s\n' "$LIST" | wc -l | tr -d ' ')"
else
  COUNT=0
fi

echo "CLERK_COUNT=$COUNT"
if [ -n "$LIST" ]; then
  printf '%s\n' "$LIST" | while IFS= read -r f; do
    echo "CLERK=$f"
  done
fi
exit 0
