import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-queue-'));
const script = path.resolve('scripts/plan-queue.mjs');
const run = (...args) => execFileSync(process.execPath, [script, root, ...args], { encoding: 'utf8' }).trim();
let passed = 0;
const check = (name, condition) => {
  if (!condition) throw new Error(`FAIL ${name}`);
  passed++;
  console.log(`PASS ${name}`);
};

run('init');
const immediate = JSON.parse(run('offer', '--role', 'pm', '--text', '需求问题'));
check('独立问题立即就绪', immediate.status === 'ready');
const waiting = JSON.parse(run('offer', '--role', 'architect', '--requires', 'ux', '--text', '页面相关技术问题'));
check('依赖问题等待', waiting.status === 'waiting');
const first = JSON.parse(run('next'));
check('队列一次只出一个', first.id === immediate.id);
check('下一问不会被重复发放', run('next') === 'QUEUE=empty');
run('answer', '--id', first.id);
check('回答后仍无就绪问题', run('next') === 'QUEUE=empty');
run('ready-ux');
const second = JSON.parse(run('next'));
check('页面摘要释放依赖问题', second.id === waiting.id);
const late = JSON.parse(run('offer', '--role', 'architect', '--requires', 'ux', '--text', '摘要后就绪的新问题'));
check('依赖已满足时新问题立即就绪', late.status === 'ready');
check('后到的就绪问题可立即发放', JSON.parse(run('next')).id === late.id);
run('offer', '--role', 'architect', '--text', '将被作废的问题');
run('invalidate', '--roles', 'architect', '--reason', '需求已变化');
check('失效问题不再发放', run('next') === 'QUEUE=empty');
run('reset');
check('前提重置后旧依赖不再放行', JSON.parse(run('offer', '--role', 'architect', '--requires', 'ux', '--text', '新基线问题')).status === 'waiting');
run('reset');
run('offer', '--role', 'pm', '--module', 'CONF', '--scope', 'module', '--default', '默认只允许本人撤回', '--text', '订单确认谁能撤回');
run('offer', '--role', 'architect', '--module', 'ORDR', '--scope', 'module', '--default', '沿用同一队列', '--text', '下单是否复用确认队列');
const boundary = JSON.parse(run('offer', '--role', 'pm', '--module', 'CORE', '--scope', 'boundary', '--default', '先按单模块处理', '--text', '执行队列是否拆成两个模块'));
check('边界类问题记录模块与默认做法', boundary.module === 'CORE' && boundary.scope === 'boundary' && boundary.default === '先按单模块处理');
check('边界类问题排在最前发放（后到也先出）', JSON.parse(run('next')).id === boundary.id);
const pend = JSON.parse(run('pending'));
check('未答项可列出，含默认做法供摘要标「待确认」', pend.count === 3 && pend.items.every((i) => i.module) && pend.items.some((i) => i.default === '默认只允许本人撤回'));
run('invalidate', '--modules', 'CONF', '--reason', '该模块需求被改写');
const afterInv = JSON.parse(run('pending'));
check('按模块作废只动该模块，别的模块的问题照常保留', afterInv.items.every((i) => i.module !== 'CONF') && afterInv.items.some((i) => i.module === 'ORDR'));
const asked = JSON.parse(run('next'));
const ans = JSON.parse(run('answer', '--id', asked.id, '--changed-default', 'yes'));
check('回答时记录是否改了默认做法', ans.changedDefault === 'yes' && ans.status === 'answered');
let badScope = false;
try { execFileSync(process.execPath, [script, root, 'offer', '--role', 'pm', '--scope', 'huge', '--text', 'x'], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { badScope = e.status === 2 && /--scope/.test(String(e.stderr)); }
check('非法 scope 被拒绝', badScope);
check('没有可用问题时返回 empty，机器不阻塞', (() => { run('invalidate', '--reason', '清场'); return run('next') === 'QUEUE=empty'; })());

fs.rmSync(root, { recursive: true, force: true });
console.log(`RESULT pass=${passed} fail=0`);
