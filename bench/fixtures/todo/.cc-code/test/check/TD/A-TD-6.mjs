import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('POST', '/api/todos', { title: '字'.repeat(101) })
  expect(r.status === 400, '状态码 400', r.status)
  const code = r.body && r.body.error && r.body.error.code
  expect(code === 'TITLE_TOO_LONG', 'error.code 等于 TITLE_TOO_LONG', JSON.stringify(r.body))
})
