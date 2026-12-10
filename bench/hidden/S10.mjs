// S10 隐藏验收：按 bench/scenarios/S10.json 需求原文（列表下方一行「共 N 条，已完成 M 条」、按全部待办统计、
// 空列表「共 0 条，已完成 0 条」、增删勾选后立即更新、不受筛选影响、接口 GET /api/todos/stats）。
import {
  uid, check, expectStatus, until, createTodo, listTodos, row, addViaUi, waitShown, waitHidden,
  filterButton, clickCheckbox,
} from './lib.mjs';

const statsText = (total, done) => `共 ${total} 条，已完成 ${done} 条`;

async function getStats(api) {
  return api('GET', '/api/todos/stats');
}

const counts = arr => ({ total: arr.length, done: arr.filter(t => t.done === true).length });

async function liveCounts(api) {
  return counts(await listTodos(api, '?status=all'));
}

function expectStats(r, want, what) {
  expectStatus(r, 200, what);
  check(r.body && typeof r.body === 'object' && !Array.isArray(r.body), `${what}：应返回对象，实际 ${JSON.stringify(r.body)}`);
  check(Number.isInteger(r.body.total) && r.body.total === want.total, `${what}：total 应为 ${want.total}，实际 ${JSON.stringify(r.body)}`);
  check(Number.isInteger(r.body.done) && r.body.done === want.done, `${what}：done 应为 ${want.done}，实际 ${JSON.stringify(r.body)}`);
}

async function statsShown(page, total, done) {
  return page.evaluate(want => {
    const norm = s => s.replace(/\s+/g, ' ').trim();
    const visible = el => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    };
    return Array.from(document.querySelectorAll('body *')).some(el => {
      if (norm(el.textContent) !== want) return false;
      if (el.querySelector('input') || el.closest('label')) return false;
      return visible(el);
    });
  }, statsText(total, done));
}

async function waitStats(page, total, done, msg) {
  await until(() => statsShown(page, total, done), msg || `界面应显示「${statsText(total, done)}」`);
}

async function statsLike(page) {
  return page.evaluate(() => {
    const norm = s => s.replace(/\s+/g, ' ').trim();
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.querySelector('input') || el.closest('label')) continue;
      const t = norm(el.textContent);
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && t.length <= 40 && /共\s*\d+\s*条/.test(t)) out.push(t);
    }
    return Array.from(new Set(out));
  });
}

async function setDone(api, id, done) {
  const r = await api('PATCH', `/api/todos/${encodeURIComponent(id)}`, { done });
  check(r.status === 200, `PATCH ${id} done=${done} 期望 200，实际 ${r.status}`);
}

async function createDone(api, title) {
  const t = await createTodo(api, title);
  await setDone(api, t.id, true);
  return t;
}

async function seedMixed(api) {
  await createTodo(api, `S10未完成甲 ${uid()}`);
  await createDone(api, `S10已完成甲 ${uid()}`);
  await createTodo(api, `S10未完成乙 ${uid()}`);
}

