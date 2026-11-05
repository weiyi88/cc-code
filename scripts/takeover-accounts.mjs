#!/usr/bin/env node
/**
 * cc-code takeover — 测试账号（零 LLM、零 npm 依赖）
 *
 * 用法: node takeover-accounts.mjs <root> <out_dir> <base_url>
 * 读:   <out_dir>/facts-static.json、可选 <out_dir>/facts-runtime.json
 * 产出: <out_dir>/accounts.json
 *       { ok, why, accounts:[{ role, username, password, via, token?, cookie? }] }
 *
 * 方案 A：只在项目有开放注册接口时建账号，建不了就 ok:false 并带具体原因（退出码仍为 0）。
 * 生产防护：.env* / config 里出现非本机数据库或后端地址，一律拒绝创建。
 * 幂等：已存在（409 / 已存在）视为成功，改走登录取 token / cookie。
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || '.');
const out = path.resolve(process.argv[3] || path.join(root, '.cc-code/.takeover'));
const base = (process.argv[4] || '').replace(/\/+$/, '');
const PASSWORD = 'CcCode#Test2026!';
const DEFAULT_ROLE_WORDS = ['admin', 'user', 'manager', 'editor', 'member', 'staff', 'owner', 'viewer', 'operator', 'guest'];

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')); } catch { return null; } };
const write = (obj) => {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'accounts.json'), JSON.stringify(obj, null, 2));
  console.log(`ACCOUNTS ok=${obj.ok} accounts=${obj.accounts.length}${obj.ok ? '' : ` why=${obj.why}`}`);
};
const fail = (why) => write({ ok: false, why, accounts: [] });

/* ───── 生产防护：只认本机 / 容器内网别名 ───── */
function hostIsLocal(h) {
  if (!h) return true;
  const host = h.toLowerCase().replace(/^\[|\]$/g, '');
  if (['localhost', '127.0.0.1', '::1', '0.0.0.0', 'host.docker.internal'].includes(host)) return true;
  if (/^127\./.test(host)) return true;
  if (!host.includes('.') && !host.includes(':')) return true;
  return false;
}
function scanEnvForRemote() {
  const bad = [];
  const cands = [];
  try {
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
      if (e.isFile() && (/^\.env(\.|$)/.test(e.name) || /^(config|settings)\.(json|ya?ml|toml|ini)$/.test(e.name))) cands.push(e.name);
    }
  } catch { /* 目录不可读：按无配置处理 */ }
  if (!cands.length) return { checked: [], bad };
  for (const f of cands) {
    if (/\.(example|sample|template)$/.test(f)) continue;
    let t = '';
    try { t = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    for (const m of t.matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*(?:URL|URI|HOST|DSN|DATABASE|DB)[A-Z0-9_]*)\s*[=:]\s*["']?([^\s"'#]+)/gm)) {
      const val = m[2];
      if (/^sqlite/i.test(val) || /^file:/.test(val)) continue;
      const um = val.match(/^[a-z][a-z0-9+.\-]*:\/\/(?:[^@/]*@)?(\[[^\]]+\]|[^:/?#]+)/i);
      const host = um ? um[1] : (/^[\w.\-]+$/.test(val) && /HOST/.test(m[1]) ? val : null);
      if (host && !hostIsLocal(host)) bad.push({ file: f, key: m[1], host });
    }
  }
  return { checked: cands, bad };
}

/* ───── 注册接口识别 ───── */
function findRegisterEndpoints() {
  const st = readJson('facts-static.json') || { endpoints: [] };
  const rt = readJson('facts-runtime.json') || { endpoints: [] };
  const byKey = new Map();
  for (const e of [...(st.endpoints || []), ...(rt.endpoints || [])]) {
    const k = `${String(e.method).toUpperCase()} ${e.path}`;
    const cur = byKey.get(k);
    if (!cur) byKey.set(k, { ...e, sources: [...(e.sources || [])] });
    else for (const src of e.sources || []) if (!cur.sources.some((x) => x.file === src.file && x.line === src.line)) cur.sources.push(src);
  }
  const all = [...byKey.values()];
  const seen = new Set();
  const regs = [];
  for (const e of all) {
    if (!/POST|ANY/.test(e.method)) continue;
    if (!/register|signup|sign-up|sign_up/i.test(e.path)) continue;
    if (seen.has(e.path)) continue;
    seen.add(e.path);
    regs.push(e);
  }
  const logins = [];
  const lseen = new Set();
  for (const e of all) {
    if (!/POST|ANY/.test(e.method)) continue;
    if (!/login|signin|sign-in|sign_in|\/auth\/token|\/token$|\/auth$/i.test(e.path)) continue;
    if (lseen.has(e.path)) continue;
    lseen.add(e.path);
    logins.push(e);
  }
  return { regs, logins, openapi: rt.openapi || null, st };
}
function schemaFieldsFromOpenapi(openapi, p) {
  if (!openapi || !openapi.paths || !openapi.paths[p] || !openapi.paths[p].post) return null;
  const rb = openapi.paths[p].post.requestBody;
  if (!rb || !rb.content) return null;
  const media = rb.content['application/json'] || rb.content['application/x-www-form-urlencoded'];
  if (!media || !media.schema) return null;
  let s = media.schema;
  if (s.$ref) { const name = s.$ref.split('/').pop(); s = (openapi.components && openapi.components.schemas && openapi.components.schemas[name]) || s; }
  const props = s.properties ? Object.keys(s.properties) : [];
  const required = s.required || [];
  const form = !rb.content['application/json'] && !!rb.content['application/x-www-form-urlencoded'];
  return props.length ? { props, required, form, schema: s } : null;
}
function literalFields(e) {
  const found = new Set();
  const FIELD = ['username', 'email', 'password', 'name', 'nickname', 'phone', 'role', 'confirm_password', 'confirmPassword', 'password_confirm', 'passwordConfirmation'];
  for (const s of e.sources || []) {
    let t = '';
    try { t = fs.readFileSync(path.join(root, s.file), 'utf8'); } catch { continue; }
    const lines = t.split('\n').slice(Math.max(0, (s.line || 1) - 1), (s.line || 1) + 60).join('\n');
    for (const f of FIELD) if (new RegExp(`['"\`.]${f}['"\`]?\\s*[:=)\\]]|\\b${f}\\b\\s*[:=]|\\.${f}\\b|\\b${f}\\b\\s*(?:string|str)\\b`).test(lines)) found.add(f);
  }
  return [...found];
}
function discoverRoles(st) {
  const roles = new Set();
  const files = new Set();
  for (const e of st.endpoints || []) for (const s of e.sources || []) files.add(s.file);
  for (const t of st.tables || []) for (const s of t.sources || []) files.add(s.file);
  for (const f of [...files].slice(0, 80)) {
    let t = '';
    try { t = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    for (const m of t.matchAll(/\brole[s]?\b[^\n=:]{0,20}[=:(]\s*\[?\s*((?:["'][\w-]+["']\s*,?\s*)+)\]?/gi))
      for (const w of m[1].matchAll(/["']([\w-]+)["']/g)) if (DEFAULT_ROLE_WORDS.includes(w[1].toLowerCase())) roles.add(w[1].toLowerCase());
    for (const m of t.matchAll(/(?:enum|Enum|ROLE[S]?|Role)\b[^\n]{0,40}[{(\[]([^}\])]{0,200})[})\]]/g))
      for (const w of m[1].matchAll(/["']?\b(admin|user|manager|editor|member|staff|owner|viewer|operator)\b["']?/gi)) roles.add(w[1].toLowerCase());
    for (const m of t.matchAll(/role["']?\s*[:=]\s*["'](admin|user|manager|editor|member|staff|owner|viewer|operator)["']/gi)) roles.add(m[1].toLowerCase());
  }
  const list = [...roles];
  return list.length ? list.slice(0, 4) : ['user'];
}

/* ───── HTTP ───── */
async function req(method, url, { json, form, headers = {} } = {}) {
  const init = { method, headers: { accept: 'application/json', ...headers }, redirect: 'manual', signal: AbortSignal.timeout(15000) };
  if (json !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(json); }
  if (form !== undefined) { init.headers['content-type'] = 'application/x-www-form-urlencoded'; init.body = new URLSearchParams(form).toString(); }
  const r = await fetch(url, init);
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* 非 json 响应 */ }
  const setCookie = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : (r.headers.get('set-cookie') ? [r.headers.get('set-cookie')] : []);
  return { status: r.status, body, text, setCookie };
}
function pickToken(body) {
  if (!body || typeof body !== 'object') return null;
  for (const k of ['access_token', 'accessToken', 'token', 'jwt', 'id_token']) if (typeof body[k] === 'string') return body[k];
  for (const k of ['data', 'result']) if (body[k] && typeof body[k] === 'object') { const t = pickToken(body[k]); if (t) return t; }
  return null;
}
function cookiePairs(setCookie) {
  return setCookie.map((c) => c.split(';')[0]).filter((c) => c.includes('=')).map((c) => { const i = c.indexOf('='); return { name: c.slice(0, i).trim(), value: c.slice(i + 1).trim() }; });
}
const isExists = (r) => r.status === 409 || (r.status >= 400 && r.status < 500 && /already|exist|duplicate|taken|已存在|已被|重复|已注册/i.test(r.text));

async function loginOne(login, fieldsHint, account) {
  const attempts = [];
  const idField = fieldsHint.includes('email') && !fieldsHint.includes('username') ? 'email' : 'username';
  attempts.push({ json: { [idField]: idField === 'email' ? account.email : account.username, password: account.password } });
  attempts.push({ form: { username: account.username, password: account.password } });
  if (idField === 'username') attempts.push({ json: { email: account.email, password: account.password } });
  for (const a of attempts) {
    let r;
    try { r = await req('POST', base + login.path, a); } catch (e) { continue; }
    if (r.status >= 200 && r.status < 300) {
      const token = pickToken(r.body);
      const cookies = cookiePairs(r.setCookie);
      if (token || cookies.length) return { token, cookies };
    }
  }
  return null;
}

async function main() {
  if (!base) return fail('未提供项目地址，无法创建账号');
  const { regs, logins, openapi, st } = findRegisterEndpoints();
  if (!regs.length) return fail('项目没有开放的注册接口（未找到 POST 路径含 register / signup 的接口），只取证未登录可见的页面');

  const env = scanEnvForRemote();
  if (env.bad.length) return fail(`检测到非本机数据库连接，已拒绝创建账号（${env.bad.map((b) => `${b.file}:${b.key}=${b.host}`).slice(0, 3).join('；')}）`);
  const envNote = env.checked.length ? '' : '未发现 .env 或配置文件，按本机开发环境处理';

  try {
    const h = new URL(base).hostname;
    if (!hostIsLocal(h)) return fail(`项目地址 ${base} 不是本机地址，已拒绝创建账号`);
  } catch { return fail(`项目地址无效：${base}`); }

  const reg = regs[0];
  const oa = schemaFieldsFromOpenapi(openapi, reg.path);
  const props = oa ? oa.props : literalFields(reg);
  if (!props.length) return fail(`找到注册接口 ${reg.path}，但无法确定入参字段（openapi 与源码字面量都没有），降级为只取证未登录页面`);
  if (!props.includes('password')) return fail(`注册接口 ${reg.path} 的入参里没有 password 字段（${props.join('/')}），无法用固定密码建号`);

  const roles = discoverRoles(st);
  const accounts = [];
  const created = [];
  const issues = [];
  for (const role of roles) {
    const account = { role, username: `cc-code-${role}`, email: `cc-code-${role}@local.test`, password: PASSWORD };
    const payload = {};
    for (const p of props) {
      if (p === 'username') payload.username = account.username;
      else if (p === 'email') payload.email = account.email;
      else if (p === 'password') payload.password = account.password;
      else if (/^(confirm_?password|password_?confirm(ation)?|password2|re_?password)$/i.test(p)) payload[p] = account.password;
      else if (p === 'name' || p === 'nickname' || p === 'full_name' || p === 'display_name') payload[p] = `cc-code-${role}`;
      else if (p === 'phone' || p === 'mobile') payload[p] = '13800000000';
      else if (p === 'role' && roles.length > 1) payload.role = role;
      else if (oa && oa.required.includes(p)) payload[p] = oa.schema.properties[p] && oa.schema.properties[p].type === 'integer' ? 1 : `cc-code-${role}`;
    }
    let r;
    try { r = oa && oa.form ? await req('POST', base + reg.path, { form: payload }) : await req('POST', base + reg.path, { json: payload }); }
    catch (e) { issues.push(`注册 ${role} 请求失败：${String(e.message).slice(0, 80)}`); continue; }
    let status;
    if (r.status >= 200 && r.status < 300) { status = 'created'; created.push(role); }
    else if (isExists(r)) status = 'exists';
    else { issues.push(`注册 ${role} 被拒：HTTP ${r.status} ${r.text.slice(0, 80)}`); continue; }

    let session = pickToken(r.body) ? { token: pickToken(r.body), cookies: cookiePairs(r.setCookie) } : null;
    if (!session && cookiePairs(r.setCookie).length) session = { token: null, cookies: cookiePairs(r.setCookie) };
    if (!session && logins.length) {
      for (const lg of logins) { session = await loginOne(lg, props, account); if (session) break; }
    }
    const acc = { role, username: account.username, email: account.email, password: account.password, via: `${reg.method} ${reg.path} (${status})` };
    if (session && session.token) acc.token = session.token;
    if (session && session.cookies && session.cookies.length) acc.cookies = session.cookies;
    if (!acc.token && !acc.cookies) acc.note = '账号可用但未取到会话（登录接口未识别或返回结构未知），登录后页面无法带入';
    accounts.push(acc);
  }
  if (!accounts.length) return fail(`注册接口 ${reg.path} 全部失败：${issues.join('；').slice(0, 300)}`);
  const withSession = accounts.filter((a) => a.token || a.cookies).length;
  write({
    ok: true,
    why: [envNote, issues.length ? issues.join('；') : '', withSession === 0 ? '账号已建但无会话，登录后页面无法取证' : ''].filter(Boolean).join('；'),
    registered: created,
    accounts,
  });
}

main().catch((e) => fail(`账号创建异常：${String(e.message || e).slice(0, 200)}`));
