import http from 'node:http';
import fs from 'node:fs';

const SEARCH = process.env.REF_SEARCH === '1';
const GREEN = process.env.REF_GREEN === '1';
const BUG = process.env.REF_BUG === '1';
const PORT = Number(process.env.PORT) || 3301;

const html = fs
  .readFileSync(new URL('./index.html', import.meta.url), 'utf8')
  .replaceAll('__PRIMARY__', GREEN ? '#15803D' : '#2563EB')
  .replaceAll('__RADIUS__', GREEN ? '10px' : '6px')
  .replace('__SEARCH__', SEARCH ? '<input id="q" type="search" placeholder="搜索待办" aria-label="搜索待办">' : '');

const todos = [];
let nextId = 1;

function send(res, status, body) {
  if (body === undefined) {
    res.writeHead(status);
    res.end();
    return;
  }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise(resolve => {
    let s = '';
    req.on('data', d => (s += d));
    req.on('end', () => {
      try {
        resolve(JSON.parse(s || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

const notFound = res => send(res, 404, { error: { code: 'TODO_NOT_FOUND' } });

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const m = url.pathname.match(/^\/api\/todos(?:\/([^/]+))?$/);
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (!m) return send(res, 404, { error: { code: 'NOT_FOUND' } });
    const id = m[1] ? decodeURIComponent(m[1]) : null;
    if (!id && req.method === 'GET') {
      const status = url.searchParams.get('status') || 'all';
      const q = SEARCH ? (url.searchParams.get('q') || '').toLowerCase() : '';
      return send(
        res,
        200,
        todos.filter(t => (status === 'active' ? !t.done : status === 'done' ? t.done : true) && t.title.toLowerCase().includes(q)),
      );
    }
    if (!id && req.method === 'POST') {
      const body = await readJson(req);
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (!title) return send(res, 400, { error: { code: 'TITLE_REQUIRED' } });
      if ([...title].length > 100) return send(res, 400, { error: { code: 'TITLE_TOO_LONG' } });
      const todo = { id: nextId++, title, done: false };
      todos.push(todo);
      return send(res, 201, todo);
    }
    const i = todos.findIndex(t => String(t.id) === id);
    if (id && req.method === 'PATCH') {
      const body = await readJson(req);
      if (i < 0) return notFound(res);
      if (BUG) {
        if (body.done) todos[i].done = true;
      } else {
        todos[i].done = Boolean(body.done);
      }
      return send(res, 200, todos[i]);
    }
    if (id && req.method === 'DELETE') {
      if (i < 0) return notFound(res);
      todos.splice(i, 1);
      return send(res, 204);
    }
    send(res, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });
  })
  .listen(PORT);
