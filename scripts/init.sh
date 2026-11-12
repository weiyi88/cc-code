#!/usr/bin/env bash
# cc-code Plugin - 项目场域脚手架
# 用法: bash init.sh [<project_root>]
#       bash init.sh --relocate <相对路径...>   冗余归位（mv 进 backup/superseded/，零删除）
#       bash init.sh --stamp                    盖场域版本戳
#       bash init.sh --codex                    分发 codex 护栏（AGENTS.md + hooks + agents）
# 脚本只做机械动作：建目录 / 快照 / 对不存在的文件复制模板骨架 / 盖版本戳；
# 不改任何已存在的角色文件内容（规范文件 Agent.md / CLAUDE.md / AGENTS.md 除外：先快照再覆盖）。
set -euo pipefail

# 参数解析：首参以 -- 开头即子命令（项目根取 cwd），否则视为项目根
SUBCMD=""
if [[ "${1:-}" == --* ]]; then
  SUBCMD="$1"; shift
  PROJECT_ROOT="$(pwd)"
else
  PROJECT_ROOT="${1:-$(pwd)}"
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TEMPLATES="$PLUGIN_ROOT/templates"
TARGET="$PROJECT_ROOT/.cc-code"
STAMP="$TARGET/.cc-code_version"
PLUGIN_VERSION="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' \
                  "$PLUGIN_ROOT/.claude-plugin/plugin.json" | head -1)"
PLUGIN_VERSION="${PLUGIN_VERSION:-unknown}"

# 规范 9 文件（L0~L4），升级清点的分母；design.md 是 L2 视觉半边（1.11.0 起，唯一写者 uiux）。
# bugs.md 为 debug 链施工便签（0.13.0 起，新建与升级都补建，但不计入「规范位缺失」分母 —— 常态为空，缺了无碍主流程）
# tasks.md 为阶段 / 模块 / 任务清单（1.18.0 起，architect 唯一写者；新建与升级都补建，同样不计入分母 —— 缺了执行器单线程照跑）
CANON="Agent.md status.md prd.md ux.md design.md project.md data.md api.md gates.md"

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; NC='\033[0m'
log()  { echo -e "${GREEN}[cc-code]${NC} $1"; }
warn() { echo -e "${YELLOW}[cc-code]${NC} $1"; }

# ══════════════════════════════════════════════════════════════════════════
# 散落物迁移 —— 判定链「默认不动」
# ══════════════════════════════════════════════════════════════════════════
# 设计反转：旧版「默认搬走 + 排除两个已知文件」会误杀项目基建
#   (setup.py / manage.py / conftest.py / AGENTS.md / build.sh / logo.png ...)
# 新版「默认不动 + 只搬明确是 AI 过程垃圾的」，判定顺序（任一命中即 SKIP）：
#
#   ① 保护白名单              → SKIP
#   ② git 已追踪              → SKIP  ⭐最强判据：人 commit 过 = 不是垃圾
#   ③ 被仓库其他文件引用      → SKIP
#   ↓ 三关全过，才做正向识别
#   ④ 名字像临时物 / 过程报告 → MOVE
#   ⑤ 都不匹配                → SKIP + 记入 needs_review.md 交人工判断
# ══════════════════════════════════════════════════════════════════════════

PROTECTED='^(CLAUDE|README|AGENTS|LICENSE|LICENCE|CONTRIBUTING|SECURITY|CODE_OF_CONDUCT|CHANGELOG|HISTORY|NOTICE|AUTHORS|INSTALL|USAGE|SETUP)\.(md|txt|rst)$|^LICEN[CS]E$|^(setup|manage|conftest|wsgi|asgi|noxfile|fabfile|tasks|__init__|main|app)\.py$|^(Makefile|Dockerfile)$'
TEMP_RE='^(tmp|temp|debug|scratch|draft|wip|check|verify|demo|untitled)[-_.]|[-_.](bak|old|orig|copy)\.|~$'
REPORT_RE='(REPORT|COMPLETED|COMPLETION|HANDOFF|NEXT_STEPS|MVP|FINAL|VERIFICATION|VERIFIED|IMPLEMENTATION|REVIEW|BATCH|DELIVERY|STATUS|SUMMARY|PHASE|PROGRESS|ANALYSIS)'
ALLCAPS_MD='^[A-Z0-9_]+\.md$'
SHOT_RE='(screenshot|screen-shot|screen_shot|snap|capture|Snipaste|CleanShot|图片|截图)'

# ══════════════════════════════════════════════════════════════════════════
# 目录化规格（1.29.0）—— active/global|modules|pages 是唯一形态。
# 旧形态只有四个单文件（prd/ux/api/data），迁移由 scripts/migrate-layout.mjs 机械完成。
# ══════════════════════════════════════════════════════════════════════════
spec_global_dir() {
  if [ -d "$TARGET/active/global" ] || [ -d "$TARGET/active/modules" ] || [ -d "$TARGET/active/pages" ]; then
    printf '%s\n' "$TARGET/active/global"
  else
    printf '%s\n' "$TARGET/active"
  fi
}

# 旧项目里 design/project/tasks/status/gates/bugs 仍在 active 根；迁到 active/global/。
# 只搬不删；目标已存在时原地保留（交给人工判断）。
normalize_global_files() {
  local base g="$TARGET/active/global"
  mkdir -p "$g"
  for base in design.md project.md tasks.md status.md gates.md bugs.md; do
    if [ -f "$TARGET/active/$base" ] && [ ! -f "$g/$base" ]; then
      mv "$TARGET/active/$base" "$g/$base"
      log "已归位 active/$base → active/global/$base"
    fi
  done
}

# 目录化骨架补建：active/Agent.md 留在根，其余九件进 global/。
# 只补不存在的，已存在的角色文件一个字不动。
ensure_global_skeleton() {
  local g="$TARGET/active/global" pair base tpl
  mkdir -p "$g"
  for pair in prd:global-prd api:global-api ux-flow:global-ux-flow \
              design:design project:project tasks:tasks status:status gates:gates bugs:bugs; do
    base="${pair%%:*}"; tpl="${pair#*:}"
    [ -f "$g/$base.md" ] && continue
    [ -f "$TEMPLATES/$tpl.md" ] || continue
    if [ "$base" = "design" ] && ! has_frontend; then
      awk 'BEGIN{done=0}
           /^\| \*\*状态\*\* \|/ && !done { print "| **状态** | 不适用（无前端） |"; done=1; next }
           { print }' "$TEMPLATES/$tpl.md" > "$g/design.md"
      log "  缺失骨架已补建（机械探测无前端，状态标「不适用（无前端）」）：active/global/design.md"
    else
      cp "$TEMPLATES/$tpl.md" "$g/$base.md"
      log "  缺失骨架已补建（空模板，内容由该文件写者填）：active/global/$base.md"
    fi
  done
  if [ ! -f "$TARGET/active/Agent.md" ] && [ -f "$TEMPLATES/Agent.md" ]; then
    cp "$TEMPLATES/Agent.md" "$TARGET/active/Agent.md"
    log "  缺失骨架已补建：active/Agent.md（权限唯一出处，留在 active 根）"
  fi
}

run_spec_index() {
  local out
  if command -v node >/dev/null 2>&1 && [ -f "$SCRIPT_DIR/spec-index.mjs" ]; then
    if out="$(node "$SCRIPT_DIR/spec-index.mjs" "$PROJECT_ROOT" 2>&1)"; then
      log "  $out"
    else
      warn "spec-index 生成失败：$out"
    fi
  else
    warn "缺少 node 或 scripts/spec-index.mjs，跳过 INDEX.md 生成"
  fi
}

# ══════════════════════════════════════════════════════════════════════════
# bugs.md 补建—— 错误工单（检测员唯一写者；plan-debug 登记、check-fix 收口归档，常态为空）。
# 只补建缺失，绝无脑覆盖（里面可能有未修复的 B-n 条目）。
# ══════════════════════════════════════════════════════════════════════════
ensure_bugs() {
  local g; g="$(spec_global_dir)"
  mkdir -p "$g"
  if [ ! -f "$g/bugs.md" ]; then
    [ -f "$TEMPLATES/bugs.md" ] && cp "$TEMPLATES/bugs.md" "$g/bugs.md" && \
      log "已补建 active/global/bugs.md（debug 链施工便签）"
  fi
}

