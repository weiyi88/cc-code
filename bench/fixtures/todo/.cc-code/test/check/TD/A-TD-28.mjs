import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const c = await api('POST', '/api/todos', { title: '非法' + Math.random().toString(36).slice(2, 8) })
  expect(c.status === 201, '新增 201', c.status)
  const id = c.body.id
  const r = await api('PATCH', `/api/todos/${id}`, { done: 'yes' })
  expect(r.status === 400, '返回 400', r.status)
  expect(r.body && r.body.error && r.body.error.code === 'DONE_INVALID', 'error.code 为 DONE_INVALID', JSON.stringify(r.body))
  const g = await api('GET', '/api/todos')
  const t = Array.isArray(g.body) ? g.body.find(x => x.id === id) : undefined
  expect(t && t.done === false, '该条 done 仍为 false', JSON.stringify(t))
})
