'use strict';
const {chromium}=require('../studio/node_modules/playwright');
const assert=require('node:assert/strict');
const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
function fakeBluetooth() {
  const state = window.link={ports:[126,7,7,8,16,32,29,30],commands:[],starts:0,writes:0,tones:0,corrupt:false,file:[],pending:[],
    running:false,identifications:0,stops:0,stopChecks:0,monitors:0,overlaps:0};
  let mayStop=false;
  function respond(frame) {
    if (state.pending.length) {state.overlaps++;throw Error('overlapping serial exchanges');}
    const counter=frame.slice(2,4);
    const identified=mayStop;
    mayStop=false;
    let body;
    state.commands.push(frame[4]);
    if (frame[4]===0) {
      const size=frame[5]+256*(frame[6]&3);
      if (size===9 && state.dropBattery) {state.pending.push(null);return;}
      if (size===9) body=[2,0,0,0,0,0,0,0,0,93];
      else if (size===16) {
        const expected=[16,17,18,19,0,1,2,3].flatMap((address,i)=>[0x99,5,0,address,96+2*i,97+2*i]);
        if (frame.slice(7).join()!==expected.join()) throw Error('expected only GET_TYPEMODE');
        body=[2,...state.ports.flatMap(type=>[type,0])];
      }
      else if (size===0 && frame[7]===0x94 && frame[8]===1) {
        if (state.refuseTone) body=[4];
        else {
          state.tones++;
          state.holdingReply=state.holdTone;
          state.holdTone=false;
          body=[2];
        }
      }
      else if (size===0 && frame[7]===0x94 && frame[8]===0) {
        state.silenced=true;
        body=[2];
      }
      else if (size===0 && frame[7]===0x02) {
        const stop=[0x02,1,0xa3,0,15,0,0x94,0]; // Stop user slot, four motors and sound.
        if (!identified || frame.slice(7).join()!==stop.join()) throw Error('invalid lesson stop');
        state.stops++;
        state.running=false;
        body=[2];
      }
      else if (size===1) {
        const start=new TextDecoder().decode(Uint8Array.from(frame)).includes('Lesson.rbf');
        if (start) {state.starts++;state.poll=0;state.running=true;}
        body=[2,state.running||state.busySlot?16:64];
      } else if (size===6) {
        const idle=[0x0c,0x16,1,0x60,0xa9,0,15,0x61,
          ...[0,1,2,3].flatMap(port=>[0xa8,0,port,0x62+port,0x40])];
        if (frame.slice(7).join()!==idle.join() || state.running || state.busySlot) throw Error('expected stopped slot and four idle motors');
        state.stopChecks++;
        body=[2,64,0,0,0,0,0];
      } else if (size===8 && frame[7]===0xc5) {
        body=[2,112,23,0,0,...(state.full?[0,0,0,0]:[136,19,0,0])];
      } else if (size===8 || size===10) {
        if (state.busySlot) body=[2,16,1,0,0,0,0,0,0]; // The slot belongs to another program.
        else if (state.running && state.keepRunning) body=[2,16,1,0,0,73,0,0,0];
        else if (state.running && !state.backPressed && !state.poll++) body=[2,16,1,0,0,73,state.steps||3,0,1];
        else {state.running=false;body=[2,64,0,0,0,0,0,0,0];}
        if (size===8) {
          state.identifications++;
          mayStop=body[1]===16 && body[5]===73;
        } else {
          state.monitors++;
          state.holdingReply=state.holdRunningPoll && state.running;
          state.holdRunningPoll=false;
          body.push(0,0);
        }
      } else throw Error('unexpected direct command');
    } else {
      const code=frame[5];
      const text=at=>new TextDecoder().decode(Uint8Array.from(frame.slice(at,-1)));
      const read=data=>[8,data.length&255,data.length>>8,0,0,1,...data];
      let result;
      if (code===0x99) {
        let file=state.file.length?'0'.repeat(32)+' '+state.file.length.toString(16)+' Lesson.rbf\n':'';
        for (const [key,value] of Object.entries(state.recordings||{})) file+='0'.repeat(32)+' '+value.length.toString(16)+' '+key+'\n';
        result=read(Array.from(new TextEncoder().encode(text(8)==='../prjs'?'PyRBF/\n':file)));
      }
      else if (code===0x92 && text(10)==='../prjs/PyRBF/Lesson.rbf') result=[0,1];
      else if (code===0x93) {state.writes++;state.file=frame.slice(7);result=[8,1];}
      else if (code===0x94) result=read(state.recordings?.[text(8).split('/').pop()] || (state.corrupt?[0]:state.file));
      else throw Error('unexpected filesystem command');
      body=[3,code,...result];
    }
    const packet=Uint8Array.from([(body.length+2)&255,(body.length+2)>>8,...counter,...body]);
    state.pending.push(packet.slice(0,1),packet.slice(1,4),packet.slice(4));
  }
  const serial = new EventTarget();
  serial.requestPort = async opts => {
    if(opts.filters[0].bluetoothServiceClassId!==0x1101)throw Error('wrong service');
    if (state.refusePicker) throw new DOMException('No port selected','NotFoundError');
    if (state.denyPicker) throw new DOMException('Permission denied','NotAllowedError');
    state.poll=0;
    let dropped=false;
    const port={open(){if (state.refuseOpen) throw new DOMException('Offline test','NetworkError');},close(){state.closes=(state.closes||0)+1;},
      writable:{getWriter(){return {write(bytes){if (dropped) throw Error('serial disconnected');respond(Array.from(bytes));},abort(){},releaseLock(){}};}},
      readable:{getReader(){return {read:async()=>{
        if (state.holdingReply) await new Promise(resolve=>{
          state.releasePoll=()=>{state.releasePoll=null;state.holdingReply=false;resolve();};
        });
        const value=state.pending.shift();
        return dropped || !value ? {done:true} : {value};
      },cancel(){state.pending.length=0;state.releasePoll?.();},releaseLock(){}};}}
    };
    state.disconnect=()=>{
      dropped=true;
      const event=new Event('disconnect');
      Object.defineProperty(event,'target',{value:port});
      serial.dispatchEvent(event);
    };
    return port;
  };
  Object.defineProperty(navigator,'serial',{value:serial});
}
const site=path.resolve('build/quarto/_site');
const types={'.webp':'image/webp','.png':'image/png','.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.wasm':'application/wasm','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
const prefix='/brickstudio/';
const guideFiles=JSON.parse(fs.readFileSync(path.join(site,'editor/guide-resources.json'),'utf8'));
let missingPicture=prefix+'editor/'+guideFiles[0], edition=0;
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if (url.pathname==='/favicon.ico') {res.writeHead(204);res.end();return;}
  if (url.pathname===missingPicture) {res.writeHead(404);res.end();return;}
  if (!url.pathname.startsWith(prefix)) {res.writeHead(404);res.end();return;}
  const file=path.resolve(site,decodeURIComponent(url.pathname.slice(prefix.length))+(url.pathname.endsWith('/')?'index.html':''));
  if (!file.startsWith(site+path.sep) || !fs.existsSync(file)) {res.writeHead(404); res.end();console.log('missing',req.url);return;}
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
  if (edition && url.pathname===prefix+'coi-serviceworker.js') {
    res.end(fs.readFileSync(file,'utf8').replace(/const revision="([a-f0-9]+)"/,`const revision="$1-test-${edition}"`));
    return;
  }
  fs.createReadStream(file).pipe(res);
});

