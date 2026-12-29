// Exercise the installed shell. Serve only content-addressed files, never a live editor.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {setTimeout:sleep}=require('node:timers/promises');
const {createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const origin='https://aacchhee.github.io/brickstudio/app-v1/';
const file=pathToFileURL(path.join(__dirname,'dist/native-editor/index.html')).href;
const hash=b=>createHash('sha256').update(b).digest('hex');
const python=process.env.STUDIO_PYTHON || process.env.PYTHON ||
  ['Scripts/python.exe','bin/python'].map(bin=>path.join(__dirname,'../.venv',bin)).find(fs.existsSync) ||
  (process.platform==='win32'?'python':'python3');
// Make a distinct, working library in memory. Its simulator exposes a marker
// so the test proves which Python code is running even with no network.
function libraryArchive(compiler,revision,invalid=false) {
  return execFileSync(python,['-c',String.raw`
import io,json,sys,zipfile
result=io.BytesIO()
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as src, zipfile.ZipFile(result,'w') as dst:
    for entry in src.infolist():
        data=src.read(entry)
        if entry.filename=='studio-runtime.json':
            data=json.dumps(dict(json.loads(data),library=sys.argv[1]))
        if entry.filename=='ev3libs/machine.py':
            data+=b"\n_original = Machine.run\nMachine.run = lambda *a, **k: dict(_original(*a, **k), updated=True)\n"
        if entry.filename=='studio/execution.py' and sys.argv[2]=='bad':
            data=data.replace(b'return plan',b'if plan["mask"]: plan["mask"]=1\n    return plan')
        dst.writestr(entry,data)
sys.stdout.buffer.write(result.getvalue())
`,revision,invalid?'bad':'ok'],{input:compiler,maxBuffer:4000000});
}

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
    for (const platform of ['windows','android']) await checkUpdates(browser,platform);
  } finally { await browser.close(); }
  await checkStarts();
})().catch(error=>{console.error(error);process.exitCode=1;});

// A stand-in for the published feed. Every other address is unreachable.
function publisher() {
  const feed={manifest:null,parts:new Map(),requests:[]};
  feed.serve=route=>{
    const url=route.request().url();
    if (!url.startsWith(origin)) return route.abort();
    const name=url.slice(origin.length);
    feed.requests.push(name);
    const headers={'Access-Control-Allow-Origin':'*'};
    if (name==='manifest.json') {
      if (feed.manifest==='offline') return route.abort();
      if (!feed.manifest) return route.fulfill({headers,status:404,body:process.env.STUDIO_OLD_FEED ?
        fs.readFileSync(process.env.STUDIO_OLD_FEED) : 'Not Found'});
      return route.fulfill({headers,json:feed.manifest});
    }
    if (!feed.parts.has(name)) return route.abort();
    return route.fulfill({headers,body:feed.parts.get(name)});
  };
  return feed;
}

