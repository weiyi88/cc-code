(function(){
var D=window.__DATA__||{};window.$=function(s,r){return(r||document).querySelector(s)};window.$$=function(s,r){return[].slice.call((r||document).querySelectorAll(s))};
window.esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
window.toast=function(t){var e=$('.toast');if(!e){e=document.createElement('div');e.className='toast';document.body.appendChild(e)}e.textContent=t;e.classList.add('on');clearTimeout(e._t);e._t=setTimeout(function(){e.classList.remove('on')},1400)};
window.copyText=function(t,el){function ok(){toast('已复制');if(el){el.classList.add('copied');setTimeout(function(){el.classList.remove('copied')},600)}}
if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(t).then(ok,fb);else fb();
function fb(){var a=document.createElement('textarea');a.value=t;a.style.position='fixed';a.style.opacity='0';document.body.appendChild(a);a.select();try{document.execCommand('copy')}catch(e){}document.body.removeChild(a);ok()}};
document.addEventListener('click',function(e){var f=e.target.closest&&e.target.closest('.fp');if(f&&f.dataset.copy)copyText(f.dataset.copy,f)});
window.fp=function(p,line){var t=line?p+':'+line:p;return'<span class="fp" data-copy="'+esc(t)+'" title="点击复制">'+esc(t)+'</span>'};
window.metaOf=function(){return D.meta||{}};
var pages=[['index.html','概览'],['architecture.html','架构图'],['er.html','ER 图'],['sequence.html','时序图'],['api.html','接口文档'],['ux.html','UX 截图墙']];
var cur=(location.pathname.split('/').pop()||'index.html');var nav=document.createElement('nav');nav.className='top';
nav.innerHTML='<b>'+esc((D.meta&&D.meta.projectName)||'项目')+'</b>'+pages.map(function(p){return'<a href="'+p[0]+'"'+(p[0]===cur?' class="on"':'')+'>'+p[1]+'</a>'}).join('');
document.body.insertBefore(nav,document.body.firstChild);
})();
