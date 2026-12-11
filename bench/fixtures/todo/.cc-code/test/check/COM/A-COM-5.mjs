import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('GET', '/api/no-such-api')
  expect(r.status === 404, '状态码 404', r.status)
  expect(r.status !== 500, '不是 500', r.status)
})
