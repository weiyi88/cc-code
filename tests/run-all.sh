#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
for f in scripts/*.sh tests/run-all.sh templates/run.sh; do bash -n "$f"; done
for f in scripts/*.mjs scripts/lib/*.mjs hooks/*.mjs; do node --check "$f"; done
# 测试配置优先级时只使用测试用例自身设置的覆盖值，不继承宿主的项目配置。
for key in $(node --input-type=module -e 'import { SCHEMA } from "./scripts/lib/profile.mjs"; console.log(SCHEMA.map(x => x.env).join(" "))'); do unset "$key"; done
unset CC_START_CMD CC_BASE_URL CC_PROFILE_LOADED CC_PROFILE_ERRORS CC_VERIFY_RED CC_APP_DIR CC_ROOT
node --test tests/*.test.mjs
