'use strict';
// Only included in the static classroom build. Keep the editor's native API unchanged.
window.browserStudio = true;
(() => {
  const worker = new Worker('worker.js');
  const requests = new Map();
  let serial, id=0;
  let loaded = false;
  // The first message can arrive before the editor's own scripts have run.
  function stage(key) {
    window.studioStage = key;
    if (typeof setRuntime==='function') setRuntime(key);
  }
  worker.onmessage = async ({data}) => {
    if (data.stage) return stage(data.stage);
    loaded = true;
    const call=requests.get(data.id);
    if (!call) return;
    if (!data.bytes) {
      requests.delete(data.id);
      if (call.interrupted) call.reject(Error('interrupted'));
      else call.resolve(data.result);
      return;
    }
    const length=new Int32Array(call.shared,0,1);
    try {
      const reply=await call.port.exchange(data.bytes);
      new Uint8Array(call.shared,4,1024).set(reply);
      Atomics.store(length,0,reply.length);
    } catch {
      call.interrupted=true;
      Atomics.store(length,0,-1);
    }
    Atomics.notify(length,0);
  };
  worker.onerror = () => {
    const key = loaded ? 'stopped' : 'noPython';
    for (const call of requests.values()) call.reject(Object.assign(Error(t(key)),{key}));
    stage(key);
    requests.clear();
    release();
  };
  function invoke(raw,port,runId) {
    const shared=port ? new SharedArrayBuffer(1032) : null;
    return new Promise((resolve,reject)=>{
      requests.set(++id,{resolve,reject,port,shared,runId});
      worker.postMessage({id,raw,shared});
    });
  }
  function download(data,name) {
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([data],{type:name.endsWith('.csv')?'text/csv;charset=utf-8':'application/octet-stream'}));
    a.download=name;
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  // Keep the browser's existing input until the shared bundle ships its picker.
  function pick({accept,multiple}) {
    return new Promise(resolve=>{
      const input=document.createElement('input');
      input.type='file';
      input.accept=accept;
      input.multiple=multiple;
      input.oncancel=()=>resolve([]);
      input.onchange=()=>resolve(Array.from(input.files));
      input.click();
    });
  }
  function release() {
    const old=serial;
    serial=null;
    if (typeof connected!=='undefined') {
      connected=null;
      renderConnection();
    }
    return old?.close();
  }
  let classroom = window;
  try {
    if (parent.location.origin===location.origin) classroom = parent;
  } catch {} // A standalone editor may be embedded by a different site.
  for (const name of ['keydown','pointerdown','input']) {
    window.addEventListener(name,()=>classroom.dispatchEvent(new Event('studio-interaction')),
      {once:true,capture:true});
  }
  function setupMessage() {
    const state = classroom.studioConnectionSetup;
    if (state==='preparing') return 'prepareSerial';
    if (state==='reload') return 'reloadSerial';
    return 'blockedSerial';
  }
  function showConnectionHelp(error) {
    $('reason').textContent=t(error);
    $('stepsToConnect').hidden=!['interrupted','noPort','portOpenFailed','noBatteryReply'].includes(error);
    $('connectionReload').hidden=error!=='reloadSerial';
  }
  function connectionHelp(error,preparing=false) {
    showConnectionHelp(error);
    const dialog = $('connecting');
    if (preparing) {
      const controller = new AbortController();
      classroom.addEventListener('studio-connection-setup',()=>{
        const footer = document.querySelector('footer');
        const replaceStatus = footer.textContent===$('reason').textContent;
        const message = setupMessage();
        showConnectionHelp(message);
        if (replaceStatus) status(t(message),message!=='prepareSerial');
      },{signal:controller.signal});
      dialog.addEventListener('close',()=>controller.abort(),{once:true});
    }
    dialog.showModal();
    return JSON.stringify({error});
  }
  document.getElementById('connectionReload').onclick=()=>{
    if (!persist()) {
      showConnectionHelp('saveBeforeReload');
      return;
    }
    try { sessionStorage.setItem('studio-isolation-reload','1'); } catch {}
    classroom.location.reload();
  };
  async function request(raw) {
    const req=JSON.parse(raw);
    // The worker can be watching a running lesson synchronously. Signal it
    // between packets without queueing a second command on the serial port.
    if (req.method==='interrupt') {
      for (const call of requests.values()) {
        if (call.shared && req.runId && call.runId===req.runId)
          Atomics.store(new Int32Array(call.shared,1028,1),0,1);
      }
      return '{}';
    }
    if (req.method==='open') return JSON.stringify(await openPythonLesson({pick}));
    if (req.method==='export' || req.method==='exportCsv') {
      download(req.source,req.name || 'my_lesson.py');
      return '{}';
    }
    if (['connect','upload','play','stop','direct','ports','runs','csv'].includes(req.method)) {
      if (!navigator.serial?.requestPort || !isSecureContext) return connectionHelp('noSerial');
      if (!crossOriginIsolated || !window.SharedArrayBuffer) return connectionHelp(setupMessage(),true);
      let failure = 'interrupted';
      try {
        if (req.method==='connect') {
          const pending=navigator.serial.requestPort({filters:[{bluetoothServiceClassId:0x1101}]});
          const chosen=await pending;
          status(t('openingPort'));
          failure = 'portOpenFailed';
          await release();
          serial=await SerialBrick.open(chosen);
          failure = 'noBatteryReply';
          status(t('readingBattery'));
          req.method='battery';
          req.scan=true;
        } else {
          if (!serial) return JSON.stringify({error:'chooseFirst'});
        }
        const result=JSON.parse(await invoke(JSON.stringify(req),serial,req.runId));
        if (result.transportError || (req.method==='battery' && result.error)) throw Error(result.error);
        if (req.method==='battery') result.device='EV3';
        return JSON.stringify(result);
      } catch(error) {
        if (failure==='interrupted' && req.method==='connect' && error.name==='NotFoundError')
          return connectionHelp('noPort');
        if (['SecurityError','NotAllowedError'].includes(error.name)) return connectionHelp('serialDenied');
        await release();
        return connectionHelp(failure);
      }
    }
    if (!['init','check','problems','convert','wrap','unwrap','simulate','compile','practice','recordable'].includes(req.method))
      return JSON.stringify({error:'problem'});
    return invoke(raw);
  }
  // The Quarto page already has the same guide as a top-level tab.
  if (parent!==window) {
    document.documentElement.classList.add('embedded');
    document.getElementById('guides').hidden=true;
    document.getElementById('language').hidden=true;
    document.getElementById('ai').hidden=true;
  }
  window.pywebview={api:{request}};
  window.addEventListener('pagehide',release);
  navigator.serial?.addEventListener('disconnect',event=>{
    if (event.target!==serial?.port) return;
    release();
    lostConnection();
  });
})();

// Selection happens synchronously inside the click. Studio owns all file checks.
async function openPythonLesson(picker) {
  try {
    const [file]=await picker.pick({accept:'.py,text/plain',multiple:false});
    if (!file) return {error:'cancelled'};
    if (!/\.py$/i.test(file.name)) return {error:'file'};
    const prefix=await file.slice(0,4096).text();
    if (foreignLesson(prefix)) return {error:'notPython'};
    const limit=/^\s*\{/.test(prefix) ? 5*1024*1024 : 40000;
    if (file.size>4*limit+3) return {error:'tooLarge'};
    const source=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    if (foreignLesson(source)) return {error:'notPython'};
    return source.length>limit && Array.from(source).length>limit ? {error:'tooLarge'} : {source,name:file.name};
  } catch {
    return {error:'file'};
  }
}