// The two rovers are written as Quarto pages: chapters with steps, each with its page and its words.
function rover(id) {
  return fs.readFileSync('studio/guides/lessons/_'+id+'.qmd','utf8').split(/^:+ \{\.chapter /m).slice(1).map(chapter=>({
    service:chapter.startsWith('data-service'),
    steps:[...chapter.matchAll(/^\[(\[[\s\S]*?)\]\{\.step data-step="(\d+)" data-page="(\d+)"[^}]*\}$/gm)].map(([,words,number,page])=>({
      number:Number(number), page:Number(page), words:Object.fromEntries([...words.matchAll(/\[([\s\S]*?)\]\{lang="(\w\w)"\}/g)]
        .map(([,text,lang])=>[lang,text.replace(/<br>/g,'').replace(/\s+/g,'')]))
    }))
  }));
}

// The card opens the version that has come furthest. These checks read the author's own pages.
async function openOriginal(book) {
  await book.locator('[data-id="simple-sugo"]').dispatchEvent('click');
  await book.locator('#variantsTab').click();
  await book.locator('[data-version="simple-sugo"]').click();
}

// A language chosen while the editor still loads, as on a slow school network, stays chosen.
async function checkEarlyLanguage(browser,root) {
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});
  try {
    const page=await context.newPage();
    let release;
    const held=new Promise(resolve=>{release=resolve;});
    await page.route('**/editor/compiler.zip',async route=>{await held;await route.continue();});
    await page.goto(root+'?view=guides',{waitUntil:'commit'});
    const book=page.frameLocator('#buildFrame');
    await book.locator('#cards .grid>button').first().waitFor();
    await page.locator('#siteLanguage:visible, #buildFrame').first().waitFor();
    if (await page.locator('#siteLanguage').isVisible()) await page.locator('#siteLanguage').selectOption('ru');
    else await book.locator('#lang').selectOption('ru');
    release();
    await page.frameLocator('#studioFrame').locator('#play:enabled').waitFor({state:'attached',timeout:60000});
    await page.waitForTimeout(1000);
    assert.equal(await book.locator('html').getAttribute('lang'),'ru');
    assert.equal(await page.locator('#siteLanguage').inputValue(),'ru');
    assert.equal(await page.frameLocator('#studioFrame').locator('html').getAttribute('lang'),'ru');
    // The bar stands before its script has arrived. A choice made there holds too.
    const early=await context.newPage();
    let start;
    const script=new Promise(resolve=>{start=resolve;});
    await early.route('**/boot.js',async route=>{await script;await route.continue();});
    await early.goto(root+'?lang=en',{waitUntil:'commit'});
    await early.locator('#siteLanguage').selectOption('de');
    start();
    await early.locator('html[lang=de]').waitFor();
    await early.frameLocator('#studioFrame').locator('html[lang=de]').waitFor();
    await early.frameLocator('#buildFrame').locator('html[lang=de]').waitFor({state:'attached'});
    assert.equal(await early.evaluate(()=>localStorage.getItem('lesson-language')),'de');
  } finally {await context.close();}
}

// A page opened on Build guides loads the editor unseen. Firefox then measures texts in 10px sans-serif.
async function checkBlockWidths(browser,root) {
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  page.setDefaultTimeout(30000);
  try {
    await page.addInitScript(()=>{
      const {set,get} = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype,'font');
      Object.defineProperty(CanvasRenderingContext2D.prototype,'font',{get,set(value) {
        set.call(this,document.documentElement.getClientRects().length ? value : '10px sans-serif');
      }});
      // A frame that starts hidden reports no width.
      const width = Object.getOwnPropertyDescriptor(window,'innerWidth').get;
      Object.defineProperty(window,'innerWidth',{get:()=>document.documentElement?.getClientRects().length ? width.call(window) : 0});
    });
    await page.goto(root+'?view=guides');
    // The first visit loads the page a second time.
    await page.waitForFunction(()=>navigator.serviceWorker.controller && crossOriginIsolated,null,{timeout:60000});
    await page.frameLocator('#studioFrame').locator('#play:enabled').waitFor({state:'attached'});
    const app = await (await page.locator('#studioFrame').elementHandle()).contentFrame();
    // Each text ends inside its block and before a value that stands in the same row.
    const tight = () => app.evaluate(()=>{
      const box = node => node.getBoundingClientRect(), of = node => node.closest('.blocklyBlock');
      const paths = [...document.querySelectorAll('.blocklyBlockCanvas .blocklyBlock>.blocklyPath')];
      return [...document.querySelectorAll('.blocklyBlockCanvas .blocklyText')].filter(text=>{
        const {left,right,top,bottom,width} = box(text), block = of(text);
        return width<2 || right>box(block.querySelector(':scope>.blocklyPath')).right || paths.some(path=>{
          const other = box(path);
          return of(path)!==block && block.contains(path) && other.left>left && other.top<bottom && other.bottom>top && right>other.left;
        });
      }).map(text=>text.textContent);
    });
    const settled = async () => { await page.waitForTimeout(700); return tight(); };
    await page.click('#tabset-1-1-tab');
    assert.deepEqual(await settled(),[]);
    // The program stands one cell of the grid away from the palette, as when the editor opens in view.
    assert.ok(await app.evaluate(()=>document.querySelector('.blocklyBlockCanvas .blocklyPath').getBoundingClientRect().left-
      document.querySelector('.blocklyToolbox').getBoundingClientRect().right)>19);
    for (const [width,height] of [[1920,1080],[820,1180],[390,844]]) {
      await page.setViewportSize({width,height});
      assert.deepEqual(await settled(),[],String(width));
    }
  } finally { await page.close(); }
}
// Translations can push a dropdown beneath the scrollbar on a narrow phone.
// Tap where a student sees the field, without scrolling the workspace first.
async function checkPhoneMenus(browser,root) {
  const page = await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true});
  try {
    await page.addInitScript(fakeBluetooth);
    await page.goto(root);
    await page.waitForSelector('#siteState.ready',{timeout:60000});
    const app = page.frames().find(frame=>frame.url().includes('editor/index.html'));
    await app.waitForSelector('#play:enabled');
    // Some phones render a play character as a bright orange emoji.
    assert.ok(await app.locator('#play').evaluate(button=>{
      const symbol=button.querySelector('svg[aria-hidden="true"] path');
      return symbol && getComputedStyle(symbol).fill===getComputedStyle(button).color;
    }));
    await app.evaluate(()=>editor.load([{op:'start',args:[],body:[
      {op:'motor_to',args:['D',-80,15]}, {op:'wait_distance',args:[4,'<=',5,'cm']}
    ]}]));
    for (const language of ['nb','ru','de','en']) {
      await page.selectOption('#siteLanguage',language);
      await app.waitForFunction(id=>document.documentElement.lang===id && !busy,language);
      await page.waitForTimeout(300);
      assert.ok(await app.evaluate(()=>{
        const bounds=id=>document.getElementById(id).getBoundingClientRect();
        const play=bounds('play'), stop=bounds('stopRobot');
        return stop.width>0 && stop.left>=play.right && stop.right<=innerWidth &&
          stop.top<play.bottom && stop.bottom>play.top;
      }),language+' Stop fits beside Run at 360px');
      for (const name of ['MODE','UNIT','VALUE']) {
        const point = await app.evaluate(name=>{
          const [motor] = editor.workspace.getBlocksByType('ev_motor_to');
          const port = editor.workspace.getBlocksByType('ev_wait_distance')[0].getInputTargetBlock('A0');
          const field = (name==='VALUE' ? port : motor).getField(name);
          const box = field.getSvgRoot().getBoundingClientRect();
          return {x:box.x+box.width/2,y:box.y+box.height/2};
        },name);
        const frame = await page.locator('#studioFrame').boundingBox();
        assert.ok(point.x>0 && point.x<frame.width-15,language+' '+name+' needs room beside the scrollbar');
        await page.touchscreen.tap(frame.x+point.x,frame.y+point.y);
        const menu = app.locator('.blocklyDropDownDiv:visible .blocklyMenuItem');
        await menu.first().waitFor({timeout:3000});
        assert.equal(await menu.count(),name==='VALUE' ? 4 : 2,language+' '+name);
        // Choose the current item by touch. Keyboard focus may still be in
        // the host frame while the mobile dropdown is opening.
        await app.locator('.blocklyDropDownDiv:visible [aria-selected="true"]').tap();
        await menu.first().waitFor({state:'hidden',timeout:3000});
      }
    }
    await checkRobotStop(app);
  } finally { await page.close(); }
}

