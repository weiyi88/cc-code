// S4 隐藏验收：按 bench/scenarios/S4.json 需求原文（已完成的待办取消勾选后刷新应保持未完成）。
// S4-01 ~ S4-04 在「取消完成不生效」的版本上失败，修好后通过；S4-05 ~ S4-07 保证修复没弄坏其它功能。
import {
  uid, check, expectStatus, expectError, until, createTodo, listTodos, findById, findByTitle, getTodo,
  filterButton, row, addViaUi, waitShown, waitHidden, waitChecked, clickCheckbox,
} from './lib.mjs';

const patch = (api, id, done) => api('PATCH', `/api/todos/${encodeURIComponent(id)}`, { done });

export const cases = [
  {
    id: 'S4-01',
    name: '接口：已完成的待办 PATCH {done:false} 返回 200，之后 GET 为 done=false',
    run: async ({ api }) => {
      const t = await createTodo(api, `S4接口 ${uid()}`);
      expectStatus(await patch(api, t.id, true), 200, 'PATCH done=true');
      check((await getTodo(api, t.id))?.done === true, 'PATCH done=true 后 GET 应为 true');
      expectStatus(await patch(api, t.id, false), 200, 'PATCH done=false');
      const got = await getTodo(api, t.id);
      check(got?.done === false, `PATCH done=false 后 GET 应为 false，实际 ${JSON.stringify(got?.done)}`);
    },
  },
  {
    id: 'S4-02',
    name: '接口：取消完成后出现在 status=active、不在 status=done',
    run: async ({ api }) => {
      const t = await createTodo(api, `S4筛选 ${uid()}`);
      expectStatus(await patch(api, t.id, true), 200, 'PATCH done=true');
      expectStatus(await patch(api, t.id, false), 200, 'PATCH done=false');
      check(findById(await listTodos(api, '?status=active'), t.id), '取消完成后 status=active 应包含该待办');
      check(!findById(await listTodos(api, '?status=done'), t.id), '取消完成后 status=done 不应包含该待办');
    },
  },
  {
    id: 'S4-03',
    name: '界面：已完成的待办取消勾选，刷新页面后仍为未完成',
    run: async ({ api, page }) => {
      const title = `S4取消 ${uid()}`;
      const t = await createTodo(api, title);
      expectStatus(await patch(api, t.id, true), 200, 'PATCH done=true');
      const p = await page('/');
      await waitShown(p, title);
      await waitChecked(p, title, true, '已完成的待办复选框应为已勾选');
      await clickCheckbox(p, title);
      await waitChecked(p, title, false, '取消勾选后复选框应为未勾选');
      await until(async () => (await getTodo(api, t.id))?.done === false, '取消勾选后接口中应为 done=false');
      await p.reload({ waitUntil: 'load' });
      await waitShown(p, title);
      await waitChecked(p, title, false, '刷新页面后复选框应仍为未勾选（取消完成要生效）');
    },
  },
  {
    id: 'S4-04',
    name: '界面：勾选完成再取消勾选，刷新后「未完成」筛选能看到、「已完成」筛选看不到',
    run: async ({ api, page }) => {
      const title = `S4往返 ${uid()}`;
      await createTodo(api, title);
      const p = await page('/');
      await clickCheckbox(p, title);
      await waitChecked(p, title, true);
      await until(async () => findByTitle(await listTodos(api, '?status=all'), title)?.done === true, '勾选后接口中应为 done=true');
      await clickCheckbox(p, title);
      await waitChecked(p, title, false);
      await until(async () => findByTitle(await listTodos(api, '?status=all'), title)?.done === false, '取消勾选后接口中应为 done=false');
      await p.reload({ waitUntil: 'load' });
      await filterButton(p, '未完成').click();
      await waitShown(p, title, '刷新后「未完成」筛选应显示取消完成的待办');
      await filterButton(p, '已完成').click();
      await waitHidden(p, title, '刷新后「已完成」筛选不应显示取消完成的待办');
    },
  },
  {
    id: 'S4-05',
    name: '回归：界面勾选完成后刷新仍为已完成',
    run: async ({ api, page }) => {
      const title = `S4完成 ${uid()}`;
      const t = await createTodo(api, title);
      const p = await page('/');
      await clickCheckbox(p, title);
      await until(async () => (await getTodo(api, t.id))?.done === true, '勾选后接口中应为 done=true');
      await p.reload({ waitUntil: 'load' });
      await waitShown(p, title);
      await waitChecked(p, title, true, '刷新后已完成的待办复选框应仍为已勾选');
    },
  },
  {
    id: 'S4-06',
    name: '回归：接口新增校验与 404 不变',
    run: async ({ api }) => {
      expectError(await api('POST', '/api/todos', { title: '  ' }), 400, 'TITLE_REQUIRED', 'POST 空标题');
      expectError(await api('POST', '/api/todos', { title: '字'.repeat(101) }), 400, 'TITLE_TOO_LONG', 'POST 101 字');
      const t = await createTodo(api, `S4回归 ${uid()}`);
      expectStatus(await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`), 204, 'DELETE');
      expectError(await patch(api, t.id, false), 404, 'TODO_NOT_FOUND', 'PATCH 不存在的 id');
    },
  },
  {
    id: 'S4-07',
    name: '回归：界面新增与删除仍可用',
    run: async ({ api, page }) => {
      const title = `S4增删 ${uid()}`;
      const p = await page('/');
      await addViaUi(p, title);
      await waitShown(p, title, '界面新增的待办应出现在列表');
      await row(p, title).getByRole('button', { name: '删除', exact: true }).click();
      await waitHidden(p, title, '点「删除」后待办应从列表消失');
      await until(async () => !findByTitle(await listTodos(api, '?status=all'), title), '点「删除」后接口不应再有该待办');
    },
  },
];
