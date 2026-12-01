import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const want = '字'.repeat(100)
  const r = await api('POST', '/api/todos', { title: '  ' + want + '  ' })
  expect(r.status === 201, '状态码 201', r.status)
  expect(r.body && r.body.title === want, '返回 title 等于 100 个「字」', JSON.stringify(r.body))
})
