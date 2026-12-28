// Exercise the installed shell. Serve only content-addressed files, never a live editor.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs'), path=require('node:path');
const {createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const origin='https://aacchhee.github.io/brickstudio/app-v1/';
const file=pathToFileURL(path.join(__dirname,'dist/native-editor/index.html')).href;
const hash=b=>createHash('sha256').update(b).digest('hex');
// Let the first window finish last, with both windows starting from an
// empty cache. The slower one must not replace the newer offline reader.
async function guideRace(browser) {
  const context=await browser.newContext();
  try {
    const url='https://aacchhee.github.io/brickstudio/editor/build.html';
    const script=fs.readFileSync(path.join(__dirname,'native-guides.js'),'utf8');
    const windows=[];
    for (const day of [1,2]) {
      const tab=await context.newPage();
      windows.push(tab);
      await tab.route('https://app.test/',route=>route.fulfill({
        contentType:'text/html',body:'<button id="guides"></button>'}));
      await tab.goto('https://app.test/');
      await tab.evaluate(day=>{
        window.fetch=()=>new Promise(resolve=>{
          window.finish=()=>resolve(new Response('<head></head><div id="library"></div><nav id="guideNav"></nav>',{
            headers:{'Last-Modified':new Date(Date.UTC(2090,0,day)).toUTCString()}
          }));
        });
      },day);
      await tab.addScriptTag({content:script.replace('let latest = update();','let latest = window.readerFetch = update(); window.ready=()=>replacement.save();')});
      await tab.waitForFunction(()=>typeof window.finish==='function');
    }
    for (const tab of windows.reverse()) {
      await tab.evaluate(()=>{ window.finish(); return window.readerFetch; });
      if (tab===windows[0]) assert.equal(await tab.evaluate(async url=>!!await caches.match(url),url),false);
      await tab.evaluate(()=>window.ready());
      assert.equal(await tab.evaluate(async url=>(await caches.match(url))?.headers.get('last-modified'),url),
        new Date(Date.UTC(2090,0,2)).toUTCString());
    }
  } finally { await context.close(); }
}
(async()=>{
  const browser=await chromium.launch({channel:'chromium'});
  try {
    await guideRace(browser);
    const context=await browser.newContext();
    const page=await context.newPage();
    await page.addInitScript(()=>{ window.pywebview={api:{}}; });
    let manifest=null, requests=[];
    const parts=new Map();
    await page.route(/^https?:/,route=>{
      const url=route.request().url();
      if (!url.startsWith(origin)) return route.abort();
      const name=url.slice(origin.length);
      requests.push(name);
      const headers={'Access-Control-Allow-Origin':'*'};
      if (name==='manifest.json') {
        if (manifest==='offline') return route.abort();
        if (!manifest) return route.fulfill({headers,status:404,body:process.env.STUDIO_OLD_FEED ?
          fs.readFileSync(process.env.STUDIO_OLD_FEED) : 'Not Found'});
        return route.fulfill({headers,json:manifest});
      }
      if (!parts.has(name)) return route.abort();
      return route.fulfill({headers,body:parts.get(name)});
    });
    async function launch() {
      await page.goto(file);
      await page.waitForFunction(()=>document.documentElement.dataset.engine==='wasm',null,{timeout:60000});
      await page.evaluate(()=>window.studioRefresh);
      return page.evaluate(async()=>[
        window.revisionTest||0,
        (await send('compile',{source:"robot.drive_until(robot.pressed(1), 0, 20)"})).mask,
        (await send('compile',{source:"robot.motor_until('A', robot.pressed(1), 20)"})).mask
      ]);
    }
    assert.deepEqual(await launch(),[0,6,1]);
    assert.deepEqual(requests,['manifest.json']);
    const seed=await page.evaluate(()=>studioSeed.manifest);
    const editor=Buffer.from(await page.evaluate(()=>studioSeed.data['editor.js']),'base64');
    const script=Buffer.concat([editor,Buffer.from('\nwindow.revisionTest=1;')]);
    const name=hash(script)+'.bin';
    const next=structuredClone(seed);
    next.revision+=2;
    next.files['editor.js']=[hash(script),script.length];
    parts.set(name,script);
    async function offer(m,expected) {
      requests=[];
      manifest=m;
      const result=await page.evaluate(async()=>{
        const u=studioUpdates;
        try { await u.accept(u.local); } catch {}
        return (await u.select()).manifest.revision;
      });
      assert.equal(result,expected);
    }
    for (const bad of [{revision:seed.revision-1},{revision:seed.revision},{bridge:0},{library:'old'},{files:{}}]) {
      await offer({...next,...bad},seed.revision);
      assert.deepEqual(requests,['manifest.json']);
    }
    parts.set(name,Buffer.alloc(script.length));
    await offer(next,seed.revision);
    assert.deepEqual(requests,['manifest.json',name]);
    parts.set(name,script);
    const missing=structuredClone(next);
    missing.files['compiler.zip']=[hash('missing'),7];
    await offer(missing,seed.revision);
    // Use a real, still valid compiler ZIP with a different archive comment.
    const compiler=Buffer.from(await page.evaluate(()=>studioSeed.data['compiler.zip']),'base64');
    assert.equal(compiler.readUInt16LE(compiler.length-2),0);
    compiler.writeUInt16LE(1,compiler.length-2);
    const archive=Buffer.concat([compiler,Buffer.from('1')]);
    next.files['compiler.zip']=[hash(archive),archive.length];
    parts.set(hash(archive)+'.bin',archive);
    await offer(next,next.revision);
    assert.deepEqual(requests,['manifest.json',hash(archive)+'.bin',name]);
    assert.equal(await page.evaluate(()=>window.revisionTest),undefined);
    manifest='offline';
    assert.deepEqual(await launch(),[1,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'active');
    manifest={...seed,revision:seed.revision+1};
    assert.deepEqual(await launch(),[1,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).manifest.revision),next.revision);
    // Promote a second working version, reusing the stored compiler.
    const second=Buffer.concat([script,Buffer.from('\nwindow.revisionTest=2;')]);
    parts.set(hash(second)+'.bin',second);
    next.files['editor.js']=[hash(second),second.length];
    next.revision++;
    requests=[];
    manifest=next;
    assert.deepEqual(await launch(),[1,6,1]);
    assert.deepEqual(requests,['manifest.json',hash(second)+'.bin']);
    manifest='offline';
    assert.deepEqual(await launch(),[2,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'active');
    // A slower window that selected an earlier pending bundle cannot
    // overwrite the newer active slot or delete a different pending one.
    manifest=next;
    const stale=await page.evaluate(async()=>{
      const u=studioUpdates, current=await u.select();
      const old={...current,slot:'pending',manifest:{...current.manifest,revision:current.manifest.revision-1}};
      await u.accept(old);
      await u.reject({...old,slot:'active'});
      return (await u.select()).manifest.revision;
    });
    assert.equal(stale,next.revision);
    // An identical publication still prevents rollback to intervening bytes.
    next.revision+=2;
    await offer(next,next.revision);
    await offer({...seed,revision:next.revision-1},next.revision);
    manifest='offline';
    assert.deepEqual(await launch(),[2,6,1]);
    const oldWrite=await page.evaluate(async()=>(await studioUpdates.select()).writeId);
    // A damaged local copy must not block a repair from the same publication.
    await page.evaluate(()=>new Promise((resolve,reject)=>{
      const db=indexedDB.open('brick-studio-runtime',1);
      db.onsuccess=()=>{
        const tx=db.result.transaction('bundles','readwrite'), store=tx.objectStore('bundles');
        const read=store.get('active');
        read.onsuccess=()=>{
          read.result.changes['editor.js'][0]^=1;
          store.put(read.result,'active');
        };
        tx.oncomplete=()=>{ db.result.close(); resolve(); };
        tx.onabort=()=>reject(tx.error);
      };
      db.onerror=()=>reject(db.error);
    }));
    manifest=next;
    assert.deepEqual(await launch(),[0,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'pending');
    manifest='offline';
    assert.deepEqual(await launch(),[2,6,1]);
    await page.evaluate(async writeId=>{
      const active=await studioUpdates.select();
      await studioUpdates.reject({...active,writeId});
    },oldWrite);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'active');
    // Correct checksum but not a working compiler. Discard it after startup fails.
    const broken=Buffer.from('invalid archive');
    manifest=structuredClone(next);
    manifest.revision++;
    manifest.files['compiler.zip']=[hash(broken),broken.length];
    parts.set(hash(broken)+'.bin',broken);
    assert.deepEqual(await launch(),[2,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'pending');
    manifest='offline';
    assert.deepEqual(await launch(),[2,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'active');
    // A stale editor must not pair its code with another window's filename.
    await page.evaluate(()=>{
      switchTo(true);
      $('code').value='robot.wait(1)';
      files.touch();
      persist();
    });
    const other=await page.context().newPage();
    await other.addInitScript(()=>{ window.pywebview={api:{}}; });
    await other.route(/^https?:/,route=>route.abort());
    await other.goto(file);
    await other.waitForSelector('html[data-engine=wasm] #play:enabled',{timeout:60000});
    await other.evaluate(()=>{
      files.add('drive.py',()=>{
        $('code').value='robot.wait(2)';
        switchTo(true);
      });
    });
    assert.equal(await page.evaluate(()=>{
      $('code').value='robot.wait(3)';
      files.touch();
      return persist();
    }),false);
    await other.close();
    await launch();
    assert.deepEqual(await page.evaluate(()=>[files.name,$('code').value]),['drive.py','robot.wait(2)']);
    console.log('Offline startup, older site, incomplete, corrupted, incompatible and valid updates, rollback passed.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
