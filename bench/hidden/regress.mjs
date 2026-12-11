// 原有功能回归用例（对比测试共用）：只依赖待办原需求写明的文字与接口，任何场景改完都应全部通过。
// 刻意不含「取消完成」（S4 的 bug 本身），保证在 S4 注入 bug 的版本上也全部通过。
import {
  uid, check, expectStatus, expectError, until, createTodo, listTodos, findById, findByTitle, getTodo,
  filterButton, row, addViaUi, waitShown, waitHidden, waitChecked, clickCheckbox,
} from './lib.mjs';

const patch = (api, id, done) => api('PATCH', `/api/todos/${encodeURIComponent(id)}`, { done });

export const cases = [
  {
    id: 'R-01',
    name: '回归：接口新增返回 201，空标题与超长标题返回 400 与对应错误码',
    run: async ({ api }) => {
      const title = `R新增 ${uid()}`;
      const t = await createTodo(api, title);
      check(t.title === title && t.done === false, `新增返回应为 title=${title}、done=false，实际 ${JSON.stringify(t)}`);
      expectError(await api('POST', '/api/todos', { title: '   ' }), 400, 'TITLE_REQUIRED', 'POST 空标题');
      expectError(await api('POST', '/api/todos', { title: '字'.repeat(101) }), 400, 'TITLE_TOO_LONG', 'POST 101 字');
      expectStatus(await api('POST', '/api/todos', { title: '字'.repeat(100) }), 201, 'POST 恰好 100 字');
    },
  },
  {
    id: 'R-02',
    name: '回归：接口 PATCH done=true 返回 200，之后出现在 status=done、不在 status=active',
    run: async ({ api }) => {
      const t = await createTodo(api, `R完成 ${uid()}`);
      expectStatus(await patch(api, t.id, true), 200, 'PATCH done=true');
      check((await getTodo(api, t.id))?.done === true, 'PATCH 后 GET 应为 done=true');
      check(findById(await listTodos(api, '?status=done'), t.id), 'status=done 应包含该待办');
      check(!findById(await listTodos(api, '?status=active'), t.id), 'status=active 不应包含该待办');
    },
  },
  {
    id: 'R-03',
    name: '回归：接口删除返回 204，不存在的 id 删除与修改返回 404 TODO_NOT_FOUND',
    run: async ({ api }) => {
      const t = await createTodo(api, `R删除 ${uid()}`);
      expectStatus(await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`), 204, 'DELETE');
      check(!findById(await listTodos(api, '?status=all'), t.id), '删除后 status=all 不应再有该待办');
      expectError(await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`), 404, 'TODO_NOT_FOUND', 'DELETE 不存在的 id');
      expectError(await patch(api, t.id, true), 404, 'TODO_NOT_FOUND', 'PATCH 不存在的 id');
    },
  },
  {
    id: 'R-04',
    name: '回归：界面新增待办出现在列表，复选框未勾选，接口能查到',
    run: async ({ api, page }) => {
      const title = `R界面 ${uid()}`;
      const p = await page('/');
      await addViaUi(p, title);
      await waitShown(p, title, '界面新增的待办应出现在列表');
      await waitChecked(p, title, false, '新增的待办复选框应为未勾选');
      await until(async () => findByTitle(await listTodos(api, '?status=all'), title)?.done === false, '界面新增的待办接口应能查到且未完成');
    },
  },
  {
    id: 'R-05',
    name: '回归：界面勾选完成后，「已完成」筛选显示、「未完成」筛选不显示，「全部」显示',
    run: async ({ api, page }) => {
      const title = `R筛选 ${uid()}`;
      const t = await createTodo(api, title);
      const p = await page('/');
      await clickCheckbox(p, title);
      await until(async () => (await getTodo(api, t.id))?.done === true, '勾选后接口中应为 done=true');
      await filterButton(p, '已完成').click();
      await waitShown(p, title, '「已完成」筛选应显示已勾选的待办');
      await filterButton(p, '未完成').click();
      await waitHidden(p, title, '「未完成」筛选不应显示已勾选的待办');
      await filterButton(p, '全部').click();
      await waitShown(p, title, '「全部」筛选应显示该待办');
    },
  },
  {
    id: 'R-06',
    name: '回归：界面点「删除」后待办从列表消失，接口也查不到',
    run: async ({ api, page }) => {
      const title = `R界面删除 ${uid()}`;
      await createTodo(api, title);
      const p = await page('/');
      await waitShown(p, title);
      await row(p, title).getByRole('button', { name: '删除', exact: true }).click();
      await waitHidden(p, title, '点「删除」后待办应从列表消失');
      await until(async () => !findByTitle(await listTodos(api, '?status=all'), title), '点「删除」后接口不应再有该待办');
    },
  },
];
