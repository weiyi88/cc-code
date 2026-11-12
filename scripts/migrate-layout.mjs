#!/usr/bin/env node
/**
 * cc-code migrate-layout — 旧单文件规格迁移到目录化规格
 *
 * 用法: node migrate-layout.mjs <项目根 | .cc-code 目录 | .cc-code 目录>
 *
 * 输入（active/ 下，存在哪个迁哪个）:
 *   prd.md  ux.md  api.md  data.md
 * 输出:
 *   active/global/{prd,api,ux-flow}.md
 *   active/modules/<模块码>-<中文名>/{prd,api,data,contract}.md
 *   active/pages/<页码>-<页面名>/ux.md
 *   backup/YYYY-MM/pre-split/UNASSIGNED.md（切不出归属的原文）
 *
 * 硬门：原文四个文件的非空行多重集合，必须与迁移后产物的非空行多重集合完全相等
 *       （只允许新增 文件头 derived / 所属模块 / 契约卡三行元数据，以及空行）。
 * 校验通过后才把旧四件 mv 到 backup/YYYY-MM/superseded/（零删除）。
 *
 * 退出码: 0 成功 / noop；1 迁移失败（原文件保留、回滚到快照）；2 用法错误。
 */
import fs from 'node:fs';
import path from 'node:path';

const SOURCES = ['prd.md', 'ux.md', 'api.md', 'data.md'];
const MODULE_CODE_RE = /^[A-Z][A-Z0-9]{1,2}$/;

class MigrateError extends Error {
  constructor(reason, message) {
    super(message || reason);
    this.reason = reason;
  }
}

const args = process.argv.slice(2);
if (args.length !== 1 || args[0].startsWith('--')) {
  console.error('USAGE-ERROR 用法: node migrate-layout.mjs <项目根>');
  process.exit(2);
}

const rootArg = path.resolve(args[0]);

function resolveDomain(root) {
  const base = path.basename(root);
  if (base === '.cc-code' || base === '.cc-code') return root;
  for (const name of ['.cc-code', '.cc-code']) {
    const p = path.join(root, name);
    if (fs.existsSync(p)) return p;
  }
  if (fs.existsSync(path.join(root, 'active'))) return root;
  return null;
}

const now = new Date();
const YM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const HHMMSS = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;

const readLines = (fp) => fs.readFileSync(fp, 'utf8').split(/\r?\n/);
const nonEmpty = (line) => line.trim() !== '';
const cells = (line) => {
  const parts = line.split('|');
  parts.shift();
  parts.pop();
  return parts.map((c) => c.trim());
};
const isSeparator = (cs) => cs.length > 0 && cs.every((c) => /^:?-+:?$/.test(c));
const normalizeHeader = (h) => String(h).replace(/[*`]/g, '').trim();
const stripMarkup = (v) => String(v ?? '').replace(/[*`]/g, '').trim();
const safeSegment = (v) => {
  const s = String(v ?? '')
    .replace(/[\/\\]/g, '／')
    .replace(/:/g, '：')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s || '未命名';
};
const summaryOf = (lines) => {
  const first = lines.find(nonEmpty) || '';
  return first.replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 80) || '(空)';
};

function tablesOf(lines) {
  const tables = [];
  let cur = null;
  for (const line of lines) {
    if (/^\s*\|/.test(line)) {
      if (!cur) cur = [];
      cur.push(line);
    } else if (cur) {
      tables.push(cur);
      cur = null;
    }
  }
  if (cur) tables.push(cur);
  return tables.map((rows) => {
    const header = cells(rows[0]).map(normalizeHeader);
    const body = rows.slice(1).map(cells).filter((r) => !isSeparator(r));
    return { header, rows: body };
  });
}

function parseModuleTable(prdLines) {
  const map = new Map();
  for (const t of tablesOf(prdLines)) {
    const codeIdx = t.header.findIndex((h) => h === '模块码' || h === '模块编号');
    if (codeIdx < 0) continue;
    const nameIdx = t.header.findIndex((h) => h === '模块' || h === '模块名' || h === '中文名');
    const depIdx = t.header.findIndex((h) => h.includes('依赖'));
    const statusIdx = t.header.findIndex((h) => h.includes('状态'));
    for (const row of t.rows) {
      const code = stripMarkup(row[codeIdx]);
      if (!MODULE_CODE_RE.test(code)) continue;
      const rawName = nameIdx >= 0 ? stripMarkup(row[nameIdx]) : '';
      const name = rawName && !/^\[?待填写\]?$/.test(rawName) && !rawName.includes('[如') ? rawName : code;
      map.set(code, {
        name,
        deps: depIdx >= 0 ? stripMarkup(row[depIdx]) : '',
        status: statusIdx >= 0 ? stripMarkup(row[statusIdx]) : '',
      });
    }
    if (map.size) break;
  }
  return map;
}

