#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const [, , srcArg, dstArg] = process.argv;
if (!srcArg || !dstArg) {
  console.error('用法: node inject-constitution.mjs <源 CLAUDE.md> <目标 CLAUDE.md>');
  process.exit(2);
}

const BEGIN = '<!-- CONSTITUTION:BEGIN -->';
const END = '<!-- CONSTITUTION:END -->';

const src = fs.readFileSync(srcArg, 'utf8');
const dst = fs.readFileSync(dstArg, 'utf8');

const s = src.indexOf(BEGIN);
const e = src.indexOf(END);
if (s < 0 || e < 0 || e < s) {
  console.error(`源文件缺少宪法标记: ${srcArg}`);
  process.exit(1);
}

const body = src.slice(s + BEGIN.length, e).trim();
const block = `${BEGIN}\n${body}\n${END}`;

const ds = dst.indexOf(BEGIN);
const de = dst.indexOf(END);
if (ds < 0 || de < 0 || de < ds) {
  console.error(`目标文件缺少宪法标记: ${dstArg}`);
  process.exit(1);
}

const out = dst.slice(0, ds) + block + dst.slice(de + END.length);
if (out === dst) process.exit(0);
fs.writeFileSync(dstArg, out);
console.log(`已注入宪法: ${path.basename(dstArg)}（${body.split('\n').length} 行）`);
