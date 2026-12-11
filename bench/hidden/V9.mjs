// 对比测试 S9：两段需求（先加搜索，换新会话再加「清除已完成」）。S2 用例 + 清除已完成用例 + 原有功能回归。
import {
  uid, check, expectStatus, until, createTodo, listTodos, findById,
  filterButton, searchInput, waitShown, waitHidden,
} from './lib.mjs';
import { cases as s2 } from './S2.mjs';
import { cases as regress } from './regress.mjs';

const patch = (api, id, done) => api('PATCH', `/api/todos/${encodeURIComponent(id)}`, { done });
const clearButton = page => page.getByRole('button', { name: '清除已完成', exact: true });

async function createDone(api, title) {
  const t = await createTodo(api, title);
  expectStatus(await patch(api, t.id, true), 200, `PATCH ${title} done=true`);
  return t;
}

async function dropAllDone(api) {
  for (const t of await listTodos(api, '?status=done')) {
    const r = await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`);
    check(r.status === 204 || r.status === 404, `DELETE /api/todos/${t.id} 期望 204，实际 ${r.status}`);
  }
}

async function clearShown(page) {
  const b = clearButton(page);
  const n = await b.count();
  for (let i = 0; i < n; i++) if (await b.nth(i).isVisible()) return true;
  return false;
}

const s9 = [
  {
    id: 'S9-01',
    name: '没有已完成的待办时不显示「清除已完成」，有已完成的待办时显示',
    run: async ({ api, page }) => {
      await dropAllDone(api);
      await createTodo(api, `S9未完成 ${uid()}`);
      const p = await page('/');
      await until(async () => (await listTodos(api, '?status=done')).length === 0, '准备：应没有已完成的待办');
      await p.waitForTimeout(500);
      check(!(await clearShown(p)), '没有已完成的待办时不应显示「清除已完成」按钮');
      await createDone(api, `S9已完成 ${uid()}`);
      await p.reload({ waitUntil: 'load' });
      await until(() => clearShown(p), '有已完成的待办时应显示「清除已完成」按钮');
    },
  },
  {
    id: 'S9-02',
    name: '点「清除已完成」后已完成的待办全部消失，未完成的保留',
    run: async ({ api, page }) => {
      const keep = `S9保留 ${uid()}`;
      const d1 = `S9清除甲 ${uid()}`;
      const d2 = `S9清除乙 ${uid()}`;
      const k = await createTodo(api, keep);
      await createDone(api, d1);
      await createDone(api, d2);
      const p = await page('/');
      await waitShown(p, d1);
      await until(() => clearShown(p), '有已完成的待办时应显示「清除已完成」按钮');
      await clearButton(p).first().click();
      await waitHidden(p, d1, '点「清除已完成」后已完成的待办应消失');
      await waitHidden(p, d2, '点「清除已完成」后已完成的待办应消失');
      await waitShown(p, keep, '点「清除已完成」后未完成的待办应保留');
      await until(async () => (await listTodos(api, '?status=done')).length === 0, '点「清除已完成」后接口 status=done 应为空');
      check(findById(await listTodos(api, '?status=all'), k.id), '未完成的待办接口里应仍存在');
    },
  },
  {
    id: 'S9-03',
    name: '搜索与「未完成」筛选生效时点「清除已完成」，仍删除全部已完成（包括不在当前列表里的）',
    run: async ({ api, page }) => {
      const k = `kw${uid()}`;
      const hit = `S9命中 ${k} ${uid()}`;
      const miss = `S9不命中 ${uid()}`;
      const open = `S9未完成 ${k} ${uid()}`;
      const tHit = await createDone(api, hit);
      const tMiss = await createDone(api, miss);
      const tOpen = await createTodo(api, open);
      const p = await page('/');
      await waitShown(p, open);
      await searchInput(p).fill(k);
      await filterButton(p, '未完成').click();
      await waitShown(p, open, '搜索 +「未完成」应显示未完成且命中的待办');
      await waitHidden(p, miss);
      await until(() => clearShown(p), '有已完成的待办时，搜索与筛选状态下也应显示「清除已完成」按钮');
      await clearButton(p).first().click();
      await until(async () => (await listTodos(api, '?status=done')).length === 0, '点「清除已完成」后应删除全部已完成的待办，不受搜索与筛选影响');
      const all = await listTodos(api, '?status=all');
      check(!findById(all, tHit.id) && !findById(all, tMiss.id), '命中与不命中搜索的已完成待办都应被删除');
      check(findById(all, tOpen.id), '未完成的待办应保留');
    },
  },
  {
    id: 'S9-04',
    name: '接口 DELETE /api/todos?status=done 返回 200 与 {deleted: 删除条数}，只删已完成',
    run: async ({ api }) => {
      await createDone(api, `S9接口甲 ${uid()}`);
      await createDone(api, `S9接口乙 ${uid()}`);
      const open = await createTodo(api, `S9接口未完成 ${uid()}`);
      const n = (await listTodos(api, '?status=done')).length;
      const r = await api('DELETE', '/api/todos?status=done');
      expectStatus(r, 200, 'DELETE /api/todos?status=done');
      check(r.body && r.body.deleted === n, `返回应为 {deleted: ${n}}，实际 ${JSON.stringify(r.body)}`);
      check((await listTodos(api, '?status=done')).length === 0, '删除后 status=done 应为空');
      check(findById(await listTodos(api, '?status=all'), open.id), '未完成的待办应保留');
    },
  },
  {
    id: 'S9-05',
    name: '接口：没有已完成的待办时 DELETE /api/todos?status=done 返回 200 与 {deleted: 0}',
    run: async ({ api }) => {
      await dropAllDone(api);
      const r = await api('DELETE', '/api/todos?status=done');
      expectStatus(r, 200, 'DELETE /api/todos?status=done（没有已完成）');
      check(r.body && r.body.deleted === 0, `返回应为 {deleted: 0}，实际 ${JSON.stringify(r.body)}`);
    },
  },
];

export const cases = [...s2, ...s9, ...regress];
