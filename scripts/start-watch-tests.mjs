// the start watch (web/start-watch.js) never leaves the bare skeleton as the last thing a person sees.
// The script runs in a small stand-in for a browser: its timers run on a clock this test moves, and its one request (is the
// service answering?) is answered by the test.
import fs from 'node:fs';import path from 'node:path';import vm from 'node:vm';import assert from 'node:assert/strict';
const src=fs.readFileSync(path.resolve(import.meta.dirname,'../web/start-watch.js'),'utf8');
function page({up=true}={}){let now=0,seq=0;const timers=[],listeners={},store=new Map(),body={children:[],append(n){this.children.push(n);n.parent=this;}};
 const node=tag=>({tagName:tag.toUpperCase(),style:{},children:[],attrs:{},textContent:'',append(...n){for(const c of n){this.children.push(c);c.parent=this;}},get firstChild(){return this.children[0];},setAttribute(k,v){this.attrs[k]=v;},remove(){const p=this.parent;if(p)p.children.splice(p.children.indexOf(this),1);this.parent=null;}});
 const env={up,reloads:0,asked:0,body,
  window:null,document:{body,createElement:node},
  sessionStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},
  location:{reload:()=>{env.reloads++;}},
  fetch:async()=>{env.asked++;if(!env.up)throw Error('refused');return {status:200};},
  AbortController:class{constructor(){this.signal={};}abort(){}},
  setTimeout:(fn,ms)=>{const id=++seq;timers.push({id,at:now+ms,fn});return id;},clearTimeout:id=>{const i=timers.findIndex(t=>t.id===id);if(i>=0)timers.splice(i,1);},
  addEventListener:(type,fn)=>{(listeners[type]||=[]).push(fn);},Date:{now:()=>now}};
 env.window=env;
 env.fire=(type,e)=>{for(const fn of listeners[type]||[])fn(e);};
 // move the clock, running every timer that comes due (and the awaited answers between them)
 env.advance=async ms=>{const end=now+ms;for(;;){await new Promise(r=>setImmediate(r));timers.sort((a,b)=>a.at-b.at);const t=timers[0];if(!t||t.at>end)break;timers.shift();now=t.at;t.fn();}now=end;await new Promise(r=>setImmediate(r));};
 env.box=()=>body.children.find(n=>n.attrs.role==='alert');env.title=()=>env.box()?.children[0].textContent||'';
 vm.runInNewContext(src,env);return env;}
const results=[];const test=async(name,fn)=>{await fn();results.push(name);};

await test('a page that starts within four seconds shows nothing and asks nothing',async()=>{const p=page();await p.advance(1500);p.window.stellaStarted();await p.advance(60000);assert.equal(p.box(),undefined);assert.equal(p.asked,0);assert.equal(p.reloads,0);});
await test('a module that failed to load says so and loads the page again when the service answers',async()=>{const p=page();p.fire('error',{target:{tagName:'SCRIPT'}});await p.advance(1600);
 assert.match(p.title(),/Part of Stella Scope did not load/);assert.equal(p.box().children[2].textContent,'Try again');await p.advance(2100);assert.equal(p.reloads,1);});
await test('a service that is not answering is said plainly, and the page fills in when it comes back',async()=>{const p=page({up:false});await p.advance(4100);assert.match(p.title(),/not answering/);assert.equal(p.reloads,0);
 await p.advance(10000);assert.equal(p.reloads,0,'never reloads onto an error screen');p.up=true;await p.advance(2100);await p.advance(1100);assert.equal(p.reloads,1);});
await test('an error during the start that the app survives is forgiven',async()=>{const p=page();p.fire('unhandledrejection',{});await p.advance(3000);p.window.stellaStarted();await p.advance(60000);assert.equal(p.box(),undefined);assert.equal(p.reloads,0);});
await test('a start that never finishes says it is still starting, then tries again after 40 s',async()=>{const p=page();await p.advance(4100);assert.match(p.title(),/still starting/);await p.advance(30000);assert.equal(p.reloads,0);await p.advance(12000);assert.match(p.title(),/did not start/);await p.advance(3000);assert.equal(p.reloads,1);});
await test('after six tries it stops reloading and leaves the Try again button',async()=>{const p=page();p.sessionStorage.setItem('stella-start-tries','6');p.fire('error',{target:{tagName:'SCRIPT'}});await p.advance(120000);assert.equal(p.reloads,0);assert.match(p.box().children[1].textContent,/Press Try again/);});
await test('a stylesheet that failed counts, a picture does not',async()=>{const p=page();p.fire('error',{target:{tagName:'IMG'}});await p.advance(3000);p.window.stellaStarted();await p.advance(60000);assert.equal(p.reloads,0);
 const q=page();q.fire('error',{target:{tagName:'LINK',rel:'stylesheet'}});await q.advance(1600);assert.match(q.title(),/did not load/);});
await test('a service that comes back after earlier tries is still reloaded within 10 seconds of answering',async()=>{const p=page({up:false});p.sessionStorage.setItem('stella-start-tries','3');await p.advance(4100);assert.match(p.title(),/not answering/);await p.advance(20000);assert.equal(p.reloads,0);p.up=true;await p.advance(10000);assert.equal(p.reloads,1);});
console.log(`start watch: ${results.length} of 8 ok`);for(const r of results)console.log('  ok  '+r);
