'use strict';
// A file WebView cannot fetch sibling files. Supply exactly the site's Pyodide
// distribution and compiler archive from the selected, complete local bundle.
function compilerWorker() {
  let request;
  self.onmessage = async ({data:{id,files,raw}}) => {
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
        request = py.runPython('from studio.api import request_json\nrequest_json');
        const example = JSON.parse(request('{"method":"init"}'));
        const check = JSON.parse(request(JSON.stringify({method:'compile',program:example.program,prepare:true})));
        if (!check.size || check.compiled?.version!==1) throw Error('Compiler mismatch');
        postMessage({id,result:'{}'});
      } else postMessage({id,result:request(raw)});
    } catch { postMessage({id,error:true}); }
  };
}

(() => {
  const updates = window.studioUpdates;
  let current, worker, started=false, recovering=false;
  async function recover() {
    if (started || recovering) return;
    recovering=true;
    worker?.terminate();
    if (current?.slot) {
      try { await updates.reject(current); location.reload(); return; } catch {}
    }
    const p=document.createElement('p');
    p.textContent='Brick Studio · WebAssembly / WebView';
    document.body.replaceChildren(p);
  }
  // A failed candidate must not replace a working offline installation.
  const timeout=setTimeout(recover,45000);
  window.addEventListener('error', event=>{ if (event.error && !started) recover(); });
  async function boot() {
    current=await Promise.race([updates.select(),new Promise(resolve=>setTimeout(()=>resolve(updates.local),2000))]);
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
    const ready=invoke({files},Object.values(files).map(a=>a.buffer));
    const portable=new Set(['init','check','problems','convert','wrap','unwrap','simulate','compile','practice']);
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
      ready() {
        if (recovering || started) return;
        started=true;
        clearTimeout(timeout);
        document.documentElement.dataset.engine='wasm';
        window.studioRefresh=updates.accept(current).catch(()=>{ /* Stay on this version offline. */ });
      },
      failed:recover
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
  boot().catch(recover);
})();
