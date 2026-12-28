// Only the packaged editor loads this file. The website owns its own guide tab.
'use strict';
if (location.search === '?android') {
  // Android transfers one private port to the top-level editor. A JavaScript
  // interface would also give online content access to files and Bluetooth.
  const channel = new Promise(resolve => {
    function receive(event) {
      if (event.source || event.data !== 'studio-port' || !event.ports.length) return;
      window.removeEventListener('message',receive);
      resolve(event.ports[0]);
    }
    window.addEventListener('message',receive);
  });
  window.mobile = {request(id,raw) {
    channel.then(port => port.postMessage(id+'\n'+raw));
  }};
}

(() => {
  const url = 'https://aacchhee.github.io/brickstudio/editor/build.html';
  // A reader can exceed the WebView HTTP cache's per-entry size. Keep just
  // one copy, and check Pages' Last-Modified before downloading it again.
  // Drawings use the ordinary HTTP image cache, never this storage.
  const storage = (async () => {
    try { return await caches.open('studio-guide-v1'); }
    catch { return null; }
  })();
  let replacement;
  async function update() {
    const cache = await storage;
    let saved;
    try { saved = await cache?.match(url); } catch {}
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),8000);
    const options = {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer',
      redirect:'error', signal:controller.signal};
    try {
      const stamp = saved?.headers.get('last-modified');
      if (stamp) {
        const check = await fetch(url,{...options,method:'HEAD'});
        if (check.ok && check.headers.get('last-modified') === stamp) return await saved.text();
      }
      const response = await fetch(url,options);
      if (response.ok && Number(response.headers.get('content-length')) <= 16000000) {
        const html = await response.text();
        if (html.length < 16000000 && /<head(\s[^>]*)?>/i.test(html) &&
            html.includes('id="library"') && html.includes('id="guideNav"')) {
          const modified = response.headers.get('last-modified');
          const headers = modified ? {'last-modified':modified} : {};
          // Do not discard a working reader until its replacement starts.
          const save = async () => {
            try { await cache?.put(url,new Response(html,{headers})); } catch {}
          };
          if (saved) replacement = {saved,save};
          else await save();
          return html;
        }
      }
    } catch { /* Offline. Try the most recently downloaded reader. */ }
    finally { clearTimeout(timeout); }
    try { return await saved?.text(); } catch { /* Use the bundled reader. */ }
  }
  let latest = update();
  let book, frame, back, stop, retry, loading, timeout;
  function labels() {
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
  function load(html) {
    clearTimeout(timeout);
    book.dataset.ready = 'false';
    retry.hidden = true;
    const next = document.createElement('iframe');
    next.title = t('guides');
    next.setAttribute('sandbox','allow-scripts');
    next.referrerPolicy = 'no-referrer';
    next.src = 'reader.html?app=1&lang='+language;
    if (frame) frame.replaceWith(next);
    else book.append(next);
    frame = next;
    latest = null;
    function start(event) {
      if (event.source !== next.contentWindow || event.data?.guide !== 'load') return;
      window.removeEventListener('message',start);
      if (next === frame) post({html});
    }
    window.addEventListener('message',start);
    // A changed or incomplete hosted page must not strand the user.
    if (html) timeout = setTimeout(async ()=>{
      if (replacement) {
        const {saved} = replacement;
        replacement = null;
        const previous = await saved.text().catch(()=>null);
        if (next === frame && book.dataset.ready !== 'true') load(previous);
      } else {
        load(null);
        try { await (await storage)?.delete(url); } catch {}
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
    document.body.append(book);
    retry.hidden = true;
    back.onclick = ()=>book.close();
    stop.onclick = ()=>{ book.close(); stopRobot(); };
    retry.onclick = ()=>post({retryPictures:true});
    window.addEventListener('online',()=>{ if (book.open) retry.click(); });
    window.addEventListener('message',event=>{
      if (!frame || event.source !== frame.contentWindow) return;
      const {guide,studioLanguage:id,failed,href} = event.data || {};
      if (guide === 'ready') {
        clearTimeout(timeout);
        replacement?.save();
        replacement = null;
        loading.hidden = true;
        book.dataset.ready = 'true';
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
    if (!book) {
      create();
      latest.then(load);
    }
    labels();
    book.showModal();
    if (frame) post({studioLanguage:language,retryPictures:true});
  };
})();
