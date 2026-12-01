import { WAIT, api, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const title = '唯一' + Date.now() + Math.random().toString(36).slice(2, 8)
  const p = await page('/')
  await p.getByTestId('filter-done').click()
  const resp = p.waitForResponse(r => r.url().includes('/api/todos') && r.request().method() === 'POST', { timeout: WAIT }).catch(() => null)
  await p.getByTestId('todo-input').fill(title)
  await p.getByTestId('todo-add').click()
  const res = await resp
  expect(res && res.status() === 201, '新增成功 201', res ? res.status() : '无响应')
  await p.waitForTimeout(1000)
  const item = p.getByTestId('todo-title').filter({ hasText: title })
  expect(await item.count() === 0, '已完成列表不显示该条', '显示')
  const g = await api('GET', '/api/todos?status=all')
  expect(Array.isArray(g.body) && g.body.some(x => x.title === title), '接口中存在该条', JSON.stringify(g.body).slice(0, 200))
  await p.getByTestId('filter-all').click()
  await item.first().waitFor({ state: 'visible', timeout: WAIT }).catch(() => {})
  expect(await item.first().isVisible(), '全部下显示该条', '不显示')
})