async function checkUpdates(browser,platform) {
    const context=await browser.newContext();
    const page=await context.newPage();
    const probes=[];
    await page.exposeFunction('parsePlans',raw=>{
      assert.equal(JSON.parse(raw).method,'validatePlans');
      const answer=execFileSync(python,['-c',`
import sys
from studio.windows import Bridge
from studio.api import request_json
print((Bridge().request if sys.argv[1]=='windows' else request_json)(sys.stdin.read()))
`,platform],{cwd:path.join(__dirname,'..'),input:raw,encoding:'utf8'});
      probes.push(JSON.parse(answer));
      return answer;
    });
    await page.addInitScript(platform=>{
      if (platform==='windows') window.pywebview={api:{request:window.parsePlans}};
      else window.mobile={request(id,raw){window.parsePlans(raw).then(answer=>window.complete(id,answer));}};
    },platform);
    const feed=publisher(), {parts}=feed;
    await page.route(/^https?:/,feed.serve);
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
    async function updated() {
      return page.evaluate(async()=>!!(await send('simulate',{source:'robot.wait(1)'})).updated);
    }
    assert.deepEqual(await launch(),[0,6,1]);
    assert.equal(await updated(),false);
    assert.deepEqual(feed.requests,['manifest.json']);
    const seed=await page.evaluate(()=>studioSeed.manifest);
    const editor=Buffer.from(await page.evaluate(()=>studioSeed.data['editor.js']),'base64');
    const script=Buffer.concat([editor,Buffer.from('\nwindow.revisionTest=1;')]);
    const name=hash(script)+'.bin';
    const next=structuredClone(seed);
    next.revision+=2;
    next.files['editor.js']=[hash(script),script.length];
    parts.set(name,script);
    async function offer(m,expected) {
      feed.requests=[];
      feed.manifest=m;
      const result=await page.evaluate(async()=>{
        const u=studioUpdates;
        try { await u.accept(u.local); } catch {}
        return (await u.select()).manifest.revision;
      });
      assert.equal(result,expected);
    }
    for (const bad of [{revision:seed.revision-1},{revision:seed.revision},{bridge:0},
      {execution:2},{execution:undefined},{library:'old'},{library:'f'.repeat(40)},{files:{}}]) {
      await offer({...next,...bad},seed.revision);
      assert.deepEqual(feed.requests,['manifest.json']);
    }
    parts.set(name,Buffer.alloc(script.length));
    await offer(next,seed.revision);
    assert.deepEqual(feed.requests,['manifest.json',name]);
    parts.set(name,script);
    const missing=structuredClone(next);
    missing.files['compiler.zip']=[hash('missing'),7];
    await offer(missing,seed.revision);
    const compiler=Buffer.from(await page.evaluate(()=>studioSeed.data['compiler.zip']),'base64');
    next.library='a'.repeat(40);
    const archive=libraryArchive(compiler,next.library);
    next.files['compiler.zip']=[hash(archive),archive.length];
    parts.set(hash(archive)+'.bin',archive);
    await offer(next,next.revision);
    assert.deepEqual(feed.requests,['manifest.json',hash(archive)+'.bin',name]);
    assert.equal(await page.evaluate(()=>window.revisionTest),undefined);
    feed.manifest='offline';
    assert.deepEqual(await launch(),[1,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'active');
    assert.equal(await updated(),true);
    assert.deepEqual(probes,[{execution:1}]);
    feed.manifest={...seed,revision:seed.revision+1};
    assert.deepEqual(await launch(),[1,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).manifest.revision),next.revision);
    // Promote a second working version, reusing the stored compiler.
    const second=Buffer.concat([script,Buffer.from('\nwindow.revisionTest=2;')]);
    parts.set(hash(second)+'.bin',second);
    next.files['editor.js']=[hash(second),second.length];
    next.revision++;
    feed.requests=[];
    feed.manifest=next;
    assert.deepEqual(await launch(),[1,6,1]);
    assert.deepEqual(feed.requests,['manifest.json',hash(second)+'.bin']);
    feed.manifest='offline';
    assert.deepEqual(await launch(),[2,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'active');
    // A slower window that selected an earlier pending bundle cannot
    // overwrite the newer active slot or delete a different pending one.
    feed.manifest=next;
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
    feed.manifest='offline';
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
    feed.manifest=next;
    assert.deepEqual(await launch(),[0,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'pending');
    feed.manifest='offline';
    assert.deepEqual(await launch(),[2,6,1]);
    await page.evaluate(async writeId=>{
      const active=await studioUpdates.select();
      await studioUpdates.reject({...active,writeId});
    },oldWrite);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'active');
    // Correct checksum but not a working compiler. Discard it after startup fails.
    const broken=Buffer.from('invalid archive');
    feed.manifest=structuredClone(next);
    feed.manifest.revision++;
    feed.manifest.files['compiler.zip']=[hash(broken),broken.length];
    parts.set(hash(broken)+'.bin',broken);
    assert.deepEqual(await launch(),[2,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'pending');
    feed.manifest='offline';
    assert.deepEqual(await launch(),[2,6,1]);
    assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).slot),'active');
    // Reject a mismatched library label and an otherwise working compiler
    // which claims compatibility but sends the wrong drive motor mask.
    for (const wrongPlan of [false,true]) {
      const candidate=structuredClone(next);
      candidate.revision+=2;
      candidate.library='b'.repeat(40);
      if (wrongPlan) {
        const bad=libraryArchive(compiler,candidate.library,true);
        candidate.files['compiler.zip']=[hash(bad),bad.length];
        parts.set(hash(bad)+'.bin',bad);
      }
      await offer(candidate,candidate.revision);
      feed.manifest='offline';
      assert.deepEqual(await launch(),[2,6,1]);
      assert.equal(await updated(),true);
      assert.equal(await page.evaluate(async()=>(await studioUpdates.select()).manifest.library),next.library);
      await offer(candidate,next.revision);
      assert.deepEqual(feed.requests,['manifest.json']);
    }
    assert.ok(probes.at(-1).error);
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
    await context.close();
    console.log(platform,'offline startup, compatible library update, native validation, rollback and repair passed.');
}

