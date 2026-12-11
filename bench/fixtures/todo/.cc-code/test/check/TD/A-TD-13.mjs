import { WAIT, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const t = '写周报' + Math.random().toString(36).slice(2, 8)
  const p = await page('/')
  await p.getByTestId('todo-input').fill('')
  await p.getByTestId('todo-add').click()
  await p.getByTestId('todo-error').filter({ hasText: '标题不能为空' }).waitFor({ state: 'visible', timeout: WAIT })
  await p.getByTestId('todo-input').fill(t)
  await p.getByTestId('todo-add').click()
  const item = p.getByTestId('todo-title').filter({ hasText: t })
  await item.first().waitFor({ state: 'visible', timeout: WAIT }).catch(() => {})
  expect(await item.count() > 0, '列表出现「' + t + '」', '未出现')
  const err = p.getByTestId('todo-error')
  const visible = await err.isVisible().catch(() => false)
  const text = visible ? (await err.innerText()).trim() : ''
  expect(!visible || text === '', '提示区不可见或文字为空', text)
})
