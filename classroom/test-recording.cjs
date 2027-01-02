'use strict';
// From a link on a course page to a recording that the page can read, without a file in between.
const {chromium}=require('../studio/node_modules/playwright');
const assert=require('node:assert/strict');
const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const site=path.resolve('build/quarto/_site');
const types={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.wasm':'application/wasm','.css':'text/css',
  '.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png'};
const program=origin=>`# Car away from the wall.
# record (power = 20): C degrees
# record: 4 distance, B degrees, 100 ms, 12 s, power, events
# names: run1, run2
# project: ${origin}/course/car.html
power = 15
robot.motor_power('B', power)
robot.wait(0.2)
robot.motor_stop('B')
robot.write(str(power), 1)
`;
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'), origin='http://'+req.headers.host;
  // The same headers as the isolation worker adds on GitHub Pages.
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
  if (url.pathname==='/course/car.html') { res.setHeader('Content-Type','text/html'); return res.end('<title>Car</title>'); }
  if (url.pathname==='/course/robot/car.py') return res.end(program(origin));
  const file=path.join(site,decodeURIComponent(url.pathname.replace(/^\/brickstudio\//,''))+(url.pathname.endsWith('/')?'index.html':''));
  if (!url.pathname.startsWith('/brickstudio/') || !file.startsWith(site) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch();
  try {
    const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});
    await context.addInitScript(require('./fake-ev3.cjs'));
    const page=await context.newPage();
    await page.goto(origin+'/brickstudio/?lang=en&program=/course/robot/car.py');
    const editor=page.frameLocator('#studioFrame');
    await editor.locator('#play:enabled').waitFor({state:'attached',timeout:60000});
    const app=page.frames().find(frame=>frame!==page.mainFrame() && frame.url().includes('/editor/'));
    const idle=()=>app.waitForFunction(()=>!busy && !stopping);
    const click=async id=>{ await editor.locator('#'+id).dispatchEvent('click'); await idle(); };
    // The link opens the program once, and the address no longer asks for it.
    await app.waitForFunction(()=>$('code').value.includes('motor_power'));
    await idle();
    assert.equal(await app.evaluate(()=>files.name),'car.py');
    assert.doesNotMatch(page.url(),/program=/);
    // A second visit brings back the student's own copy.
    await app.evaluate(()=>{ $('code').value=$('code').value.replace('power = 15','power = 25'); files.touch(); });
    await page.evaluate(()=>document.getElementById('studioFrame').contentWindow.postMessage({studioProgram:'/course/robot/car.py'},location.origin));
    await page.waitForTimeout(300);
    await idle();
    assert.match(await app.evaluate(()=>$('code').value),/^power = 25$/m);
    // The dialog opens with the channels, the time and the variables of the program.
    await click('connect');
    await app.evaluate(()=>{
      const data=text=>Array.from(new TextEncoder().encode(text));
      const first=data('elapsed_ms,p4_range_mm\n0,300\n100,310\n'), second=data('elapsed_ms,p4_range_mm\n0,301\n100,320\n200,330\n');
      const ok=(bytes,rows)=>[bytes.length,0,0,0,rows,0,0,0];
      link.recordings={'R270101010101.csv':first,'R270101010101.ok':ok(first,2),'R270101010102.csv':second,'R270101010102.ok':ok(second,3)};
    });
    await click('recordData');
    const plan=()=>app.evaluate(()=>({
      channels:Object.fromEntries(Array.from($('channels').querySelectorAll('select')).filter(menu=>menu.value).map(menu=>[menu.name,menu.value])),
      period:$('period').value,seconds:$('secondsData').value,events:$('recordEvents').checked,
      variables:Array.from($('variableChoices').querySelectorAll('input:checked'),box=>box.value)}));
    const ports=await app.evaluate(()=>Array.from($('channels').querySelectorAll('select'),menu=>menu.name));
    const seen=await plan();
    console.log('ports',ports.join(' '),JSON.stringify(seen));
    assert.deepEqual(seen,{channels:{4:'distance',B:'degrees'},period:'100',seconds:'12',events:true,variables:['power']});
    // Two recordings get the two names in turn and wait for the page.
    const rows=editor.locator('#savedRuns .dataHeading');
    assert.equal(await rows.count(),2);
    assert.equal(await rows.nth(0).locator('input').inputValue(),'run1');
    await rows.nth(0).locator('.handOver').click();
    await idle();
    assert.match(await editor.locator('#dataMessage').innerText(),/run1 is ready on the project page\. \d rows\./);
    assert.equal(await rows.nth(1).locator('input').inputValue(),'run2');
    await rows.nth(1).locator('input').fill('not a name');
    await rows.nth(1).locator('.handOver').click();
    await idle();
    assert.match(await editor.locator('#dataMessage').innerText(),/Use letters/);
    await rows.nth(1).locator('input').fill('last');
    await rows.nth(1).locator('.handOver').click();
    await idle();
    assert.equal(await rows.nth(0).locator('input').inputValue(),'run1');
    assert.equal(await rows.nth(0).locator('.handOver').innerText(),'Send again');
    const course=await context.newPage();
    await course.goto(origin+'/course/car.html');
    const shelf=await course.evaluate(()=>new Promise(done=>{
      const opening=indexedDB.open('brick-studio-recordings',1);
      opening.onsuccess=()=>{ const all=opening.result.transaction('recordings').objectStore('recordings').getAll(); all.onsuccess=()=>done(all.result); };
    }));
    assert.deepEqual(shelf.map(run=>[run.project,run.name]).sort(),[['/course/car.html','last'],['/course/car.html','run1']]);
    assert.match(shelf[0].source,/^elapsed_ms,p4_range_mm\n/);
    // The file for a project on the student's own computer gets the same name.
    const saving=page.waitForEvent('download');
    await rows.nth(0).locator('button',{hasText:'Save CSV'}).click();
    assert.equal((await saving).suggestedFilename(),'run1.csv');
    await idle();
    // A missing sensor is named before anything runs.
    await click('closeData');
    await app.evaluate(()=>{ link.ports=link.ports.map(type=>type===30 ? 126 : type); link.starts=0; });
    await click('recordData');
    await editor.locator('#runData').click();
    await idle();
    assert.match(await editor.locator('#dataMessage').innerText(),/records from 4/);
    assert.equal(await app.evaluate(()=>link.starts),0);
    if (process.env.SHOT) await page.screenshot({path:process.env.SHOT});
    console.log('A linked program records with its own settings and hands the result to its page.');
  } finally { await browser.close(); server.close(); }
})().catch(error=>{ console.error(error); process.exitCode=1; server.close(); });
