// A new version, and what is new in this one (src/updates.rs). the owner 2026-12-03: "I don't know ... if anybody will know
// that we've updated it when we do update it." The first start asks once whether Stella Scope may look for a new version once a day, with
// the choice set to yes and the words saying exactly what is sent (the owner 2026-11-30: automatic is on, and the way off is in the pop-up that
// asks). After an update the same pop-up shows what is new, once. A newer version is one quiet line with a link; nothing is downloaded.
// Links leave the desktop window through the service (POST /api/open), which opens the computer's own browser.
import {el,button,openModal,toast} from './next-ui.js';

export const ISSUES='https://github.com/3d3dcanada/stella-scope-community/issues';
export const NEW_ISSUE=ISSUES+'/new';
export const SENDS='It asks GitHub for the newest release of Stella Scope\'s public page. Nothing else is sent: no printer, no name, no number for this computer, not even this version. Nothing is downloaded or installed; a newer version is one line here with a link.';

const view=()=>fetch('/api/app-version',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
const token=()=>fetch('/api/printers',{cache:'no-store'}).then(r=>r.json()).then(d=>d.writable&&d.token?d.token:null).catch(()=>null);
async function post(path,body){
 const t=await token();if(!t)throw Error('This is done from the Stella Scope window on the computer.');
 const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Stella-Control-Token':t},body:JSON.stringify(body)});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||`Stella Scope answered with an error (${r.status}).`);return d;}
export const setVersion=body=>post('/api/app-version',body);

/** Opens an address in the person's browser: from the window through the service, from a phone's browser as a new tab. */
export async function openOut(url){
 if(!await token()){window.open(url,'_blank','noopener,noreferrer');return;}
 try{await post('/api/open',{url});}catch(e){toast(String(e.message||e),'alarm');}}
export function outLink(label,url,cls='nx-out'){const a=el('a',cls,label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';
 a.addEventListener('click',e=>{e.preventDefault();openOut(url);});return a;}

/** What is new: the notes' "- " lines as a list, anything else as a paragraph. */
function notesList(text){const ul=el('ul','nx-vn-list');let li=null;
 for(const line of String(text).split('\n')){const t=line.trim();if(!t){li=null;continue;}
  if(t.startsWith('- ')){li=el('li','',t.slice(2));ul.append(li);}else if(li)li.textContent+=' '+t;else{li=el('li','',t);ul.append(li);}}
 return ul;}

/** The first start's question and, after an update, what is new: once, from the window only. Resolves when it is closed (or at once). */
export async function versionWelcome(){
 const v=await view();if(!v||(v.asked&&!v.whats_new)||!await token())return;
 return new Promise(done=>{let box=null,said=false;
  const answer=()=>{if(said)return;said=true;setVersion({...(v.asked?{}:{check:box?box.checked:true}),seen:true}).catch(()=>{}).finally(done);};
  openModal({title:`Stella Scope ${v.version}`,icon:'i-help',onClose:answer,build:(body,close)=>{body.classList.add('nx-vn');
   if(v.whats_new){body.append(el('h3','nx-vn-h','What is new in this version'),notesList(v.whats_new));}
   if(!v.asked){body.append(el('h3','nx-vn-h','Hear about new versions'));
    const lab=el('label','nx-fb-check');box=el('input');box.type='checkbox';box.checked=true;lab.append(box,el('span','','Look for a new version once a day'));
    body.append(lab,el('p','nx-note',SENDS),el('p','nx-note','Change it any time in Help.'));}
   body.append(button({icon:'i-check',label:'Done',kind:'primary',size:'row',title:'Done',does:v.asked?'Closes this.':'Keeps your choice and closes this.',onPress:close}));}});});}

/** One quiet line when a newer version exists: the version, what is new and the release page. Not now hides it until the next one. */
export async function versionLine(host,cls='nx-vline nx-glass'){
 const v=await view(),n=v?.newer;if(!n||localStorage.getItem('stella-version-quiet')===n.version)return;
 host.querySelector('.nx-vline')?.remove();
 const line=el('div',cls);line.setAttribute('role','note');
 line.append(el('span','nx-vline-t',`Stella Scope ${n.version} is out (this is ${v.version}).`),outLink('What is new',n.url),
  button({icon:'i-close',label:'Not now',size:'row',kind:'ghost',title:'Not now',does:'Hides this line until the next version.',onPress:()=>{localStorage.setItem('stella-version-quiet',n.version);line.remove();}}));
 host.append(line);}

/** Help's block: the choice, what it sends, and "Look for a new version now". */
export async function versionHelp(host){
 const v=await view();if(!v)return;const can=!!await token();
 const box=el('section','hp-version nx-glass');box.append(el('h2','',`Stella Scope ${v.version}`));
 const said=el('p','nx-note');said.setAttribute('role','status');
 if(can){const lab=el('label','nx-fb-check'),c=el('input');c.type='checkbox';c.checked=!!v.check;lab.append(c,el('span','','Look for a new version once a day'));
  c.addEventListener('change',async()=>{try{await setVersion({check:c.checked});said.textContent=c.checked?'It looks once a day.':'It does not look. Nothing is sent.';}catch(e){said.textContent=String(e.message||e);}});
  box.append(lab);}
 box.append(el('p','nx-note',SENDS));
 const out=el('p','hp-version-new');const newer=n=>{out.replaceChildren();out.hidden=!n;if(n)out.append(`Stella Scope ${n.version} is out. `,outLink('What is new',n.url));};newer(v.newer);box.append(out);
 if(can)box.append(button({icon:'i-restart',label:'Look for a new version now',size:'row',title:'Look for a new version now',does:'Asks GitHub once, now, for the newest release.',onPress:async b=>{
  b.disabled=true;said.textContent='Looking…';try{const d=await setVersion({now:true});said.textContent=d.said;newer(d.newer);}
  catch(e){said.textContent=String(e.message||e);}finally{b.disabled=false;}}}));
 else box.append(el('p','nx-note','The choice is made in the Stella Scope window on the computer.'));
 box.append(said);host.prepend(box);}
