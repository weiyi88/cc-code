import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('GET', '/')
  expect(r.status === 200, '返回 200', r.status)
  const ct = String(r.headers['content-type'] ?? '')
  expect(ct.includes('text/html'), 'content-type 包含「text/html」', ct)
})
