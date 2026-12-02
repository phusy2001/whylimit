const v=acquireVsCodeApi();const $=(i)=>document.getElementById(i);const post=(m)=>v.postMessage(m);
const st=v.getState()||{};const save=(p)=>v.setState({...(v.getState()||{}),...p});
function show(tab){document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab));document.querySelectorAll('[data-panel]').forEach(p=>p.classList.toggle('on',p.dataset.panel===tab));save({tab});}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{show(b.dataset.tab);save({y:0});});
if(document.querySelector('[data-tab]')){show(st.tab||'overview');if(st.y)window.scrollTo(0,st.y);}
let sy;window.addEventListener('scroll',()=>{clearTimeout(sy);sy=setTimeout(()=>save({y:window.scrollY}),150);});
document.querySelectorAll('[data-scope]').forEach(b=>b.onclick=()=>{if(!b.classList.contains('on'))post({c:'scope',v:b.dataset.scope})});
document.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>{if(!b.classList.contains('on'))post({c:'days',v:+b.dataset.days})});
const upd=$('upd');if(upd){const s=JSON.parse(upd.dataset.s),at=+upd.dataset.at;const tick=()=>{const m=Math.floor((Date.now()-at)/60000);upd.textContent=m<1?s.now:m<60?s.min.replace('#',m):s.hour.replace('#',Math.floor(m/60));};tick();setInterval(tick,30000);}
if($('r'))$('r').onclick=()=>post({c:'refresh'});
if($('l'))$('l').onchange=()=>post({c:'lang',v:$('l').value});
if($('cal'))$('cal').onclick=()=>post({c:'calibrate'});
if($('export'))$('export').onclick=()=>post({c:'export'});
if($('keepHistory'))$('keepHistory').onclick=()=>post({c:'keepHistory'});
if($('openSettings'))$('openSettings').onclick=()=>post({c:'openSettings'});
if($('guardOn'))$('guardOn').onclick=()=>post({c:'guard',v:true});
if($('guardOff'))$('guardOff').onclick=()=>post({c:'guard',v:false});
if($('sess'))$('sess').onchange=()=>post({c:'session',v:$('sess').value});
document.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>post({c:'copy',v:b.dataset.copy}));
document.querySelectorAll('[data-apply]').forEach(b=>b.onclick=()=>post({c:'apply',v:JSON.parse(b.dataset.apply)}));
document.querySelectorAll('[data-untrack]').forEach(b=>b.onclick=()=>post({c:'untrack',v:b.dataset.untrack}));
