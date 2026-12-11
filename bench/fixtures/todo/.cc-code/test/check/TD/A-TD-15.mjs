import { WAIT, api, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const t = '唯一' + Date.now() + Math.random().toString(36).slice(2, 8)
  const p = await page('/')
  await p.getByTestId('todo-input').fill(t)
  const btn = p.getByTestId('todo-add')
  await Promise.all([1, 2, 3].map(() => btn.click({ force: true, timeout: WAIT }).catch(() => {})))
  await p.getByTestId('todo-title').filter({ hasText: t }).first().waitFor({ state: 'visible', timeout: WAIT }).catch(() => {})
  await p.waitForTimeout(1500)
  const r = await api('GET', '/api/todos')
  expect(r.status === 200 && Array.isArray(r.body), 'GET 返回 200 数组', r.status)
  const n = r.body.filter(x => x.title === t).length
  expect(n === 1, '该标题条目只有 1 条', n)
})
