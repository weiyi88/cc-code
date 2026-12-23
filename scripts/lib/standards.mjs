import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const PENDING_REL = '.cc-code/.runtime/pending-plan.md';
export const STANDARDS_REL = '.cc-code/.runtime/standards.md';
export const STANDARDS_TITLE = '# 检测标准';
export const APPROVAL_MODE = 'single-v1';
export const LEGACY_NOTICE = '旧 3.0.0 待批任务只冻结了草案，未获执行授权，不能自动升级执行；请运行 state.mjs reset 后重新规划并确认一次需求';
const INDEX = '_index.md';

export function sha256(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

function read(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

function canonical(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').replace(/\n+$/, '');
}

function oneLine(v) {
  return String(v ?? '').replace(/\r?\n/g, ' ').trim();
}

function cell(v) {
  return oneLine(v).replace(/\|/g, '｜');
}

export function projectId(root) {
  let real = path.resolve(root);
  try { real = fs.realpathSync(real); } catch {}
  return `p-${sha256(real).slice(0, 12)}`;
}

export function projectLabel(root) {
  let real = path.resolve(root);
  try { real = fs.realpathSync(real); } catch {}
  return path.basename(real) || real;
}

export function inputHash(root) {
  const prdDir = path.join(root, '.cc-code', 'prd');
  let names = [];
  try { names = fs.readdirSync(prdDir).filter(n => n.endsWith('.md')).sort(); } catch { names = []; }
  const h = crypto.createHash('sha256');
  for (const n of names) {
    h.update(`prd/${n}\0`);
    h.update(read(path.join(prdDir, n)) || '');
    h.update('\0');
  }
  const design = read(path.join(root, '.cc-code', 'design.md'));
  if (design !== null) {
    h.update('design.md\0');
    h.update(design);
    h.update('\0');
  }
  return h.digest('hex');
}

function cells(line) {
  const t = line.trim();
  if (!t.startsWith('|')) return null;
  return t.replace(/^\|/, '').replace(/\|$/, '').split('|').map(s => s.trim());
}

function isSeparator(row) {
  return row.every(c => /^:?-{2,}:?$/.test(c));
}

function parseIndexText(text) {
  const lines = String(text || '').split(/\r?\n/);
  const at = lines.findIndex(l => /^##\s.*模块表/.test(l));
  if (at < 0) return [];
  let i = at + 1;
  while (i < lines.length && !lines[i].trim().startsWith('|')) {
    if (/^#{1,3}\s/.test(lines[i])) return [];
    i++;
  }
  if (i >= lines.length) return [];
  const header = cells(lines[i]) || [];
  const col = name => header.findIndex(h => h.includes(name));
  const ci = { code: col('模块码'), name: col('名称'), write: col('写入路径'), status: col('状态') };
  let j = i + 1;
  if (j < lines.length && cells(lines[j]) && isSeparator(cells(lines[j]))) j++;
  const mods = [];
  for (; j < lines.length; j++) {
    const c = cells(lines[j]);
    if (!c) break;
    if (isSeparator(c)) continue;
    if (ci.code < 0) break;
    const code = c[ci.code] || '';
    if (!code) continue;
    mods.push({ code, name: c[ci.name] || '', write: c[ci.write] || '', status: c[ci.status] || '' });
  }
  return mods;
}

function parseModuleText(text, code) {
  const lines = String(text || '').split(/\r?\n/);
  const features = [];
  const asserts = [];
  let current = null;
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) { inFence = !inFence; continue; }
    if (inFence) continue;
    if (/^##\s/.test(l)) { current = null; continue; }
    const fm = l.match(/^###\s+(F-[A-Za-z0-9]+-\d+)\s*(.*)$/);
    if (fm) {
      current = { id: fm[1], title: fm[2].trim(), asserts: [] };
      features.push(current);
      continue;
    }
    if (/^###\s/.test(l)) { current = null; continue; }
    const c = cells(l);
    if (!c || !/^A-[A-Za-z0-9]+-\d+$/.test(c[0] || '')) continue;
    const a = {
      id: c[0],
      scene: c[1] || '',
      pre: c[2] || '',
      act: c[3] || '',
      expect: c[4] || '',
      feature: current && current.id,
    };
    asserts.push(a);
    if (current) current.asserts.push(a);
  }
  return { features, asserts };
}

export function parsePlanText(text) {
  const meta = {};
  for (const [key, re] of [['chain', /^链路[：:]\s*(\S+)/m], ['exec', /^执行[：:]\s*(\S+)/m], ['frontend', /^前端改动[：:]\s*(\S+)/m]]) {
    const m = String(text || '').match(re);
    meta[key] = m ? m[1] : '';
  }
  const title = (String(text || '').match(/^#\s+(.+)$/m) || [])[1] || '';
  const files = [];
  const re = /<!--\s*cc-code:file\s+(\S+)\s*-->\r?\n([\s\S]*?)<!--\s*cc-code:end\s*-->/g;
  let m;
  while ((m = re.exec(String(text || '')))) files.push({ path: m[1], content: m[2].replace(/\s+$/, '') + '\n' });
  return { meta, title: title.trim(), files };
}

function readPrdFiles(root) {
  const dir = path.join(root, '.cc-code', 'prd');
  const files = new Map();
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => n.endsWith('.md')); } catch { names = []; }
  for (const n of names) files.set(n, read(path.join(dir, n)) || '');
  return files;
}

function detailFromFiles(files) {
  const out = new Map();
  const mods = parseIndexText(files.get(INDEX) || '');
  for (const m of mods) {
    const names = [...files.keys()].filter(n => n !== INDEX && n.startsWith(`${m.code}-`)).sort();
    const file = names[0] || '';
    const pm = file ? parseModuleText(files.get(file), m.code) : { features: [], asserts: [] };
    out.set(m.code, { ...m, file, features: pm.features, asserts: pm.asserts });
  }
  return out;
}

function assertText(a) {
  return [a.scene, a.pre, a.act, a.expect].join('|');
}

function entryOf(mod, a, kind, featureMap, old) {
  const feat = featureMap.get(a.feature) || featureMap.get(old?.feature);
  return {
    kind,
    code: mod.code,
    moduleName: mod.name,
    moduleFile: mod.file,
    id: a.id,
    featureId: a.feature || old?.feature || '',
    featureTitle: feat ? feat.title : '',
    scene: a.scene,
    pre: a.pre,
    act: a.act,
    expect: a.expect,
    oldExpect: old ? old.expect : '',
  };
}

export function collectDiff(root, planText) {
  const plan = parsePlanText(planText);
  const beforeFiles = readPrdFiles(root);
  const afterFiles = new Map(beforeFiles);
  for (const f of plan.files) {
    if (f.path.startsWith('prd/')) afterFiles.set(f.path.slice(4), f.content);
  }
  const before = detailFromFiles(beforeFiles);
  const after = detailFromFiles(afterFiles);
  const touched = new Set(plan.files
    .filter(f => f.path.startsWith('prd/') && path.basename(f.path) !== INDEX)
    .map(f => path.basename(f.path).split('-')[0]));
  const changed = [];
  const inherited = [];
  for (const [code, am] of after) {
    const bm = before.get(code) || { code, name: am.name, file: am.file, features: [], asserts: [] };
    const oldA = new Map(bm.asserts.map(a => [a.id, a]));
    const newA = new Map(am.asserts.map(a => [a.id, a]));
    const newF = new Map(am.features.map(f => [f.id, f]));
    const oldF = new Map(bm.features.map(f => [f.id, f]));
    if (!touched.has(code)) {
      for (const a of am.asserts) inherited.push(entryOf(am, a, 'inherited', newF, null));
      continue;
    }
    for (const a of am.asserts) {
      const old = oldA.get(a.id);
      if (!old) changed.push(entryOf(am, a, 'added', newF, null));
      else if (assertText(old) !== assertText(a)) changed.push(entryOf(am, a, 'changed', newF, old));
      else inherited.push(entryOf(am, a, 'inherited', newF, null));
    }
    for (const old of bm.asserts) {
      if (!newA.has(old.id)) changed.push(entryOf({ ...bm, name: am.name || bm.name, file: am.file || bm.file }, old, 'removed', oldF, old));
    }
  }
  const counts = {
    added: changed.filter(x => x.kind === 'added').length,
    changed: changed.filter(x => x.kind === 'changed').length,
    removed: changed.filter(x => x.kind === 'removed').length,
    inherited: inherited.length,
  };
  const empty = changed.length === 0;
  const blocked = counts.added + counts.changed + counts.inherited === 0;
  return { plan, before, after, touched, changed, inherited, counts, empty, blocked };
}

function parseMarker(text) {
  const all = [...String(text || '').matchAll(/<!--\s*cc-code:standards\s+([\s\S]*?)-->/g)];
  if (!all.length) return null;
  const raw = all[all.length - 1][1].trim();
  const out = {};
  let version = '';
  for (const part of raw.split(/\s+/)) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i)] = part.slice(i + 1);
    else if (part && !version) version = part;
  }
  if (!out.v && version) out.v = version;
  return out.v ? out : null;
}

export function parseStandardsMarker(text) {
  return parseMarker(text);
}

function changedBlock(x) {
  const where = `${x.code} ${x.moduleName || ''}`.trim();
  const feat = `${x.featureId || ''} ${x.featureTitle || ''}`.trim();
  const kind = { added: '新增', changed: '修改', removed: '删除' }[x.kind];
  const lines = [
    `### ${x.id}｜${kind}｜${where}${feat ? ` / ${feat}` : ''}`,
    '',
    `- 场景：${oneLine(x.scene)}`,
    `- 前置：${oneLine(x.pre)}`,
    `- 操作：${oneLine(x.act)}`,
  ];
  if (x.kind === 'changed') {
    lines.push(`- 原预期：${oneLine(x.oldExpect)}`);
    lines.push(`- 本次预期：${oneLine(x.expect)}`);
  } else if (x.kind === 'added') {
    lines.push(`- 本次预期：${oneLine(x.expect)}`);
  } else {
    lines.push(`- 原预期：${oneLine(x.oldExpect)}`);
    lines.push('- 处理：本次不再验收该断言；对应检测脚本不再登记，不计通过或失败。');
    lines.push('');
    return lines;
  }
  lines.push(`- 通过条件：在「${oneLine(x.pre)}」下执行「${oneLine(x.act)}」后，实际结果满足「${oneLine(x.expect)}」`);
  lines.push(`- 失败条件：实际结果不满足「${oneLine(x.expect)}」，或出现报错、无法完成「${oneLine(x.act)}」`);
  lines.push('');
  return lines;
}

function inheritedSections(inherited) {
  if (!inherited.length) return ['（当前没有历史断言可继承。）', ''];
  const out = [];
  let currentCode = null;
  for (const x of inherited) {
    if (x.code !== currentCode) {
      if (currentCode !== null) out.push('');
      currentCode = x.code;
      out.push(`### ${x.code} ${x.moduleName || ''}`.trim());
      out.push('');
    }
    out.push(`- ${x.id}｜场景：${oneLine(x.scene)}｜前置：${oneLine(x.pre)}｜操作：${oneLine(x.act)}｜预期：${oneLine(x.expect)}`);
  }
  out.push('');
  return out;
}

export function buildStandards(root, opts = {}) {
  const diff = collectDiff(root, opts.planText || '');
  const meta = diff.plan.meta;
  const pid = opts.project || projectId(root);
  const label = projectLabel(root);
  const taskId = opts.taskId || '';
  const chain = opts.chain || meta.chain || '';
  const exec = opts.exec || meta.exec || '';
  const frontend = opts.frontend || meta.frontend || '';
  const pendingHash = opts.pendingHash || '';
  const baseHash = opts.inputHash || inputHash(root);
  const title = diff.plan.title || '未命名确认包';
  const files = diff.plan.files.map(f => f.path).join('、') || '—';
  const { counts } = diff;

  const lines = [
    STANDARDS_TITLE,
    '',
    `> 任务：${oneLine(title)}。需求已由开发者一次确认。脚本从冻结稿逐条提取标准并重算核定，供检测员制定测试和独立验收。可用 state.mjs standards 只读查看。`,
    '',
    '| 项 | 内容 |',
    '| --- | --- |',
    `| 任务 | ${cell(taskId)} |`,
    `| 项目 | ${cell(`${label}（${pid}）`)} |`,
    `| 链路 | ${cell(chain)} |`,
    `| 执行 | ${cell(exec)} |`,
    `| 前端改动 | ${cell(frontend)} |`,
    `| 变更文件 | ${cell(files)} |`,
    `| 允许修改的业务路径 | ${cell([...diff.after.values()].filter(m => m.status === '待开发').map(m => `${m.code}：${m.write}`).join('；') || '无')} |`,
    `| 回归范围 | 待开发模块和直接、间接使用者；公共或归属不明时扩大到所有非挂起模块。挂起：${cell([...diff.after.values()].filter(m => m.status === '挂起').map(m => m.code).join('、') || '无')} |`,
    `| 冻结草案 | SHA-256 \`${cell(pendingHash)}\`（原文已保护，应用时只用原文；本页不是原草案） |`,
    `| 断言统计 | 新增 ${counts.added} 条 / 修改 ${counts.changed} 条 / 删除 ${counts.removed} 条；历史回归继承 ${counts.inherited} 条 |`,
    '',
    '## 一、变更断言逐条标准',
    '',
    '> 每条都列出真实预期与通过 / 失败条件，不是摘要指纹。通过 = 按「操作」执行后实际结果满足本次预期；失败 = 不满足本次预期、出现报错或无法完成操作。',
    '',
  ];
  if (!diff.changed.length) {
    lines.push('（本次没有新增、修改或删除的断言。）', '');
  } else {
    for (const x of diff.changed) lines.push(...changedBlock(x));
  }

  lines.push('## 二、历史回归继承', '');
  lines.push(`> 以下断言本次未变更，检测时作为历史回归继承，不重写预期。共 ${counts.inherited} 条。`, '');
  lines.push(...inheritedSections(diff.inherited));

  lines.push('## 三、空变更处理', '');
  lines.push('> 规则：变更断言为 0 条时，不虚构新断言，验收标准 = 历史回归继承的断言；若历史回归也为 0 条，则没有任何可执行检测标准，禁止执行，必须回到规划补充断言。', '');
  lines.push(`- 本次变更断言：${diff.changed.length} 条（新增 ${counts.added} / 修改 ${counts.changed} / 删除 ${counts.removed}）`);
  lines.push(`- 本次历史回归继承：${counts.inherited} 条`);
  if (diff.blocked) lines.push('- 本次判定：空变更且没有历史回归可继承，没有可执行检测标准，核定不通过；请回到规划补充断言。');
  else if (diff.empty) lines.push(`- 本次判定：本次为空变更，不新增标准，按历史回归继承的 ${counts.inherited} 条执行。`);
  else lines.push('- 本次判定：有变更断言，按第一节与第二节执行。');
  lines.push('');

  if (frontend === '有') {
    const design = diff.plan.files.find(f => f.path === 'design.md')?.content ?? read(path.join(root, '.cc-code', 'design.md'));
    lines.push('### 前端独立验收（另计，不以功能通过代替）', '',
      '按本次原型和下列视觉规格，在每个受影响页面分别实测 390×844 和 1440×900。核对可见元素、排列、相对位置、尺寸、间距（坐标及尺寸允许 1 CSS px 舍入误差）、颜色及其他指定样式（计算值一致）。',
      '涉及交互、加载和异常状态时按断言真实操作并核对状态。逐图独立审阅设计还原与遮挡、溢出；缺浏览器、实测、截图或复核回执均不通过。', '',
      '#### 本次视觉规格', '', ...(design ? design.trim().split(/\r?\n/).map(line => `> ${line}`) : ['以已确认的页面原型和模块要求为准，不另设视觉数值。']), '');
  }
  lines.push('## 四、核定与拒绝规则', '');
  lines.push('- Agent 内部核定，不需要开发者审批标准。');
  lines.push('- 脚本核对完整正文：正文改写或截断（漂移）、项目不符、链路不符、任务重放、冻结草案被改动，一律拒绝，不写入任何业务文件、不生成执行参数。');
  lines.push('- 核定通过后才写入需求、存档并生成执行参数。检测员先按标准制定正式测试与适用的视觉方案，工作流内部预检通过后才开发或修复。');
  lines.push('');

  const core = `${lines.join('\n').replace(/\n+$/, '')}\n`;
  const digest = sha256(core);
  const marker = `<!-- cc-code:standards v1 taskId=${taskId} project=${pid} chain=${chain} exec=${exec} pending=${pendingHash} base=${baseHash} digest=${digest} -->\n`;
  const body = `${core}\n${marker}`;
  return {
    body,
    meta: { v: 'v1', taskId, project: pid, chain, exec, pending: pendingHash, base: baseHash, digest },
    diff,
    counts,
    empty: diff.empty,
    blocked: diff.blocked,
  };
}

function loadFrozen(root, state) {
  const reasons = [];
  const pid = projectId(root);
  if (!state || state.stage !== 'standards') {
    reasons.push(`阶段不符或重放：当前阶段是「${state?.stage || '未知'}」，只有「检测标准核定中」才能使用冻结标准`);
  }
  if (state && state.project && state.project !== pid) {
    reasons.push(`错误项目：当前项目标识 ${pid} 与任务冻结时的 ${state.project} 不一致；请在本任务所属项目内核定`);
  }
  if (!state || !state.taskId) {
    reasons.push('冻结任务信息缺失：状态里没有 taskId，拒绝使用可能是重放的检测标准');
  }
  if (!state || !state.project) {
    reasons.push('冻结任务信息缺失：状态里没有项目标识，拒绝使用可能是错误项目的检测标准');
  }
  if (state && (!state.pendingHash || !state.standardsHash || !state.inputHash || !state.pendingExec)) {
    reasons.push('冻结校验信息缺失：状态里缺少原草案 / 检测标准 / 需求基线 / 执行命令摘要，拒绝继续');
  }
  const pending = read(path.join(root, PENDING_REL));
  if (pending === null) reasons.push(`冻结草案缺失：读不到 ${PENDING_REL}，请重新提交需求确认包`);
  else if (state && state.pendingHash && sha256(pending) !== state.pendingHash) {
    reasons.push('冻结草案被改动：待应用原文与需求确认时不一致，拒绝继续');
  }
  const ih = inputHash(root);
  if (state && state.inputHash && ih !== state.inputHash) {
    reasons.push('漂移：冻结草案后需求目录或设计文件发生变化，请重新从需求确认包开始');
  }
  let built = null;
  let planMeta = null;
  if (pending !== null && state && state.taskId) {
    planMeta = parsePlanText(pending).meta;
    built = buildStandards(root, {
      taskId: state.taskId,
      project: state.project || pid,
      chain: state.chain || planMeta.chain,
      exec: state.pendingExec || planMeta.exec,
      frontend: planMeta.frontend,
      pendingHash: state.pendingHash || sha256(pending),
      inputHash: state.inputHash || ih,
      planText: pending,
    });
  }
  const stored = read(path.join(root, STANDARDS_REL));
  if (stored === null) reasons.push(`检测标准存档缺失：读不到 ${STANDARDS_REL}`);
  else if (state && state.standardsHash && sha256(stored) !== state.standardsHash) {
    reasons.push('检测标准存档被改动：与脚本冻结时的摘要不一致');
  }
  if (stored !== null && built && canonical(stored) !== canonical(built.body)) {
    reasons.push('冻结的检测标准与脚本重算结果不一致，请重新从需求确认包开始');
  }
  return { reasons, pid, pending, planMeta, built, stored, ih };
}

export function frozenStandards(root, state) {
  if (state?.pendingApplied && ['executing', 'checking', 'done', 'blocked'].includes(state.stage)) {
    // 应用后需求基线已经变更，只校验冻结正文与当前任务的绑定，不从新基线反推旧标准。
    const body = read(path.join(root, STANDARDS_REL));
    const meta = parseMarker(body);
    if (!body || sha256(body) !== state.standardsHash) return { ok: false, reasons: ['检测标准存档缺失或被改动'] };
    if (!meta || !state.taskId || state.project !== projectId(root) || meta.project !== state.project ||
        meta.taskId !== state.taskId || meta.chain !== state.chain || meta.exec !== state.exec ||
        meta.pending !== state.pendingHash || meta.base !== state.inputHash) {
      return { ok: false, reasons: ['检测标准与当前项目、任务、链路或冻结稿不一致'] };
    }
    return { ok: true, body, meta };
  }
  const c = loadFrozen(root, state);
  if (c.reasons.length) return { ok: false, reasons: c.reasons };
  return { ok: true, body: c.stored, meta: parseMarker(c.stored) };
}

export function verifyStandards(root, text, state) {
  const c = loadFrozen(root, state);
  const reasons = [...c.reasons];
  if (!state || state.stage !== 'standards') {
    return { ok: false, reasons, meta: null };
  }
  if (!c.pending || !c.built) return { ok: false, reasons: [...new Set(reasons)], meta: null };

  const m = parseMarker(text);
  if (!m) {
    if (canonical(text) === canonical(c.pending) || /^#\s*确认包\b/m.test(String(text || '')) || String(text || '').includes('<!-- cc-code:file')) {
      reasons.push('拒绝跳过：需求确认包不能代替脚本生成的完整检测标准');
    } else {
      reasons.push('检测标准正文不完整：缺少脚本标准标记，可能被截断、改写，或不是脚本生成的检测标准');
    }
  } else {
    if (m.taskId !== (state.taskId || '')) {
      reasons.push(`重放或错误任务：标准所属任务 ${m.taskId || '-'} 与当前任务 ${state.taskId || '-'} 不一致`);
    }
    if (m.project !== c.pid || (state.project && m.project !== state.project)) {
      reasons.push(`错误项目：标准所属项目 ${m.project || '-'} 与当前项目 ${c.pid} 不一致`);
    }
    if (m.chain !== state.chain || (c.planMeta && c.planMeta.chain && m.chain !== c.planMeta.chain)) {
      reasons.push(`错误链路：标准所属链路 ${m.chain || '-'} 与当前链路 ${state.chain || '-'} 不一致`);
    }
    const expectExec = state.pendingExec || (c.planMeta && c.planMeta.exec) || '';
    if (m.exec !== expectExec || (c.planMeta && c.planMeta.exec && m.exec !== c.planMeta.exec)) {
      reasons.push(`错误链路：标准执行命令 ${m.exec || '-'} 与冻结草案的 ${expectExec || '-'} 不一致`);
    }
    if (state.pendingHash && m.pending !== state.pendingHash) {
      reasons.push('冻结原文摘要不符：检测标准引用的草案摘要与冻结原文不一致');
    }
    if (state.inputHash && m.base !== state.inputHash) {
      reasons.push('漂移：检测标准所基于的需求目录摘要与冻结时不一致');
    }
  }

  if (canonical(text) !== canonical(c.built.body)) {
    reasons.push('漂移：核定正文与脚本生成的检测标准不完全一致');
  }
  if (c.built.blocked) {
    reasons.push('空变更且没有历史回归断言：没有可执行的检测标准，拒绝执行');
  }
  return { ok: !reasons.length, reasons: [...new Set(reasons)], meta: m, expected: c.built.body, built: c.built };
}

export function verifyPendingPlan(root, text, state) {
  const reasons = [];
  if (state?.stage === 'standards' && state.approvalMode !== APPROVAL_MODE) reasons.push(LEGACY_NOTICE);
  if (!state || state.stage !== 'standards') {
    reasons.push(`当前阶段是「${state?.stage || '未知'}」，禁止在非「检测标准核定中」阶段应用确认包`);
  }
  const pid = projectId(root);
  if (state && state.project && state.project !== pid) {
    reasons.push(`错误项目：当前项目标识 ${pid} 与任务冻结时的 ${state.project} 不一致`);
  }
  if (!state || !state.pendingHash || !state.inputHash) {
    reasons.push('冻结校验信息缺失：状态里缺少原草案或需求基线摘要，拒绝应用');
  }
  const pending = read(path.join(root, PENDING_REL));
  if (pending === null) reasons.push(`冻结草案缺失：读不到 ${PENDING_REL}`);
  else {
    if (state && state.pendingHash && sha256(pending) !== state.pendingHash) {
      reasons.push('冻结草案被改动：待应用原文与需求确认时不一致');
    }
    if (canonical(text) !== canonical(pending)) {
      reasons.push('待应用文本与冻结草案原文不一致：只能应用需求确认冻结的原文');
    }
  }
  if (state && state.inputHash && inputHash(root) !== state.inputHash) {
    reasons.push('漂移：冻结草案后需求目录或设计文件发生变化');
  }
  return { ok: !reasons.length, reasons: [...new Set(reasons)] };
}

export function verifyPendingFile(root, file, state) {
  const text = read(file);
  if (text === null) return { ok: false, reasons: [`读不到待应用文件：${file}`] };
  return verifyPendingPlan(root, text, state);
}
