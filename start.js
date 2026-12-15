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
for(const name of ['pointerdown','pointerup','mousedown','mouseup']){
 document.addEventListener(name,e=>{if(onGame(e)&&e.button>=3)e.preventDefault()},true);
}
document.addEventListener('keydown',e=>{
 if(!onGame(e)||e.metaKey)return;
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
  if(sha!=='893807f3a10ffb0bf314d2131dae2d9722537f8d6da75a17b41a6ed7997ad4da')throw Error('预热资源不匹配');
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
  window.prepareStage=id=>{
   if(loaded.has(id))return;
   loaded.add(id);
   const batch=[];
   for(const [stage,...pair] of programs){
   if(stage!==id)continue;
   const [v,f]=pair.map(ids=>ids.map(i=>text[i]).join('\n'));
   const p=gl.createProgram();
   for(const shader of [compile(gl.VERTEX_SHADER,v),compile(gl.FRAGMENT_SHADER,f)]){
    gl.attachShader(p,shader);gl.deleteShader(shader);
   }
   gl.linkProgram(p);
   const key=v+'\x00'+f;
   batch.push(key);
   readyPrograms.set(key,p);
  }
  setTimeout(()=>{for(const key of batch){const p=readyPrograms.get(key);if(p){gl.deleteProgram(p);readyPrograms.delete(key)}}},180000);
  };
  window.prepareStage(1);
  window.prepareStage(101);
 }catch(e){console.warn('预加载不可用，将按需加载画面。')}
}
window.takeProgram=(gl,p)=>{
 if(!readyPrograms.size)return null;
 const list=p.sources;
 if(!list||list.length!==2)return null;
 const a=list[0],b=list[1];
 const key=readyPrograms.has(a+'\x00'+b)?a+'\x00'+b:b+'\x00'+a;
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
 let pack=new Uint8Array(total),loaded=0,head=0;
 let ready=engine.init('godot'); const shaders=preparePrograms();
 function progress(n){
 loaded+=n;$('i').style.width=(96*loaded/total)+'%';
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
