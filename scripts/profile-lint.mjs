#!/usr/bin/env node
/**
 * cc-code 场域档案校验（零 LLM、零 npm 依赖、只读）
 *
 * 用法:
 *   node profile-lint.mjs <project_root> [--file <档案路径>]
 *
 * 默认读 .cc-code/.runtime/profile.effective.json（合并产物）；不存在时提示先跑 profile-merge。
 * 输出:
 *   WARN <键> <说明>            未知键（向前兼容，不判失败）
 *   ERROR <键> <说明>           值非法
 *   LINT=ok keys=<叶键数> warnings=<n>
 *   LINT=fail errors=<n>
 * 退出码: 0 ok / 1 fail / 3 用法或读不到档案
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keyPaths, getPath } from './profile-merge.mjs';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ENUMS = {
  'stack.frontend.webDefault': ['react-next', 'vue-nuxt', 'none', 'auto'],
  'stack.frontend.adminBasePin': ['latest', 'locked'],
  'stack.frontend.family': ['shadcn', 'antd', 'element-plus', 'tdesign', 'vant', 'nutui', 'custom', 'none'],
  'stack.auth.provider': ['supabase', 'none', 'custom'],
  'stack.test.browser': ['playwright', 'wechat-devtools', 'none'],
  'stack.test.unit': ['auto', 'none', 'vitest', 'jest', 'pytest', 'go-test'],
  'coding.comments': ['none', 'allow-explanatory'],
  'coding.testsWriter': ['checker', 'dev'],
  'coding.selfCheck': ['off', 'on'],
  'collab.guardStrength': ['advisory', 'blocked'],
  'delivery.prPlatform': ['auto', 'gitlab', 'github', 'manual'],
  'constraints.dataEgress': ['allow', 'restricted']
};

const RANGES = {
  'workflow.concurrency': [1, 16],
  'workflow.rounds.checkfix': [1, 10],
  'workflow.rounds.uiux': [1, 10],
  'workflow.rounds.review': [1, 10],
  'workflow.takeover.maxPages': [1, 500],
  'workflow.takeover.maxDepth': [1, 5],
  'workflow.takeover.concurrency': [1, 16],
  'workflow.takeover.timeoutSeconds': [1, 600],
  'workflow.takeover.budgetSeconds': [1, 900],
  'coding.maxFunctionLines': [1, 500]
};

const BOOLS = [
  'workflow.visual', 'workflow.wholeQa', 'workflow.checkfixAutoFix',
  'workflow.deployRequireMainRerun', 'workflow.prRequireCheckPass',
  'workflow.coldStartExemption', 'coding.zeroHardcode',
  'delivery.fallbackHighRisk', 'delivery.prBackground', 'constraints.externalCdn'
];

const ARRAYS = [
  'collab.commitTypes', 'delivery.deployTargets',
  'constraints.registries', 'constraints.licenseDeny'
];

function knownKeys() {
  const set = new Set();
  const p = path.join(PLUGIN_ROOT, 'templates', 'profile.json');
  if (fs.existsSync(p)) {
    for (const k of keyPaths(JSON.parse(fs.readFileSync(p, 'utf8')))) set.add(k);
  }
  return set;
}

function main() {
  const argv = process.argv.slice(2);
  const root = path.resolve(argv[0] || '.');
  const fileOpt = argv.indexOf('--file');
  const file = fileOpt >= 0
    ? path.resolve(argv[fileOpt + 1])
    : path.join(root, '.cc-code', '.runtime', 'profile.effective.json');
  if (!fs.existsSync(file)) {
    process.stderr.write(`LINT=fail errors=1\nERROR file 读不到 ${file}；先跑 node scripts/profile-merge.mjs <项目根>\n`);
    process.exit(3);
  }
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    process.stderr.write(`LINT=fail errors=1\nERROR file JSON 解析失败：${e.message}\n`);
    process.exit(1);
  }

  const errors = [];
  const warnings = [];
  const known = knownKeys();
  const leaves = keyPaths(cfg);

  for (const k of leaves) {
    if (k.startsWith('_meta.') || k === '_meta') continue;
    if (!known.has(k)) warnings.push(`WARN ${k} 未知键（拼错或多写的键不会生效）`);
  }

  if (cfg.schemaVersion !== undefined && cfg.schemaVersion !== 1) errors.push(`ERROR schemaVersion 只支持 1，收到 ${JSON.stringify(cfg.schemaVersion)}`);

  for (const [k, allowed] of Object.entries(ENUMS)) {
    const v = getPath(cfg, k);
    if (v === undefined || v === null) continue;
    if (!allowed.includes(v)) errors.push(`ERROR ${k} 值不在允许集合：${JSON.stringify(v)}（允许 ${allowed.join('|')}）`);
  }
  for (const [k, [min, max]] of Object.entries(RANGES)) {
    const v = getPath(cfg, k);
    if (v === undefined) continue;
    if (typeof v !== 'number' || Number.isNaN(v)) errors.push(`ERROR ${k} 必须是数字，收到 ${JSON.stringify(v)}`);
    else if (v < min || v > max) errors.push(`ERROR ${k} 超出范围 ${min}..${max}，收到 ${v}`);
  }
  for (const k of BOOLS) {
    const v = getPath(cfg, k);
    if (v !== undefined && typeof v !== 'boolean') errors.push(`ERROR ${k} 必须是 true / false，收到 ${JSON.stringify(v)}`);
  }
  for (const k of ARRAYS) {
    const v = getPath(cfg, k);
    if (v !== undefined && !Array.isArray(v)) errors.push(`ERROR ${k} 必须是数组，收到 ${JSON.stringify(v)}`);
  }
  const authSkill = getPath(cfg, 'stack.auth.skill');
  if (authSkill !== undefined && typeof authSkill !== 'string') errors.push('ERROR stack.auth.skill 必须是字符串（skill 名，空串 = 无）');

  for (const w of warnings) process.stderr.write(w + '\n');
  if (errors.length) {
    for (const e of errors) process.stderr.write(e + '\n');
    process.stderr.write(`LINT=fail errors=${errors.length}\n`);
    process.exit(1);
  }
  process.stdout.write(`LINT=ok keys=${leaves.size} warnings=${warnings.length}\n`);
}

main();