# ══════════════════════════════════════════════════════════════════════════
# tasks.md 补建（1.18.0 新增；1.23.0 起为单一任务表 + 本机文件，不入 git）。
# 只补建缺失，绝无脑覆盖（里面可能已有 architect 写好的真实拆分）。
# 旧表（阶段 / 泳道分层）迁成 1.23.0 单一任务表属理解力活，由 skills/init/SKILL.md 派 architect 完成，脚本不碰已存在的 tasks.md。
# ══════════════════════════════════════════════════════════════════════════
ensure_tasks() {
  local g; g="$(spec_global_dir)"
  mkdir -p "$g"
  if [ ! -f "$g/tasks.md" ]; then
    [ -f "$TEMPLATES/tasks.md" ] && cp "$TEMPLATES/tasks.md" "$g/tasks.md" && \
      log "已补建 active/global/tasks.md（阶段 / 模块 / 任务清单）"
  fi
}

# ══════════════════════════════════════════════════════════════════════════
# 本机文件补建（1.19.0 新增）—— status.md 与 gates.md 不入 git。
# 原因：二者每次执行 / 检测都被整行改写，多人各持一条分支时合并必冲突；各人进度各人知道。
# 新克隆的人没有这两个文件，按模板补建；已存在的绝不覆盖（里面是本机进度）。
# ══════════════════════════════════════════════════════════════════════════
ensure_local_files() {
  local g f
  g="$(spec_global_dir)"
  mkdir -p "$g"
  for f in status.md gates.md; do
    if [ ! -f "$g/$f" ]; then
      [ -f "$TEMPLATES/$f" ] && cp "$TEMPLATES/$f" "$g/$f" && \
        log "已补建 active/global/${f}（本机文件，不入 git）"
    fi
  done
  return 0
}

# ══════════════════════════════════════════════════════════════════════════
# 团队名单补建（1.19.0 新增）—— .cc-code/team.md（入 git）。
# 初始化的执行者（git 邮箱）自动成为唯一维护者；已存在的绝不覆盖。
# 没有这个文件 = 不设防（单人项目不受影响）。仅新建项目（Track B）才建，
# 已有项目升级不擅自建名单，要不要设防由维护者自己决定。
# ══════════════════════════════════════════════════════════════════════════
ensure_team() {
  [ -f "$TARGET/team.md" ] && return 0
  [ -f "$TEMPLATES/team.md" ] || return 0
  local mail
  mail="$(git -C "$PROJECT_ROOT" config user.email 2>/dev/null || true)"
  if [ -z "$mail" ]; then
    warn "未读到 git 邮箱（git config user.email），跳过建 team.md；配好后再跑 init 即可补建"
    return 0
  fi
  sed "s#__MAINTAINER__#${mail}#g" "$TEMPLATES/team.md" > "$TARGET/team.md"
  log "已建 .cc-code/team.md（1.19.0 团队名单；${mail} 为维护者；入 git）"
}

# ══════════════════════════════════════════════════════════════════════════
# 场域档案补建（1.26.0）—— 项目 .cc-code/profile.json（入 git，默认值整份生成）
# + 个人 ~/.cc-code/profile.json（跟人走，骨架；只在机器与口味类键上覆盖项目）
# 已存在的绝不覆盖；升级轨只补缺失文件，不动已有值。
# ══════════════════════════════════════════════════════════════════════════
ensure_profile() {
  local PF="$TARGET/profile.json"
  local HDIR="${CC_CODE_HOME:-${HOME:-}/.cc-code}"
  local HF="$HDIR/profile.json"
  if [ ! -f "$PF" ]; then
    if [ -f "$TEMPLATES/profile.json" ]; then
      cp "$TEMPLATES/profile.json" "$PF"
      log "已建 .cc-code/profile.json（1.26.0 场域档案：默认值整份生成；入 git。个人偏好写 ~/.cc-code/profile.json）"
    else
      warn "找不到 templates/profile.json，跳过建项目档案（各命令按缺省值运行）"
    fi
  fi
  if [ -n "${HOME:-}${CC_CODE_HOME:-}" ] && [ ! -f "$HF" ]; then
    mkdir -p "$(dirname "$HF")"
    printf '%s\n' '{' '  "schemaVersion": 1' '}' > "$HF"
    log "已建 ~/.cc-code/profile.json（个人场域档案骨架：跟人走、所有项目共用、不入仓库）"
  fi
  if command -v node >/dev/null 2>&1 && [ -f "$SCRIPT_DIR/profile-merge.mjs" ]; then
    node "$SCRIPT_DIR/profile-merge.mjs" "$PROJECT_ROOT" >/dev/null 2>&1 \
      || warn "场域档案合并失败；运行 node scripts/profile-merge.mjs 查看原因（缺失时各命令按缺省值运行）"
  fi
}

# ══════════════════════════════════════════════════════════════════════════
# 版本比较（1.19.0 新增，只升不降）—— 按 x.y.z 逐段按数字比，⛔ 不用字符串比
# （字符串比会把 1.9.0 判得大于 1.18.0）。输出 newer / same / older：$1 相对 $2。
# ══════════════════════════════════════════════════════════════════════════
ver_cmp() {
  local a="$1" b="$2" i x y
  local -a A B
  IFS='.' read -r -a A <<< "$a"
  IFS='.' read -r -a B <<< "$b"
  for i in 0 1 2 3; do
    x="${A[$i]:-0}"; y="${B[$i]:-0}"
    x="${x//[^0-9]/}"; y="${y//[^0-9]/}"
    x="${x:-0}"; y="${y:-0}"
    if [ "$((10#$x))" -gt "$((10#$y))" ]; then echo newer; return; fi
    if [ "$((10#$x))" -lt "$((10#$y))" ]; then echo older; return; fi
  done
  echo same
}

# ══════════════════════════════════════════════════════════════════════════
# 设计目录（1.11.0 新增）—— 前端视觉链的落盘锚
#   .cc-code/design/                 方向卡、风格样板板与其截图（uiux 写，入 git）
# 1.21.0 起 .cc-code/test/visual/baseline/ 不再新建（视觉检测层暂停层）；
# 只建目录、绝不动内容；必须入库，忽略口径见 update_gitignore()。
# ══════════════════════════════════════════════════════════════════════════
ensure_design_dirs() {
  local made=0 d
  for d in "$TARGET/design"; do
    [ -d "$d" ] || { mkdir -p "$d"; made=1; }
  done
  [ "$made" -eq 1 ] && \
    log "已建设计目录 .cc-code/design/（入 git）"
  return 0
}

# ══════════════════════════════════════════════════════════════════════════
# 机械前端探测（1.11.0 新增，升级轨与清点用）—— 只读，不改任何文件
#   0 = 有前端；1 = 无前端
#   信号一：package.json 含前端框架 / 编译链依赖
#   信号二：源码里有页面组件文件（.tsx / .jsx / .vue / .svelte / .wxml）
# 无前端 → design.md 只建骨架并标「不适用（无前端）」，⛔ 不派 uiux 做视觉迁移。
# ══════════════════════════════════════════════════════════════════════════
has_frontend() {
  local pj="$PROJECT_ROOT/package.json" hit
  if [ -f "$pj" ] && grep -Eq '"(react|react-dom|vue|nuxt|next|svelte|@angular/core|solid-js|preact|taro|@tarojs/[a-z-]+|uni-app|vite)"' "$pj"; then
    return 0
  fi
  hit="$(find "$PROJECT_ROOT" -maxdepth 3 \
       \( -name node_modules -o -name .git -o -name .cc-code -o -name dist -o -name build -o -name .next \) -prune -o \
       -type f \( -name '*.tsx' -o -name '*.jsx' -o -name '*.vue' -o -name '*.svelte' -o -name '*.wxml' \) \
       -print -quit 2>/dev/null || true)"
  [ -n "$hit" ]
}

# ══════════════════════════════════════════════════════════════════════════
# 旧项目探测（1.20.0）—— 有源码或依赖清单即视为「有代码可接管」。0=有  1=无
# 只在 init 收尾给主控一行指针用，不改任何文件。
# ══════════════════════════════════════════════════════════════════════════
has_code_to_take_over() {
  local f
  for f in package.json go.mod pyproject.toml requirements.txt pom.xml build.gradle Gemfile composer.json Cargo.toml; do
    [ -f "$PROJECT_ROOT/$f" ] && return 0
  done
  [ -d "$PROJECT_ROOT/src" ] || [ -d "$PROJECT_ROOT/app" ] && return 0
  return 1
}

