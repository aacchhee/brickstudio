'use strict';
// node report/test-form.cjs, after the build. The published page and the real service, with GitHub played here. Nothing is sent.
const {chromium}=require('../studio/node_modules/playwright');
const {generateKeyPairSync}=require('node:crypto');
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const pages=path.join(__dirname,'../studio/dist/editor');
const models=process.env.EV3_MODELS_SOURCE || path.join(__dirname,'../.deps/ev3-models');
const SERVICE='https://reports.example/', GUIDE='https://guide.example/';
const {privateKey:key}=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs1',format:'pem'}});
let issues=[], mode='ok', release;
globalThis.fetch=async(url,{method,body}={})=>{
  if (url.startsWith('https://raw.githubusercontent.com/')) {
    const file=path.join(models,url.split('/main/')[1]);
    return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response('',{status:404});
  }
  if (url.endsWith('/installation')) return Response.json({id:1,app_slug:'guide-reports'});
  if (url.includes('/access_tokens')) return Response.json({token:'t'});
  if (method==='GET') return Response.json(issues.slice(-40).reverse());
  issues.push({...JSON.parse(body),created_at:new Date().toISOString(),user:{login:'guide-reports[bot]'},html_url:'https://github.com/aacchhee/ev3-models/issues/'+(issues.length+1)});
  return Response.json(issues.at(-1));
};
const texts={failed:/^No answer came/,busy:/^Many reports/,trouble:/^The report did not get through/,sent:/^Thank you/};
(async()=>{
  const {handle}=await import('./service.js');
  const browser=await chromium.launch(), book=await browser.newPage({viewport:{width:1280,height:900}}), errors=[];
  book.on('pageerror',error=>errors.push(error.message));
  // The page as it is built, with an address in it.
  const switchedOn=()=>{
    const page=fs.readFileSync(path.join(pages,'build.html'),'utf8');
    assert.equal(page.split("const REPORTS='").length,2);
    return page.replace(/const REPORTS='[^']*'/,"const REPORTS='"+SERVICE+"'");
  };
  await book.route(GUIDE+'**',route=>{
    const file=path.join(pages,decodeURIComponent(new URL(route.request().url()).pathname));
    if (!fs.existsSync(file)) return route.fulfill({status:404});
    if (!file.endsWith('build.html')) return route.fulfill({path:file});
    return route.fulfill({contentType:'text/html',body:switchedOn()});
  });
  const serve=async route=>{
    const now=mode;
    if (now==='silent') return;
    if (now==='held') await new Promise(done=>{ release=done; });
    if (now==='offline') return route.abort();
    if (now==='portal') return route.fulfill({status:200,contentType:'text/html',headers:{'access-control-allow-origin':'*'},body:'<html>Log in'});
    const answer=await handle(new Request(SERVICE,{method:'POST',body:route.request().postData()}),
      {app:{id:'a',key:now==='trouble' ? 'no key' : key},free:()=>now!=='busy'});
    if (now==='lost') return route.abort();
    return route.fulfill({status:answer.status,headers:Object.fromEntries(answer.headers),body:await answer.text()});
  };
  await book.route(SERVICE,serve);
  const at=id=>book.locator(id), note=at('#reportNote'), send=at('#reportSend'), state=at('#reportState');
  const close=()=>at('#closeReport').click(), says=word=>state.filter({hasText:texts[word]}).waitFor({timeout:5000});
  const github=async()=>new URL(await at('#reportOpen').getAttribute('href')).searchParams;
  const open=async id=>{
    if (await at('#list').isVisible()) await at('#list').click();
    await book.locator('#cards [data-id='+id+']').first().dispatchEvent('click');
  };
  await book.goto(GUIDE+'build.html');
  await at('#lang').selectOption('en');
  await open('bobb3e');

  // An answer that comes late belongs to the report that was sent, not to the one that is open by then.
  await at('#problem').click();
  assert.equal(await send.isDisabled(),true);
  await note.fill('first');
  mode='held';
  await send.click();
  // While it is on its way nothing can be changed or sent again.
  assert.equal(await state.textContent(),'Sending…');
  for (const field of [note,send,at('#reportTicks input').first(),at('#reportStep select')]) assert.equal(await field.isDisabled(),true);
  await close();
  await at('#builtIt').click();
  assert.equal(await state.textContent(),'');
  await note.fill('second');
  assert.equal(await send.isDisabled(),false);
  await close();
  await at('#problem').click();
  assert.deepEqual([await state.textContent(),await note.inputValue(),await send.isDisabled()],['Sending…','first',true]);
  await close();
  await at('#builtIt').click();
  const answered=book.waitForResponse(SERVICE);
  release();
  await answered;
  await book.evaluate(()=>new Promise(done=>setTimeout(done,100)));
  assert.deepEqual([await state.textContent(),await note.inputValue(),await send.isDisabled()],['','second',false]);
  mode='ok';
  await send.click();
  await says('sent');
  assert.deepEqual(issues.map(({title})=>title),['Problem: bobb3e · overview','Built: bobb3e']);
  assert.equal(await state.locator('a').getAttribute('href'),'https://github.com/aacchhee/ev3-models/issues/2');
  await close();
  for (const kind of ['#builtIt','#problem']) {
    await at(kind).click();
    assert.deepEqual([await state.textContent(),await note.inputValue(),await send.isDisabled()],['','',true]);
    await close();
  }

  // Whatever goes wrong, the words stay, GitHub's own form gets them too, and the same report never becomes two issues.
  issues=[];
  await at('#problem').click();
  await at('#reportTicks input').nth(1).check();
  await note.fill('Der Stift <b>klemmt</b> & ё');
  await at('#reportStep select').selectOption('12');
  for (const [now,word] of [['offline','failed'],['portal','failed'],['busy','busy'],['trouble','trouble'],['lost','failed']]) {
    mode=now;
    await send.click();
    await says(word);
    assert.equal(await send.evaluate(button=>button===document.activeElement),true,now);
    await close();
    await at('#problem').click();
    await says(word);
    assert.deepEqual([await note.inputValue(),await at('#reportTicks input').nth(1).isChecked(),await at('#reportStep select').inputValue(),await send.isDisabled()],
      ['Der Stift <b>klemmt</b> & ё',true,'12',false],now);
    assert.match((await github()).get('body'),/\n\nDer Stift <b>klemmt<\/b> & ё\n\n/);
  }
  assert.equal(issues.length,1);
  mode='ok';
  await send.click();
  await says('sent');
  assert.equal(issues.length,1);
  await close();
  // Other words are another report.
  await at('#problem').click();
  await note.fill('one');
  mode='lost';
  await send.click();
  await says('failed');
  await note.fill('two');
  mode='ok';
  await send.click();
  await says('sent');
  assert.deepEqual(issues.slice(1).map(({body})=>body.split('```')[1]),['text\none\n','text\ntwo\n']);
  await close();
  // What was never sent is still there after closing, and stays with the step it was written for.
  const steps=at('#reportStep select'), tick=n=>at('#reportTicks input').nth(n);
  await at('#startBuild').click();
  await at('#stepNumber').selectOption('4');
  await at('#problem').click();
  assert.equal(await steps.inputValue(),'5');
  await tick(2).check();
  await note.fill('later');
  await close();
  await at('#stepNumber').selectOption('6');
  await at('#problem').click();
  assert.deepEqual([await note.inputValue(),await steps.inputValue(),await tick(2).isChecked()],['later','5',true]);
  // The same after a failed sending and one more letter.
  mode='offline';
  await send.click();
  await says('failed');
  await note.press('End');
  await book.keyboard.type('!');
  await close();
  await at('#problem').click();
  assert.deepEqual([await note.inputValue(),await steps.inputValue(),await tick(2).isChecked()],['later!','5',true]);
  mode='ok';
  await send.click();
  await says('sent');
  assert.match(issues.at(-1).title,/ · step 5$/);
  assert.match(issues.at(-1).body,/- \[x\] The parts list is wrong/);
  await close();
  // An emptied form starts again at the step on the screen.
  await at('#problem').click();
  assert.equal(await steps.inputValue(),'7');
  await steps.selectOption('3');
  await close();
  await at('#problem').click();
  assert.equal(await steps.inputValue(),'7');
  await note.fill('silence');

  // Without any answer the form gives up after 20 seconds, here shortened.
  await book.evaluate(()=>{ const real=AbortSignal.timeout; AbortSignal.timeout=wait=>{ window.waited=wait; AbortSignal.timeout=real; return AbortSignal.timeout(300); }; });
  mode='silent';
  await send.click();
  await says('failed');
  assert.equal(await book.evaluate(()=>window.waited),20000);
  assert.equal(await send.isDisabled(),false);
  mode='ok';

  // Every button can be reached on a zoomed page, in every language.
  const hidden=[];
  for (const lang of ['ru','nb','de','en']) {
    await close();
    await at('#lang').selectOption(lang);
    await at('#problem').click();
    for (const [width,height] of [[360,640],[390,844],[768,1024],[1024,768],[1366,768],[1280,900],[1920,1080]]) {
      await book.setViewportSize({width,height});
      for (const size of [100,120,150,180,200,250,300]) {
        const lost=await book.evaluate(size=>{
          zoom(size);
          const lost=['closeReport','reportNote','reportSend','reportOpen'].filter(id=>{
            el(id).scrollIntoView({block:'nearest'});
            const {left,right,top,bottom}=el(id).getBoundingClientRect(), {offsetWidth:w,clientWidth:c,scrollWidth:s}=el('report');
            return top<-1 || bottom>innerHeight+1 || left<-1 || right>innerWidth+1 || s>c+1;
          });
          return lost.join();
        },size);
        if (lost) hidden.push([lang,width,height,size,lost].join(' '));
      }
      await book.evaluate(()=>zoom(100));
    }
    await book.setViewportSize({width:1280,height:900});
  }
  assert.deepEqual(hidden,[]);
  await note.fill('');
  await close();

  // Every version and every part of a guide: the service knows it, links files that exist and counts as the page does.
  const all=await book.evaluate(()=>items.flatMap(item=>item.profiles.flatMap(profile=>
    (profile.guide || !item.modules ? [null] : [item.id,...Object.keys(item.modules).map(part=>item.id+'/'+part)]).map(part=>[item.id,profile.id,part]))));
  assert.ok(all.length>60);
  for (const [item,robot,part] of all) {
    issues=[];
    const [own,notes]=await book.evaluate(([item,robot,part])=>{
      selected=items.find(({id})=>id===item);
      version=robot;
      options('module',[[part || item,part || item]],part || item);
      show();
      if (el('stepNumber').options.length) el('startBuild').click();
      openReport('problem');
      el('reportTicks').querySelector('input').click();
      return [el('reportOpen').href,onlyNotes()];
    },[item,robot,part]);
    await send.click();
    await says('sent').catch(async()=>assert.fail([item,robot,part,await state.textContent()].join(' ')));
    const {title,body}=issues[0], place=/ · (?:(?:step|note) \d+|overview)$/;
    assert.equal(title,'Problem: '+robot+new URL(own).searchParams.get('title').match(place)[0],robot);
    assert.equal(/ · step /.test(title) && notes,false,robot);
    const folder=body.match(/\/tree\/main\/robots\/([a-z0-9-]+)\)/)[1];
    assert.ok(new URL(own).searchParams.get('body').includes('/robots/'+folder+'\n'),robot);
    assert.ok(fs.existsSync(path.join(models,'robots',folder,'robot.json')),folder);
    await close();
  }

  // The apps show the page in their closed frame. The form appears there only when the frame lets the report out.
  const frame=fs.readFileSync(path.join(__dirname,'../studio/reader-frame.js'),'utf8');
  const opened="; base-uri ";
  assert.equal(frame.split(opened).length,2);
  for (const [address,shown] of [[null,false],['https://elsewhere.example',false],[SERVICE.slice(0,-1),true]]) {
    const app=await browser.newPage({viewport:{width:1024,height:768}});
    await app.route('**/*',route=>{
      const {hostname,pathname}=new URL(route.request().url());
      const script=address ? frame.replace(opened,'; connect-src '+address+opened) : frame;
      if (route.request().url()===SERVICE) return serve(route);
      if (hostname!=='guide.example') return route.fulfill({status:404});
      if (pathname==='/frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><script>'+script+'</script>'});
      return route.fulfill({contentType:'text/html',body:'<!doctype html><script>addEventListener("message",event=>{ if (event.data.guide==="load") event.source.postMessage({html:window.page},"*"); })</script>'});
    });
    await app.goto(GUIDE+'app.html');
    await app.evaluate(html=>{
      window.page=html;
      document.body.innerHTML='<iframe sandbox="allow-scripts" src="/frame.html?app=1&lang=en" style="width:1000px;height:740px"></iframe>';
    },switchedOn());
    const inside=app.frameLocator('iframe');
    await inside.locator('#cards [data-id=bobb3e]').first().dispatchEvent('click');
    await inside.locator('#problem').click();
    assert.equal(await inside.locator('#reportOpen').isVisible(),true);
    assert.equal(await inside.locator('#reportSend').isVisible(),shown,String(address));
    assert.match(await inside.locator('#reportHelp').textContent(),shown ? /^Do you have a GitHub account/ : /^Tick what fits/);
    if (shown) {
      issues=[];
      await inside.locator('#reportTicks input').first().check();
      await inside.locator('#reportSend').click();
      await inside.locator('#reportState').filter({hasText:texts.sent}).waitFor({timeout:5000});
      assert.match(issues[0].body,/^Sent from the app,/);
    }
    await app.close();
  }
  assert.deepEqual(errors,[]);
  await browser.close();
  console.log('The report form works with the service: '+all.length+' versions and parts.');
})().catch(error=>{ console.error(error); process.exit(1); });
