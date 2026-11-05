#!/usr/bin/env bash
# cc-code Plugin - 接管复核（零 LLM，只读 + 写回事实区块）
# 用法: bash takeover-audit.sh <project_root> [<out_dir>]
# 做三件事，结果只给 init 内部用来决定「是否还需要写者补一轮」，不是给人看的报告：
#   ① 事实区块漂移：被写者删改 → 自动整块写回（takeover-write.mjs）
#   ② 幽灵项：active 文档里出现、但事实里没有的接口路径 / 表名 → 清单
#   ③ 占位残留：[待填写] 仍在的文件与行 → 清单（模板固有的示例行不算：只统计事实相关文件 + 区块外的 [待填写]）
# 输出（每行一个事实）：
#   DRIFT_FIXED=<n>
#   GHOST <file>:<line> | <文本>
#   PLACEHOLDER <file>:<line> | <文本>
#   AUDIT=clean|needs_fill  GHOSTS=<n> PLACEHOLDERS=<n>
# 退出码: 0 clean / 6 needs_fill
set -euo pipefail

ROOT="${1:-$(pwd)}"
OUT="${2:-$ROOT/.cc-code/.takeover}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
A="$ROOT/.cc-code/active"

[ -f "$OUT/facts.json" ] || { echo "AUDIT=skip reason=no-facts"; exit 0; }

if ! node "$HERE/takeover-write.mjs" "$ROOT" "$OUT" --check >/dev/null 2>&1; then
  node "$HERE/takeover-write.mjs" "$ROOT" "$OUT" >/dev/null
  echo "DRIFT_FIXED=1"
else
  echo "DRIFT_FIXED=0"
fi

node --input-type=module - "$ROOT" "$OUT" <<'JS'
import fs from 'node:fs';
import path from 'node:path';
const [root, out] = process.argv.slice(2);
const A = path.join(root, '.cc-code/active');
const facts = JSON.parse(fs.readFileSync(path.join(out, 'facts.json'), 'utf8'));
const strip = (t) => t.replace(/<!-- cc-code:facts:\w+ begin -->[\s\S]*?<!-- cc-code:facts:\w+ end -->/g, (m) => m.replace(/[^\n]/g, ''));
const norm = (p) => p.replace(/:(\w+)/g, '{$1}').replace(/\[(\w+)\]/g, '{$1}');
const known = new Set(facts.endpoints.map((e) => norm(e.path)));
const tabs = new Set(facts.tables.map((t) => t.name.toLowerCase()));
let ghosts = 0, ph = 0;
const read = (f) => { try { return fs.readFileSync(path.join(A, f), 'utf8'); } catch { return null; } };

const api = read('api.md');
if (api) {
  const t = strip(api);
  t.split('\n').forEach((line, i) => {
    if (/^\s*\|/.test(line) && !/写入纪律|^\|\s*(:?-+|纪律|项|方法)/.test(line)) {
      const m = line.match(/`(\/[\w\-./{}:\[\]]*)`/);
      if (m && /\b(GET|POST|PUT|DELETE|PATCH)\b/i.test(line) && !known.has(norm(m[1])) && !/\[待填写\]/.test(line)) { ghosts++; console.log(`GHOST api.md:${i + 1} | ${line.trim().slice(0, 120)}`); }
    }
  });
}
const data = read('data.md');
if (data) {
  strip(data).split('\n').forEach((line, i) => {
    const m = line.match(/^#{2,4}\s*(?:表[:：]\s*)?`?([a-z][a-z0-9_]+)`?\s*$/);
    if (m && !tabs.has(m[1].toLowerCase()) && !/interface|mock|schema|orm/i.test(m[1])) { ghosts++; console.log(`GHOST data.md:${i + 1} | 表 ${m[1]} 在代码与数据库里不存在`); }
  });
}

const WRITER_FILES = ['prd.md', 'ux.md', 'design.md', 'project.md', 'data.md', 'api.md'];
const SKIP_TEMPLATE_ROW = /\[如 |\[十种形态|\[页面名称\]|\[待填写，如|\[待填写；/;
for (const f of WRITER_FILES) {
  const t = read(f);
  if (!t) continue;
  const tpl = f === 'design.md' && /不适用（无前端）/.test(t);
  strip(t).split('\n').forEach((line, i) => {
    if (/\[待填写/.test(line) && !SKIP_TEMPLATE_ROW.test(line)) {
      if (tpl) return;
      ph++; console.log(`PLACEHOLDER ${f}:${i + 1} | ${line.trim().slice(0, 100)}`);
    }
  });
}
console.log(`AUDIT=${ghosts || ph ? 'needs_fill' : 'clean'} GHOSTS=${ghosts} PLACEHOLDERS=${ph}`);
process.exit(ghosts || ph ? 6 : 0);
JS
