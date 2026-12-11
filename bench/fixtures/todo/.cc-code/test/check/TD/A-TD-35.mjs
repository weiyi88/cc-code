import { WAIT, page, freshApp, expect, run } from '../check-lib.mjs'
run(async () => {
  const { base } = await freshApp()
  const p = await page('/', { base })
  await p.getByTestId('todo-input').fill('唯一一条')
  await p.getByTestId('todo-add').click()
  const item = p.getByTestId('todo-item')
  await item.first().waitFor({ state: 'visible', timeout: WAIT })
  await item.first().getByTestId('todo-delete').click()
  const empty = p.getByTestId('todo-empty')
  await empty.waitFor({ state: 'visible', timeout: WAIT }).catch(() => {})
  const t = (await empty.isVisible()) ? await empty.innerText() : ''
  expect(t.includes('还没有待办'), '显示「还没有待办」', t || '不可见')
  expect(await item.count() === 0, '没有待办条目', await item.count())
})
