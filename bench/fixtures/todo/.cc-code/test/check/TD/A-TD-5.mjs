import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('POST', '/api/todos', { title: '字'.repeat(100) })
  expect(r.status === 201, '状态码 201', r.status)
  const t = r.body && r.body.title
  expect(typeof t === 'string' && Array.from(t).length === 100, '返回 title 长度为 100', JSON.stringify(r.body))
})
