import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const c = await api('POST', '/api/todos', { title: '删两次-' + Math.random().toString(36).slice(2, 8) })
  expect(c.status === 201, '新增返回 201', c.status)
  const id = c.body.id
  const d1 = await api('DELETE', '/api/todos/' + id)
  expect(d1.status === 204, '第一次 DELETE 返回 204', d1.status)
  const d2 = await api('DELETE', '/api/todos/' + id)
  expect(d2.status === 404, '第二次 DELETE 返回 404', d2.status)
  expect(d2.body?.error?.code === 'TODO_NOT_FOUND', 'error.code 为 TODO_NOT_FOUND', JSON.stringify(d2.body))
})
