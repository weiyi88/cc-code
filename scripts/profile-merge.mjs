#!/usr/bin/env node
/**
 * cc-code 场域档案合并（零 LLM、零 npm 依赖、只读源文件、只写运行时产物）
 *
 * 用法:
 *   node profile-merge.mjs <project_root> [--get <键>] [--print]
 *   node profile-merge.mjs <project_root> --ensure
 *     --ensure：快照缺失或任一来源（项目 / 个人 / 插件模板 profile.json）比
 *     .runtime/profile.env 新才重建；否则打印 PROFILE=noop 直接退出（快照不动）。
 *
 * 两层:
 *   项目 .cc-code/profile.json 为基准（init 整份生成默认值）
 *   个人 ~/.cc-code/profile.json 只在「个人作用键」上覆盖项目（机器 / 个人口味），
 *   团队策略键（stack / delivery / constraints / workflow.rounds / collab.branchFormat / guardStrength）只认项目档案。
 *   项目没有档案时（老项目 / 未 init），按插件 templates/profile.json 运行，并注明 template。
 *
 * 产物（.cc-code/.runtime/，被 init 忽略，不进 git，禁手改）:
 *   profile.effective.json  合并结果 + _meta（来源层、哈希）
 *   profile.effective.md    按角色分节，给 agent 读
 *   profile.env             给 bash 脚本 source
 *
 * 输出（stdout 每行一个事实）:
 *   PROFILE=ok hash=<8位> layers=<n> personal=<个人档案层>
 *   PROFILE=template-only hash=<8位> layers=<n> personal=…   （项目还没建 profile.json）
 *   PROFILE=noop personal=…                                  （--ensure：快照已最新，未写文件）
 *   PROFILE=fail <原因>                                      （exit 1，不写半成品）
 *   源文件缺失走 stderr，不污染 stdout。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA_VERSION = 1;
const TEMPLATE = path.join(PLUGIN_ROOT, 'templates', 'profile.json');

const replacementChar = String.fromCharCode(0xfffd);

function readJson(file) {
  const raw = fs.readFileSync(file, 'utf8');
  if (raw.includes(replacementChar)) throw new Error(`不是合法 UTF-8（含替换字符）：${file}`);
  return JSON.parse(raw);
}

function isPlain(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function deepMerge(base, over) {
  if (!isPlain(base) || !isPlain(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = isPlain(v) && isPlain(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out;
}

export function getPath(obj, dotted) {
  let cur = obj;
  for (const seg of dotted.split('.')) {
    if (!isPlain(cur) || !(seg in cur)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

export function keyPaths(obj, prefix = '') {
  const out = new Set();
  if (!isPlain(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (isPlain(v) && Object.keys(v).length) for (const q of keyPaths(v, p)) out.add(q);
    else out.add(p);
  }
  return out;
}

export function resolveProject(projectRoot) {
  const cc = path.join(projectRoot, '.cc-code');
  const personalDir = process.env.CC_CODE_HOME || path.join(os.homedir(), '.cc-code');
  return {
    cc,
    runtime: path.join(cc, '.runtime'),
    profile: path.join(cc, 'profile.json'),
    personal: path.join(personalDir, 'profile.json'),
    personalDir
  };
}

/** 输出里标注个人档案位置：默认 `~/.cc-code`；被 CC_CODE_HOME 改写时给真实目录。 */
function personalLabel(personalDir) {
  return personalDir === path.join(os.homedir(), '.cc-code') ? '~/.cc-code' : personalDir;
}

/** 个人档案允许覆盖的前缀（机器相关 / 个人口味）；其余键只认项目档案。 */
export const PERSONAL_PREFIXES = [
  'workflow.concurrency',
  'workflow.takeover',
  'workflow.visual',
  'workflow.wholeQa',
  'coding.comments',
  'coding.selfCheck',
  'coding.maxFunctionLines',
  'collab.authorCode',
  'collab.docLanguage',
  'paths'
];

export function isPersonalKey(k) {
  return PERSONAL_PREFIXES.some((p) => k === p || k.startsWith(p + '.'));
}