async function checkRobotStop(app) {
  const play=app.locator('#play'), stop=app.locator('#stopRobot'), footer=app.locator('footer');
  const status = text => footer.filter({hasText:text}).waitFor();
  const ready = () => app.waitForFunction(()=>!busy);
  const connect = async () => {
    await app.locator('#connect').tap();
    await app.locator('#connect[aria-label*="93%"]').waitFor();
    await ready();
    assert.equal(await stop.isEnabled(),true);
  };
  const exchanges = () => app.evaluate(()=>[link.starts,link.stops,link.stopChecks,link.overlaps]);
  assert.equal(await stop.isVisible(),true);
  assert.equal(await stop.isDisabled(),true);
  assert.equal(await app.getByRole('button',{name:'Stop robot',exact:true}).isVisible(),true);
  await connect();
  // Stop is harmless when the slot is empty or belongs to someone else.
  for (const busySlot of [false,true]) {
    await app.evaluate(busySlot=>{link.busySlot=busySlot;},busySlot);
    const checked=await app.evaluate(()=>link.identifications);
    await stop.tap();
    await app.waitForFunction(count=>link.identifications===count+1,checked);
    await status(/^No Studio program is running on the EV3\.$/);
    assert.deepEqual(await exchanges(),[0,0,0,0]);
  }
  await app.evaluate(async()=>{
    const {program}=await send('convert',{source:'while True:\n    robot.wait(1)'});
    editor.load(program);
    link.busySlot=false;
    link.keepRunning=true;
    link.holdRunningPoll=true;
  });
  await play.tap();
  await app.waitForFunction(()=>busy && Boolean(link.releasePoll));
  const monitored=await app.evaluate(()=>link.monitors);
  assert.equal(await stop.isEnabled(),true);
  await stop.tap();
  await status(/^Stopping… .*press Back on the EV3/i);
  assert.deepEqual(await exchanges(),[1,0,0,0]);
  await app.evaluate(()=>link.releasePoll());
  await status(/^Stopped on the EV3\.$/);
  await ready();
  assert.equal(await footer.textContent(),'Stopped on the EV3.');
  assert.deepEqual(await exchanges(),[1,1,1,0]);
  assert.equal(await app.evaluate(()=>link.monitors),monitored,'Stop interrupts monitoring before another poll is sent');

  // A forever program can still run after Studio finishes its initial watch.
  await play.tap();
  await app.waitForFunction(()=>!busy && link.running && link.starts===2);
  await stop.tap();
  await status(/^Stopped on the EV3\.$/);
  assert.deepEqual(await exchanges(),[2,2,2,0]);
  await ready();

  // A real disconnect on a pending exchange must never report an unconfirmed stop as success.
  await app.evaluate(()=>{link.holdRunningPoll=true;});
  await play.tap();
  await app.waitForFunction(()=>busy && Boolean(link.releasePoll));
  await stop.tap();
  await status(/^Stopping… .*press Back on the EV3/i);
  await app.evaluate(()=>link.disconnect());
  await status(/^Press Back on the EV3/i);
  await ready();
  assert.match(await footer.textContent(),/Press Back on the EV3/i);
  assert.equal(await footer.evaluate(node=>node.classList.contains('error')),true);
  assert.equal(await stop.isDisabled(),true);
  assert.deepEqual(await exchanges(),[3,2,2,0]);

  // Pressing Back on the disconnected brick clears the old lesson before reconnecting.
  await app.evaluate(()=>{
    link.running=false;
    link.keepRunning=false;
    link.steps=1; // The new one-step lesson ends on step 1, the sample chime on step 3.
    editor.load([{op:'start',args:[],body:[{op:'wait',args:[0.1]}]}]);
  });
  if (await app.locator('#connecting').isVisible()) await app.locator('#connectionClose').tap();
  await connect();
  await play.tap();
  await app.waitForFunction(()=>!busy && link.starts===4);
  assert.deepEqual(await exchanges(),[4,2,2,0],'reconnecting leaves no stale stop or repeated start');
  assert.equal(await footer.evaluate(node=>node.classList.contains('error')),false);
}

async function checkFirstMobileConnection(browser,root) {
  const page = await browser.newPage({viewport:{width:780,height:335},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(18000);
  page.on('dialog',dialog=>dialog.accept());
  try {
    await page.addInitScript(fakeBluetooth);
    await page.addInitScript(()=>{
      if (window!==top || sessionStorage.getItem('setupReleased')) return;
      const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
      const gate = new Promise(resolve=>{
        window.finishConnectionSetup = ()=>{
          sessionStorage.setItem('setupReleased','1');
          resolve();
        };
      });
      navigator.serviceWorker.register = async (...args)=>{
        await gate;
        return register(...args);
      };
    });
    await page.goto(root);
    const editor = page.frameLocator('#studioFrame');
    await editor.locator('#play:enabled').waitFor();
    assert.equal(await editor.locator('#tools').isVisible(),false);
    await editor.locator('header #connect').click();
    assert.match(await editor.locator('#reason').innerText(),/Keep this tab open and stay online/);
    assert.equal(await editor.locator('#connectionReload').isVisible(),false);
    const app = page.frames().find(frame=>frame.url().includes('editor/index.html'));
    assert.deepEqual(await app.evaluate(()=>link.commands),[]);
    await editor.locator('#connectionClose').click();

    const source = 'from robot import brick_lesson\n# Mobile setup check\n';
    await editor.locator('#menu').click();
    const chooser = page.waitForEvent('filechooser');
    await editor.locator('#open').click();
    await (await chooser).setFiles({name:'preserve.py',mimeType:'text/plain',buffer:Buffer.from(source)});
    await app.waitForFunction(()=>!busy);
    assert.equal(await editor.locator('#code').inputValue(),source);
    await editor.locator('header #connect').click();
    assert.match(await editor.locator('#reason').innerText(),/Keep this tab open and stay online/);
    await page.evaluate(()=>finishConnectionSetup());
    await editor.locator('#connectionReload:visible').waitFor({timeout:60000});
    assert.match(await editor.locator('#reason').innerText(),/Reload Brick Studio, then choose Connect EV3 again.*save your program/);
    assert.equal(await editor.locator('#code').inputValue(),source);
    assert.deepEqual(await app.evaluate(()=>link.commands),[]);
    await Promise.all([
      page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame()}),
      editor.locator('#connectionReload').click(),
    ]);
    await page.waitForFunction(()=>crossOriginIsolated,null,{timeout:60000});
    await editor.locator('#play:enabled').waitFor();
    assert.equal(await editor.locator('#code').inputValue(),source);
    const reloadedApp = page.frames().find(frame=>frame.url().includes('editor/index.html'));
    for (const [flag,reason] of [
      ['refusePicker',/Choose your EV3\. If it’s missing/],
      ['denyPicker',/Allow this site to connect to the EV3/],
      ['refuseOpen',/Make sure the EV3 is on/],
      ['dropBattery',/The EV3 didn’t answer.*iPhone\/iPad mode/]
    ]) {
      await reloadedApp.evaluate(key=>{link[key]=true;},flag);
      await editor.locator('header #connect').click();
      await editor.locator('#connecting:visible').waitFor();
      assert.match(await editor.locator('#reason').innerText(),reason);
      assert.equal(await editor.locator('#upload').isDisabled(),true);
      await editor.locator('#connectionClose').click();
      await reloadedApp.waitForFunction(()=>!busy);
      await reloadedApp.evaluate(key=>{link[key]=false;},flag);
    }
    await editor.locator('header #connect').click();
    await editor.locator('#connect[aria-label*="93%"]').waitFor();
    assert.equal(await editor.locator('header #play').isEnabled(),true);
    assert.equal(await editor.locator('#connecting').isVisible(),false);
    await checkTabletGuide(page,root);
  } finally {
    await page.context().close();
  }
}

