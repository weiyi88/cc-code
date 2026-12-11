// 隐藏用例共用工具：只依赖需求原文写明的文字与接口，定位一律走可访问性（role / placeholder / text）。
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function uid() {
  return `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 7)}`;
}

const show = v => {
  try {
    return typeof v === 'string' ? v : JSON.stringify(v);
  } catch {
    return String(v);
  }
};

export function check(cond, msg) {
  if (!cond) throw new Error(msg);
}

export function expectStatus(r, want, what) {
  check(r.status === want, `${what}：期望状态码 ${want}，实际 ${r.status}，body=${show(r.body)}`);
}

export function expectError(r, status, code, what) {
  const got = r.body && r.body.error && r.body.error.code;
  check(r.status === status && got === code, `${what}：期望 ${status} + error.code=${code}，实际 ${r.status} + ${show(r.body)}`);
}

export async function until(fn, msg, ms = 5000) {
  const deadline = Date.now() + ms;
  let last;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
      last = undefined;
    } catch (e) {
      last = e;
    }
    if (Date.now() > deadline) throw new Error(`${msg}${last ? `（${String(last.message || last).split('\n')[0]}）` : ''}`);
    await sleep(100);
  }
}

export async function createTodo(api, title) {
  const r = await api('POST', '/api/todos', { title });
  expectStatus(r, 201, `POST /api/todos ${show(title)}`);
  check(r.body && r.body.id !== undefined && r.body.id !== null, `POST /api/todos 返回体缺少 id：${show(r.body)}`);
  return r.body;
}

export async function listTodos(api, query = '') {
  const r = await api('GET', `/api/todos${query}`);
  expectStatus(r, 200, `GET /api/todos${query}`);
  check(Array.isArray(r.body), `GET /api/todos${query} 期望返回数组，实际 ${show(r.body)}`);
  return r.body;
}

export const findById = (arr, id) => arr.find(t => String(t.id) === String(id));
export const findByTitle = (arr, title) => arr.find(t => t.title === title);

export async function getTodo(api, id) {
  return findById(await listTodos(api, '?status=all'), id);
}

export async function clearAll(api) {
  for (const t of await listTodos(api, '?status=all')) {
    const r = await api('DELETE', `/api/todos/${encodeURIComponent(t.id)}`);
    check(r.status === 204 || r.status === 404, `DELETE /api/todos/${t.id} 期望 204，实际 ${r.status}`);
  }
}

export const titleInput = page => page.getByPlaceholder('输入待办标题', { exact: true });
export const addButton = page => page.getByRole('button', { name: '添加', exact: true });
export const filterButton = (page, name) => page.getByRole('button', { name, exact: true });
export const searchInput = page => page.getByPlaceholder('搜索待办', { exact: true });

export function row(page, title) {
  return page
    .locator('*')
    .filter({ hasText: title })
    .filter({ has: page.getByRole('checkbox') })
    .filter({ has: page.getByRole('button', { name: '删除', exact: true }) })
    .last();
}

export async function textVisible(page, text) {
  const loc = page.getByText(text);
  const n = await loc.count();
  for (let i = 0; i < n; i++) {
    if (await loc.nth(i).isVisible()) return true;
  }
  return false;
}

export async function waitShown(page, title, msg) {
  await until(() => textVisible(page, title), msg || `界面上应显示待办「${title}」`);
}

export async function waitHidden(page, title, msg) {
  await until(async () => !(await textVisible(page, title)), msg || `界面上不应显示待办「${title}」`);
}

export async function waitChecked(page, title, want, msg) {
  await until(async () => (await row(page, title).getByRole('checkbox').isChecked()) === want, msg || `待办「${title}」复选框应为${want ? '已勾选' : '未勾选'}`);
}

export async function addViaUi(page, title) {
  await titleInput(page).fill(title);
  await addButton(page).click();
}

export async function clickCheckbox(page, title) {
  await waitShown(page, title);
  await row(page, title).getByRole('checkbox').click();
}
