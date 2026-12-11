import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tempProject, node, write, S, PLUGIN } from './helpers.mjs';
import { scanText } from '../scripts/lib/comments.mjs';

const CLI = S('comments.mjs');
const lines = (text, ext, opts) => scanText(text, ext, opts).map(r => r.line);

function findTs() {
  const dirs = [PLUGIN, '/opt/homebrew/lib/node_modules', '/usr/local/lib/node_modules'];
  const g = spawnSync('npm', ['root', '-g'], { encoding: 'utf8' });
  if (g.status === 0 && g.stdout.trim()) dirs.push(g.stdout.trim());
  for (const d of dirs) {
    try {
      const req = createRequire(path.join(d, 'x.js'));
      return { ts: req('typescript'), dir: path.dirname(req.resolve('typescript/package.json')) };
    } catch {}
  }
  return null;
}
const TS = findTs();
const SCANNERS = [['内置', undefined], ...(TS ? [['typescript', { ts: TS.ts }]] : [])];

const gitc = (d, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: d, encoding: 'utf8' });

for (const [name, opts] of SCANNERS) {
  test(`JS（${name}）：字符串、模板字符串里的 URL 与 // 不报`, () => {
    const src = [
      "const a = 'http://a.b';",
      'const b = "//cdn.example.com/x.js";',
      'const c = `see // here ${a + `//${b}`} and /* not */`;',
      "const d = 'it\\'s // fine';",
    ].join('\n');
    assert.deepEqual(scanText(src, 'js', opts), []);
  });

  test(`JS（${name}）：正则字面量与除法`, () => {
    const src = [
      'const r = /\\/\\//g;',
      'const d = a / b / c;',
      'x = /a*b/.test(s);',
      'const k = [/"/, /`/, /[/]/];',
      'const e = s.replace(/\\/\\*/g, "");',
      'return /\\/\\//.test(u);',
    ].join('\n');
    assert.deepEqual(scanText(src, 'js', opts), []);
    assert.deepEqual(lines('const d = a / b; // c', 'js', opts), [1]);
  });

  test(`JSX（${name}）：文本里的 // 不报，{/* x */} 报`, () => {
    const src = [
      'export default function A() {',
      '  return (',
      '    <div className="a//b" data-x={`//${1}`}>',
      '      <p>a // b</p>',
      '      {/* x */}',
      '      <>http://c.d</>',
      '    </div>',
      '  );',
      '}',
    ].join('\n');
    assert.deepEqual(lines(src, 'jsx', opts), [5]);
    assert.deepEqual(lines(src, 'tsx', opts), [5]);
    assert.deepEqual(lines('const f = <T,>(x: T) => x;\nconst g = <A>t // u</A>;\n// real', 'tsx', opts), [3]);
  });

  test(`JS（${name}）：块注释跨行取起始行，行注释与行尾注释都报`, () => {
    const src = ['const a = 1;', '/*', ' * 多行', ' */', 'const b = 2; // 行尾', '// 整行'].join('\n');
    assert.deepEqual(scanText(src, 'ts', opts), [
      { line: 2, text: '/*' },
      { line: 5, text: 'const b = 2; // 行尾' },
      { line: 6, text: '// 整行' },
    ]);
  });

  test(`JS（${name}）：指令白名单不报`, () => {
    const src = [
      '#!/usr/bin/env node',
      '// eslint-disable-next-line no-console',
      '/* eslint-disable */',
      '// @ts-expect-error',
      '// @ts-nocheck',
      '/// <reference types="x" />',
      "const m = import(/* webpackChunkName: \"a\" */ './a');",
      "const n = import(/* @vite-ignore */ u);",
      '// prettier-ignore',
      '/* istanbul ignore next */',
      '/* c8 ignore next */',
      '/** @jsxImportSource preact */',
      '// biome-ignore lint: x',
    ].join('\n');
    assert.deepEqual(scanText(src, 'ts', opts), []);
    assert.deepEqual(lines('//#region a\n//#endregion\n/** @license MIT */', 'js', opts), [1, 2, 3]);
  });

  test(`HTML 家族（${name}）：<!-- --> 与 <script> / <style> 内容`, () => {
    const html = [
      '<!DOCTYPE html>',
      '<!-- c -->',
      '<a href="http://x.y/">x // y</a>',
      '<script>',
      "  const u = 'http://a';",
      '  // c',
      '</script>',
      '<style>a { background: url(http://x/y.png) } /* s */</style>',
    ].join('\n');
    assert.deepEqual(lines(html, 'html', opts), [2, 6, 8]);
    const vue = [
      '<template>',
      '  <p>{{ a }} // 文本</p>',
      '</template>',
      '<script setup lang="ts">',
      'const x: number = 1 // t',
      '</script>',
      '<style lang="scss">',
      '// s',
      '</style>',
    ].join('\n');
    assert.deepEqual(lines(vue, 'vue', opts), [5, 8]);
    assert.deepEqual(lines('<!-- svelte-ignore a11y-click-events-have-key-events -->\n<button on:click={() => n > 1}>x</button>', 'svelte', opts), []);
  });
}

