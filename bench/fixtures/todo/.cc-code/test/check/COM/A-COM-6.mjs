import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  for (const path of ['/%2e%2e/package.json', '/..%2fpackage.json']) {
    const r = await api('GET', path)
    expect(r.status === 404, `${path} 状态码 404`, r.status)
    const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? '')
    expect(!text.includes('"scripts"'), `${path} 正文不含「"scripts"」`, text.slice(0, 200))
  }
})
