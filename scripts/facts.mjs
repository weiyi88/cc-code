#!/usr/bin/env node
// cc-code 项目事实索引（只读、实时重建、零 LLM）。项目根 = 当前目录。
//
//   facts.mjs [--module 码[,码...]] [--path 路径]... [--limit n]
//     只读列出 Git 已跟踪与未忽略的文件名（排除点文件/点目录、.cc-code、AGENTS.md、敏感路径），
//     结合 .cc-code/prd 的模块表输出：模块码、依赖、写入路径、文件归属、反向依赖 / 反向影响。
//     不读业务文件内容、不写文件、不缓存、不触发执行；每次运行即时重建。
//     --module 只看这些模块并以它们为影响种子；--path 只看匹配路径（可重复），只给路径时按文件归属生成种子。
//     --limit 控制文件明细与列表显示数量（默认 40，最大 200）；模块表最多显示 50 个；截断会明确标出。
//   --help 显示用法。

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { affected } from './lib/impact.mjs';

const ROOT = process.cwd();
const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = path.join(PLUGIN, 'scripts', 'spec.mjs');
const INDEX_FILE = path.join(ROOT, '.cc-code', 'prd', '_index.md');
const COMMON_NAMES = new Set(['公共']);
const MODULE_CAP = 50;
const DEFAULT_LIMIT = 40;
const MAX_LIMIT = 200;
const UNOWNED_CAP = 5;

const USAGE = `用法: node scripts/facts.mjs [选项]
  --module 码[,码...]   只看这些模块，并以它们为反向影响种子
  --path 路径           只看匹配路径（可重复；目录前缀或文件路径），只给路径时由匹配文件的归属生成种子
  --limit n             文件明细显示上限（默认 ${DEFAULT_LIMIT}，最大 ${MAX_LIMIT}）
  -h, --help            显示本说明
只读、实时重建：仅列 Git 文件名与 .cc-code/prd 模块表；不读业务文件内容、不写文件、不缓存、不触发执行。`;

const SENSITIVE_FILE = /^(?:\.env(?:\..*)?|\.netrc|\.npmrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|(?:credentials?|secrets?)(?:\.(?:json|ya?ml|txt|ini|conf|toml|env|xml|properties))?|auth\.json|cookies\.json|service[-_]?account[^/]*\.json|[^/]*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|secret|secrets))$/i;
const SENSITIVE_DIR = /(^|\/)(?:secrets?|credentials?|\.ssh|\.aws|\.gnupg)(\/|$)/i;

function fail(msg, code = 2) {
  process.stderr.write(`${msg}\n`);
  process.exit(code);
}

function splitList(v) {
  if (!v || v === '-' || v === '—' || v === '无') return [];
  return v.split(/[,，、\s]+/).map(s => s.trim()).filter(Boolean);
}

function cell(v) {
  const s = String(v ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '｜').trim();
  return s || '-';
}

function shortText(v, cap = 200) {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s.length > cap ? `${s.slice(0, cap)}…` : s;
}

function exclusion(file) {
  const parts = file.split('/');
  const base = parts[parts.length - 1] || '';
  if (parts.includes('.cc-code')) return 'cc-code';
  if (base.toLowerCase() === 'agents.md') return 'agents';
  if (parts.some(p => p.startsWith('.'))) return 'dot';
  if (SENSITIVE_DIR.test(file) || SENSITIVE_FILE.test(base)) return 'sensitive';
  return null;
}

