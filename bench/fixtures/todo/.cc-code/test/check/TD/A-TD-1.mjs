import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('POST', '/api/todos', { title: '买牛奶' })
  expect(r.status === 201, '状态码 201', r.status)
  expect(r.body && r.body.title === '买牛奶', 'title 等于「买牛奶」', JSON.stringify(r.body))
  expect(r.body.done === false, 'done 为 false', r.body.done)
  expect(r.body.id !== undefined && r.body.id !== null && r.body.id !== '', 'id 存在', r.body.id)
  const l = await api('GET', '/api/todos?status=all')
  expect(Array.isArray(l.body), '返回数组', JSON.stringify(l.body))
  expect(l.body.some(t => t.id === r.body.id), `列表含 id ${r.body.id}`, JSON.stringify(l.body))
})
