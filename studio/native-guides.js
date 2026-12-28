'use strict';
(() => {
  const url = 'https://aacchhee.github.io/brickstudio/editor/build.html';
  // A reader can exceed the WebView HTTP cache's per-entry size. Keep just
  // one copy, and check Pages' Last-Modified before downloading it again.
  // The picture store is independent of this on-demand reader cache.
  const storage = (async () => {
    try { return await caches.open('studio-guide-v1'); }
    catch { return null; }
  })();
  let replacement, displayedDate;
  const date=response=>Date.parse(response?.headers.get('last-modified')) || 0;
  // Downloads and reader startup can finish out of order in different
  // windows. Only hold the origin lock for the final compare and write.
  async function changeCache(stamp, response) {
    try {
      const cache=await storage;
      if (!cache || !navigator.locks) return;
      await navigator.locks.request('studio-guide-v1',async()=>{
        const current=date(await cache.match(url));
        if (response) {
          if (stamp>current) await cache.put(url,response);
        } else if (stamp===current) await cache.delete(url);
      });
    } catch { /* Storage unavailable. Keep the reader in memory. */ }
  }
  let offline;
  async function update() {
    offline=await window.guideStore?.saved().catch(()=>null);
    if (offline) return offline.html;
    const cache = await storage;
    let saved;
    try { saved = await cache?.match(url); } catch {}
    const installed=(window.studioSeed?.manifest.revision || 0)*1000;
    if (saved && date(saved)<installed) saved=null;
    displayedDate=date(saved);
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),8000);
    const options = {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer',
      redirect:'error', signal:controller.signal};
    try {
      const stamp = saved?.headers.get('last-modified');
      if (stamp) {
        const check = await fetch(url,{...options,method:'HEAD'});
        if (check.ok && date(check)<=date(saved)) return await saved.text();
      }
      const response = await fetch(url,options);
      if (date(response)<installed || (saved && date(response)<=date(saved))) return saved ? await saved.text() : null;
      if (response.ok && Number(response.headers.get('content-length')) <= 16000000) {
        const html = await response.text();
        if (html.length < 16000000 && /<head(\s[^>]*)?>/i.test(html) &&
            html.includes('id="library"') && html.includes('id="guideNav"')) {
          const modified = response.headers.get('last-modified');
          const headers = modified ? {'last-modified':modified} : {};
          // Do not discard a working reader until its replacement starts.
          const stamp=date(response);
          displayedDate=stamp;
          const save = () => changeCache(stamp,new Response(html,{headers}));
          // A different window may have installed a working copy while
          // this download was in flight, even on the first launch.
          replacement = {saved,save};
          return html;
        }
      }
    } catch { /* Offline. Try the most recently downloaded reader. */ }
    finally { clearTimeout(timeout); }
    try { return await saved?.text(); } catch { /* Use the bundled reader. */ }
  }
  let latest = update();
  let pictureIndex,displayedReader,manage,reset=false;
  let book, frame, back, stop, retry, loading, timeout;
  function labels() {
    manage();
    book.ariaLabel = t('guides');
    if (frame) frame.title = t('guides');
    loading.textContent = t('guides')+'…';
    back.textContent = '← '+t('guideEditor');
    stop.textContent = t('stopRobot');
    stop.hidden = !connected;
    stop.disabled = stopping;
    retry.textContent = t('retryDrawings');
  }
  function post(message) {
    frame.contentWindow.postMessage(message,'*');
  }
  async function load(html) {
    const local=await guideStore.local();
    displayedReader=html ? html.replaceAll('\r\n','\n') : local.html;
    pictureIndex=offline || (!html ? local : {stamp:displayedDate});
    latest=null;
    clearTimeout(timeout);
    book.dataset.ready = 'false';
    loading.hidden=false;
    $('manageGuides').disabled=true;
    retry.hidden = true;
    const next = document.createElement('iframe');
    next.title = t('guides');
    next.setAttribute('sandbox','allow-scripts');
    next.referrerPolicy = 'no-referrer';
    next.src = 'reader.html?app=1&lang='+language;
    if (frame) frame.replaceWith(next);
    else book.append(next);
    frame = next;
    function start(event) {
      if (event.source !== next.contentWindow || event.data?.guide !== 'load') return;
      window.removeEventListener('message',start);
      if (next === frame) post({html:html || local.html});
    }
    window.addEventListener('message',start);
    // A changed or incomplete hosted page must not strand the user.
    if (html) timeout = setTimeout(async ()=>{
      if (replacement) {
        const {saved} = replacement;
        replacement = null;
        displayedDate=date(saved);
        const previous = await saved?.text().catch(()=>null);
        if (next === frame && book.dataset.ready !== 'true') load(previous);
      } else {
        offline=null;
        load(null);
        await changeCache(displayedDate);
      }
    },5000);
  }
  function create() {
    book = document.createElement('dialog');
    book.id = 'book';
    const bar = document.createElement('div');
    [back,stop,retry] = ['guideEditor','guideStop','retryDrawings'].map(id=>{
      const button = document.createElement('button');
      button.id = id;
      bar.append(button);
      return button;
    });
    loading = document.createElement('p');
    loading.setAttribute('role','status');
    book.append(bar,loading);
    manage=manageOfflineGuides(book,bar,complete=>{
      // A class can disconnect immediately after saving, without losing its
      // place. Only a different reader needs to replace the open frame.
      if (!complete) {
        pictureIndex={stamp:displayedDate};
        reset=true;
        return;
      }
      reset=false;
      offline=pictureIndex=complete;
      if (complete.html!==displayedReader) {
        replacement=null;
        load(complete.html);
      } else post({refreshPictures:true});
    });
    document.body.append(book);
    $('manageGuides').disabled=true;
    retry.hidden = true;
    back.onclick = ()=>book.close();
    stop.onclick = ()=>{ book.close(); stopRobot(); };
    retry.onclick = ()=>post({retryPictures:true});
    window.addEventListener('online',()=>{ if (book.open) retry.click(); });
    window.addEventListener('message',event=>{
      if (!frame || event.source !== frame.contentWindow) return;
      const {guide,studioLanguage:id,failed,href} = event.data || {};
      if (guide==='picture' && typeof event.data.path==='string') {
        const {path,edition}=event.data, from=frame;
        guideStore.picture(path,pictureIndex).catch(()=>null).then(blob=>{
          if (from===frame) post({guide,path,edition,blob});
        });
      }
      if (guide === 'ready') {
        clearTimeout(timeout);
        replacement?.save();
        replacement = null;
        loading.hidden = true;
        book.dataset.ready = 'true';
        $('manageGuides').disabled=false;
        post({studioLanguage:language});
      }
      if (guide === 'pictures') retry.hidden = !failed;
      if (!book.open) return;
      if (guide === 'close') book.close();
      if (guide === 'link' && navigator.userActivation.isActive && typeof href === 'string' && /^https:\/\//.test(href)) {
        const start = stopCount;
        send('guideLink',{href}).catch(e=>{
          if (!book.open || start !== stopCount) return;
          book.close();
          status(e.message,true);
        });
      }
      if (typeof id === 'string' && Object.hasOwn(Languages.names,id) && id !== language && !busy && !stopping) {
        $('language').value = id;
        $('language').dispatchEvent(new Event('change',{bubbles:true}));
        labels();
      }
    });
  }
  document.getElementById('guides').onclick = () => {
    // Never cover the physical Stop result while it is pending, including
    // when returning to an already loaded guide.
    if (busy || stopping || book?.open) return;
    if (!book) create();
    if (reset) {
      reset=false;
      replacement=null;
      latest=update();
    }
    if (latest) {
      const pending=latest;
      latest=null;
      pending.then(load);
    }
    labels();
    book.showModal();
    if (frame) post({studioLanguage:language,retryPictures:true});
  };
})();