function parseArgs(argv) {
  const opts = { modules: [], paths: [], limit: DEFAULT_LIMIT, help: false };
  const take = (i, flag) => {
    const a = argv[i];
    const eq = a.indexOf('=');
    if (eq > 0) return { value: a.slice(eq + 1), next: i };
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) fail(`${flag} 后面缺少值`, 2);
    return { value, next: i + 1 };
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { opts.help = true; continue; }
    if (a === '--module' || a.startsWith('--module=')) {
      const { value, next } = take(i, '--module');
      i = next;
      const codes = splitList(value);
      if (!codes.length) fail('--module 缺少模块码', 2);
      opts.modules.push(...codes);
      continue;
    }
    if (a === '--path' || a.startsWith('--path=')) {
      const { value, next } = take(i, '--path');
      i = next;
      if (!value) fail('--path 缺少路径', 2);
      opts.paths.push(value.replace(/^\.\//, ''));
      continue;
    }
    if (a === '--limit' || a.startsWith('--limit=')) {
      const { value, next } = take(i, '--limit');
      i = next;
      if (!/^\d+$/.test(value)) fail(`--limit 需为 1-${MAX_LIMIT} 的整数`, 2);
      const n = Number(value);
      if (n < 1 || n > MAX_LIMIT) fail(`--limit 需在 1-${MAX_LIMIT} 之间`, 2);
      opts.limit = n;
      continue;
    }
    fail(`未知参数：${a}\n${USAGE}`, 2);
  }
  opts.modules = [...new Set(opts.modules)];
  return opts;
}

function listGitFiles() {
  const r = spawnSync('git', ['-c', 'core.quotepath=off', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
  });
  if (r.error || r.status !== 0) {
    const why = r.error ? r.error.message : shortText(r.stderr || '', 160) || `退出码 ${r.status}`;
    return { ok: false, files: [], error: why };
  }
  const files = [...new Set(r.stdout.split('\0').filter(Boolean))]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { ok: true, files, error: null };
}

function partitionFiles(files) {
  const kept = [];
  const counts = { dot: 0, 'cc-code': 0, agents: 0, sensitive: 0 };
  for (const f of files) {
    const why = exclusion(f);
    if (why) counts[why]++;
    else kept.push(f);
  }
  return { kept, counts };
}

function modulesFromIndex() {
  let text;
  try { text = fs.readFileSync(INDEX_FILE, 'utf8'); } catch { return null; }
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(l => /^##\s.*模块表/.test(l));
  if (at < 0) return null;
  let i = at + 1;
  while (i < lines.length && !lines[i].trim().startsWith('|')) {
    if (/^#{1,3}\s/.test(lines[i]) && i > at) return null;
    i++;
  }
  if (i >= lines.length) return null;
  const rowCells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(s => s.trim());
  const header = rowCells(lines[i]);
  const col = name => header.findIndex(h => h.includes(name));
  const ci = { code: col('模块码'), name: col('名称'), deps: col('依赖'), write: col('写入路径'), status: col('状态') };
  if (Object.values(ci).some(v => v < 0)) return null;
  const modules = [];
  for (i++; i < lines.length && lines[i].trim().startsWith('|'); i++) {
    const row = rowCells(lines[i]);
    if (row.every(c => /^:?-+:?$/.test(c))) continue;
    const name = row[ci.name] || '';
    modules.push({
      code: row[ci.code] || '',
      name,
      deps: splitList(row[ci.deps]),
      write: splitList(row[ci.write]),
      status: row[ci.status] || '',
      common: COMMON_NAMES.has(name),
    });
  }
  return modules.length ? modules : null;
}

function normalizeModules(raw) {
  return raw.map(m => ({
    code: String(m.code || ''),
    name: String(m.name || ''),
    deps: Array.isArray(m.deps) ? m.deps.map(String) : splitList(m.deps),
    write: Array.isArray(m.write) ? m.write.map(String) : splitList(m.write),
    status: String(m.status || ''),
    common: m.common !== undefined ? Boolean(m.common) : COMMON_NAMES.has(String(m.name || '')),
  }));
}

function loadModules() {
  if (!fs.existsSync(INDEX_FILE)) {
    return { ok: false, modules: [], why: '缺少 .cc-code/prd/_index.md', degraded: false };
  }
  const r = spawnSync(process.execPath, [SPEC, 'modules'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
  let why = null;
  if (!r.error && r.status === 0) {
    try {
      const raw = JSON.parse(r.stdout);
      if (!Array.isArray(raw)) throw new Error('不是数组');
      return { ok: true, modules: normalizeModules(raw), why: null, degraded: false };
    } catch (e) {
      why = `输出无法解析：${e.message}`;
    }
  } else {
    why = r.error
      ? r.error.message
      : shortText(`${r.stderr || ''}${r.stdout || ''}`.split(/\r?\n/).map(s => s.trim()).find(Boolean) || '', 160) || `退出码 ${r.status}`;
  }
  const fallback = modulesFromIndex();
  if (fallback) return { ok: true, modules: fallback, why, degraded: true };
  return { ok: false, modules: [], why, degraded: false };
}

function matchPrefix(file, prefix) {
  const p = String(prefix || '').replace(/^\.\//, '');
  if (!p) return false;
  if (p.endsWith('/')) return file.startsWith(p);
  return file === p || file.startsWith(`${p}/`);
}

function ownersForPath(modules, file) {
  return modules.filter(m => m.write.some(p => matchPrefix(file, p)));
}

function ownersForPrefix(modules, prefix) {
  const direct = ownersForPath(modules, prefix);
  if (direct.length) return direct;
  return ownersForPath(modules, prefix.endsWith('/') ? prefix : `${prefix}/`);
}

function directDependents(modules) {
  const map = new Map(modules.map(m => [m.code, []]));
  for (const m of modules) {
    for (const d of m.deps) if (map.has(d)) map.get(d).push(m.code);
  }
  return map;
}

function listText(arr, cap) {
  if (!arr.length) return '（无）';
  const shown = arr.slice(0, cap);
  const rest = arr.length - shown.length;
  return `${shown.join(',')}${rest > 0 ? `（另有 ${rest} 个已截断）` : ''}`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    return;
  }

  const git = listGitFiles();
  const { kept, counts } = git.ok ? partitionFiles(git.files) : { kept: [], counts: { dot: 0, 'cc-code': 0, agents: 0, sensitive: 0 } };
  const modsRes = loadModules();
  const modules = modsRes.ok ? modsRes.modules : [];

  if (opts.modules.length) {
    if (!modsRes.ok) fail(`无法按模块筛选：${modsRes.why}`, 1);
    const known = new Set(modules.map(m => m.code));
    const unknown = opts.modules.filter(c => !known.has(c));
    if (unknown.length) fail(`模块表里没有：${unknown.join('、')}`, 1);
  }
  const moduleFilter = opts.modules;

  const pathArgs = [];
  let excludedArgs = 0;
  for (const p of opts.paths) {
    if (exclusion(p)) excludedArgs++;
    else pathArgs.push(p);
  }

  const ownerCache = new Map();
  const ownersOf = f => {
    if (!ownerCache.has(f)) ownerCache.set(f, modsRes.ok ? ownersForPath(modules, f) : []);
    return ownerCache.get(f);
  };

  let matched = kept;
  if (moduleFilter.length) {
    const want = new Set(moduleFilter);
    matched = matched.filter(f => ownersOf(f).some(m => want.has(m.code)));
  }
  if (pathArgs.length) {
    matched = matched.filter(f => pathArgs.some(p => matchPrefix(f, p)));
  } else if (opts.paths.length) {
    matched = [];
  }

  const countByCode = new Map(modules.map(m => [m.code, 0]));
  let unownedMatched = 0;
  for (const f of matched) {
    const owners = ownersOf(f);
    if (modsRes.ok && !owners.length) unownedMatched++;
    for (const m of owners) countByCode.set(m.code, (countByCode.get(m.code) || 0) + 1);
  }

  const seedSet = new Set();
  const reasons = [];
  const unowned = new Set();
  let impact = null;
  const hasScope = moduleFilter.length > 0 || opts.paths.length > 0;
  if (hasScope && modsRes.ok) {
    if (moduleFilter.length) {
      for (const code of moduleFilter) {
        seedSet.add(code);
        const m = modules.find(x => x.code === code);
        if (m && (m.common || COMMON_NAMES.has(m.name))) reasons.push('公共模块');
      }
    } else {
      for (const f of matched) {
        const owners = ownersOf(f);
        if (!owners.length) {
          unowned.add(f);
          reasons.push('无主路径');
          continue;
        }
        for (const m of owners) {
          seedSet.add(m.code);
          if (m.common || COMMON_NAMES.has(m.name)) reasons.push('公共模块');
        }
      }
      for (const p of pathArgs) {
        if (matched.some(f => matchPrefix(f, p))) continue;
        const owners = ownersForPrefix(modules, p);
        if (!owners.length) {
          unowned.add(p);
          reasons.push('无主路径');
          continue;
        }
        for (const m of owners) {
          seedSet.add(m.code);
          if (m.common || COMMON_NAMES.has(m.name)) reasons.push('公共模块');
        }
      }
    }
    const res = affected(modules, [...seedSet], reasons.length > 0);
    if (res.escalate && !reasons.length) reasons.push('存在未登记依赖或种子');
    impact = {
      seeds: [...seedSet],
      affected: res.list,
      escalate: res.escalate,
      suspended: res.suspended,
      reasons: [...new Set(reasons)],
      unowned: [...unowned],
    };
  }

  const out = [];
  out.push('项目事实索引（只读，实时重建）');
  out.push('边界：仅 Git 已跟踪与未忽略文件名，不读业务文件内容；排除点文件/点目录、.cc-code、AGENTS.md、敏感路径；不写文件、不缓存、不触发执行');
  out.push(`上限：文件显示 ${opts.limit}（--limit 1-${MAX_LIMIT}），模块显示 ${MODULE_CAP}，无主路径 ${UNOWNED_CAP}`);

  if (git.ok) {
    out.push(`排除（仅计数，不列名）：点/隐藏 ${counts.dot}、.cc-code ${counts['cc-code']}、AGENTS.md ${counts.agents}、敏感 ${counts.sensitive}`);
    const shown = Math.min(matched.length, opts.limit);
    const truncated = matched.length > shown ? 'yes' : 'no';
    out.push(`文件：total=${matched.length} shown=${shown} truncated=${truncated} unowned=${modsRes.ok ? unownedMatched : '未知'}（索引内 ${kept.length}）`);
  } else {
    out.push(`文件：不可用（${shortText(git.error)}）`);
  }

  const filterBits = [];
  if (moduleFilter.length) filterBits.push(`模块=${moduleFilter.join(',')}`);
  if (opts.paths.length) filterBits.push(`路径=${pathArgs.length ? pathArgs.join(',') : '（已排除）'}`);
  if (excludedArgs) filterBits.push(`路径参数已排除=${excludedArgs}`);
  if (filterBits.length) out.push(`筛选：${filterBits.join('；')}`);

  if (!modsRes.ok) {
    out.push(`模块：不可用（${shortText(modsRes.why)}）`);
  } else {
    const rows = moduleFilter.length ? modules.filter(m => moduleFilter.includes(m.code)) : modules;
    const shownRows = rows.slice(0, MODULE_CAP);
    const modTruncated = rows.length > shownRows.length ? 'yes' : 'no';
    if (modsRes.degraded) {
      out.push(`模块：total=${rows.length} shown=${shownRows.length} truncated=${modTruncated}（降级：直接读 _index.md 模块表，spec.mjs modules 未通过：${shortText(modsRes.why)}）`);
    } else {
      out.push(`模块：total=${rows.length} shown=${shownRows.length} truncated=${modTruncated}`);
    }
    if (shownRows.length) {
      const direct = directDependents(modules);
      out.push('| 码 | 名称 | 依赖 | 反向依赖(直接) | 写入路径 | 状态 | 文件数 |');
      out.push('| --- | --- | --- | --- | --- | --- | --- |');
      for (const m of shownRows) {
        out.push(`| ${cell(m.code)} | ${cell(m.name)} | ${cell(m.deps.join('、'))} | ${cell((direct.get(m.code) || []).join('、'))} | ${cell(m.write.join('、'))} | ${cell(m.status)} | ${countByCode.get(m.code) || 0} |`);
      }
      if (rows.length > shownRows.length) out.push(`…另有 ${rows.length - shownRows.length} 个模块已截断（模块上限 ${MODULE_CAP}）`);
    } else {
      out.push('（无匹配模块）');
    }
  }

  if (git.ok) {
    const shownFiles = matched.slice(0, opts.limit);
    out.push('文件归属：');
    if (!shownFiles.length) {
      out.push('- （无）');
    } else {
      for (const f of shownFiles) {
        const owners = ownersOf(f).map(m => m.code);
        const label = !modsRes.ok ? '?' : owners.length ? owners.join('、') : '无主';
        out.push(`- ${f} → ${label}`);
      }
      if (matched.length > shownFiles.length) {
        out.push(`…另有 ${matched.length - shownFiles.length} 个文件已截断（--limit 当前 ${opts.limit}，上限 ${MAX_LIMIT}）`);
      }
    }
  } else if (!modsRes.ok) {
    out.push('文件归属：不可用');
  }

  if (!hasScope) {
    out.push('反向影响：用 --module <码> 或 --path <路径> 按种子查询');
  } else if (!modsRes.ok) {
    out.push(`反向影响：不可用（${shortText(modsRes.why)}）`);
  } else {
    out.push('反向影响：');
    out.push(`  SEEDS=${listText(impact.seeds, MODULE_CAP)}`);
    out.push(`  AFFECTED=${listText(impact.affected, MODULE_CAP)}`);
    out.push(`  ESCALATE=${impact.escalate ? 'yes' : 'no'}`);
    if (impact.reasons.length) out.push(`  ESCALATE_REASON=${impact.reasons.join('、')}`);
    out.push(`  SUSPENDED=${listText(impact.suspended, MODULE_CAP)}`);
    if (impact.unowned.length) {
      const shownUnowned = impact.unowned.slice(0, UNOWNED_CAP);
      const rest = impact.unowned.length - shownUnowned.length;
      out.push(`  UNOWNED=${shownUnowned.join(',')}${rest > 0 ? `（另有 ${rest} 个已截断）` : ''}`);
    }
  }

  console.log(out.join('\n'));
}

main();