test('JS：判断不了的 / 当除号，且同一行不报', () => {
  assert.deepEqual(lines('const q = (a) / 2 // c', 'js'), []);
  assert.deepEqual(lines('if (x) {}\n/\\/\\//.test(s)', 'js'), []);
  assert.deepEqual(lines('const q = (a) / 2\n// c', 'js'), [2]);
});

test('CSS 家族：url(http://x) 不报，/* c */ 报；scss / less 另有 //', () => {
  assert.deepEqual(lines('a { background: url(http://x); content: "/* no */" }\n/* c */', 'css'), [2]);
  assert.deepEqual(lines('a { b: c } // css 里不是注释', 'css'), []);
  assert.deepEqual(lines('a { background: url(http://x); b: "//x" }\n// c\n$x: 1; // d', 'scss'), [2, 3]);
  assert.deepEqual(lines('@a: url(//cdn/x.png);\n// c', 'less'), [2]);
  assert.deepEqual(lines('/* stylelint-disable */\na{}', 'css'), []);
});

test('Shell：$#、${#arr[@]}、引号里的 #、shebang 不报，# c 报', () => {
  const src = [
    '#!/usr/bin/env bash',
    'echo $#',
    'echo ${#arr[@]}',
    'echo ${var#pat} ${var##*/}',
    'echo "a # b"',
    "echo 'c # d'",
    'x=a#b',
    '# c',
    'echo e # f',
    'cat <<EOF',
    '# 这是 heredoc 内容',
    'EOF',
    '# shellcheck disable=SC2086',
  ].join('\n');
  assert.deepEqual(scanText(src, 'sh'), [{ line: 8, text: '# c' }, { line: 9, text: 'echo e # f' }]);
  assert.deepEqual(lines('echo $#\n# c', 'bash'), [2]);
  assert.deepEqual(lines('echo ${#a}\n  # c', 'zsh'), [2]);
});

test("Python：'#' 不报、# c 报、# type: int 不报、三引号字符串不报", () => {
  const src = [
    '#!/usr/bin/env python3',
    '# -*- coding: utf-8 -*-',
    "s = '#'",
    'x = 1  # c',
    'y = []  # type: list',
    'def f():',
    '    """文档 # 不报',
    '    # 也不报"""',
    '    return 1#d',
    'z = 1  # noqa: E501',
  ].join('\n');
  assert.deepEqual(lines(src, 'py'), [4, 9]);
});

test('YAML 与 Ruby', () => {
  const yml = ['a: "x # y"', "b: it's # c", 'run: |', '  echo # 块内容', '  # 块内容', "d: 'q''s # no'", '# top', 'e: a#b'].join('\n');
  assert.deepEqual(lines(yml, 'yml'), [2, 7]);
  assert.deepEqual(lines(yml, 'yaml'), [2, 7]);
  const rb = ['# frozen_string_literal: true', 'x = "a #{b} # c"', '=begin', 'block', '=end', 'y = 1 # d', 's = <<~EOS', '  # 内容', 'EOS'].join('\n');
  assert.deepEqual(lines(rb, 'rb'), [3, 6]);
});

test('其它扩展名返回空数组；行文本去空白并截断到 80 字符', () => {
  assert.deepEqual(scanText('// x\n# y', 'md'), []);
  assert.deepEqual(scanText('// x', 'go'), []);
  const long = `    const v = 1 // ${'x'.repeat(100)}`;
  const [r] = scanText(long, 'js');
  assert.equal(r.text.length, 80);
  assert.ok(r.text.startsWith('const v = 1 //'));
});

function project() {
  const d = tempProject({ init: false });
  write(d, 'src/a.js', "const a = 'http://x';\n// a 注释\nexport default a;\n");
  write(d, 'src/b.ts', 'export const b = 1;\n');
  write(d, 'src/types.d.ts', '// 生成的声明\nexport {};\n');
  write(d, 'src/x.min.js', '/* min */\n');
  write(d, 'node_modules/p/i.js', '// dep\n');
  write(d, '.cc-code/test/A-LG-1.mjs', 'const x = 1;\n// 检测脚本注释\n');
  write(d, '.cc-code/prd/LG-登录.md', '<!-- 需求 -->\n');
  write(d, '.cc-code/scripts/x.mjs', '// 不扫\n');
  write(d, '.claude/x.js', '// 不扫\n');
  write(d, 'dist/out.js', '// 产物\n');
  return d;
}

