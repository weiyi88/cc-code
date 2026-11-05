#!/usr/bin/env bash
# cc-code Plugin - 接管取证的环境检查（零 LLM，只读，不安装任何东西）
# 用法: bash takeover-env.sh [<project_root>]
# 输出（每行一个事实，主控照抄给主人，不加工）：
#   ENV <工具> | ok|missing | <版本或路径> | <缺失时的降级说明>
#   MODE=full|degraded       full=全部就绪  degraded=有缺项，按降级运行
#   PROJECT_KIND=<web-node|web-python|web-go|web-java|web-ruby|web-php|non-web|unknown>
#   BROWSER=<浏览器可执行文件路径，没有为空>
#   NEED_REMIND=<缺失工具名，逗号分隔>
# 退出码: 0 正常 / 2 缺 bash 或 git（无法运行）
set -euo pipefail

ROOT="${1:-$(pwd)}"
cd "$ROOT"

missing=""
add_missing() { missing="${missing:+$missing,}$1"; }

row() { printf 'ENV %s | %s | %s | %s\n' "$1" "$2" "$3" "$4"; }

command -v git >/dev/null 2>&1 || { echo "FATAL git 缺失，无法继续"; exit 2; }
row git ok "$(git --version | awk '{print $3}')" "-"
row bash ok "${BASH_VERSION%%(*}" "-"

if command -v node >/dev/null 2>&1; then
  nv="$(node -v | sed 's/^v//')"
  nmaj="${nv%%.*}"
  if [ "$nmaj" -ge 18 ] 2>/dev/null; then
    row node ok "$nv" "-"
  else
    row node missing "$nv（低于 18）" "取证引擎无法运行：只产出文件清单，接口 / 页面 / 数据表 / 文档站全部跳过"
    add_missing node
  fi
else
  row node missing "-" "取证引擎无法运行：只产出文件清单，接口 / 页面 / 数据表 / 文档站全部跳过"
  add_missing node
fi

if command -v python3 >/dev/null 2>&1; then
  row python3 ok "$(python3 -V 2>&1 | awk '{print $2}')" "-"
else
  row python3 missing "-" "不起 http 服务，只给 file:// 地址"
  add_missing python3
fi

BROWSER=""
for c in \
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
  "/Applications/Chromium.app/Contents/MacOS/Chromium" \
  "/usr/bin/google-chrome" "/usr/bin/google-chrome-stable" \
  "/usr/bin/microsoft-edge" "/usr/bin/chromium" "/usr/bin/chromium-browser" \
  "/snap/bin/chromium" ; do
  if [ -x "$c" ]; then BROWSER="$c"; break; fi
done
if [ -z "$BROWSER" ]; then
  for c in google-chrome google-chrome-stable microsoft-edge chromium chromium-browser; do
    if command -v "$c" >/dev/null 2>&1; then BROWSER="$(command -v "$c")"; break; fi
  done
fi
if [ -n "$BROWSER" ]; then
  row browser ok "$BROWSER" "-"
else
  row browser missing "-" "不出截图和实际样式，页面清单仍由静态扫描生成"
  add_missing browser
fi

if command -v codegraph >/dev/null 2>&1; then
  row codegraph ok "$(command -v codegraph)" "-"
else
  row codegraph missing "-" "架构图用目录级依赖替代"
fi

kind="unknown"
if [ -f package.json ]; then
  if grep -qE '"(react|vue|svelte|next|nuxt|express|koa|fastify|hono|@nestjs/core|vite|@angular/core)"' package.json 2>/dev/null; then
    kind="web-node"
  else
    kind="non-web"
  fi
elif [ -f requirements.txt ] || [ -f pyproject.toml ] || [ -f Pipfile ]; then
  if grep -qiE '(fastapi|flask|django|starlette|tornado|sanic)' requirements.txt pyproject.toml Pipfile 2>/dev/null; then
    kind="web-python"
  else
    kind="non-web"
  fi
elif [ -f go.mod ]; then
  if grep -qE 'github.com/(gin-gonic/gin|labstack/echo|gofiber/fiber|go-chi/chi)' go.mod 2>/dev/null; then
    kind="web-go"
  else
    kind="non-web"
  fi
elif [ -f pom.xml ] || [ -f build.gradle ] || [ -f build.gradle.kts ]; then
  if grep -qiE 'spring-boot|spring-web' pom.xml build.gradle build.gradle.kts 2>/dev/null; then
    kind="web-java"
  else
    kind="non-web"
  fi
elif [ -f Gemfile ]; then
  if grep -qiE "rails|sinatra" Gemfile 2>/dev/null; then kind="web-ruby"; else kind="non-web"; fi
elif [ -f composer.json ]; then
  if grep -qiE 'laravel|symfony' composer.json 2>/dev/null; then kind="web-php"; else kind="non-web"; fi
fi

if [ "$kind" = "non-web" ] || [ "$kind" = "unknown" ]; then
  row project-kind "$kind" "-" "不属于 Web 项目：不做前端取证，接口与页面清单只做静态扫描"
fi

if [ -z "$missing" ]; then
  echo "MODE=full"
else
  echo "MODE=degraded"
fi
echo "PROJECT_KIND=$kind"
echo "BROWSER=$BROWSER"
echo "NEED_REMIND=$missing"
