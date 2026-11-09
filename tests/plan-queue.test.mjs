import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-code-queue-'));
const script = path.resolve('scripts/plan-queue.mjs');
const run = (...args) => execFileSync(process.execPath, [script, root, ...args], { encoding: 'utf8' }).trim();
const check = (name, condition) => {
  if (!condition) throw new Error(`FAIL ${name}`);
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
fs.rmSync(root, { recursive: true, force: true });
console.log('RESULT pass=8 fail=0');
