import { WAIT, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const p = await page('/')
  await p.getByTestId('todo-list').waitFor({ state: 'attached', timeout: WAIT })
  const items = p.getByTestId('todo-item').filter({ has: p.getByTestId('todo-title').getByText('回车提交', { exact: true }) })
  const before = await items.count()
  await p.getByTestId('todo-input').fill('回车提交')
  await p.getByTestId('todo-input').press('Enter')
  const deadline = Date.now() + WAIT
  while ((await items.count()) <= before && Date.now() < deadline) await p.waitForTimeout(100)
  const after = await items.count()
  expect(after === before + 1, '列表出现标题等于「回车提交」的条目', `条数 ${before} -> ${after}`)
})