const normalizeChapter = (v) => String(v ?? '').replace(/^第/, '').replace(/章$/, '').replace(/[§\s、.．]/g, '').trim();

function parsePageList(uxLines) {
  const byName = new Map();
  const byChapter = new Map();
  const rowModules = new Map();
  for (const t of tablesOf(uxLines)) {
    const codeIdx = t.header.findIndex((h) => h.includes('页码'));
    const nameIdx = t.header.findIndex((h) => h.includes('页面') || h.includes('页名'));
    if (codeIdx < 0 || nameIdx < 0) continue;
    const chapterIdx = t.header.findIndex((h) => h.includes('页章') || h === '章' || h.includes('章号'));
    const modIdx = t.header.findIndex((h) => h.includes('所属模块') || h === '模块');
    for (const row of t.rows) {
      const code = stripMarkup(row[codeIdx]);
      const name = stripMarkup(row[nameIdx]);
      if (!code || !name) continue;
      byName.set(name, code);
      if (chapterIdx >= 0) {
        const chapter = normalizeChapter(row[chapterIdx]);
        if (chapter) byChapter.set(chapter, code);
      }
      if (modIdx >= 0) rowModules.set(code, stripMarkup(row[modIdx]));
    }
  }
  return { byName, byChapter, rowModules };
}

function moduleMatch(h2Line) {
  const m = h2Line.match(/^##\s+(?:M-)?([A-Z][A-Z0-9]{1,2})(?:[.、]|\s|$)/);
  return m ? m[1] : null;
}

function apiModuleCode(heading) {
  const m = heading.match(/^#{2,3}\s+(?:M-)?([A-Z][A-Z0-9]{1,2})(?:[.、]|\s|$)/);
  if (m) return m[1];
  const backticks = [...heading.matchAll(/`([A-Z][A-Z0-9]{1,2})`/g)].map((x) => x[1]);
  return backticks.length ? backticks[0] : null;
}

function assertionCode(line) {
  let m = line.match(/A-([A-Z][A-Z0-9]{1,2})-\d+/);
  if (m) return m[1];
  m = line.match(/\bA([A-Z][A-Z0-9]{1,2})\d+\b/);
  return m ? m[1] : null;
}

function splitH2(lines) {
  const pre = [];
  const sections = [];
  let cur = null;
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      if (cur) sections.push(cur);
      cur = { heading: line, lines: [line] };
    } else if (cur) {
      cur.lines.push(line);
    } else {
      pre.push(line);
    }
  }
  if (cur) sections.push(cur);
  return { pre, sections };
}

