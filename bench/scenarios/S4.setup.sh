#!/usr/bin/env bash
set -euo pipefail
W="$1"
F="$W/src/todos/store.js"
grep -q '  todo.done = done;' "$F" || { echo "S4 setup：store.js 里找不到 todo.done = done;"; exit 1; }
sed -i '' 's/  todo.done = done;/  todo.done = done || todo.done;/' "$F"
grep -q 'todo.done = done || todo.done;' "$F"