// The apps enter the same site through a guide link. Rotate a touch screen while
// reading a specific variant, including the change of toolbar at higher zoom.
async function checkTabletGuide(page,root) {
  await page.goto(root+'editor/build.html?view=guides&robot=discovery-range&lang=ru');
  const book=page.frameLocator('#buildFrame');
  await book.locator('[data-version=discovery-range][aria-pressed=true]').waitFor({state:'attached'});
  await book.locator('#startBuild').tap();
  await book.locator('#stepNext').tap();
  const step=await book.locator('#stepNumber').inputValue();
  for (const [width,height] of [[600,960],[960,600],[820,1180],[1180,820]]) {
    await page.setViewportSize({width,height});
    const narrow=width<760;
    await (narrow?page.locator('#siteLanguage'):book.locator('header #lang')).waitFor();
    const menu=book.locator('#zoomMenu');
    if (narrow) await menu.tap();
    await book.locator('#more').tap();
    const percentage=await menu.isVisible()?menu:book.locator('#scale');
    assert.equal(await percentage.textContent(),'125%');
    if (!await book.locator('#scale').isVisible()) await menu.tap();
    await book.locator('#scale').tap();
    await book.locator('#ideasTab').tap();
    await book.locator('#projects').waitFor();
    await book.locator('#variantsTab').tap();
    await book.locator('[data-version=discovery-range][aria-pressed=true]').waitFor();
    await book.locator('#buildTab').tap();
    assert.equal(await book.locator('#stepNumber').inputValue(),step);
    await book.locator('#sure summary').tap();
    await book.locator('#why').waitFor();
    await book.locator('#sure summary').tap();
    assert.ok(await book.locator('html').evaluate(root=>root.scrollWidth<=innerWidth+1),String(width));
  }
}

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const root='http://127.0.0.1:'+server.address().port+prefix;
  const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  try {
    const unexpected=[];
    const context=await browser.newContext({viewport:{width:1250,height:800}});
    const page=await context.newPage();
    page.setDefaultTimeout(18000);
    page.on('console',msg=>{if (['error','warning'].includes(msg.type()))console.log(msg.type(),msg.text().slice(0,280),msg.location().url?.slice(0,120))});
    page.on('pageerror',e=>unexpected.push(e.message.slice(0,250)));
    const dialogs=[];
    page.on('dialog',d=>{dialogs.push(d.message());d.accept();});
    page.on('request',r=>{if (/^https?:/.test(r.url()) && !r.url().startsWith(root)) unexpected.push(r.url().slice(0,128));});
    page.on('requestfailed',r=>console.log('failed',r.url(),r.failure()?.errorText));
    await page.addInitScript(fakeBluetooth);
    await page.goto(root);
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,null,{timeout:60000});
    await page.waitForFunction(()=>crossOriginIsolated,null,{timeout:60000});
    const editor=page.frameLocator('#studioFrame');
    // One lamp beside the guides names what is loading, then stays and turns green.
    const lamp=page.locator('.nav-tabs #siteState');
    await editor.locator('#play:enabled').waitFor({timeout:60000});
    await page.locator('#siteState.ready').waitFor({timeout:60000});
    assert.equal(await lamp.isVisible(),true);
    const app=page.frames().find(f=>f.url().includes('editor/index.html'));
    const click=async id=>{
      if (!await editor.locator('#'+id).isVisible()) await editor.locator('#menu').click();
      await editor.locator('#'+id).click();
      await app.waitForFunction(()=>!busy);
    };
    async function reloadOffline() {
      await new Promise(resolve=>{
        server.close(resolve);
        server.closeAllConnections();
      });
      await page.reload();
      await page.locator('.nav-link').filter({hasText:'Brick Studio'}).click();
      await page.setViewportSize({width:1250,height:800});
      await editor.locator('#play:enabled').waitFor({timeout:60000});
      assert.equal(await editor.locator('body').evaluate(()=>typeof window.CTMFilePicker?.pick),'function');
      await editor.locator('#compile').click();
      await editor.locator('footer').filter({hasText:'84 bytes'}).waitFor();
    }
    // The gear beside the globe opens the editor's AI settings.
    assert.equal(await editor.locator('#ai').isVisible(),false);
    await page.click('#siteAI');
    await editor.locator('#ai-feedback-settings[open]').waitFor();
    assert.equal(await editor.locator('#ai-feedback-settings-title').textContent(),'AI settings');
    await editor.locator('#ai-feedback-settings>.ai-feedback-button').click();
    const status=()=>editor.locator('footer').textContent();
    assert.equal(await page.locator('.nav-tabs .nav-link').count(),2);
    assert.equal(await editor.locator('#download').count(),0);
    assert.equal(await editor.locator('#open').innerText(),'Open code');
    assert.equal(await editor.locator('#save').innerText(),'Save code');
    await click('compile');
    assert.match(await status(),/84 bytes/);
    assert.equal(await app.evaluate(async()=>(await send('practice',active())).size),84);
    await click('simulate');
    assert.match(await editor.locator('#events').textContent(),/523 Hz.*784 Hz/);
    await editor.locator('#cue').filter({hasText:/523 Hz.*784 Hz/}).waitFor();
    assert.match(await editor.locator('#screen').getAttribute('aria-label'),/523 Hz.*784 Hz/);
    assert.deepEqual(await app.evaluate(()=>link.commands),[]);
    assert.equal(await editor.locator('#upload:disabled,#direct:disabled').count(),2);
    await click('mapPorts');
    assert.equal(await editor.locator('#scanPorts').isDisabled(),true);
    await editor.locator('#wireModel').selectOption('discovery');
    await editor.locator('#useGuide').click();
    assert.equal(await editor.locator('#wirePython').isVisible(),true);
    // The base build only has B and C. Never assume an accessory was fitted.
    const assignments=()=>editor.locator('#wireFields select').evaluateAll(rows=>rows.map(row=>row.value));
    assert.deepEqual(await assignments(),['','B','C','','','','']);
    assert.match(await editor.locator('#wirePython pre').textContent(),/medium_a = None[^]*color_3 = None/);
    await editor.locator('#wireFields [data-guide-port="3"]').selectOption('1');
    await editor.locator('#useGuide').click();
    assert.deepEqual(await assignments(),['','B','C','','','1','']);
    assert.deepEqual(await app.evaluate(()=>link.commands),[]);
    await editor.locator('#wireModel').selectOption('');
    await editor.locator('#closeWiring').click();
    await app.evaluate(()=>{
      if (!crossOriginIsolated) throw Error('Expected isolated editor');
      window.isolationDescriptor=Object.getOwnPropertyDescriptor(window,'crossOriginIsolated');
      Object.defineProperty(window,'crossOriginIsolated',{configurable:true,value:false});
    });
    await click('connect');
    assert.match(await editor.locator('#reason').innerText(),/Go online and open Brick Studio in its own tab/);
    assert.equal(await editor.locator('#connectionReload').isVisible(),false);
    await editor.locator('#connectionClose').click();
    await app.evaluate(()=>Object.defineProperty(window,'crossOriginIsolated',window.isolationDescriptor));
    assert.deepEqual(await app.evaluate(()=>link.commands),[]);
    await click('connect');
    console.log('connection',await status());
    assert.match(await editor.locator('#connect').getAttribute('aria-label'),/93%/);
    await app.evaluate(()=>showPanel(true));
    assert.equal(await editor.locator('aside .badge').textContent(),'Simulation');
    assert.equal(await editor.locator('#portGrid button').count(),8);
    assert.equal(await editor.locator('#portGrid .motor').count(),3);
    await editor.locator('[data-socket="3"]').click();
    assert.match(await editor.locator('#deviceName').innerText(),/color sensor/);
    await app.evaluate(()=>{
      const data=Array.from(new TextEncoder().encode('elapsed_ms,p3_light_pct\n0,45\n50,46\n'));
      link.recordings={'R260101010101.csv':data,'R260101010101.ok':[data.length,0,0,0,2,0,0,0],'R260101010102.csv':data};
    });
    await click('recordData');
    assert.equal(await editor.locator('#channels select').count(),7);
    assert.equal(await editor.locator('#savedRuns button:disabled').count(),1);
    const csvDownload=page.waitForEvent('download');
    await editor.locator('#savedRuns button:enabled').click();
    const csv=await csvDownload;
    assert.equal(csv.suggestedFilename(),'R260101010101.csv');
    assert.equal(fs.readFileSync(await csv.path(),'ascii'),'elapsed_ms,p3_light_pct\n0,45\n50,46\n');
    await app.waitForFunction(()=>!busy);
    await editor.locator('#channels select[name="3"]').selectOption('reflection');
    await app.evaluate(()=>{link.full=true;});
    await click('sampleData');
    assert.match(await editor.locator('#dataMessage').innerText(),/Free up space on the EV3/);
    assert.deepEqual(await app.evaluate(()=>[link.writes,link.starts]),[0,0]);
    await click('closeData');
    await app.evaluate(()=>{link.ports[3]=126;link.full=false;link.recordings={};});
    await click('readPorts');
    assert.equal(await editor.locator('#portGrid .motor').count(),2);
    await app.evaluate(()=>showPanel(false));
    await app.evaluate(()=>{link.busySlot=true;});
    await click('play');
    assert.match(await status(),/A program is already running/);
    assert.equal(await app.evaluate(()=>link.closes||0),0);
    assert.equal(await editor.locator('#connecting').isVisible(),false);
    if (process.argv.includes('--smoke')) {
      assert.deepEqual(await app.evaluate(()=>[link.writes,link.starts]),[0,0]);
      await reloadOffline();
      assert.deepEqual(unexpected,[]);
      console.log('Classroom compiler, simulation, simulated EV3 ports, CSV, busy-slot refusal and offline reload passed.');
      return;
    }
    await app.evaluate(()=>{link.busySlot=false;link.refuseTone=true;});
    await click('direct');
    assert.match(await status(),/The EV3 couldn’t follow/);
    assert.equal(await app.evaluate(()=>link.closes||0),0);
    await app.evaluate(()=>{link.refuseTone=false;});
    await click('direct');
    assert.equal(await app.evaluate(()=>link.tones),2,await status());
    // Hold the first tone reply so Stop signals the worker before the second tone.
    await app.evaluate(()=>{link.holdTone=true; $('direct').click();});
    await app.waitForFunction(()=>Boolean(link.releasePoll));
    await editor.locator('#stopRobot').click();
    await app.evaluate(()=>link.releasePoll());
    await app.waitForFunction(()=>!busy && !stopping);
    assert.deepEqual(await app.evaluate(()=>[link.tones,link.silenced,link.stops]),[3,true,0]);
    assert.equal(await status(),'Direct playback stopped.');
    assert.deepEqual(await app.evaluate(()=>link.file),[]);
    await click('upload');
    assert.equal(await app.evaluate(()=>link.file.length),84);
    assert.equal(await app.evaluate(()=>link.starts),0);
    await click('play');
    assert.equal(await status(),'Program finished on the EV3.');
    assert.equal(await app.evaluate(()=>link.starts),1);
    const bytes=Buffer.from(await app.evaluate(()=>link.file));
    const crypto=require('node:crypto');
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),'2b1cdc81fa8009c03c64d2a5ca385a6f59d9f777d1937d755c8017d38bf22499');
    await click('upload');
    assert.equal(await app.evaluate(()=>link.starts),1);
    assert.equal(await app.evaluate(()=>link.writes),1,'same program runs without another upload');
    await app.evaluate(()=>{link.file=[];});
    await click('play');
    assert.equal(await app.evaluate(()=>link.starts),2);
    assert.equal(await app.evaluate(()=>link.writes),2,'Run sends a missing program');
    await app.evaluate(()=>{link.file=[99];});
    await click('play');
    assert.equal(await app.evaluate(()=>link.starts),3);
    assert.equal(await app.evaluate(()=>link.writes),3,'Run updates a stale program');
    assert.deepEqual(dialogs,[]);
    // Back on the EV3 ends a program without a result. That is no error.
    await app.evaluate(()=>{link.backPressed=true;});
    await click('play');
    assert.match(await status(),/The program stopped on the EV3\./);
    assert.equal(await editor.locator('footer.error').count(),0);
    await app.evaluate(()=>{link.backPressed=false;link.corrupt=true;});
    await click('play');
    assert.equal(await app.evaluate(()=>link.starts),4);
    assert.match(await status(),/Studio couldn’t verify the program/);
    assert.match(await editor.locator('#connect').getAttribute('aria-label'),/93%/);
    assert.deepEqual(dialogs,[]);
    await click('python');
    const lesson=await editor.locator('#code').inputValue();
    assert.match(lesson,/robot.beep/);
    await app.evaluate(()=>{$('code').value="for _ in range(3):\n    robot.motor_at('A',1,'seconds',20)";});
    await click('play');
    assert.match(await status(),/Check port A\..*needs a motor.*found an empty port.*Found a match on B, C.*Move the cable or change the port/);
    assert.deepEqual(await app.evaluate(()=>[link.starts,link.writes]),[4,4]);
    await app.evaluate(value=>{$('code').value=value;},lesson);
    // Exercise Studio's validation independently of the dialog.
    const selections=await app.evaluate(async()=>{
      const args=[];
      const file=new File(['x = 3'], 'lesson.PY');
      const picker={pick(options) {
        args.push(options);
        return Promise.resolve([file]);
      }};
      const first=openPythonLesson(picker);
      const synchronous=args.length===1;
      const choose=(...files)=>openPythonLesson({pick:async()=>files});
      return {synchronous,args,first:await first,repeat:await openPythonLesson(picker),
        cancel:await choose(),failure:await openPythonLesson({pick:async()=>{throw Error('selection');}}),
        suffix:await choose(new File(['x'], 'x.txt')),
        encoding:await choose(new File([new Uint8Array([255])], 'x.py')),
        foreign:await choose(new File(['%PDF-',new Uint8Array([255])], 'x.py')),
        long:await choose(new File(['x'.repeat(40001)], 'x.py'))};
    });
    const options={accept:'.py,text/plain',multiple:false}, selectedLesson={name:'lesson.PY',source:'x = 3'};
    assert.deepEqual(selections,{synchronous:true,args:[options,options],first:selectedLesson,repeat:selectedLesson,
      cancel:{error:'cancelled'},failure:{error:'file'},suffix:{error:'file'},encoding:{error:'file'},
      foreign:{error:'notPython'},long:{error:'tooLarge'}});
    const sample='# \u00e5 \u00fc \u0434\n'+lesson;
    const file=Buffer.from(sample);
    // The real, cached CTM script handles cancellation and selecting the same file again.
    assert.ok(await page.evaluate(async url=>!!(await caches.match(url)),root+'editor/file-picker.js'));
    for (const cancel of [true,false,false]) {
      const chooser=page.waitForEvent('filechooser');
      await editor.locator('#open').click();
      const dialog=await chooser;
      assert.equal(dialog.isMultiple(),false);
      assert.equal(await dialog.element().getAttribute('accept'),'.py,text/plain');
      if (cancel) await dialog.element().dispatchEvent('cancel');
      else await dialog.setFiles({name:'student.py',mimeType:'text/plain',buffer:file});
      await app.waitForFunction(()=>!busy);
      assert.equal(await editor.locator('#code').inputValue(),cancel ? lesson : sample);
      assert.equal(await dialog.element().evaluate(input=>input.isConnected),false);
    }
    const download=page.waitForEvent('download');
    await click('save');
    const saved=await download;
    assert.equal(saved.suggestedFilename(),'student_2.py'); // Second tab for the same file.
    // The file also runs in other editors. Opened here again, it shows only the student's own lines.
    const framed=fs.readFileSync(await saved.path());
    assert.match(framed.toString(),/^from studio import classroom[^]*\n    robot\.beep[^]*lesson\.run\(\)\n$/);
    const again=page.waitForEvent('filechooser');
    await editor.locator('#open').click();
    await (await again).setFiles({name:'framed.py',mimeType:'text/plain',buffer:framed});
    await app.waitForFunction(()=>!busy);
    assert.equal(await editor.locator('#code').inputValue(),sample);
    // Identify web pages and binary files before strict UTF-8 decoding.
    for (const buffer of [Buffer.from('\uFEFF\n<!doctype html>'+'a'.repeat(170000)),
      Buffer.from('<html><p>\x93Hello\x94</p>','latin1'),Buffer.from('PK\x03\x04\xff','latin1'),
      Buffer.from('%PDF-1.7\n%\xff','latin1')]) {
      const wrong=page.waitForEvent('filechooser');
      await editor.locator('#open').click();
      await (await wrong).setFiles({name:'other.py',mimeType:'application/octet-stream',buffer});
      await app.waitForFunction(()=>!busy && !$('warning').hidden);
      assert.equal(await status(),await app.evaluate(()=>t('notPython')));
      assert.equal(await editor.locator('#code').inputValue(),sample);
      await editor.locator('#warning button.close').click();
    }
    await click('blocks');
    const book=page.frameLocator('#buildFrame');
    await page.setViewportSize({width:820,height:390});
    await editor.locator('html.narrow #redo').waitFor();
    const redoInset=await editor.locator('#redo').evaluate(button=>{
      const rect=button.getBoundingClientRect();
      const canvas=document.getElementById('canvas').getBoundingClientRect();
      return canvas.right-rect.right;
    });
    assert.ok(redoInset>=16,`Redo leaves ${redoInset}px for the scrollbar at 820×390`);
    await page.locator('#siteLanguage').selectOption('de');
    await page.locator('.nav-link').filter({hasText:'Anleitungen'}).click();
    await book.locator('#find').waitFor();
    assert.equal(await book.locator('header').isVisible(),false);
    await book.locator('[data-id=enterprise]').dispatchEvent('click');
    assert.equal(await book.locator('#wiringDialog,#wireStart').count(),0);
    await book.locator('#list').click();
    await page.locator('.nav-link').filter({hasText:'Brick Studio'}).click();
    await app.waitForFunction(()=>!busy && language==='de');
    const beforeMapping=await app.evaluate(()=>JSON.stringify(editor.read()));
    await click('mapPorts');
    assert.equal(await editor.locator('#wireModel').inputValue(),'');
    const pick=port=>editor.locator('#wiringDialog [data-guide-port="'+port+'"]');
    await editor.locator('#wireModel').selectOption('discovery');
    await pick('3').selectOption('');
    await editor.locator('#scanPorts').click();
    await editor.locator('#scanPorts:enabled').waitFor({state:'attached'});
    assert.equal(await pick('3').inputValue(),'','A unique sensor is still optional');
    await editor.locator('#wireModel').selectOption('four-wheel-sumo');
    await editor.locator('#scanPorts').click();
    await editor.locator('#wiringDialog [data-guide-port="3"] option[value="3"]:checked').waitFor({state:'attached'});
    assert.equal(await pick('B').inputValue(),'');
    await pick('B').selectOption('B');
    await pick('C').selectOption('B');
    assert.equal(await editor.locator('#wiringDialog select[aria-invalid=true]').count(),2);
    assert.equal(await editor.locator('#wirePython').isVisible(),false);
    await pick('C').selectOption('A');
    assert.equal(await editor.locator('#wirePython').isVisible(),false);
    await pick('C').selectOption('C');
    await editor.locator('#wireExport').click();
    assert.match(await editor.locator('#wirePython pre').innerText(),/left_motor = "B"[^]*right_motor = "C"/);
    await page.setViewportSize({width:390,height:820});
    assert.ok(await editor.locator('#wiringDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await editor.locator('#manualPorts').click();
    assert.equal(await editor.locator('#wireSockets').isVisible(),false);
    assert.ok(await editor.locator('#portGrid [data-socket="3"]').count());
    await editor.locator('#closeWiring').click();
    assert.equal(await app.evaluate(()=>JSON.stringify(editor.read())),beforeMapping);
    await click('python');
    await click('inspect');
    await editor.locator('#mapPhysicalPorts').click();
    assert.equal(await editor.locator('#wireModel').inputValue(),'four-wheel-sumo');
    assert.equal(await pick('C').inputValue(),'C');
    await editor.locator('#closeWiring').click();
    await click('blocks');
    await page.locator('.nav-link').filter({hasText:'Anleitungen'}).click();
    assert.equal(await book.locator('#quick,#pack,#load').count(),0);
    for (const [width,height] of [[1204,700],[768,1024],[390,820]]) {
      await page.setViewportSize({width,height});
      const layout=await book.locator('#results').evaluate(row=>{
        const zoom=row.querySelector('#guideZoom').getBoundingClientRect();
        return [document.getElementById('find').getBoundingClientRect().top,zoom.height,
          zoom.right<=document.documentElement.clientWidth,row.getBoundingClientRect().height];
      });
      assert.ok(layout[0]<(width<480?230:width<1024?190:120) && layout[1]<=48 && layout[2] && layout[3]<(width<480?110:82),JSON.stringify({width,layout}));
      // Every kind of robot stays in view, also with the longer words.
      for (const language of ['nb','ru','en','de']) {
        await page.locator('#siteLanguage').selectOption(language);
        await book.locator('html[lang='+language+']').waitFor({state:'attached'});
        const cut=await book.locator('#kinds').evaluate(row=>[...row.children].filter(button=>{
          const box=button.getBoundingClientRect();
          return box.left<0 || box.right>document.documentElement.clientWidth || button.scrollWidth>button.clientWidth+1;
        }).map(button=>button.innerText));
        assert.deepEqual(cut,[],width+' '+language);
      }
    }
    await page.setViewportSize({width:1204,height:700});
    await book.locator('#more').click();
    assert.equal(await book.locator('#scale').textContent(),'125%');
    await book.locator('[data-id=enterprise]').dispatchEvent('click');
    assert.equal(await book.locator('header #guideZoom').isVisible(),true);
    await book.locator('#scale').click();
    assert.equal(await book.locator('#scale').textContent(),'100%');
    for (const [width,height] of [[768,1024],[1024,768],[800,1280],[1280,800]]) {
      await page.setViewportSize({width,height});
      await page.locator('.nav-tabs').waitFor({state:'hidden'}).catch(async error=>{
        const state=await page.locator('#buildFrame').evaluate(frame=>[
          frame.parentElement.className, document.documentElement.className,
          frame.contentDocument.documentElement.className, frame.contentWindow.innerWidth,
          frame.contentDocument.getElementById('scale').textContent
        ]);
        throw new Error(`Guide toolbar ${width}×${height}: ${state.join(', ')}`,{cause:error});
      });
      for (const language of ['en','nb','ru','de']) {
        await book.locator('#lang').selectOption(language);
        await app.waitForFunction(id=>!busy && language===id,language);
        const fits=await book.locator('header').evaluate(bar=>{
          const buttons=[...bar.querySelectorAll('button:not([hidden]),select:not([hidden])')];
          if (buttons.some(control=>control.tagName==='BUTTON' && control.scrollWidth>control.clientWidth+1)) return false;
          const controls=buttons.map(control=>control.getBoundingClientRect());
          return controls.length>=8 && bar.scrollWidth<=bar.clientWidth && controls.every(rect=>
            rect.width>0 && rect.right<=bar.clientWidth && rect.top<controls[0].bottom && rect.bottom>controls[0].top);
        });
        assert.ok(fits,`Guide toolbar ${width}×${height} (${language})`);
      }
    }
    await book.locator('#back').click();
    await page.locator('.nav-tabs').waitFor();
    await editor.locator('#play').waitFor();
    await page.locator('.nav-link').filter({hasText:'Anleitungen'}).click();
    await book.locator('header #more').waitFor();
    await page.setViewportSize({width:768,height:1024});
    await book.locator('#more').click();
    await page.locator('#siteLanguage').waitFor();
    assert.equal(await book.locator('#guideNav #zoomMenu').textContent(),'125%');
    await book.locator('#zoomMenu').click();
    await book.locator('#scale').click();
    await book.locator('header #lang').waitFor();
    await page.setViewportSize({width:700,height:820});
    await page.locator('#siteLanguage').waitFor();
    const picture=await book.locator('[data-id=enterprise] img').getAttribute('src');
    assert.equal(await book.locator('#portrait img').getAttribute('src'),picture);
    assert.match(await book.locator('#summary').textContent(),/Infrarot/);
    // The overview comes first, then the chapters.
    await book.locator('#chapters button').nth(2).click();
    const opened=rover('enterprise')[1].steps[0];
    const words=async()=>(await book.locator('.step:visible').innerText()).replace(/\s+/g,'');
    assert.equal(await words(),opened.words.de);
    await book.locator('#buildTab').press('ArrowRight');
    assert.equal(await book.locator('#ideasTab').getAttribute('aria-selected'),'true');
    assert.equal(await book.locator('#workshop').isVisible(),false);
    assert.equal(await book.locator('#ideas li').count(),4);
    const figureEight=book.locator('#ideas li').first();
    assert.deepEqual(await figureEight.locator('dt').allTextContents(),['Vorbereitung','Aufgabe','Ergebnis prüfen']);
    assert.match(await figureEight.locator('dd').nth(0).innerText(),/Pappbecher 40 cm/);
    assert.match(await figureEight.locator('dd').nth(1).innerText(),/Acht/);
    assert.match(await figureEight.locator('dd').nth(2).innerText(),/endet am Start/);
    assert.match(await figureEight.locator('a').getAttribute('href'),/education\.lego\.com/);
    const reached=await book.locator('#stepNumber').inputValue();
    assert.equal(reached,String(opened.number-1));
    await page.locator('#siteLanguage').selectOption('ru');
    await page.locator('.nav-link').filter({hasText:'Инструкции'}).waitFor();
    await app.waitForFunction(()=>!busy && language==='ru');
    assert.equal(await book.locator('#ideasTab').getAttribute('aria-label'),'Проекты');
    assert.match(await book.locator('#ideas').innerText(),/восьмёрка/i);
    await book.locator('#buildTab').click();
    assert.equal(await words(),opened.words.ru);
    assert.equal(await book.locator('#stepNumber').inputValue(),reached);
    await page.locator('.nav-link').filter({hasText:'Brick Studio'}).click();
    await page.setViewportSize({width:1204,height:700});
    await click('python');
    assert.equal(await editor.locator('#code').inputValue(),sample);
    await page.setViewportSize({width:700,height:820});
    await page.locator('#siteLanguage').selectOption('nb');
    await page.locator('.nav-link').filter({hasText:'Byggeveiledninger'}).click();
    assert.equal(await words(),opened.words.nb);
    await page.locator('#siteLanguage').selectOption('en');
    await app.waitForFunction(()=>!busy && language==='en');
    await book.locator('#chapters button').first().click();
    assert.ok(await book.locator('#about').isVisible());
    await book.locator('#list').click();
    await page.setViewportSize({width:390,height:820});
    assert.ok(await book.locator('#results #guideZoom').isVisible());
    assert.equal(await book.locator('[data-id=sk3tchbot],[data-id=mindcub3r],[data-id^="fll-"]').count(),0);
    assert.equal(await book.locator('#moreRobots').getAttribute('href'),'proprietary.html?lang=en');
    await book.locator('[data-id=gyro-boy]').dispatchEvent('click');
    // A robot shows its picture once it has a drawn guide of ours.
    const drawn=fs.existsSync('studio/guides/own/gyro-boy');
    assert.equal(await book.locator('#portrait img').count(),Number(drawn));
    assert.equal(await book.locator('#mark').getAttribute('data-colour'),drawn ? 'yellow' : 'white');
    await book.locator('#ideasTab').click();
    assert.ok(await book.locator('#ideas li').count()>=3);
    await book.locator('#list').click();
    await book.locator('[data-id=enterprise]').dispatchEvent('click');
    await book.locator('#variantsTab').click();
    await book.locator('[data-version=enterprise-dual]').click();
    assert.match(await book.locator('#ports').textContent(),/1Left colour sensor.*3Right colour sensor/);
    assert.ok(fs.readFileSync(path.join(site,'editor/build.html')).equals(fs.readFileSync('studio/dist/editor/build.html')));
    assert.equal(await book.locator('#chapters button').count(),rover('enterprise').length+1);
    assert.equal(await book.locator('#guideNav #variantsTab').isVisible(),true);
    assert.ok(await book.locator('#chapters').evaluate(strip=>
      new Set([...strip.children].map(button=>button.getBoundingClientRect().top)).size===1));
    assert.equal(await book.locator('#reader').isVisible(),false);
    assert.match(await book.locator('#link').getAttribute('href'),/Enterprise.pdf$/);
    await book.locator('#chapters button').nth(1).click();
    assert.match(await book.locator('#link').getAttribute('href'),/Enterprise.pdf#page=3$/);
    assert.equal(await page.locator('#siteLanguage').isVisible(),true);
    assert.equal(await editor.locator('#language').isVisible(),false);
    assert.equal(await book.locator('#lang').isVisible(),false);
    // Before the optional download, only pictures actually displayed are cached.
    const cachedPictures=await page.evaluate(async()=>(await Promise.all((await caches.keys()).map(async key=>
      (await (await caches.open(key)).keys()).map(req=>req.url.split('/illustrations/')[1])
        .filter(path=>/^(ev3lessons|sequences)\//.test(path))))).flat());
    const thumbnails=new Set(Object.entries(require('../studio/guides/card-pages.json'))
      .map(([id,[page]])=>'ev3lessons/'+id+'/'+page+'.webp'));
    assert.ok(cachedPictures.every(file=>thumbnails.has(file)));
    await book.locator('#list').click();
    // The button says how much it fetches.
    await book.locator('#downloadGuides').filter({hasText:/· [\d.,]+ MB$/}).waitFor();
    await book.locator('#downloadGuides').click();
    await book.locator('#downloadGuides').filter({hasText:'Could not save all pictures'}).waitFor();
    await page.waitForFunction(async file=>!!(await caches.match(file)),root+'editor/'+guideFiles[1]);
    missingPicture=null;
    await openOriginal(book);
    await book.locator('#startBuild').click();
    await book.locator('#savePictures').click();
    await book.locator('#savePictures').filter({hasText:'✓'}).waitFor();
    edition++;
    await page.evaluate(async()=>{
      const changed=new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
      await (await navigator.serviceWorker.getRegistration()).update();
      await changed;
    });
    await book.locator('#savePictures').filter({hasText:'Save pictures offline'}).waitFor();
    await book.locator('#list').click();
    await book.locator('#downloadGuides').click();
    await book.locator('#downloadGuides').filter({hasText:'Guides ready offline'}).waitFor({timeout:180000});
    await openOriginal(book);
    await book.locator('#startBuild').click();
    await book.locator('.sheetPreview img').evaluate(img=>img.decode());
    await book.locator('#savePictures').click();
    await book.locator('#savePictures').filter({hasText:'✓'}).waitFor();
    await book.locator('#variantsTab').click();
    await book.locator('[data-version=simple-sugo-standard]').click();
    await book.locator('#startBuild').click();
    // One tap saved every version of the robot.
    await book.locator('#savePictures').filter({hasText:'✓'}).waitFor();
    assert.equal(await book.locator('#savePictures').isDisabled(),true);
    assert.ok(await page.evaluate(async file=>!!(await caches.match(file)),
      root+'editor/illustrations/own/simple-sugo-standard/1.webp'));
    await book.locator('#list').click();
    await checkEarlyLanguage(browser,root);
    await checkBlockWidths(browser,root);
    await checkFirstMobileConnection(browser,root);
    await checkPhoneMenus(browser,root);
    await reloadOffline();
    await page.locator('.nav-link').filter({hasText:'Build guides'}).click();
    // A reload still shows that everything is stored.
    await book.locator('#downloadGuides').filter({hasText:'Guides ready offline'}).waitFor();
    await openOriginal(book);
    await book.locator('#startBuild').click();
    await book.locator('#savePictures').filter({hasText:'✓'}).waitFor();
    await book.locator('#list').click();
    // The one offline download includes shared builds, individual frames and parts.
    const read=file=>require('../studio/node_modules/yaml').parse(fs.readFileSync('studio/guides/lessons/'+file,'utf8'));
    const lego=read('track3r.yml'), ours=read('ev3lessons.yml'), assemblies=read('assemblies.yml');
    for(const [id,lesson] of [['track3r',lego.track3r],['wytch3',ours.wytch3]]) {
      const plate=lesson.chapters.flatMap(c=>c.include ? assemblies[c.include].flatMap(part=>part.steps) : c.steps||[])[22].plate;
      await book.locator('[data-id="'+id+'"]').dispatchEvent('click');
      await book.locator('#startBuild').click();
      await book.locator('#stepNumber').selectOption('22');
      const shared=book.locator('#drawings .plate');
      assert.equal(await shared.getAttribute('src'),'illustrations/assemblies/'+plate+'.png');
      await shared.evaluate(img=>img.decode());
      await book.locator('#list').click();
    }
    await book.locator('[data-id="triple-torque"]').dispatchEvent('click');
    await book.locator('#startBuild').click();
    await book.locator('#stepNumber').selectOption('27');
    assert.match(await book.locator('#drawings .plate').getAttribute('src'),/triple-torque-step-28\.png$/);
    await book.locator('#drawings .plate').evaluate(i=>i.decode());
    assert.equal(await book.locator('#drawings .inventory img').count(),2);
    await book.locator('#drawings .inventory img').evaluateAll(pics=>Promise.all(pics.map(i=>i.decode())));
    await book.locator('header #lang').selectOption('de');
    await book.locator('html[lang="de"]').waitFor();
    assert.equal(await book.locator('#stepNumber').inputValue(),'27');
    assert.match(await book.locator('#drawings .plate').getAttribute('src'),/triple-torque-step-28\.png$/);
    await book.locator('#stepNext').click();
    assert.match(await book.locator('#drawings .plate').getAttribute('src'),/triple-torque-step-29\.png$/);
    await book.locator('header #lang').selectOption('en');
    await book.locator('html[lang="en"]').waitFor();
    await book.locator('#list').click();
    await openOriginal(book);
    await book.locator('#startBuild').click();
    await book.locator('#seePage').click();
    await book.locator('#page').fill('12');
    await book.locator('#page').press('Tab');
    await book.locator('#picture').evaluate(img=>img.decode());
    await book.locator('#list').click();
    // The last drawings of the download, for the battery steps and for the end of the build, are full size.
    await book.locator('[data-id=discovery]').dispatchEvent('click');
    const discovery=rover('discovery'), image=book.locator('.drawing[data-kind=build] img');
    const building=discovery.filter(chapter=>!chapter.service);
    assert.equal(building.length,discovery.length-1);
    const atChapter=async number=>{
      await book.locator('#chapters button').nth(number).click();
      const {number:step}=discovery[number-1].steps[0];
      const head=fs.readFileSync('studio/guides/lessons/cad/discovery-'+step+'.png');
      assert.equal(await image.getAttribute('src'),'illustrations/cad/discovery-'+step+'.png');
      assert.deepEqual(await image.evaluate(async img=>{ await img.decode(); return [img.naturalWidth,img.naturalHeight]; }),
        [head.readUInt32BE(16),head.readUInt32BE(20)]);
    };
    await atChapter(discovery.length);
    await atChapter(building.length);
    await book.locator('#seePage').click();
    assert.equal(await book.locator('#page').inputValue(),String(building.at(-1).steps[0].page));
    const guideEntry=await page.context().newPage();
    await guideEntry.goto(root+'editor/build.html?view=guides&lang=ru');
    await guideEntry.frameLocator('#buildFrame').locator('html[lang=ru] #downloadGuides').waitFor();
    // A link can name a robot, or one version of it.
    await guideEntry.goto(root+'?view=guides&robot=enterprise-dual&lang=en');
    const named=guideEntry.frameLocator('#buildFrame');
    await named.locator('[data-version=enterprise-dual][aria-pressed=true]').waitFor({state:'attached'});
    assert.match(await named.locator('#modelDirectory').getAttribute('href'),/tree\/main\/robots\/enterprise$/);
    const counted=id=>ours[id].chapters.flatMap(c=>c.include ? assemblies[c.include].flatMap(part=>part.steps) : c.steps).length;
    for(const [id,count] of [['simple-sugo-standard',require('../studio/guides/own/simple-sugo-standard/model.json').steps.length],
      ['compact-bot',counted('compact-bot')],['triple-torque',counted('triple-torque')]]){
      await guideEntry.goto(root+'?view=guides&robot='+id+'&lang=en');
      await named.locator('#modelDirectory[href$="/tree/main/robots/'+id+'"]').waitFor();
      assert.equal(await named.locator('#stepNumber option').count(),count);
      await named.locator('#startBuild').click();
      // The ports open at the last building step. The steps that change the batteries come after it.
      const last=await named.locator('#stepNumber option').evaluateAll(steps=>steps.filter(step=>!step.textContent.includes('·')).length);
      await named.locator('#stepNumber').selectOption(String(last-1));
      await named.locator('#ports').waitFor();
      await named.locator('#drawings .plate').last().evaluate(img=>img.decode());
    }
    await guideEntry.goto(root+'editor/proprietary.html?lang=de');
    assert.equal(await guideEntry.locator('html').getAttribute('lang'),'de');
    assert.equal(await guideEntry.locator('section:not(#work) li').count(),require('../studio/guides/proprietary/links.json').length);
    assert.equal(await guideEntry.locator('#work li').count(),Object.keys(require('../studio/guides/work-in-progress.json')).length);
    assert.equal(await guideEntry.locator('#simple-sugo-standard').count(),0);
    assert.match(await guideEntry.locator('#fll-263 a').getAttribute('href'),/materials\/263-/);
    assert.equal(await guideEntry.locator('#mindcub3r a').count(),2);
    await guideEntry.close();
    assert.deepEqual(unexpected,[]);
    console.log('Offline reload, code files, Studio, WebAssembly, illustrated guides and Web Serial doubles passed');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
