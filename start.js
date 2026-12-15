const offline='serviceWorker' in navigator && location.hostname.endsWith('.github.io') || 'serviceWorker' in navigator && ['127.0.0.1','localhost'].includes(location.hostname);
const registration=offline?navigator.serviceWorker.register('./offline.js',{updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready).catch(()=>null):Promise.resolve(null);
const $=s=>document.querySelector(s);
const button=$('button'), statusText=$("span"),canvas=$("canvas");
// 鼠标脱离画布后交还控制权。只有玩家主动回到游戏时才重新请求锁定。
const locked=()=>document.pointerLockElement===canvas;
const onGame=e=>locked()||e.target===canvas;
for (const name of ['auxclick','contextmenu','dragstart','selectstart','wheel','gesturestart','gesturechange','gestureend','touchmove']) {
 document.addEventListener(name,e=>{if(onGame(e))e.preventDefault()},{capture:true,passive:false});
}
// 锁定鼠标后，直接把按键交给引擎。一次按下只派发一次，组合按键也保留各自的抬起事件。
let pressed=0, lastRight=-Infinity;
function buttons(e){
 const change=pressed^e.buttons;
 if(!change)return;
 pressed=e.buttons;
 if(change&2){lastRight=performance.now();if(locked()&&(pressed&2))arm()}
 for(const [button,mask] of [[0,1],[2,2],[1,4],[3,8],[4,16]]){
  if(change&mask)window.gameButton(Number(!!(pressed&mask)),new MouseEvent(pressed&mask?'mousedown':'mouseup',{
   button,buttons:pressed,clientX:e.clientX,clientY:e.clientY,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey,cancelable:true
  }));
 }
}
for(const name of ['pointerdown','pointerup','pointermove','mousedown','mouseup','mousemove','contextmenu','auxclick','dragstart','click']){
 window.addEventListener(name,e=>{
  if(!onGame(e))return;
  if(e.button===2||e.button>=3||e.buttons&2)e.preventDefault();
  if(!locked()||!window.gameButton)return;
  if(name==='pointermove'){
   if(e.pointerType==='mouse'&&e.button!==-1)buttons(e);
   if(e.buttons&2 && window.gameMotion){
    e.preventDefault();e.stopImmediatePropagation();window.gameMotion(e);
   }
   return;
  }
  if(name==='mousemove'&&!(e.buttons&2))return;
  if(name==='click'&&e.button===0)return;
  if(/(down|up)$/.test(name))buttons(e);
  e.preventDefault();e.stopImmediatePropagation();
 },{capture:true,passive:false});
}
const armed=()=>history.state?.relativeMatch===true;
function arm(){
 if(!armed()&&!releasing)try{history.pushState({relativeMatch:true},'',location.href)}catch{}
}
let releasing=false;
document.addEventListener('pointerlockchange',()=>{
 if(locked()){releasing=false;return}
 if(pressed)buttons(new MouseEvent('mouseup',{buttons:0}));
 lastRight=-Infinity;
 if(armed()){releasing=true;history.back()}
});
window.navigation?.addEventListener('navigate',e=>{
 if(!releasing&&locked()&&armed()&&e.navigationType==='traverse'&&e.cancelable&&performance.now()-lastRight<1400)e.preventDefault();
});
window.addEventListener('popstate',()=>{
 if(!releasing&&locked()&&!armed()&&performance.now()-lastRight<1400)arm();
 releasing=false;
});
document.addEventListener('keydown',e=>{
 if(!onGame(e)||e.metaKey)return;
 if(locked()&&e.code==='Escape'){
  document.exitPointerLock();return;
 }
 if(locked()&&e.altKey&&['ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
 if(e.altKey)return;
 if(['Tab','Space','Backspace','ArrowLeft','ArrowRight','ArrowDown','ArrowUp','F3','F4','F5','F6','F7','F8','Slash'].includes(e.code)||
    (e.ctrlKey&&['KeyS','KeyF','KeyG','KeyR','KeyP','KeyA','KeyD','KeyQ','KeyZ','Equal','Minus','Digit0'].includes(e.code)))e.preventDefault();
},true);
window.addEventListener('blur',()=>{if(locked())document.exitPointerLock()});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&locked())document.exitPointerLock()});

