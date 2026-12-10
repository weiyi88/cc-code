// S11 隐藏验收：按 bench/scenarios/S11.json 需求原文（优先级 + 截止日期：新增默认值、POST / PATCH / GET / DELETE 接口、列表显示、优先级筛选按钮）。
// 只依赖需求原文写明的文字与接口；定位一律走可访问性（role / placeholder / text / input[type=date]），不用 testid、不用样式类名。
import {
  uid, check, expectStatus, expectError, until, listTodos, findById, findByTitle, getTodo,
  filterButton, row, addViaUi, waitShown, waitHidden,
} from './lib.mjs';

const PRIORITIES = ['high', 'normal', 'low'];
const LABEL = { high: '高', normal: '普通', low: '低' };
const PRIORITY_FILTERS = ['全部优先级', '高优先级', '低优先级'];

const title = s => `M1${s} ${uid()}`;

async function newTodo(api, t, extra = {}) {
  const r = await api('POST', '/api/todos', { title: t, ...extra });
  expectStatus(r, 201, `POST /api/todos ${t}`);
  check(r.body && r.body.id !== undefined && r.body.id !== null, `POST /api/todos 返回体缺少 id：${JSON.stringify(r.body)}`);
  return r.body;
}

async function markDone(api, id) {
  const r = await api('PATCH', `/api/todos/${encodeURIComponent(id)}`, { done: true });
  expectStatus(r, 200, `PATCH ${id} done=true`);
}

