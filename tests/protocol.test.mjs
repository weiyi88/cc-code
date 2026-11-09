import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8');
const check = (name, condition) => {
  if (!condition) throw new Error(`FAIL ${name}`);
  console.log(`PASS ${name}`);
};
const mvp = read('skills/plan-mvp/SKILL.md');
const feature = read('skills/plan-feature/SKILL.md');
const shared = read('templates/Agent.md');

check('MVP 启动只创建一次并预热', mvp.includes('同一条消息并发创建三个持久 agent'));
check('feature 启动只创建一次并预热', feature.includes('同一条消息并发创建 pm / uiux / architect 三个持久 agent'));
check('MVP pm 后双轨', mvp.includes('同一条消息续接两个原 agent'));
check('feature pm 后双轨', feature.includes('同消息续接两个原 agent'));
check('公共协议保留持久上下文', shared.includes('预热返回 READY 不销毁上下文') || read('skills/cc-code/SKILL.md').includes('预热返回 READY 不销毁上下文'));
check('单问题队列脚本已接入', mvp.includes('plan-queue.mjs') && feature.includes('plan-queue.mjs'));
check('dev 模型明确', /^model: sonnet$/m.test(read('agents/dev.md')));
check('三个角色正文都要求只创建一次', ['pm', 'uiux', 'architect'].every((role) => read(`agents/${role}.md`).includes('全程只创建')));
check('architect 明确两段输入与最终校准', read('agents/architect.md').includes('并发规划期') && read('agents/architect.md').includes('最终落盘前'));
check('执行器不再使用失效参数', !/--done/.test(`${read('skills/agent-mvp/SKILL.md')}\n${read('skills/agent-feature/SKILL.md')}\n${read('skills/agent-uiux/SKILL.md')}`));
check('源码没有 Unicode 替换字符', ![...fs.readdirSync('scripts').filter((f) => f.endsWith('.mjs')).map((f) => `scripts/${f}`), 'templates/Agent.md'].some((f) => read(f).includes('�')));
console.log('RESULT pass=10 fail=0');
