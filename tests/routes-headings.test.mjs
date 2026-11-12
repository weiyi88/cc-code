#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const routes = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'context-routes.json'), 'utf8'));

let pass = 0;
const fails = [];
const check = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fails.push(name); console.log(`FAIL ${name}${detail ? '  ' + detail : ''}`); }
};

const headingsOf = (text) => [...text.matchAll(/^(#{1,6})\s*(.+?)\s*$/gm)].map((m) => ({ level: m[1].length, text: m[2] }));

function resolves(headings, sel) {
  let from = 0;
  let end = headings.length;
  for (const want of sel.path) {
    const idx = headings.findIndex((h, i) => i >= from && i < end && h.text.endsWith(want));
    if (idx < 0) return false;
    from = idx + 1;
    const lvl = headings[idx].level;
    let next = headings.length;
    for (let i = from; i < headings.length; i++) if (headings[i].level <= lvl) { next = i; break; }
    end = next;
  }
  return true;
}

const missing = [];
const missingFiles = [];
let checked = 0;
const cache = new Map();

for (const [pack, entries] of Object.entries(routes.packs)) {
  for (const entry of entries) {
    const src = entry.source;
    if (!src || src === '__input__') continue;
    const source = routes.sources[src];
    if (!source || !source.path) continue;
    for (const p of source.paths || [source.path]) {
      const abs = path.join(ROOT, p);
      if (!fs.existsSync(abs)) continue;
      if (!cache.has(abs)) cache.set(abs, headingsOf(fs.readFileSync(abs, 'utf8')));
      const headings = cache.get(abs);
      for (const sel of entry.sections || []) {
        if (!sel.path) continue;
        checked++;
        if (!resolves(headings, sel)) missing.push(`${pack} → ${src}:${p} → ${sel.path.join(' > ')}`);
      }
      break;
    }
  }
}

check('所有 path 选择器都能命中标题', missing.length === 0, missing.slice(0, 5).join('\n    '));
check('至少检查了 30 个选择器', checked >= 30, `checked=${checked}`);

const declared = Object.values(routes.sources).flatMap((s) => s.paths || [s.path]).filter(Boolean);
const existing = declared.filter((p) => fs.existsSync(path.join(ROOT, p)));
const pluginDeclared = Object.values(routes.sources).filter((s) => s.root === 'plugin').flatMap((s) => s.paths || [s.path]).filter(Boolean);
const pluginExisting = pluginDeclared.filter((p) => fs.existsSync(path.join(ROOT, p)));
check('插件侧路由来源全部存在', pluginDeclared.length > 0 && pluginExisting.length === pluginDeclared.length,
  `${pluginExisting.length}/${pluginDeclared.length}；项目侧 ${existing.length}/${declared.length} 按设计不在插件仓库`);

console.log(`\nRESULT pass=${pass} fail=${fails.length} selectors=${checked}`);
if (fails.length) { console.log(fails.map((f) => 'FAILED: ' + f).join('\n')); process.exit(1); }