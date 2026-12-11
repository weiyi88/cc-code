import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const c = await api('POST', '/api/todos', { title: '切换' + Math.random().toString(36).slice(2, 8) })
  expect(c.status === 201, '新增 201', c.status)
  const id = c.body.id
  const a = await api('PATCH', `/api/todos/${id}`, { done: true })
  expect(a.status === 200, '第一次 200', a.status)
  expect(a.body && a.body.done === true, 'done 为 true', JSON.stringify(a.body))
  const g1 = await api('GET', '/api/todos?status=done')
  expect(Array.isArray(g1.body) && g1.body.some(t => t.id === id), 'status=done 含该 id', JSON.stringify(g1.body))
  const b = await api('PATCH', `/api/todos/${id}`, { done: false })
  expect(b.status === 200, '第二次 200', b.status)
  expect(b.body && b.body.done === false, 'done 为 false', JSON.stringify(b.body))
  const g2 = await api('GET', '/api/todos?status=active')
  expect(Array.isArray(g2.body) && g2.body.some(t => t.id === id), 'status=active 含该 id', JSON.stringify(g2.body))
})
