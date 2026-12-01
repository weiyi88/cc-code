import { WAIT, api, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const s = Date.now() + Math.random().toString(36).slice(2, 8)
  const a = '甲' + s
  const b = '乙' + s
  const p = await page('/')
  for (const t of [a, b]) {
    await p.getByTestId('todo-input').fill(t)
    await p.getByTestId('todo-add').click()
    await p.getByTestId('todo-title').filter({ hasText: t }).first().waitFor({ state: 'visible', timeout: WAIT })
  }
  const titles = (await p.getByTestId('todo-title').allInnerTexts()).map(x => x.trim())
  const ia = titles.indexOf(a)
  const ib = titles.indexOf(b)
  expect(ia >= 0 && ib > ia, '页面上「乙」在「甲」之后', `甲=${ia} 乙=${ib}`)
  const r = await api('GET', '/api/todos')
  expect(r.status === 200 && Array.isArray(r.body), 'GET 返回 200 数组', r.status)
  const ja = r.body.findIndex(x => x.title === a)
  const jb = r.body.findIndex(x => x.title === b)
  expect(ja >= 0 && jb > ja, '接口中「乙」在「甲」之后', `甲=${ja} 乙=${jb}`)
})
