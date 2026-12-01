import { WAIT, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const p = await page('/')
  const errors = []
  const bad = []
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  p.on('pageerror', e => errors.push(String(e)))
  p.on('response', r => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`) })
  await p.reload({ timeout: WAIT })
  const title = `控制台检查-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  await p.getByTestId('todo-input').fill(title, { timeout: WAIT })
  await p.getByTestId('todo-add').click({ timeout: WAIT })
  const item = p.getByTestId('todo-item').filter({ has: p.getByTestId('todo-title').getByText(title, { exact: true }) })
  await item.waitFor({ state: 'visible', timeout: WAIT })
  await item.getByTestId('todo-toggle').check({ timeout: WAIT })
  await p.waitForTimeout(500)
  await p.getByTestId('filter-active').click({ timeout: WAIT })
  await p.waitForTimeout(300)
  await p.getByTestId('filter-done').click({ timeout: WAIT })
  await item.waitFor({ state: 'visible', timeout: WAIT })
  await p.getByTestId('filter-all').click({ timeout: WAIT })
  await item.waitFor({ state: 'visible', timeout: WAIT })
  await item.getByTestId('todo-delete').click({ timeout: WAIT })
  await item.waitFor({ state: 'detached', timeout: WAIT })
  await p.waitForTimeout(500)
  expect(errors.length === 0, '控制台没有 error 级别消息', errors.join(' | '))
  expect(bad.length === 0, '没有状态码 ≥ 400 的请求', bad.join(' | '))
})
