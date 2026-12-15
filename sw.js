/* Service worker · Fenice Roma Pallavolo
   - la pagina si scarica sempre aggiornata dalla rete (se c'è), altrimenti si apre dalla copia salvata
   - l'ultimo calendario scaricato resta disponibile anche senza rete
   - librerie salvate per aprire l'app più in fretta
   - gestisce le notifiche push e apre la partita toccandone una */
const V='fenice-v3',SHELL=['./','icon-192.png','icon-512.png','badge-96.png'];
const LIBS=['www.gstatic.com','fonts.googleapis.com','fonts.gstatic.com','cdn.jsdelivr.net'];
const SHEET=['script.google.com','script.googleusercontent.com'];
/* URL assoluti: quando il push sveglia il worker in background, un percorso relativo puo'
   non risolversi e Android mostra un quadrato bianco al posto dell'icona. */
const ass=p=>new URL(p,self.location).href;
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);
  if(r.mode==='navigate'){
    e.respondWith(fetch(r).then(x=>{const c=x.clone();caches.open(V).then(k=>k.put('./',c));return x}).catch(()=>caches.match('./')));
    return;
  }
  if(SHEET.includes(u.hostname)){
    const key=u.origin+u.pathname;
    e.respondWith(fetch(r).then(x=>{if(x&&x.ok){const c=x.clone();caches.open(V).then(k=>k.put(key,c))}return x}).catch(()=>caches.match(key).then(h=>h||Response.error())));
    return;
  }
  if(u.origin===location.origin||LIBS.includes(u.hostname)){
    e.respondWith(caches.match(r).then(hit=>{
      const net=fetch(r).then(x=>{if(x&&(x.ok||x.type==='opaque')){const c=x.clone();caches.open(V).then(k=>k.put(r,c))}return x}).catch(()=>hit);
      return hit||net;
    }));
  }
});

/* Notifiche: il payload arriva dal mittente (.github/workflows/notifiche.yml) ed e' JSON
   { tipo, titolo, corpo, url, tag, id, ts }. "url" e' l'àncora della partita, es. #gara/63671-978 */

/* Cronologia locale: ogni avviso che arriva finisce in IndexedDB, cosi l'app puo' mostrare
   il centro notifiche anche dopo che il banner di sistema e' sparito. Massimo 200 voci. */
const DB='fenice-notifiche', STORE='ricevute', LIMITE=200;
const apriDB=()=>new Promise((ok,no)=>{
  const r=indexedDB.open(DB,1);
  r.onupgradeneeded=()=>{ const b=r.result; if(!b.objectStoreNames.contains(STORE)) b.createObjectStore(STORE,{keyPath:'k',autoIncrement:true}); };
  r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error);
});
const salvaNotifica=v=>apriDB().then(b=>new Promise(ok=>{
  const t=b.transaction(STORE,'readwrite');
  t.objectStore(STORE).add(v);
  const chiavi=t.objectStore(STORE).getAllKeys();
  chiavi.onsuccess=()=>{ const k=chiavi.result||[]; if(k.length>LIMITE) k.slice(0,k.length-LIMITE).forEach(x=>t.objectStore(STORE).delete(x)); };
  t.oncomplete=()=>ok(); t.onerror=()=>ok(); t.onabort=()=>ok();
})).catch(()=>{});
const marcaLetta=tag=>apriDB().then(b=>new Promise(ok=>{
  const t=b.transaction(STORE,'readwrite'), s=t.objectStore(STORE);
  s.openCursor().onsuccess=ev=>{
    const c=ev.target.result; if(!c){ t.oncomplete=()=>ok(); return; }
    if(c.value.tag===tag && !c.value.letta){ c.update(Object.assign(c.value,{letta:true})); }
    c.continue();
  };
  t.onerror=()=>ok();
})).catch(()=>{});

self.addEventListener('push',e=>{
  let d={};
  try{ d = e.data ? e.data.json() : {}; }catch(err){ d = { tipo:'admin', titolo:'Fenice', corpo:(e.data&&e.data.text())||'' }; }
  if(d.tipo==='pulisci'){ e.waitUntil(self.registration.getNotifications({tag:d.tag}).then(n=>n.forEach(x=>x.close()))); return; }
  const tag=d.tag||(d.tipo+'-'+(d.id||''));
  const opzioni={
    body:d.corpo||'',
    tag,
    icon:ass('icon-192.png'),
    badge:ass('badge-96.png'),
    data:{ url:d.url||'#calendario', tipo:d.tipo, id:d.id||'', tag },
    silent:false
  };
  if(d.ts) opzioni.timestamp = (d.ts<2e9 ? d.ts*1000 : d.ts);
  if(d.tipo==='admin') opzioni.requireInteraction=true;
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.titolo||'Fenice',opzioni),
    salvaNotifica({ titolo:d.titolo||'Fenice', corpo:d.corpo||'', url:d.url||'#calendario', tipo:d.tipo||'admin', tag, ts:(d.ts<2e9 ? d.ts*1000 : d.ts)||Date.now(), letta:false }).then(()=>self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>cs.forEach(c=>{ try{ c.postMessage({fonte:'notifica',azione:'centro'}); }catch(e){} })))
  ]));
});

self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const uri=e.notification.data?.url||'#calendario';
  e.waitUntil(marcaLetta(e.notification.data?.tag).then(()=>self.clients.matchAll({type:'window',includeUncontrolled:true})).then(lista=>{
    const fin=lista.find(c=>'focus' in c);
    if(fin){
      fin.postMessage({fonte:'notifica',url:uri,tipo:e.notification.data?.tipo,id:e.notification.data?.id});
      return (uri.startsWith('#') ? Promise.resolve(fin) : fin.navigate(new URL(uri,self.registration.scope).href)).then(c=>c.focus());
    }
    return self.clients.openWindow(new URL('./'+uri,self.registration.scope).href);
  }));
});

/* L'endpoint scade o cambia (capita dopo un aggiornamento di Chrome): lo comunichiamo alla pagina
   che si ri-iscrive, cosi' il mittente non continua a spedire nel vuoto */
self.addEventListener('pushsubscriptionchange',e=>{
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(lista=>
    lista.forEach(c=>c.postMessage({fonte:'notifica',azione:'ri-iscrivi'}))));
});

