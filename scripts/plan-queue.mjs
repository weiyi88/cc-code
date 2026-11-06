#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(process.argv[2] || '.');
const command = process.argv[3] || '';
const file = path.join(root, '.cc-code', '.runtime', 'context', 'questions.json');
const args = process.argv.slice(4);
const value = (name, fallback = '') => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] || fallback : fallback;
};
const textValue = (name) => {
  const direct = value(name);
  if (direct) return direct;
  const source = value(`${name}-file`);
  return source ? fs.readFileSync(path.resolve(source), 'utf8').trim() : '';
};
const read = () => {
  if (!fs.existsSync(file)) return { questions: [], ready: [] };
  const text = fs.readFileSync(file, 'utf8');
  if (text.includes('\uFFFD')) throw new Error(`损坏的 UTF-8 替换字符：${file}`);
  return JSON.parse(text);
};
const write = (data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(temp, file);
};
const one = (question) => console.log(JSON.stringify(question));
const pending = (q) => ['waiting', 'ready', 'asked'].includes(q.status);
const release = (data, dependency) => {
  data.ready ||= [];
  if (!data.ready.includes(dependency)) data.ready.push(dependency);
  for (const q of data.questions) {
    const requirements = q.requires || [];
    if (q.status === 'waiting' && requirements.every((r) => r.name === dependency || r.satisfied)) q.status = 'ready';
    for (const r of requirements) if (r.name === dependency) r.satisfied = true;
    if (q.status === 'waiting' && requirements.every((r) => r.satisfied)) q.status = 'ready';
  }
};
const dependencies = value('--requires', '')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);
const data = read();

switch (command) {
  case 'init':
    write({ questions: [], ready: [] });
    console.log('QUEUE=ok total=0');
    break;
  case 'reset':
    write({ questions: [], ready: [] });
    console.log('QUEUE=ok reset=questions+dependencies');
    break;
  case 'offer': {
    const role = value('--role');
    const text = textValue('--text');
    if (!['pm', 'uiux', 'architect'].includes(role) || !text) throw new Error('offer 需要 --role pm|uiux|architect 与 --text/--text-file');
    const question = {
      id: `q-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      role,
      text,
      requires: dependencies.map((name) => ({ name, satisfied: (data.ready || []).includes(name) })),
      status: dependencies.every((name) => (data.ready || []).includes(name)) ? 'ready' : 'waiting',
    };
    data.questions.push(question);
    write(data);
    one(question);
    break;
  }
  case 'ready-prd':
  case 'ready-ux':
    release(data, command === 'ready-prd' ? 'prd' : 'ux');
    write(data);
    console.log(`QUEUE=ok event=${command}`);
    break;
  case 'next': {
    const question = data.questions.find((q) => q.status === 'ready');
    if (!question) {
      console.log('QUEUE=empty');
      break;
    }
    question.status = 'asked';
    question.askedAt = new Date().toISOString();
    write(data);
    one(question);
    break;
  }
  case 'answer': {
    const id = value('--id');
    const question = data.questions.find((q) => q.id === id && q.status === 'asked');
    if (!question) throw new Error(`没有等待回答的问题：${id}`);
    question.status = 'answered';
    question.answeredAt = new Date().toISOString();
    write(data);
    one(question);
    break;
  }
  case 'invalidate': {
    const roles = value('--roles', '').split(',').filter(Boolean);
    const reason = textValue('--reason');
    let count = 0;
    for (const q of data.questions) {
      if (pending(q) && (!roles.length || roles.includes(q.role))) {
        q.status = 'invalidated';
        q.reason = reason;
        count++;
      }
    }
    write(data);
    console.log(`QUEUE=ok invalidated=${count}`);
    break;
  }
  case 'status':
    console.log(`QUEUE=ok waiting=${data.questions.filter((q) => q.status === 'waiting').length} ready=${data.questions.filter((q) => q.status === 'ready').length} asked=${data.questions.filter((q) => q.status === 'asked').length}`);
    break;
  default:
    console.error('用法：plan-queue.mjs <root> init|reset|offer|ready-prd|ready-ux|next|answer|invalidate|status [参数]');
    process.exit(2);
}
