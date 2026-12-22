import test from 'node:test';
import assert from 'node:assert/strict';
import { capture, visualCases } from '../scripts/lib/visual.mjs';

const cases = [390, 1440].map(width => ({ path: '/search', width, actions: [{ fill: 'input', value: 'test' }, { click: 'button' }],
  targets: [{ selector: 'button', styles: { color: 'rgb(1, 2, 3)' }, box: { width: 80 }, above: 'footer', leftOf: 'aside' }] }));

test('视觉方案仅接受站内路径、双视口、可执行交互及明确预期', () => {
  const parse = list => visualCases(JSON.stringify(list));
  assert.deepEqual(parse(cases), cases);
  for (const invalid of [null, [], [cases[0]], [...cases, { ...cases[0], path: '/other' }]]) assert.throws(() => parse(invalid));
  for (const patch of [{ path: '//outside.invalid/' }, { path: '/\\outside.invalid' }, { path: 'https://outside.invalid' },
    { width: 1024 }, { actions: [{ run: 'arbitrary' }] }, { actions: [{ fill: 'input' }] }, { targets: [] },
    { targets: [{ selector: 'button' }] }, { targets: [{ selector: 'button', styles: { color: '' } }] },
    { targets: [{ selector: 'button', box: { width: '80%' } }] }]) {
    assert.throws(() => parse(cases.map(c => ({ ...c, ...patch }))));
  }
});

const base = 'http://localhost:3000';
function fixture(width, url = base) {
  const actions = [];
  const page = { url: () => url, evaluate: async () => {}, locator: selector => ({
    click: async () => actions.push(selector), fill: async value => actions.push(value), waitFor: async () => {},
    evaluate: async () => ({ box: { x: selector === 'aside' ? 80 : 0, y: selector === 'footer' ? 30 : 0, width, height: 31 },
      styles: { color: 'rgb(1, 2, 3)' } }),
  }) };
  return { page, actions };
}

test('实测按 1 CSS px 容差和计算颜色比较，离开应用不得填写', async () => {
  const { page, actions } = fixture(81);
  const [ok] = await capture(page, cases[0], base);
  assert.deepEqual(actions, ['test', 'button']);
  assert.deepEqual(ok.failures, []);
  const altered = structuredClone(cases[0]);
  altered.targets[0].styles.color = 'red';
  const [wrong] = await capture(fixture(82).page, altered, base);
  assert.deepEqual(wrong.failures, ['color', 'width', 'leftOf']);
  const offsite = fixture(80, 'https://outside.invalid');
  await assert.rejects(capture(offsite.page, cases[0], base), /离开应用/);
  assert.deepEqual(offsite.actions, []);
});
