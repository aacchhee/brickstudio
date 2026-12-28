// Use actual Chromium pointer input over the installed editor and compiler.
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
    await text.fill(value,{timeout:5000});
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
    await page.waitForFunction(expected=>$('code').value===expected,prefix+word,{timeout:3000});
    await page.waitForFunction(()=>{
      const input=document.querySelector('#pythonEditor textarea.ime-input');
      return input && input.scrollLeft===0 && input.scrollWidth<=input.clientWidth+1;
    },null,{timeout:3000});
  }
  await cdp.send('Input.insertText',{text:'timer()'});
  await cdp.send('Input.insertText',{text:' > 1, 15)'});
  assert.equal(await page.inputValue('#code'),prefix+'timer() > 1, 15)');
  await page.waitForFunction(()=>[...document.querySelectorAll('#pythonEditor .view-line')]
    .some(line=>line.textContent.includes('timer()')),null,{timeout:3000});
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
    for(const lang of ['en','nb','de','ru']) {
      await page.evaluate(lang=>{
        $('language').value=lang;
        $('language').dispatchEvent(new Event('change'));
      },lang);
      await page.waitForFunction(lang=>language===lang && !busy,lang);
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
  const browser=await chromium.launch({channel:'chromium'});
  try { await Promise.all([true,false].map(touch=>test(browser,touch))); }
  finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
