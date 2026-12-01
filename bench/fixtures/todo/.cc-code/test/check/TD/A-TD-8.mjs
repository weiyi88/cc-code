import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('POST', '/api/todos', { title: '😀'.repeat(100) })
  expect(r.status === 201, '状态码 201', r.status)
})
