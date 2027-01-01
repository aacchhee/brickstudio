// Use actual Chromium pointer input over the installed editor and compiler.
// English and the longest texts. With --all all four languages.
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const url=pathToFileURL(path.join(__dirname,'dist/native-editor/index.html')).href;
const slots=[
  ['note',['C4',.25],0],['drive',[0,1,'seconds',25],3],
  ['drive',[0,1,'seconds',25],0],['set',['score',0],1]
];

async function drag(page,cdp,slot,variable) {
  const [x,y,dy]=await page.evaluate(async ([[op,args,index],variable])=>{
    const ws=editor.workspace;
    const value=variable ? {op:'variable',args:['score']} : {op:'plus',args:[20,30]};
    editor.load([{op:'start',args:[],body:[{op,args},{op:'set',args:['value',value]}]}]);
    await Blockly.renderManagement.finishQueuedRenders();
    const source=ws.getBlocksByType('ev_'+value.op)[0];
    const target=ws.getBlocksByType('ev_'+op)[0].getInputTargetBlock('A'+index);
    source.unplug();
    ws.centerOnBlock(target.id,true);
    const at=target.getRelativeToSurfaceXY(), from=source.getRelativeToSurfaceXY();
    const dy=95/ws.scale;
    source.moveBy(at.x-from.x,at.y+dy-from.y);
    await new Promise(next=>setTimeout(next,80));
    const r=source.getSvgRoot().querySelector('.blocklyPath').getBoundingClientRect();
    return [r.left+8,r.top+r.height/2,95];
  },[slot,variable]);
  if (cdp) {
    const point=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x,y}]:[]});
    await point('touchStart',y);
    for (let i=1;i<=8;i++) await point('touchMove',y-dy*i/8);
    await point('touchEnd');
  } else {
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x,y-dy,{steps:10});
    await page.mouse.up();
  }
  await page.waitForTimeout(120);
  const actual=await page.evaluate(index=>editor.read()[0].body[0].args[index],slot[2]);
  assert.deepEqual(actual,variable?{op:'variable',args:['score']}:{op:'plus',args:[20,30]},JSON.stringify([slot,x,y,actual]));
}

// A child often grabs the comparison by its sign, then aims at the middle
// of True or False. The left edge of the comparison can be far outside it.
async function dropCondition(page,cdp,index,op) {
  const [x,y,tx,ty]=await page.evaluate(async ([index,op])=>{
    const ws=editor.workspace;
    const expr={op,args:[1,2]}, condition={op:'or',args:[true,false]};
    editor.load([{op:'start',args:[],body:[{op:'drive_until',args:[condition,0,15]},
      {op:'set',args:['test',expr]}]}]);
    await Blockly.renderManagement.finishQueuedRenders();
    const source=ws.getBlocksByType('ev_'+op)[0], target=ws.getBlocksByType('ev_or')[0].getInputTargetBlock('A'+index);
    source.unplug();
    ws.centerOnBlock(target.id,true);
    const at=target.getRelativeToSurfaceXY(), from=source.getRelativeToSurfaceXY();
    source.moveBy(at.x-from.x,at.y+120/ws.scale-from.y);
    await new Promise(resolve=>setTimeout(resolve,100));
    const box=b=>b.getSvgRoot().querySelector('.blocklyPath').getBoundingClientRect();
    // Scroll a long translated stack into reach before starting the drag.
    const edge=Math.max(box(source).right,box(target).right);
    if (edge>innerWidth-12) {
      ws.scroll(ws.scrollX+innerWidth-12-edge,ws.scrollY);
      await new Promise(resolve=>requestAnimationFrame(resolve));
    }
    const a=box(source), b=box(target);
    return [a.left+a.width/2,a.top+a.height/2,index ? b.right-14 : b.left+16,b.top+b.height/2+6];
  },[index,op]);
  if (cdp) {
    const point=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y}]:[]});
    await point('touchStart',x,y);
    for(let i=1;i<=10;i++) await point('touchMove',x+(tx-x)*i/10,y+(ty-y)*i/10);
    await point('touchEnd');
  } else {
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(tx,ty,{steps:10});
    await page.mouse.up();
  }
  await page.waitForTimeout(160);
  const result=await page.evaluate(()=>editor.workspace.getBlocksByType('ev_or')[0].inputList
    .filter(i=>i.connection).map(i=>i.connection.targetBlock()?.type));
  const expected=['lit_boolean','lit_boolean'];
  expected[index]='ev_'+op;
  assert.deepEqual(result,expected,JSON.stringify({x,y,tx,ty,index,op,result}));
}

