import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const text = v => typeof v === 'string' && v.trim().length > 0;
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const only = (v, keys) => object(v) && Object.keys(v).every(k => keys.includes(k));
const screens = new Map([[390, 844], [1440, 900]]);

export function visualCases(raw) {
  if (!raw) throw new Error('缺少视觉检测方案');
  const cases = JSON.parse(raw);
  if (!Array.isArray(cases) || !cases.length) throw new Error('视觉检测场景不能为空');
  const paths = new Map();
  for (const c of cases) {
    if (!only(c, ['path', 'width', 'actions', 'targets']) || !screens.has(c.width) || !text(c.path) || !/^\/(?![\/\\])/.test(c.path) || /[\s\\]/.test(c.path)) throw new Error('需要站内路径和 390 / 1440 视口');
    if (!paths.has(c.path)) paths.set(c.path, new Set());
    paths.get(c.path).add(c.width);
    if (c.actions !== undefined && (!Array.isArray(c.actions) || c.actions.some(a => !(only(a, ['click']) && text(a.click)) && !(only(a, ['fill', 'value']) && text(a.fill) && typeof a.value === 'string')))) throw new Error('视觉交互仅支持 click 或 fill + value');
    if (!Array.isArray(c.targets) || !c.targets.length) throw new Error('缺少视觉实测目标');
    for (const t of c.targets) {
      if (!only(t, ['selector', 'styles', 'box', 'above', 'leftOf']) || !text(t.selector)) throw new Error('视觉目标需要唯一选择器');
      if (t.styles !== undefined && (!object(t.styles) || Object.entries(t.styles).some(([k, v]) => !/^[a-z-]+$/.test(k) || !text(v)))) throw new Error('样式必须是 CSS 属性和预期值');
      if (t.box !== undefined && (!only(t.box, ['x', 'y', 'width', 'height']) || !Object.values(t.box).every(Number.isFinite))) throw new Error('布局预期必须为像素数值');
      if (['above', 'leftOf'].some(k => k in t && !text(t[k])) || !(Object.keys(t.styles || {}).length || Object.keys(t.box || {}).length || t.above || t.leftOf)) throw new Error('每个视觉目标须有样式、尺寸或相对位置预期');
    }
  }
  if ([...paths.values()].some(widths => widths.size !== screens.size)) throw new Error('每个页面须覆盖 390 和 1440 两个视口');
  return cases;
}

async function measure(page, selector, styles = {}) {
  const el = page.locator(selector);
  await el.waitFor({ state: 'visible' });
  return el.evaluate((node, properties) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const css = getComputedStyle(node);
    return { box: { x, y, width, height }, styles: Object.fromEntries(properties.map(k => [k, css.getPropertyValue(k)])) };
  }, Object.keys(styles));
}

export async function capture(page, c, base) {
  const checkOrigin = () => {
    if (new URL(page.url()).origin !== new URL(base).origin) throw new Error('视觉检测离开应用');
  };
  checkOrigin();
  for (const a of c.actions || []) {
    if (a.click) await page.locator(a.click).click();
    else await page.locator(a.fill).fill(a.value);
    checkOrigin();
  }
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const targets = [];
  for (const t of c.targets) {
    const actual = await measure(page, t.selector, t.styles);
    const { box, styles } = actual;
    const failures = [];
    for (const [k, v] of Object.entries(t.styles || {})) if (styles[k] !== v) failures.push(k);
    for (const [k, v] of Object.entries(t.box || {})) if (Math.abs(box[k] - v) > 1) failures.push(k);
    for (const key of ['above', 'leftOf']) {
      if (!t[key]) continue;
      const other = (await measure(page, t[key])).box;
      actual[key] = other;
      if (key === 'above' ? box.y + box.height > other.y + 1 : box.x + box.width > other.x + 1) failures.push(key);
    }
    targets.push({ expected: t, actual, failures });
  }
  return targets;
}

export async function runVisual(runtime, raw, inputHash, output) {
  const cases = visualCases(raw);
  const lib = await import(pathToFileURL(path.join(runtime, '../test/check/check-lib.mjs')).href);
  const dir = fs.mkdtempSync(path.join(runtime, 'visual.'));
  const folder = path.basename(dir);
  await lib.run(async () => {
    const shots = [];
    for (const c of cases) {
      const viewport = { width: c.width, height: screens.get(c.width) };
      const p = await lib.page(c.path, { viewport });
      const targets = await capture(p, c, lib.BASE);
      lib.expect(new URL(p.url()).origin === new URL(lib.BASE).origin, '当前应用', '离开应用');
      const png = await p.screenshot({ fullPage: true, type: 'png', animations: 'disabled' });
      const file = `${shots.length + 1}.png`;
      fs.writeFileSync(path.join(dir, file), png, { flag: 'wx', mode: 0o600 });
      shots.push({ file, hash: hash(png), path: c.path.split(/[?#]/)[0], viewport, targets });
      await p.close();
    }
    const receipt = hash(JSON.stringify({ folder, inputHash, shots }));
    const body = JSON.stringify({ folder, inputHash, shots, receipt }, null, 2);
    fs.writeFileSync(path.join(dir, 'index.json'), body, { flag: 'wx', mode: 0o600 });
    const passed = shots.every(s => s.targets.every(t => !t.failures.length));
    fs.writeFileSync(output, JSON.stringify({ folder, digest: hash(body), count: shots.length, passed }), { flag: 'wx' });
    lib.expect(passed, '视觉实测符合标准', `不符，详见 ${folder}/index.json`);
  });
}

export function verifyVisual(runtime, gate, receipt) {
  const v = gate.visual;
  if (!v?.passed || !/^visual\.[a-zA-Z0-9_-]+$/.test(v.folder)) throw new Error('视觉实测缺失或未通过');
  const dir = path.join(runtime, v.folder);
  const body = fs.readFileSync(path.join(dir, 'index.json'), 'utf8');
  if (hash(body) !== v.digest) throw new Error('视觉证据已变化');
  const j = JSON.parse(body);
  if (j.inputHash !== gate.inputHash || j.folder !== v.folder || j.shots.length !== v.count || !v.count || !receipt || receipt !== j.receipt) throw new Error('缺少本轮独立视觉复核回执');
  for (const [i, shot] of j.shots.entries()) {
    if (shot.file !== `${i + 1}.png` || hash(fs.readFileSync(path.join(dir, shot.file))) !== shot.hash) throw new Error('截图已变化');
  }
}
