#!/usr/bin/env bash
# cc-code Plugin - init 结束时唯一给人看的东西：一张「页面 | 地址 | 备注」表（零 LLM，只读）
# 用法: bash takeover-report.sh <project_root> <port|none>
#   port 为数字 → 地址为 http://127.0.0.1:<port>/xxx.html
#   port 为 none → 地址为 file:// 绝对路径
# 备注：facts.json.meta.degraded 里与该页相关的降级原因；没有则留空。
# 表后：<root>/.cc-code/.takeover/pending.json（[{"q":"业务问题"}]）非空时逐条列出，否则不再输出任何东西。
set -euo pipefail

ROOT="${1:-$(pwd)}"
PORT="${2:-none}"
ROOT="$(cd "$ROOT" && pwd)"
SITE="$ROOT/.cc-code/docs-site"
TK="$ROOT/.cc-code/.takeover"

command -v node >/dev/null 2>&1 || { echo "ERROR=缺少 node，无法生成地址表" >&2; exit 1; }

node - "$ROOT" "$PORT" "$SITE" "$TK" <<'EOF'
const fs = require('fs');
const path = require('path');
const [root, port, site, tk] = process.argv.slice(2);
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const facts = read(path.join(tk, 'facts.json')) || {};
const degraded = (facts.meta && facts.meta.degraded) || [];
const base = /^\d+$/.test(port) ? `http://127.0.0.1:${port}/` : `file://${site}/`;
const pages = [
  ['index.html', '首页', []],
  ['architecture.html', '架构图', ['架构', '依赖', '图谱', '源码', '文件']],
  ['er.html', 'ER 图', ['数据库', '数据表', '表', 'ER', '内省']],
  ['sequence.html', '时序图', ['时序', '调用链', '接口']],
  ['api.html', '接口文档', ['接口', '后端', '路由', '运行时', 'OpenAPI', '依赖未安装']],
  ['ux.html', 'UX 截图墙', ['前端', 'UX', '浏览器', '截图', '页面', '账号', '登录']],
];
const note = (keys) => {
  if (!keys.length) return '';
  const hit = degraded.filter((d) => keys.some((k) => (d.item + d.why).includes(k)));
  return hit.map((d) => `${d.item}：${d.why}`).join('；').replace(/\|/g, '\\|').replace(/\n/g, ' ');
};
const rows = pages.filter(([f]) => fs.existsSync(path.join(site, f)));
if (!rows.length) { console.error(`ERROR=${site} 下没有生成页面`); process.exit(1); }
const out = ['| 页面 | 地址 | 备注 |', '| --- | --- | --- |'];
for (const [f, name, keys] of rows) out.push(`| ${name} | ${base}${f} | ${note(keys)} |`);
console.log(out.join('\n'));
const pend = read(path.join(tk, 'pending.json'));
if (Array.isArray(pend) && pend.length) {
  console.log('');
  console.log('需要你判断的业务问题：');
  pend.forEach((p, i) => console.log(`${i + 1}. ${String(p.q || p).replace(/\n/g, ' ')}`));
}
EOF
