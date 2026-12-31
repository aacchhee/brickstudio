// How the installed app starts and which copy it opens. STUDIO.md has the table.
// Name one to run it alone: node studio/test-starts.cjs rules
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {setTimeout:sleep}=require('node:timers/promises');
const {createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const origin='https://aacchhee.github.io/brickstudio/app-v1/';
const app=process.env.STUDIO_EXTRACTED || path.join(__dirname,'dist/native-editor');
const file=pathToFileURL(path.join(app,'index.html')).href;
const hash=b=>createHash('sha256').update(b).digest('hex');
const seed=JSON.parse(fs.readFileSync(path.join(app,'seed.js'),'utf8').slice('window.studioSeed='.length).replace(/;\s*$/,''));
const base=seed.manifest.revision;
const editor=Buffer.from(seed.data['editor.js'],'base64');
const idOf=manifest=>manifest.library+':'+Object.keys(seed.manifest.files).map(name=>manifest.files[name][0]).join('');

// A stand-in for the published feed. Every other address is unreachable.
function publisher() {
  const feed={manifest:null,parts:new Map(),requests:[],delay:0};
  feed.serve=async route=>{
    const url=route.request().url();
    if (!url.startsWith(origin)) return route.abort();
    const name=url.slice(origin.length);
    feed.requests.push(name);
    const headers={'Access-Control-Allow-Origin':'*'};
    if (name==='manifest.json') {
      if (feed.manifest==='offline') return route.abort();
      if (feed.manifest==='silent') return; // The connection stays open without an answer.
      if (!feed.manifest) return route.fulfill({headers,status:404,body:process.env.STUDIO_OLD_FEED ?
        fs.readFileSync(process.env.STUDIO_OLD_FEED) : 'Not Found'});
      return route.fulfill({headers,json:feed.manifest});
    }
    if (!feed.parts.has(name)) return route.abort();
    if (feed.delay) await sleep(feed.delay);
    return route.fulfill({headers,body:feed.parts.get(name)}).catch(()=>{});
  };
  // Publish an editor that shows its number. The same number has the same bytes.
  feed.publish=(revision,{number=revision,first='',last=''}={})=>{
    const script=Buffer.concat([Buffer.from(first),editor,Buffer.from('\nwindow.revisionTest='+number+';'+last)]);
    feed.parts.set(hash(script)+'.bin',script);
    feed.manifest=structuredClone(seed.manifest);
    feed.manifest.revision+=revision;
    feed.manifest.files['editor.js']=[hash(script),script.length];
    return feed.manifest;
  };
  return feed;
}

// This runs in every page before the app. The address names the faults. Never look for them
// in localStorage: a page on a local file that uses it this early can get a storage that is
// not connected to the browser, and then nothing the page writes is kept.
function prepare() {
  const faults=(new URLSearchParams(location.search).get('fault') || '').split(' ');
  const has=name=>faults.includes(name);
  window.sent=[];
  window.pywebview={api:{request:async raw=>{
    const request=JSON.parse(raw);
    window.sent.push(request);
    return JSON.stringify(request.method==='open' ? window.chosen : {name:request.name});
  }}};
  const wait=window.setTimeout;
  window.setTimeout=(action,ms,...rest)=>{
    // The test says when the time for a start is up.
    if (has('slow') && ms===45000) { window.timeUp=action; return 0; }
    // The quiet seconds after a start take most of the time here. One case waits for them.
    if (ms===5000 && !has('quiet')) ms=50;
    return wait(action,has('fast') ? ms/10 : ms,...rest);
  };
  // The compiler never answers.
  if (has('slow')) window.Worker=class { postMessage() { window.stalled=true; } terminate() {} };
  // Reading this lesson never ends.
  if (has('endless')) {
    const parse=JSON.parse;
    JSON.parse=(...args)=>{
      const value=parse(...args);
      // Hang inside a known part of a workspace. Unknown keys are put aside before reading.
      if (value?.blocks?.endless) {
        delete value.blocks.endless;
        Object.defineProperty(value.blocks,'blocks',{enumerable:true,get() {
          console.log('hanging editor');
          for (;;);
        }});
      }
      return value;
    };
  }
  const {put,get}=IDBObjectStore.prototype;
  const failing=faults.find(name=>name.startsWith('no-room-for-'))?.slice(12);
  if (has('full') || failing) IDBObjectStore.prototype.put=function(value,key) {
    const request=put.call(this,value,key);
    if (!failing || key===failing) this.transaction.abort();
    return request;
  };
  const unreadable=faults.find(name=>name.startsWith('unreadable-'))?.slice(11);
  if (unreadable) {
    // Adding a key twice is an error of the store, like a record that it cannot read.
    const {delete:remove}=IDBObjectStore.prototype;
    let there=true;
    IDBObjectStore.prototype.delete=function(key) {
      if (key===unreadable) there=false;
      return remove.call(this,key);
    };
    IDBObjectStore.prototype.get=function(key) {
      if (key!==unreadable || !there) return get.call(this,key);
      put.call(this,0,'twice');
      return this.add(0,'twice');
    };
  }
  if (has('silent-records')) IDBObjectStore.prototype.get=function() {
    // The transaction stays open, and no answer comes.
    const again=()=>{ get.call(this,'none').onsuccess=again; };
    again();
    return {};
  };
  if (has('silent-store')) IDBFactory.prototype.open=()=>({});
  if (has('no-store')) IDBFactory.prototype.open=()=>{ throw Error('No storage'); };
  if (has('no-room-here')) Storage.prototype.setItem=()=>{ throw Error('No room'); };
  if (has('no-locks')) Object.defineProperty(navigator,'locks',{value:undefined});
  if (has('silent-locks')) navigator.locks.request=()=>new Promise(()=>{});
  if (has('failed-locks')) navigator.locks.request=async()=>{ throw Error('Unavailable'); };
  if (has('late-locks')) {
    const request=navigator.locks.request.bind(navigator.locks);
    navigator.locks.request=(...args)=>new Promise(resolve=>{
      window.grant=()=>{
        const released=request(...args);
        resolve(released);
        return released;
      };
    });
  }
  // Look at the records themselves and change them, as another window can.
  window.store=action=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('brick-studio-runtime',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('bundles');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const tx=open.result.transaction('bundles','readwrite'), found={};
      const keys=['pending','active','trial','rejected','skipped'], bundles=tx.objectStore('bundles');
      for (const key of keys) get.call(bundles,key).onsuccess=({target})=>{ found[key]=target.result; };
      get.call(bundles,'last').onsuccess=()=>action?.((value,key)=>put.call(bundles,value,key),found,bundles);
      tx.oncomplete=()=>{ open.result.close(); resolve(found); };
      tx.onabort=()=>reject(tx.error);
    };
  });
}
// What the store holds, without the entries that are empty. Versions count from the installed one.
const records=page=>page.evaluate(async base=>{
  const {pending,active,trial,rejected,skipped}=await store();
  const all={pending:pending && pending.manifest.revision-base,active:active && active.manifest.revision-base,
    starts:trial?.starts,fault:trial?.fault,rejected:[].concat(rejected||[]).length,skipped:skipped && skipped.revision-base};
  return Object.fromEntries(Object.entries(all).filter(([,value])=>value));
},base);

// A page with the choice of a copy and without the editor. It starts nothing by itself.
function light(folder,manifest=seed.manifest) {
  const target=path.join(folder,hash(JSON.stringify(manifest)).slice(0,8)+'.html');
  fs.writeFileSync(target,'<!doctype html><script>window.studioSeed='+JSON.stringify({manifest,data:{}})+
    '</script><script src="'+pathToFileURL(path.join(app,'updates.js')).href+'"></script>');
  return pathToFileURL(target).href;
}
const at=(url,fault)=>fault ? url+'?fault='+fault : url;

// Name the case that fails or has no end.
const within=(name,run)=>Promise.race([run(),sleep(240000,null,{ref:false}).then(()=>{ throw Error('No end'); })])
  .catch(error=>{ error.message=name+': '+error.message; throw error; });

