// a page load from this computer is never the request that gets refused.
// the owner opened Stella Scope on 2026-12-02 and saw the bare start skeleton ("a black bar up top and nothing loaded"). One cause
// that fits: with max_http_connections sockets open, every later request got a 503, page files included. This test holds that
// many silent sockets open (they connect and send nothing, the worst kind) and then loads every file the page needs.
// Usage: node scripts/connection-cap-tests.mjs            (starts its own demo from target/release/stella-scope)
//        STELLA_BIN=/path/stella-scope node ...            (a different binary, e.g. the one unpacked from the deb)
//        STELLA_URL=http://127.0.0.1:7421 node ...         (a server already running; nothing is started)
import net from 'node:net';import {spawn} from 'node:child_process';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
const root=path.resolve(import.meta.dirname,'..'),wait=ms=>new Promise(r=>setTimeout(r,ms));
const HOLD=Number(process.env.STELLA_HOLD||32);
let child=null,base=process.env.STELLA_URL,tmp=null;
async function freePort(){return new Promise(r=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p));});});}
if(!base){const bin=path.resolve(process.env.STELLA_BIN||path.join(root,'target/release/stella-scope'));tmp=fs.mkdtempSync(path.join(os.tmpdir(),'stella-cap-'));const port=await freePort();base=`http://127.0.0.1:${port}`;
 child=spawn(bin,['--demo','--db',path.join(tmp,'demo.sqlite3'),'--port',String(port)],{cwd:tmp,stdio:['ignore','pipe','pipe']});child.log='';child.stdout.on('data',b=>child.log+=b);child.stderr.on('data',b=>child.log+=b);
 const end=Date.now()+60000;for(;;){try{const r=await fetch(base+'/api/meta',{signal:AbortSignal.timeout(2000)});if(r.ok)break;}catch{}if(Date.now()>end)throw Error('demo did not start');await wait(200);}}
const u=new URL(base);
// Every file the page asks for on its first paint: the HTML, what it links, and every module next.js imports, followed through.
async function pageFiles(){const html=await (await fetch(base+'/')).text();const files=new Set(['/']);for(const m of html.matchAll(/(?:src|href)="(\/[^"]+)"/g))files.add(m[1]);
 const todo=[...files].filter(f=>f.endsWith('.js'));while(todo.length){const f=todo.pop();const t=await (await fetch(base+f)).text();for(const m of t.matchAll(/(?:import|from)\s*['"](\.\/[^'"]+\.js)['"]/g)){const g=new URL(m[1],base+f).pathname;if(!files.has(g)){files.add(g);todo.push(g);}}}
 return [...files];}
function get(p){return new Promise(res=>{const s=net.connect(Number(u.port),u.hostname);let buf='';const t=setTimeout(()=>{s.destroy();res('timeout');},10000);
 s.on('connect',()=>s.write(`GET ${p} HTTP/1.1\r\nHost: ${u.host}\r\nConnection: close\r\n\r\n`));s.on('data',d=>{buf+=d.toString('latin1');});
 s.on('end',()=>{clearTimeout(t);res(buf.split('\r\n')[0].split(' ')[1]||'empty');});s.on('error',e=>{clearTimeout(t);res('error '+e.code);});});}
let failed=0;const lines=[];const say=l=>{lines.push(l);console.log(l);};
try{const files=await pageFiles();say(`page files: ${files.length}`);
 const silent=[];for(let i=0;i<HOLD;i++){silent.push(await new Promise((r,j)=>{const s=net.connect(Number(u.port),u.hostname,()=>r(s));s.on('error',j);}));}
 say(`holding ${silent.length} silent sockets open`);await wait(300);
 // Twice: at once, and after six seconds of the sockets still being held (they never send a byte).
 for(const pass of ['at once','after 6 s']){if(pass!=='at once')await wait(6000);const got=await Promise.all(files.map(f=>get(f)));const bad=files.filter((f,i)=>got[i]!=='200');
  say(`${pass}: ${files.length-bad.length} of ${files.length} answered 200`+(bad.length?`; not 200: ${bad.map(f=>f+'='+got[files.indexOf(f)]).join(' ')}`:''));failed+=bad.length;}
 for(const s of silent)s.destroy();
 // A refusal must reach the service's output with what held the connections. Only a test server is flooded: far more
 // sockets than the service lets open at once, all at the same moment.
 if(child){const flood=await Promise.all(Array.from({length:Number(process.env.STELLA_FLOOD||200)},()=>new Promise(r=>{const s=net.connect(Number(u.port),u.hostname,()=>r(s));s.on('error',()=>r(null));})));
  await wait(800);for(const s of flood)s?.destroy();await wait(300);
  const refusals=child.log.split('\n').filter(l=>/^refused /.test(l));say(`service output about refusals: ${refusals.length?refusals.join(' | '):'(none)'}`);
  if(!refusals.length||!/open, \d+ answering data or commands, \d+ of them live streams/.test(refusals[0])){say('the refusal was not written with its counts');failed++;}
  const back=await get('/next.js');say(`after the flood: /next.js answered ${back}`);if(back!=='200')failed++;}
}finally{if(child){child.kill('SIGTERM');await wait(500);if(child.exitCode===null)child.kill('SIGKILL');}if(tmp)fs.rmSync(tmp,{recursive:true,force:true});}
if(failed){console.log(`connection cap: FAIL (${failed} page requests refused)`);process.exit(1);}
console.log('connection cap: ok, every page file answered 200 with the silent sockets held');
