import http from 'node:http';
const items = [];
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true });
  if (req.method === 'POST' && req.url === '/api/items') {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      const title = String(JSON.parse(raw || '{}').title || '').trim();
      if (!title) return send(res, 400, { error: { code: 'TITLE_REQUIRED', message: '标题不能为空' } });
      if ([...title].length > 100) return send(res, 400, { error: { code: 'TITLE_TOO_LONG', message: '标题不能超过 100 字' } });
      const item = { id: String(items.length + 1), title };
      items.push(item);
      send(res, 201, item);
    });
    return;
  }
  send(res, 404, { error: { code: 'NOT_FOUND', message: '不存在' } });
}).listen(Number(process.env.PORT || 3399));
