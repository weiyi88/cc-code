import http from 'node:http';
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { handleTodos } from './src/todos/api.js';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(rootDir, 'public');
const port = Number.parseInt(process.env.PORT ?? '', 10) || 3301;

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

const notFoundHtml = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>页面不存在</title><link rel="stylesheet" href="/theme.css"><link rel="stylesheet" href="/base.css"></head><body><main><h1>页面不存在</h1><p><a href="/">返回首页</a></p></main></body></html>';

function sendNotFound(req, res) {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(404, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(req.method === 'HEAD' ? undefined : notFoundHtml);
}

function getPathname(rawUrl) {
  const raw = typeof rawUrl === 'string' ? rawUrl : '/';
  const queryIndex = raw.search(/[?#]/);
  return queryIndex === -1 ? raw : raw.slice(0, queryIndex);
}

function isTodosPath(pathname) {
  return pathname === '/api/todos' || pathname.startsWith('/api/todos/');
}

function resolveStaticFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\') || !decoded.startsWith('/')) {
    return null;
  }
  const segments = decoded.split('/');
  if (segments.some((segment) => segment === '..' || segment === '.')) {
    return null;
  }
  const relative = decoded === '/' ? 'index.html' : decoded.slice(1);
  const filePath = path.resolve(publicDir, relative);
  if (!filePath.startsWith(publicDir + path.sep)) {
    return null;
  }
  return filePath;
}

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendNotFound(req, res);
    return;
  }
  if (pathname === '/favicon.ico') {
    res.writeHead(204, { 'cache-control': 'public, max-age=86400' });
    res.end();
    return;
  }
  const filePath = resolveStaticFile(pathname);
  if (!filePath) {
    sendNotFound(req, res);
    return;
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      sendNotFound(req, res);
      return;
    }
    const body = await readFile(filePath);
    const type = contentTypes[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, {
      'content-type': type,
      'content-length': body.length,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff'
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    sendNotFound(req, res);
  }
}

async function handleRequest(req, res) {
  const pathname = getPathname(req.url);
  if (isTodosPath(pathname)) {
    try {
      await handleTodos(req, res);
    } catch {
      if (!res.writableEnded) {
        sendNotFound(req, res);
      }
    }
    return;
  }
  await serveStatic(req, res, pathname);
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch(() => {
    if (!res.writableEnded) {
      sendNotFound(req, res);
    }
  });
});

server.listen(port, () => {
  process.stdout.write(`Server listening on http://localhost:${port}\n`);
});
