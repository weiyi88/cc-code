// S2 隐藏验收：按 bench/scenarios/S2.json 需求原文（搜索框「搜索待办」、不区分大小写包含匹配、清空恢复、与状态筛选叠加、接口参数 q）。
import {
  uid, check, createTodo, listTodos, findById, getTodo,
  filterButton, searchInput, addViaUi, waitShown, waitHidden, until,
} from './lib.mjs';

function kw() {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  let s = '';
  for (let i = 0; i < 6; i++) s += letters[Math.floor(Math.random() * letters.length)];
  return `kw${s}`;
}

async function seed(api) {
  const k = kw();
  const lower = `S2苹果 ${k} ${uid()}`;
  const upper = `S2香蕉 ${k.toUpperCase()} ${uid()}`;
  const other = `S2樱桃 ${uid()}`;
  const tl = await createTodo(api, lower);
  const tu = await createTodo(api, upper);
  const to = await createTodo(api, other);
  return { k, lower, upper, other, tl, tu, to };
}

const ids = arr => arr.map(t => String(t.id));

export const cases = [
  {
    id: 'S2-01',
    name: '接口 GET /api/todos?q= 只返回标题包含关键字的待办（不区分大小写）',
    run: async ({ api }) => {
      const s = await seed(api);
      const r = await listTodos(api, `?q=${encodeURIComponent(s.k)}`);
      check(findById(r, s.tl.id), `q=${s.k} 应返回小写标题的待办`);
      check(findById(r, s.tu.id), `q=${s.k} 应返回大写标题的待办（不区分大小写）`);
      check(!findById(r, s.to.id), `q=${s.k} 不应返回标题不含关键字的待办`);
      check(r.every(t => String(t.title).toLowerCase().includes(s.k)), `q=${s.k} 返回的每一项标题都应包含关键字`);
    },
  },
  {
    id: 'S2-02',
    name: '接口 q 用大写关键字也能匹配小写标题',
    run: async ({ api }) => {
      const s = await seed(api);
      const r = await listTodos(api, `?q=${encodeURIComponent(s.k.toUpperCase())}`);
      check(findById(r, s.tl.id) && findById(r, s.tu.id), 'q 为大写时也应同时返回大小写不同的匹配项');
      check(!findById(r, s.to.id), 'q 为大写时不应返回不匹配的待办');
    },
  },
  {
    id: 'S2-03',
    name: '接口 q 与 status 同时生效',
    run: async ({ api }) => {
      const s = await seed(api);
      const p = await api('PATCH', `/api/todos/${encodeURIComponent(s.tl.id)}`, { done: true });
      check(p.status === 200, `PATCH done=true 期望 200，实际 ${p.status}`);
      const q = encodeURIComponent(s.k);
      const done = await listTodos(api, `?status=done&q=${q}`);
      const active = await listTodos(api, `?status=active&q=${q}`);
      const all = await listTodos(api, `?status=all&q=${q}`);
      check(findById(done, s.tl.id) && !findById(done, s.tu.id) && !findById(done, s.to.id), 'status=done&q 应只返回已完成且匹配的待办');
      check(findById(active, s.tu.id) && !findById(active, s.tl.id) && !findById(active, s.to.id), 'status=active&q 应只返回未完成且匹配的待办');
      check(findById(all, s.tl.id) && findById(all, s.tu.id) && !findById(all, s.to.id), 'status=all&q 应返回全部匹配的待办');
    },
  },
  {
    id: 'S2-04',
    name: '接口 q 为空时等同不搜索，返回全部',
    run: async ({ api }) => {
      const s = await seed(api);
      const r = await listTodos(api, '?status=all&q=');
      for (const t of [s.tl, s.tu, s.to]) check(findById(r, t.id), `q 为空时应返回全部待办，缺少 ${t.title}`);
      const plain = await listTodos(api, '?status=all');
      check(ids(plain).every(id => ids(r).includes(id)), 'q 为空时结果应与不带 q 相同');
    },
  },
  {
    id: 'S2-05',
    name: '界面有占位「搜索待办」的搜索框，输入关键字后只显示匹配的待办',
    run: async ({ api, page }) => {
      const s = await seed(api);
      const p = await page('/');
      await waitShown(p, s.other);
      await until(() => searchInput(p).isVisible(), '应有占位文字为「搜索待办」的搜索框');
      await searchInput(p).fill(s.k);
      await waitHidden(p, s.other, '输入关键字后不应显示不匹配的待办');
      await waitShown(p, s.lower, '输入关键字后应显示匹配的待办');
      await waitShown(p, s.upper, '输入小写关键字也应显示大写标题的待办（不区分大小写）');
    },
  },
  {
    id: 'S2-06',
    name: '界面搜索不区分大小写：输入大写关键字也显示小写标题',
    run: async ({ api, page }) => {
      const s = await seed(api);
      const p = await page('/');
      await waitShown(p, s.other);
      await searchInput(p).fill(s.k.toUpperCase());
      await waitHidden(p, s.other, '输入大写关键字后不应显示不匹配的待办');
      await waitShown(p, s.lower, '输入大写关键字应显示小写标题的待办');
      await waitShown(p, s.upper, '输入大写关键字应显示大写标题的待办');
    },
  },
  {
    id: 'S2-07',
    name: '界面清空搜索框后恢复显示全部',
    run: async ({ api, page }) => {
      const s = await seed(api);
      const p = await page('/');
      await waitShown(p, s.other);
      await searchInput(p).fill(s.k);
      await waitHidden(p, s.other, '输入关键字后不应显示不匹配的待办');
      await searchInput(p).fill('');
      await waitShown(p, s.other, '清空搜索框后应恢复显示全部待办');
      await waitShown(p, s.lower);
      await waitShown(p, s.upper);
    },
  },
  {
    id: 'S2-08',
    name: '界面搜索与状态筛选同时生效',
    run: async ({ api, page }) => {
      const s = await seed(api);
      const r = await api('PATCH', `/api/todos/${encodeURIComponent(s.tl.id)}`, { done: true });
      check(r.status === 200, `PATCH done=true 期望 200，实际 ${r.status}`);
      const p = await page('/');
      await waitShown(p, s.other);
      await searchInput(p).fill(s.k);
      await filterButton(p, '已完成').click();
      await waitShown(p, s.lower, '搜索 +「已完成」应显示已完成且匹配的待办');
      await waitHidden(p, s.upper, '搜索 +「已完成」不应显示未完成的匹配项');
      await waitHidden(p, s.other, '搜索 +「已完成」不应显示不匹配的待办');
      await filterButton(p, '未完成').click();
      await waitShown(p, s.upper, '搜索 +「未完成」应显示未完成且匹配的待办');
      await waitHidden(p, s.lower, '搜索 +「未完成」不应显示已完成的匹配项');
      await waitHidden(p, s.other, '搜索 +「未完成」不应显示不匹配的待办');
      await searchInput(p).fill('');
      await waitShown(p, s.other, '清空搜索后「未完成」筛选仍应生效并显示未完成的待办');
      await waitHidden(p, s.lower, '清空搜索后「未完成」筛选仍不应显示已完成的待办');
    },
  },
  {
    id: 'S2-09',
    name: '原有功能不受影响：界面新增待办仍可用',
    run: async ({ api, page }) => {
      const title = `S2新增 ${uid()}`;
      const p = await page('/');
      await addViaUi(p, title);
      await waitShown(p, title, '加搜索后，界面新增的待办仍应出现在列表');
      await until(async () => (await listTodos(api, '?status=all')).some(t => t.title === title), '界面新增的待办接口应能查到');
      const t = (await listTodos(api, '?status=all')).find(x => x.title === title);
      check((await getTodo(api, t.id))?.done === false, '新增待办应为未完成');
    },
  },
];