function setPath(obj, dotted, value) {
  const segs = dotted.split('.');
  let cur = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i];
    if (!isPlain(cur[s])) cur[s] = {};
    cur = cur[s];
  }
  cur[segs[segs.length - 1]] = value;
}

/** 合并两层。项目没有档案时退回插件模板。返回 { merged, meta, paths }。 */
export function mergeProfile(projectRoot) {
  const p = resolveProject(projectRoot);
  const layers = [];
  const warnings = [];
  let templateUsed = false;

  const projectCfg = fs.existsSync(p.profile) ? readJson(p.profile) : null;
  const personalCfg = fs.existsSync(p.personal) ? readJson(p.personal) : null;

  let merged;
  if (projectCfg) {
    merged = projectCfg;
    layers.push({ layer: 'project', path: p.profile });
  } else {
    if (!fs.existsSync(TEMPLATE)) throw new Error(`找不到插件模板：${TEMPLATE}`);
    merged = readJson(TEMPLATE);
    layers.push({ layer: 'template', path: TEMPLATE });
    templateUsed = true;
    warnings.push('项目没有 .cc-code/profile.json，按插件模板运行（跑一次 init 可补建）');
  }

  if (personalCfg) {
    const ignored = [];
    merged = deepMerge(merged, {});
    for (const k of keyPaths(personalCfg)) {
      if (!isPersonalKey(k)) { ignored.push(k); continue; }
      setPath(merged, k, getPath(personalCfg, k));
    }
    layers.push({ layer: 'personal', path: p.personal });
    if (ignored.length) warnings.push(`个人档案里这些键不在个人作用范围，已忽略（请写进项目档案）：${ignored.join(', ')}`);
  }

  for (const w of warnings) console.error(`WARN ${w}`);

  const hash = crypto.createHash('sha256').update(JSON.stringify(merged)).digest('hex').slice(0, 8);
  const meta = {
    generatedAt: new Date().toISOString(),
    schemaVersion: SCHEMA_VERSION,
    hash,
    layers: layers.map((l) => ({ layer: l.layer, path: path.relative(projectRoot, l.path) || l.path })),
    templateUsed
  };
  return { merged, meta, paths: p, warnings };
}

/* ---------- 渲染 ---------- */

const ROLE_KEYS = {
  orchestrator: [
    'workflow.concurrency', 'workflow.rounds.checkfix', 'workflow.rounds.uiux',
    'workflow.visual', 'workflow.checkfixAutoFix', 'workflow.prRequireCheckPass',
    'collab.branchFormat', 'collab.guardStrength', 'paths.runtimeDir'
  ],
  pm: [
    'stack.frontend.webDefault', 'stack.frontend.family', 'stack.frontend.adminBasePin',
    'stack.frontend.miniProgram', 'stack.frontend.nativeApp', 'stack.backend.default',
    'stack.auth.provider', 'stack.data.engine', 'stack.data.orm', 'stack.i18n'
  ],
  uiux: [
    'stack.frontend.family', 'stack.frontend.adminBasePin', 'stack.frontend.docFramework',
    'workflow.rounds.uiux', 'workflow.visual'
  ],
  architect: [
    'stack.frontend.webDefault', 'stack.frontend.family', 'stack.frontend.adminBaseSource',
    'stack.frontend.adminBasePin', 'stack.frontend.docFramework', 'stack.frontend.miniProgram',
    'stack.frontend.nativeApp', 'stack.backend.default', 'stack.auth.provider',
    'stack.data.engine', 'stack.data.orm', 'stack.test.browser', 'stack.test.unit',
    'delivery.deployTargets', 'delivery.reviewRulesPath',
    'workflow.takeover.maxPages', 'workflow.takeover.maxDepth',
    'workflow.takeover.concurrency', 'workflow.takeover.timeoutSeconds'
  ],
  dev: [
    'coding.comments', 'coding.zeroHardcode', 'coding.maxFunctionLines', 'coding.testsWriter',
    'coding.selfCheck', 'stack.frontend.family', 'stack.frontend.adminBasePin',
    'paths.testRoot', 'paths.checkScriptDir'
  ],
  checker: [
    'workflow.rounds.checkfix', 'paths.checkScriptDir', 'paths.artifactsDir', 'paths.testRoot'
  ],
  pr: [
    'delivery.prPlatform', 'delivery.prTemplatePath', 'delivery.reviewRulesPath',
    'delivery.fallbackHighRisk', 'delivery.prBackground', 'collab.branchFormat',
    'collab.commitTypes', 'workflow.prRequireCheckPass'
  ],
  deploy: [
    'delivery.deployTargets', 'collab.guardStrength', 'workflow.deployRequireMainRerun',
    'workflow.takeover.timeoutSeconds'
  ]
};

