import { WAIT, api, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const title = '甲' + Math.random().toString(36).slice(2, 8)
  const c = await api('POST', '/api/todos', { title })
  expect(c.status === 201, '新增返回 201', c.status)
  const id = c.body.id
  const p = await page('/')
  const item = p.locator(`[data-testid="todo-item"][data-id="${id}"]`)
  await p.getByTestId('filter-active').click({ timeout: WAIT })
  await item.waitFor({ state: 'visible', timeout: WAIT })
  await item.getByTestId('todo-toggle').click({ timeout: WAIT })
  let gone = true
  try { await item.waitFor({ state: 'detached', timeout: WAIT }) } catch { gone = (await item.count()) === 0 || !(await item.isVisible()) }
  expect(gone, '列表不再显示甲', '仍显示')
})
