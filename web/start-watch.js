// The owner: 2026-12-02: "a black bar up top and nothing loaded, so I just shut it off." The page's first
// paint is a fixed skeleton; everything else is drawn by one module script and about twenty modules it imports. If any of
// them failed, or the service stopped answering part way, the skeleton stayed for ever with nothing said. This classic
// script (not a module, so it runs when modules fail) is the first thing the page loads. Until the app says it has started
// (window.stellaStarted), it watches: a file that did not load, an error or a refused promise during the start, or a start
// that takes too long all reach one plain message with a Try again button. It asks the service whether it is answering
// and reloads only when it is, so the page never lands on the browser's own error screen. The box is styled from here
// (the CSP refuses inline styles, and the stylesheets may be what failed).
(()=>{
 const T0=Date.now(),KEY='stella-start-tries',nativeFetch=window.fetch.bind(window);
 let started=false,failed='',box=null,timer=0,reloading=false;
 const tries=()=>{try{return Number(sessionStorage.getItem(KEY)||0);}catch{return 0;}};
 const setTries=n=>{try{n?sessionStorage.setItem(KEY,String(n)):sessionStorage.removeItem(KEY);}catch{}};
 window.stellaStarted=()=>{if(started)return;started=true;clearTimeout(timer);box?.remove();box=null;setTries(0);};
 // An error that does not stop the start (a picture, a dial) is forgiven: it only counts if the app has still not started a little later.
 const fail=why=>{if(started||failed)return;failed=why;clearTimeout(timer);timer=setTimeout(check,why==='file'?1500:6000);};
 // Resource errors do not bubble, so they are caught on the way down.
 addEventListener('error',e=>{const t=e.target;if(t&&t!==window&&(t.tagName==='SCRIPT'||(t.tagName==='LINK'&&t.rel==='stylesheet')))fail('file');else if(t===window||!t)fail('error');},true);
 addEventListener('unhandledrejection',()=>fail('error'));
 // Answering means the service took the question and gave a reply it meant (a busy reply counts as alive, it clears in seconds).
 async function answering(){try{const c=new AbortController(),t=setTimeout(()=>c.abort(),2500);const r=await nativeFetch('/api/capabilities',{cache:'no-store',signal:c.signal});clearTimeout(t);return r.status<500||r.status===503;}catch{return false;}}
 const css=(e,s)=>{for(const k in s)e.style[k]=s[k];return e;};
 function say(title,detail){if(started)return;if(!document.body){addEventListener('DOMContentLoaded',()=>say(title,detail),{once:true});return;}
  if(!box){box=css(document.createElement('div'),{position:'fixed',left:'50%',top:'50%',transform:'translate(-50%,-50%)',zIndex:'2147483000',maxWidth:'min(460px,calc(100vw - 32px))',
    padding:'22px 24px',borderRadius:'20px',background:'rgba(16,20,26,.94)',border:'1px solid rgba(255,255,255,.12)',boxShadow:'0 18px 50px rgba(0,0,0,.55)',color:'#EEF2F6',
    font:'15px/1.45 system-ui,sans-serif',textAlign:'left'});
   box.id='nx-startwatch';box.setAttribute('role','alert');
   const h=css(document.createElement('b'),{display:'block',font:'700 18px/1.3 system-ui,sans-serif',marginBottom:'6px'}),p=css(document.createElement('p'),{margin:'0 0 14px',color:'#A7B0BA'});
   const again=css(document.createElement('button'),{minHeight:'44px',padding:'0 18px',borderRadius:'12px',border:'1px solid rgba(63,243,224,.6)',background:'#04D9C4',color:'#031A17',font:'650 14px system-ui,sans-serif',cursor:'pointer'});
   again.type='button';again.textContent='Try again';again.onclick=()=>{setTries(0);location.reload();};
   box.append(h,p,again);document.body.append(box);}
  box.firstChild.textContent=title;box.children[1].textContent=detail;}
 async function check(){if(started||reloading)return;const up=await answering();if(started)return;const n=tries(),waited=(Date.now()-T0)/1000;
  if(!up){say('Stella Scope on this computer is not answering','It may still be starting, or it has stopped. This window tries again by itself every few seconds, and fills in as soon as it answers.');failed=failed||'down';timer=setTimeout(check,2000);return;}
  // It answers. A start that failed, or one that is far too slow, is loaded again (a few times, further apart each time).
  // A service that came back is reloaded at once, every time (the DoD: filled in within 10 s of it answering); the growing wait is for a page that fails on a service that answers.
  if(failed||waited>40){const wait=failed==='down'?1:Math.min(30,2*2**n);
   say(failed==='file'||failed==='down'?'Part of Stella Scope did not load':'Stella Scope did not start',n<6?`It is answering now, so this window loads it again in ${wait} seconds.`:'It answers, but the page did not start after several tries. Press Try again, or close the window and open it again.');
   if(n<6){reloading=true;setTimeout(()=>{setTries(n+1);location.reload();},wait*1000);}return;}
  say('Stella Scope is still starting','It is answering and getting your printers ready. This can take a little while the first time after the computer starts.');timer=setTimeout(check,2000);}
 timer=setTimeout(check,4000);
})();
