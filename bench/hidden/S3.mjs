// S3 隐藏验收：按 bench/scenarios/S3.json 需求原文（主色 #15803D 用于「添加」按钮背景与选中的筛选按钮，圆角 10px，其它不变）。
import {
  uid, check, until, createTodo, listTodos, findByTitle, getTodo, expectStatus, expectError,
  titleInput, addButton, filterButton, row, addViaUi, waitShown, waitHidden, clickCheckbox, textVisible,
} from './lib.mjs';

const GREEN = 'rgb(21, 128, 61)';
const CORNERS = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'];

const bg = loc => loc.evaluate(el => getComputedStyle(el).backgroundColor);
const radii = (loc, keys) => loc.evaluate((el, ks) => ks.map(k => getComputedStyle(el)[k]), keys);

async function settle(p) {
  await p.mouse.move(0, 0);
  await p.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
}

async function waitBg(loc, want, what) {
  let last = '';
  await until(async () => (last = await bg(loc)) === want, `${what}背景色应为 ${want}`, 3000).catch(e => {
    throw new Error(`${e.message}，实际 ${last}`);
  });
}

async function waitRadius(loc, what) {
  let last = [];
  await until(async () => (last = await radii(loc, CORNERS)).every(v => v === '10px'), `${what}圆角应为 10px`, 3000).catch(e => {
    throw new Error(`${e.message}，实际 ${last.join(' ')}`);
  });
}

export const cases = [
  {
    id: 'S3-01',
    name: '「添加」按钮背景色为 #15803D（rgb(21, 128, 61)）',
    run: async ({ page }) => {
      const p = await page('/');
      await until(() => addButton(p).isVisible(), '应有文字为「添加」的按钮');
      await titleInput(p).fill(`S3颜色 ${uid()}`);
      await settle(p);
      await waitBg(addButton(p), GREEN, '「添加」按钮');
    },
  },
  {
    id: 'S3-02',
    name: '「添加」按钮圆角为 10px',
    run: async ({ page }) => {
      const p = await page('/');
      await until(() => addButton(p).isVisible(), '应有文字为「添加」的按钮');
      await waitRadius(addButton(p), '「添加」按钮');
    },
  },
  {
    id: 'S3-03',
    name: '选中的筛选按钮背景色为 #15803D（依次选中「全部」「未完成」「已完成」）',
    run: async ({ page }) => {
      const p = await page('/');
      for (const name of ['未完成', '已完成', '全部']) {
        const b = filterButton(p, name);
        await b.click();
        await settle(p);
        await waitBg(b, GREEN, `选中的「${name}」筛选按钮`);
      }
    },
  },
  {
    id: 'S3-04',
    name: '筛选按钮圆角为 10px',
    run: async ({ page }) => {
      const p = await page('/');
      for (const name of ['全部', '未完成', '已完成']) {
        await until(() => filterButton(p, name).isVisible(), `应有文字为「${name}」的筛选按钮`);
        await waitRadius(filterButton(p, name), `「${name}」筛选按钮`);
      }
    },
  },
  {
    id: 'S3-05',
    name: '其它不变：未选中的筛选按钮不用主色背景，选中状态仍可区分',
    run: async ({ page }) => {
      const p = await page('/');
      await filterButton(p, '未完成').click();
      await settle(p);
      await until(async () => (await filterButton(p, '未完成').getAttribute('aria-pressed')) === 'true' || (await bg(filterButton(p, '未完成'))) === GREEN, '点「未完成」后它应变为选中', 3000);
      await p.waitForTimeout(800);
      const selected = await bg(filterButton(p, '未完成'));
      for (const name of ['全部', '已完成']) {
        const got = await bg(filterButton(p, name));
        check(got !== GREEN, `未选中的「${name}」筛选按钮背景不应是主色 ${GREEN}`);
        check(got !== selected, `未选中的「${name}」筛选按钮背景应与选中的「未完成」不同（都是 ${got}）`);
      }
    },
  },
  {
    id: 'S3-06',
    name: '功能没被弄坏：界面新增、勾选完成、按筛选显示、删除仍可用，界面文字不变',
    run: async ({ api, page }) => {
      const title = `S3功能 ${uid()}`;
      const p = await page('/');
      await until(() => titleInput(p).isVisible(), '应有占位文字为「输入待办标题」的输入框');
      await addViaUi(p, title);
      await waitShown(p, title, '改风格后，界面新增的待办仍应出现在列表');
      const t = await until(async () => findByTitle(await listTodos(api, '?status=all'), title), '界面新增的待办接口应能查到');
      await clickCheckbox(p, title);
      await until(async () => (await getTodo(api, t.id))?.done === true, '勾选后接口中应为 done=true');
      await filterButton(p, '未完成').click();
      await waitHidden(p, title, '「未完成」筛选不应显示已完成的待办');
      await filterButton(p, '已完成').click();
      await waitShown(p, title, '「已完成」筛选应显示已完成的待办');
      await row(p, title).getByRole('button', { name: '删除', exact: true }).click();
      await waitHidden(p, title, '点「删除」后待办应从列表消失');
      await until(async () => !findByTitle(await listTodos(api, '?status=all'), title), '点「删除」后接口不应再有该待办');
      await addViaUi(p, '  ');
      await until(() => textVisible(p, '标题不能为空'), '空标题仍应提示「标题不能为空」');
    },
  },
  {
    id: 'S3-07',
    name: '接口不变：POST 201 / 400、PATCH 200、DELETE 204 / 404',
    run: async ({ api }) => {
      const t = await createTodo(api, `S3接口 ${uid()}`);
      expectError(await api('POST', '/api/todos', { title: '' }), 400, 'TITLE_REQUIRED', 'POST 空标题');
      expectError(await api('POST', '/api/todos', { title: '字'.repeat(101) }), 400, 'TITLE_TOO_LONG', 'POST 101 字');
      const path = `/api/todos/${encodeURIComponent(t.id)}`;
      expectStatus(await api('PATCH', path, { done: true }), 200, 'PATCH done=true');
      expectStatus(await api('DELETE', path), 204, 'DELETE');
      expectError(await api('DELETE', path), 404, 'TODO_NOT_FOUND', 'DELETE 不存在的 id');
    },
  },
];