test('CLI：默认扫 git ls-files + 未跟踪文件；.cc-code/test 扫，.cc-code/prd 等不扫；输出格式与退出码', () => {
  const d = project();
  const r = node('comments.mjs', ['--root', d], os.tmpdir());
  assert.equal(r.code, 1);
  assert.equal(r.out, 'COMMENT .cc-code/test/A-LG-1.mjs:2 // 检测脚本注释\nCOMMENT src/a.js:2 // a 注释\nCOMMENTS=2\n');
  fs.writeFileSync(path.join(d, 'src/a.js'), "export default 'http://x';\n");
  fs.writeFileSync(path.join(d, '.cc-code/test/A-LG-1.mjs'), 'export {};\n');
  const ok = node('comments.mjs', [], d);
  assert.equal(ok.code, 0);
  assert.equal(ok.out, 'COMMENTS=ok\n');
});

test('CLI：CC_ROOT 指定项目根；给文件参数只扫这些文件', () => {
  const d = project();
  const r = spawnSync('node', [CLI], { cwd: os.tmpdir(), env: { ...process.env, CC_ROOT: d }, encoding: 'utf8' });
  assert.match(r.stdout, /COMMENTS=2/);
  const f = node('comments.mjs', ['--root', d, 'src/b.ts', 'src/a.js'], os.tmpdir());
  assert.equal(f.out, 'COMMENT src/a.js:2 // a 注释\nCOMMENTS=1\n');
  assert.equal(node('comments.mjs', ['--root', d, 'src/b.ts'], os.tmpdir()).out, 'COMMENTS=ok\n');
});

test('CLI --base：已跟踪文件只报新增行，块注释只要有一行新增就报，未跟踪文件全文', () => {
  const d = tempProject({ init: false });
  write(d, 'src/a.js', 'const a = 1;\n// 旧注释\n/*\n旧块\n*/\nexport default a;\n');
  gitc(d, 'add', '-A');
  gitc(d, 'commit', '-qm', 'base');
  const base = gitc(d, 'rev-parse', 'HEAD').trim();
  write(d, 'src/a.js', 'const a = 1;\n// 旧注释\n/*\n旧块\n新增一行\n*/\nexport default a; // 新注释\nconst b = 2;\n');
  write(d, 'src/new.js', '// 未跟踪\n');
  write(d, '.cc-code/test/A-1.mjs', '// 检测\n');
  const r = node('comments.mjs', ['--root', d, '--base', base], os.tmpdir());
  assert.equal(r.code, 1);
  assert.equal(r.out, 'COMMENT .cc-code/test/A-1.mjs:1 // 检测\nCOMMENT src/a.js:3 /*\nCOMMENT src/a.js:7 export default a; // 新注释\nCOMMENT src/new.js:1 // 未跟踪\nCOMMENTS=4\n');
  gitc(d, 'add', '-A');
  gitc(d, 'commit', '-qm', 'next');
  write(d, 'src/a.js', 'const a = 1;\n// 旧注释\n/*\n旧块\n新增一行\n*/\nexport default a; // 新注释\nconst b = 3;\n');
  assert.equal(node('comments.mjs', ['--root', d, '--base', 'HEAD'], os.tmpdir()).out, 'COMMENTS=ok\n');
});

test('CLI --base 失败：写 stderr 并退回扫描全部文件', () => {
  const d = project();
  const r = spawnSync('node', [CLI, '--root', d, '--base', 'no-such-ref'], { encoding: 'utf8' });
  assert.match(r.stderr, /git diff no-such-ref 失败/);
  assert.match(r.stdout, /COMMENTS=2\n$/);
  assert.equal(r.status, 1);
});

test('CLI：不是 git 仓库时递归遍历，跳过 node_modules / dist / build 等', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-nogit-'));
  write(d, 'a.py', 'x = 1  # c\n');
  write(d, 'node_modules/p/i.js', '// dep\n');
  write(d, 'build/o.js', '// out\n');
  write(d, 'coverage/o.js', '// out\n');
  write(d, '.next/o.js', '// out\n');
  write(d, '.cc-code/test/t.sh', 'echo 1 # t\n');
  write(d, '.cc-code/prd/x.sh', '# 不扫\n');
  write(d, 'package-lock.json', '{}\n');
  const r = node('comments.mjs', ['--root', d], os.tmpdir());
  assert.equal(r.out, 'COMMENT .cc-code/test/t.sh:1 echo 1 # t\nCOMMENT a.py:1 x = 1  # c\nCOMMENTS=2\n');
});

test('CLI：项目根能解析到 typescript 时用它精确解析', { skip: !TS && '本机没有 typescript' }, () => {
  const d = tempProject({ init: false });
  fs.mkdirSync(path.join(d, 'node_modules'), { recursive: true });
  fs.symlinkSync(TS.dir, path.join(d, 'node_modules', 'typescript'));
  write(d, 'src/q.js', 'export const q = (a) / 2 // c\n');
  assert.equal(node('comments.mjs', ['--root', d], os.tmpdir()).out, 'COMMENT src/q.js:1 export const q = (a) / 2 // c\nCOMMENTS=1\n');
  fs.rmSync(path.join(d, 'node_modules', 'typescript'));
  assert.equal(node('comments.mjs', ['--root', d], os.tmpdir()).out, 'COMMENTS=ok\n');
});
