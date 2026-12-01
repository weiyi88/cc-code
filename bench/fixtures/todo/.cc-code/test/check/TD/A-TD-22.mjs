import { WAIT, api, page, freshApp, expect, run } from '../check-lib.mjs'
run(async () => {
  const { base } = await freshApp()
  const r = await api('POST', '/api/todos', { title: '未完成' + Math.random().toString(36).slice(2, 8) }, { base })
  expect(r.status === 201, '前置新增 201', r.status)
  const p = await page('/', { base })
  await p.getByTestId('filter-done').click()
  const e = p.getByTestId('todo-empty')
  await e.waitFor({ state: 'visible', timeout: WAIT }).catch(() => {})
  const t = (await e.isVisible()) ? await e.innerText() : '不可见'
  expect(t.includes('还没有待办'), '显示「还没有待办」', t)
  await p.getByTestId('todo-item').first().waitFor({ state: 'detached', timeout: WAIT }).catch(() => {})
  const n = await p.getByTestId('todo-item').count()
  expect(n === 0, '没有待办条目', n)
})
