(function(){var D=window.__DATA__,m=D.meta||{},root=$('#root');
var fw=(m.frameworks||[]).map(function(x){return'<span class="chip">'+esc(x)+'</span>'}).join('');
var eps=D.endpoints||[],pgs=D.pages||[],tbs=D.tables||[],mods=D.modules||[];
function tile(href,title,n,desc,list){return'<a class="card" href="'+href+'" style="display:block;color:inherit"><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:15px">'+title+'</b><span class="dim mono">'+n+'</span></div><div class="dim" style="margin:4px 0 8px">'+desc+'</div>'+list+'</a>'}
var epl=eps.slice(0,5).map(function(e){return'<div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span class="m '+esc(e.method)+'">'+esc(e.method)+'</span> <span class="mono">'+esc(e.path)+'</span></div>'}).join('')||'<span class="dim">暂无</span>';
var tbl=tbs.slice(0,8).map(function(t){return'<span class="chip mono">'+esc(t.name)+'</span>'}).join('')||'<span class="dim">暂无</span>';
var pgl=pgs.slice(0,6).map(function(p){return'<span class="chip mono">'+esc(p.path)+'</span>'}).join('')||'<span class="dim">暂无</span>';
var mdl=mods.slice(0,8).map(function(x){return'<span class="chip mono">'+esc(x.name)+'</span>'}).join('')||'<span class="dim">暂无</span>';
var deg=(m.degraded||[]).length?'<details class="card" style="margin-top:22px"><summary class="dim">▸ 取证降级说明（'+m.degraded.length+' 项，点击查看）</summary><ul style="margin:8px 0 0;padding-left:18px">'+m.degraded.map(function(x){return'<li><b>'+esc(x.item)+'</b>：'+esc(x.why)+'</li>'}).join('')+'</ul></details>':'';
root.innerHTML='<h1>'+esc(m.projectName||'项目')+'</h1><p class="sub">'+fw+(m.generatedAt?'<span class="dim">生成于 '+esc(m.generatedAt.replace('T',' ').slice(0,16))+'</span>':'')+'</p>'+
'<div class="grid">'+tile('architecture.html','架构图',mods.length+' 个模块','模块依赖与影响面，点击展开到文件',mdl)+tile('api.html','接口文档',eps.length+' 个接口','可填参数、可发请求，同时给出 curl',epl)+tile('er.html','ER 图',tbs.length+' 张表','字段、外键，以及哪段代码在用它',tbl)+tile('sequence.html','时序图','入口 → 依赖 → 表','选一个入口，看它的静态调用链','<span class="dim">静态调用链，动态分发未覆盖</span>')+tile('ux.html','UX 截图墙',pgs.length+' 个页面',D.ux?'三断点、多状态截图与实际样式':'本次未取证前端，仅页面清单',pgl)+'</div>'+deg;
})();
