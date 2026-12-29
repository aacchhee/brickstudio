// One store for on-demand and offline illustrations. Paths are scoped to a
// particular guide index. Identical bytes survive renames and reader updates.
'use strict';
window.guideStore = (() => {
  const base='https://aacchhee.github.io/brickstudio/';
  const picturePath=/^illustrations\/(?:[\w-]+\/)*[\w.-]+\.(?:png|webp)$/;
  const digest=/^[a-f0-9]{64}$/;
  const key='brick-studio-guides';
  const database=new Promise((resolve,reject)=>{
    const request=indexedDB.open(key,1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('images');
      request.result.createObjectStore('books');
    };
    request.onsuccess=()=>resolve(request.result);
    request.onblocked=request.onerror=()=>reject(Error('storage'));
  }).catch(()=>null);
  async function transaction(mode,action) {
    const db=await database;
    if (!db) throw Error('storage');
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['books','images'],mode);
      const result=action(tx.objectStore('books'),tx.objectStore('images'));
      tx.oncomplete=()=>resolve(result?.result);
      tx.onabort=()=>reject(tx.error || Error('storage'));
    });
  }
  const saved=()=>transaction('readonly',books=>books.get('saved'));
  const keys=async()=>new Set(await transaction('readonly',(_,images)=>images.getAllKeys()));
  const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    n=>n.toString(16).padStart(2,'0')).join('');
  const textHash=text=>hash(new TextEncoder().encode(text));
  let installed;
  function local() {
    return installed ||= new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.onload=()=>resolve(window.studioBook);
      script.onerror=()=>reject(Error('reader'));
      script.src='book.js';
      document.head.append(script);
    });
  }
  async function fetchBytes(path,max,signal) {
    const controller=new AbortController();
    const stop=()=>controller.abort();
    if (signal?.aborted) stop();
    signal?.addEventListener('abort',stop);
    const timer=setTimeout(stop,30000);
    try {
      const response=await fetch(base+path,{cache:'no-cache',credentials:'omit',referrerPolicy:'no-referrer',
        redirect:'error',signal:controller.signal});
      if (!response.ok || Number(response.headers.get('Content-Length'))>max) throw Error('download');
      const bytes=await response.arrayBuffer();
      if (!bytes.byteLength || bytes.byteLength>max) throw Error('size');
      return bytes;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort',stop);
    }
  }
  const decode=bytes=>new TextDecoder().decode(bytes);
  let target, checking;
  const available=async()=>target || await local();
  async function discover(active) {
    const info=JSON.parse(decode(await fetchBytes('app-v1/guides.json',1024)));
    if (!digest.test(info.id) || !Number.isSafeInteger(info.revision) ||
        info.revision<Math.max(studioSeed.manifest.revision,active?.revision||0,target?.revision||0) ||
        !Number.isSafeInteger(info.size) || info.size<=0 || info.size>4000000) return;
    if (target?.id===info.id || active?.id===info.id) {
      target=active?.id===info.id ? active : target;
      return;
    }
    const bundled=await local();
    if (info.id===bundled.id) { target=bundled; return; }
    const bytes=await fetchBytes('app-v1/'+info.id+'.json',info.size);
    if (bytes.byteLength!==info.size || await hash(bytes)!==info.id) return;
    const {reader,readerBytes,pictures}=JSON.parse(decode(bytes));
    if (!digest.test(reader) || !Object.keys(pictures).length ||
        !Number.isSafeInteger(readerBytes) || readerBytes<1 || readerBytes>16000000) return;
    for (const [path,[id,size]] of Object.entries(pictures)) {
      if (!picturePath.test(path) || !digest.test(id) || !Number.isSafeInteger(size) ||
          size<1 || size>16000000) return;
    }
    target={id:info.id,revision:info.revision,reader,readerBytes,pictures};
    if (active?.reader===reader) target.html=active.html;
    else if (bundled.reader===reader) target.html=bundled.html;
  }
  async function check(force=false) {
    const active=await saved();
    if (!active && !force) return;
    if (active && !target) target=active;
    checking ||= discover(active).catch(()=>{}).finally(()=>{checking=null;});
    await checking;
    const newer=!!active && target.id!==active.id && target.revision>=active.revision;
    for (const id of ['guides','manageGuides']) document.getElementById(id)?.classList.toggle('guideUpdate',newer);
  }
  function poll() { check().catch(()=>{}); }
  poll();
  window.addEventListener('online',poll);
  setInterval(poll,6*60*60*1000);

  const pending=new Map();
  let epoch=0;
  async function download(path,expected,signal,stamp) {
    const started=epoch;
    const bytes=await fetchBytes('editor/'+path,expected?.[1] || 16000000,signal);
    const id=await hash(bytes);
    if (expected && (id!==expected[0] || bytes.byteLength!==expected[1])) throw Error('changed');
    const blob=new Blob([bytes],{type:path.endsWith('.png')?'image/png':'image/webp'});
    if (started!==epoch) return blob;
    try {
      await transaction('readwrite',(books,images)=>{
        images.put(blob,id);
        if (!expected) books.put({id,stamp},path);
      });
    } catch (error) { if (signal) throw error; }
    return blob;
  }
  async function picture(path,index) {
    if (!picturePath.test(path)) return;
    const expected=index?.pictures?.[path];
    const previous=!expected && await transaction('readonly',books=>books.get(path)).catch(()=>null);
    const id=expected?.[0] || previous?.id;
    if (id && (expected || previous.stamp===index.stamp || !navigator.onLine)) {
      const blob=await transaction('readonly',(_,images)=>images.get(id)).catch(()=>null);
      if (blob) return blob;
    }
    const name=expected?.[0] || index.stamp+':'+path;
    if (!pending.has(name)) pending.set(name,download(path,expected,null,index.stamp).finally(()=>pending.delete(name)));
    return pending.get(name);
  }
  async function plan(book) {
    const existing=await keys(), missing=new Map();
    let size=book.html ? 0 : book.readerBytes;
    for (const [path,[id,length]] of Object.entries(book.pictures)) {
      if (existing.has(id) || missing.has(id)) continue;
      missing.set(id,path);
      size+=length;
    }
    return {paths:[...missing.values()],size,hasFiles:existing.size>0};
  }
  // Switch the reader and discard obsolete content in a single transaction.
  // A failed download leaves the previous book and reusable pictures intact.
  async function commit(book) {
    epoch++;
    const keep=new Set(Object.values(book?.pictures || {}).map(([id])=>id));
    await transaction('readwrite',(books,images)=>{
      books.clear();
      if (!book) { images.clear(); return; }
      const all=images.getAllKeys();
      all.onsuccess=()=>{
        for (const id of all.result) if (!keep.delete(id)) images.delete(id);
        if (keep.size) { images.transaction.abort(); return; }
        books.put(book,'saved');
      };
    });
  }
  // A valid checksum alone cannot tell us that a new reader can start.
  function checkReader(html,signal) {
    return new Promise((resolve,reject)=>{
      const frame=document.createElement('iframe');
      frame.hidden=true;
      frame.setAttribute('sandbox','allow-scripts');
      frame.src='reader.html?app=1&lang='+language;
      function finish(ok) {
        clearTimeout(timeout);
        window.removeEventListener('message',receive);
        signal.removeEventListener('abort',failed);
        frame.remove();
        if (ok) resolve();
        else reject(Error('reader'));
      }
      function failed() { finish(false); }
      function receive(event) {
        if (event.source!==frame.contentWindow) return;
        if (event.data?.guide==='load') frame.contentWindow.postMessage({html},'*');
        if (event.data?.guide==='ready') finish(true);
      }
      const timeout=setTimeout(failed,15000);
      window.addEventListener('message',receive);
      signal.addEventListener('abort',failed);
      document.body.append(frame);
    });
  }
  async function save(book,job,progress) {
    const signal=job.signal;
    const current=await saved();
    if (current && current.revision>book.revision) throw Error('changed');
    let html=book.html || (current?.reader===book.reader && current.html);
    if (!html) html=decode(await fetchBytes('editor/build.html',16000000,signal)).replaceAll('\r\n','\n');
    if (!html.includes('id="library"') || !html.includes('id="guideNav"') ||
        await textHash(html)!==book.reader) throw Error('reader');
    if (signal.aborted) throw Error('cancel');
    if (!book.html) await checkReader(html,signal);
    const {paths,size}=await plan(book);
    let done=book.html ? 0 : book.readerBytes;
    progress(done,size);
    async function worker() {
      while (paths.length && !signal.aborted) {
        const path=paths.pop();
        const blob=await download(path,book.pictures[path],signal);
        progress(done+=blob.size,size);
      }
    }
    const workers=Array.from({length:6},worker);
    try { await Promise.all(workers); }
    catch (error) {
      const cancelled=signal.aborted;
      job.abort();
      await Promise.allSettled(workers);
      if (!cancelled) throw Object.assign(Error(error.message),{name:error.name,downloadFailed:true});
      throw error;
    }
    if (signal.aborted) throw Error('cancel');
    const complete={...book,html};
    await commit(complete);
    if (!target || target.id===complete.id) target=complete;
    return complete;
  }
  return {saved,check,available,local,picture,plan,save,remove:()=>commit(null),
    lock:action=>navigator.locks.request(key,{ifAvailable:true},lock=>{
      if (!lock) throw Error('busy');
      return action();
    })};
})();

