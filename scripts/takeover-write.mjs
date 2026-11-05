#!/usr/bin/env node
/**
 * cc-code takeover — 把事实逐行写进 active/（零 LLM、零 npm 依赖）
 *
 * 用法: node takeover-write.mjs <project_root> <out_dir> [--check]
 * 读:   <out_dir>/facts.json
 * 写:   .cc-code/active/{api,data,project,ux,design,prd}.md 内的「事实区块」
 *
 * 事实区块 = 一对标记围起来的内容，脚本只重写区块内部，区块外（写者补的业务语义）一个字不碰：
 *     <!-- cc-code:facts:<名字> begin -->
 *     ……脚本生成的表格……
 *     <!-- cc-code:facts:<名字> end -->
 * 区块不存在 → 插入到该文件第一个「## 」二级标题之前的最合适位置（见 ANCHOR）；
 * 区块被写者删了/改了 → 下次运行整块写回（复核阶段用 --check 只比对不写，返回退出码 5）。
 * 每行都带 file:line 出处；不写任何总数、覆盖率之类的统计。
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || '.');
const out = path.resolve(process.argv[3] || path.join(root, '.cc-code/.takeover'));
const CHECK = process.argv.includes('--check');
const A = path.join(root, '.cc-code/active');
const facts = JSON.parse(fs.readFileSync(path.join(out, 'facts.json'), 'utf8'));
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const loc = (s) => (s && s.length ? s.slice(0, 2).map((x) => `${x.file}${x.line ? ':' + x.line : ''}`).join('<br>') : '—');
const code = (s) => '`' + String(s ?? '').replace(/`/g, "'") + '`';
const tag = (n, side) => `<!-- cc-code:facts:${n} ${side} -->`;
const VIA = { static: '静态', runtime: '运行时', 'static+runtime': '静态＋运行时' };

const blocks = {};

blocks.api = {
  file: 'api.md',
  anchor: /^##\s*一、/m,
  title: '接口清单（事实，脚本从代码取得；业务含义由 architect 在区块外补充）',
  body: () => {
    const biz = facts.endpoints.filter((e) => !e.auto);
    const rows = biz.map((e) => `| ${e.method} | ${code(e.path)} | ${esc(e.summary || e.handler || '')} | ${VIA[e.via] || e.via} | ${loc(e.sources)} | ${esc(e.note || '')} |`);
    const dyn = facts.dynamic.filter((d) => /路径不是字面量|路由/.test(d.why));
    return [
      '| 方法 | 路径 | 名称 | 取证来源 | 代码位置 | 备注 |', '| :--- | :--- | :--- | :--- | :--- | :--- |', ...rows,
      ...(dyn.length ? ['', '**动态写法（路径不是字面量，运行时未取到时需 architect 读这几处代码补全）**', '', '| 代码位置 | 说明 |', '| :--- | :--- |', ...dyn.map((d) => `| ${d.file}:${d.line} | ${esc(d.why)} |`)] : []),
    ].join('\n');
  },
};

blocks.data = {
  file: 'data.md',
  anchor: /^##\s*一[、.]/m,
  title: '数据表清单（事实，脚本从迁移文件 / 模型 / 数据库实况取得）',
  body: () => {
    if (!facts.tables.length) return '本项目未发现数据表。';
    const out_ = [];
    for (const t of facts.tables) {
      out_.push(`**${code(t.name)}**（${VIA[t.via] || t.via}；${loc(t.sources)}${t.model ? '；模型 ' + t.model : ''}）`, '', '| 字段 | 类型 | 主键 | 非空 | 外键 |', '| :--- | :--- | :--- | :--- | :--- |');
      const fk = new Map((t.foreignKeys || []).map((f) => [f.col, `${f.table}.${f.ref}`]));
      for (const c of t.columns) out_.push(`| ${c.name} | ${esc(c.type)} | ${c.pk ? '✓' : ''} | ${c.notnull ? '✓' : ''} | ${fk.get(c.name) || ''} |`);
      out_.push('');
    }
    return out_.join('\n').trimEnd();
  },
};

blocks.project = {
  file: 'project.md',
  anchor: /^##\s*一[、.]/m,
  title: '技术栈与运行事实（事实，脚本从依赖清单 / 代码取得）',
  body: () => {
    const l = [];
    l.push(`| 项 | 内容 |`, `| :--- | :--- |`, `| 识别的框架 | ${facts.meta.frameworks.join('、') || '—'} |`);
    if (facts.commands.length) l.push('', '**启动 / 构建 / 测试命令**', '', '| 名称 | 命令 | 出处 |', '| :--- | :--- | :--- |', ...facts.commands.map((c) => `| ${esc(c.name)} | ${code(c.cmd)} | ${c.file}${c.line ? ':' + c.line : ''} |`));
    if (facts.env.length) l.push('', '**环境变量**', '', '| 变量 | 默认值（示例文件） | 读取位置 |', '| :--- | :--- | :--- |', ...facts.env.map((e) => `| ${code(e.name)} | ${esc(e.default ?? '')} | ${loc(e.sources)} |`));
    if (facts.deps.length) l.push('', '**依赖**', '', '| 包 | 版本 | 出处 |', '| :--- | :--- | :--- |', ...facts.deps.map((d) => `| ${esc(d.name)}${d.dev ? '（dev）' : ''} | ${esc(d.version)} | ${d.file} |`));
    if (facts.modules.length) l.push('', '**模块（按目录与真实 import 依赖聚类）**', '', '| 模块 | 文件数 | 依赖 |', '| :--- | :--- | :--- |', ...facts.modules.map((m) => `| ${code(m.name)} | ${m.files} | ${m.dependsOn.map(code).join('、') || '—'} |`));
    return l.join('\n');
  },
};

blocks.ux = {
  file: 'ux.md',
  anchor: /^##\s*一[、.]/m,
  title: '页面清单（事实，脚本从路由与浏览器实测取得；交互五态与布局说明由 uiux 在区块外补充）',
  body: () => {
    const uxp = new Map((facts.ux?.pages || []).map((p) => [p.path, p]));
    const rows = facts.pages.map((p) => {
      const u = uxp.get(p.path);
      const reqs = u ? [...new Set(u.requests.map((r) => `${r.method} ${r.path}`))].slice(0, 6).map(code).join('<br>') : '—';
      const links = u ? [...new Set(u.links.filter((l) => l.from === p.path).map((l) => l.to))].slice(0, 6).map(code).join('、') : '—';
      return `| ${code(p.path)} | ${esc(u?.title || '')} | ${p.framework} | ${p.file}${p.line ? ':' + p.line : ''} | ${reqs} | ${links || '—'} |`;
    });
    return ['| 路由 | 页面标题 | 框架 | 代码位置 | 发起的接口 | 跳转到 |', '| :--- | :--- | :--- | :--- | :--- | :--- |', ...rows].join('\n');
  },
};

blocks.design = {
  file: 'design.md',
  anchor: /^##\s*1\.|^##\s*一[、.]/m,
  title: '设计变量实况（事实，脚本从样式文件与浏览器实际渲染取得）',
  body: () => {
    const l = [];
    const tk = facts.ux?.designTokens;
    if (tk) {
      const sec = (name, arr, f) => arr?.length && l.push(`**${name}**`, '', '| 值 | 出现次数 |', '| :--- | :--- |', ...arr.slice(0, 12).map((x) => `| ${f ? f(x) : code(x.value)} | ${x.count} |`), '');
      sec('颜色（实际渲染频次）', tk.colors); sec('字体', tk.fonts); sec('字号', tk.sizes); sec('圆角', tk.radii); sec('阴影', tk.shadows); sec('间距', tk.spacing);
    }
    if (facts.designVars.length) l.push('**样式文件中声明的变量**', '', '| 变量 | 值 | 出处 |', '| :--- | :--- | :--- |', ...facts.designVars.slice(0, 150).map((v) => `| ${code(v.name)} | ${code(v.value)} | ${v.file}:${v.line} |`));
    return l.length ? l.join('\n') : '本项目未发现设计变量（无前端或未使用样式变量）。';
  },
};

blocks.prd = {
  file: 'prd.md',
  anchor: /^##\s*一、/m,
  title: '模块与入口清单（事实，脚本从目录与依赖聚类取得；业务规则与验收断言由 pm 在区块外补充，来自代码反推的标「逆向·待确认」）',
  body: () => {
    const byMod = new Map(facts.modules.map((m) => [m.name, { m, eps: [], pgs: [] }]));
    const modOf = (file) => facts.modules.map((m) => m.name).filter((n) => n === '(root)' ? !file.includes('/') : file === n || file.startsWith(n + '/')).sort((a, b) => b.length - a.length)[0] || '(root)';
    for (const e of facts.endpoints.filter((x) => !x.auto)) { const f = e.sources[0]?.file; if (f) byMod.get(modOf(f))?.eps.push(e); }
    for (const p of facts.pages) byMod.get(modOf(p.file))?.pgs.push(p);
    const rows = [...byMod.values()].map(({ m, eps, pgs }) => `| ${code(m.name)} | ${m.files} | ${eps.map((e) => `${e.method} ${e.path}`).slice(0, 8).map(code).join('<br>') || '—'} | ${pgs.map((p) => code(p.path)).slice(0, 6).join('、') || '—'} |`);
    return ['| 模块（目录） | 文件数 | 对外接口 | 页面 |', '| :--- | :--- | :--- | :--- |', ...rows].join('\n');
  },
};

function render(name) {
  const b = blocks[name];
  return [tag(name, 'begin'), `> **${b.title}**`, '> ⚠️ 本区块由 init 脚本从代码生成，**写者只能在区块外补充语义，不得删改本区块内任何一行**；重跑 init 会整块重写。', '', b.body(), '', tag(name, 'end')].join('\n');
}

let changed = 0, drift = 0;
for (const [name, b] of Object.entries(blocks)) {
  const fp = path.join(A, b.file);
  if (!fs.existsSync(fp)) continue;
  let text = fs.readFileSync(fp, 'utf8');
  const re = new RegExp(`${tag(name, 'begin').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${tag(name, 'end').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
  const fresh = render(name);
  let next;
  if (re.test(text)) next = text.replace(re, () => fresh);
  else {
    const m = b.anchor.exec(text);
    next = m ? text.slice(0, m.index) + fresh + '\n\n' + text.slice(m.index) : text.trimEnd() + '\n\n' + fresh + '\n';
  }
  if (next !== text) { drift++; if (!CHECK) { fs.writeFileSync(fp, next); changed++; } }
}
if (CHECK) { console.log(`WRITE-CHECK drift=${drift}`); process.exit(drift ? 5 : 0); }
console.log(`WRITE blocks_rewritten=${changed}`);
