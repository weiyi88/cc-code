import { WAIT, page, expect, run } from '../check-lib.mjs'
run(async () => {
  const t = '<script>alert(1)</script>'
  const p = await page('/')
  let dialog = false
  p.on('dialog', async d => { dialog = true; await d.dismiss().catch(() => {}) })
  const before = await p.getByTestId('todo-title').count()
  await p.getByTestId('todo-input').fill(t)
  await p.getByTestId('todo-add').click()
  const item = p.getByTestId('todo-title').filter({ hasText: t })
  await item.first().waitFor({ state: 'visible', timeout: WAIT }).catch(() => {})
  const texts = await item.allInnerTexts()
  expect(texts.some(x => x.trim() === t), '标题文字等于「' + t + '」', JSON.stringify(texts) + ' 前' + before)
  await p.waitForTimeout(1000)
  expect(!dialog, '没有弹出对话框', '弹出了对话框')
})
