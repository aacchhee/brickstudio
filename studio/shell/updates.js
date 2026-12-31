'use strict';
// Only this Pages deployment supplies executable updates. Use the HTTPS
// manifest as the trust anchor and check every byte before starting a bundle.
window.studioUpdates = (() => {
  const origin = 'https://aacchhee.github.io/brickstudio/app-v1/';
  const {manifest:installed,data} = window.studioSeed;
  const names = Object.keys(installed.files);
  // Starts in a row that may end before the copy has proved itself. An active
  // copy has worked before, so closing the app early must not lose it so soon.
  const tries = {pending:2,active:5};
  // The store gets this long for each answer while the app starts, and a minute later on.
  const PATIENCE = 6000;
  const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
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
  const local={manifest:installed,changes:{},id:seedId};
  // STUDIO.md has the table of states and events. The store holds
  // pending   a new copy, not yet proved
  // active    the last copy that proved itself
  // trial     the unfinished starts in a row of the copy that ran last
  // rejected  copies that failed with an error, by content
  // skipped   an earlier loader's publication number
  const keys=['pending','active','trial','rejected','skipped'];
  const database=Promise.race([new Promise((resolve,reject)=>{
    const request=indexedDB.open('brick-studio-runtime',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('bundles');
    request.onsuccess=()=>resolve(request.result);
    request.onblocked=()=>resolve(null);
    request.onerror=()=>reject(request.error);
  }),sleep(PATIENCE)]).catch(()=>null);
  async function transact(work,patience=60000) {
    const db=await database;
    if (!db) throw Error('Storage unavailable');
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('bundles','readwrite');
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error);
      setTimeout(()=>{
        reject(Error('Storage does not answer'));
        try { tx.abort(); } catch { /* It has ended. */ }
      },patience);
      work(tx.objectStore('bundles'));
    });
  }
  // Several windows may start at once, so read and write in one transaction. A record that
  // cannot be read ends it. That record must not hide the others or keep later versions out,
  // so remove it and begin again.
  async function change(action,patience) {
    for (let rounds=keys.length;;rounds--) {
      const found={}, unreadable=[];
      let left=keys.length, answer;
      try {
        await transact(s=>{
          for (const key of keys) {
            const request=s.get(key);
            request.onsuccess=()=>{
              found[key]=request.result;
              if (!--left) answer=action(s,found);
            };
            // When a transaction ends early, that says nothing about the records it still had to read.
            request.onerror=()=>{ if (request.error.name!=='AbortError') unreadable.push(key); };
          }
        },patience);
        return answer;
      } catch (error) {
        if (!rounds || !unreadable.length) throw error;
        await transact(s=>{ for (const key of unreadable) s.delete(key); },patience);
      }
    }
  }
  // A record of an earlier app counts as none.
  function version(record) {
    return record?.seed===seedId && Number.isSafeInteger(record.manifest?.revision)
      ? record.manifest.revision : installed.revision;
  }
  function same(stored,record) {
    return stored?.seed===seedId && stored.writeId===record.writeId &&
      version(stored)===record.manifest.revision;
  }
  const refused=({rejected})=>[].concat(rejected||[]);
  const givenUp=({skipped})=>skipped?.seed===seedId && Number.isSafeInteger(skipped.revision) ? skipped.revision : 0;
  // Compare every changed file with the manifest. Returns the identity of the copy.
  async function verify(record) {
    const id=validate(record.manifest);
    for (const name of names) {
      const [digest,size]=record.manifest.files[name];
      if (digest===installed.files[name][0]) continue;
      const bytes=record.changes[name];
      if (bytes.byteLength!==size || await hash(bytes)!==digest) throw Error('Bad update');
    }
    return id;
  }
  function bytes(record,name) {
    if (record.manifest.files[name][0]===installed.files[name][0]) return decode(name);
    // The compiler worker takes ownership of its buffers. Keep the verified
    // copy intact for promotion to active and for later incremental updates.
    return record.changes[name].slice();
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
    const limit=ms=>setTimeout(()=>controller.abort(),ms);
    let timer=limit(10000);
    try {
      const manifest=JSON.parse(new TextDecoder().decode(await download('manifest.json',24000,controller.signal)));
      clearTimeout(timer);
      timer=limit(40000);
      const id=validate(manifest);
      // Even identical bytes advance the publication revision. Otherwise
      // a delayed older manifest with different bytes could supersede it.
      const wanted=found=>!refused(found).includes(id) &&
        manifest.revision>Math.max(version(found.pending),version(found.active),givenUp(found));
      if (!await change((s,found)=>wanted(found))) return;
      const changes={};
      for (const name of names) {
        const [digest,size]=manifest.files[name];
        if (digest===installed.files[name][0]) continue;
        changes[name]=digest===current.manifest.files[name][0] ? current.changes[name] :
          await download(digest+'.bin',size,controller.signal);
      }
      const pending={seed:seedId,manifest,changes,writeId:crypto.randomUUID()};
      await verify(pending);
      await change((s,found)=>{ if (wanted(found)) s.put(pending,'pending'); });
    } finally { clearTimeout(timer); }
  }
  // One check for each start. It needs neither the editor nor a copy that works.
  let checking;
  const check=current=>checking ||= refresh(current).catch(()=>{ /* Offline, or nothing to use. */ });

  // Only one window at a time counts its starts. The system frees this lock
  // when the window closes, reloads or crashes.
  let release=()=>{};
  const alone=new Promise(resolve=>{
    // Older WebViews without Web Locks count each start. A lock service that
    // failed to answer, however, may already have granted another window the lock.
    if (!navigator.locks) return resolve(true);
    let expired=false;
    const unavailable=()=>{ expired=true; resolve(null); };
    const timer=setTimeout(unavailable,PATIENCE);
    navigator.locks.request('brick-studio-start',{ifAvailable:true},lock=>{
      if (expired) return;
      clearTimeout(timer);
      resolve(Boolean(lock));
      if (lock) return new Promise(end=>{ release=end; });
    }).catch(unavailable);
  }).catch(()=>null);

  function identity(record) {
    if (record?.seed===seedId) try { return validate(record.manifest); } catch {}
  }
  function unfinished({trial}) {
    if (trial?.seed!==seedId || typeof trial.id!=='string' ||
        !Number.isSafeInteger(trial.starts) || trial.starts<1) return {starts:0};
    // A responsive window can leave a receipt on its way out. A frozen one cannot.
    let closed=false;
    try { closed=!!trial.ticket && localStorage.getItem('start-closed')===trial.ticket; } catch {}
    return closed ? {...trial,starts:trial.starts-1,fault:trial.previousFault} : trial;
  }
  // Count the last start before choosing the next copy. Another window can
  // replace a hanging download while it runs, or republish the active files.
  function settle(s,found) {
    const last=unfinished(found);
    if (!last.starts || last.id===seedId) return;
    const active=identity(found.active)===last.id;
    const pending=last.slot==='pending' || identity(found.pending)===last.id;
    if (last.starts >= (active ? tries.active : pending ? tries.pending : Infinity))
      drop(s,found,last);
  }
  // The newest whole copy with its unfinished starts, or else the installed one.
  async function select(slots=['pending','active'],count=false) {
    const found=await change((s,found)=>{
      if (count) settle(s,found);
      return found;
    },PATIENCE);
    const {id,starts,fault}=unfinished(found);
    const noted=copy=>id===copy.id ? {...copy,starts,fault} : {...copy,starts:0};
    // If the newer record is damaged, try the other slot in this same start.
    const newest=version(found.pending)>version(found.active) ? 'pending' : 'active';
    for (const slot of [newest,newest==='active' ? 'pending' : 'active']) {
      const stored=found[slot];
      if (!slots.includes(slot) || version(stored)<=installed.revision) continue;
      try { return noted({...stored,id:await verify(stored),slot}); }
      catch {
        // Another window may have repaired it while we checked its bytes.
        await change((s,now)=>{ if (same(now[slot],stored)) s.delete(slot); },PATIENCE);
      }
    }
    return noted(local);
  }
  // A start that hangs cannot report itself. Write it down before any of the
  // copy runs, and take the note away once the copy has proved itself.
  let ticket, fallback=false;
  function closing() {
    // pagehide does not wait for an IndexedDB transaction. Match just this attempt.
    try {
      if (ticket) localStorage.setItem('start-closed',ticket);
      if (fallback) localStorage.removeItem('start-unfinished');
    } catch {}
  }
  async function start() {
    // Leave localStorage alone until the database has answered. Before that
    // the page can get a storage that is not connected to the device.
    // A second window never owns recovery, even if the store fails to open or read.
    const [owner,db]=await Promise.all([alone,database]);
    if (!owner) {
      const working=!db || owner===null ? local : await select(['active']).catch(()=>local);
      return {...working,secondary:true};
    }
    if (!db) return local;
    try {
      // A short note from a full store still counts when space has returned. The installed
      // copy is next, and its start counts like any other, so that it can end this state.
      const noted=localStorage.getItem('start-unfinished');
      let record=await select(noted ? [] : ['pending','active'],true);
      if (record.starts) {
        // The last start did not end well. Look for a repaired version before this copy runs again.
        await Promise.race([check(record),sleep(record.starts>1 ? 60000 : 10000)]);
        record=await select();
      }
      try {
        ticket=crypto.randomUUID();
        // Reserve space for the close receipt before trying a download. A full
        // lesson store must not make a normal close look like another crash.
        if (record.slot) {
          const last=localStorage.getItem('start-closed');
          localStorage.setItem('start-closed',last?.length===ticket.length ? last : ' '.repeat(ticket.length));
        }
        await change(s=>s.put({seed:seedId,id:record.id,slot:record.slot,starts:record.starts+1,
          previousFault:record.fault,ticket},'trial'),PATIENCE);
        // The store counts again, so the note has done its work.
        if (noted) localStorage.removeItem('start-unfinished');
        return record;
      } catch { ticket=null; }
      if (noted) return local;
      // Then a new copy waits. One that has worked before still opens, with a smaller note
      // elsewhere. If this start does not end well either, the installed copy is next.
      record=await select(['active']);
      if (record.slot) {
        localStorage.setItem('start-unfinished','1');
        fallback=true;
      }
      return record;
    } catch { return local; }
  }
  function drop(s,found,record) {
    // Refresh can finish while this copy runs. Both slots can now contain
    // the failed files, even with a later revision and a different writeId.
    for (const slot of ['active','pending']) {
      if (identity(found[slot])===record.id) {
        s.delete(slot);
        delete found[slot];
      }
    }
    if (found.trial?.id===record.id) {
      s.delete('trial');
      delete found.trial;
    }
    s.put([...refused(found).filter(id=>id!==record.id),record.id].slice(-20),'rejected');
  }
  // The copy has proved itself. It becomes the active one, also when another
  // window gave up on it meanwhile.
  async function accept(record) {
    if (!await alone) return;
    ticket=null;
    fallback=false;
    // End the count also when there is no room to keep the copy.
    await change((s,{trial})=>{ if (trial?.id===record.id) s.delete('trial'); }).catch(()=>{});
    try { localStorage.removeItem('start-unfinished'); } catch { /* Not available. */ }
    release();
    if (record.slot) await change((s,found)=>{
      if (version(found.active)<record.manifest.revision)
        s.put({manifest:record.manifest,changes:record.changes,seed:seedId,writeId:crypto.randomUUID()},'active');
      if (same(found.pending,record)) s.delete('pending');
      if (refused(found).includes(record.id)) s.put(refused(found).filter(id=>id!==record.id),'rejected');
    });
  }
  // The start failed or ran out of time. Returns whether to open again without asking.
  // After an error the same copy gets one more try. The second error in a row
  // refuses a downloaded copy until its files change. Running out of time only
  // counts as an unfinished start, because a slow device can do that to a good copy.
  async function fail(record,tooSlow) {
    ticket=null;
    fallback=false;
    const counts=await alone;
    release();
    if (!counts || tooSlow) return false;
    try {
      return await change((s,found)=>{
        if (!record.fault) s.put({seed:seedId,id:record.id,slot:record.slot,starts:record.starts+1,fault:1},'trial');
        else if (record.slot) drop(s,found,record);
        return !record.fault || Boolean(record.slot);
      },PATIENCE);
    } catch {
      // No room. This start is noted all the same, so the same copy cannot fail for ever.
      return Boolean(record.slot);
    }
  }
  return {start,closing,bytes,check,accept,fail,select,refresh,local};
})();
