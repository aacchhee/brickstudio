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
  // Revalidate once per launch, without waiting for the network to edit.
  // A guide that is already open keeps its revision and current step.
  async function update() {
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),8000);
    try {
      const response = await fetch(url,{cache:'no-cache',credentials:'omit',
        referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal});
      if (!response.ok || Number(response.headers.get('content-length')) > 16000000) return;
      const html = await response.text();
      if (html.length < 16000000 && html.includes('id="library"') && html.includes('id="guideNav"')) return html;
    } catch { /* Offline. Use the packaged reader. */ }
    finally { clearTimeout(timeout); }
  }
  let latest = update();
  let book, frame, back, stop, retry, timeout;
  function labels() {
    book.ariaLabel = frame.title = t('guides');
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
    if (html) timeout = setTimeout(()=>load(null),5000);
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
    book.append(bar);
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
        book.dataset.ready = 'true';
        post({studioLanguage:language});
      }
      if (guide === 'pictures') retry.hidden = !failed;
      if (!book.open) return;
      if (guide === 'close') book.close();
      if (guide === 'link' && navigator.userActivation.isActive && typeof href === 'string' && /^https:\/\//.test(href)) {
        send('guideLink',{href}).catch(e=>{book.close(); status(e.message,true);});
      }
      if (typeof id === 'string' && Object.hasOwn(Languages.names,id) && id !== language && !busy && !stopping) {
        $('language').value = id;
        $('language').dispatchEvent(new Event('change',{bubbles:true}));
        labels();
      }
    });
  }
  document.getElementById('guides').onclick = async () => {
    if (!book) create();
    if (!frame) {
      const html = await Promise.race([latest,new Promise(resolve=>setTimeout(resolve,1200))]);
      if (frame || busy || stopping || document.querySelector('dialog[open]')) return;
      load(html);
    }
    labels();
    book.showModal();
    post({studioLanguage:language,retryPictures:true});
  };
})();