async function symbolKey(page) {
  const result=await page.evaluate(()=>{
    const inspect=()=>{
      const box=$('legend');
      if (!box.open) throw Error("Missing symbol key");
      const credit=box.querySelector('.artCredit').textContent;
      if (!credit.includes(t('artCredit')+' © 2026 Andrey Chesnokov · CC BY-NC-SA 4.0') ||
          !credit.includes(t('symbolsCredit')+' · AGPL-3.0-or-later')) throw Error(credit);
      const overflow=box.scrollWidth>box.clientWidth+1;
      const labels=box.querySelectorAll('li');
      const count=labels.length;
      box.close();
      return {overflow,count};
    };
    $('symbols').click();
    const offline=inspect();
    connected={device:'EV3',battery:90,ports:{A:8,B:7,C:7,D:126,1:16,2:29,3:32,4:33}};
    renderConnection();
    $('portSymbols').click();
    const match=[...document.querySelectorAll('#portGrid button[data-symbol]')].every(btn=>{
      const row=$('legend').querySelector('[data-symbol="'+btn.dataset.symbol+'"]');
      return row?.querySelector('svg').innerHTML===btn.querySelector('svg').innerHTML &&
        row.textContent.includes(btn.title);
    });
    const ir=$('portGrid').querySelector('[data-socket="4"]').dataset.symbol;
    const count=$('legend').querySelectorAll('li[data-symbol] small').length;
    const online=inspect();
    connected=null;
    renderConnection();
    return {offline,online,match,ir,count};
  });
  const {offline,online,match,ir,count}=result;
  assert.deepEqual([offline.overflow,online.overflow,match,ir],[false,false,true,'infrared']);
  assert.ok(offline.count>0 && offline.count===online.count && count>0,JSON.stringify(result));
}

async function typing(page,touch) {
  for (const [op,input,value] of [['set','A1','12'],['write','A0','Hi'],['set','A0','total']]) {
    await page.evaluate(async ([op,input])=>{
      const args=op==='set'?['score',0]:['text',1];
      editor.load([{op:'start',args:[],body:[{op,args}]}]);
      await Blockly.renderManagement.finishQueuedRenders();
      const ws=editor.workspace, block=ws.getBlocksByType('ev_'+op)[0];
      const target=block.getInputTargetBlock(input);
      ws.centerOnBlock((target||block).id,true);
      (target?.getSvgRoot() || block.getField(input).getSvgRoot()).setAttribute('data-entry','');
    },[op,input]);
    const field=page.locator('[data-entry]');
    if(touch) await field.tap(); else await field.click();
    const text=page.locator(touch?'#value[open] #valueText':'.blocklyHtmlInput:visible');
    await text.fill(value,{timeout:30000});
    assert.ok(!await page.evaluate(()=>document.body.innerText.includes('file://')));
    if (touch) await page.locator('#valueDone').tap(); else await text.press('Enter');
    await page.waitForFunction(([input,value])=>String(editor.read()[0].body[0].args[Number(input[1])])===value,[input,value]);
  }
}

async function composePython(page,cdp) {
  // Android soft keyboards compose a word before committing it. Ordinary
  // paste tests cannot see a stale first/last character under the keyboard.
  const prefix="robot.motor_until('D', robot.";
  await page.setViewportSize({width:390,height:440});
  await page.evaluate(()=>{ $('code').value=''; switchTo(true); });
  await page.waitForSelector('#pythonEditor .view-line');
  await require('./type-python.cjs')(page,prefix);
  for (const word of ['t','ti','tim','time','timer','timer()']) {
    await cdp.send('Input.imeSetComposition',{text:word,selectionStart:word.length,selectionEnd:word.length});
    await page.waitForFunction(expected=>$('code').value===expected,prefix+word,{timeout:30000});
    await page.waitForFunction(()=>{
      const input=document.querySelector('#pythonEditor textarea.ime-input');
      return input && input.scrollLeft===0 && input.scrollWidth<=input.clientWidth+1;
    },null,{timeout:30000});
  }
  await cdp.send('Input.insertText',{text:'timer()'});
  await cdp.send('Input.insertText',{text:' > 1, 15)'});
  assert.equal(await page.inputValue('#code'),prefix+'timer() > 1, 15)');
  await page.waitForFunction(()=>[...document.querySelectorAll('#pythonEditor .view-line')]
    .some(line=>line.textContent.includes('timer()')),null,{timeout:30000});
  console.log('Android composing keyboard kept timer() visible and saved the complete line');
}

async function test(browser,touch) {
  const page=await browser.newPage({viewport:{width:touch?390:1200,height:800},offline:true,
    ...(touch?{isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14; Tablet) AppleWebKit/537.36 Chrome/130.0 Safari/537.36'}:{})});
  const cdp=touch?await page.context().newCDPSession(page):null;
  const failures=[];
  page.on('dialog',dialog=>{failures.push(dialog.type());dialog.dismiss();});
  page.on('pageerror',error=>failures.push(error.message));
  await page.addInitScript(touch=>{
    if(touch) window.mobile={request(){}};
    else window.pywebview={api:{}};
  },touch);
  await page.goto(url);
  await page.waitForFunction(()=>document.documentElement.dataset.engine==='wasm',null,{timeout:60000});
  for (const width of touch?[390,800]:[1200]) {
    await page.setViewportSize({width,height:800});
    for(const lang of process.argv.includes('--all') ? ['en','nb','de','ru'] : ['en','ru']) {
      await page.evaluate(lang=>{
        $('language').value=lang;
        $('language').dispatchEvent(new Event('change'));
      },lang);
      await page.waitForFunction(lang=>language===lang && !busy,lang);
      await dropCondition(page,cdp,0,'less');
      await dropCondition(page,cdp,1,'greater');
      await symbolKey(page);
      await typing(page,touch);
      for(const slot of slots) for(const variable of [true,false]) await drag(page,cdp,slot,variable);
      console.log(width,lang,'variable and calculation drops passed');
    }
  }
  if (touch) await composePython(page,cdp);
  assert.deepEqual(failures,[]);
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':'chromium'});
  try { await Promise.all([true,false].map(touch=>test(browser,touch))); }
  finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