async function cleanup(api, todos) {
  for (const t of todos) {
    if (!t || t.id === undefined) continue;
    await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`).catch(() => {});
  }
}

async function withTodos(api, todos, fn) {
  try {
    return await fn();
  } finally {
    await cleanup(api, todos);
  }
}

function hasFields(t) {
  return t && typeof t === 'object' && 'priority' in t && 'due' in t;
}

const option = (page, name) => page.getByRole('option', { name, exact: true });
const radio = (page, name) => page.getByRole('radio', { name, exact: true });
const priorityBox = page => page.getByRole('combobox').filter({ has: option(page, '普通') });

async function pickPriority(page, name) {
  if ((await radio(page, name).count()) > 0) {
    await radio(page, name).first().check();
    return;
  }
  await priorityBox(page).first().selectOption({ label: name });
}

async function priorityControlText(page) {
  if ((await radio(page, '普通').count()) > 0) {
    for (const name of ['高', '普通', '低']) {
      if (await radio(page, name).first().isChecked()) return name;
    }
    return null;
  }
  const box = priorityBox(page);
  check((await box.count()) > 0, '新增待办处应有选项为「高」「普通」「低」的优先级选择控件');
  return box.first().evaluate(el => {
    const selected = el.options ? el.options[el.selectedIndex] : null;
    return selected ? selected.text : '';
  });
}

const dueInput = page => page.locator('input[type="date"]');
const rowText = (page, t, text) => row(page, t).getByText(text, { exact: true }).first();

async function shownRowText(page, t, text, msg) {
  await until(() => rowText(page, t, text).isVisible(), msg || `待办「${t}」这一行应显示文字「${text}」`);
}

async function rowTextGone(page, t, text, msg) {
  const loc = typeof text === 'string' ? rowText(page, t, text) : row(page, t).getByText(text).first();
  await until(async () => !(await loc.isVisible()), msg || `待办「${t}」这一行不应显示文字「${text}」`);
}

export const cases = [
  {
    id: 'S11-01',
    name: '接口 POST 不传 priority 与 due：返回 201，priority 为 normal，due 为 null',
    run: async ({ api }) => {
      const r = await api('POST', '/api/todos', { title: title('默认') });
      expectStatus(r, 201, 'POST 不带 priority / due');
      await withTodos(api, [r.body], async () => {
        check(r.body.priority === 'normal', `不传 priority 时应为 normal，实际 ${JSON.stringify(r.body)}`);
        check(r.body.due === null, `不传 due 时应为 null，实际 ${JSON.stringify(r.body)}`);
        check(r.body.done === false, `新增待办 done 应为 false，实际 ${JSON.stringify(r.body)}`);
        const got = await getTodo(api, r.body.id);
        check(got && got.priority === 'normal' && got.due === null, `GET 回读应为 priority=normal、due=null，实际 ${JSON.stringify(got)}`);
      });
    },
  },
  {
    id: 'S11-02',
    name: '接口 POST 传 priority 为 high / normal / low：各按传入值保存并回读',
    run: async ({ api }) => {
      const made = [];
      await withTodos(api, made, async () => {
        for (const p of PRIORITIES) {
          const t = await newTodo(api, title(p), { priority: p });
          made.push(t);
          check(t.priority === p, `传 priority=${p} 应返回 ${p}，实际 ${JSON.stringify(t)}`);
          check(t.due === null, `只传 priority=${p} 时 due 应为 null，实际 ${JSON.stringify(t)}`);
          check((await getTodo(api, t.id))?.priority === p, `GET 回读 priority=${p}`);
        }
      });
    },
  },
  {
    id: 'S11-03',
    name: '接口 POST 传 due 为合法日期：原样保存并回读（含闰日）',
    run: async ({ api }) => {
      const made = [];
      await withTodos(api, made, async () => {
        for (const d of ['2026-12-31', '2028-02-29']) {
          const t = await newTodo(api, title(d), { due: d });
          made.push(t);
          check(t.due === d, `传 due=${d} 应返回 due=${d}，实际 ${JSON.stringify(t)}`);
          check(t.priority === 'normal', `只传 due=${d} 时 priority 应为 normal，实际 ${JSON.stringify(t)}`);
          check((await getTodo(api, t.id))?.due === d, `GET 回读 due=${d}`);
        }
      });
    },
  },
  {
    id: 'S11-04',
    name: '接口 POST priority 不合法（urgent、空字符串、大写、数字、布尔）：400 PRIORITY_INVALID，且不新增',
    run: async ({ api }) => {
      const before = (await listTodos(api, '?status=all')).length;
      for (const p of ['urgent', '', 'HIGH', 1, true]) {
        expectError(await api('POST', '/api/todos', { title: title('坏优先级'), priority: p }), 400, 'PRIORITY_INVALID', `POST priority=${JSON.stringify(p)}`);
      }
      check((await listTodos(api, '?status=all')).length === before, 'priority 不合法时不应新增待办');
    },
  },
  {
    id: 'S11-05',
    name: '接口 POST due 格式不对（2026-13-01、31/12/2026、abc）：400 DUE_INVALID，且不新增',
    run: async ({ api }) => {
      const before = (await listTodos(api, '?status=all')).length;
      for (const d of ['2026-13-01', '31/12/2026', 'abc']) {
        expectError(await api('POST', '/api/todos', { title: title('坏日期'), due: d }), 400, 'DUE_INVALID', `POST due=${d}`);
      }
      check((await listTodos(api, '?status=all')).length === before, 'due 不合法时不应新增待办');
    },
  },
  {
    id: 'S11-06',
    name: '接口 POST due 不是合法日期（2026-02-30、2026-04-31、数字）：400 DUE_INVALID，且不新增',
    run: async ({ api }) => {
      const before = (await listTodos(api, '?status=all')).length;
      for (const d of ['2026-02-30', '2026-04-31', 20261231]) {
        expectError(await api('POST', '/api/todos', { title: title('坏日期'), due: d }), 400, 'DUE_INVALID', `POST due=${JSON.stringify(d)}`);
      }
      check((await listTodos(api, '?status=all')).length === before, 'due 不合法时不应新增待办');
    },
  },
  {
    id: 'S11-07',
    name: '接口 POST due 为空字符串：不是合法日期，400 DUE_INVALID',
    run: async ({ api }) => {
      const before = (await listTodos(api, '?status=all')).length;
      expectError(await api('POST', '/api/todos', { title: title('空日期'), due: '' }), 400, 'DUE_INVALID', 'POST due=""');
      check((await listTodos(api, '?status=all')).length === before, 'due 为空字符串时不应新增待办');
    },
  },
  {
    id: 'S11-08',
    name: '接口 PATCH 只带 priority：200，返回更新后的待办，回读生效',
    run: async ({ api }) => {
      const t = await newTodo(api, title('改优先级'));
      await withTodos(api, [t], async () => {
        for (const p of ['high', 'low']) {
          const r = await api('PATCH', `/api/todos/${encodeURIComponent(t.id)}`, { priority: p });
          expectStatus(r, 200, `PATCH priority=${p}`);
          check(r.body && String(r.body.id) === String(t.id) && r.body.priority === p && r.body.title === t.title, `PATCH 应返回更新后的待办（priority=${p}），实际 ${JSON.stringify(r.body)}`);
          check((await getTodo(api, t.id))?.priority === p, `PATCH 后 GET 回读 priority 应为 ${p}`);
        }
      });
    },
  },
  {
    id: 'S11-09',
    name: '接口 PATCH 只带 due：200，返回更新后的待办，回读生效',
    run: async ({ api }) => {
      const t = await newTodo(api, title('改日期'));
      await withTodos(api, [t], async () => {
        const r = await api('PATCH', `/api/todos/${encodeURIComponent(t.id)}`, { due: '2026-12-31' });
        expectStatus(r, 200, 'PATCH due=2026-12-31');
        check(r.body && String(r.body.id) === String(t.id) && r.body.due === '2026-12-31' && r.body.title === t.title, `PATCH 应返回更新后的待办（due=2026-12-31），实际 ${JSON.stringify(r.body)}`);
        check((await getTodo(api, t.id))?.due === '2026-12-31', 'PATCH 后 GET 回读 due 应为 2026-12-31');
      });
    },
  },
  {
    id: 'S11-10',
    name: '接口 PATCH 同时带 done、priority、due：200，三项都更新',
    run: async ({ api }) => {
      const t = await newTodo(api, title('改三项'));
      await withTodos(api, [t], async () => {
        const r = await api('PATCH', `/api/todos/${encodeURIComponent(t.id)}`, { done: true, priority: 'high', due: '2026-12-31' });
        expectStatus(r, 200, 'PATCH done+priority+due');
        check(r.body && r.body.done === true && r.body.priority === 'high' && r.body.due === '2026-12-31', `PATCH 应返回更新后的待办，实际 ${JSON.stringify(r.body)}`);
        const got = await getTodo(api, t.id);
        check(got && got.done === true && got.priority === 'high' && got.due === '2026-12-31', `PATCH 后回读应为 done=true、priority=high、due=2026-12-31，实际 ${JSON.stringify(got)}`);
      });
    },
  },
  {
    id: 'S11-11',
    name: '接口 PATCH priority 不合法：400 PRIORITY_INVALID，待办不变',
    run: async ({ api }) => {
      const t = await newTodo(api, title('坏改优先级'));
      await withTodos(api, [t], async () => {
        for (const p of ['urgent', '', 1]) {
          expectError(await api('PATCH', `/api/todos/${encodeURIComponent(t.id)}`, { priority: p }), 400, 'PRIORITY_INVALID', `PATCH priority=${JSON.stringify(p)}`);
        }
        const got = await getTodo(api, t.id);
        check(got && got.priority === 'normal' && got.done === false, `PATCH 失败后待办应不变，实际 ${JSON.stringify(got)}`);
      });
    },
  },
  {
    id: 'S11-12',
    name: '接口 PATCH due 不合法：400 DUE_INVALID，待办不变',
    run: async ({ api }) => {
      const t = await newTodo(api, title('坏改日期'));
      await withTodos(api, [t], async () => {
        for (const d of ['2026-13-01', '31/12/2026', 'abc', '2026-02-30']) {
          expectError(await api('PATCH', `/api/todos/${encodeURIComponent(t.id)}`, { due: d }), 400, 'DUE_INVALID', `PATCH due=${d}`);
        }
        const got = await getTodo(api, t.id);
        check(got && got.due === null && got.done === false, `PATCH 失败后待办应不变，实际 ${JSON.stringify(got)}`);
      });
    },
  },
  {
    id: 'S11-13',
    name: '接口 GET /api/todos 返回的每一项都有 priority 与 due 两个字段（不带参数、status=all、status=active）',
    run: async ({ api }) => {
      const made = [];
      await withTodos(api, made, async () => {
        made.push(await newTodo(api, title('字段甲')));
        made.push(await newTodo(api, title('字段乙'), { priority: 'high', due: '2026-12-31' }));
        await markDone(api, made[1].id);
        made.push(await newTodo(api, title('字段丙'), { priority: 'low' }));
        for (const q of ['', '?status=all', '?status=active']) {
          const list = await listTodos(api, q);
          check(list.every(hasFields), `GET /api/todos${q} 的每一项都应有 priority 与 due 两个字段，实际 ${JSON.stringify(list)}`);
          check(list.every(t => PRIORITIES.includes(t.priority) && (t.due === null || typeof t.due === 'string')), `GET /api/todos${q} 的 priority 应为 high/normal/low，due 为字符串或 null，实际 ${JSON.stringify(list)}`);
        }
        const all = await listTodos(api, '?status=all');
        const a = findById(all, made[0].id);
        const b = findById(all, made[1].id);
        const c = findById(all, made[2].id);
        check(a && a.priority === 'normal' && a.due === null, `默认待办应为 normal / null，实际 ${JSON.stringify(a)}`);
        check(b && b.priority === 'high' && b.due === '2026-12-31', `高优先级待办应为 high / 2026-12-31，实际 ${JSON.stringify(b)}`);
        check(c && c.priority === 'low' && c.due === null, `低优先级待办应为 low / null，实际 ${JSON.stringify(c)}`);
        check(hasFields(a) && hasFields(b) && hasFields(c) && a.title === made[0].title && b.title === made[1].title, '加字段后原有 id、title 仍应正确');
      });
    },
  },
  {
    id: 'S11-14',
    name: '接口 GET ?priority=high / normal / low：只返回该优先级的待办',
    run: async ({ api }) => {
      const made = [];
      await withTodos(api, made, async () => {
        const h = await newTodo(api, title('筛选高'), { priority: 'high' });
        const n = await newTodo(api, title('筛选普'));
        const l = await newTodo(api, title('筛选低'), { priority: 'low' });
        made.push(h, n, l);
        for (const [p, want, miss1, miss2] of [['high', h, n, l], ['normal', n, h, l], ['low', l, h, n]]) {
          const list = await listTodos(api, `?priority=${p}`);
          check(findById(list, want.id), `priority=${p} 应返回该优先级的待办`);
          check(!findById(list, miss1.id) && !findById(list, miss2.id), `priority=${p} 不应返回其他优先级的待办`);
          check(list.every(t => t.priority === p), `priority=${p} 返回的每一项都应是该优先级，实际 ${JSON.stringify(list.map(t => t.priority))}`);
        }
      });
    },
  },
  {
    id: 'S11-15',
    name: '接口 GET priority 与 status 同时生效',
    run: async ({ api }) => {
      const made = [];
      await withTodos(api, made, async () => {
        const ha = await newTodo(api, title('高未完成'), { priority: 'high' });
        const hd = await newTodo(api, title('高已完成'), { priority: 'high' });
        const na = await newTodo(api, title('普未完成'));
        const la = await newTodo(api, title('低未完成'), { priority: 'low' });
        made.push(ha, hd, na, la);
        await markDone(api, hd.id);
        const active = await listTodos(api, '?priority=high&status=active');
        check(findById(active, ha.id) && !findById(active, hd.id) && !findById(active, na.id) && !findById(active, la.id), 'priority=high&status=active 应只返回高优先级的未完成待办');
        const done = await listTodos(api, '?priority=high&status=done');
        check(findById(done, hd.id) && !findById(done, ha.id) && !findById(done, na.id), 'priority=high&status=done 应只返回高优先级的已完成待办');
        const all = await listTodos(api, '?priority=high&status=all');
        check(findById(all, ha.id) && findById(all, hd.id) && !findById(all, na.id), 'priority=high&status=all 应返回全部高优先级待办');
        const low = await listTodos(api, '?priority=low&status=active');
        check(findById(low, la.id) && !findById(low, ha.id), 'priority=low&status=active 应只返回低优先级的未完成待办');
        const doneLow = await listTodos(api, '?priority=low&status=done');
        check(doneLow.every(t => t.priority === 'low'), 'priority=low&status=done 不应返回其他优先级的待办');
      });
    },
  },
  {
    id: 'S11-16',
    name: '接口 GET priority 不合法（urgent、大写、数字）：400 PRIORITY_INVALID',
    run: async ({ api }) => {
      expectError(await api('GET', '/api/todos?priority=urgent'), 400, 'PRIORITY_INVALID', 'GET priority=urgent');
      expectError(await api('GET', '/api/todos?priority=HIGH'), 400, 'PRIORITY_INVALID', 'GET priority=HIGH');
      expectError(await api('GET', '/api/todos?priority=1'), 400, 'PRIORITY_INVALID', 'GET priority=1');
      expectError(await api('GET', '/api/todos?priority=urgent&status=active'), 400, 'PRIORITY_INVALID', 'GET priority=urgent&status=active');
    },
  },
  {
    id: 'S11-17',
    name: '接口 DELETE /api/todos?priority=low：200 与 {deleted: 低优先级条数}，只删低优先级（含已完成）',
    run: async ({ api }) => {
      const made = [];
      await withTodos(api, made, async () => {
        const l1 = await newTodo(api, title('批删低甲'), { priority: 'low' });
        const l2 = await newTodo(api, title('批删低乙'), { priority: 'low' });
        const h = await newTodo(api, title('批删保留高'), { priority: 'high' });
        const n = await newTodo(api, title('批删保留普'));
        made.push(l1, l2, h, n);
        await markDone(api, l2.id);
        const nLow = (await listTodos(api, '?status=all')).filter(t => t.priority === 'low').length;
        const r = await api('DELETE', '/api/todos?priority=low');
        expectStatus(r, 200, 'DELETE /api/todos?priority=low');
        check(r.body && r.body.deleted === nLow, `返回应为 {deleted: ${nLow}}，实际 ${JSON.stringify(r.body)}`);
        const all = await listTodos(api, '?status=all');
        check(!findById(all, l1.id) && !findById(all, l2.id), '低优先级待办（含已完成）应全部删除');
        check(findById(all, h.id) && findById(all, n.id), '高优先级与普通待办应保留');
        check(all.every(t => t.priority !== 'low'), '删除后不应还有低优先级待办');
      });
    },
  },
  {
    id: 'S11-18',
    name: '接口没有低优先级待办时 DELETE /api/todos?priority=low：200 与 {deleted: 0}，其余不变',
    run: async ({ api }) => {
      const h = await newTodo(api, title('零删高'), { priority: 'high' });
      const n = await newTodo(api, title('零删普'));
      await withTodos(api, [h, n], async () => {
        expectStatus(await api('DELETE', '/api/todos?priority=low'), 200, '准备：先删掉已有的低优先级待办');
        const low = (await listTodos(api, '?status=all')).filter(t => t.priority === 'low').length;
        check(low === 0, `准备：此时不应有低优先级待办，实际 ${low} 条`);
        const before = (await listTodos(api, '?status=all')).length;
        const r = await api('DELETE', '/api/todos?priority=low');
        expectStatus(r, 200, 'DELETE /api/todos?priority=low（没有低优先级）');
        check(r.body && r.body.deleted === 0, `返回应为 {deleted: 0}，实际 ${JSON.stringify(r.body)}`);
        const after = await listTodos(api, '?status=all');
        check(findById(after, h.id) && findById(after, n.id), '没有低优先级待办时其他待办不应被删除');
        check(after.length === before, '没有低优先级待办时不应删除任何待办');
      });
    },
  },
  {
    id: 'S11-19',
    name: '界面：不选优先级直接新增，这一行显示「普通」且没有「截止」文字；接口里为 normal / null',
    run: async ({ api, page }) => {
      const t = title('界面默认');
      let made;
      try {
        const p = await page('/');
        await addViaUi(p, t);
        await waitShown(p, t, '界面新增的待办应出现在列表');
        await shownRowText(p, t, '普通');
        await rowTextGone(p, t, /^截止/, '没有截止日期的待办不应显示「截止」文字');
        await until(async () => findByTitle(await listTodos(api, '?status=all'), t)?.priority === 'normal', '界面新增的待办接口里 priority 应为 normal');
        made = findByTitle(await listTodos(api, '?status=all'), t);
        check(made && made.due === null, `界面不填截止日期时接口里 due 应为 null，实际 ${JSON.stringify(made)}`);
      } finally {
        await cleanup(api, [made]);
      }
    },
  },
  {
    id: 'S11-20',
    name: '界面：新增处的优先级选择控件默认选中「普通」',
    run: async ({ page }) => {
      const p = await page('/');
      const selected = await priorityControlText(p);
      check(selected === '普通', `优先级选择控件默认应选中「普通」，实际 ${JSON.stringify(selected)}`);
    },
  },
  {
    id: 'S11-21',
    name: '界面：选「高」或「低」后新增，这一行显示对应优先级文字，接口里也是对应值',
    run: async ({ api, page }) => {
      const made = [];
      await withTodos(api, made, async () => {
        const p = await page('/');
        for (const [name, value] of [['高', 'high'], ['低', 'low']]) {
          const t = title(`界面${name}`);
          await p.getByPlaceholder('输入待办标题', { exact: true }).fill(t);
          await pickPriority(p, name);
          await p.getByRole('button', { name: '添加', exact: true }).click();
          await waitShown(p, t, `选「${name}」后新增的待办应出现在列表`);
          await shownRowText(p, t, name);
          await until(async () => findByTitle(await listTodos(api, '?status=all'), t)?.priority === value, `选「${name}」新增的待办接口里 priority 应为 ${value}`);
          made.push(findByTitle(await listTodos(api, '?status=all'), t));
        }
      });
    },
  },
  {
    id: 'S11-22',
    name: '界面：填截止日期 2026-12-31 后新增，标题下方显示「截止 2026-12-31」，接口 due 相同',
    run: async ({ api, page }) => {
      const t = title('界面日期');
      let made;
      try {
        const p = await page('/');
        await p.getByPlaceholder('输入待办标题', { exact: true }).fill(t);
        await dueInput(p).fill('2026-12-31');
        await p.getByRole('button', { name: '添加', exact: true }).click();
        await waitShown(p, t, '填截止日期后新增的待办应出现在列表');
        await shownRowText(p, t, '截止 2026-12-31');
        await shownRowText(p, t, '普通');
        const titleBox = await row(p, t).getByText(t, { exact: true }).first().boundingBox();
        const dueBox = await rowText(p, t, '截止 2026-12-31').boundingBox();
        check(titleBox && dueBox && dueBox.y >= titleBox.y + titleBox.height - 2, `「截止 2026-12-31」应显示在标题下方（标题 ${JSON.stringify(titleBox)}，截止 ${JSON.stringify(dueBox)}）`);
        await until(async () => findByTitle(await listTodos(api, '?status=all'), t)?.due === '2026-12-31', '界面填的截止日期接口里 due 应为 2026-12-31');
        made = findByTitle(await listTodos(api, '?status=all'), t);
      } finally {
        await cleanup(api, [made]);
      }
    },
  },
  {
    id: 'S11-23',
    name: '界面：截止日期早于今天（2000-01-01）的待办这一行显示「已逾期」；未来日期（2999-12-31）不显示',
    run: async ({ api, page }) => {
      const past = await newTodo(api, title('逾期'), { due: '2000-01-01' });
      const future = await newTodo(api, title('未来'), { due: '2999-12-31', priority: 'high' });
      await withTodos(api, [past, future], async () => {
        const p = await page('/');
        await waitShown(p, past.title);
        await waitShown(p, future.title);
        await shownRowText(p, past.title, '已逾期');
        await shownRowText(p, past.title, '普通');
        await rowTextGone(p, future.title, '已逾期', '截止日期不早于今天的待办不应显示「已逾期」');
        await shownRowText(p, future.title, '截止 2999-12-31');
        await shownRowText(p, future.title, '高');
      });
    },
  },
  {
    id: 'S11-24',
    name: '界面：状态筛选按钮右边有「全部优先级」「高优先级」「低优先级」三个按钮',
    run: async ({ page }) => {
      const p = await page('/');
      await until(() => filterButton(p, '已完成').first().isVisible(), '应有状态筛选按钮「已完成」');
      for (const name of PRIORITY_FILTERS) {
        await until(() => filterButton(p, name).first().isVisible(), `应有优先级筛选按钮「${name}」`);
      }
      const doneBox = await filterButton(p, '已完成').first().boundingBox();
      for (const name of PRIORITY_FILTERS) {
        const box = await filterButton(p, name).first().boundingBox();
        check(box && doneBox && box.x >= doneBox.x + doneBox.width - 1, `「${name}」应在状态筛选按钮右边（「已完成」右边 ${doneBox && doneBox.x + doneBox.width}，「${name}」左边 ${box && box.x}）`);
      }
    },
  },
  {
    id: 'S11-25',
    name: '界面：点「高优先级」只显示高优先级待办，并与「已完成」「未完成」同时生效；点「全部优先级」恢复',
    run: async ({ api, page }) => {
      const made = [];
      await withTodos(api, made, async () => {
        const ha = await newTodo(api, title('界面高未完成'), { priority: 'high' });
        const hd = await newTodo(api, title('界面高已完成'), { priority: 'high' });
        const na = await newTodo(api, title('界面普未完成'));
        const la = await newTodo(api, title('界面低未完成'), { priority: 'low' });
        made.push(ha, hd, na, la);
        await markDone(api, hd.id);
        const p = await page('/');
        for (const t of made) await waitShown(p, t.title);
        await filterButton(p, '高优先级').first().click();
        await waitShown(p, ha.title, '点「高优先级」后应显示高优先级待办');
        await waitShown(p, hd.title);
        await waitHidden(p, na.title, '点「高优先级」后不应显示普通优先级待办');
        await waitHidden(p, la.title, '点「高优先级」后不应显示低优先级待办');
        await filterButton(p, '已完成').click();
        await waitShown(p, hd.title, '「高优先级」+「已完成」应显示高优先级且已完成的待办');
        await waitHidden(p, ha.title, '「高优先级」+「已完成」不应显示高优先级未完成的待办');
        await filterButton(p, '未完成').click();
        await waitShown(p, ha.title, '「高优先级」+「未完成」应显示高优先级且未完成的待办');
        await waitHidden(p, hd.title, '「高优先级」+「未完成」不应显示高优先级已完成的待办');
        await waitHidden(p, na.title, '「高优先级」+「未完成」不应显示普通优先级待办');
        await filterButton(p, '全部优先级').first().click();
        await waitShown(p, na.title, '点「全部优先级」后应恢复显示其他优先级的待办');
        await waitShown(p, la.title);
        await waitShown(p, ha.title);
        await waitHidden(p, hd.title, '点「全部优先级」后状态筛选「未完成」仍应生效');
        await filterButton(p, '全部').click();
        await waitShown(p, hd.title, '点「全部」后应显示全部待办');
      });
    },
  },
  {
    id: 'S11-26',
    name: '界面：点「低优先级」只显示低优先级待办，点「全部优先级」恢复',
    run: async ({ api, page }) => {
      const made = [];
      await withTodos(api, made, async () => {
        const l = await newTodo(api, title('界面低筛选'), { priority: 'low' });
        const h = await newTodo(api, title('界面高筛选'), { priority: 'high' });
        const n = await newTodo(api, title('界面普筛选'));
        made.push(l, h, n);
        const p = await page('/');
        for (const t of made) await waitShown(p, t.title);
        await filterButton(p, '低优先级').first().click();
        await waitShown(p, l.title, '点「低优先级」后应显示低优先级待办');
        await waitHidden(p, h.title, '点「低优先级」后不应显示高优先级待办');
        await waitHidden(p, n.title, '点「低优先级」后不应显示普通优先级待办');
        await filterButton(p, '全部优先级').first().click();
        await waitShown(p, h.title, '点「全部优先级」后应恢复显示高优先级待办');
        await waitShown(p, n.title, '点「全部优先级」后应恢复显示普通优先级待办');
        await waitShown(p, l.title);
      });
    },
  },
];
