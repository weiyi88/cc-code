import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const s = Math.random().toString(36).slice(2, 8)
  const a = await api('POST', '/api/todos', { title: '甲' + s })
  expect(a.status === 201, '新增甲返回 201', a.status)
  const b = await api('POST', '/api/todos', { title: '乙' + s })
  expect(b.status === 201, '新增乙返回 201', b.status)
  const pr = await api('PATCH', '/api/todos/' + b.body.id, { done: true })
  expect(pr.status === 200, 'PATCH 返回 200', pr.status)
  const ids = { a: a.body.id, b: b.body.id }
  const check = async (q, wantA, wantB) => {
    const r = await api('GET', '/api/todos' + q)
    expect(r.status === 200 && Array.isArray(r.body), q + ' 返回数组', r.status)
    const has = (id) => r.body.some((t) => t.id === id)
    expect(has(ids.a) === wantA, q + (wantA ? ' 含甲' : ' 不含甲'), JSON.stringify(r.body))
    expect(has(ids.b) === wantB, q + (wantB ? ' 含乙' : ' 不含乙'), JSON.stringify(r.body))
    for (const t of r.body) {
      expect(t && 'id' in t && 'title' in t && 'done' in t, '每项有 id、title、done', JSON.stringify(t))
    }
  }
  await check('?status=all', true, true)
  await check('?status=active', true, false)
  await check('?status=done', false, true)
  await check('', true, true)
})
