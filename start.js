const offline='serviceWorker' in navigator && location.hostname.endsWith('.github.io') || 'serviceWorker' in navigator && ['127.0.0.1','localhost'].includes(location.hostname);
const registration=offline?navigator.serviceWorker.register('./offline.js').then(()=>navigator.serviceWorker.ready).catch(()=>null):Promise.resolve(null);
const $=s=>document.querySelector(s);
const button=$('button'), statusText=$("span"),canvas=$("canvas");
async function fetchOK(url){
 const r=await fetch(url);
 if(!r.ok)throw Error(url+' '+r.status);
 return r;
}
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
 let ready=engine.init('godot');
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
 await Promise.all([ready,run(),run(),run()]);
 statusText.textContent='正在准备大厅和光照…';
 engine.copyToFS('game.zip',pack);pack=null;
 await engine.start();$('main').remove();canvas.focus();
 }catch(e){console.error(e);button.disabled=false;button.textContent='重新加载';button.onclick=()=>location.reload();statusText.textContent='加载未完成。请检查浏览器硬件加速和网络。 '+String(e).slice(0,80);}
}
button.onclick=start;
canvas.oncontextmenu=e=>e.preventDefault();
