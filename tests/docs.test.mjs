#!/usr/bin/env node
/**
 * 文档一致性自测 — 版本号 / skill 元数据 / 数量 / 死链 / 旧模型词（零依赖）
 * 用法: node tests/docs.test.mjs   全过打印 PASS，任一失败非零退出。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));

let pass = 0;
const failures = [];
function check(name, cond) {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { failures.push(name); console.log(`FAIL ${name}`); }
}

function section(text, prefix) {
  const start = text.indexOf(prefix);
  if (start < 0) return '';
  const rest = text.slice(start + prefix.length);
  const end = rest.search(/\n## /);
  return end < 0 ? rest : rest.slice(0, end);
}

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  return m ? m[1] : '';
}

function linksOf(text) {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((h) => !/^(https?:|mailto:|#)/.test(h))
    .map((h) => h.split('#')[0])
    .filter(Boolean);
}

const skillDirs = fs.readdirSync(path.join(ROOT, 'skills'))
  .filter((d) => fs.statSync(path.join(ROOT, 'skills', d)).isDirectory());

const missingName = skillDirs.filter((d) => {
  const file = path.join(ROOT, 'skills', d, 'SKILL.md');
  return !fs.existsSync(file) || !/^name:\s*\S+/m.test(frontmatter(fs.readFileSync(file, 'utf8')));
});
check('所有 skills/*/SKILL.md 有 name 字段', missingName.length === 0);

const plugin = JSON.parse(read('.claude-plugin/plugin.json'));
const handbook = read('templates/cc-code-README.md');
const handbookVersion = handbook.match(/（cc-code ([0-9][0-9.]*)）/);
check('模板头部版本 == plugin.json version', !!handbookVersion && handbookVersion[1] === plugin.version);
check('init.sh 的 sed 正则可匹配模板头部', /（cc-code [0-9][0-9.]*）/.test(handbook));

const en = read('README.en.md');
check('README.en.md 无旧批准模型词',
  !/approve\s*(①|②)|approve twice|plan\s*→\s*you approve|you approve/i.test(en));

const linkSources = ['README.md', 'docs/ARCHITECTURE.md', 'docs/CONTEXT.md', 'docs/PROFILE.md'];
const dead = [];
for (const src of linkSources) {
  if (!exists(src)) continue;
  const base = path.posix.dirname(src);
  for (const href of linksOf(read(src))) {
    const target = href.startsWith('./') ? path.join(base, href.slice(2)) : path.join(base, href);
    if (!exists(target)) dead.push(`${src} → ${href}`);
  }
}
check('README/docs 无死链', dead.length === 0);

const proseFiles = skillDirs.map((d) => `skills/${d}/SKILL.md`)
  .concat(fs.readdirSync(path.join(ROOT, 'agents'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => `agents/${f}`));
check('skills/agents 无「只提示 plan-uiux」旧措辞',
  !proseFiles.some((f) => /只提示[^\n]*plan-uiux/.test(read(f))));

const readme = read('README.md');
const skillRows = (section(readme, '## Skill 一览').match(/^\| `[a-z0-9_-]+` \|/gm) || []).length;
check('README Skill 表行数 == skills 目录数', skillRows === skillDirs.length);
const agentRows = (section(readme, '## Agent').match(/^\| `[a-z0-9_-]+` \|/gm) || []).length;
const agentFiles = fs.readdirSync(path.join(ROOT, 'agents')).filter((f) => f.endsWith('.md')).length;
check('README Agent 表行数 == agents 文件数', agentRows === agentFiles);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(failures.map((f) => `FAILED: ${f}`).join('\n'));
  process.exit(1);
}