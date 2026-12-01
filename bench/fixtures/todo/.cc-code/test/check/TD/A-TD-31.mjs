import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const c = await api('POST', '/api/todos', { title: '删' + Math.random().toString(36).slice(2, 8) })
  expect(c.status === 201, '新增返回 201', c.status)
  const id = c.body.id
  const d = await api('DELETE', `/api/todos/${id}`)
  expect(d.status === 204, '状态码 204', d.status)
  const g = await api('GET', '/api/todos?status=all')
  expect(g.status === 200 && Array.isArray(g.body), '列表返回 200 数组', g.status)
  expect(!g.body.some(t => t.id === id), '列表不含该 id', JSON.stringify(g.body.filter(t => t.id === id)))
})