# ══════════════════════════════════════════════════════════════════════════
# 使用手册刷新（每次 init 无条件同步最新版，防旧手册误导新手）
# ══════════════════════════════════════════════════════════════════════════
refresh_handbook() {
  # 手册版本号以插件版本覆盖模板里的版本头，避免手册与场域版本脱节
  if [ -f "$TEMPLATES/cc-code-README.md" ]; then
    sed "s/（cc-code [0-9][0-9.]*）/（cc-code ${PLUGIN_VERSION}）/" \
      "$TEMPLATES/cc-code-README.md" > "$TARGET/README.md"
    log "已刷新 .cc-code/README.md 使用手册（当前版本 ${PLUGIN_VERSION}）"
  fi
  # 设计目录与截图基线目录就位（1.11.0）
  ensure_design_dirs
  # 经验库骨架就位（项目级 references/ + 个人级 ~/.cc-code/lessons/，1.10.0 起由 curator 写）
  ensure_experience_libs
  # backup/retired/ 就位（1.7.0 新增退役原文区）—— active 过期内容的唯一去处，
  # 「搬运不删除」铁律的落点。缺了这个目录，角色会退回「直接删」或「留在 active」。
  if [ ! -d "$TARGET/backup/retired" ]; then
    mkdir -p "$TARGET/backup/retired"
    log "已建 backup/retired/（1.7.0 新增：active 过期内容的退役原文区）"
  fi
}

# ══════════════════════════════════════════════════════════════════════════
# 经验库骨架（1.10.0 新增）—— 项目级 .cc-code/references/ 与个人级 ~/.cc-code/lessons/
# 同一套结构：INDEX.md + archive/ + log/（采纳日志 adoption.md、活跃日日志 active-days.md）。
#   项目库另有 log/processed.md（curator 处理日志）、log/started（curator 开工时间戳，
#   Stop hook 保底比的就是它的修改时间）与 log/reminded（Stop hook 的「已提醒」记号，
#   同一次 gates 改动最多提醒一次）；个人库另有 log/team-pull.md（团队库拉取记录）。
# 只补建缺失，已存在的一律不覆盖、不改。主题文件由 curator 按需新建，脚本不碰。
# 团队库 ~/.cc-code/team/<仓库名>/ 由 curator 克隆，脚本不建。
# 个人目录建失败（只读 HOME 等）只告警，不挡 init。
# ══════════════════════════════════════════════════════════════════════════
ensure_ref_tree() {   # $1=库根目录 $2=project|personal
  local d="$1" kind="$2" f
  mkdir -p "$d/archive" "$d/log" || return 1
  if [ ! -f "$d/INDEX.md" ] && [ -f "$TEMPLATES/references-INDEX.md" ]; then
    cp "$TEMPLATES/references-INDEX.md" "$d/INDEX.md"
  fi
  for f in adoption.md active-days.md; do
    [ -f "$d/log/$f" ] || : > "$d/log/$f"
  done
  if [ "$kind" = project ]; then
    for f in processed.md started reminded; do
      [ -f "$d/log/$f" ] || : > "$d/log/$f"
    done
  else
    [ -f "$d/log/team-pull.md" ] || : > "$d/log/team-pull.md"
  fi
}

ensure_experience_libs() {
  ensure_ref_tree "$TARGET/references" project
  if ! ensure_ref_tree "${HOME}/.cc-code/lessons" personal 2>/dev/null; then
    warn "个人经验库 ~/.cc-code/lessons/ 建立失败（HOME 不可写？），跳过；不影响主流程"
  fi
}

# ══════════════════════════════════════════════════════════════════════════
# 项目 .claude/settings.local.json 权限合并（1.10.0 新增）—— 让 curator 写个人库、拉团队库不弹确认
# 写 settings.local.json 而非 settings.json：条目含本机绝对路径，local 文件只对本机生效、Claude Code 默认不入 git。
# 合并两类条目（幂等：已有的不重复加，其余设置一个字不动、顺序保留）：
#   permissions.additionalDirectories  $HOME/.cc-code（展开后的绝对路径，不依赖 ~ 展开）
#   permissions.allow                  Read/Edit(~/.cc-code/**)          个人库、团队库读写（Edit 覆盖所有写文件工具）
#                                      Edit(/.cc-code/references/**)     项目库（整份重写 INDEX、归档移除一条）
#                                      Bash(printf *)                    curator 末尾追加；>> 目标另按上面的 Edit 规则检查
#                                      Bash(git clone --depth 1 *)       团队库克隆（先 cd 进团队目录再执行）
#                                      Bash(git pull --ff-only)          团队库快进拉取（先 cd 进该库再执行，精确匹配）
# 路径写法依据 Claude Code 权限文档：~/path 表示 home 目录下路径，/path 表示相对项目根；
#   Write(path) 规则永不匹配（只认 Edit / Read）；>> 目标以 ~ 开头或含通配符一律要确认，故 curator 追加必须用绝对路径。
# 合并工具：jq 优先，无 jq 退 python3，都没有则只告警并打印要加的条目（不抢改）。
# 改动前先把原文件快照进 backup/YYYY-MM/settings.local.json.pre-merge（零删除）。
# 现有文件不是合法 JSON 对象 → 不碰，只告警。
# ══════════════════════════════════════════════════════════════════════════
PERM_DIRS_JSON="[\"${HOME}/.cc-code\"]"
PERM_ALLOW_JSON='["Read(~/.cc-code/**)","Edit(~/.cc-code/**)","Edit(/.cc-code/references/**)","Bash(printf *)","Bash(git clone --depth 1 *)","Bash(git pull --ff-only)"]'

