'use strict';
// A file WebView cannot fetch sibling files. Supply exactly the site's Pyodide
// distribution and compiler archive from the selected, complete local bundle.
function compilerWorker() {
  let request;
  self.onmessage = async ({data:{id,files,raw,contract}}) => {
    try {
      if (files) {
        self.fetch = async url => {
          const name = String(url).split('/').pop();
          if (!Object.hasOwn(files,name)) throw Error('Unknown runtime file');
          return new Response(files[name],{headers:{'Content-Type':name.endsWith('.wasm') ?
            'application/wasm' : 'application/octet-stream'}});
        };
        for (const key of ['pyodide.js','pyodide.asm.js']) {
          const url = URL.createObjectURL(new Blob([files[key]],{type:'text/javascript'}));
          try { importScripts(url); } finally { URL.revokeObjectURL(url); }
        }
        const py = await loadPyodide({indexURL:'https://studio.invalid/runtime/'});
        py.unpackArchive(files['compiler.zip'],'zip');
        const embedded=JSON.parse(py.FS.readFile('studio-runtime.json',{encoding:'utf8'}));
        for (const key of ['bridge','execution','library']) {
          if (embedded[key]!==contract[key]) throw Error('Mismatched compiler');
        }
        request = py.runPython('from studio.api import request_json\nrequest_json');
        const example = JSON.parse(request('{"method":"init"}'));
        const check = JSON.parse(request(JSON.stringify({method:'compile',program:example.program,prepare:true})));
        if (!check.size || check.compiled?.version!==contract.execution) throw Error('Compiler mismatch');
        postMessage({id,result:'{}'});
      } else postMessage({id,result:request(raw)});
    } catch { postMessage({id,error:true}); }
  };
}

