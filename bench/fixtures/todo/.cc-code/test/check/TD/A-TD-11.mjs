import { WAIT, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const p = await page('/')
  await p.getByTestId('todo-list').waitFor({ state: 'attached', timeout: WAIT })
  await p.waitForLoadState('networkidle', { timeout: WAIT }).catch(() => {})
  const before = await p.getByTestId('todo-item').count()
  await p.getByTestId('todo-input').fill('   ')
  await p.getByTestId('todo-add').click()
  const err = p.getByTestId('todo-error')
  await err.waitFor({ state: 'visible', timeout: WAIT }).catch(() => {})
  const text = (await err.isVisible()) ? (await err.textContent()).trim() : '（未显示）'
  expect(text === '标题不能为空', '提示文字等于「标题不能为空」', text)
  await p.waitForTimeout(500)
  const after = await p.getByTestId('todo-item').count()
  expect(after === before, `列表条数不变（${before}）`, after)
})