function main() {
  const domain = resolveDomain(rootArg);
  if (!domain) throw new MigrateError('not-cc-code', `找不到 .cc-code 或 .cc-code：${rootArg}`);
  const ACTIVE = path.join(domain, 'active');
  if (!fs.existsSync(ACTIVE)) throw new MigrateError('no-active', `没有 ${ACTIVE}`);

  const present = SOURCES.filter((name) => fs.existsSync(path.join(ACTIVE, name)));
  if (!present.length) {
    console.log('MIGRATE=noop reason=already-migrated');
    return;
  }

  const globalDir = path.join(ACTIVE, 'global');
  const modulesDir = path.join(ACTIVE, 'modules');
  const pagesDir = path.join(ACTIVE, 'pages');
  const existing = (dir) => fs.existsSync(dir) && fs.readdirSync(dir).length > 0;
  if (existing(modulesDir) || existing(globalDir) || existing(pagesDir)) {
    throw new MigrateError('layout-already-exists', 'active/ 已存在目录化规格，拒绝覆盖；单文件迁移只在旧形态上运行');
  }

  const preSplit = path.join(domain, 'backup', YM, 'pre-split');
  try {
    fs.mkdirSync(preSplit, { recursive: true });
  } catch (e) {
    throw new MigrateError('snapshot-failed', `无法建立快照目录 ${preSplit}: ${e.message}`);
  }
  for (const name of present) {
    fs.copyFileSync(path.join(ACTIVE, name), path.join(preSplit, name));
  }
  console.log(`SNAPSHOT ${path.relative(domain, preSplit)}/`);

  const sourceLines = new Map();
  for (const name of present) sourceLines.set(name, readLines(path.join(ACTIVE, name)));
  const prdLines = sourceLines.get('prd.md') || [];
  const uxLines = sourceLines.get('ux.md') || [];
  const apiLines = sourceLines.get('api.md') || [];
  const dataLines = sourceLines.get('data.md') || [];

  const moduleMeta = parseModuleTable(prdLines);
  const pageList = parsePageList(uxLines);
  const moduleNames = new Map([...moduleMeta].map(([code, v]) => [code, v.name]));
  const knownCodes = new Set(moduleNames.keys());

  const plan = new Map();
  const additions = new Map();
  const unassigned = [];
  const pending = [];
  const pageHeaderDone = new Set();
  let fallbackPage = 0;

  const moduleName = (code) => moduleNames.get(code) || code;
  const moduleDir = (code) => `${code}-${safeSegment(moduleName(code))}`;
  const moduleRel = (code, kind) => `modules/${moduleDir(code)}/${kind}.md`;

  function addCount(map, key, n = 1) {
    map.set(key, (map.get(key) || 0) + n);
  }

  function addBlock(rel, lines, gap = true) {
    if (!lines.length) return;
    if (!plan.has(rel)) plan.set(rel, []);
    const arr = plan.get(rel);
    if (gap && arr.length && arr[arr.length - 1].trim() !== '') arr.push('');
    arr.push(...lines);
  }

  function ensureModule(code) {
    if (!knownCodes.has(code)) {
      knownCodes.add(code);
      if (!moduleNames.has(code)) moduleNames.set(code, code);
    }
  }

  // ── prd.md ────────────────────────────────────────────────────────────
  const prd = splitH2(prdLines);
  addBlock('global/prd.md', prd.pre, false);
  for (const sec of prd.sections) {
    const code = moduleMatch(sec.heading);
    if (code) {
      ensureModule(code);
      addBlock(moduleRel(code, 'prd'), sec.lines);
      continue;
    }
    if (/需求摘要|模块清单|全局规则|明确不做|Out of Scope|验收断言主表|断言主表/i.test(sec.heading)) {
      if (/验收断言主表|断言主表/.test(sec.heading)) {
        const globalRows = [];
        const perModule = new Map();
        for (const line of sec.lines) {
          const row = /^\s*\|/.test(line);
          const rowCode = row ? assertionCode(line) : null;
          if (rowCode) {
            ensureModule(rowCode);
            if (!perModule.has(rowCode)) perModule.set(rowCode, []);
            perModule.get(rowCode).push(line);
          } else {
            globalRows.push(line);
            const looksHeader = /断言号|编号|^\s*\|[\s:|-]+\|\s*$|^\s*\|\s*#\s*\|/.test(line);
            if (row && !looksHeader && nonEmpty(line)) pending.push(`断言无前缀：${summaryOf([line])}`);
          }
        }
        addBlock('global/prd.md', globalRows);
        for (const [rowCode, rows] of perModule) addBlock(moduleRel(rowCode, 'prd'), rows);
      } else {
        addBlock('global/prd.md', sec.lines);
      }
      continue;
    }
    unassigned.push({ summary: summaryOf(sec.lines), lines: sec.lines });
  }

  // ── ux.md ─────────────────────────────────────────────────────────────
  const ux = splitH2(uxLines);
  addBlock('global/ux-flow.md', ux.pre, false);
  for (const sec of ux.sections) {
    const pageHeading = sec.heading.match(/^##\s+(?:(.+?)、)?页面[:：]\s*(.+?)\s*$/);
    if (pageHeading) {
      const chapter = pageHeading[1] ? normalizeChapter(pageHeading[1]) : '';
      let name = pageHeading[2].trim();
      let code = null;
      const explicit = name.match(/[（(]\s*页码\s*([^）)]+)\s*[）)]/);
      if (explicit) {
        code = explicit[1].trim();
        name = name.replace(explicit[0], '').trim();
      }
      if (!code && chapter && pageList.byChapter.has(chapter)) code = pageList.byChapter.get(chapter);
      if (!code && pageList.byName.has(name)) code = pageList.byName.get(name);
      if (!code) code = `P${String(++fallbackPage).padStart(2, '0')}`;
      const dir = `${safeSegment(code)}-${safeSegment(name)}`;
      const rel = `pages/${dir}/ux.md`;
      let mods = pageList.rowModules.get(code) || '';
      if (!mods) {
        const text = sec.lines.join('\n');
        const found = [];
        for (const m of text.matchAll(/A-([A-Z][A-Z0-9]{1,2})-\d+/g)) {
          if (knownCodes.has(m[1]) && !found.includes(m[1])) found.push(m[1]);
        }
        if (!found.length) {
          for (const m of text.matchAll(/`([A-Z][A-Z0-9]{1,2})`/g)) {
            if (knownCodes.has(m[1]) && !found.includes(m[1])) found.push(m[1]);
          }
        }
        mods = found.length ? found.join(', ') : '未声明';
      }
      if (!pageHeaderDone.has(rel)) {
        const header = `> 所属模块：${mods}`;
        plan.set(rel, [header]);
        addCount(additions, header);
        pageHeaderDone.add(rel);
      }
      addBlock(rel, sec.lines);
      continue;
    }
    if (/前端形态|页面清单|跨页流转/.test(sec.heading)) {
      addBlock('global/ux-flow.md', sec.lines);
      continue;
    }
    unassigned.push({ summary: summaryOf(sec.lines), lines: sec.lines });
  }

  // ── api.md ────────────────────────────────────────────────────────────
  const api = splitH2(apiLines);
  addBlock('global/api.md', api.pre, false);
  for (const sec of api.sections) {
    const directCode = moduleMatch(sec.heading);
    if (directCode) {
      ensureModule(directCode);
      addBlock(moduleRel(directCode, 'api'), sec.lines);
      continue;
    }
    const isInterfaceList = /接口清单|接口总表|API\s*清单/i.test(sec.heading);
    let target = 'global';
    let targetCode = null;
    let buffer = [sec.heading];

    const flush = () => {
      if (target === 'module') addBlock(moduleRel(targetCode, 'api'), buffer);
      else if (target === 'unassigned') unassigned.push({ summary: summaryOf(buffer), lines: buffer });
      else addBlock('global/api.md', buffer);
      buffer = [];
    };

    for (const line of sec.lines.slice(1)) {
      if (/^###\s+/.test(line)) {
        flush();
        const code = apiModuleCode(line);
        if (code) {
          ensureModule(code);
          target = 'module';
          targetCode = code;
        } else {
          target = isInterfaceList ? 'unassigned' : 'global';
          targetCode = null;
        }
        buffer = [line];
      } else {
        buffer.push(line);
      }
    }
    flush();
  }

  // ── data.md ───────────────────────────────────────────────────────────
  if (dataLines.length) {
    const data = splitH2(dataLines);
    if (data.pre.some(nonEmpty)) {
      addBlock('global/prd.md', data.pre);
      pending.push(`data 前言：${summaryOf(data.pre)}`);
    }
    for (const sec of data.sections) {
      const code = moduleMatch(sec.heading);
      if (code) {
        ensureModule(code);
        addBlock(moduleRel(code, 'data'), sec.lines);
      } else {
        addBlock('global/prd.md', sec.lines);
        pending.push(`data 未归属：${summaryOf(sec.lines)}`);
      }
    }
  }

  // ── contract.md：只写三行元数据（D4 允许新增的唯一元数据）────────────
  for (const code of knownCodes) {
    const hasAny = [...plan.keys()].some((rel) => rel.startsWith(`modules/${moduleDir(code)}/`));
    if (!hasAny) continue;
    const rel = moduleRel(code, 'contract');
    if (plan.has(rel)) continue;
    const meta = moduleMeta.get(code) || {};
    const lines = [
      `> 职责：${moduleName(code)}`,
      '> 对外提供：—',
      `> 依赖模块：${meta.deps || '—'}`,
    ];
    plan.set(rel, lines);
    for (const line of lines) addCount(additions, line);
  }

  // ── 写盘（先写产物，再跑硬门；失败时整体回滚）───────────────────────
  const preExisted = {
    global: fs.existsSync(globalDir),
    modules: fs.existsSync(modulesDir),
    pages: fs.existsSync(pagesDir),
    unassigned: fs.existsSync(path.join(preSplit, 'UNASSIGNED.md')),
  };

  const unassignedRel = path.join(preSplit, 'UNASSIGNED.md');
  let unassignedLines = [];
  if (unassigned.length) {
    for (const block of unassigned) {
      if (unassignedLines.length && unassignedLines[unassignedLines.length - 1].trim() !== '') unassignedLines.push('');
      unassignedLines.push(...block.lines);
    }
  }

  try {
    for (const [rel, lines] of plan) {
      const fp = path.join(ACTIVE, rel);
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      fs.writeFileSync(fp, `${lines.join('\n')}\n`, 'utf8');
    }
    if (unassignedLines.length) fs.writeFileSync(unassignedRel, `${unassignedLines.join('\n')}\n`, 'utf8');

    // D4 硬门
    const srcCounter = new Map();
    for (const name of present) {
      for (const line of sourceLines.get(name)) {
        if (nonEmpty(line)) addCount(srcCounter, line);
      }
    }
    const outCounter = new Map();
    const countFile = (fp) => {
      for (const line of readLines(fp)) if (nonEmpty(line)) addCount(outCounter, line);
    };
    for (const rel of plan.keys()) countFile(path.join(ACTIVE, rel));
    if (unassignedLines.length) countFile(unassignedRel);
    for (const [line, n] of additions) {
      const left = (outCounter.get(line) || 0) - n;
      if (left > 0) outCounter.set(line, left);
      else outCounter.delete(line);
    }

    const missing = [];
    const extra = [];
    for (const [line, n] of srcCounter) {
      const got = outCounter.get(line) || 0;
      if (got < n) missing.push(`${n - got}× ${line.trim().slice(0, 100)}`);
    }
    for (const [line, n] of outCounter) {
      const want = srcCounter.get(line) || 0;
      if (n > want) extra.push(`${n - want}× ${line.trim().slice(0, 100)}`);
    }
    if (missing.length || extra.length) {
      console.log(`DIFF missing=${missing.length} extra=${extra.length}`);
      for (const line of missing.slice(0, 10)) console.log(`  MISSING ${line}`);
      for (const line of extra.slice(0, 10)) console.log(`  EXTRA ${line}`);
      throw new MigrateError('line-multiset-mismatch', '非空行多重集合不相等');
    }
  } catch (err) {
    rollback();
    throw err;
  }

  function rollback() {
    const failed = path.join(domain, 'backup', YM, `failed-split-${HHMMSS}`);
    const moveOut = (src, name) => {
      if (!fs.existsSync(src)) return;
      fs.mkdirSync(failed, { recursive: true });
      fs.renameSync(src, path.join(failed, name));
    };
    const moveTree = (srcDir, relPrefix) => {
      if (!fs.existsSync(srcDir)) return;
      for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        const src = path.join(srcDir, entry.name);
        const rel = path.join(relPrefix, entry.name);
        if (entry.isDirectory()) {
          moveTree(src, rel);
        } else {
          const dest = path.join(failed, rel);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.renameSync(src, dest);
        }
      }
    };
    if (!preExisted.global) moveOut(globalDir, 'global');
    else moveTree(globalDir, 'global');
    if (!preExisted.modules) moveOut(modulesDir, 'modules');
    else moveTree(modulesDir, 'modules');
    if (!preExisted.pages) moveOut(pagesDir, 'pages');
    else moveTree(pagesDir, 'pages');
    if (!preExisted.unassigned) moveOut(unassignedRel, 'UNASSIGNED.md');
    for (const name of present) {
      const snap = path.join(preSplit, name);
      const live = path.join(ACTIVE, name);
      if (fs.existsSync(snap) && !fs.existsSync(live)) fs.copyFileSync(snap, live);
    }
  }

  // D3 输出未归属清单
  for (const block of unassigned) console.log(`UNASSIGNED ${block.summary}`);
  for (const p of pending) console.log(`PENDING ${p}`);

  // D5 旧四件归位（校验通过后才动）
  const superseded = path.join(domain, 'backup', YM, 'superseded');
  fs.mkdirSync(superseded, { recursive: true });
  for (const name of present) {
    let dest = path.join(superseded, name);
    if (fs.existsSync(dest)) dest = path.join(superseded, `${name}.${HHMMSS}`);
    fs.renameSync(path.join(ACTIVE, name), dest);
    console.log(`SUPERSEDED active/${name} -> ${path.relative(domain, dest)}`);
  }

  console.log(`MIGRATE=ok files=${plan.size} unassigned=${unassigned.length}`);
}

try {
  main();
} catch (err) {
  const reason = err instanceof MigrateError ? err.reason : 'unexpected-error';
  console.log(`MIGRATE=fail reason=${reason}`);
  if (err && err.message && err.message !== reason) console.log(`  ${err.message}`);
  process.exit(1);
}