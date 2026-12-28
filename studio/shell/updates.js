'use strict';
// Only this Pages deployment supplies executable updates. Use the HTTPS
// manifest as the trust anchor and check every byte before starting a bundle.
window.studioUpdates = (() => {
  const origin = 'https://aacchhee.github.io/brickstudio/app-v1/';
  const {manifest:installed,data} = window.studioSeed;
  const names = Object.keys(installed.files);
  const decode = name => {
    const raw = atob(data[name]);
    const result = new Uint8Array(raw.length);
    for (let i=0;i<raw.length;i++) result[i]=raw.charCodeAt(i);
    return result;
  };
  async function hash(bytes) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  }
  function validate(manifest) {
    if (manifest.bridge!==installed.bridge || manifest.library!==installed.library ||
        !Number.isSafeInteger(manifest.revision) || manifest.revision<installed.revision ||
        Object.keys(manifest.files).length!==names.length)
      throw Error('Incompatible update');
    let total=0;
    for (const name of names) {
      const [digest,size] = manifest.files[name];
      if (typeof digest!=='string' || !/^[a-f0-9]{64}$/.test(digest) ||
          !Number.isSafeInteger(size) || size<0 || (total+=size)>40_000_000) throw Error('Invalid app file');
    }
    return names.map(name=>manifest.files[name][0]).join('');
  }
  const seedId=validate(installed);
  const database = new Promise((resolve,reject)=>{
    const request=indexedDB.open('brick-studio-runtime',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('bundles');
    request.onsuccess=()=>resolve(request.result);
    request.onblocked=()=>resolve(null);
    request.onerror=()=>reject(request.error);
  }).catch(()=>null);
  async function store(action) {
    const db=await database;
    if (!db) throw Error('Storage unavailable');
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('bundles','readwrite');
      const request=action(tx.objectStore('bundles'));
      tx.oncomplete=()=>resolve(request?.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  async function verify(record) {
    if (!record || record.seed!==seedId || record.manifest.revision<=installed.revision) return null;
    const id=validate(record.manifest);
    for (const name of names) {
      const [digest,size]=record.manifest.files[name];
      if (digest===installed.files[name][0]) continue;
      const bytes=record.changes[name];
      if (bytes.byteLength!==size || await hash(bytes)!==digest) throw Error('Bad update');
    }
    return {...record,id};
  }
  const local={manifest:installed,changes:{},id:seedId};
  function bytes(record,name) {
    if (record.manifest.files[name][0]===installed.files[name][0]) return decode(name);
    // The compiler worker takes ownership of its buffers. Keep the verified
    // copy intact for promotion to active and for later incremental updates.
    return record.changes[name].slice();
  }
  async function read(slot) {
    try { return await verify(await store(s=>s.get(slot))); }
    catch { return null; }
  }
  async function download(path,max,signal) {
    const response=await fetch(origin+path,{cache:'no-store',redirect:'error',credentials:'omit',
      referrerPolicy:'no-referrer',signal});
    if (!response.ok || Number(response.headers.get('content-length'))>max) throw Error('Unavailable');
    const stream=response.body.getReader(), parts=[];
    let length=0;
    for (;;) {
      const {done,value}=await stream.read();
      if (done) break;
      if ((length+=value.length)>max) { await stream.cancel(); throw Error('Oversize'); }
      parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }
  async function refresh(current) {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),45000);
    try {
      if (!await database) return;
      const manifest=JSON.parse(new TextDecoder().decode(await download('manifest.json',24000,controller.signal)));
      const id=validate(manifest);
      if (manifest.revision<=current.manifest.revision || id===current.id || id===await store(s=>s.get('rejected'))) return;
      const changes={};
      for (const name of names) {
        const [digest,size]=manifest.files[name];
        if (digest===installed.files[name][0]) continue;
        changes[name]=digest===current.manifest.files[name][0] ? current.changes[name] :
          await download(digest+'.bin',size,controller.signal);
      }
      const pending={seed:seedId,manifest,changes};
      await verify(pending);
      await store(s=>s.put(pending,'pending'));
    } finally { clearTimeout(timer); }
  }
  async function select() {
    const candidate=await read('pending');
    const active=await read('active');
    if (candidate && (!active || candidate.manifest.revision>active.manifest.revision))
      return {...candidate,slot:'pending'};
    return active ? {...active,slot:'active'} : local;
  }
  async function accept(record) {
    if (record.slot==='pending') await store(s=>{
      s.put({manifest:record.manifest,changes:record.changes,seed:seedId},'active');
      s.delete('rejected');
      s.delete('pending');
    });
    await refresh(record);
  }
  async function reject(record) {
    await store(s=>{s.delete(record.slot);s.put(record.id,'rejected');});
  }
  return {select,bytes,accept,reject,local};
})();
