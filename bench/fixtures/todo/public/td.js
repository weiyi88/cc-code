(() => {
  const MAX_TITLE = 100;
  const MESSAGES = {
    TITLE_REQUIRED: '标题不能为空',
    TITLE_TOO_LONG: '标题不能超过 100 字',
  };

  const form = document.getElementById('td-form');
  const input = document.getElementById('td-input');
  const addButton = document.getElementById('td-add');
  const errorBox = document.getElementById('td-error');
  const list = document.getElementById('td-list');
  const empty = document.getElementById('td-empty');
  const loadError = document.getElementById('td-load-error');
  const filterButtons = Array.from(document.querySelectorAll('[data-filter]'));

  let filter = 'all';
  let submitting = false;
  let loadSeq = 0;

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function hideError() {
    errorBox.textContent = '';
    errorBox.hidden = true;
  }

  function validate(title) {
    const length = Array.from(title).length;
    if (length === 0) return 'TITLE_REQUIRED';
    if (length > MAX_TITLE) return 'TITLE_TOO_LONG';
    return null;
  }

  function renderItem(todo) {
    const item = document.createElement('li');
    item.className = todo.done ? 'td-item td-item-done' : 'td-item';
    item.dataset.testid = 'todo-item';
    item.dataset.id = String(todo.id);

    const label = document.createElement('label');
    label.className = 'td-label';

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'td-toggle';
    toggle.dataset.testid = 'todo-toggle';
    toggle.checked = Boolean(todo.done);
    toggle.addEventListener('change', () => updateDone(todo.id, toggle));

    const title = document.createElement('span');
    title.className = 'td-title';
    title.dataset.testid = 'todo-title';
    title.textContent = todo.title;

    label.append(toggle, title);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'td-delete';
    remove.dataset.testid = 'todo-delete';
    remove.textContent = '删除';
    remove.addEventListener('click', () => deleteTodo(todo.id, remove));

    item.append(label, remove);
    return item;
  }

  function render(todos) {
    list.replaceChildren(...todos.map(renderItem));
    loadError.hidden = true;
    empty.hidden = todos.length > 0;
  }

  function renderLoadError() {
    list.replaceChildren();
    empty.hidden = true;
    loadError.hidden = false;
  }

  async function load() {
    const seq = ++loadSeq;
    try {
      const response = await fetch(`/api/todos?status=${encodeURIComponent(filter)}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('load');
      const todos = await response.json();
      if (!Array.isArray(todos)) throw new Error('load');
      if (seq === loadSeq) render(todos);
    } catch {
      if (seq === loadSeq) renderLoadError();
    }
  }

  function setFilter(next) {
    filter = next;
    filterButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.filter === next));
    });
    load();
  }

  async function addTodo() {
    if (submitting) return;
    const title = input.value.trim();
    const invalid = validate(title);
    if (invalid) {
      showError(MESSAGES[invalid]);
      return;
    }
    submitting = true;
    addButton.disabled = true;
    try {
      const response = await fetch('/api/todos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ title }),
      });
      if (response.ok) {
        input.value = '';
        hideError();
        await load();
      } else {
        const payload = await response.json().catch(() => null);
        const code = payload && payload.error && payload.error.code;
        showError(MESSAGES[code] || MESSAGES.TITLE_REQUIRED);
      }
    } catch {
      renderLoadError();
    } finally {
      submitting = false;
      addButton.disabled = false;
    }
  }

  async function updateDone(id, toggle) {
    const done = toggle.checked;
    toggle.disabled = true;
    try {
      await fetch(`/api/todos/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ done }),
      });
    } catch {
      toggle.disabled = false;
    }
    await load();
  }

  async function deleteTodo(id, button) {
    button.disabled = true;
    try {
      await fetch(`/api/todos/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      button.disabled = false;
    }
    await load();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    addTodo();
  });

  filterButtons.forEach((button) => {
    button.addEventListener('click', () => setFilter(button.dataset.filter));
  });

  load();
})();
