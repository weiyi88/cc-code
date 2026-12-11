import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  const r = await api('GET', '/no-such-page')
  expect(r.status === 404, '返回 404', r.status)
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body)
  expect(text.includes('页面不存在'), '页面文字包含「页面不存在」', text)
})
