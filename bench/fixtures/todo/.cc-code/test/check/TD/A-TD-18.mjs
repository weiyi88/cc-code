import { WAIT, freshApp, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const { base } = await freshApp()
  const p = await page('/', { base })
  const empty = p.getByTestId('todo-empty')
  await empty.waitFor({ state: 'visible', timeout: WAIT })
  const text = (await empty.textContent()) || ''
  expect(text.includes('还没有待办'), '显示「还没有待办」', text)
  const n = await p.getByTestId('todo-item').count()
  expect(n === 0, '没有待办条目', n)
  const all = p.getByTestId('filter-all')
  await all.waitFor({ state: 'visible', timeout: WAIT })
  const label = ((await all.textContent()) || '').trim()
  expect(label === '全部', 'filter-all 按钮文字为「全部」', label)
  const pressed = await all.getAttribute('aria-pressed')
  expect(pressed === 'true', '「全部」按钮 aria-pressed 为 true', pressed)
})
