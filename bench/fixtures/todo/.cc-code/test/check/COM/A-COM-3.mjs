import { api, expect, run } from '../check-lib.mjs'
run(async () => {
  for (const f of ['/theme.css', '/base.css']) {
    const r = await api('GET', f)
    expect(r.status === 200, `${f} 返回 200`, r.status)
    const ct = String(r.headers['content-type'] ?? '')
    expect(ct.includes('text/css'), `${f} content-type 包含「text/css」`, ct)
  }
})
