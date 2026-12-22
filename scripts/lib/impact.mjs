// 走反向边而不是依赖边：改动基础模块，需复验直接与间接使用者。
export function affected(modules, seeds, escalate = false) {
  const consumers = new Map(modules.map(m => [m.code, []]));
  for (const m of modules) {
    for (const d of m.deps) {
      if (!consumers.has(d)) escalate = true;
      else consumers.get(d).push(m.code);
    }
  }
  const hit = new Set(seeds);
  for (const code of hit) {
    if (!consumers.has(code)) escalate = true;
    else for (const user of consumers.get(code)) hit.add(user);
  }
  const suspended = modules.filter(m => m.status === '挂起').map(m => m.code);
  const list = modules.filter(m => m.status !== '挂起' && (escalate || hit.has(m.code))).map(m => m.code);
  return { list, escalate, suspended };
}

function manifest(text) {
  const entries = new Map();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [hash, file, extra] = line.split('\t');
    if (!hash || !file || extra !== undefined || file.startsWith('"')) throw new Error('范围清单存在无法可靠解析的路径');
    if (!file.startsWith('SPEC:')) entries.set(file, hash);
  }
  return entries;
}

export function manifestChanges(before, after) {
  const a = manifest(before);
  const b = manifest(after);
  return [...new Set([...a.keys(), ...b.keys()])].filter(f => a.get(f) !== b.get(f));
}
