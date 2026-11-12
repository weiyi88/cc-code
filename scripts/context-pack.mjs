#!/usr/bin/env node
/**
 * context-pack.mjs — cc-code 轻量渐进式上下文打包器（零依赖、确定性、无 LLM）。
 *
 * 读取 scripts/context-routes.json（唯一路由出处），为某个 command/role/stage
 * 从插件固定规则文件与项目 .cc-code active 文档中摘出精确小节，写到一个
 * 受控输出目录，并生成 manifest.json 与导航版 docs/INDEX.md。
 *
 * 铁律：
 *  - 只做标题路径 / 表格行键 / 规则号筛选，原文逐字节保留，绝不摘要；
 *  - 拒绝无效 UTF-8 与 U+FFFD，报错给出可操作提示；
 *  - 只写 <project>/.cc-code/.runtime/context/<command>-<role>-<stage>/ 与
 *    <project>/.cc-code/docs/INDEX.md，其他地方一个字节都不动；
 *  - 清理陈旧文件只清本命令自己的输出目录内的普通文件。
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROUTES_FILE = path.join(PLUGIN_ROOT, 'scripts', 'context-routes.json');
const VALID_MODES = ['mvp', 'feature'];
const INPUT_ID = '__input__';

class PackError extends Error {}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const norm = (s) => s.replace(/\s+/g, ' ').trim();

/* ---------- 路径与读取 ---------- */

function safeJoin(base, rel) {
  const abs = path.resolve(base, rel);
  const relCheck = path.relative(base, abs);
  if (relCheck === '' || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    throw new PackError(`不安全路径，已拒绝：${rel}`);
  }
  return abs;
}

function readSource(abs, what = '源文件') {
  let buf;
  try {
    buf = fs.readFileSync(abs);
  } catch (e) {
    throw new PackError(`${what}不可读：${abs}（${e.code || e.message}）`);
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    throw new PackError(
      `${what}不是合法 UTF-8：${abs}\n` +
      `  处理：用编辑器以 UTF-8 重新保存该文件（或修复损坏字节）后重跑。`
    );
  }
  if (text.includes('\uFFFD')) {
    throw new PackError(
      `${what}含 U+FFFD 替换符（编码已损坏）：${abs}\n` +
      `  处理：定位并修复含 \uFFFD 的行（可用 grep -n $'\\uFFFD' 定位），以 UTF-8 重新保存后重跑。`
    );
  }
  return { abs, text, sha: sha256(buf) };
}

/* ---------- Markdown 解析（按标题） ---------- */

