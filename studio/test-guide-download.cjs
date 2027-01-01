// Exercise the actual installed reader, with a local copy of the Pages files.
const assert=require('node:assert/strict');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const root=path.join(__dirname,'dist'), feed=path.join(__dirname,'../build/app-v1');
const file=pathToFileURL(path.join(root,'native-editor/index.html')).href;
const base='https://aacchhee.github.io/brickstudio/';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const all=JSON.parse(fs.readFileSync(path.join(feed,'guides.json')));
// The covers and one robot, or with --all every picture, about 1 GB.
const index=JSON.parse(fs.readFileSync(path.join(feed,all.id+'.json')));
if (!process.argv.includes('--all')) index.pictures=Object.fromEntries(Object.entries(index.pictures).filter(([name])=>/cover|\/cad\/|discovery/.test(name)));
const listing=Buffer.from(JSON.stringify(index)), info={...all,id:hash(listing),size:listing.length};
const ids=new Set(Object.values(index.pictures).map(([id])=>id));

(async()=>{
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'studio-guides-'));
  // The window has its real size. With an emulated one, clicks near its lower edge do not reach the reader.
  const context=await chromium.launchPersistentContext(profile,{channel:'chromium',
    viewport:null,args:['--window-size=500,900']});
  try {
    const page=await context.newPage(), errors=[], images=[];
    let online=true, offer=info, change, bad=false, held, missed=0;
    const hosted=fs.readFileSync(path.join(root,'editor/build.html'),'utf8').replaceAll('\r\n','\n');
    page.on('pageerror',error=>errors.push(String(error)));
    await page.addInitScript(()=>{ window.pywebview={api:{}}; });
    await page.route(/^https?:/,async route=>{
      const url=route.request().url();
      if (!online && url.startsWith(base+'editor/illustrations/')) ++missed;
      if (!url.startsWith(base) || !online) return route.abort();
      const name=url.slice(base.length), headers={'Access-Control-Allow-Origin':'*'};
      if (name==='editor/build.html') return route.fulfill({
        headers:{...headers,'Last-Modified':new Date(Date.UTC(2090,0,1)).toUTCString()},
        body:change?.html || hosted});
      if (name==='app-v1/guides.json') return route.fulfill({headers,json:offer});
      if (name==='app-v1/'+offer.id+'.json') return route.fulfill({headers,body:change?.index || listing});
      if (name.startsWith('editor/illustrations/')) {
        const key=name.slice(7);
        assert.ok(index.pictures[key],key);
        images.push(key);
        if (change?.path===key) {
          if (held) await held;
          return route.fulfill({headers,body:bad?Buffer.from('corrupt'):change.bytes});
        }
        return route.fulfill({headers,path:path.join(root,name)});
      }
      return route.abort();
    });
    async function open() {
      await page.goto(file);
      await page.waitForSelector('html[data-engine=wasm] #play:enabled',{timeout:60000});
      await page.evaluate(()=>{$('guides').click();});
      await page.waitForSelector('#book[data-ready=true]');
      const reader=page.frameLocator('#book iframe');
      await reader.locator('[data-id=discovery]').first().dispatchEvent('click');
      await reader.locator('#startBuild').click();
      await reader.locator('#drawings img').first().waitFor({state:'attached'});
      await page.waitForFunction(()=>document.querySelector('#book iframe')!==null);
      const frame=page.frames().find(f=>f.url().includes('reader.html'));
      await frame.waitForFunction(()=>[...document.querySelectorAll('#drawings img')].some(i=>i.naturalWidth>0));
      assert.equal(await reader.locator('img[data-missing]').count(),0);
    }
    const click=selector=>page.locator(selector).click({timeout:30000});
    async function saved(id) {
      await page.waitForFunction(()=>!document.querySelector('#guideDownloads progress').hidden ||
        !$('removeGuides').hidden,null,{timeout:30000});
      await page.waitForFunction(()=>$('removeGuides').hidden===false &&
        document.querySelector('#guideDownloads progress').hidden,null,{timeout:300000});
      assert.equal(await page.evaluate(async()=>(await guideStore.saved())?.id),id,
        await page.locator('#guideDownloads').innerText());
    }
    await open();
    assert.ok(await page.evaluate(async()=>!!await caches.match('https://aacchhee.github.io/brickstudio/editor/build.html')));
    const before=await page.evaluate(()=>JSON.stringify(editor.read()));
    await click('#manageGuides');
    await page.waitForSelector('#getGuides:visible');
    const seen=new Set(images);
    assert.ok(seen.size && seen.size<ids.size);
    await click('#getGuides');
    await saved(info.id);
    console.log('Saved',ids.size,'unique pictures. Viewed before saving',seen.size,'requests',images.length);
    assert.equal(images.length,ids.size);
    const initial=images.length;
    online=false;
    await click('#closeDownloads');
    const frame=page.frames().find(f=>f.url().includes('reader.html'));
    const step=await frame.locator('#stepNumber').inputValue();
    await frame.locator('#stepNext').click();
    await frame.waitForFunction(step=>document.getElementById('stepNumber').value!==step &&
      [...document.querySelectorAll('#drawings img')].some(img=>img.naturalWidth>0) &&
      [...document.querySelectorAll('#drawings img')].every(img=>img.complete && img.naturalWidth>0),step);
    assert.equal(missed,0);
    console.log('Hosted reader advanced offline without reopening.');
    await open();
    assert.equal(missed,0);
    assert.equal(images.length,initial);
    assert.equal(await page.evaluate(()=>JSON.stringify(editor.read())),before);
    console.log('Offline restart opened an illustrated guide.');
    const changed=structuredClone(index);
    const openReader=page.frames().find(f=>f.url().includes('reader.html'));
    const shown=await openReader.locator('#stepNumber').inputValue();
    const first=await openReader.locator('#drawings img[data-guide-picture]').first().getAttribute('data-guide-picture');
    const second=Object.keys(changed.pictures).find(name=>name!==first && name.endsWith(first.slice(-4)));
    const bytes=Buffer.concat([fs.readFileSync(path.join(root,'editor',second)),Buffer.from('revision')]);
    changed.pictures[first]=[hash(bytes),bytes.length];
    change={path:first,bytes,index:Buffer.from(JSON.stringify(changed))};
    offer={id:hash(change.index),revision:info.revision+1,size:change.index.length};
    online=true;
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.waitForSelector('#manageGuides.guideUpdate');
    assert.equal(images.length,initial);
    await click('#manageGuides');
    bad=true;
    await click('#getGuides');
    await page.waitForFunction(()=>$('guideDownloads').innerText.includes(t('guideFailed')));
    await saved(info.id);
    bad=false;
    let release;
    held=new Promise(resolve=>release=resolve);
    await click('#getGuides');
    await page.waitForSelector('progress:visible');
    await click('#getGuides');
    release();
    await page.waitForFunction(()=>$('guideDownloads').innerText.includes(t('cancelled')));
    await saved(info.id);
    await click('#getGuides');
    await saved(offer.id);
    assert.ok(images.slice(initial).every(name=>name===first));
    const expected='data:image/'+(first.endsWith('.png')?'png':'webp')+';base64,'+bytes.toString('base64');
    await openReader.waitForFunction(({first,expected})=>[...document.querySelectorAll('#drawings img')].some(
      img=>img.dataset.guidePicture===first && img.getAttribute('src')===expected && img.naturalWidth>0),{first,expected});
    assert.equal(await openReader.locator('#stepNumber').inputValue(),shown);
    console.log('Reconnect, prompted same-path update, corruption, cancel and one-picture retry passed.');
    await click('#closeDownloads');
    const html=Buffer.from(hosted.replace(/<head\b/,'<head data-offline-update="yes"'));
    changed.reader=hash(html);
    changed.readerBytes=html.length;
    change={html,index:Buffer.from(JSON.stringify(changed))};
    offer={id:hash(change.index),revision:offer.revision+1,size:change.index.length};
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.waitForSelector('#manageGuides.guideUpdate');
    const count=images.length;
    await click('#manageGuides');
    await click('#getGuides');
    await saved(offer.id);
    assert.equal(images.length,count);
    assert.ok(await page.evaluate(async()=>(await guideStore.saved()).html.includes('data-offline-update')));
    online=false;
    await page.waitForSelector('#book[data-ready=true]');
    assert.equal(openReader.isDetached(),true);
    const updated=page.frames().find(f=>f.url().includes('reader.html'));
    assert.equal(await updated.locator('head').getAttribute('data-offline-update'),'yes');
    await updated.locator('[data-id=discovery]').first().dispatchEvent('click');
    await updated.locator('#startBuild').click();
    await updated.waitForFunction(()=>[...document.querySelectorAll('#drawings img')].some(i=>i.naturalWidth>0));
    assert.equal(missed,0);
    console.log('New reader verified offline without downloading any pictures again.');
    await page.waitForSelector('#removeGuides:visible');
    await click('#removeGuides');
    await click('#removeGuides');
    await page.waitForFunction(()=>$('guideDownloads').innerText.includes(t('guideRemoved')));
    assert.equal(await page.evaluate(()=>guideStore.saved()),undefined);
    await click('#closeDownloads');
    await click('#guideEditor');
    assert.equal(await page.evaluate(()=>JSON.stringify(editor.read())),before);
    assert.deepEqual(errors,[]);
    console.log('Removed offline guides and retained lesson.');
  } finally {
    await context.close();
    fs.rmSync(profile,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
