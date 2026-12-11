import { api, freshApp, expect, run } from '../check-lib.mjs'
run(async () => {
  const { base } = await freshApp()
  const r = await api('GET', '/', undefined, { base })
  expect(r.status === 200, '返回 200', r.status)
})
