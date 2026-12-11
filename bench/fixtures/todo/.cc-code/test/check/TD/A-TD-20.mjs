import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('GET', '/api/todos?status=foo')
  expect(r.status === 400, '返回 400', r.status)
  expect(r.body && r.body.error && r.body.error.code === 'STATUS_INVALID', 'error.code 为 STATUS_INVALID', JSON.stringify(r.body))
})