function manageOfflineGuides(book,bar,changed) {
  const store=window.guideStore;
  const button=document.createElement('button');
  button.id='manageGuides';
  button.setAttribute('aria-controls','guideDownloads');
  const panel=document.createElement('section');
  panel.id='guideDownloads';
  panel.hidden=true;
  panel.innerHTML='<h2></h2><p role="status"></p><progress hidden></progress>'+
    '<div><button id="getGuides"></button><button id="removeGuides" hidden></button>'+
    '<button id="closeDownloads"></button></div>';
  book.append(panel);
  bar.append(button);
  button.classList.toggle('guideUpdate',document.getElementById('guides').classList.contains('guideUpdate'));
  const get=panel.querySelector('#getGuides'), remove=panel.querySelector('#removeGuides');
  const message=panel.querySelector('p'), meter=panel.querySelector('progress');
  const close=panel.querySelector('#closeDownloads');
  const mb=n=>(Math.ceil(n/100000)/10).toLocaleString(language);
  let running, selected, confirming=false, generation=0;
  function label() {
    button.textContent=t(button.classList.contains('guideUpdate')?'guideUpgrade':'guideOffline');
    button.setAttribute('aria-expanded',String(!panel.hidden));
    panel.querySelector('h2').textContent=t('guideOffline');
    close.textContent=t('guideDone');
  }
  new MutationObserver(label).observe(button,{attributes:true,attributeFilter:['class']});
  async function refresh(notice='') {
    if (running) return;
    const n=++generation;
    confirming=false;
    remove.hidden=meter.hidden=get.hidden=true;
    message.textContent=t('guideChecking');
    try {
      if (!navigator.locks) throw Error('storage');
      const active=await store.saved();
      const candidate=await store.available();
      const {size,hasFiles}=await store.plan(candidate);
      if (n!==generation || running) return;
      selected=candidate;
      const total=new Map(Object.values(candidate.pictures));
      const full=[...total.values()].reduce((sum,v)=>sum+v,candidate.readerBytes);
      const ready=active?.id===candidate.id && size===0;
      message.textContent=(notice ? t(notice)+' ' : '')+
        t(ready?'guideSaved':'guideSize',{size:mb(full),left:mb(size)});
      get.hidden=ready;
      get.textContent=t(active?'guideUpgrade':'guideSave');
      remove.hidden=!active && !hasFiles;
      remove.textContent=t('guideRemove');
    } catch { if (n===generation) message.textContent=t('guideStorage'); }
  }
  function hide() {
    panel.hidden=true;
    label();
    if (book.open) button.focus();
  }
  button.onclick=()=>{
    if (!panel.hidden) return hide();
    panel.hidden=false;
    label();
    close.focus();
    if (running) return;
    refresh();
    store.check(true).then(()=>{ if (!confirming && !panel.hidden) refresh(); }).catch(()=>{});
  };
  close.onclick=hide;
  book.addEventListener('close',hide);
  book.addEventListener('cancel',event=>{
    if (!panel.hidden) { event.preventDefault(); hide(); }
  });
  async function run(removing) {
    const job=running=new AbortController();
    confirming=false;
    get.hidden=removing;
    remove.hidden=true;
    get.textContent=t('cancel');
    let notice='';
    try {
      if (!removing) navigator.storage?.persist?.().catch(()=>{});
      const complete=await store.lock(()=>removing ? store.remove() : store.save(selected,job,(done,size)=>{
        if (job.signal.aborted) return;
        meter.hidden=false;
        meter.max=size || 1;
        meter.value=done;
        message.textContent=t('guideProgress',{done:mb(done),size:mb(size)});
      }));
      changed(complete);
      for (const node of [button,$('guides')]) node.classList.remove('guideUpdate');
      if (removing) notice='guideRemoved';
    } catch (error) {
      notice=job.signal.aborted && !error.downloadFailed ? 'cancelled' : error.name==='QuotaExceededError' ? 'guideStorage' :
        error.message==='busy' ? 'guideBusy' : 'guideFailed';
      job.abort();
    } finally {
      running=null;
      await refresh(notice);
    }
  }
  get.onclick=()=>running ? running.abort() : run(false);
  remove.onclick=()=>{
    if (confirming) return run(true);
    confirming=true;
    get.hidden=true;
    message.textContent=t('guideConfirm');
  };
  return label;
}
