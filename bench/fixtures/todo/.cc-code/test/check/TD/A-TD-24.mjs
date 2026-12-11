import { WAIT, api, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const h = await api('GET', '/api/todos')
  expect(h.status === 200, '服务可用 200', h.status)
  const p = await page('/')
  await p.route(u => new URL(u).pathname === '/api/todos', r => r.request().method() === 'GET' ? r.abort('failed') : r.continue())
  await p.reload({ timeout: WAIT })
  const e = p.getByTestId('todo-load-error')
  await e.waitFor({ state: 'visible', timeout: WAIT }).catch(() => {})
  const t = (await e.isVisible()) ? await e.innerText() : '不可见'
  expect(t.includes('加载失败，请刷新重试'), '显示「加载失败，请刷新重试」', t)
})