export const cases = [
  {
    id: 'S10-01',
    name: '接口：没有待办时 GET /api/todos/stats 返回 200 与 {"total":0,"done":0}',
    run: async ({ api }) => {
      for (const t of await listTodos(api, '?status=all')) {
        const r = await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`);
        check(r.status === 204 || r.status === 404, `DELETE /api/todos/${t.id} 期望 204，实际 ${r.status}`);
      }
      expectStats(await getStats(api), { total: 0, done: 0 }, 'GET /api/todos/stats（空）');
    },
  },
  {
    id: 'S10-02',
    name: '接口：有待办时 total 是全部条数、done 是已完成条数',
    run: async ({ api }) => {
      await seedMixed(api);
      const want = await liveCounts(api);
      check(want.total >= 3 && want.done >= 1 && want.total - want.done >= 2, '准备：应有已完成与未完成的待办');
      expectStats(await getStats(api), want, 'GET /api/todos/stats');
    },
  },
  {
    id: 'S10-03',
    name: '接口：新增、删除、完成、取消完成后 stats 随之变化',
    run: async ({ api }) => {
      const t = await createTodo(api, `S10变化 ${uid()}`);
      expectStats(await getStats(api), await liveCounts(api), '新增后 GET /api/todos/stats');
      await setDone(api, t.id, true);
      expectStats(await getStats(api), await liveCounts(api), '完成后 GET /api/todos/stats');
      await setDone(api, t.id, false);
      expectStats(await getStats(api), await liveCounts(api), '取消完成后 GET /api/todos/stats');
      const d = await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`);
      check(d.status === 204, `DELETE 期望 204，实际 ${d.status}`);
      expectStats(await getStats(api), await liveCounts(api), '删除后 GET /api/todos/stats');
    },
  },
  {
    id: 'S10-04',
    name: '界面：没有待办时显示「共 0 条，已完成 0 条」',
    run: async ({ api, page }) => {
      for (const t of await listTodos(api, '?status=all')) {
        const r = await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`);
        check(r.status === 204 || r.status === 404, `DELETE /api/todos/${t.id} 期望 204，实际 ${r.status}`);
      }
      const p = await page('/');
      await waitStats(p, 0, 0, '没有待办时界面应显示「共 0 条，已完成 0 条」');
    },
  },
  {
    id: 'S10-05',
    name: '界面：有待办时显示「共 N 条，已完成 M 条」，文字与数字精确',
    run: async ({ api, page }) => {
      await seedMixed(api);
      const want = await liveCounts(api);
      const p = await page('/');
      await waitStats(p, want.total, want.done);
    },
  },
  {
    id: 'S10-06',
    name: '界面：统计行位于待办列表下方（在最后一条待办与筛选按钮之下）',
    run: async ({ api, page }) => {
      const last = `S10位置末 ${uid()}`;
      await seedMixed(api);
      await createTodo(api, last);
      const want = await liveCounts(api);
      const p = await page('/');
      await waitShown(p, last);
      await waitStats(p, want.total, want.done);
      const geo = await p.evaluate(text => {
        const norm = s => s.replace(/\s+/g, ' ').trim();
        const visible = el => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
        };
        const rect = el => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom };
        };
        const stats = Array.from(document.querySelectorAll('body *')).filter(el => {
          if (norm(el.textContent) !== text || el.querySelector('input') || el.closest('label')) return false;
          return visible(el);
        }).map(rect);
        const rows = Array.from(document.querySelectorAll('input[type=checkbox]')).filter(visible).map(el => rect(el.closest('li') || el));
        const filters = Array.from(document.querySelectorAll('button')).filter(el => visible(el) && ['全部', '未完成', '已完成'].includes(norm(el.textContent))).map(rect);
        return { stats, rows, filters };
      }, statsText(want.total, want.done));
      check(geo.stats.length > 0, '应能找到统计行');
      check(geo.rows.length > 0, '准备：界面上应有待办条目');
      check(geo.filters.length === 3, `准备：应有三个筛选按钮，实际 ${geo.filters.length}`);
      const rowBottom = Math.max(...geo.rows.map(r => r.bottom));
      const filterBottom = Math.max(...geo.filters.map(f => f.bottom));
      check(geo.stats.every(s => s.top >= rowBottom - 1), `统计行应在待办列表下方：统计行 top=${geo.stats.map(s => s.top).join('/')}，最后一条待办 bottom=${rowBottom}`);
      check(geo.stats.every(s => s.top >= filterBottom - 1), `统计行应在筛选按钮下方：统计行 top=${geo.stats.map(s => s.top).join('/')}，筛选按钮 bottom=${filterBottom}`);
    },
  },
  {
    id: 'S10-07',
    name: '界面：新增待办后统计立即更新（总条数加 1，已完成不变）',
    run: async ({ api, page }) => {
      await seedMixed(api);
      const before = await liveCounts(api);
      const p = await page('/');
      await waitStats(p, before.total, before.done);
      const title = `S10新增 ${uid()}`;
      await addViaUi(p, title);
      await waitStats(p, before.total + 1, before.done, `新增后应立即显示「${statsText(before.total + 1, before.done)}」`);
    },
  },
  {
    id: 'S10-08',
    name: '界面：删除未完成待办后统计立即更新（总条数减 1，已完成不变）',
    run: async ({ api, page }) => {
      const victim = `S10删除未完成 ${uid()}`;
      await seedMixed(api);
      await createTodo(api, victim);
      const before = await liveCounts(api);
      const p = await page('/');
      await waitStats(p, before.total, before.done);
      await row(p, victim).getByRole('button', { name: '删除', exact: true }).click();
      await waitHidden(p, victim);
      await waitStats(p, before.total - 1, before.done, `删除未完成待办后应立即显示「${statsText(before.total - 1, before.done)}」`);
    },
  },
  {
    id: 'S10-09',
    name: '界面：删除已完成待办后统计立即更新（总条数与已完成都减 1）',
    run: async ({ api, page }) => {
      const victim = `S10删除已完成 ${uid()}`;
      await seedMixed(api);
      await createDone(api, victim);
      const before = await liveCounts(api);
      const p = await page('/');
      await waitStats(p, before.total, before.done);
      await row(p, victim).getByRole('button', { name: '删除', exact: true }).click();
      await waitHidden(p, victim);
      await waitStats(p, before.total - 1, before.done - 1, `删除已完成待办后应立即显示「${statsText(before.total - 1, before.done - 1)}」`);
    },
  },
  {
    id: 'S10-10',
    name: '界面：勾选完成后统计立即更新（已完成加 1，总条数不变）',
    run: async ({ api, page }) => {
      const target = `S10勾选 ${uid()}`;
      await seedMixed(api);
      await createTodo(api, target);
      const before = await liveCounts(api);
      const p = await page('/');
      await waitStats(p, before.total, before.done);
      await clickCheckbox(p, target);
      await waitStats(p, before.total, before.done + 1, `勾选完成后应立即显示「${statsText(before.total, before.done + 1)}」`);
    },
  },
  {
    id: 'S10-11',
    name: '界面：取消完成后统计立即更新（已完成减 1，总条数不变）',
    run: async ({ api, page }) => {
      const target = `S10取消 ${uid()}`;
      await seedMixed(api);
      await createDone(api, target);
      const before = await liveCounts(api);
      const p = await page('/');
      await waitStats(p, before.total, before.done);
      await row(p, target).getByRole('checkbox').click();
      await waitStats(p, before.total, before.done - 1, `取消完成后应立即显示「${statsText(before.total, before.done - 1)}」`);
    },
  },
  {
    id: 'S10-12',
    name: '界面：切换「未完成」「已完成」「全部」筛选，统计文字不变',
    run: async ({ api, page }) => {
      const open = `S10筛选未完成 ${uid()}`;
      const done = `S10筛选已完成 ${uid()}`;
      await createTodo(api, open);
      await createDone(api, done);
      const want = await liveCounts(api);
      const p = await page('/');
      await waitStats(p, want.total, want.done);
      await filterButton(p, '未完成').click();
      await waitHidden(p, done, '「未完成」筛选下不应显示已完成的待办');
      await waitStats(p, want.total, want.done, '切到「未完成」后统计文字不应改变');
      await filterButton(p, '已完成').click();
      await waitHidden(p, open, '「已完成」筛选下不应显示未完成的待办');
      await waitStats(p, want.total, want.done, '切到「已完成」后统计文字不应改变');
      await filterButton(p, '全部').click();
      await waitShown(p, open);
      await waitShown(p, done);
      await waitStats(p, want.total, want.done, '切回「全部」后统计文字不应改变');
      const others = (await statsLike(p)).filter(t => t !== statsText(want.total, want.done));
      check(others.length === 0, `界面上不应出现与「${statsText(want.total, want.done)}」不同的统计文字：${JSON.stringify(others)}`);
    },
  },
  {
    id: 'S10-13',
    name: '界面：标题里含「共」「条」「已完成」与数字的待办也只算 1 条',
    run: async ({ api, page }) => {
      const tricky = `共 99 条，已完成 99 条 ${uid()}`;
      await createTodo(api, tricky);
      await createDone(api, `已完成 3 条 ${uid()}`);
      const want = await liveCounts(api);
      const p = await page('/');
      await waitShown(p, tricky);
      await waitStats(p, want.total, want.done, `标题含统计字样的待办应只按条数统计，界面应显示「${statsText(want.total, want.done)}」`);
      const like = (await statsLike(p)).filter(t => t !== statsText(want.total, want.done));
      check(like.length === 0, `除「${statsText(want.total, want.done)}」外不应出现别的统计文字（待办标题不算条数）：${JSON.stringify(like)}`);
    },
  },
  {
    id: 'S10-14',
    name: '界面：刷新页面后统计仍与实际待办一致',
    run: async ({ api, page }) => {
      await seedMixed(api);
      const want = await liveCounts(api);
      const p = await page('/');
      await waitStats(p, want.total, want.done);
      await createDone(api, `S10刷新后新增 ${uid()}`);
      const after = await liveCounts(api);
      await p.reload({ waitUntil: 'load' });
      await waitStats(p, after.total, after.done, '刷新后统计应与实际待办一致');
    },
  },
];