async function fetchOK(url){
 const r=await fetch(url,{cache:'no-cache'});
 if(!r.ok)throw Error(url+' '+r.status);
 return r;
}
// 不同浏览器生成的 GLSL 可能不同。只复用顶点与片元源码都完全相同的程序。
const readyPrograms=new Map();
async function preparePrograms(){
 try{
  const file=await fetchOK('programs.bin');
  const body=await file.arrayBuffer();
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",body)),x=>x.toString(16).padStart(2,'0')).join('');
  if(sha!=='31d500a3dffe365e44b35b77c7ed5004da8ed1eb6de871cb492212d026b12767')throw Error('预热资源不匹配');
  const [text,programs]=await new Response(new Response(body).body.pipeThrough(new DecompressionStream('gzip'))).json();
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:true,stencil:true,powerPreference:'high-performance'});
  if(!gl||!gl.getExtension('KHR_parallel_shader_compile'))return;
  function compile(type,code){
   const shader=gl.createShader(type);
   gl.shaderSource(shader,code);
   gl.compileShader(shader);
   return shader;
  }
  const loaded=new Set();
  // 换图时旧天空随场景释放。下一张图有时使用相同的天空，进入大厅时就补回已经用掉的程序。
  const sky=text.indexOf('#define SKY_CODE_USED');
  const parallel=gl.getExtension("KHR_parallel_shader_compile");
  const waiting=new Map();
  window.stagePrepared=id=>{
   if(compiling.has(id))return false;
   const queue=waiting.get(id);
   if(!queue||gl.isContextLost())return true;
   while(queue.length){
    const key=queue.at(-1);
    const p=readyPrograms.get(key);
    if(p&&!gl.getProgramParameter(p,parallel.COMPLETION_STATUS_KHR))return false;
    queue.pop();
   }
   waiting.delete(id);return true;
  };
  const compiling=new Set();
  window.prepareStage=async id=>{
   if(compiling.has(id)||waiting.has(id))return;
   const firstVisit=!loaded.has(id);
   loaded.add(id);
   const queue=[];
   waiting.set(id,queue);
   compiling.add(id);
   try{
    for(const [stage,...pair] of programs){
     if(!(stage===id&&firstVisit)&&!(stage===1&&id>100&&sky>=0&&pair[0].includes(sky)))continue;
     const [v,f]=pair.map(ids=>ids.map(i=>text[i]).join('\n'));
     const key=v+'\x00'+f;
     if(readyPrograms.has(key))continue;
     const p=gl.createProgram();
     for(const shader of [compile(gl.VERTEX_SHADER,v),compile(gl.FRAGMENT_SHADER,f)]){
      gl.attachShader(p,shader);gl.deleteShader(shader);
     }
     gl.linkProgram(p);
     readyPrograms.set(key,p);queue.push(key);
     if(id===1&&queue.length%32===0){
      gl.flush();
      await new Promise(resolve=>setTimeout(resolve,10));
      if(gl.isContextLost())return;
     }
    }
    gl.flush();
   }catch(e){console.warn('部分光照效果将在进入战场时加载。')}
   finally{compiling.delete(id)}
  };
  await window.prepareStage(1);
  await window.prepareStage(101);
  const stop=performance.now()+20000;
  for(const p of readyPrograms.values()){
   while(!gl.isContextLost()&&!gl.getProgramParameter(p,parallel.COMPLETION_STATUS_KHR)){
    if(performance.now()>stop)return;
    await new Promise(resolve=>setTimeout(resolve,24));
   }
  }
 }catch(e){console.warn('预加载不可用，将按需加载画面。')}
}
window.takeProgram=(gl,p)=>{
 if(!readyPrograms.size)return null;
 const list=p.sources;
 if(!list||list.length!==2)return null;
 const a=list[0],b=list[1];
 let key=a+'\x00'+b;
 if(!readyPrograms.has(key))key=b+'\x00'+a;
 const cached=readyPrograms.get(key);
 if(!cached)return null;
 readyPrograms.delete(key);
 if(!gl.getProgramParameter(cached,gl.LINK_STATUS)){gl.deleteProgram(cached);return null}
 gl.deleteProgram(p);
 return Object.assign(cached,{name:p.name,maxUniformLength:0,maxAttributeLength:0,maxUniformBlockNameLength:0,uniformIdCounter:1});
};

async function start(){
 button.disabled=true;button.textContent='正在加载';
 try{
 await Promise.race([registration,new Promise(r=>setTimeout(r,4500))]);
 if(!window.DecompressionStream||!window.WebAssembly || !window.WebGL2RenderingContext)throw Error('需要 新版浏览器和 WebGL 2');
 const engine=new Engine({executable:'godot',canvas,canvasResizePolicy:2,focusCanvas:true,
 args:['--main-pack','game.zip','--rendering-method','gl_compatibility'],
 onExit:()=>location.reload(),onPrint:console.log,onPrintError:console.error});
 const parts=await (await fetchOK('build.json')).json();
 const total=parts.reduce((v,p)=>v+p[1],0);
 let pack=new Uint8Array(total),loaded=0,head=0,nextUpdate=0;
 let ready=engine.init('godot'); const shaders=preparePrograms();
 function progress(n){
 loaded+=n;if(performance.now()<nextUpdate&&loaded!==total)return;nextUpdate=performance.now()+100;$('i').style.width=(96*loaded/total)+'%';
 statusText.textContent='正在读取战场资源　'+(loaded/1048576).toFixed(1)+' / '+Math.ceil(total/1048576)+' MB';
 }
 progress(0);
 async function run(){
 while(head<parts.length){
 const j=head++, [file,size,hash]=parts[j];
 const offset=parts.slice(0,j).reduce((n,p)=>n+p[1],0);
 const reader=(await fetchOK(file)).body.getReader();
 let count=0;
 while(true){const {done,value}=await reader.read();if(done)break;
 pack.set(value,offset+count);count+=value.length;progress(value.length);}
 const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",pack.subarray(offset,offset+size)));
 if(count!==size||Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==hash)throw Error('资源校验失败');
 }}
 await Promise.all([ready,shaders,run(),run(),run()]);
 statusText.textContent='正在准备大厅和光照…';
 engine.copyToFS('game.zip',pack);pack=null;
 await engine.start();$('main').remove();canvas.focus();
 }catch(e){console.error(e);button.disabled=false;button.textContent='重新加载';button.onclick=()=>location.reload();statusText.textContent='加载未完成。请检查浏览器硬件加速和网络。 '+String(e).slice(0,80);}
}
button.onclick=start;
canvas.oncontextmenu=e=>e.preventDefault();