(() => {
  const updates = window.studioUpdates;
  let current, worker, timeout, answered=false, started=false, recovering=false;
  // The editor and its translations may be what failed. These words stand here.
  const failure = {
    en:['Brick Studio did not start this time.','Try again'],
    nb:['Brick Studio startet ikke denne gangen.','Prøv igjen'],
    de:['Brick Studio ist dieses Mal nicht gestartet.','Noch einmal versuchen'],
    ru:['В этот раз Brick Studio не запустилась.','Попробовать ещё раз']
  };
  function explain() {
    let language='en';
    try {
      const saved=localStorage.getItem('lesson-language');
      if (Object.hasOwn(failure,saved)) language=saved;
    } catch {}
    const [sentence,again]=failure[language];
    for (const style of document.querySelectorAll('style,link[rel=stylesheet]')) style.remove();
    document.documentElement.lang=language;
    const p=document.createElement('p'), button=document.createElement('button');
    p.setAttribute('role','alert');
    p.textContent=sentence;
    button.textContent=again;
    button.style.cssText='font:inherit;min-height:48px;padding:0 24px';
    button.onclick=()=>location.reload();
    document.body.style.cssText='margin:0;padding:32px;background:#172541;color:white;font:18px system-ui';
    document.body.replaceChildren(p,button);
  }
  // Whatever a saved lesson holds, the installed copy has to open. Keep the lesson unchanged
  // under a key of its own. The editor finds it there and offers it again, see files.js.
  function putAside() {
    // The count belongs to the window still starting. Its latest try may succeed.
    if (current.secondary) return false;
    // Once is enough until a start succeeds. If the copy still fails, the lesson is not the reason.
    try { if (sessionStorage.getItem('put-aside')) return false; } catch { /* Not available. */ }
    try {
      const lesson=localStorage.getItem('lesson-v1');
      if (!lesson) return false;
      let number=1;
      while (localStorage.getItem('lesson-aside-'+number)!==null) number++;
      localStorage.setItem('lesson-aside-'+number,lesson);
      localStorage.removeItem('lesson-v1');
    } catch { return false; }
    try { sessionStorage.setItem('put-aside','1'); } catch { /* Not available. */ }
    return true;
  }
  // A later publication of the same files sits in the store, yet it is the installed copy.
  const isInstalled=()=>current.id===updates.local.id;
  async function recover(tooSlow) {
    if (started || recovering) return;
    recovering=true;
    clearTimeout(timeout);
    worker?.terminate();
    const again=current && (await updates.fail(current,tooSlow) ||
      // The installed copy failed and its compiler works. That leaves the saved lesson.
      !tooSlow && isInstalled() && answered && putAside());
    if (again) location.reload();
    else explain();
  }
  const limit=ms=>{
    clearTimeout(timeout);
    timeout=setTimeout(()=>recover(true),ms);
  };
  window.addEventListener('error', event=>{ if (event.error && !started) recover(); });
  async function boot() {
    // Choosing a copy has time limits of its own. This one only makes sure that something appears.
    limit(120000);
    window.addEventListener('pagehide',updates.closing);
    current=await updates.start();
    if (recovering) return;
    limit(45000);
    // Look for a newer version whatever becomes of this copy.
    const looked=updates.check(current);
    // Five starts in a row did not end well. A lesson can also make the installed copy hang.
    if (isInstalled() && current.starts && current.starts%5===0) putAside();
    const read=name=>updates.bytes(current,name);
    const text=name=>new TextDecoder().decode(read(name));
    const files={};
    for (const name of ['pyodide.js','pyodide.asm.js','pyodide.asm.wasm','pyodide-lock.json','python_stdlib.zip','compiler.zip'])
      files[name]=read(name);
    const url=URL.createObjectURL(new Blob(['('+compilerWorker.toString()+')()'],{type:'text/javascript'}));
    worker=new Worker(url);
    URL.revokeObjectURL(url);
    const pending=new Map();
    let id=0, failed=false;
    function invoke(message,transfer=[]) {
      if (failed) return Promise.reject(Error('noPython'));
      return new Promise((resolve,reject)=>{
        pending.set(++id,{resolve,reject});
        worker.postMessage({id,...message},transfer);
      });
    }
    worker.onmessage=({data:{id,error,result}})=>{
      const call=pending.get(id);
      pending.delete(id);
      if (error) call.reject(Error('noPython'));
      else call.resolve(result);
    };
    worker.onerror=()=>{
      failed=true;
      for (const call of pending.values()) call.reject(Error('noPython'));
      pending.clear();
    };
    const contract=current.manifest;
    // Exercise both plan formats in the installed runner before activation.
    // Neither plan enters the cache used by Run or touches Bluetooth.
    async function verifyRunner() {
      const plan=async source=>{
        const raw=JSON.stringify({method:'compile',source,prepare:true});
        return JSON.parse(await invoke({raw})).compiled;
      };
      const sound=await plan('robot.beep(523, 0.15)');
      const drive=await plan('robot.drive_until(robot.pressed(1), 0, 20)');
      if (!window.mobile && !window.pywebview?.api)
        await new Promise(resolve=>window.addEventListener('pywebviewready',resolve,{once:true}));
      const result=JSON.parse(await window.studioHost(JSON.stringify({method:'validatePlans',sound,drive})));
      if (result.execution!==contract.execution) throw Error('Incompatible execution plan');
    }
    const ready=invoke({files,contract},Object.values(files).map(a=>a.buffer)).then(()=>{
      answered=true;
      if (current.slot==='pending' && contract.files['compiler.zip'][0]!==updates.local.manifest.files['compiler.zip'][0])
        return verifyRunner();
    });
    const portable=new Set(['init','check','problems','convert','wrap','unwrap','simulate','compile','practice','recordable']);
    let checked;
    function key({source,program,capture}) { return JSON.stringify({source,program,capture}); }
    window.studioCore={
      async request(raw) {
        const req=JSON.parse(raw);
        if (portable.has(req.method)) {
          await ready;
          if (req.method!=='compile') return invoke({raw});
          checked=null;
          const result=JSON.parse(await invoke({raw:JSON.stringify({...req,prepare:true})}));
          if (result.compiled) {
            checked={key:key(req),compiled:result.compiled};
            delete result.compiled;
          }
          return JSON.stringify(result);
        }
        if (['play','upload','direct'].includes(req.method)) {
          if (!checked || key(req)!==checked.key) return '{"error":"problem"}';
          const {compiled}=checked;
          checked=null;
          raw=JSON.stringify({...req,compiled});
        }
        return window.studioHost(raw);
      },
      text,
      asset(name) {
        return URL.createObjectURL(new Blob([read(name)],{type:name.endsWith('.css')?'text/css':'text/javascript'}));
      },
      verifyRunner,
      async ready() {
        try { await ready; } catch { return recover(); }
        if (recovering || started) return;
        started=true;
        clearTimeout(timeout);
        try { sessionStorage.removeItem('put-aside'); } catch { /* Not available. */ }
        document.documentElement.dataset.engine='wasm';
        // The copy has proved itself after five quiet seconds, and not before the update check
        // has ended. A copy that hangs earlier is counted, so it cannot keep a repaired one out.
        window.studioRefresh=Promise.all([looked,new Promise(resolve=>setTimeout(resolve,5000))])
          .then(()=>updates.accept(current)).catch(()=>{ /* No room. Try again at the next start. */ });
      },
      failed:()=>recover()
    };
    const html=new DOMParser().parseFromString(text('index.html'),'text/html');
    for (const link of html.querySelectorAll('link[rel=stylesheet]')) {
      const style=document.createElement('style');
      style.textContent=text(link.getAttribute('href'));
      document.head.append(style);
    }
    document.body.replaceWith(document.adoptNode(html.body));
    for (const entry of html.head.querySelectorAll('script[src]')) {
      if (recovering) return;
      const script=document.createElement('script');
      script.textContent=text(entry.getAttribute('src'));
      document.head.append(script);
    }
    await ready;
  }
  boot().catch(()=>recover());
})();
