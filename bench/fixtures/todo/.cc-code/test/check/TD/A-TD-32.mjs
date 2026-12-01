import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('DELETE', '/api/todos/999999')
  expect(r.status === 404, '状态码 404', r.status)
  expect(r.body?.error?.code === 'TODO_NOT_FOUND', 'error.code 等于 TODO_NOT_FOUND', JSON.stringify(r.body))
})
