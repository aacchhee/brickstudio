'use strict';
// Only this Pages deployment supplies executable updates. Use the HTTPS
// manifest as the trust anchor and check every byte before starting a bundle.
window.studioUpdates = (() => {
  const origin = 'https://aacchhee.github.io/brickstudio/app-v1/';
  const {manifest:installed,data} = window.studioSeed;
  const names = Object.keys(installed.files);
  // Starts of one stored copy that may end without acceptance. An active copy
  // has worked before, so closing the app early must not lose it so soon.
  const tries = {pending:2,active:5};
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
    if (manifest.bridge!==installed.bridge || manifest.execution!==installed.execution ||
        typeof manifest.library!=='string' || !/^(?:[a-f0-9]{40}|v\d+\.\d+\.\d+)$/.test(manifest.library) ||
        (manifest.library!==installed.library && manifest.files['compiler.zip'][0]===installed.files['compiler.zip'][0]) ||
        !Number.isSafeInteger(manifest.revision) || manifest.revision<installed.revision ||
        Object.keys(manifest.files).length!==names.length)
      throw Error('Incompatible update');
    let total=0;
    for (const name of names) {
      const [digest,size] = manifest.files[name];
      if (typeof digest!=='string' || !/^[a-f0-9]{64}$/.test(digest) ||
          !Number.isSafeInteger(size) || size<0 || (total+=size)>40_000_000) throw Error('Invalid app file');
    }
    return manifest.library+':'+names.map(name=>manifest.files[name][0]).join('');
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
  // Several desktop windows may start at once. Check both slots in the
  // same write transaction as the change, after any downloads or boot tests.
  function change(action) {
    return store(s=>{
      const pending=s.get('pending'), active=s.get('active'), trial=s.get('trial'), rejected=s.get('rejected');
      // Older records hold one rejected copy instead of a list.
      rejected.onsuccess=()=>action(s,pending.result,active.result,[].concat(rejected.result||[]),trial.result);
    });
  }
  // The starts of one copy since its last good one. There is no note yet for a
  // copy stored by an earlier app.
  function counted(trial,record) {
    return trial?.seed===seedId && trial.id===record.id ? trial : {seed:seedId,id:record.id,starts:0,slow:0};
  }
  // Remember every rejected copy, so that a second one does not bring back the first.
  function discard(s,record,rejected) {
    s.delete(record.slot);
    s.delete('trial');
    s.put([...rejected.filter(id=>id!==record.id),record.id],'rejected');
  }
  function version(record) {
    return record?.seed===seedId && Number.isSafeInteger(record.manifest?.revision)
      ? record.manifest.revision : installed.revision;
  }
  function same(stored,record) {
    return stored?.seed===seedId && stored.writeId===record.writeId &&
      version(stored)===record.manifest.revision &&
      validate(stored.manifest)===record.id;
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
    let stored;
    try {
      stored=await store(s=>s.get(slot));
      return await verify(stored);
    } catch {
      // A damaged entry must not block a fresh copy of the same release.
      // Another window may have repaired it while we checked its bytes.
      if (stored?.writeId && stored.seed===seedId) {
        try {
          await change((s,queued,active)=>{
            const latest=slot==='pending'?queued:active;
            if (latest?.writeId===stored.writeId) s.delete(slot);
          });
        } catch { /* Continue with the installed version. */ }
      }
      return null;
    }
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
      // Even identical bytes advance the publication revision. Otherwise
      // a delayed older manifest with different bytes could supersede it.
      if (manifest.revision<=current.manifest.revision ||
          [].concat(await store(s=>s.get('rejected'))||[]).includes(id)) return;
      // A full store can leave an older copy running. Do not fetch again what is kept.
      for (const slot of ['pending','active'])
        if (manifest.revision<=version(await store(s=>s.get(slot)))) return;
      const changes={};
      for (const name of names) {
        const [digest,size]=manifest.files[name];
        if (digest===installed.files[name][0]) continue;
        changes[name]=digest===current.manifest.files[name][0] ? current.changes[name] :
          await download(digest+'.bin',size,controller.signal);
      }
      const pending={seed:seedId,manifest,changes,writeId:crypto.randomUUID()};
      await verify(pending);
      await change((s,queued,active,rejected)=>{
        if (manifest.revision>Math.max(version(queued),version(active)) && !rejected.includes(id))
          s.put(pending,'pending');
      });
    } finally { clearTimeout(timer); }
  }
  async function select() {
    const candidate=await read('pending');
    const active=await read('active');
    if (candidate && (!active || candidate.manifest.revision>active.manifest.revision))
      return {...candidate,slot:'pending'};
    return active ? {...active,slot:'active'} : local;
  }
  // A start that hangs cannot report itself. Write it down before any of the
  // copy runs. Without room for that note only the installed copy is safe.
  async function start() {
    // At most the pending copy, then the active one, then the installed one.
    for (let round=0;round<3;round++) {
      const record=await select();
      if (!record.slot) return record;
      let counts=false;
      try {
        await change((s,queued,active,rejected,trial)=>{
          if (!same(record.slot==='pending'?queued:active,record)) return;
          const note=counted(trial,record);
          if (note.starts>=tries[record.slot]) return discard(s,record,rejected);
          s.put({...note,starts:note.starts+1},'trial');
          counts=true;
        });
      } catch { break; }
      if (counts) return record;
    }
    return local;
  }
  async function accept(record) {
    if (record.slot) {
      // A good start clears the count, also when there is no room to keep the copy.
      try {
        await change((s,queued,active,rejected,trial)=>{
          if (trial?.id===record.id) s.delete('trial');
        });
      } catch { /* Continue with the update. */ }
      await change((s,queued,active,rejected)=>{
        const waiting=record.slot==='pending' && same(queued,record);
        // Another window may have given up on this copy while it was starting here.
        const doubted=rejected.includes(record.id);
        if (!waiting && !doubted || version(active)>=record.manifest.revision) return;
        s.put({manifest:record.manifest,changes:record.changes,seed:seedId,writeId:crypto.randomUUID()},'active');
        if (waiting) {
          s.delete('rejected');
          s.delete('pending');
        } else s.put(rejected.filter(id=>id!==record.id),'rejected');
      });
    }
    await refresh(record);
  }
  async function reject(record) {
    await change((s,queued,active,rejected)=>{
      if (same(record.slot==='pending'?queued:active,record)) discard(s,record,rejected);
    });
  }
  // A start ran out of time. A slow device can do that to a good copy, so only
  // the second one in a row rejects it. Returns whether it did.
  async function slow(record) {
    let dropped=false;
    await change((s,queued,active,rejected,trial)=>{
      if (!same(record.slot==='pending'?queued:active,record)) return;
      const note=counted(trial,record);
      if (note.slow) {
        discard(s,record,rejected);
        dropped=true;
      } else s.put({...note,slow:1},'trial');
    });
    return dropped;
  }
  return {select,start,bytes,accept,reject,slow,local};
})();
