// S1 隐藏验收：按 bench/scenarios/S1.json 需求原文（接口契约、界面文字、校验、筛选、空状态）。
import {
  uid, check, expectStatus, expectError, until, createTodo, listTodos, findById, findByTitle, getTodo, clearAll,
  titleInput, addButton, filterButton, row, textVisible, waitShown, waitHidden, waitChecked, addViaUi, clickCheckbox,
} from './lib.mjs';

const H100 = '字'.repeat(100);
const H101 = '字'.repeat(101);

export const cases = [
  {
    id: 'S1-01',
    name: 'POST /api/todos 成功 201，返回 id、去掉首尾空格的 title、done=false，GET 能查到',
    run: async ({ api }) => {
      const title = `S1新增 ${uid()}`;
      const r = await api('POST', '/api/todos', { title: `   ${title}  ` });
      expectStatus(r, 201, 'POST 合法标题');
      check(r.body && r.body.id !== undefined && r.body.id !== null, `返回体缺少 id：${JSON.stringify(r.body)}`);
      check(r.body.title === title, `返回的 title 应去掉首尾空格为「${title}」，实际「${r.body.title}」`);
      check(r.body.done === false, `新待办 done 应为 false，实际 ${JSON.stringify(r.body.done)}`);
      const t = findById(await listTodos(api, '?status=all'), r.body.id);
      check(t && t.title === title && t.done === false, `GET ?status=all 应包含新待办，实际 ${JSON.stringify(t)}`);
    },
  },
  {
    id: 'S1-02',
    name: 'POST 空标题（空串、全空格）返回 400 TITLE_REQUIRED',
    run: async ({ api }) => {
      expectError(await api('POST', '/api/todos', { title: '' }), 400, 'TITLE_REQUIRED', 'POST title=""');
      expectError(await api('POST', '/api/todos', { title: '    ' }), 400, 'TITLE_REQUIRED', 'POST title="    "');
    },
  },
  {
    id: 'S1-03',
    name: '标题边界：100 字 201，101 字 400 TITLE_TOO_LONG，首尾空格不计入长度',
    run: async ({ api }) => {
      const ok = await api('POST', '/api/todos', { title: H100 });
      expectStatus(ok, 201, 'POST 100 字标题');
      expectError(await api('POST', '/api/todos', { title: H101 }), 400, 'TITLE_TOO_LONG', 'POST 101 字标题');
      const padded = await api('POST', '/api/todos', { title: `  ${H100}  ` });
      expectStatus(padded, 201, 'POST 首尾带空格的 100 字标题');
      check(padded.body && padded.body.title === H100, '首尾带空格的 100 字标题应去掉空格后保存');
      for (const r of [ok, padded]) await api('DELETE', `/api/todos/${encodeURIComponent(r.body.id)}`);
    },
  },
  {
    id: 'S1-04',
    name: 'PATCH {done:true} 200 后 GET 为 true；PATCH {done:false} 200 后 GET 为 false',
    run: async ({ api }) => {
      const t = await createTodo(api, `S1勾选 ${uid()}`);
      expectStatus(await api('PATCH', `/api/todos/${encodeURIComponent(t.id)}`, { done: true }), 200, 'PATCH done=true');
      check((await getTodo(api, t.id))?.done === true, 'PATCH done=true 后 GET 应为 done=true');
      expectStatus(await api('PATCH', `/api/todos/${encodeURIComponent(t.id)}`, { done: false }), 200, 'PATCH done=false');
      check((await getTodo(api, t.id))?.done === false, 'PATCH done=false 后 GET 应为 done=false');
    },
  },
  {
    id: 'S1-05',
    name: 'GET status=all|active|done 按完成状态筛选',
    run: async ({ api }) => {
      const a = await createTodo(api, `S1未完成 ${uid()}`);
      const d = await createTodo(api, `S1已完成 ${uid()}`);
      expectStatus(await api('PATCH', `/api/todos/${encodeURIComponent(d.id)}`, { done: true }), 200, 'PATCH done=true');
      const all = await listTodos(api, '?status=all');
      const active = await listTodos(api, '?status=active');
      const done = await listTodos(api, '?status=done');
      check(findById(all, a.id) && findById(all, d.id), 'status=all 应同时包含未完成与已完成');
      check(findById(active, a.id) && !findById(active, d.id), 'status=active 应只包含未完成');
      check(findById(done, d.id) && !findById(done, a.id), 'status=done 应只包含已完成');
      check(active.every(t => t.done === false), 'status=active 返回项 done 都应为 false');
      check(done.every(t => t.done === true), 'status=done 返回项 done 都应为 true');
      check(all.every(t => 'id' in t && 'title' in t && 'done' in t), '每项都应有 id、title、done');
    },
  },
  {
    id: 'S1-06',
    name: 'DELETE 成功 204，之后 GET 查不到',
    run: async ({ api }) => {
      const t = await createTodo(api, `S1删除 ${uid()}`);
      expectStatus(await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`), 204, 'DELETE 已有待办');
      check(!findById(await listTodos(api, '?status=all'), t.id), 'DELETE 后 GET 不应再有该待办');
    },
  },
  {
    id: 'S1-07',
    name: 'id 不存在时 PATCH 与 DELETE 返回 404 TODO_NOT_FOUND',
    run: async ({ api }) => {
      const t = await createTodo(api, `S1不存在 ${uid()}`);
      const p = `/api/todos/${encodeURIComponent(t.id)}`;
      expectStatus(await api('DELETE', p), 204, 'DELETE 已有待办');
      expectError(await api('PATCH', p, { done: true }), 404, 'TODO_NOT_FOUND', 'PATCH 不存在的 id');
      expectError(await api('DELETE', p), 404, 'TODO_NOT_FOUND', 'DELETE 不存在的 id');
    },
  },
  {
    id: 'S1-08',
    name: '界面文字：输入框占位「输入待办标题」、按钮「添加」、筛选按钮「全部」「未完成」「已完成」、每条待办有复选框与「删除」按钮',
    run: async ({ api, page }) => {
      const title = `S1界面 ${uid()}`;
      await createTodo(api, title);
      const p = await page('/');
      await until(() => titleInput(p).isVisible(), '应有占位文字为「输入待办标题」的输入框');
      await until(() => addButton(p).isVisible(), '应有文字为「添加」的按钮');
      for (const name of ['全部', '未完成', '已完成']) await until(() => filterButton(p, name).isVisible(), `应有文字为「${name}」的筛选按钮`);
      await waitShown(p, title);
      check(await row(p, title).getByRole('checkbox').isVisible(), '每条待办应有复选框');
      check(await row(p, title).getByRole('button', { name: '删除', exact: true }).isVisible(), '每条待办应有文字为「删除」的按钮');
    },
  },
  {
    id: 'S1-09',
    name: '界面新增：输入带首尾空格的标题点「添加」，列表出现去空格后的标题，接口也能查到',
    run: async ({ api, page }) => {
      const title = `S1界面新增 ${uid()}`;
      const p = await page('/');
      await addViaUi(p, `   ${title}   `);
      await waitShown(p, title, '点「添加」后列表应出现新待办');
      const t = await until(async () => findByTitle(await listTodos(api, '?status=all'), title), `接口应能查到去空格后的标题「${title}」`);
      check(t.done === false, '界面新增的待办应为未完成');
    },
  },
  {
    id: 'S1-10',
    name: '界面校验：空标题提示「标题不能为空」，101 字提示「标题不能超过 100 字」，100 字可以添加',
    run: async ({ api, page }) => {
      const p = await page('/');
      await addViaUi(p, '   ');
      await until(() => textVisible(p, '标题不能为空'), '空标题点「添加」应提示「标题不能为空」');
      await addViaUi(p, H101);
      await until(() => textVisible(p, '标题不能超过 100 字'), '101 字标题点「添加」应提示「标题不能超过 100 字」');
      const t100 = `${uid()}${'字'.repeat(100)}`.slice(0, 100);
      await addViaUi(p, t100);
      const t = await until(async () => findByTitle(await listTodos(api, '?status=all'), t100), '100 字标题应能添加成功');
      await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`);
    },
  },
  {
    id: 'S1-11',
    name: '界面勾选完成与取消完成，并按「全部 / 未完成 / 已完成」筛选',
    run: async ({ api, page }) => {
      const a = `S1筛选未完成 ${uid()}`;
      const d = `S1筛选已完成 ${uid()}`;
      const ta = await createTodo(api, a);
      const td = await createTodo(api, d);
      const p = await page('/');
      await waitShown(p, a);
      await clickCheckbox(p, d);
      await until(async () => (await getTodo(api, td.id))?.done === true, '勾选后接口中应为 done=true');
      await filterButton(p, '已完成').click();
      await waitShown(p, d, '「已完成」筛选应显示已完成的待办');
      await waitHidden(p, a, '「已完成」筛选不应显示未完成的待办');
      await filterButton(p, '未完成').click();
      await waitShown(p, a, '「未完成」筛选应显示未完成的待办');
      await waitHidden(p, d, '「未完成」筛选不应显示已完成的待办');
      await filterButton(p, '全部').click();
      await waitShown(p, a, '「全部」筛选应显示未完成的待办');
      await waitShown(p, d, '「全部」筛选应显示已完成的待办');
      await waitChecked(p, d, true);
      await clickCheckbox(p, d);
      await until(async () => (await getTodo(api, td.id))?.done === false, '取消勾选后接口中应为 done=false');
      check((await getTodo(api, ta.id))?.done === false, '未操作的待办应保持未完成');
    },
  },
  {
    id: 'S1-12',
    name: '列表为空时显示「还没有待办」；界面「删除」后待办消失、接口查不到',
    run: async ({ api, page }) => {
      await clearAll(api);
      const p = await page('/');
      await until(() => textVisible(p, '还没有待办'), '没有待办时应显示「还没有待办」');
      const title = `S1界面删除 ${uid()}`;
      await addViaUi(p, title);
      await waitShown(p, title);
      await until(async () => !(await textVisible(p, '还没有待办')), '有待办时不应显示「还没有待办」');
      await row(p, title).getByRole('button', { name: '删除', exact: true }).click();
      await waitHidden(p, title, '点「删除」后待办应从列表消失');
      await until(async () => !findByTitle(await listTodos(api, '?status=all'), title), '点「删除」后接口不应再有该待办');
      await until(() => textVisible(p, '还没有待办'), '删光后应再次显示「还没有待办」');
    },
  },
];