merge_settings_json() {   # $1=现有文件 $2=输出文件；0=已写出 1=文件非法 2=无可用工具
  local src="$1" out="$2"
  if command -v jq >/dev/null 2>&1; then
    jq -e 'type == "object"' "$src" >/dev/null 2>&1 || return 1
    jq --argjson dirs "$PERM_DIRS_JSON" --argjson allow "$PERM_ALLOW_JSON" '
      .permissions = (.permissions // {})
      | .permissions.additionalDirectories =
          ((.permissions.additionalDirectories // []) as $a | $a + ($dirs - $a))
      | .permissions.allow =
          ((.permissions.allow // []) as $a | $a + ($allow - $a))' "$src" > "$out" || return 1
  elif command -v python3 >/dev/null 2>&1; then
    python3 -I - "$src" "$out" "$PERM_DIRS_JSON" "$PERM_ALLOW_JSON" <<'PYMERGE' || return 1
import json, sys
src, out, dirs, allow = sys.argv[1], sys.argv[2], json.loads(sys.argv[3]), json.loads(sys.argv[4])
with open(src, encoding="utf-8") as f:
    d = json.load(f)
if not isinstance(d, dict):
    sys.exit(1)
perm = d.setdefault("permissions", {})
for key, want in (("additionalDirectories", dirs), ("allow", allow)):
    cur = perm.setdefault(key, [])
    cur.extend(x for x in want if x not in cur)
with open(out, "w", encoding="utf-8") as f:
    json.dump(d, f, ensure_ascii=False, indent=2)
    f.write("\n")
PYMERGE
  else
    return 2
  fi
}

ensure_experience_perms() {
  local dir="$PROJECT_ROOT/.claude" file tmp rc YMN snap
  file="$dir/settings.local.json"
  YMN="$(date +%Y-%m)"
  mkdir -p "$dir"
  if [ ! -f "$file" ]; then
    cat > "$file" <<JSONEOF
{
  "permissions": {
    "additionalDirectories": [
      "${HOME}/.cc-code"
    ],
    "allow": [
      "Read(~/.cc-code/**)",
      "Edit(~/.cc-code/**)",
      "Edit(/.cc-code/references/**)",
      "Bash(printf *)",
      "Bash(git clone --depth 1 *)",
      "Bash(git pull --ff-only)"
    ]
  }
}
JSONEOF
    log "已建 .claude/settings.local.json（经验库读写与团队库拉取权限，curator 静默工作用）"
    return 0
  fi
  tmp="$(mktemp "${TMPDIR:-/tmp}/cc-code-settings.XXXXXX")"
  rc=0
  merge_settings_json "$file" "$tmp" 2>/dev/null || rc=$?
  if [ "$rc" -eq 0 ] && [ -s "$tmp" ]; then
    if ! cmp -s "$file" "$tmp"; then
      mkdir -p "$TARGET/backup/$YMN"
      snap="$TARGET/backup/$YMN/settings.local.json.pre-merge"
      [ -e "$snap" ] && snap="$snap.$(date +%H%M%S)"
      cp "$file" "$snap"
      cp "$tmp" "$file"
      log "已合并经验库权限进 .claude/settings.local.json（原文件快照 → ${snap#"$PROJECT_ROOT"/.cc-code/}）"
    fi
  elif [ "$rc" -eq 2 ]; then
    warn "无 jq 也无 python3，未改 .claude/settings.local.json。请手动加入："
    warn "  permissions.additionalDirectories: $PERM_DIRS_JSON"
    warn "  permissions.allow: $PERM_ALLOW_JSON"
  else
    warn ".claude/settings.local.json 不是合法 JSON 对象，未改动；修好后重跑 init 即可补权限"
  fi
}

IS_GIT_REPO=0
if git -C "$PROJECT_ROOT" rev-parse --git-dir >/dev/null 2>&1; then IS_GIT_REPO=1; fi

is_git_tracked() {
  [ "$IS_GIT_REPO" -eq 1 ] || return 1
  git -C "$PROJECT_ROOT" ls-files --error-unmatch "$1" >/dev/null 2>&1
}

# 被 package.json / CI / Dockerfile / 源码引用过 = 项目基建，绝不能搬
is_referenced() {
  local base="$1"
  grep -rlF "$base" "$PROJECT_ROOT" \
    --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=.cc-code \
    --exclude-dir=dist --exclude-dir=build --exclude-dir=.next \
    --exclude-dir=venv --exclude-dir=.venv --exclude-dir=__pycache__ \
    --include='package.json' --include='*.json' --include='*.yml' --include='*.yaml' \
    --include='*.toml' --include='*.cfg' --include='*.ini' --include='*.mk' \
    --include='Dockerfile*' --include='Makefile' --include='*.sh' --include='*.py' \
    --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' \
    --exclude="$base" >/dev/null 2>&1
}

# 输出: SKIP | REPORTS | DOCS | IMAGES | SCRIPTS | REVIEW
decide() {
  local base="$1" ext="$2" temp=0
  if [[ "$base" =~ $PROTECTED ]]; then echo SKIP; return; fi
  if is_git_tracked "$base";     then echo SKIP; return; fi
  if is_referenced  "$base";     then echo SKIP; return; fi

  if [[ "$base" =~ $TEMP_RE ]]; then temp=1; fi

  case "$ext" in
    md)
      if [[ "$base" =~ $REPORT_RE ]];  then echo REPORTS; return; fi
      if [[ "$base" =~ $ALLCAPS_MD ]]; then echo REPORTS; return; fi
      if [ "$temp" -eq 1 ];            then echo DOCS;    return; fi
      ;;
    png|jpg|jpeg|gif|webp)
      if [[ "$base" =~ $SHOT_RE ]]; then echo IMAGES; return; fi
      if [ "$temp" -eq 1 ];         then echo IMAGES; return; fi
      ;;
    sh|py)
      if [ "$temp" -eq 1 ];              then echo SCRIPTS; return; fi
      if [[ "$base" =~ $REPORT_RE ]];    then echo SCRIPTS; return; fi
      ;;
  esac
  echo REVIEW
}

migrate_scattered() {
  local YM DOCS IMAGES SCRIPTS_DIR REPORTS MANIFEST REVIEW_FILE
  YM="$(date +%Y-%m)"
  DOCS="$TARGET/docs"
  IMAGES="$TARGET/images"
  SCRIPTS_DIR="$TARGET/scripts"
  REPORTS="$TARGET/backup/$YM/reports"
  MANIFEST="$TARGET/backup/$YM/migration_manifest.md"
  REVIEW_FILE="$TARGET/backup/$YM/needs_review.md"
  mkdir -p "$DOCS" "$IMAGES" "$SCRIPTS_DIR" "$REPORTS"

  local moved=0 kept=0 review=0
  local manifest_rows="" review_rows=""

  shopt -s nullglob
  for f in "$PROJECT_ROOT"/*.md "$PROJECT_ROOT"/*.png "$PROJECT_ROOT"/*.jpg \
           "$PROJECT_ROOT"/*.jpeg "$PROJECT_ROOT"/*.gif "$PROJECT_ROOT"/*.webp \
           "$PROJECT_ROOT"/*.sh "$PROJECT_ROOT"/*.py; do
    [ -f "$f" ] || continue
    local base ext verdict dest rel
    base="$(basename "$f")"
    ext="${base##*.}"
    verdict="$(decide "$base" "$ext")"
    case "$verdict" in
      REPORTS) dest="$REPORTS/$base";     rel=".cc-code/backup/$YM/reports/$base" ;;
      DOCS)    dest="$DOCS/$base";        rel=".cc-code/docs/$base" ;;
      IMAGES)  dest="$IMAGES/$base";      rel=".cc-code/images/$base" ;;
      SCRIPTS) dest="$SCRIPTS_DIR/$base"; rel=".cc-code/scripts/$base" ;;
      REVIEW)
        review=$((review + 1))
        review_rows+="| \`$base\` | 未匹配任何迁移规则 | **原地保留**，请人工判断 |"$'\n'
        continue ;;
      *)
        kept=$((kept + 1)); continue ;;
    esac
    mv "$f" "$dest"
    moved=$((moved + 1))
    manifest_rows+="| $base | $rel | $verdict |"$'\n'
  done
  shopt -u nullglob

  if [ "$moved" -gt 0 ]; then
    {
      echo "# 散落物迁移清单 ($(date +%Y-%m-%d))"
      echo ""
      echo "> 由 init.sh 自动生成。AI 分拆 legacy 时若引用了下列旧文件名，须改写为新路径。"
      echo ""
      echo "| 原文件 | 新路径 | 判定 |"
      echo "| --- | --- | --- |"
      printf '%s' "$manifest_rows"
    } > "$MANIFEST"
  fi

  if [ "$review" -gt 0 ]; then
    {
      echo "# 待人工判断清单 ($(date +%Y-%m-%d))"
      echo ""
      echo "> 这些文件未被任何迁移规则匹配，**已原地保留未动**。"
      echo "> cc-code 的判定链默认不动文件 —— 宁可漏搬，绝不误杀。"
      echo ""
      echo "| 文件 | 原因 | 处置 |"
      echo "| --- | --- | --- |"
      printf '%s' "$review_rows"
    } > "$REVIEW_FILE"
  fi

  log "迁移结果：搬走 $moved 个 / 保护 $kept 个 / 待人工判断 $review 个"
  if [ "$moved" -gt 0 ];  then log "  → 清单 backup/$YM/migration_manifest.md"; fi
  if [ "$review" -gt 0 ]; then warn "  → $review 个文件未匹配规则已原地保留，见 backup/$YM/needs_review.md"; fi
}

# ══════════════════════════════════════════════════════════════════════════
# .gitignore 联动：冷归档不入库
# ══════════════════════════════════════════════════════════════════════════
update_gitignore() {
  local GI="$PROJECT_ROOT/.gitignore"
  touch "$GI"
  # 1.10.0：本机专属文件不入库（权限含本机绝对路径；两个时间戳每次结算都变，只给本机 hook 用）
  if ! grep -qF '.claude/settings.local.json' "$GI"; then
    {
      echo ""
      echo "# cc-code 本机专属（权限含本机路径 / hook 用时间戳），不入库"
      echo ".claude/settings.local.json"
      echo ".cc-code/references/log/started"
      echo ".cc-code/references/log/reminded"
    } >> "$GI"
    log "已追加本机专属文件到 .gitignore"
  fi
  # 1.25.0：运行时产物（规格写入备份、会话临时文件）不入库
  if ! grep -qF '.cc-code/.runtime/' "$GI"; then
    {
      echo ""
      echo "# cc-code 运行时产物（规格写入备份、会话临时文件），不入库"
      echo ".cc-code/.runtime/"
    } >> "$GI"
    log "已追加 .cc-code/.runtime/ 到 .gitignore"
  fi
  if ! grep -qF '.cc-code/backup/' "$GI"; then
    {
      echo ""
      echo "# cc-code 冷归档（过程报告 / 历史快照）不入库"
      echo ".cc-code/backup/"
      echo ""
      echo "# ⛔ 注意：.cc-code/test/ 是测试代码（源码，必须入库），绝不可 ignore"
      echo "#    被 ignore → codegraph 不索引 → affected 精准回归永久失效"
    } >> "$GI"
    log "已追加 .cc-code/backup/ 到 .gitignore"
  fi
  # 1.11.0：只忽略临时产物子目录；设计目录与视觉基线必须入库。
  # ⛔ 不许用 *.png / screenshots/ 这类全局通配 ignore 截图 —— 基线会一起消失。
  if ! grep -qF '.cc-code/docs/check/artifacts/' "$GI"; then
    {
      echo ""
      echo "# cc-code 临时产物（只忽略临时子目录，⛔ 不许用 *.png / screenshots/ 全局通配）"
      echo ".cc-code/docs/check/artifacts/"
      echo "coverage/"
      echo "test-results/"
      echo ""
      echo "# ⛔ 必须入库：.cc-code/design/（方向卡、风格样板板与截图）"
      echo "# ⛔ 必须入库：.cc-code/design/（方向卡、风格样板板与截图）"
      echo "#    .cc-code/test/visual/ 为暂停层（1.21.0 起不再新建）；⛔ 不许用 *.png / screenshots/ 全局通配忽略截图"
    } >> "$GI"
    log "已追加临时产物忽略规则（设计目录入库）"
  fi
  # 1.19.0：codegraph 索引库是本机生成物（init 后台建），不入库；否则每个队友第一次 plan 都会被「工作区有未提交改动」拦住
  if ! grep -qE '^/?\.codegraph/?$' "$GI"; then
    {
      echo ""
      echo "# cc-code 可选增强 codegraph 的本机索引库，不入库"
      echo ".codegraph/"
    } >> "$GI"
    log "已追加 .codegraph/ 到 .gitignore（本机索引库不入库）"
  fi
  # 1.19.0：status.md / gates.md 是本机进度（每次执行 / 检测都整行改写），多人各持分支时合并必冲突 → 不入库。
  # 1.23.0：tasks.md（单一任务表，各人进度各不冲突）与 bugs.md（工单便签）同为本机文件，一并追加。
  # 已被 git 跟踪的旧项目：只从索引摘掉（git rm --cached），文件本身一个字不动；摘除结果留给下一次提交带走。
  if ! grep -qF '.cc-code/active/status.md' "$GI"; then
    {
      echo ""
      echo "# cc-code 本机进度（每人各自的坐标与检测明细），不入库，避免多人合并冲突"
      echo ".cc-code/active/status.md"
      echo ".cc-code/active/gates.md"
      echo ".cc-code/active/tasks.md"
      echo ".cc-code/active/bugs.md"
    } >> "$GI"
    log "已追加 status.md / gates.md / tasks.md / bugs.md 到 .gitignore（本机文件）"
  fi
  # 老项目的 .gitignore 已写过上面段落（守卫不重跑），这里按行幂等补齐 1.23.0 新增的两个本机文件
  if ! grep -qF '.cc-code/active/tasks.md' "$GI" || ! grep -qF '.cc-code/active/bugs.md' "$GI"; then
    {
      echo ""
      echo "# cc-code 本机任务与工单（1.23.0 起为各人本机文件，不入库，避免多人合并冲突）"
      grep -qF '.cc-code/active/tasks.md' "$GI" || echo ".cc-code/active/tasks.md"
      grep -qF '.cc-code/active/bugs.md' "$GI" || echo ".cc-code/active/bugs.md"
    } >> "$GI"
    log "已追加 tasks.md / bugs.md 到 .gitignore（1.23.0 起为本机文件）"
  fi
  # 1.29.0：目录化后本机文件在 active/global/ 下，按新路径再补齐一份（老路径保留，兼容未迁移项目）
  if ! grep -qF '.cc-code/active/global/status.md' "$GI"; then
    {
      echo ""
      echo "# cc-code 目录化规格的本机文件（不入库，避免多人合并冲突）"
      echo ".cc-code/active/global/status.md"
      echo ".cc-code/active/global/gates.md"
      echo ".cc-code/active/global/tasks.md"
      echo ".cc-code/active/global/bugs.md"
    } >> "$GI"
    log "已追加 active/global/{status,gates,tasks,bugs}.md 到 .gitignore（本机文件）"
  fi
  if git -C "$PROJECT_ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    local f
    for f in active/status.md active/gates.md active/tasks.md active/bugs.md \
             active/global/status.md active/global/gates.md active/global/tasks.md active/global/bugs.md; do
      if git -C "$PROJECT_ROOT" ls-files --error-unmatch ".cc-code/$f" >/dev/null 2>&1; then
        git -C "$PROJECT_ROOT" rm --cached -q ".cc-code/$f" 2>/dev/null && \
          log "已把 $f 从 git 索引摘除（文件保留在本机；下一次提交会带走这次摘除）"
      fi
    done
  fi
}

# ══════════════════════════════════════════════════════════════════════════
# codegraph 静默装载 —— cc-code 的可选增强（0.10.0 新增）
# ══════════════════════════════════════════════════════════════════════════
# 设计原则（静默五铁则）：
#   ① 零新增用户命令   —— 人永不需要敲 codegraph 任何子命令
#   ② 零阻塞           —— 建索引后台跑，绝不卡住 init
#   ③ 零噪音           —— 已就绪时一个字都不打印
#   ④ 只在异常说一行   —— 未装 / 库损坏 / 建议重建才提示
#   ⑤ 永不自动全量重建 —— index 可能耗时数分钟，只提示不执行
#
# ⛔ 本函数只探测、只建索引，绝不执行 npm i -g（全局安装是高风险操作，
#    且脚本无法交互）。CLI 缺失时输出探测结果，由主控在 /cc-code:init
#    对话内用 AskUserQuestion 弹选择框，介绍收益后由人决定装不装。
# ⛔ 任何分支都 return 0 —— init 永不因 codegraph 挂掉。
# ══════════════════════════════════════════════════════════════════════════
ensure_codegraph() {
  local CG_DIR="$PROJECT_ROOT/.codegraph"

  # ① CLI 探测 —— 未装则输出信号供 AI 接手（一次性告知，非持续负担）
  if ! command -v codegraph >/dev/null 2>&1; then
    warn "CODEGRAPH_MISSING —— codegraph 未安装（cc-code 可选增强，装了得 4 项能力）"
    warn "  → AI 须按 /cc-code:init「codegraph 装载引导」弹选择框介绍收益，由人决定"
    return 0
  fi

  # ② 索引库探测 —— 存在即校验，⛔ 永不因「怕不新」而重建
  if [ -d "$CG_DIR" ]; then
    if codegraph status "$PROJECT_ROOT" --json 2>/dev/null | grep -q '"initialized":true'; then
      return 0   # ③ 零噪音：健康就闭嘴
    fi
    warn "codegraph 索引存在但未就绪（可能损坏）。建议人工核查：codegraph status"
    return 0
  fi

  # ③ 后台建索引 —— 大仓全量解析可能数分钟，绝不同步等待
  mkdir -p "$TARGET/backup"
  local CG_LOG="$TARGET/backup/codegraph-init.log"
  if nohup codegraph init "$PROJECT_ROOT" >"$CG_LOG" 2>&1 & then
    log "codegraph 代码索引已在后台建立（日志 .cc-code/backup/codegraph-init.log）"
  else
    warn "codegraph 索引建立失败，增量半径 / 冗余检测 / 精准回归降级（不影响主流程）"
  fi
  return 0
}

# ══════════════════════════════════════════════════════════════════════════
# 版本戳 —— 场域形态的版本坐标，决定是否需要升级迁移
# ══════════════════════════════════════════════════════════════════════════
stamp_version() {
  printf '%s\n' "$PLUGIN_VERSION" > "$STAMP"
  log "场域版本戳 → $PLUGIN_VERSION"
}

read_stamp() {
  [ -f "$STAMP" ] && head -1 "$STAMP" | tr -d '[:space:]' || echo ""
}

# ══════════════════════════════════════════════════════════════════════════
# 升级 D1 —— 归档快照（只读后悔药）
# ⛔ 全程零 rm：只 cp，原位一个字不动，active/ 全程可用
# ══════════════════════════════════════════════════════════════════════════
archive_legacy() {
  local YM OLD SNAP
  YM="$(date +%Y-%m)"
  OLD="${1:-unstamped}"
  SNAP="$TARGET/backup/$YM/pre-upgrade-$OLD"

  if [ -d "$SNAP" ]; then
    SNAP="$SNAP-$(date +%H%M%S)"
  fi
  mkdir -p "$SNAP"
  SNAP_DIR="$SNAP"   # 供 refresh_spec_files 复用同一个快照目录

  # active/ 全量 + .cc-code 根层散落 md（规范外冗余的主要藏身处）
  [ -d "$TARGET/active" ] && cp -R "$TARGET/active" "$SNAP/active"
  shopt -s nullglob
  for f in "$TARGET"/*.md; do cp "$f" "$SNAP/"; done
  shopt -u nullglob

  log "D1 归档快照 → backup/$YM/$(basename "$SNAP")/（原位未动）"
}

# ══════════════════════════════════════════════════════════════════════════
# 升级 D1.5 —— 规范文件机械覆盖（1.9.3 新增）
# Agent.md / 根目录 CLAUDE.md / AGENTS.md 是插件规范文件，唯一写者 = 本脚本：
#   旧版先 cp 进 D1 快照目录的 spec/，再 cp 插件模板新版覆盖；内容已一致则不动。
# 项目不自定义 Agent.md 权限（项目差异一律写 project.md，由 architect 落盘）。
# ⛔ 只覆盖这三个规范文件；任何角色文件（prd/ux/design/project/data/api/gates/bugs/status）绝不碰。
# ⛔ 零 rm：只 cp 快照 + cp 覆盖。
# ══════════════════════════════════════════════════════════════════════════
overwrite_spec() {   # $1=现有文件 $2=插件模板 $3=快照内文件名
  local cur="$1" tpl="$2" name="$3"
  [ -f "$tpl" ] || return 0
  if [ -f "$cur" ] && cmp -s "$cur" "$tpl"; then return 0; fi
  if [ -f "$cur" ]; then
    mkdir -p "$SNAP_DIR/spec"
    cp "$cur" "$SNAP_DIR/spec/$name"
  fi
  cp "$tpl" "$cur"
  log "  规范文件已覆盖为插件新版：${name}（旧版快照 → backup/$(date +%Y-%m)/$(basename "$SNAP_DIR")/spec/${name}）"
}

inject_constitution() {   # $1=目标 CLAUDE.md；宪法唯一源 = 插件根 CLAUDE.md，失败即硬停
  local dst="$1" src="$PLUGIN_ROOT/CLAUDE.md"
  [ -f "$src" ] || { err "宪法源缺失：$src"; exit 1; }
  [ -f "$dst" ] || return 0
  grep -qF 'CONSTITUTION:BEGIN' "$dst" || return 0
  if command -v node >/dev/null 2>&1 && [ -f "$SCRIPT_DIR/inject-constitution.mjs" ]; then
    node "$SCRIPT_DIR/inject-constitution.mjs" "$src" "$dst" \
      || { err "宪法注入失败：$dst"; exit 1; }
  else
    err "宪法注入需要 node 与 scripts/inject-constitution.mjs"
    exit 1
  fi
}

refresh_spec_files() {
  local agents="$PROJECT_ROOT/AGENTS.md"  overwrite_spec "$TARGET/active/Agent.md" "$TEMPLATES/Agent.md"  "Agent.md"
  overwrite_spec "$PROJECT_ROOT/CLAUDE.md" "$TEMPLATES/CLAUDE.md" "CLAUDE.md"
  inject_constitution "$PROJECT_ROOT/CLAUDE.md"
  # AGENTS.md：软链 → 指向 CLAUDE.md 即可；cc-code 旧版实体副本 → 快照后换成软链；
  # 其它来源的 AGENTS.md 属项目自己的文件，原地不动
  if [ -L "$agents" ]; then
    [ "$(readlink "$agents")" = "CLAUDE.md" ] || ln -sfn CLAUDE.md "$agents"
  elif [ -f "$agents" ]; then
    if head -1 "$agents" | grep -qF "cc-code 工作流入口"; then
      mkdir -p "$SNAP_DIR/spec"
      cp "$agents" "$SNAP_DIR/spec/AGENTS.md"
      ln -sfn CLAUDE.md "$agents"
      log "  规范文件已换成软链：AGENTS.md → CLAUDE.md（旧版快照 → spec/AGENTS.md）"
    else
      warn "  AGENTS.md 不是 cc-code 生成的，原地保留（不覆盖）"
    fi
  fi
}

# ══════════════════════════════════════════════════════════════════════════
# 升级 D2.5 —— 缺失骨架补建（只补不存在的，已存在的角色文件一个字不动）
# ══════════════════════════════════════════════════════════════════════════
fill_missing_skeleton() {
  local base
  for base in status.md prd.md ux.md design.md project.md data.md api.md gates.md; do
    if [ ! -f "$TARGET/active/$base" ] && [ -f "$TEMPLATES/$base" ]; then
      if [ "$base" = design.md ] && ! has_frontend; then
        # 机械探测无前端：只建骨架并把状态行标成「不适用（无前端）」，⛔ 不派 uiux
        awk 'BEGIN{done=0}
             /^\| \*\*状态\*\* \|/ && !done { print "| **状态** | 不适用（无前端） |"; done=1; next }
             { print }' "$TEMPLATES/design.md" > "$TARGET/active/design.md"
        log "  缺失骨架已补建（机械探测无前端，状态标「不适用（无前端）」）：active/design.md"
      else
        cp "$TEMPLATES/$base" "$TARGET/active/$base"
        log "  缺失骨架已补建（空模板，内容由该文件写者填）：active/$base"
      fi
    fi
  done
}

# ══════════════════════════════════════════════════════════════════════════
# 升级 D2 —— 清点（四类差异，落 upgrade_audit.md 交各文件写者 agent 迁移）
# ══════════════════════════════════════════════════════════════════════════
audit_layout() {
  local YM AUDIT rows_missing rows_stray rows_extra rows_ok rows_front f base
  YM="$(date +%Y-%m)"
  AUDIT="$TARGET/backup/$YM/upgrade_audit.md"
  rows_missing=""; rows_stray=""; rows_extra=""; rows_ok=""; rows_front=""
  local _old; _old="$(read_stamp)"

  # ① 规范位在否
  for base in $CANON; do
    if [ -f "$TARGET/active/$base" ]; then
      rows_ok+="| \`active/$base\` | 规范位就位 | 校验内容是否缺规范段落 |"$'\n'
    else
      rows_missing+="| \`active/$base\` | **规范位缺失** | 找同层等价物迁入，无则用模板骨架 |"$'\n'
    fi
  done

  # ② .cc-code 根层散落 md = 位置偏离
  shopt -s nullglob
  for f in "$TARGET"/*.md; do
    base="$(basename "$f")"
    if printf ' %s ' $CANON | grep -qF " $base "; then
      rows_stray+="| \`$base\` | **位置偏离**（应在 active/） | 迁入 \`active/$base\` |"$'\n'
    else
      rows_extra+="| \`$base\` | **规范外** | 按层判据归并，兜底 project.md |"$'\n'
    fi
  done

  # ③ active/ 里的规范外文件 = 拆分偏离或已废除
  for f in "$TARGET"/active/*.md; do
    base="$(basename "$f")"
    printf ' %s ' $CANON | grep -qF " $base " && continue
    rows_extra+="| \`active/$base\` | **规范外**（拆分偏离 / 已废除） | 按层判据归并到规范文件 |"$'\n'
  done
  shopt -u nullglob

  # ④ references 目录就位检查（0.8.0 新增经验资料库）→ 统一走 refresh_handbook
  refresh_handbook

  # ⑤ 前端与视觉机械探测（1.11.0）—— 只报，不迁；迁移是 uiux 的理解力活
  #   ① 旧设计系统段：老 ux.md 把色值 / 字体 / 圆角 / 阴影塞在 ux.md 里，需迁 design.md
  if [ -f "$TARGET/active/ux.md" ] && has_frontend && \
     grep -qE '^#{2,4}[^#].*(设计系统|视觉规格|样式规范|色彩|字体|圆角|阴影)' "$TARGET/active/ux.md"; then
    rows_front+="| \`active/ux.md\` | **旧设计系统段**（色值 / 字体 / 圆角 / 阴影） | 由 uiux 原文整段迁入 \`active/design.md\` 对应小节，再从 ux.md 移除 |"$'\n'
  fi
  #   ② 旧 pen 项目：design.pen 存在 → 主链已退役，原地保留、不读不写不转换
  if [ -e "$PROJECT_ROOT/design.pen" ]; then
    rows_front+="| \`design.pen\`（根目录） | **遗留 design.pen**（pen 主链 1.11.0 起退役） | 原地保留：⛔ 不读不写不转换；视觉事实源改为 \`active/design.md\`（uiux 补） |"$'\n'
  fi
  #   ③ 无前端：只建骨架并标「不适用（无前端）」，不派 uiux
  if ! has_frontend; then
    rows_front+="| \`active/design.md\` | **机械探测：无前端** | 只建骨架并标「不适用（无前端）」，⛔ 不派 uiux 做视觉迁移 |"$'\n'
  fi

  {
    echo "# 升级清点报告 ($(date +%Y-%m-%d))"
    echo ""
    echo "> 由 init.sh 自动生成（机械清点）。**内容迁移是理解力活，由各文件的写者 agent 按 /cc-code:init 第 2C 步执行（主控只派不写）。**"
    echo "> ⛔ 本次升级全程零删除：迁移校验通过后，旧物 \`mv\` 进 \`backup/$YM/superseded/\`。"
    echo ""
    echo "旧形态：\`${_old:-无版本戳}\`  →  目标：\`$PLUGIN_VERSION\`"
    echo ""
    echo "## ① 规范位缺失"; echo ""
    echo "| 规范文件 | 判定 | 处置 |"; echo "| --- | --- | --- |"
    [ -n "$rows_missing" ] && printf '%s' "$rows_missing" || echo "| — | 无 | — |"
    echo ""
    echo "## ② 位置偏离"; echo ""
    echo "| 文件 | 判定 | 处置 |"; echo "| --- | --- | --- |"
    [ -n "$rows_stray" ] && printf '%s' "$rows_stray" || echo "| — | 无 | — |"
    echo ""
    echo "## ③ 规范外多余（含拆分偏离 / 已废除）"; echo ""
    echo "| 文件 | 判定 | 处置 |"; echo "| --- | --- | --- |"
    [ -n "$rows_extra" ] && printf '%s' "$rows_extra" || echo "| — | 无 | — |"
    echo ""
    echo "## ④ 规范位已就位（仍需 AI 校验缺失段落）"; echo ""
    echo "| 文件 | 判定 | 处置 |"; echo "| --- | --- | --- |"
    [ -n "$rows_ok" ] && printf '%s' "$rows_ok" || echo "| — | 无 | — |"
    echo ""
    echo "## ⑤ 前端与视觉探测（机械，只报不迁）"; echo ""
    echo "| 文件 | 判定 | 处置 |"; echo "| --- | --- | --- |"
    [ -n "$rows_front" ] && printf '%s' "$rows_front" || echo "| — | 无 | — |"
  } > "$AUDIT"

  log "D2 清点完成 → backup/$YM/upgrade_audit.md"
}

# ══════════════════════════════════════════════════════════════════════════
# 升级 D5 —— 冗余归位（AI 校验门通过后才调用）
# ⛔ 零 rm：mv 进 backup/YYYY-MM/superseded/，原位清空但内容永存
# 用法: relocate_superseded <相对 .cc-code 的路径> [更多...]
# ══════════════════════════════════════════════════════════════════════════
relocate_superseded() {
  local YM SUP rel src dest moved=0
  YM="$(date +%Y-%m)"
  SUP="$TARGET/backup/$YM/superseded"
  mkdir -p "$SUP"

  for rel in "$@"; do
    src="$TARGET/$rel"
    [ -e "$src" ] || { warn "  跳过（不存在）：$rel"; continue; }
    # 规范 9 文件本体绝不归位
    if printf ' %s ' $CANON | grep -qF " $(basename "$rel") " && [ "${rel#active/}" != "$rel" ]; then
      warn "  ⛔ 拒绝：$rel 是规范位文件，绝不归位"; continue
    fi
    dest="$SUP/$(echo "$rel" | tr '/' '_')"
    [ -e "$dest" ] && dest="$dest.$(date +%H%M%S)"
    mv "$src" "$dest"
    moved=$((moved + 1))
    log "  归位 $rel → backup/$YM/superseded/$(basename "$dest")"
  done
  log "D5 冗余归位完成：$moved 个（零删除，内容全在 backup）"
}

# ══════════════════════════════════════════════════════════════════════════
# 主流程
# ══════════════════════════════════════════════════════════════════════════

# ══════════════════════════════════════════════════════════════════════════
# 子命令入口（供 AI 在升级 D6 / D7 阶段调用）
#   bash init.sh --relocate <相对路径...>   冗余归位（mv 进 superseded/，零删除）
#   bash init.sh --stamp                    盖场域版本戳
#   bash init.sh --codex                    分发 codex 护栏: AGENTS.md 软链 + hooks(可选写盘护栏 plan-lock) + agents(角色沙箱)
# ══════════════════════════════════════════════════════════════════════════
case "$SUBCMD" in
  --codex)
    # ⭐codex 适配（1.1.0）: codex 插件不分发 custom agents/hooks → 由 init 落盘到用户项目 .codex/
    [ -f "$PROJECT_ROOT/CLAUDE.md" ] || { warn "项目根无 CLAUDE.md —— 先跑 /cc-code:init 再 --codex"; exit 1; }
    CODEX_DIR="$PROJECT_ROOT/.codex"
    mkdir -p "$CODEX_DIR/hooks" "$CODEX_DIR/agents"
    # ① AGENTS.md 软链 → CLAUDE.md（零副本, codex 与 claude 共读同一宪法）
    ln -sfn CLAUDE.md "$PROJECT_ROOT/AGENTS.md"
    # ② 可选写盘护栏: PreToolUse 拦 Edit/Write/apply_patch（仅当手动 touch 了 plan-lock；1.25.0 起 plan 命令不再自动开启）
    sed "s|__PROJECT_ROOT__|$PROJECT_ROOT|g" \
      "$PLUGIN_ROOT/assets/codex/hooks/hooks.json" > "$CODEX_DIR/hooks.json"
    cp "$PLUGIN_ROOT/assets/codex/hooks/gate.sh" "$CODEX_DIR/hooks/gate.sh"
    chmod +x "$CODEX_DIR/hooks/gate.sh"
    # ③ 角色沙箱: 6 个 custom agent（生成物, 唯一源 agents/*.md）
    #    先清旧: 目标里带 AUTO-GENERATED 头、但插件源已不存在的 toml（如 1.8.0 删掉的旧综合规划角色）
    #    ⛔ 零 rm —— mv 进 backup/YYYY-MM/superseded/（无 .cc-code 时退到 .codex/agents.stale/）
    STALE_DIR="$TARGET/backup/$(date +%Y-%m)/superseded"
    [ -d "$TARGET" ] || STALE_DIR="$CODEX_DIR/agents.stale"
    for old in "$CODEX_DIR"/agents/*.toml; do
      [ -f "$old" ] || continue
      head -n1 "$old" | grep -q "AUTO-GENERATED by scripts/sync-codex.sh" || continue
      [ -f "$PLUGIN_ROOT/assets/codex/agents/$(basename "$old")" ] && continue
      mkdir -p "$STALE_DIR"
      mv "$old" "$STALE_DIR/codex-agent-$(basename "$old")"
      log "  已清旧角色 $(basename "$old") → ${STALE_DIR#"$PROJECT_ROOT"/}/"
    done
    cp "$PLUGIN_ROOT"/assets/codex/agents/*.toml "$CODEX_DIR/agents/"
    log "已分发 codex 护栏:"
    log "  AGENTS.md → CLAUDE.md 软链（宪法双端同源）"
    log "  .codex/hooks.json + hooks/gate.sh（可选写盘护栏，手动开启）"
    log "  .codex/agents/*.toml（pm/architect/dev/checker/uiux/curator 角色沙箱）"
    log "  命令闸门 skills/*/agents/openai.yaml（16 个命令，含新命令 agent-uiux）随插件分发，本命令只落角色沙箱与 hooks"
    warn "codex 首次运行会对 gate.sh 要求信任审查 —— /hooks 里 trust 一次即生效。"
    warn "写盘护栏（可选，需要时才用）: touch .cc-code/.runtime/plan-lock 开启，rm 关闭；1.25.0 起 plan 命令不再自动开启它。"
    exit 0 ;;
  --relocate)
    [ -d "$TARGET" ] || { warn "无 .cc-code/，无处归位"; exit 1; }
    [ "$#" -gt 0 ]   || { warn "用法: init.sh --relocate <相对路径...>"; exit 1; }
    relocate_superseded "$@"
    exit 0 ;;
  --stamp)
    [ -d "$TARGET" ] || { warn "无 .cc-code/，无处盖戳"; exit 1; }
    stamp_version
    exit 0 ;;
esac

# ══════════════════════════════════════════════════════════════════════════
# 形态闸门（1.29.0）—— 按目录形态判，不只看版本号
#   有 active/modules/                       → Track C 已最新：只搬散落物、补本机文件、跑 spec-index
#   只有 active/{prd,ux,api,data}.md 单文件  → Track D-单文件：migrate-layout 迁移后跑 spec-index
#   其余（含无 active/）                     → Track A 新建/补建目录化骨架
#   版本戳比插件新 → 照旧拒绝（只升不降）
# ══════════════════════════════════════════════════════════════════════════
if [ -d "$TARGET/active" ]; then
  OLD_STAMP="$(read_stamp)"

  # 只升不降（1.19.0）：项目版本戳比插件新 → 一律拒绝，不改任何文件。
  # 否则旧插件的人跑 init 会把规范文件与版本戳回退成旧版，再随 pr 带进主线。
  if [ -n "$OLD_STAMP" ] && [ "$(ver_cmp "$PLUGIN_VERSION" "$OLD_STAMP")" = "older" ]; then
    warn "⛔ 拒绝：本机插件 [$PLUGIN_VERSION] 比项目版本戳 [$OLD_STAMP] 更旧，只升不降，未改动任何文件。"
    warn "   请先更新插件（/plugin update cc-code），或用 /cc-code:version 核对三处版本后再跑 init。"
    exit 3
  fi

  if [ -d "$TARGET/active/modules" ]; then
    warn "Track C：检测到 active/modules/（目录化规格已最新），只执行散落物迁移 + 本机文件补建 + spec-index。"
    normalize_global_files
    migrate_scattered
    update_gitignore
    ensure_bugs
    ensure_tasks
    ensure_local_files
    refresh_handbook
    ensure_experience_perms   # curator 静默工作所需权限（幂等合并）
    ensure_codegraph
    run_spec_index
    [ "$OLD_STAMP" = "$PLUGIN_VERSION" ] || stamp_version
    exit 0
  fi

  if [ -f "$TARGET/active/prd.md" ] || [ -f "$TARGET/active/ux.md" ] || \
     [ -f "$TARGET/active/api.md" ] || [ -f "$TARGET/active/data.md" ]; then
    warn "Track D-单文件：场域形态 [${OLD_STAMP:-无版本戳}] → 目录化规格，开始机械切分。"
    warn "⛔ 全程零删除：旧四件校验通过后 mv 进 backup/YYYY-MM/superseded/，原文快照在 pre-split/。"
    command -v node >/dev/null 2>&1 || { warn "迁移需要 node（scripts/migrate-layout.mjs）"; exit 1; }
    [ -f "$SCRIPT_DIR/migrate-layout.mjs" ] || { warn "缺 scripts/migrate-layout.mjs，无法迁移"; exit 1; }
    warn "── migrate-layout 输出 ──"
    node "$SCRIPT_DIR/migrate-layout.mjs" "$PROJECT_ROOT"
    warn "── migrate-layout 结束 ──"
    normalize_global_files
    ensure_global_skeleton
    migrate_scattered
    update_gitignore
    ensure_bugs
    ensure_tasks
    ensure_local_files
    refresh_handbook
    ensure_profile
    ensure_experience_perms
    ensure_codegraph
    run_spec_index
    stamp_version
    warn "迁移完成：旧四件已归位 backup/YYYY-MM/superseded/（零删除），未归属原文在 pre-split/UNASSIGNED.md。"
    exit 0
  fi

  warn "Track A：active/ 存在但既无 modules/ 也无四个单文件，按目录化形态补建缺失骨架（不覆盖已有文件）。"
fi

log "在 $PROJECT_ROOT 创建 .cc-code/ 目录树（目录化规格）..."
mkdir -p "$TARGET/active/global" "$TARGET/active/modules" "$TARGET/active/pages" \
         "$TARGET/backup" "$TARGET/backup/retired" "$TARGET/docs/check" \
         "$TARGET/images" "$TARGET/scripts" "$TARGET/references" "$TARGET/test" \
         "$TARGET/design"

# 目录化骨架：Agent.md 留在 active 根；其余九件进 global/；
# modules/ 与 pages/ 只建容器，⛔ 不建空的模块/页面子目录。
ensure_global_skeleton

# references 索引（经验资料库，按需读取）+ 使用手册
refresh_handbook

# 冷区占位
mkdir -p "$TARGET/backup/$(date +%Y-%m)"

# 根目录 CLAUDE.md 入口引导（新/旧项目统一生成）
#   - 旧项目：先备份 legacy → backup/YYYY-MM/CLAUDE.md.legacy，再覆盖
#   - 新项目：直接生成
#   注：旧 CLAUDE.md 的内容分拆（理解力活）：主控在 /cc-code:init 内只做原文分拣，
#       再并发派各文件写者落盘（主控不写角色文件）。
LEGACY_CLAUDE="$PROJECT_ROOT/CLAUDE.md"
YM="$(date +%Y-%m)"
if [ -f "$LEGACY_CLAUDE" ]; then
  mkdir -p "$TARGET/backup/$YM"
  cp "$LEGACY_CLAUDE" "$TARGET/backup/$YM/CLAUDE.md.legacy"
  warn "检测到旧 CLAUDE.md，已备份至 .cc-code/backup/$YM/CLAUDE.md.legacy"
  warn "→ 主控须按 /cc-code:init 第 2A 步对该 legacy 做原文分拣，再派各文件写者落盘。"
fi
cp "$TEMPLATES/CLAUDE.md" "$LEGACY_CLAUDE"
inject_constitution "$LEGACY_CLAUDE"
log "已生成根目录 CLAUDE.md（入口引导，纯协议不含业务状态）。"

# 散落物迁移 + .gitignore 联动
migrate_scattered
update_gitignore
ensure_team   # ⭐1.19.0：团队名单，执行者自动成为唯一维护者（仅新建项目才建）
ensure_profile   # ⭐1.26.0：场域档案，默认 solo 档（只补缺失，绝不覆盖已有值）
ensure_experience_perms   # ⭐1.10.0：curator 静默工作所需权限（经验库骨架已由 refresh_handbook 建好）
ensure_codegraph   # ⭐0.10.0：codegraph 可选增强静默装载（任何分支都不阻塞）
stamp_version   # ⭐新建即盖戳，否则下次 init 会误判为待升级
run_spec_index  # INDEX.md 由 spec-index.mjs 从 modules/ pages/ 机械生成

# 渐进披露导航：只生成路径与小节索引，不复制规则正文；失败不阻断脚手架
if command -v node >/dev/null 2>&1 && [ -f "$SCRIPT_DIR/context-pack.mjs" ]; then
  node "$SCRIPT_DIR/context-pack.mjs" --command plan-mvp --role orchestrator --stage bootstrap --mode mvp --project "$PROJECT_ROOT" --print >/dev/null 2>&1 \
    || warn "上下文导航暂未生成，首次 plan 时会自动重建"
fi

log "脚手架完成（目录化规格）："
log "  active/Agent.md   L0 权限唯一出处（留在 active 根）"
log "  active/global/    prd api ux-flow design project tasks status gates bugs"
log "  active/modules/   <模块码>-<中文名>/{contract,prd,api,data}.md（按模块新建，不预建空目录）"
log "  active/pages/     <页码>-<页面名>/ux.md（按页新建，不预建空目录）"
log "  active/INDEX.md   spec-index.mjs 从模块/页面目录机械生成"
log "  docs/check/artifacts/check/  check-fix 的机器产物（范围 / 断言 / 工单计数 / 状态）"
log "  test/     ⭐测试代码（源码，必须入库；affected 精准回归的索引基础）"
log "  test/check/            检测脚本与复现脚本（检测员写，必须入库，deploy 主干重跑的数据基础）"
log "  design/     方向卡与风格样板板（uiux 写，不是项目代码，必须入库）"
log "  images/ scripts/  截图归档 + 散落脚本"
log "  references/  项目经验库（INDEX + archive + log，curator 写）；个人库 ~/.cc-code/lessons/ 同结构"
log "  backup/   冷数据归档（旧项目含 CLAUDE.md.legacy + migration_manifest.md）"
log "  根目录 CLAUDE.md  工作流入口引导"
if has_code_to_take_over; then
  warn "⭐ 检测到旧项目代码 → 主控须按 /cc-code:init 第 2T 步「接管取证」继续：先 bash scripts/takeover-env.sh 查环境并问主人一次，再 bash scripts/takeover-run.sh facts / 派写者 / finish（init 一次做完）"
fi
warn "让 AI Read 根目录 CLAUDE.md → 进入状态机循环。"
