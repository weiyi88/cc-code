import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('POST', '/api/todos', { title: '   ' })
  expect(r.status === 400, '状态码 400', r.status)
  expect(r.body?.error?.code === 'TITLE_REQUIRED', 'error.code 等于 TITLE_REQUIRED', JSON.stringify(r.body))
})