function parseHeadings(lines) {
  const out = [];
  lines.forEach((raw, i) => {
    const m = /^(#{1,6})[ \t]*(.+?)[ \t]*#*$/.exec(raw);
    if (m) out.push({ level: m[1].length, text: norm(m[2]), line: i });
  });
  return out;
}

/** 一节 = 该标题行到下一个同级或更高级标题之前（含标题行本身）。 */
function sectionRange(headings, h, totalLines) {
  const next = headings.find((x) => x.line > h.line && x.level <= h.level);
  const start = h.line;
  const end = next ? next.line - 1 : totalLines - 1;
  return [start, end];
}

/** 标题路径逐级匹配（标题文本按尾串归一化匹配），子标题必须落在父节内。 */
function resolvePathHeading(headings, pathSels, totalLines) {
  let fromLine = 0;
  let parentEnd = totalLines - 1;
  let matched = null;
  for (const sel of pathSels) {
    const want = norm(sel);
    const h = headings.find(
      (x) => x.line >= fromLine && x.line <= parentEnd && x.text.endsWith(want)
    );
    if (!h) return null;
    matched = h;
    fromLine = h.line + 1;
    parentEnd = sectionRange(headings, h, totalLines)[1];
  }
  return matched;
}

/* ---------- 目录化规格（modules/<码>-<名>/、pages/<页>-<名>/） ---------- */

/** 目录名分隔符前那一段就是模块码 / 页码；无分隔符时整名即码。 */
function splitDirName(name) {
  const m = /^([A-Za-z0-9]+)[-‐—](.+)$/.exec(name);
  return m ? { code: m[1], label: m[2].trim() } : { code: name, label: name };
}

/** 目录名以编码开头（分隔符前那一段等于编码）才命中：CONF 不命中 CONFIG-…。 */
function pickDir(dirAbs, code) {
  if (!code) return null;
  let names;
  try {
    names = fs.readdirSync(dirAbs, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch {
    return null;
  }
  const hit = names.find((n) => splitDirName(n).code === code);
  return hit ? path.join(dirAbs, hit) : null;
}

/* ---------- 按模块 / 页码切片（锚点） ---------- */

const ANCHOR_KEYS = { module: 'module', page: 'page' };

/** 标题里把锚点当「独立词」匹配：两侧不得是字母数字下划线的延伸（CONF 不命中 CONFIG；M-CONF 里的连字符算分隔）。 */
function wordIn(text, code) {
  const esc = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9_])${esc}($|[^A-Za-z0-9_])`).test(text);
}

function anchorMatcher(kind, code, level) {
  if (kind === 'module') {
    return (x) => x.level === level && wordIn(x.text, code);
  }
  return (x) => x.level === level && (new RegExp(`页码\\s*${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(x.text) || wordIn(x.text, code));
}

function resolveSelections(text, selections, anchors = {}) {
  const lines = text.split('\n');
  const headings = parseHeadings(lines);
  const parts = [];
  const meta = [];
  const emitted = new Set();
  // 同一标题节只输出一次：多个选择器（如新旧标题变体）命中同一节时不重复正文。
  const emit = (h, sel) => {
    const [s, e] = sectionRange(headings, h, lines.length);
    if (emitted.has(s)) return;
    emitted.add(s);
    parts.push(renderSection(lines, s, e, sel));
    meta.push({ heading: h.text, lines: [s + 1, e + 1] });
  };
  for (const sel of selections) {
    if (sel.path) {
      const h = resolvePathHeading(headings, sel.path, lines.length);
      if (!h) {
        meta.push({ heading: sel.path.join(' > '), missing: true });
        continue;
      }
      emit(h, sel);
    } else if (sel.contains) {
      const level = sel.level || 2;
      const want = norm(sel.contains);
      const hit = sel.mode === 'prefix'
        ? (x) => x.level === level && x.text.startsWith(want)
        : (x) => x.level === level && x.text.includes(want);
      for (const h of headings.filter(hit)) emit(h, sel);
    } else if (sel.anchor) {
      const key = ANCHOR_KEYS[sel.anchor];
      if (!key) throw new PackError(`routes: 未知 anchor「${sel.anchor}」，只许 ${Object.keys(ANCHOR_KEYS).join(' | ')}`);
      const code = anchors[key];
      if (!code) {
        meta.push({ heading: `(未指定 --${key}，跳过 ${sel.anchor} 切片)`, skipped: true });
        continue;
      }
      const level = sel.level || 2;
      const hit = anchorMatcher(sel.anchor, code, level);
      const hits = headings.filter(hit);
      for (const h of hits) emit(h, sel);
      if (!hits.length) meta.push({ heading: `${sel.anchor}=${code}`, missing: true });
    } else {
      throw new PackError(`routes: 非法选择器（需 path / contains / anchor）：${JSON.stringify(sel)}`);
    }
  }
  return { body: parts.length ? parts.join('\n') + '\n' : '', meta };
}

function renderSection(lines, s, e, sel) {
  let body = lines.slice(s + 1, e + 1);
  if (sel.rows) body = filterRows(body, sel.rows);
  if (sel.ids) body = body.filter((l) => sel.ids.some((id) => l.includes(id)));
  return lines[s] + '\n' + body.join('\n');
}

/** 表格行键筛选：保留表头 + 分隔行 + 首列命中 key 的行；非表格内容剔除。 */
function filterRows(body, keys) {
  const out = [];
  let i = 0;
  while (i < body.length) {
    if (/^\s*\|/.test(body[i])) {
      let j = i;
      while (j < body.length && /^\s*\|/.test(body[j])) j++;
      const block = body.slice(i, j);
      const kept = [block[0]];
      let head = 1;
      if (block[1] && /^\s*\|[\s:|-]+\|?\s*$/.test(block[1])) {
        kept.push(block[1]);
        head = 2;
      }
      for (const row of block.slice(head)) {
        const cell = norm((row.split('|')[1] || ''));
        if (keys.some((k) => k === cell)) kept.push(row);
      }
      if (kept.length > head) out.push(...kept);
      i = j;
    } else {
      i++;
    }
  }
  return out;
}

/* ---------- 入口装配 ---------- */

function loadRoutes() {
  let raw;
  try {
    raw = fs.readFileSync(ROUTES_FILE, 'utf8');
  } catch (e) {
    throw new PackError(`路由表不可读：${ROUTES_FILE}（${e.code || e.message}）`);
  }
  if (raw.includes('\uFFFD')) throw new PackError(`路由表含 U+FFFD：${ROUTES_FILE}`);
  const routes = JSON.parse(raw);
  if (!routes.routes || !routes.sources || !routes.packs) {
    throw new PackError(`路由表结构不完整：${ROUTES_FILE}`);
  }
  return routes;
}

function rootBase(routes, rootName, projectRoot) {
  if (rootName === 'plugin') return PLUGIN_ROOT;
  if (rootName === 'project') return path.join(projectRoot, '.cc-code');
  throw new PackError(`routes: 未知 root "${rootName}"`);
}

function parseArgs(argv) {
  const args = { _: [] };
  const withValue = new Set(['--project', '--command', '--role', '--stage', '--mode', '--input', '--module', '--page']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (withValue.has(a)) {
      const v = argv[++i];
      if (v === undefined) throw new PackError(`参数 ${a} 缺少值`);
      args[a.slice(2)] = v;
    } else if (a === '--check') args.check = true;
    else if (a === '--print') args.print = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else args._.push(a);
  }
  return args;
}

function resolveTarget(args, routes) {
  if (!args.command || !routes.routes[args.command]) {
    throw new PackError(
      `未知或缺失 --command；可用：${Object.keys(routes.routes).join(', ')}`
    );
  }
  const cmd = routes.routes[args.command];
  const role = args.role;
  if (!role || !cmd.roles[role]) {
    throw new PackError(
      `未知或缺失 --role（命令 ${args.command}）；可用：${Object.keys(cmd.roles).join(', ')}`
    );
  }
  const stages = cmd.roles[role];
  const stage = args.stage || Object.keys(stages)[0];
  if (!stages[stage]) {
    throw new PackError(
      `未知或缺失 --stage（${args.command}/${role}）；可用：${Object.keys(stages).join(', ')}`
    );
  }
  const mode = args.mode || cmd.defaultMode || 'mvp';
  if (!VALID_MODES.includes(mode)) {
    throw new PackError(`--mode 只能是 ${VALID_MODES.join(' | ')}，收到：${mode}`);
  }
  const projectRoot = path.resolve(args.project || process.cwd());
  if (!fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
    throw new PackError(`--project 不是存在的目录：${projectRoot}`);
  }
  const outputDir = path.join(
    projectRoot, '.cc-code', '.runtime', 'context', `${args.command}-${role}-${stage}`
  );
  return { projectRoot, command: args.command, role, stage, mode, packs: stages[stage], outputDir };
}

/** 解析 source 到具体文件：paths 按序取首个存在者；dir 按 --module/--page 目录名取文件。 */
function resolveSourcePath(routes, src, projectRoot, args) {
  const base = rootBase(routes, src.root, projectRoot);
  if (src.dir) {
    if (!src.file) throw new PackError(`routes: 目录来源缺 file：${JSON.stringify(src)}`);
    if (src.pick !== 'module' && src.pick !== 'page') {
      throw new PackError(`routes: 目录来源 pick 只许 module | page：${JSON.stringify(src)}`);
    }
    const hit = pickDir(safeJoin(base, src.dir), args[src.pick]);
    if (!hit) return null;
    const abs = safeJoin(hit, src.file);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
    return { root: src.root, path: path.relative(base, abs), abs };
  }
  const rels = src.paths || (src.path ? [src.path] : []);
  if (!rels.length) throw new PackError(`routes: 来源缺 path / paths / dir：${JSON.stringify(src)}`);
  for (const rel of rels) {
    const abs = safeJoin(base, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return { root: src.root, path: rel, abs };
    }
  }
  return null;
}

/** 单条 pack 条目解析：主来源 → mvp 模板 fallback。 */
function resolveEntry(routes, entry, projectRoot, mode, args) {
  const src = routes.sources[entry.source];
  if (!src) throw new PackError(`routes: 未知 source "${entry.source}"`);
  const direct = resolveSourcePath(routes, src, projectRoot, args);
  if (direct) return { resolved: direct, usedFallback: false };
  if (mode === 'mvp' && entry.fallback) {
    const fsrc = routes.sources[entry.fallback];
    if (!fsrc) throw new PackError(`routes: 未知 fallback source "${entry.fallback}"`);
    const r = resolveSourcePath(routes, fsrc, projectRoot, args);
    if (r) return { resolved: r, usedFallback: true };
  }
  return null;
}

/** 把 pack 列表展开成「输出文件名 → 解析后的源 + 选择器」组。
 *  同一 pack 的多条目按顺序择一：先解析到文件者生效（旧的单条目路由行为不变）。 */
function expandGroups(routes, packNames, mode, projectRoot, inputPath, args = {}) {
  const groups = new Map();
  const missing = [];
  let sawInput = false;

  const put = (key) => {
    if (!groups.has(key)) groups.set(key, { outName: key, resolved: null, usedFallback: false, selections: [], whole: false });
    return groups.get(key);
  };

  for (const packName of packNames) {
    const entries = routes.packs[packName];
    if (!entries) throw new PackError(`routes: 未知 pack "${packName}"`);
    let g = null;
    let missingNote = null;
    let isInputPack = false;
    for (const entry of entries) {
      if (entry.source === INPUT_ID) {
        sawInput = true;
        isInputPack = true;
        if (!inputPath) {
          missingNote = { source: INPUT_ID, note: '路由包含 input，但未提供 --input；已跳过（不虚构摘要）' };
          continue;
        }
        const inAbs = path.resolve(inputPath);
        g = put('input');
        g.resolved = { root: 'input', path: inputPath, abs: inAbs };
        g.usedFallback = false;
        g.whole = true;
        g.selections = [];
        break;
      }
      const hit = resolveEntry(routes, entry, projectRoot, mode, args);
      if (!hit) continue;
      g = put(packName);
      g.resolved = hit.resolved;
      g.usedFallback = hit.usedFallback;
      g.whole = entry.sections === undefined;
      g.selections = entry.sections === undefined ? [] : [...entry.sections];
      break;
    }
    if (!g) {
      if (missingNote) missing.push(missingNote);
      else if (!isInputPack) put(packName); // 保留未解析组，generate 统一记缺失
    }
  }

  return { groups, missing, sawInput };
}

function sanitizeName(id) {
  const safe = id.replace(/[^A-Za-z0-9_.-]+/g, '_');
  return safe.endsWith('.md') ? safe : safe + '.md';
}

function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}

