import { listTodos, createTodo, findTodo, setDone, removeTodo } from './store.js';

const BASE = '/api/todos';
const MAX_BODY = 64 * 1024;
const MAX_TITLE = 100;
const STATUSES = new Set(['all', 'active', 'done']);
const INVALID_BODY = Symbol('invalid');

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, status, code) {
  sendJson(res, status, { error: { code } });
}

function sendNoContent(res) {
  res.writeHead(204, { 'Cache-Control': 'no-store' });
  res.end();
}

function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        finish(INVALID_BODY);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      const text = Buffer.concat(chunks).toString('utf8');
      try {
        finish(JSON.parse(text));
      } catch {
        finish(INVALID_BODY);
      }
    });
    req.on('error', () => finish(INVALID_BODY));
    req.on('aborted', () => finish(INVALID_BODY));
  });
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseId(segment) {
  if (!/^[1-9]\d{0,15}$/.test(segment)) return null;
  const id = Number(segment);
  return Number.isSafeInteger(id) ? id : null;
}

function handleList(res, url) {
  const status = url.searchParams.has('status') ? url.searchParams.get('status') : 'all';
  if (!STATUSES.has(status)) {
    sendError(res, 400, 'STATUS_INVALID');
    return;
  }
  sendJson(res, 200, listTodos(status));
}

async function handleCreate(req, res) {
  const body = await readJson(req);
  if (!isPlainObject(body) || typeof body.title !== 'string') {
    sendError(res, 400, 'TITLE_REQUIRED');
    return;
  }
  const title = body.title.trim();
  const length = [...title].length;
  if (length === 0) {
    sendError(res, 400, 'TITLE_REQUIRED');
    return;
  }
  if (length > MAX_TITLE) {
    sendError(res, 400, 'TITLE_TOO_LONG');
    return;
  }
  sendJson(res, 201, createTodo(title));
}

async function handleUpdate(req, res, id) {
  if (id === null || !findTodo(id)) {
    req.resume();
    sendError(res, 404, 'TODO_NOT_FOUND');
    return;
  }
  const body = await readJson(req);
  if (!isPlainObject(body) || typeof body.done !== 'boolean') {
    sendError(res, 400, 'DONE_INVALID');
    return;
  }
  const updated = setDone(id, body.done);
  if (!updated) {
    sendError(res, 404, 'TODO_NOT_FOUND');
    return;
  }
  sendJson(res, 200, updated);
}

function handleDelete(req, res, id) {
  req.resume();
  if (id === null || !removeTodo(id)) {
    sendError(res, 404, 'TODO_NOT_FOUND');
    return;
  }
  sendNoContent(res);
}

function fallbackCode(method) {
  if (method === 'POST') return 'TITLE_REQUIRED';
  if (method === 'PATCH') return 'DONE_INVALID';
  if (method === 'GET') return 'STATUS_INVALID';
  return 'TODO_NOT_FOUND';
}

async function route(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  const path = url.pathname;
  const method = req.method;

  if (path === BASE) {
    if (method === 'GET') {
      req.resume();
      handleList(res, url);
      return;
    }
    if (method === 'POST') {
      await handleCreate(req, res);
      return;
    }
    req.resume();
    sendError(res, 404, 'TODO_NOT_FOUND');
    return;
  }

  if (path.startsWith(`${BASE}/`)) {
    const id = parseId(path.slice(BASE.length + 1));
    if (method === 'PATCH') {
      await handleUpdate(req, res, id);
      return;
    }
    if (method === 'DELETE') {
      handleDelete(req, res, id);
      return;
    }
  }

  req.resume();
  sendError(res, 404, 'TODO_NOT_FOUND');
}

export function handleTodos(req, res) {
  route(req, res).catch(() => {
    if (res.headersSent) {
      res.end();
      return;
    }
    sendError(res, 400, fallbackCode(req.method));
  });
}