// A start that hangs or crawls cannot report itself. Keep one profile on disk,
// end the whole browser as a person ends a silent app, and start it again.
async function checkStarts() {
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'studio-starts-'));
  const blank=pathToFileURL(path.join(profile,'blank.html')).href;
  fs.writeFileSync(path.join(profile,'blank.html'),'<!doctype html>');
  const feed=publisher();
  const lesson='robot.wait(7)';
  let context, page;
  async function open() {
    context=await chromium.launchPersistentContext(profile,{channel:'chromium'});
    await context.route(/^https?:/,feed.serve);
    await context.addInitScript(()=>{
      window.pywebview={api:{}};
      // Say when a hanging editor is about to run. The page cannot answer after that.
      const append=HTMLHeadElement.prototype.append;
      HTMLHeadElement.prototype.append=function(...nodes) {
        if (nodes[0]?.textContent?.startsWith('while(true){}')) console.log('hanging editor');
        return append.apply(this,nodes);
      };
      const fault=localStorage.getItem('test-fault');
      if (fault==='slow') {
        // The compiler never answers, and the test says when the time is up.
        window.Worker=class { postMessage() { window.stalled=true; } terminate() {} };
        const wait=window.setTimeout;
        window.setTimeout=(f,ms,...rest)=>ms===45000 ? (window.timeUp=f,0) : wait(f,ms,...rest);
      }
      if (fault==='full') {
        const put=IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put=function(...args) {
          const request=put.apply(this,args);
          this.transaction.abort();
          return request;
        };
      }
      if (fault==='none') IDBFactory.prototype.open=()=>{ throw Error('No storage'); };
    });
    page=context.pages()[0] || await context.newPage();
  }
  async function restart() {
    await context.close();
    await open();
  }
  const fault=name=>page.evaluate(name=>localStorage.setItem('test-fault',name),name);
  const started=(tab=page)=>tab.waitForFunction(()=>document.documentElement.dataset.engine==='wasm',null,{timeout:60000});
  // Which editor runs, and the program kept on the device.
  async function launch() {
    feed.requests=[];
    await page.goto(file);
    await started();
    await page.evaluate(()=>window.studioRefresh);
    return page.evaluate(()=>[window.revisionTest||0,$('code').value]);
  }
  const read=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
    const db=indexedDB.open('brick-studio-runtime',1);
    db.onerror=()=>reject(db.error);
    db.onsuccess=()=>{
      const tx=db.result.transaction('bundles'), store=tx.objectStore('bundles');
      const [pending,active,trial,rejected]=['pending','active','trial','rejected'].map(key=>store.get(key));
      tx.oncomplete=()=>{
        db.result.close();
        resolve([pending.result?.manifest.revision||0,active.result?.manifest.revision||0,
          trial.result?.starts||0,trial.result?.slow||0,[].concat(rejected.result||[]).length]);
      };
    };
  }));
  // Look from another page, so that looking does not count as a start.
  async function kept() {
    await page.goto(blank);
    return read();
  }
  async function hang() {
    const about=page.waitForEvent('console',{predicate:message=>message.text()==='hanging editor',timeout:60000});
    await page.goto(file,{waitUntil:'commit'});
    await about;
    const answer=page.evaluate(()=>'answered').catch(()=>'closed');
    assert.equal(await Promise.race([answer,sleep(500,'silent',{ref:false})]),'silent');
    await restart();
  }
  // Close as soon as the start is noted, long before the compiler is ready.
  async function closeEarly(starts) {
    await page.goto(file);
    for (const late=Date.now()+60000;(await read())[2]!==starts;await sleep(25))
      assert.ok(Date.now()<late,'Start '+starts+' was not noted');
    await restart();
  }
  // A slow page has reached the compiler, which never answers.
  const stalled=()=>page.waitForFunction(()=>!window.before && window.stalled,null,{timeout:60000});
  async function runOutOfTime() {
    await stalled();
    await page.evaluate(()=>{ window.before=true; window.timeUp(); });
  }
  async function slowStart() {
    await fault('slow');
    await page.goto(file);
    await runOutOfTime();
    await page.waitForSelector('p[role=alert]');
  }
  try {
    await open();
    await launch();
    await page.evaluate(lesson=>{ switchTo(true); $('code').value=lesson; files.touch(); persist(); },lesson);
    const seed=await page.evaluate(()=>studioSeed.manifest);
    const editor=Buffer.from(await page.evaluate(()=>studioSeed.data['editor.js']),'base64');
    const base=seed.revision;
    function publish(later,first='') {
      const script=Buffer.concat([Buffer.from(first),editor,Buffer.from('\nwindow.revisionTest='+later+';')]);
      feed.parts.set(hash(script)+'.bin',script);
      feed.manifest=structuredClone(seed);
      feed.manifest.revision+=later;
      feed.manifest.files['editor.js']=[hash(script),script.length];
      return feed.manifest;
    }
    // Let the running app keep a newer publication for its next start.
    async function offer(later,first) {
      publish(later,first);
      await page.evaluate(()=>studioUpdates.accept(studioUpdates.local));
      feed.manifest='offline';
    }

    // With no newer copy to blame, a sentence in the chosen language offers another try.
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
    await fault('');
    await page.click('button');
    await started();
    assert.equal(await page.evaluate(()=>$('code').value),lesson);

    // An update that hangs is tried twice. Then the installed copy opens again.
    await offer(2,'while(true){}\n');
    await hang();
    await hang();
    assert.deepEqual(await kept(),[base+2,0,2,0,0]);
    assert.deepEqual(await launch(),[0,lesson]);
    assert.deepEqual(await kept(),[0,0,0,0,1]);
    // It stays away while the site offers it, also when published once more.
    const bad=publish(2,'while(true){}\n');
    feed.manifest={...bad,revision:bad.revision+1};
    assert.deepEqual(await launch(),[0,lesson]);
    assert.deepEqual(feed.requests,['manifest.json']);

    // A corrected copy is fetched. Closing it early once does not lose it.
    await offer(4);
    await closeEarly(1);
    assert.deepEqual(await launch(),[4,lesson]);
    // An active copy has worked before and survives several early closes.
    for (const count of [1,2,3,4]) await closeEarly(count);
    assert.deepEqual(await launch(),[4,lesson]);
    assert.deepEqual(await read(),[0,base+4,0,0,0]);

    // An active copy that hangs later is dropped too, so no app stays closed.
    await offer(6,'while(true){}\n');
    // Make it active without running it, as a copy that hangs only later would be.
    await page.evaluate(async()=>studioUpdates.accept(await studioUpdates.select()).catch(()=>{}));
    for (let count=0;count<5;count++) await hang();
    assert.deepEqual(await kept(),[0,base+6,5,0,0]);
    assert.deepEqual(await launch(),[0,lesson]);
    assert.deepEqual(await read(),[0,0,0,0,1]);

    // One slow start rejects nothing, and a good start forgets it.
    await offer(8);
    assert.deepEqual(await launch(),[8,lesson]);
    await slowStart();
    assert.deepEqual(await kept(),[0,base+8,1,1,0]);
    await fault('');
    assert.deepEqual(await launch(),[8,lesson]);
    // Two in a row do. The second try here comes from the button.
    await slowStart();
    await page.click('button');
    await runOutOfTime();
    await stalled();
    assert.deepEqual((await kept()).slice(0,2),[0,0]);
    await fault('');
    assert.deepEqual(await launch(),[0,lesson]);

    // Without room to note a start, or without a store, the installed copy opens.
    await offer(10);
    for (const name of ['full','none']) {
      await fault(name);
      assert.deepEqual(await launch(),[0,lesson]);
    }
    await fault('');
    assert.equal((await kept())[0],base+10);
    assert.deepEqual(await launch(),[10,lesson]);

    // Two windows that start together keep a good update.
    await offer(12);
    const other=await context.newPage();
    for (const tab of await Promise.all([page,other].map(async tab=>{
      await tab.goto(file);
      await started(tab);
      await tab.evaluate(()=>window.studioRefresh);
      return tab;
    }))) assert.equal(await tab.evaluate(()=>window.revisionTest),12);
    await other.close();
    assert.deepEqual((await kept()).slice(0,3),[0,base+12,0]);
    // A third gives up on it. The first one to finish brings it back.
    assert.deepEqual(await launch(),[12,lesson]);
    await offer(14);
    assert.deepEqual(await page.evaluate(async()=>{
      const u=studioUpdates, windows=[await u.start(),await u.start(),await u.start()];
      await u.accept(windows[0]).catch(()=>{});
      return windows.map(w=>w.slot);
    }),['pending','pending','active']);
    const after=await kept();
    assert.deepEqual([after[0],after[1],after[4]],[0,base+14,0]);

    // An earlier app kept one rejected copy as text. A second one joins it.
    const old=publish(16);
    await page.evaluate(id=>new Promise(resolve=>{
      const db=indexedDB.open('brick-studio-runtime',1);
      db.onsuccess=()=>{
        const tx=db.result.transaction('bundles','readwrite');
        tx.objectStore('bundles').put(id,'rejected');
        tx.oncomplete=()=>{ db.result.close(); resolve(); };
      };
    }),old.library+':'+Object.keys(seed.files).map(name=>old.files[name][0]).join(''));
    assert.deepEqual(await launch(),[14,lesson]);
    assert.deepEqual(feed.requests,['manifest.json']);
    await page.evaluate(async()=>studioUpdates.reject(await studioUpdates.select()));
    assert.equal((await read())[4],2);
    console.log('hanging and slow starts, early closing, two windows and storage faults passed.');
  } finally {
    await context?.close();
    fs.rmSync(profile,{recursive:true,force:true});
  }
}
