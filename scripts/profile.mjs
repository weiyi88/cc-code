#!/usr/bin/env node
// cc-code 项目配置（零 LLM）。项目根 = $CC_ROOT 或当前目录；配置文件 .cc-code/profile.json。
// 优先级：环境变量 > profile.json > 内置默认值；每次调用实时读取。
//
//   show（缺省）          错误行 BAD <键> <原因> 在前，再每键一行「键 = 值（env|project|default）」，最后 PROFILE=ok 或 PROFILE=bad <错误数>；退出码 0
//   set <键> <值>         校验后写入 profile.json：SET <键>=<值> 退出 0；不合法 BAD <键> <原因> 退出 1
//   env                   可被 bash eval 的 export 行（带环境变量的键各一行，browserChannel 为 auto 时不输出，bundled 输出空串），
//                         最后一行 export CC_PROFILE_ERRORS=<错误数>；错误逐行写到 stderr
//   inject <名字>         给 skill 正文注入的一行中文（check-fix / plan）；无论如何退出码 0
//   init                  profile.json 不存在才写入空对象 {}（不冻结默认值，默认值随插件升级）：PROFILE_INIT=created 或 PROFILE_INIT=exists

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.env.CC_ROOT || process.cwd();
const [cmd = 'show', ...rest] = process.argv.slice(2);

const quote = v => `'${String(v).replace(/'/g, `'\\''`)}'`;

function errorKeys(errors) {
  return [...new Set(errors.map(e => e.key))];
}

function injectLine(lib, name) {
  const { values: v, errors } = lib.loadProfile(ROOT);
  let line;
  if (name === 'check-fix') {
    const max = Math.min(3, v['workflow.fixRounds']);
    line = `生效配置：累计失败上限 ${max} 轮，最多自动修复 ${max - 1} 次（含重写脚本）；单个脚本超时 ${v['check.timeoutSeconds']} 秒。轮数与下一步以 gate 输出为准。`;
  } else if (name === 'plan') {
    line = `技术栈默认（来自 profile）：网页 ${v['stack.web']}；中后台 ${v['stack.admin']}；文档 ${v['stack.docs']}；接口 ${v['stack.api']}。`;
  } else {
    line = `生效配置：未知注入名 ${name || '（空）'}`;
  }
  if (errors.length) line += `（配置有误已按默认值：${errorKeys(errors).join('、')}，运行 profile.mjs show 查看）`;
  return line;
}

async function main() {
  if (cmd === 'inject') {
    try {
      const lib = await import('./lib/profile.mjs');
      console.log(injectLine(lib, rest[0]));
    } catch (e) {
      console.log(`生效配置：读取失败（${String(e && e.message ? e.message : e).replace(/\s+/g, ' ')}），按默认值执行`);
    }
    process.exit(0);
  }

  const lib = await import('./lib/profile.mjs');

  if (cmd === 'show') {
    const { values, sources, errors } = lib.loadProfile(ROOT);
    for (const e of errors) console.log(`BAD ${e.key} ${e.reason}`);
    for (const s of lib.SCHEMA) console.log(`${s.key} = ${values[s.key]}（${sources[s.key]}）`);
    if (values['workflow.fixRounds'] > 3) console.log('累计失败上限实际为 3 轮，最多自动修复 2 次。');
    console.log(errors.length ? `PROFILE=bad ${errors.length}` : 'PROFILE=ok');
    return;
  }

  if (cmd === 'set') {
    const [key, value] = rest;
    if (!key || value === undefined) {
      console.log(`BAD ${key || '（空）'} 用法：profile.mjs set <键> <值>`);
      process.exit(1);
    }
    const r = lib.setValue(ROOT, key, value);
    if (!r.ok) {
      console.log(`BAD ${key} ${r.error}`);
      process.exit(1);
    }
    console.log(`SET ${key}=${r.value}`);
    return;
  }

  if (cmd === 'env') {
    const { values, errors } = lib.loadProfile(ROOT);
    for (const e of errors) process.stderr.write(`BAD ${e.key} ${e.reason}\n`);
    for (const s of lib.SCHEMA) {
      if (!s.env) continue;
      let v = values[s.key];
      if (s.key === 'check.browserChannel') {
        if (v === 'auto') continue;
        if (v === 'bundled') v = '';
      }
      console.log(`export ${s.env}=${quote(v)}`);
    }
    console.log(`export CC_PROFILE_ERRORS=${errors.length}`);
    return;
  }

  if (cmd === 'init') {
    const file = lib.profilePath(ROOT);
    if (fs.existsSync(file)) {
      console.log('PROFILE_INIT=exists');
      return;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "{}\n");
    console.log('PROFILE_INIT=created');
    return;
  }

  process.stderr.write(`未知命令：${cmd}（show / set / env / inject / init）\n`);
  process.exit(2);
}

main();
