import { BASE, WAIT, api, expect, run } from '../check-lib.mjs'
run(async () => {
  const a = await api('POST', '/api/todos', {})
  expect(a.status === 400, '空对象状态码 400', a.status)
  expect(a.body?.error?.code === 'TITLE_REQUIRED', '空对象 error.code 等于 TITLE_REQUIRED', JSON.stringify(a.body))
  const res = await fetch(BASE + '/api/todos', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{bad',
    signal: AbortSignal.timeout(WAIT)
  })
  const text = await res.text()
  let body = null
  try { body = JSON.parse(text) } catch {}
  expect(res.status === 400, '非 JSON 状态码 400', res.status)
  expect(body?.error?.code === 'TITLE_REQUIRED', '非 JSON error.code 等于 TITLE_REQUIRED', text)
})
