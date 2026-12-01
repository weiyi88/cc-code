import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('POST', '/api/todos', { title: '  读书  ' })
  expect(r.status === 201, '状态码 201', r.status)
  expect(r.body && r.body.title === '读书', 'title 等于「读书」', JSON.stringify(r.body))
})