function show(v) {
  if (Array.isArray(v)) return v.length ? v.join(' / ') : '（空）';
  if (v === '') return '（空）';
  if (v === undefined) return '（未设）';
  return String(v);
}

export function renderMarkdown(merged, meta) {
  const head = [
    '# 场域档案（本次生效值）',
    '',
    '> 由 `scripts/profile-merge.mjs` 生成，⛔ 禁手改。改值请改 `~/.cc-code/profile.json`（个人）或 `.cc-code/profile.json`（项目），或经 `scripts/profile-set.mjs` 机械写入。',
    `> 合并哈希：${meta.hash} · 层数：${meta.layers.length}${meta.templateUsed ? ' · 项目档案缺失，按模板运行' : ''}`,
    ''
  ];
  const body = [];
  for (const [role, keys] of Object.entries(ROLE_KEYS)) {
    body.push(`## ${role}`, '', '| 键 | 生效值 |', '| :--- | :--- |');
    for (const k of keys) body.push(`| ${k} | ${show(getPath(merged, k))} |`);
    body.push('');
  }
  return head.concat(body).join('\n');
}

function shq(v) {
  const s = Array.isArray(v) ? v.join(',') : v === undefined ? '' : String(v);
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export function renderEnv(merged, meta) {
  const rows = [
    ['CC_CODE_HASH', meta.hash],
    ['CC_CODE_CONCURRENCY', getPath(merged, 'workflow.concurrency')],
    ['CC_CODE_ROUNDS_CHECKFIX', getPath(merged, 'workflow.rounds.checkfix')],
    ['CC_CODE_ROUNDS_UIUX', getPath(merged, 'workflow.rounds.uiux')],
    ['CC_CODE_ROUNDS_REVIEW', getPath(merged, 'workflow.rounds.review')],
    ['CC_CODE_TAKEOVER_MAX_PAGES', getPath(merged, 'workflow.takeover.maxPages')],
    ['CC_CODE_TAKEOVER_MAX_DEPTH', getPath(merged, 'workflow.takeover.maxDepth')],
    ['CC_CODE_TAKEOVER_CONCURRENCY', getPath(merged, 'workflow.takeover.concurrency')],
    ['CC_CODE_TAKEOVER_TIMEOUT', getPath(merged, 'workflow.takeover.timeoutSeconds')],
    ['CC_CODE_TAKEOVER_BUDGET', getPath(merged, 'workflow.takeover.budgetSeconds')],
    ['CC_CODE_AUTHOR_CODE', getPath(merged, 'collab.authorCode')],
    ['CC_CODE_BRANCH_FORMAT', getPath(merged, 'collab.branchFormat')],
    ['CC_CODE_GUARD_STRENGTH', getPath(merged, 'collab.guardStrength')],
    ['CC_CODE_COMMENTS', getPath(merged, 'coding.comments')],
    ['CC_CODE_MAX_FUNCTION_LINES', getPath(merged, 'coding.maxFunctionLines')],
    ['CC_CODE_ADMIN_BASE_PIN', getPath(merged, 'stack.frontend.adminBasePin')],
    ['CC_CODE_AUTH_PROVIDER', getPath(merged, 'stack.auth.provider')],
    ['CC_CODE_CHECKFIX_AUTOFIX', getPath(merged, 'workflow.checkfixAutoFix')],
    ['CC_CODE_PR_PLATFORM', getPath(merged, 'delivery.prPlatform')],
    ['CC_CODE_REVIEW_RULES_PATH', getPath(merged, 'delivery.reviewRulesPath')],
    ['CC_CODE_DEPLOY_TARGETS', getPath(merged, 'delivery.deployTargets')],
    ['CC_CODE_VISUAL', getPath(merged, 'workflow.visual')]
  ];
  return rows.map(([k, v]) => `${k}=${shq(v)}`).join('\n') + '\n';
}

/** 合并产物：先在内存里全部渲染完，再逐件落盘（env 最后，缺任一来源都不会只写一半）。 */
export function renderAll(projectRoot) {
  const { merged, meta, paths } = mergeProfile(projectRoot);
  return {
    merged,
    meta,
    files: [
      [path.join(paths.runtime, 'profile.effective.json'), JSON.stringify({ ...merged, _meta: meta }, null, 2) + '\n'],
      [path.join(paths.runtime, 'profile.effective.md'), renderMarkdown(merged, meta)],
      [path.join(paths.runtime, 'profile.env'), renderEnv(merged, meta)]
    ]
  };
}

export function writeEffective(projectRoot) {
  const { merged, meta, files } = renderAll(projectRoot);
  const staged = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const [file, content] = files[i];
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${i}`;
      fs.writeFileSync(tmp, content);
      staged.push([tmp, file]);
    }
    for (const [tmp, file] of staged) fs.renameSync(tmp, file);
  } finally {
    for (const [tmp] of staged) { try { fs.unlinkSync(tmp); } catch { /* 已 rename 或已删 */ } }
  }
  return { merged, meta };
}

/** 快照是否该重建：按内容比对（忽略生成时间这一唯一易变字段），同一秒内连续修改也判得出。 */
export function needsRebuild(projectRoot) {
  const { files } = renderAll(projectRoot);
  const canonical = (text, isJson) => {
    if (!isJson) return text;
    const obj = JSON.parse(text);
    if (obj && obj._meta) delete obj._meta.generatedAt;
    return JSON.stringify(obj);
  };
  return !files.every(([file, content]) => {
    try {
      const isJson = file.endsWith('profile.effective.json');
      return canonical(fs.readFileSync(file, 'utf8'), isJson) === canonical(content, isJson);
    } catch { return false; }
  });
}

function emit(line) {
  process.stdout.write(line + '\n');
}

function main() {
  const argv = process.argv.slice(2);
  const projectRoot = path.resolve(argv[0] || '.');
  const ensure = argv.includes('--ensure');
  const getKey = (() => { const i = argv.indexOf('--get'); return i >= 0 ? argv[i + 1] : undefined; })();
  try {
    if (ensure) {
      const label = `personal=${personalLabel(resolveProject(projectRoot).personalDir)}`;
      if (!needsRebuild(projectRoot)) {
        emit(`PROFILE=noop ${label}`);
        return;
      }
      const { meta } = writeEffective(projectRoot);
      const state = meta.templateUsed ? 'template-only' : 'ok';
      emit(`PROFILE=${state} hash=${meta.hash} layers=${meta.layers.length} ${label}`);
      return;
    }
    if (getKey) {
      const { merged } = writeEffective(projectRoot);
      const v = getPath(merged, getKey);
      process.stdout.write(v === undefined ? 'undefined\n' : (typeof v === 'string' ? v + '\n' : JSON.stringify(v) + '\n'));
      return;
    }
    if (argv.includes('--print')) {
      const { merged, meta } = mergeProfile(projectRoot);
      process.stdout.write(renderMarkdown(merged, meta));
      return;
    }
    const { meta } = writeEffective(projectRoot);
    const state = meta.templateUsed ? 'template-only' : 'ok';
    emit(`PROFILE=${state} hash=${meta.hash} layers=${meta.layers.length} personal=${personalLabel(resolveProject(projectRoot).personalDir)}`);
  } catch (e) {
    const line = `PROFILE=fail ${e.message}`;
    process.stdout.write(line + '\n');
    process.stderr.write(line + '\n');
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();