// Each case is a row of the table or a line below it.
async function checkRules(browser) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-rules-'));
  const rules=light(folder);
  const feed=publisher();
  let context, page;
  async function fresh() {
    await context?.close();
    context=await browser.newContext();
    await context.route(/^https?:/,feed.serve);
    await context.addInitScript(prepare);
    page=await context.newPage();
    feed.manifest='offline';
    feed.delay=0;
    await page.goto(rules);
  }
  // Begin a start. Loading the page once more ends it, like closing the app.
  async function begin(fault,tab=page,url=rules) {
    await tab.goto(at(url,fault));
    return tab.evaluate(async base=>{
      const began=performance.now(), copy=window.copy=await studioUpdates.start();
      window.took=performance.now()-began;
      return [copy.slot || 'installed',copy.manifest.revision-base,copy.starts || 0];
    },base);
  }
  const installed=(starts=0)=>['installed',0,starts];
  const fetched=async()=>{
    feed.requests=[];
    await page.evaluate(()=>studioUpdates.refresh(studioUpdates.local).catch(()=>{}));
    return feed.requests.length;
  };
  // Keep a new copy for the next start.
  async function offer(revision,options) {
    feed.publish(revision,options);
    await fetched();
    feed.manifest='offline';
  }
  const accept=(tab=page)=>tab.evaluate(()=>studioUpdates.accept(copy).then(()=>true,()=>false));
  const fail=(tooSlow,tab=page)=>tab.evaluate(tooSlow=>studioUpdates.fail(copy,tooSlow),tooSlow);
  async function proved(revision,options) {
    await offer(revision,options);
    assert.deepEqual(await begin(),['pending',revision,0]);
    assert.equal(await accept(),true);
    assert.deepEqual(await records(page),{active:revision});
  }
  const cases={
    async 'a new copy gets two starts, then needs different files'() {
      await offer(2);
      assert.deepEqual(await begin(),['pending',2,0]);
      assert.deepEqual(await begin(),['pending',2,1]);
      assert.deepEqual(await records(page),{pending:2,starts:2});
      assert.deepEqual(await begin(),installed());
      assert.deepEqual(await records(page),{starts:1,rejected:1});
      feed.publish(2);
      assert.equal(await fetched(),1);
      feed.publish(3,{number:2});
      assert.equal(await fetched(),1);
      feed.publish(3);
      assert.equal(await fetched(),2);
      assert.deepEqual(await records(page),{pending:3,starts:1,rejected:1});
      assert.deepEqual(await begin(),['pending',3,0]);
      assert.equal(await accept(),true);
      assert.deepEqual(await records(page),{active:3,rejected:1});
    },
    async 'a copy that worked before gets five starts'() {
      await proved(2);
      for (const starts of [0,1,2,3,4]) assert.deepEqual(await begin(),['active',2,starts]);
      assert.deepEqual(await begin(),installed());
      assert.deepEqual(await records(page),{starts:1,rejected:1});
    },
    async 'a good start ends the count'() {
      await proved(2);
      for (const starts of [0,1,2,3]) assert.deepEqual(await begin(),['active',2,starts]);
      assert.equal(await accept(),true);
      for (const starts of [0,1,2,3,4]) assert.deepEqual(await begin(),['active',2,starts]);
      assert.deepEqual((await records(page)).active,2);
    },
    async 'the copy that worked before follows a new one that did not'() {
      await proved(2);
      await offer(3);
      await begin();
      assert.deepEqual(await begin(),['pending',3,1]);
      assert.deepEqual(await begin(),['active',2,0]);
      assert.deepEqual(await records(page),{active:2,starts:1,rejected:1});
    },
    async 'after a start without room the installed copy counts and then gives way'() {
      await proved(2);
      await page.evaluate(()=>localStorage.setItem('start-unfinished','1'));
      assert.deepEqual(await begin(),installed());
      assert.deepEqual(await records(page),{active:2,starts:1});
      assert.equal(await page.evaluate(()=>localStorage.getItem('start-unfinished')),null);
      assert.equal(await fail(),true);
      assert.deepEqual(await begin(),['active',2,0]);
      // Without room for the count either, the installed copy still opens.
      await page.evaluate(()=>localStorage.setItem('start-unfinished','1'));
      assert.deepEqual(await begin('full'),installed());
      assert.equal(await accept(),true);
      assert.equal(await page.evaluate(()=>localStorage.getItem('start-unfinished')),null);
    },
    async 'the installed copy is never dropped'() {
      for (let starts=0;starts<12;starts++) assert.deepEqual(await begin(),installed(starts));
    },
    async 'after an unfinished start a repaired version comes first'() {
      for (const make of [offer,proved]) {
        await fresh();
        await make(2);
        await begin();
        feed.publish(4);
        assert.deepEqual(await begin(),['pending',4,0]);
      }
      // Also when the installed copy could not start.
      await fresh();
      await begin();
      feed.publish(4);
      assert.deepEqual(await begin(),['pending',4,0]);
      // A first unfinished start waits 10 seconds for it, a second one longer. Here all is ten times faster.
      await fresh();
      await proved(2);
      await begin();
      feed.publish(4);
      feed.delay=2500;
      assert.deepEqual(await begin('fast'),['active',2,1]);
      assert.deepEqual(await begin('fast'),['pending',4,0]);
      // Without an answer the copy opens in the end.
      await fresh();
      await proved(2);
      await begin();
      await begin();
      feed.manifest='silent';
      assert.deepEqual(await begin('fast'),['active',2,2]);
    },
    async 'an error is tried once more and then refused until the files change'() {
      await offer(2);
      await begin();
      assert.equal(await fail(),true);
      assert.deepEqual(await records(page),{pending:2,starts:1,fault:1});
      assert.deepEqual(await begin(),['pending',2,1]);
      assert.equal(await fail(),true);
      assert.deepEqual(await records(page),{rejected:1});
      assert.deepEqual(await begin(),installed());
      feed.publish(3,{number:2});
      assert.equal(await fetched(),1);
      feed.publish(4);
      assert.equal(await fetched(),2);
      assert.deepEqual(await begin(),['pending',4,0]);
    },
    async 'publishing the same files during a failed start cannot bring them back'() {
      for (const make of [offer,proved]) {
        await fresh();
        await make(2);
        await begin();
        assert.equal(await fail(),true);
        await begin();
        await offer(3,{number:2});
        assert.equal(await fail(),true);
        assert.deepEqual(await records(page),{rejected:1});
        assert.deepEqual(await begin(),installed());
        await offer(4);
        assert.deepEqual(await begin(),['pending',4,0]);
      }
    },
    async 'count failures by files even when the feed changes during a start'() {
      await offer(2);
      await begin();
      await fail(true);
      await begin();
      await offer(3);
      await fail(true);
      assert.deepEqual(await begin(),['pending',3,0]);
      await accept();
      await offer(4,{number:2});
      assert.deepEqual(await records(page),{active:3,rejected:1});
      await begin();
      await fail(true);
      feed.publish(5,{number:3});
      for (const starts of [1,2,3,4]) {
        assert.deepEqual(await begin(),['pending',5,starts]);
        await fail(true);
      }
      assert.deepEqual(await begin(),installed());
      assert.deepEqual(await records(page),{starts:1,rejected:2});
    },
    async 'a clean close between two errors spends no try and erases no error'() {
      await proved(2);
      await begin();
      await fail();
      await begin();
      await page.evaluate(()=>studioUpdates.closing());
      assert.deepEqual(await begin(),['active',2,1]);
      await fail();
      assert.deepEqual(await records(page),{rejected:1});
    },
    async 'one error does not count for ever'() {
      await proved(2);
      await begin();
      assert.equal(await fail(),true);
      assert.deepEqual(await begin(),['active',2,1]);
      assert.equal(await accept(),true);
      await begin();
      assert.equal(await fail(),true);
      assert.deepEqual(await records(page),{active:2,starts:1,fault:1});
      // The second in a row refuses this copy too.
      await begin();
      assert.equal(await fail(),true);
      assert.deepEqual(await records(page),{rejected:1});
      // With nothing else left there is a message.
      await begin();
      assert.equal(await fail(),true);
      await begin();
      assert.equal(await fail(),false);
    },
    async 'the list of refused copies stays short'() {
      await page.evaluate(()=>store(put=>put(Array.from({length:20},(_,i)=>'old '+i),'rejected')));
      await offer(2);
      for (let i=0;i<2;i++) { await begin(); await fail(); }
      const {rejected}=await page.evaluate(()=>store());
      assert.equal(rejected.length,20);
      assert.equal(rejected.at(-1),idOf(feed.publish(2)));
    },
    async 'closing with a full lesson store cannot reject a download'() {
      await offer(2);
      for (let n=0;n<3;n++) {
        assert.deepEqual(await begin('no-room-here'),installed());
        await page.evaluate(()=>studioUpdates.closing());
      }
      assert.deepEqual(await records(page),{pending:2});
      assert.deepEqual(await begin(),['pending',2,0]);
      await accept();
      for (let n=0;n<2;n++) {
        assert.deepEqual(await begin('full'),['active',2,0]);
        await page.evaluate(()=>studioUpdates.closing());
      }
    },
    async 'the short note survives a change in available space'() {
      await proved(2);
      assert.deepEqual(await begin('full'),['active',2,0]);
      assert.deepEqual(await begin(),installed());
      await accept();
      assert.deepEqual(await begin(),['active',2,0]);
    },
    async 'a damaged active record cannot hide a whole download'() {
      await proved(2);
      await offer(3);
      await page.evaluate(()=>store((put,{active})=>{
        active.manifest.revision+=2;
        active.changes={};
        put(active,'active');
      }));
      assert.deepEqual(await begin(),['pending',3,0]);
    },
    async 'a slow start is only an unfinished start'() {
      await offer(2);
      await begin();
      assert.equal(await fail(true),false);
      assert.deepEqual(await records(page),{pending:2,starts:1});
      assert.deepEqual(await begin(),['pending',2,1]);
    },
    async 'without room for a note a new copy waits and a proved one runs'() {
      await offer(2);
      assert.deepEqual(await begin('full'),installed());
      assert.deepEqual(await records(page),{pending:2});
      assert.deepEqual(await begin(),['pending',2,0]);
      assert.equal(await accept(),true);
      await offer(3);
      // It may hang, fail or be slow. Then the installed copy opens, until one start ends well.
      const end={hangs:()=>{},fails:async()=>assert.equal(await fail(),true),slow:async()=>assert.equal(await fail(true),false)};
      for (const [name,happens] of Object.entries(end)) {
        assert.deepEqual(await begin('full'),['active',2,0],name);
        await happens();
        for (let i=0;i<2;i++) assert.deepEqual(await begin('full'),installed(),name);
        await accept();
      }
      assert.deepEqual(await begin('full'),['active',2,0]);
      assert.equal(await accept(),true);
      assert.deepEqual(await begin('full'),['active',2,0]);
      // With no room anywhere the installed copy opens.
      assert.deepEqual(await begin('full no-room-here'),installed());
      assert.deepEqual(await records(page),{pending:3,active:2});
      // Without room for the refusal the installed copy opens. Try the removal again next time.
      await page.evaluate(id=>store(put=>put({seed:studioUpdates.local.id,id,starts:2},'trial')),idOf(feed.publish(3)));
      feed.manifest='offline';
      await page.evaluate(()=>localStorage.clear());
      assert.deepEqual(await begin('full'),installed());
      assert.deepEqual(await records(page),{active:2,pending:3,starts:2});
      assert.deepEqual(await begin(),['active',2,0]);
      assert.deepEqual(await records(page),{active:2,starts:1,rejected:1});
      await fresh();
      await proved(2);
      await offer(3);
      // A copy that proved itself is not counted, even if there is no room to keep it as such.
      assert.deepEqual(await begin('no-room-for-active'),['pending',3,0]);
      assert.equal(await accept(),false);
      assert.deepEqual(await records(page),{pending:3,active:2});
    },
    async 'the installed copy opens without a store, and soon when it does not answer'() {
      await proved(2);
      assert.deepEqual(await begin('no-store'),installed());
      for (const fault of ['silent-store','silent-records']) {
        assert.deepEqual(await begin(fault),installed());
        const took=await page.evaluate(()=>took);
        assert.ok(took>4000 && took<15000,fault+' took '+took);
      }
      // The check ends as well, here ten times faster.
      await begin('silent-records fast');
      await page.evaluate(()=>studioUpdates.check(copy));
      assert.deepEqual(await begin(),['active',2,0]);
    },
    async 'a record that cannot be read is removed and hides no other'() {
      for (const key of ['pending','active','trial','rejected','skipped']) {
        await fresh();
        await proved(2);
        await offer(3);
        await page.evaluate(()=>store(put=>{
          put(['another'],'rejected');
          put({seed:studioUpdates.local.id,revision:1},'skipped');
          put({seed:studioUpdates.local.id,id:'another',starts:1},'trial');
        }));
        const expected=key==='pending' ? ['active',2,0] : ['pending',3,0];
        assert.deepEqual(await begin('unreadable-'+key),expected);
        const left=await page.evaluate(()=>store());
        if (key!=='trial') assert.equal(left[key],undefined);
        for (const other of ['pending','active','rejected','skipped']) if (other!==key) assert.ok(left[other],other);
        await page.goto(rules);
        feed.publish(5);
        assert.equal(await fetched(),2);
        assert.deepEqual(await begin(),['pending',5,0]);
      }
    },
    async 'a damaged record is removed and later versions get in'() {
      const good=feed.publish(1), id=await page.evaluate(()=>studioUpdates.local.id);
      let revision=10;
      const later={...good,revision:base+9};
      const damaged=[null,5,'text',{},{seed:id},{seed:id,manifest:{}},{seed:id,manifest:{revision:base+9}},
        {seed:id,manifest:later},{seed:id,manifest:later,changes:{}},
        {seed:id,manifest:later,changes:{'editor.js':new Uint8Array(good.files['editor.js'][1])}},
        {seed:id,manifest:{...later,bridge:9},changes:{}},{seed:id,manifest:{...later,files:{}},changes:{}}];
      const notes=[null,5,'text',{},[null],{seed:id},{seed:id,id,starts:'3'},{seed:id,revision:'9'},{seed:id,revision:null}];
      for (const [keys,values] of [[['pending','active'],damaged],[['trial','rejected','skipped'],notes]])
        for (const key of keys) for (const value of values) {
          await page.evaluate(([key,value])=>store((put,found,bundles)=>{ bundles.clear(); put(value,key); }),[key,value]);
          const what=key+' '+JSON.stringify(value)?.slice(0,60);
          // The lock stays with this page, so it can start over and over.
          const start=()=>page.evaluate(async base=>{
            const copy=await studioUpdates.start();
            return [copy.slot || 'installed',copy.manifest.revision-base,copy.starts || 0];
          },base);
          assert.deepEqual((await start()).slice(0,2),['installed',0],what);
          feed.publish(++revision);
          assert.equal(await fetched(),2,what);
          assert.deepEqual(await start(),['pending',revision,0],what);
        }
      // One changed byte is enough.
      await fresh();
      await proved(2);
      await page.evaluate(()=>store((put,{active})=>{ active.changes['editor.js'][0]^=1; put(active,'active'); }));
      assert.deepEqual(await begin(),installed());
      feed.publish(2);
      assert.equal(await fetched(),2);
      assert.deepEqual(await begin(),['pending',2,0]);
    },
    async 'only a later publication gets in, and once'() {
      await proved(4);
      for (const [revision,number] of [[4,4],[4,9],[3,9]]) {
        feed.publish(revision,{number});
        assert.equal(await fetched(),1);
      }
      // The same files advance the version without another download from this copy.
      feed.publish(5,{number:4});
      feed.requests=[];
      await page.evaluate(async()=>studioUpdates.refresh(await studioUpdates.select()));
      assert.deepEqual(feed.requests,['manifest.json']);
      assert.deepEqual(await records(page),{pending:5,active:4});
      // A new copy that waits for its first start is not fetched again. A later one replaces it.
      feed.publish(6);
      assert.equal(await fetched(),2);
      assert.equal(await fetched(),1);
      feed.publish(7);
      assert.equal(await fetched(),2);
      assert.deepEqual(await records(page),{pending:7,active:4});
      // One check for each start, however often it is asked for.
      feed.requests=[];
      await page.evaluate(()=>Promise.all([1,2,3].map(()=>studioUpdates.check(studioUpdates.local))));
      assert.equal(feed.requests.length,1);
    },
    async 'records of an earlier app'() {
      // It kept one refused copy as text and counted slow starts of their own.
      const old=idOf(feed.publish(6));
      await offer(2);
      await page.evaluate(([old,id])=>store(put=>{
        put(old,'rejected');
        put({seed:studioUpdates.local.id,id,starts:1,slow:1},'trial');
      }),[old,idOf(feed.publish(2))]);
      feed.manifest='offline';
      assert.deepEqual(await begin(),['pending',2,1]);
      feed.publish(6);
      assert.equal(await fetched(),1);
      // A copy refused here joins the one in the older record.
      await page.evaluate(()=>store((put,found,bundles)=>bundles.delete('trial')));
      feed.manifest='offline';
      for (let i=0;i<2;i++) { await begin(); assert.equal(await fail(),true); }
      assert.deepEqual(await records(page),{rejected:2});
      for (const [revision,number] of [[7,6],[8,2]]) {
        feed.publish(revision,{number});
        assert.equal(await fetched(),1);
      }
    },
    async 'a new installed app does not use what an earlier one stored'() {
      const manifest=structuredClone(seed.manifest);
      manifest.files['style.css'][0]='0'.repeat(64);
      const upgraded=light(folder,manifest);
      await proved(2);
      await offer(3);
      await page.evaluate(()=>store(put=>put({seed:studioUpdates.local.id,revision:9e9},'skipped')));
      assert.deepEqual(await begin('',page,upgraded),installed());
      // Nor do their versions keep one of the new app out.
      feed.publish(1);
      feed.manifest.files['style.css'][0]='0'.repeat(64);
      assert.equal(await fetched(),2);
      assert.deepEqual(await begin('',page,upgraded),['pending',1,0]);
      // A note of the other app says nothing about a copy with the same files.
      await fresh();
      await proved(2);
      await page.evaluate(id=>store(put=>put({seed:'another',id,starts:9},'trial')),idOf(feed.publish(2)));
      feed.manifest='offline';
      assert.deepEqual(await begin(),['active',2,0]);
    },
    async 'two windows do not count together'() {
      await offer(3);
      assert.deepEqual(await begin(),['pending',3,0]);
      const other=await context.newPage();
      // While the first window tries a new copy, others open one that worked before.
      for (const fault of ['no-store','silent-records fast','']) {
        assert.deepEqual(await begin(fault,other),installed());
        assert.equal(await other.evaluate(()=>copy.secondary),true);
      }
      assert.equal(await fail(false,other),false);
      assert.equal(await fail(true,other),false);
      assert.deepEqual(await records(page),{pending:3,starts:1});
      await page.goto('about:blank');
      assert.deepEqual(await begin('',other),['pending',3,1]);
      assert.equal(await accept(other),true);
      // The first window counts until its copy has proved itself.
      assert.deepEqual(await begin(),['active',3,0]);
      for (let i=0;i<6;i++) assert.deepEqual(await begin('',other),['active',3,1]);
      assert.equal(await accept(other),true);
      assert.deepEqual(await records(page),{active:3,starts:1});
      assert.equal(await accept(),true);
      assert.deepEqual(await begin('',other),['active',3,0]);
      assert.deepEqual(await records(page),{active:3,starts:1});
      await other.close();
      await fresh();
      await offer(3);
      for (const fault of ['failed-locks','silent-locks fast','late-locks fast']) {
        assert.deepEqual(await begin(fault),installed());
        assert.equal(await page.evaluate(()=>copy.secondary),true);
        await accept();
        assert.deepEqual(await records(page),{pending:3});
      }
      // A delayed grant must not hold the lock after startup has finished.
      assert.deepEqual(await page.evaluate(async()=>{
        await grant();
        return (await navigator.locks.query()).held.map(lock=>lock.name);
      }),[]);
      // Without the API every window counts.
      await begin('no-locks');
      assert.deepEqual(await begin('no-locks'),['pending',3,1]);
      assert.deepEqual(await begin('no-locks'),installed());
    },
    async 'a late window changes nothing that is newer'() {
      await offer(4);
      await begin();
      const id=idOf(feed.publish(4));
      // Another window gave up on the copy meanwhile. It works, so it comes back.
      await page.evaluate(id=>store((put,found,bundles)=>{ bundles.delete('pending'); put(['other',id],'rejected'); }),id);
      assert.equal(await accept(),true);
      assert.deepEqual(await records(page),{active:4,rejected:1});
      // An older copy replaces neither the active nor the waiting one.
      await offer(6);
      await page.evaluate(()=>studioUpdates.accept({...copy,manifest:{...copy.manifest,revision:copy.manifest.revision-1}}));
      assert.deepEqual(await records(page),{pending:6,active:4,rejected:1});
      // A copy that failed twice is dropped, and not the later one in its place.
      await begin();
      await offer(7);
      await page.evaluate(()=>studioUpdates.fail({...copy,fault:1}));
      assert.deepEqual(await records(page),{pending:7,active:4,rejected:2});
      // Another window may have stored a later copy while this one was still fetching.
      feed.publish(8);
      await page.evaluate(async()=>{
        const late=studioUpdates.refresh(studioUpdates.local), fetch=window.fetch;
        window.fetch=async(...args)=>{
          if (args[0].endsWith('.bin')) await store((put,{pending})=>{ pending.manifest.revision+=5; put(pending,'pending'); });
          return fetch(...args);
        };
        await late;
        window.fetch=fetch;
        await store((put,{pending})=>{ pending.manifest.revision-=5; put(pending,'pending'); });
      });
      assert.deepEqual((await records(page)).pending,7);
      // Nor is a record that another window repaired while this one checked it.
      await page.evaluate(()=>store((put,{pending})=>{ pending.changes['editor.js'][0]^=1; put(pending,'pending'); }));
      await page.goto(rules);
      await page.evaluate(async()=>{
        const digest=crypto.subtle.digest.bind(crypto.subtle);
        let repaired;
        crypto.subtle.digest=async(...args)=>{
          await (repaired ||= store((put,{pending})=>{
            pending.changes['editor.js'][0]^=1;
            put({...pending,writeId:'repaired'},'pending');
          }));
          return digest(...args);
        };
        await studioUpdates.select();
      });
      assert.deepEqual((await records(page)).pending,7);
    }
  };
  try {
    for (const [name,run] of Object.entries(cases)) {
      await fresh();
      await within(name,run);
    }
    console.log(Object.keys(cases).length+' rules for new, proved and installed copies passed.');
  } finally {
    await context?.close();
    fs.rmSync(folder,{recursive:true,force:true});
  }
}
// The whole app in one profile on disk. A start that hangs cannot report itself,
// so end the browser as a person ends a silent app, and start it again.
async function checkStarts(only=[]) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-starts-'));
  const rules=light(folder), feed=publisher();
  const lesson='robot.wait(7)', hanging={first:'console.log("hanging editor");while(true){}\n'};
  // Hang some time after the editor is ready.
  const late=ms=>({last:'(function look() { if (!document.documentElement.dataset.engine) setTimeout(look,20);'+
    'else setTimeout(()=>{ console.log("hanging editor"); for (;;); },'+ms+'); })();'});
  let context, page;
  async function open() {
    context=await chromium.launchPersistentContext(path.join(folder,'profile'),{channel:'chromium'});
    await context.route(/^https?:/,feed.serve);
    await context.addInitScript(prepare);
    page=context.pages()[0] || await context.newPage();
  }
  async function restart() {
    await context.close();
    await open();
  }
  const ready=(tab=page)=>tab.waitForFunction(()=>document.documentElement.dataset.engine==='wasm',null,{timeout:90000});
  // Which editor runs, and the program kept on the device.
  async function launch(fault,tab=page,url=file) {
    await tab.goto(at(url,fault));
    await ready(tab);
    await tab.evaluate(()=>window.studioRefresh);
    return tab.evaluate(()=>[window.revisionTest||0,$('code').value]);
  }
  // Look from another page, so that looking does not count as a start.
  async function kept() {
    await page.goto(rules);
    return records(page);
  }
  // Let a running app keep a newer publication for its next start.
  async function offer(revision,options) {
    await page.goto(rules);
    feed.publish(revision,options);
    await page.evaluate(()=>studioUpdates.refresh(studioUpdates.local));
    feed.manifest='offline';
  }
  // Make a copy active without running it.
  async function proved(revision,options) {
    await offer(revision,options);
    await page.evaluate(async()=>studioUpdates.accept(await studioUpdates.select()));
  }
  // An installed copy with a change in one of its files.
  function alter(name,part,from,to) {
    const target=path.join(folder,name), data={...seed.data}, manifest=structuredClone(seed.manifest);
    const text=Buffer.from(data[part],'base64').toString(), changed=Buffer.from(text.replace(from,to));
    assert.notEqual(changed.toString(),text);
    data[part]=changed.toString('base64');
    manifest.files[part]=[hash(changed),changed.length];
    fs.mkdirSync(target);
    for (const file of ['index.html','shell.js','updates.js','engine.js']) fs.copyFileSync(path.join(app,file),path.join(target,file));
    fs.writeFileSync(path.join(target,'seed.js'),'window.studioSeed='+JSON.stringify({manifest,data})+';');
    return pathToFileURL(path.join(target,'index.html')).href;
  }
  async function hang(fault,url=file) {
    const about=page.waitForEvent('console',{predicate:message=>message.text()==='hanging editor',timeout:90000});
    await page.goto(at(url,fault),{waitUntil:'commit'});
    await about;
    const answer=page.evaluate(()=>'answered').catch(()=>'closed');
    assert.equal(await Promise.race([answer,sleep(500,'silent',{ref:false})]),'silent');
    await restart();
  }
  // A slow page has reached the compiler, which never answers. The test ends its time.
  async function runOutOfTime(tab=page) {
    await tab.waitForFunction(()=>!window.over && window.stalled && window.timeUp,null,{timeout:60000});
    await tab.evaluate(()=>{ window.over=true; window.timeUp(); });
  }
  const message=(tab=page)=>tab.waitForSelector('p[role=alert]');
  async function slowStart(tab=page) {
    await tab.goto(at(file,'slow'));
    await runOutOfTime(tab);
    await message(tab);
  }
  const cases={
    async 'a failed start says so in the chosen language and offers another'() {
      for (const [language,sentence,again] of [
        ['nb','Brick Studio startet ikke denne gangen.','Prøv igjen'],
        ['de','Brick Studio ist dieses Mal nicht gestartet.','Noch einmal versuchen'],
        ['ru','В этот раз Brick Studio не запустилась.','Попробовать ещё раз'],
        ['en','Brick Studio did not start this time.','Try again']
      ]) {
        await page.evaluate(language=>localStorage.setItem('lesson-language',language),language);
        await slowStart();
        assert.deepEqual(await page.locator('body > *').allTextContents(),[sentence,again]);
      }
      // The button opens the same address again, here without the fault.
      await page.evaluate(()=>history.replaceState(null,'',location.pathname));
      await page.click('button');
      await ready();
      assert.equal(await page.evaluate(()=>$('code').value),lesson);
    },
    async 'an update that hangs is tried twice and then left out'() {
      await offer(2,hanging);
      await hang();
      assert.deepEqual(await kept(),{pending:2,starts:1});
      await hang();
      assert.deepEqual(await kept(),{pending:2,starts:2});
      feed.publish(2,hanging);
      for (let i=0;i<2;i++) {
        feed.requests=[];
        assert.deepEqual(await launch(),[0,lesson]);
        assert.deepEqual(feed.requests,['manifest.json']);
        assert.deepEqual(await records(page),{rejected:1});
      }
    },
    async 'a corrected version gets in at the start after one that hung'() {
      for (const make of [offer,proved]) {
        await clear();
        await make(2,hanging);
        await hang();
        feed.publish(4);
        assert.deepEqual(await launch(),[4,lesson]);
        assert.deepEqual(await records(page),{active:4});
        feed.manifest='offline';
      }
    },
    async 'repeated clean closes during startup cost no tries'() {
      await offer(2);
      for (let i=0;i<4;i++) {
        await page.goto(at(file,'slow'));
        await page.waitForFunction(()=>window.stalled);
        assert.deepEqual(await kept(),{pending:2,starts:1});
      }
      assert.deepEqual(await launch(),[2,lesson]);
      assert.deepEqual(await records(page),{active:2});
    },
    async 'four abrupt exits do not lose a copy that worked before'() {
      await proved(4);
      for (const starts of [1,2,3,4]) {
        await page.goto(at(file,'slow'));
        await page.waitForFunction(()=>window.stalled);
        assert.deepEqual(await records(page),{active:4,starts});
        // Model the missing pagehide of a crash without relying on a DevTools crash event.
        await page.evaluate(()=>window.removeEventListener('pagehide',studioUpdates.closing));
        await restart();
      }
      assert.deepEqual(await launch(),[4,lesson]);
      assert.deepEqual(await records(page),{active:4});
    },
    async 'a copy that worked before is dropped after five starts that hang'() {
      await proved(6,hanging);
      for (let count=0;count<5;count++) await hang();
      assert.deepEqual(await kept(),{active:6,starts:5});
      assert.deepEqual(await launch(),[0,lesson]);
      assert.deepEqual(await records(page),{rejected:1});
    },
    async 'a copy that hangs soon after it is ready has not proved itself'() {
      // Here the quiet seconds have their real length.
      await offer(4);
      await page.goto(at(file,'quiet'));
      await ready();
      assert.deepEqual(await records(page),{pending:4,starts:1});
      await page.evaluate(()=>window.studioRefresh);
      assert.deepEqual(await records(page),{active:4});
      await offer(5,late(3000));
      await hang('quiet');
      assert.deepEqual(await kept(),{pending:5,active:4,starts:1});
      // It is on trial for longer while its check for updates has not ended.
      await offer(6,late(1500));
      feed.manifest='silent';
      await hang();
      assert.deepEqual(await kept(),{pending:6,active:4,starts:1});
      feed.publish(7);
      assert.deepEqual(await launch(),[7,lesson]);
    },
    async 'an update that fails is tried twice without asking and then refused'() {
      await proved(2);
      await offer(3,{first:'console.log("failing editor");throw Error("broken");\n'});
      let failed=0;
      page.on('console',entry=>{ if (entry.text()==='failing editor') failed++; });
      assert.deepEqual(await launch(),[2,lesson]);
      assert.equal(failed,2);
      assert.deepEqual(await records(page),{active:2,rejected:1});
    },
    async 'slow starts count, also after the button'() {
      await proved(2);
      await offer(3);
      // The check for updates does not wait for the editor.
      feed.publish(3);
      feed.requests=[];
      await slowStart();
      assert.deepEqual(feed.requests,['manifest.json']);
      feed.manifest='offline';
      assert.deepEqual(await kept(),{pending:3,active:2,starts:1});
      assert.deepEqual(await launch(),[3,lesson]);
      assert.deepEqual(await records(page),{active:3});
      await offer(4);
      await slowStart();
      await page.click('button');
      await runOutOfTime();
      await message();
      assert.deepEqual(await records(page),{pending:4,active:3,starts:2});
      assert.deepEqual(await launch(),[3,lesson]);
      assert.deepEqual(await records(page),{active:3,rejected:1});
    },
    async 'a second window cannot put a lesson aside for a start still in progress'() {
      await page.evaluate(()=>store(put=>{
        const id=studioUpdates.local.id;
        put({seed:id,id,starts:4},'trial');
      }));
      await page.goto(at(file,'slow'));
      await page.waitForFunction(()=>window.stalled);
      assert.deepEqual(await records(page),{starts:5});
      const other=await context.newPage();
      try {
        assert.deepEqual(await launch('',other),[0,lesson]);
        assert.equal(await other.evaluate(()=>localStorage.getItem('lesson-aside-1')),null);
        assert.deepEqual(await records(other),{starts:5});
      } finally { await other.close(); }
    },
    async 'one slow start in each of two windows is not two in a row'() {
      await proved(2);
      await offer(3);
      const other=await context.newPage();
      await Promise.all([page,other].map(tab=>tab.goto(at(file,'slow'))));
      for (const tab of [page,other]) { await runOutOfTime(tab); await message(tab); }
      assert.deepEqual(await records(page),{pending:3,active:2,starts:1});
      // Two good starts at once keep the update. One window opens the copy that worked before.
      const numbers=(await Promise.all([page,other].map(tab=>launch('',tab)))).map(([number])=>number);
      assert.deepEqual(numbers.sort(),[2,3]);
      assert.deepEqual(await records(page),{active:3});
      await other.close();
    },
    async 'the app opens without room and without a store'() {
      await proved(2);
      await offer(3);
      assert.deepEqual(await launch('full'),[2,lesson]);
      feed.requests=[];
      assert.deepEqual(await launch('no-store'),[0,lesson]);
      assert.deepEqual(feed.requests,['manifest.json']);
      assert.deepEqual(await launch('silent-store'),[0,lesson]);
      await page.goto(at(file,'silent-records'));
      await ready();
      assert.equal(await page.evaluate(()=>$('code').value),lesson);
      assert.deepEqual(await records(page),{pending:3,active:2});
      assert.deepEqual(await launch(),[3,lesson]);
    },
    async 'the app opens when the browser has lost the data of a record'() {
      // The browser keeps large records in files of their own.
      const large=()=>({last:'/*'+require('node:crypto').randomBytes(100000).toString('hex')+'*/'});
      const files=()=>fs.readdirSync(path.join(folder,'profile'),{recursive:true})
        .filter(name=>/\.blob[\\/].*[0-9a-f]+$/.test(name)).map(name=>path.join(folder,'profile',name))
        .filter(name=>fs.statSync(name).isFile());
      await proved(2,large());
      const before=files();
      await offer(3,large());
      await context.close();
      const lost=files().filter(name=>!before.includes(name));
      assert.ok(lost.length,'The record has no file of its own');
      for (const name of lost) fs.rmSync(name);
      await open();
      assert.deepEqual(await launch(),[2,lesson]);
      assert.deepEqual(await records(page),{active:2});
      feed.publish(4);
      assert.deepEqual(await launch(),[2,lesson]);
      assert.deepEqual(await launch(),[4,lesson]);
    },
    async 'a lesson that hangs the installed copy is put aside'() {
      const text=JSON.stringify({python:false,code:'',blocks:{endless:true}});
      await page.evaluate(text=>localStorage.setItem('lesson-v1',text),text);
      for (let count=0;count<5;count++) await hang('endless');
      // The editor tries once whether it can read the lesson now.
      await hang('endless');
      await launch('endless');
      assert.equal(await page.evaluate(()=>localStorage.getItem('lesson-aside-1')),text);
      assert.match(await page.textContent('#kept'),/can’t open my_lesson\.py/);
    },
    async 'a lesson that hangs is put aside also after the same files were published again'() {
      const text=JSON.stringify({python:false,code:'',blocks:{endless:true}});
      feed.manifest={...structuredClone(seed.manifest),revision:base+3};
      await page.evaluate(()=>studioUpdates.refresh(studioUpdates.local));
      feed.manifest='offline';
      await page.evaluate(async text=>{
        const copy=await studioUpdates.select();
        await studioUpdates.accept(copy);
        const id=studioUpdates.local.id;
        await store(put=>put({seed:id,id,slot:'active',starts:5},'trial'));
        localStorage.setItem('lesson-v1',text);
      },text);
      assert.deepEqual(await records(page),{active:3,starts:5});
      // The editor tries once whether it can read the lesson now.
      await hang('endless');
      await launch('endless');
      assert.equal(await page.evaluate(()=>localStorage.getItem('lesson-aside-1')),text);
    },
    async 'an installed copy that cannot start says so and puts one lesson aside'() {
      const broken=alter('broken','editor.js','  window.studioCore?.ready();\n',"  persist(); throw Error('late');\n");
      await page.goto(broken);
      await message();
      assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('lesson-aside'))),['lesson-aside-1']);
    },
    async 'a lesson that stops an older editor is put aside by the app'() {
      // This installed copy does not look first whether it can read a lesson.
      const older=alter('older','blocks.js','function reads(data) {','$& return true;');
      const text=JSON.stringify({python:false,code:'',blocks:{blocks:{languageVersion:0,blocks:[{type:'ev_future',id:'a'}]}}});
      await page.evaluate(text=>localStorage.setItem('lesson-v1',text),text);
      await launch('',page,older);
      assert.equal(await page.evaluate(()=>localStorage.getItem('lesson-aside-1')),text);
      assert.equal(await page.isVisible('#kept'),true);
    }
  };
  // Begin each case with an empty store and the same lesson.
  async function clear() {
    feed.manifest='offline';
    await page.goto(rules);
    await page.evaluate(async lesson=>{
      await store((put,found,bundles)=>bundles.clear());
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem('lesson-v1',JSON.stringify({python:true,code:lesson,blocks:{}}));
    },lesson);
  }
  try {
    await open();
    for (const [name,run] of Object.entries(cases)) {
      if (only.length && !only.some(part=>name.includes(part))) continue;
      await clear();
      const began=Date.now();
      await within(name,run);
      if (process.env.STUDIO_TIMES) console.log(Math.round((Date.now()-began)/1000)+' s',name);
    }
    console.log('hanging, failing and slow starts, early closing, two windows and storage faults passed.');
  } finally {
    await context?.close();
    fs.rmSync(folder,{recursive:true,force:true});
  }
}
// Whatever is stored, the editor opens and loses nothing.
async function checkLessons(browser,only=[]) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-lessons-'));
  const rules=light(folder), feed=publisher();
  const context=await browser.newContext({viewport:{width:1000,height:700}});
  await context.route(/^https?:/,feed.serve);
  await context.addInitScript(prepare);
  const page=await context.newPage();
  page.on('dialog',dialog=>dialog.accept());
  const errors=[];
  page.on('pageerror',error=>errors.push(error));
  async function launch() {
    await page.goto(file);
    await page.waitForFunction(()=>document.documentElement.dataset.engine==='wasm',null,{timeout:90000});
    await page.evaluate(()=>window.studioRefresh);
  }
  // Start with exactly these entries.
  async function begin(entries) {
    await page.goto(rules);
    await page.evaluate(entries=>{
      localStorage.clear();
      for (const [key,value] of Object.entries(entries)) localStorage.setItem(key,value);
    },entries);
    await launch();
  }
  const stored=()=>page.evaluate(()=>Object.fromEntries(Object.entries(localStorage).sort()));
  const aside=async()=>Object.fromEntries(Object.entries(await stored()).filter(([key])=>key.startsWith('lesson-aside-')));
  const rows=()=>page.locator('#kept div').evaluateAll(all=>all.map(row=>[
    row.querySelector('p').textContent,row.querySelector('.act').textContent]));
  const speak=language=>page.evaluate(language=>{ $('language').value=language; return $('language').onchange(); },language);
  const editorShows=()=>page.evaluate(()=>[files.name,python,$('code').value,editor.workspace.getAllBlocks(false).map(b=>b.type).sort().join(' ')]);
  // A motor block under the start, as a lesson keeps it.
  await launch();
  const blocks=await page.evaluate(async()=>{
    editor.load((await send('convert',{source:"robot.motor_at('A', 1, 'seconds', 20)"})).program);
    return JSON.parse(JSON.stringify(editor.snapshot()));
  });
  const motor=data=>data.blocks.blocks[0].next.block;
  const change=action=>{ const copy=structuredClone(blocks); action(copy); return copy; };
  const lesson=(blocks,more)=>JSON.stringify({python:false,code:'',blocks,...more});
  const unknown=change(data=>{ motor(data).type='ev_future'; });
  const words={
    en:['This version of Brick Studio can’t open my_lesson.py. The program stays unchanged on this device.','Save as a file',
      'Brick Studio put my_lesson.py aside earlier. You can open it again now.','Open again'],
    nb:['Denne versjonen av Brick Studio kan ikke åpne my_lesson.py. Programmet blir liggende uendret på denne enheten.','Lagre som fil',
      'Brick Studio la my_lesson.py til side tidligere. Nå kan du åpne det igjen.','Åpne igjen'],
    de:['Diese Version von Brick Studio kann my_lesson.py nicht öffnen. Das Programm bleibt unverändert auf diesem Gerät.','Als Datei speichern',
      'Brick Studio hatte my_lesson.py beiseitegelegt. Jetzt kannst du es wieder öffnen.','Wieder öffnen'],
    ru:['Эта версия Brick Studio не может открыть my_lesson.py. Программа остаётся на этом устройстве без изменений.','Сохранить в файл',
      'Раньше Brick Studio отложила my_lesson.py. Теперь эту программу можно открыть снова.','Открыть снова']
  };
  const cases={
    async 'every block and choice is read back completely'() {
      const missing=await page.evaluate(()=>{
        let looked=0;
        const missing=[], look=what=>{ looked++; if (!editor.reads(JSON.parse(JSON.stringify(editor.snapshot())))) missing.push(what); };
        const own={extraState:{name:'my_block',params:['a']}};
        const build=(state,what)=>{
          editor.workspace.clear();
          const block=Blockly.serialization.blocks.append(structuredClone(state),editor.workspace);
          look(what);
          for (const field of block.getFields()) for (const [,value] of (field.name && field.getOptions?.(false)) || []) {
            if (typeof value!=='string') continue;
            field.setValue(value);
            look(what+' '+field.name+' '+value);
          }
        };
        for (const op of Object.keys(editor.commands))
          build({type:'ev_'+op,...(['define','call','result'].includes(op) && own)},op);
        for (const group of editor.workspace.options.languageTree.contents) for (const {kind,...state} of group.contents || [])
          if (kind==='block') build(state,'menu '+state.type);
        return looked>500 ? missing : ['looked at '+looked];
      });
      assert.deepEqual(missing,[]);
    },
    async 'a program with an unknown part is put aside, and the others open'() {
      const broken={
        block:unknown,
        field:change(data=>{ motor(data).fields.FUTURE='1'; }),
        choice:change(data=>{ motor(data).fields.A2='lightyears'; }),
        input:change(data=>{ motor(data).inputs.FUTURE={shadow:{type:'lit_number',fields:{VALUE:1}}}; }),
        shadow:change(data=>{ const {A1}=motor(data).inputs; A1.block={type:'ev_timer'}; A1.shadow={type:'lit_future'}; }),
        hidden:change(data=>{
          const {A1}=motor(data).inputs;
          A1.block={type:'ev_timer'};
          A1.shadow.fields.FUTURE='new';
        }),
        connection:change(data=>{ motor(data).inputs.A1.future='new'; }),
        envelope:change(data=>{ data.blocks.future='new'; }),
        legacy:change(data=>{ data.blocks.blocks.push({type:'ev_call',fields:{A0:'hello',FUTURE:'new'}}); }),
        pair:change(data=>{ data.blocks.blocks.push({type:'ev_call',fields:{A0:'hello'},
          inputs:{A1:{block:{type:'ev_args',fields:{FUTURE:'new'}}}}}); }),
        placeholder:change(data=>{ data.blocks.blocks.push({type:'ev_call',fields:{A0:'hello'},
          inputs:{A1:{shadow:{type:'lit_string',fields:{VALUE:'Hi',FUTURE:0}},block:{type:'ev_args'}}}}); }),
        custom:change(data=>{ data.blocks.blocks.push({type:'ev_call',fields:{A0:'hello'},
          inputs:{A1:{shadow:{type:'lit_string',fields:{VALUE:'my work'}},block:{type:'ev_args'}}}}); }),
        noParams:change(data=>{ data.blocks.blocks.push({type:'ev_define',fields:{A0:'hello',A1:''}},
          {type:'ev_call',fields:{A0:'hello'},inputs:{A1:{shadow:{type:'lit_string',fields:{VALUE:'my work'}}}}}); }),
        array:change(data=>{ motor(data).inputs.A1.shadow.fields.VALUE=[5]; }),
        annotation:change(data=>{ motor(data).icons={comment:{text:'note',future:'new'}}; }),
        workspaceNote:change(data=>{ data.workspaceComments=[{text:'note',future:'new'}]; }),
        noteText:change(data=>{ motor(data).icons={comment:{text:{future:'new'}}}; }),
        state:change(data=>{ motor(data).extraState={future:1}; }),
        part:change(data=>{ data.future={}; }),
        damage:{blocks:5}
      };
      const list=[{name:'first.py',dirty:true,state:{python:true,code:'robot.wait(1)',blocks}},
        ...Object.entries(broken).map(([name,blocks])=>({name:name+'.py',dirty:false,state:{python:false,code:name,blocks}})),
        {name:'last.py',dirty:false}];
      // A block in a slot covers the number that stood there. That is no unknown part.
      const covered=change(data=>{ motor(data).inputs.A1.block={type:'ev_timer',id:'timer'}; });
      assert.ok(motor(covered).inputs.A1.shadow.id);
      const text=lesson(covered,{tabs:{current:list.length-1,list}});
      await begin({'lesson-v1':text});
      assert.deepEqual(await page.locator('#tabs .tab button:first-child').allTextContents(),['• first.py','last.py']);
      assert.equal((await editorShows())[0],'last.py');
      const kept=Object.values(await aside()).map(text=>JSON.parse(text));
      for (const [name,blocks] of Object.entries(broken))
        assert.deepEqual(kept.find(({code})=>code===name),
          {python:false,code:name,blocks,tabs:{current:0,list:[{name:name+'.py',dirty:false}]}},name);
      assert.equal(kept.length,Object.keys(broken).length);
      assert.equal((await rows()).length,kept.length);
      // The next start changes nothing more.
      const before=await stored();
      await launch();
      assert.deepEqual(await stored(),before);
      // Nor does a start that ended before the lesson was stored without them.
      await page.goto(rules);
      await page.evaluate(text=>localStorage.setItem('lesson-v1',text),text);
      await launch();
      assert.deepEqual(Object.values(await aside()).map(text=>JSON.parse(text)),kept);
      // With the open program put aside, another one shows.
      await begin({'lesson-v1':lesson(unknown,{tabs:{current:1,list:[list[0],{name:'open.py',dirty:true}]}})});
      assert.deepEqual((await editorShows()).slice(0,3),['first.py',true,'robot.wait(1)']);
    },
    async 'a number that is too large and a name in another spelling open again'() {
      // A number field refuses what a saved lesson cannot hold.
      assert.deepEqual(await page.evaluate(blocks=>{
        editor.restore(blocks);
        const field=editor.workspace.getBlocksByType('ev_motor_at')[0].getInputTargetBlock('A1').getField('VALUE');
        return ['1e400','9'.repeat(310),'7'].map(text=>{ field.setValue(field.getValueFromEditorText_(text)); return field.getValue(); });
      },change(data=>{ motor(data).inputs.A1.shadow.fields.VALUE=5; })),[5,5,7]);
      const spelled=await page.evaluate(async()=>{
        editor.load((await send('convert',{source:'länge = 5\nrobot.wait(länge)'})).program);
        return JSON.parse(JSON.stringify(editor.snapshot()));
      });
      const older=JSON.parse(JSON.stringify(spelled).replaceAll('länge','la\u0308nge'));
      assert.notDeepEqual(older,spelled);
      for (const [data,types] of [[older,/ev_set/],[change(data=>{ motor(data).inputs.A1.shadow.fields.VALUE=null; }),/ev_motor/]]) {
        await begin({'lesson-v1':lesson(data)});
        assert.deepEqual(await aside(),{});
        assert.match((await editorShows())[3],types);
        assert.equal(await page.evaluate(()=>editor.reads(JSON.parse(JSON.stringify(editor.snapshot())))),true);
      }
    },
    async 'a damaged background tab or a future format keeps every character'() {
      const tabs={current:0,list:[{name:'a.py'},{name:'b.py',state:{python:true,code:'robot.wait(5)',blocks:null}}]};
      const earlier=JSON.stringify(tabs);
      await begin({'lesson-v1':lesson(blocks,{code:'kept'}),'lesson-tabs':earlier});
      assert.deepEqual(Object.values(await aside()),[earlier]);
      await page.click('#kept .act');
      await page.waitForSelector('#kept',{state:'hidden'});
      assert.equal(await page.evaluate(()=>sent.at(-1).source),earlier);
      for (const text of [lesson(blocks,{tabs}),lesson(blocks,{future:5}),lesson([]),
        lesson(change(data=>{ data.blocks.languageVersion=99; })),
        lesson(change(data=>{ motor(data).fields.UNKNOWN=0; })),
        lesson(change(data=>{ delete motor(data).id; motor(data).fields.UNKNOWN='new'; })),
        lesson(change(data=>{ motor(data).future='save me'; }))]) {
        await begin({'lesson-v1':text});
        assert.deepEqual(Object.values(await aside()),[text]);
        await page.click('#kept .act');
        await page.waitForSelector('#kept',{state:'hidden'});
        assert.equal(await page.evaluate(()=>sent.at(-1).source),text);
      }
    },
    async 'a lesson that cannot be read says so in four languages and is saved as a file'() {
      const texts=['{"python":false,"blo','null','5','[]','{}',lesson(5),lesson(unknown)];
      for (const [i,text] of texts.entries()) {
        const language=Object.keys(words)[i%4];
        await begin({'lesson-v1':text,'lesson-language':language});
        assert.deepEqual(await rows(),[words[language].slice(0,2)],text);
        assert.deepEqual((await editorShows())[3],'ev_start');
        const kept=await aside();
        if (i<texts.length-1) assert.equal(kept['lesson-aside-1'],text);
        else assert.deepEqual(JSON.parse(kept['lesson-aside-1']).blocks,unknown);
      }
      for (const [language,text] of Object.entries(words)) {
        await speak(language);
        assert.deepEqual(await rows(),[text.slice(0,2)]);
      }
      // Building goes on beside it, and the lesson that waits stays.
      const kept=(await aside())['lesson-aside-1'];
      await page.evaluate(()=>{ switchTo(true); $('code').value='robot.wait(2)'; files.touch(); persist(); });
      await page.click('#kept .act');
      await page.waitForSelector('#kept',{state:'hidden'});
      assert.deepEqual(await page.evaluate(()=>sent.filter(({method})=>method==='export').map(({name,source})=>[name,source])),
        [['my_lesson.py',kept]]);
      await launch();
      assert.equal(await page.isVisible('#kept'),false);
      assert.equal((await aside())['lesson-aside-1'],kept);
      assert.equal((await editorShows())[2],'robot.wait(2)');
      // This copy cannot open the file either, and says so. Another program in the same form opens.
      const choose=async(name,source)=>{
        await page.evaluate(chosen=>{ window.chosen=chosen; },{name,source});
        await page.evaluate(()=>$('open').onclick());
      };
      await choose('kept.py',kept);
      assert.match(await page.textContent('footer'),/kept\.py/);
      assert.equal(await page.isVisible('footer.error'),true);
      assert.equal((await editorShows())[2],'robot.wait(2)');
      await choose('other.py',lesson(blocks,{tabs:{current:0,list:[{name:'other.py',dirty:true}]}}));
      const [name,python,,types]=await editorShows();
      assert.deepEqual([name,python],['other.py',false]);
      assert.match(types,/ev_motor/);
    },
    async 'a copy that can read it offers it again'() {
      await begin({'lesson-v1':lesson(unknown,{code:'kept'})});
      const kept=(await aside())['lesson-aside-1'];
      assert.ok(kept);
      feed.publish(2,{first:"Blockly.Blocks.ev_future={init() { this.setPreviousStatement(true); this.setNextStatement(true);"+
        " this.appendValueInput('A1'); for (const name of ['A0','A2']) this.appendDummyInput().appendField(new Blockly.FieldTextInput(''),name);"+
        " this.appendValueInput('A3'); }};\n"});
      await launch();
      feed.manifest='offline';
      await launch();
      assert.equal(await page.evaluate(()=>window.revisionTest),2);
      assert.deepEqual(await rows(),[words.en.slice(2)]);
      for (const [language,text] of Object.entries(words)) {
        await speak(language);
        assert.deepEqual(await rows(),[text.slice(2)]);
      }
      await page.click('#kept .act');
      await page.waitForSelector('#kept',{state:'hidden'});
      assert.match((await editorShows())[3],/ev_future/);
      assert.deepEqual(await aside(),{});
      const open=JSON.parse((await stored())['lesson-v1']);
      assert.equal(motor(open.blocks).type,'ev_future');
      // The installed copy puts it aside again.
      await page.goto(rules);
      await page.evaluate(()=>store((put,found,bundles)=>bundles.clear()));
      await launch();
      const [text]=Object.values(await aside());
      assert.deepEqual(JSON.parse(text).blocks,open.blocks);
      assert.equal(JSON.parse(text).code,open.code);
    },
    async 'a lesson stays in its place when there is no room to put it aside'() {
      await page.goto(rules);
      const text=lesson(unknown);
      await page.evaluate(text=>{
        localStorage.clear();
        localStorage.setItem('lesson-v1',text);
        for (let size=1<<22,i=0;size;) {
          try { localStorage.setItem('full'+i++,'x'.repeat(size)); } catch { size>>=1; }
        }
      },text);
      await launch();
      assert.deepEqual(await rows(),[words.en.slice(0,2)]);
      await page.evaluate(()=>{ switchTo(true); $('code').value='robot.wait(3)'; files.touch(); persist(); });
      assert.equal(await page.isVisible('footer.error'),true);
      assert.equal(await page.evaluate(()=>localStorage.getItem('lesson-v1')),text);
      await page.click('#kept .act');
      await page.waitForSelector('#kept',{state:'hidden'});
      assert.equal(await page.evaluate(()=>sent.at(-1).source),text);
      await page.goto(rules);
      await page.evaluate(()=>{ for (const key of Object.keys(localStorage)) if (key.startsWith('full')) localStorage.removeItem(key); });
      await launch();
      assert.deepEqual(JSON.parse((await aside())['lesson-aside-1']).blocks,unknown);
    },
    async 'no setting keeps the editor from opening'() {
      const keys=['lesson-language','app-zoom','own-code-v1','lesson-tabs','lastEV3'];
      for (const value of ['','null','{"list":5}','{"list":[null],"current":0}','__proto__','-1e999']) {
        await begin({...Object.fromEntries(keys.map(key=>[key,value])),'lesson-v1':lesson(blocks,{code:'kept'})});
        assert.equal(await page.isVisible('#kept'),false,value);
        assert.match((await editorShows())[3],/ev_motor/);
      }
      // Earlier versions had a list under a key of its own. One text here is too long for the compiler.
      const long='robot.wait(1)\n'.repeat(20000);
      await begin({'lesson-v1':lesson(blocks,{python:true,code:'robot.wait(4)'}),
        'lesson-tabs':JSON.stringify({current:1,list:[{name:'a.py',state:{python:true,code:long,blocks}},{name:'b.py',dirty:true}]})});
      assert.deepEqual(await page.locator('#tabs .tab button:first-child').allTextContents(),['a.py','• b.py']);
      assert.deepEqual((await editorShows()).slice(0,3),['b.py',true,'robot.wait(4)']);
      assert.equal(JSON.parse((await stored())['lesson-v1']).tabs.list[0].state.code,long);
      await begin({'lesson-v1':lesson(blocks,{python:true,code:long})});
      assert.deepEqual((await editorShows()).slice(0,3),['my_lesson.py',true,long]);
      await page.evaluate(()=>$('save').onclick());
      const backup=await page.evaluate(()=>sent.find(entry=>entry.method==='export'));
      assert.equal(JSON.parse(backup.source).code,long);
      await begin({});
      await page.evaluate(async backup=>{ window.chosen=backup; await $('open').onclick(); },backup);
      assert.equal((await editorShows())[2],long);
    },
    async 'the notice fits on a phone and a tablet'() {
      const list=['one','two','three'].map(name=>({name:name+' with a rather long name.py',dirty:false,state:{python:false,code:'',blocks:unknown}}));
      await begin({'lesson-v1':lesson(blocks,{tabs:{current:3,list:[...list,{name:'open.py'}]}})});
      for (const [width,height] of [[360,640],[640,360],[800,1100],[1250,800]]) {
        await page.setViewportSize({width,height});
        for (const language of Object.keys(words)) {
          await speak(language);
          const problems=await page.evaluate(()=>{
            const box=document.querySelector('#kept'), outer=box.getBoundingClientRect();
            return [...box.querySelectorAll('p,button')].filter(item=>{
              const r=item.getBoundingClientRect();
              return r.left<0 || r.right>innerWidth || item.tagName==='BUTTON' && r.height<40;
            }).map(item=>item.textContent).concat(outer.height>innerHeight*.34 ? ['too high'] : [])
              .concat(document.querySelector('#canvas').getBoundingClientRect().height<80 ? ['no room for the program'] : []);
          });
          assert.deepEqual(problems,[],width+' '+language);
        }
      }
      await page.setViewportSize({width:1000,height:700});
      // Hidden for now, it comes back with the next start.
      for (let left=3;left;left--) await page.locator('#kept .close').first().click();
      assert.equal(await page.isVisible('#kept'),false);
      await launch();
      assert.equal((await rows()).length,3);
    }
  };
  try {
    for (const [name,run] of Object.entries(cases)) {
      if (only.length && !only.some(part=>name.includes(part))) continue;
      feed.manifest='offline';
      await page.goto(rules);
      await page.evaluate(()=>store((put,found,bundles)=>bundles.clear()));
      await begin({});
      const began=Date.now();
      await within(name,run);
      if (process.env.STUDIO_TIMES) console.log(Math.round((Date.now()-began)/1000)+' s',name);
    }
    assert.deepEqual(errors,[]);
    console.log('unknown, damaged and full lessons and settings passed.');
  } finally {
    await context.close();
    fs.rmSync(folder,{recursive:true,force:true});
  }
}
module.exports={publisher,prepare,checkRules,checkStarts,checkLessons,origin,file,hash};
if (require.main===module) (async()=>{
  const [part,...only]=process.argv.slice(2);
  const browser=await chromium.launch({channel:'chromium'});
  try {
    if (!part || part==='rules') await checkRules(browser);
    if (!part || part==='lessons') await checkLessons(browser,only);
  } finally { await browser.close(); }
  if (!part || part==='starts') await checkStarts(only);
})().catch(error=>{console.error(error);process.exitCode=1;});
