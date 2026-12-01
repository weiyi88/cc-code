import { api, freshApp, expect, run } from '../check-lib.mjs'
run(async () => {
  const { base } = await freshApp()
  const r = await api('GET', '/api/todos?status=all', undefined, { base })
  expect(r.status === 200, '返回 200', r.status)
  expect(Array.isArray(r.body) && r.body.length === 0, '返回空数组', JSON.stringify(r.body))
})
