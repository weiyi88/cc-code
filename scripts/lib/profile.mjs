// 项目配置（零 LLM）。优先级：环境变量 > <项目>/.cc-code/profile.json > 内置默认值；每次调用实时读取，不缓存。
//   SCHEMA                    唯一定义表：{ key, default, type, min?, max?, options?, env?, desc }，key 用点号表示 JSON 嵌套路径
//   loadProfile(root)         → { values, sources, errors }；非法值记入 errors 并回退到下一层，永不抛异常
//   setValue(root, key, raw)  校验后写入 profile.json（嵌套、2 空格缩进、结尾换行）→ { ok, error?, value }
//   defaultsObject()          嵌套的默认值对象（init 写文件用）

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SCHEMA = [
  { key: 'workflow.concurrency', default: 'auto', type: 'auto-int', min: 1, max: 16, env: 'CC_CONCURRENCY', desc: '开发与检测员共用的槽位数；auto = min(16, CPU 核数 − 2)' },
  { key: 'workflow.fixRounds', default: 3, type: 'int', min: 1, max: 10, env: 'CC_FIX_ROUNDS', desc: '累计失败上限（旧值超过 3 按 3 执行，含首次失败）' },
  { key: 'workflow.scriptRounds', default: 2, type: 'int', min: 1, max: 5, env: 'CC_SCRIPT_ROUNDS', desc: '旧版兼容项；脚本重写共用任务失败上限，不另计轮数' },
  { key: 'check.timeoutSeconds', default: 60, type: 'int', min: 1, max: 600, env: 'CC_CHECK_TIMEOUT', desc: '单个检测脚本硬超时（秒）' },
  { key: 'check.parallelism', default: 1, type: 'int', min: 1, max: 16, env: 'CC_CHECK_PARALLELISM', desc: '同一模块内并行运行的检测脚本数（1 = 串行）' },
  { key: 'check.startTimeoutSeconds', default: 120, type: 'int', min: 1, max: 900, env: 'CC_START_TIMEOUT', desc: '等待应用启动的上限（秒）' },
  { key: 'check.waitMs', default: 10000, type: 'int', min: 1000, max: 60000, env: 'CC_WAIT_MS', desc: '检测脚本每次等待的上限（毫秒）' },
  { key: 'check.browserChannel', default: 'auto', type: 'option', options: ['auto', 'chrome', 'msedge', 'bundled'], env: 'CC_BROWSER_CHANNEL', desc: '浏览器：auto 自动探测系统 Chrome；bundled = playwright 自带 chromium' },
  { key: 'stack.web', default: 'React + Next.js + shadcn 组件 + Tailwind', type: 'string', desc: '网页默认技术栈' },
  { key: 'stack.admin', default: 'shadcn-admin 基座（Vite + React + TanStack Router）', type: 'string', desc: '中后台默认技术栈' },
  { key: 'stack.docs', default: 'Next.js 文档框架（如 Fumadocs）', type: 'string', desc: '文档默认技术栈' },
  { key: 'stack.api', default: '跟随前端栈（Next.js 路由处理器）或开发者指定', type: 'string', desc: '接口服务默认技术栈' },
];

const BY_KEY = new Map(SCHEMA.map(s => [s.key, s]));

export function profilePath(root) {
  return path.join(root, '.cc-code', 'profile.json');
}

function rule(s) {
  if (s.type === 'auto-int') return `应为 auto 或 ${s.min}–${s.max} 的整数`;
  if (s.type === 'int') return `应为 ${s.min}–${s.max} 的整数`;
  if (s.type === 'option') return `应为 ${s.options.join(' / ')} 之一`;
  return '应为非空字符串';
}

function show(v) {
  try { return JSON.stringify(v); } catch { return String(v); }
}