/* ---------- 生成 ---------- */

function generate(target, routes, args) {
  const { groups, missing } = expandGroups(routes, target.packs, target.mode, target.projectRoot, args.input, args);

  fs.mkdirSync(target.outputDir, { recursive: true });

  const files = [];
  const keep = new Set(['manifest.json']);

  for (const g of groups.values()) {
    const outFile = g.outName === 'input' ? 'input.md' : sanitizeName(g.outName);
    if (!g.resolved) {
      missing.push({
        source: g.outName,
        note: target.mode === 'feature'
          ? 'active 文档不存在（feature 模式不回退模板）'
          : 'active 与模板均不存在',
      });
      continue;
    }
    const src = readSource(g.resolved.abs);
    let excerpt;
    let selections;
    if (g.whole) {
      excerpt = src.text.endsWith('\n') ? src.text : src.text + '\n';
      selections = [{ heading: '(全文)', lines: [1, src.text.split('\n').length] }];
    } else {
      const r = resolveSelections(src.text, g.selections, { module: args.module, page: args.page });
      if (!r.body) {
        missing.push({ source: g.outName, note: `选择器零命中：${src.abs}` });
        continue;
      }
      excerpt = r.body;
      selections = r.meta;
    }
    const excerptBuf = Buffer.from(excerpt, 'utf8');
    atomicWrite(path.join(target.outputDir, outFile), excerptBuf);
    keep.add(outFile);
    files.push({
      file: outFile,
      source: { root: g.resolved.root, path: g.resolved.path, abs: g.resolved.abs },
      sourceSha256: src.sha,
      excerptSha256: sha256(excerptBuf),
      bytes: excerptBuf.length,
      fallback: g.usedFallback,
      selections,
    });
  }

  // 只清理本命令自己输出目录内的陈旧普通文件（不递归、不越界）。
  for (const name of fs.readdirSync(target.outputDir)) {
    const p = path.join(target.outputDir, name);
    if (!fs.statSync(p).isFile()) continue;
    if (!keep.has(name) && (name.endsWith('.md') || name.endsWith('.tmp'))) {
      fs.unlinkSync(p);
    }
  }

  const manifest = {
    tool: 'cc-code context-pack',
    version: 1,
    generatedAt: new Date().toISOString(),
    command: target.command,
    role: target.role,
    stage: target.stage,
    mode: target.mode,
    projectRoot: target.projectRoot,
    outputDir: target.outputDir,
    routesFile: ROUTES_FILE,
    input: args.input ? path.resolve(args.input) : null,
    files,
    missing,
  };
  atomicWrite(path.join(target.outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  writeIndex(target.projectRoot);
  return manifest;
}

/* ---------- 导航索引（只含路径与选择器，不含正文） ---------- */

function writeIndex(projectRoot) {
  const ctxRoot = path.join(projectRoot, '.cc-code', '.runtime', 'context');
  const docsDir = path.join(projectRoot, '.cc-code', 'docs');
  fs.mkdirSync(docsDir, { recursive: true });

  const lines = [
    '<!-- derived:true | 由 scripts/context-pack.mjs 自动生成 | 仅导航（路径 + 选择器），不含任何规则正文，请勿手改 -->',
    '# context packs 索引',
    '',
    '> 每个包按 `<command>-<role>-<stage>` 命名，正文在其目录内的 .md 摘录里，权威元数据是各目录的 manifest.json。',
    '',
  ];
  if (!fs.existsSync(ctxRoot)) {
    lines.push('（尚无任何 context pack）');
  } else {
    for (const dir of fs.readdirSync(ctxRoot).sort()) {
      const mPath = path.join(ctxRoot, dir, 'manifest.json');
      if (!fs.statSync(path.join(ctxRoot, dir), { throwIfNoEntry: false })?.isDirectory()) continue;
      let m;
      try {
        m = JSON.parse(fs.readFileSync(mPath, 'utf8'));
      } catch {
        continue;
      }
      lines.push(`## ${m.command} · ${m.role} · ${m.stage}（mode=${m.mode}）`, '');
      lines.push(`输出目录：\`.cc-code/.runtime/context/${dir}/\``, '');
      lines.push('| 摘录文件 | 来源 | 选择器 |', '|---|---|---|');
      for (const f of m.files || []) {
        const sel = f.selections
          .map((s) => s.missing ? `⚠️ 未命中：${s.heading}` : `第「${s.heading}」节（L${s.lines[0]}-${s.lines[1]}）`)
          .join(' · ') || '全文';
        lines.push(`| \`${f.file}\` | \`${f.source.root}:${f.source.path}\` | ${sel.replaceAll('|', '\\|')} |`);
      }
      for (const miss of m.missing || []) {
        lines.push(`| — | \`${miss.source}\` | 未读取：${miss.note} |`);
      }
      lines.push('');
    }
  }
  atomicWrite(path.join(docsDir, 'INDEX.md'), lines.join('\n') + '\n');
}

/* ---------- --check：只校验，不重写 ---------- */

function checkFresh(target) {
  const manifestPath = path.join(target.outputDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.error(`[context-pack] --check 失败：无 manifest：${manifestPath}`);
    return 1;
  }
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const problems = [];
  for (const [k, v] of [['command', target.command], ['role', target.role], ['stage', target.stage], ['mode', target.mode]]) {
    if (m[k] !== v) problems.push(`manifest.${k}=${m[k]} ≠ 请求 ${v}`);
  }
  for (const f of m.files || []) {
    try {
      const src = readSource(f.source.abs);
      if (src.sha !== f.sourceSha256) problems.push(`源已变更：${f.source.root}:${f.source.path}（${f.file}）`);
    } catch (e) {
      problems.push(`源不可读/编码损坏：${f.source.abs}（${e.message.split('\n')[0]}）`);
    }
    const exPath = path.join(target.outputDir, f.file);
    if (!fs.existsSync(exPath)) {
      problems.push(`摘录缺失：${exPath}`);
    } else if (sha256(fs.readFileSync(exPath)) !== f.excerptSha256) {
      problems.push(`摘录与 manifest 不一致：${exPath}`);
    }
  }
  if (problems.length) {
    console.error(`[context-pack] --check 发现 ${problems.length} 处过期：`);
    for (const p of problems) console.error(`  - ${p}`);
    console.error('处理：重新运行本命令重新生成（去掉 --check）。');
    return 1;
  }
  console.log(`[context-pack] fresh：${(m.files || []).length} 个摘录均与源一致（${manifestPath}）`);
  return 0;
}

/* ---------- main ---------- */

const USAGE = `用法：
  node scripts/context-pack.mjs --command <plan-mvp|plan-feature|plan-uiux|plan-debug> \\
       --role <orchestrator|pm|uiux|architect|dev|checker> [--stage <bootstrap|requirements|layout|technical|landing>] \\
       [--mode mvp|feature] [--project <项目根>] [--input <pm 稳定摘要文件>] [--check] [--print]

  --stage 缺省取该角色第一个可用阶段；--mode 缺省取命令默认（plan-mvp/plan-uiux=mvp，plan-feature/plan-debug=feature）。
  --check 只校验 manifest 新鲜度，不重写；--print 只输出 manifest 路径。`;

function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    console.error(`[context-pack] 参数错误：${e.message}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  let routes, target;
  try {
    routes = loadRoutes();
    target = resolveTarget(args, routes);
  } catch (e) {
    console.error(`[context-pack] ${e.message}\n${USAGE}`);
    return 2;
  }
  try {
    if (args.check) return checkFresh(target);
    if (args.print) {
      const manifest = generate(target, routes, args);
      console.log(path.join(manifest.outputDir, 'manifest.json'));
      return 0;
    }
    const manifest = generate(target, routes, args);
    console.log(`[context-pack] 已生成 ${manifest.files.length} 个摘录 → ${target.outputDir}`);
    for (const miss of manifest.missing) {
      console.warn(`[context-pack] 跳过 ${miss.source}：${miss.note}`);
    }
    console.log(`[context-pack] manifest：${path.join(target.outputDir, 'manifest.json')}`);
    return 0;
  } catch (e) {
    console.error(`[context-pack] ${e.message}`);
    return 1;
  }
}

export { main, parseHeadings, resolveSelections, filterRows, readSource, sha256, PackError };

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exit(main());
}
