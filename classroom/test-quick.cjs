'use strict';
// A short look at the built website before every publication. The editor starts and simulates,
// every guide opens on a computer and a phone, and each step has its words and pictures.
// With --third it opens every third guide, each day the next ones. The longer tests run by hand, see TESTS.md.
const {chromium}=require('../studio/node_modules/playwright');
const assert=require('node:assert/strict');
const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const site=path.resolve(__dirname,'../build/quarto/_site');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json',
  '.wasm':'application/wasm','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png'};
const missing=[], errors=[], third=process.argv.includes('--third'), day=Math.floor(Date.now()/864e5)%3;
const server=http.createServer((req,res)=>{
  const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if (name==='/favicon.ico') {res.writeHead(204).end();return;}
  const file=path.join(site,name.endsWith('/')?name+'index.html':name);
  if (!file.startsWith(site+path.sep) || !fs.existsSync(file)) {missing.push(name);res.writeHead(404).end();return;}
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});

async function open(browser,url,serviceWorkers) {
  const context=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers});
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(url+': '+error.message));
  await page.goto(url);
  return page;
}

async function checkEditor(browser,root) {
  const page=await open(browser,root,'allow'), editor=page.frameLocator('#studioFrame');
  await editor.locator('#play:enabled').waitFor({state:'attached',timeout:90000});
  await editor.locator('#simulate').dispatchEvent('click');
  await editor.locator('#events').filter({hasText:/523 Hz[^]*784 Hz/}).waitFor({state:'attached',timeout:60000});
  await page.context().close();
}

// The page walks through its own steps and names the pictures of each one.
const walk=()=>{
  const list=document.querySelector('#stepNumber'), shown=node=>node.getClientRects().length>0;
  const all=selector=>[...document.querySelectorAll(selector)].filter(shown);
  return [...list.options].map(option=>{
    list.value=option.value;
    for (const name of ['input','change']) list.dispatchEvent(new Event(name,{bubbles:true}));
    return {label:option.text,words:all('.course:not([hidden]) .step').map(step=>step.textContent.trim()).join(''),
      pictures:all('#workshop img').map(img=>decodeURIComponent(new URL(img.src).pathname))};
  });
};
// A picture file starts with the mark of its format.
const isPicture=name=>{
  const file=path.join(site,name);
  if (!fs.existsSync(file)) return false;
  if (name.endsWith('.svg')) return fs.statSync(file).size>0;
  const handle=fs.openSync(file), head=Buffer.alloc(12);
  fs.readSync(handle,head,0,12,0);
  fs.closeSync(handle);
  return head.toString('latin1',8)==='WEBP' || head.toString('latin1',1,4)==='PNG' || head[0]===0xff && head[1]===0xd8;
};

async function checkGuides(browser,root,lane,lanes) {
  const book=await open(browser,root+'editor/build.html','block');
  const all=await book.locator('#cards [data-id]').evaluateAll(cards=>cards.map(card=>card.dataset.id));
  assert.ok(all.length>60,'Every guide has its card');
  const ids=third ? all.filter((_,i)=>i%3===day) : all;
  let steps=0;
  for (const id of ids.filter((_,i)=>i%lanes===lane)) {
    await book.setViewportSize({width:1280,height:800});
    await book.locator('#cards [data-id="'+id+'"]').dispatchEvent('click');
    assert.ok((await book.locator('#summary').textContent()).trim(),id+' has a summary');
    await book.locator('#startBuild').click();
    const seen=await book.evaluate(walk);
    assert.ok(seen.length,id+' has steps');
    // Short notes on an original guide need no picture.
    assert.deepEqual(seen.filter(step=>!step.words || !step.pictures.every(isPicture) ||
      !step.pictures.length && !step.label.startsWith('Note')).map(step=>step.label),[],id);
    await book.evaluate(()=>Promise.all([...document.querySelectorAll('#workshop img')].filter(img=>img.getClientRects().length).map(img=>img.decode())));
    steps+=seen.length;
    await book.setViewportSize({width:390,height:844});
    assert.ok(await book.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),id+' fits a phone');
    await book.locator('#list').click();
  }
  await book.context().close();
  return [ids.length,steps];
}

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const root='http://127.0.0.1:'+server.address().port+'/', browser=await chromium.launch(), lanes=4;
  try {
    await checkEditor(browser,root);
    const parts=await Promise.all([...Array(lanes).keys()].map(lane=>checkGuides(browser,root,lane,lanes)));
    assert.deepEqual([missing,errors],[[],[]]);
    console.log('Editor, '+parts[0][0]+' guides and '+parts.reduce((sum,[,steps])=>sum+steps,0)+' steps opened.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exit(1);});
