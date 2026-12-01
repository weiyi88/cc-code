import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  for (const id of ['999999', 'abc']) {
    const r = await api('PATCH', `/api/todos/${id}`, { done: true })
    expect(r.status === 404, `${id} 返回 404`, r.status)
    expect(r.body && r.body.error && r.body.error.code === 'TODO_NOT_FOUND', `${id} error.code 为 TODO_NOT_FOUND`, JSON.stringify(r.body))
  }
})
