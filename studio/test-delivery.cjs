// Run the shells extracted from the two packages. The OS bridge is a stand-in.
// Only the signed main build tries the public update, from the previous preview.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const platform=process.argv[2];
process.env.STUDIO_EXTRACTED=path.resolve('current',platform);
const {prepare,origin,file,checkStarts}=require('./test-starts.cjs');
const lesson='# Første øvelse\nrobot.beep(677, 0.15)';
const previous=path.resolve('previous',platform,'index.html');

async function check(browser) {
  const context=await browser.newContext();
  await context.addInitScript(prepare);
  await context.addInitScript(platform=>{
    const request=async raw=>JSON.stringify(JSON.parse(raw).method==='validatePlans' ? {execution:3} : {});
    if (platform==='android') window.mobile={request(id,raw){request(raw).then(answer=>window.complete(id,answer));}};
    else addEventListener('DOMContentLoaded',()=>{window.pywebview={api:{request}};},{once:true});
  },platform);
  const page=await context.newPage();
  let online=false, requests=0;
  await context.route(/^https?:/,route=>{
    const url=route.request().url();
    if (url===origin+'manifest.json') requests++;
    return online && url.startsWith(origin) ? route.continue() : route.abort();
  });
  async function open(url) {
    requests=0;
    await page.goto(url);
    await page.waitForFunction(()=>document.documentElement.dataset.engine==='wasm',null,{timeout:90000});
    await page.evaluate(()=>window.studioRefresh);
    assert.equal(requests,1);
    return page.evaluate(()=>studioSeed.manifest);
  }
  const save=()=>page.evaluate(source=>{
    $('code').value=source;
    switchTo(true);
    persist();
  },lesson);
  const verify=async()=>{
    assert.equal(await page.evaluate(()=>$('code').value),lesson);
    const rhythm = await page.evaluate(async () => {
      const source = "robot.note('A4', 60 / tempo_bpm)\nrobot.wait(30 / tempo_bpm)";
      const {events,seconds} = await send('simulate',{source});
      return [events[0][3],seconds,(await send('compile',{source})).size>0];
    });
    assert.deepEqual(rhythm,[.5,.75,true]);
    assert.ok(await page.evaluate(async()=>(await send('compile',{
      source:"while robot.remote_is('red up', 'pressed', 4, 2):\n    robot.wait(0.1)"
    })).size>0));
  };
  const manifest=await open(file);
  assert.equal(manifest.library,fs.readFileSync('requirements.txt','utf8').split(/\r?\n/)[0].split('@').pop());
  assert.equal(manifest.execution,3);
  await save();
  await open(file);
  await verify();
  console.log(platform,'fresh offline install and reopen passed',manifest.revision,manifest.library);
  if (fs.existsSync(previous)) {
    await page.evaluate(()=>localStorage.clear());
    const old=pathToFileURL(previous).href;
    const prior=await open(old);
    assert.ok(prior.revision<manifest.revision);
    await save();
    const feed=page.waitForResponse(origin+'manifest.json');
    online=true;
    await open(old);
    online=false;
    const published=await (await feed).json();
    for (const key of ['revision','library','execution','bridge'])
      assert.equal(published[key],manifest[key],key);
    if (prior.execution!==manifest.execution) {
      // Old runner formats cannot run recordings with variables and markers.
      assert.equal(await page.evaluate(async()=>!!(await store()).pending),false);
      await open(old);
      assert.equal(await page.evaluate(async()=>!!(await store()).active),false);
      assert.equal(await page.evaluate(()=>$('code').value),lesson);
      console.log(platform,'previous preview kept its working compiler and lesson');
    } else {
      const update=await page.evaluate(async()=>(await store()).pending?.manifest);
      assert.equal(update?.revision,manifest.revision);
      assert.equal(update.library,manifest.library);
      await open(old);
      assert.equal(await page.evaluate(async()=>(await store()).active?.manifest.revision),manifest.revision);
      await verify();
      console.log(platform,'previous preview applied the compatible public feed');
    }
    await open(file);
    await verify();
    console.log(platform,'lesson survived app replacement');
  }
  await context.close();
}

(async()=>{
  const browser=await chromium.launch({channel:'chromium'});
  try { await check(browser); } finally { await browser.close(); }
  await checkStarts(['an update that hangs is tried twice']);
  console.log(platform,'hung update refused, saved lesson intact');
})().catch(error=>{console.error(error);process.exitCode=1;});
