const todos = [];
let nextId = 1;

function snapshot(todo) {
  return { id: todo.id, title: todo.title, done: todo.done };
}

export function listTodos(status) {
  return todos
    .filter((todo) => status === 'all' || (status === 'done' ? todo.done : !todo.done))
    .map(snapshot);
}

export function createTodo(title) {
  const todo = { id: nextId, title, done: false };
  nextId += 1;
  todos.push(todo);
  return snapshot(todo);
}

export function findTodo(id) {
  return todos.find((todo) => todo.id === id) || null;
}

export function setDone(id, done) {
  const todo = findTodo(id);
  if (!todo) return null;
  todo.done = done;
  return snapshot(todo);
}

export function removeTodo(id) {
  const index = todos.findIndex((todo) => todo.id === id);
  if (index === -1) return false;
  todos.splice(index, 1);
  return true;
}