// 校验并规整一个值：数字串转数字。合法返回 { ok, value }，否则 { ok: false, reason }
export function validate(key, raw) {
  const s = BY_KEY.get(key);
  if (!s) return { ok: false, reason: '未知键' };
  let v = raw;
  if ((s.type === 'int' || s.type === 'auto-int') && typeof v === 'string' && /^\s*-?\d+\s*$/.test(v)) v = Number(v.trim());
  const bad = { ok: false, reason: `${rule(s)}，实际 ${show(raw)}` };
  if (s.type === 'auto-int' && v === 'auto') return { ok: true, value: v };
  if (s.type === 'int' || s.type === 'auto-int') return Number.isInteger(v) && v >= s.min && v <= s.max ? { ok: true, value: v } : bad;
  if (s.type === 'option') return s.options.includes(v) ? { ok: true, value: v } : bad;
  return typeof v === 'string' && v.trim() ? { ok: true, value: v } : bad;
}

function resolve(key, v) {
  if (key === 'workflow.concurrency' && v === 'auto') return Math.min(16, Math.max(1, os.cpus().length - 2));
  return v;
}

function flatten(obj, prefix, out, unknown) {
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (BY_KEY.has(p)) out[p] = v;
    else if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, p, out, unknown);
    else unknown.push(p);
  }
}

function readProject(root, errors) {
  const file = profilePath(root);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return {}; }
  let data;
  try { data = JSON.parse(text); } catch (e) {
    errors.push({ key: 'profile.json', reason: `不是合法 JSON：${String(e.message).replace(/\s+/g, ' ')}` });
    return {};
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push({ key: 'profile.json', reason: '顶层应为 JSON 对象' });
    return {};
  }
  const out = {};
  const unknown = [];
  flatten(data, '', out, unknown);
  for (const k of unknown) errors.push({ key: k, reason: '未知键' });
  return out;
}

function envValue(s) {
  const raw = process.env[s.env];
  if (raw === undefined) return undefined;
  if (s.key === 'check.browserChannel') return raw === '' ? 'bundled' : raw;
  return raw === '' ? undefined : raw;
}

export function loadProfile(root) {
  const values = {};
  const sources = {};
  const errors = [];
  let project = {};
  try { project = readProject(root, errors); } catch (e) { errors.push({ key: 'profile.json', reason: `读取失败：${e.message}` }); }
  for (const s of SCHEMA) {
    let value = s.default;
    let source = 'default';
    if (Object.prototype.hasOwnProperty.call(project, s.key)) {
      const r = validate(s.key, project[s.key]);
      if (r.ok) { value = r.value; source = 'project'; } else errors.push({ key: s.key, reason: r.reason });
    }
    if (s.env) {
      const raw = envValue(s);
      if (raw !== undefined) {
        const r = validate(s.key, raw);
        if (r.ok) { value = r.value; source = 'env'; } else errors.push({ key: s.key, reason: `环境变量 ${s.env}：${r.reason}` });
      }
    }
    values[s.key] = resolve(s.key, value);
    sources[s.key] = source;
  }
  return { values, sources, errors };
}

function setPath(obj, key, value) {
  const parts = key.split('.');
  let cur = obj;
  for (const p of parts.slice(0, -1)) {
    if (!cur[p] || typeof cur[p] !== 'object' || Array.isArray(cur[p])) cur[p] = {};
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}

export function defaultsObject() {
  const obj = {};
  for (const s of SCHEMA) setPath(obj, s.key, s.default);
  return obj;
}

export function setValue(root, key, rawValue) {
  const r = validate(key, rawValue);
  if (!r.ok) return { ok: false, error: r.reason };
  const file = profilePath(root);
  let data = {};
  let text = null;
  try { text = fs.readFileSync(file, 'utf8'); } catch { text = null; }
  if (text !== null) {
    try { data = JSON.parse(text); } catch { return { ok: false, error: 'profile.json 不是合法 JSON，先修好再设置' }; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'profile.json 顶层应为 JSON 对象，先修好再设置' };
  }
  setPath(data, key, r.value);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  } catch (e) {
    return { ok: false, error: `写入失败：${e.message}` };
  }
  return { ok: true, value: r.value };
}
