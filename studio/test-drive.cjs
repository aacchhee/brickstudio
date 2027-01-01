// Choose direction and speed by mouse, touch, keyboard and typing, on every size of screen.
const {chromium} = require('playwright');
const {spawn} = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const {createInterface} = require('node:readline');
process.chdir(__dirname);
const venv = path.resolve('../.venv/Scripts/python.exe');
const proc = spawn(fs.existsSync(venv) ? venv : 'python', ['-u', '-c',
  'import sys; from studio.api import request_json\nfor line in sys.stdin: print(request_json(line))'],
  {cwd:'..', stdio:['pipe','pipe','inherit'], env:{...process.env, PYTHONIOENCODING:'utf-8'}});
const waiting = [];
createInterface({input:proc.stdout}).on('line',line => waiting.shift()(line));
const tablet = 'Mozilla/5.0 (Linux; Android 14; Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const profiles = [
  {name:'desktop', language:'en', viewport:{width:1250,height:800}},
  {name:'tablet', language:'nb', viewport:{width:1280,height:760}, touch:true},
  {name:'phone', language:'ru', viewport:{width:390,height:740}, touch:true},
  {name:'small phone', language:'de', viewport:{width:360,height:600}, touch:true},
  {name:'sideways', language:'en', viewport:{width:740,height:360}, touch:true}
];
let browser;
async function check({name,language,viewport,touch},frontOnly=false) {
  const context = await browser.newContext({viewport, ...(touch ? {isMobile:true,hasTouch:true,userAgent:tablet} : {})});
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(30000);
  page.on('pageerror',e => errors.push(e.stack));
  page.on('dialog',dialog => { errors.push('Browser prompt: '+dialog.message()); dialog.dismiss(); });
  await page.exposeFunction('nativeRequest', raw => new Promise(resolve => {
    waiting.push(resolve);
    proc.stdin.write(raw+'\n');
  }));
  await page.addInitScript(([language,touch]) => {
    localStorage.setItem('lesson-language',language);
    if (touch) window.mobile = {request(id,raw) { nativeRequest(raw).then(reply => complete(id,reply)); }};
    else window.pywebview = {api:{request:window.nativeRequest}};
  },[language,Boolean(touch)]);
  await page.goto(pathToFileURL(path.resolve('dist/editor/index.html')).href);
  await page.waitForSelector('#play:enabled');
  const press = locator => touch ? locator.tap() : locator.click();
  const panel = page.locator('#drive'), drive = args => ({op:'drive',args});
  const body = () => page.evaluate(() => editor.read()[0].body);
  const load = steps => page.evaluate(steps => editor.load([{op:'start',args:[],body:steps}]),steps);
  const slot = async (type,input) => {
    await page.evaluate(async ([type,input]) => {
      // The panel may still be moving its own block into view.
      await Blockly.renderManagement.finishQueuedRenders();
      await new Promise(next => setTimeout(next,30));
      document.querySelector('[data-slot]')?.removeAttribute('data-slot');
      const block = editor.workspace.getBlocksByType(type)[0];
      // A two-line block can be taller than the free space in landscape.
      // Pan to the actual number, leaving the bottom scrollbar clear.
      const target = block.getInputTargetBlock(input);
      editor.workspace.centerOnBlock(target.id,true);
      target.getSvgRoot().setAttribute('data-slot','');
    },[type,input]);
    return page.locator('[data-slot]');
  };
  // A window closes first, and its answer follows.
  const answered = async () => {
    await page.waitForSelector('#value',{state:'hidden'});
    await page.evaluate(() => new Promise(next => setTimeout(next,30)));
  };
  // An old lesson must stay unchanged even when the drawer suggests a different pair.
  await load([{op:'wheels',args:['B','C']},drive([25,1,'seconds',40])]);
  const old = await page.evaluate(() => {
    const snapshot = editor.snapshot();
    editor.restore(snapshot);
    return snapshot.blocks.blocks[0].next.block.fields;
  });
  assert.deepEqual(old,{A0:'B',A1:'C'});
  const offer = async (front,remap,ports) => page.evaluate(([front,remap,ports]) => {
    const profile = PortProfiles.find(p => p.id === 'kraz3');
    const original = profile.front;
    profile.front = front;
    if (ports) connected = {ports};
    $('mapPorts').click();
    $('wireModel').value = profile.id;
    $('wireModel').dispatchEvent(new Event('change'));
    if (remap) {
      for (const [port,value] of Object.entries(remap))
        document.querySelector('[data-guide-port="'+port+'"]').value = value;
      $('wireFields').dispatchEvent(new Event('change'));
    }
    $('closeWiring').click();
    const toolbox = editor.workspace.getToolbox();
    toolbox.setSelectedItem(toolbox.getToolboxItems()[1]);
    const wheel = editor.workspace.getFlyout().getWorkspace().getBlocksByType('ev_wheels')[0];
    const values = ['A0','A1','A2'].map(name => wheel.getFieldValue(name));
    profile.front = original;
    toolbox.clearSelection();
    connected = null;
    return values;
  },[front,remap,ports]);
  assert.deepEqual(await offer(null),['C','B','normal']);
  assert.deepEqual(await offer('minus'),['C','B','turned']);
  assert.deepEqual(await offer('minus',null,{A:7,B:126,C:126,D:7}),['B','C','normal']);
  assert.deepEqual(await offer('minus',null,{B:7,C:7}),['C','B','turned']);
  assert.deepEqual(await page.evaluate(() => {
    $('mapPorts').click();
    $('wireModel').value = 'simple-sugo';
    $('wireModel').dispatchEvent(new Event('change'));
    $('closeWiring').click();
    const offline = suggestedWheels();
    connected = {ports:{A:8,B:7,C:7,D:8}};
    const afterScan = suggestedWheels();
    connected = null;
    return [offline?.A0,offline?.A1,afterScan];
  }),['A','D',null]);
  assert.deepEqual(await offer('minus',{C:'A',B:'D'}),['A','D','turned']);
  assert.deepEqual(await offer('minus',{C:'D',B:'D'}),['B','C','normal']);
  assert.deepEqual((await body())[0].args,['B','C']);
  const info = await page.evaluate(async () => {
    const wheel = editor.workspace.getBlocksByType('ev_wheels')[0];
    await Blockly.renderManagement.finishQueuedRenders();
    const width = wheel.getSvgRoot().getBoundingClientRect().width;
    const {source} = await send('convert',{program:editor.read()});
    wheel.getField('A2').showEditor();
    return {width,source,names:[...document.querySelectorAll('.blocklyMenuItem')].map(e=>e.textContent.trim()),
      labels:[t('normalFront'),choice('turned')]};
  });
  assert.ok(info.width < viewport.width && info.width > 0);
  assert.match(info.source,/robot.wheels\('B', 'C'\)/);
  assert.deepEqual(info.names,info.labels);
  await press(page.locator('.blocklyMenuItem').last());
  const result = await page.evaluate(async () => {
    const program = editor.read(), snapshot = editor.snapshot();
    const {source} = await send('convert',{program});
    const back = await send('convert',{source});
    editor.load(back.program);
    const words = editor.outline()[1].words;
    const tip = Blockly.Tooltip.getTooltipOfObject(editor.workspace.getBlocksByType('ev_wheels')[0]);
    const {events} = await send('simulate',{program:editor.read()});
    editor.restore(snapshot);
    return {source,words,tip,label:choice('turned'),extra:t('wheelsTip'),speeds:events[0][3]};
  });
  assert.match(result.source,/robot.wheels\('B', 'C', 'turned'\)/);
  assert.ok(result.words.includes(result.label));
  assert.equal(result.tip,result.words+'\n'+result.extra);
  assert.deepEqual(result.speeds,[-40,-20]);
  assert.deepEqual((await body())[0].args,['B','C','turned']);
  await press(await slot('ev_drive','A0'));
  assert.equal(await page.locator('#drive .front title').textContent(),result.label);
  assert.equal(await page.locator('#drive [data-way="1"]').getAttribute('aria-pressed'),'true');
  await page.evaluate(() => { DrivePanel.close(); Blockly.hideChaff(); });
  if (frontOnly) {
    assert.deepEqual(errors,[]);
    await context.close();
    return;
  }

  const pick = selector => press(page.locator('#drive '+selector));
  const undo = () => page.evaluate(() => editor.workspace.undo(false));
  await load([drive([0,1,'seconds',25])]);

  // The tap that opens the panel changes nothing. The panel leaves room for the block.
  await press(await slot('ev_drive','A0'));
  await page.waitForSelector('#drive:not([hidden])');
  await page.waitForTimeout(450);
  assert.deepEqual(await body(),[drive([0,1,'seconds',25])]);
  assert.equal(await page.locator('.blocklyHtmlInput:visible').count(),touch ? 0 : 1);
  assert.deepEqual(await page.evaluate(() => {
    const box = $('drive'), bench = $('workbench').getBoundingClientRect(), block = document.querySelector('.tuned>.blocklyPath').getBoundingClientRect();
    return [box.scrollWidth <= box.clientWidth, block.top >= bench.top-1, block.top+20 < box.getBoundingClientRect().top,
      [...box.querySelectorAll('button')].every(b => b.offsetHeight >= 38 && b.textContent.trim())];
  }),[true,true,true,true]);

  // One tap, one drag and one key press each make one step back.
  await pick('[data-turn="50"]');
  assert.deepEqual(await body(),[drive([50,1,'seconds',25])]);
  await page.locator('#drive .road').scrollIntoViewIfNeeded();
  const grip = await page.locator('#drive .grip').boundingBox(), road = await page.locator('#drive .road').boundingBox();
  await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);
  await page.mouse.down();
  await page.mouse.move(road.x+road.width/2,road.y+road.height*.3,{steps:4});
  await page.mouse.move(road.x+road.width*.36,road.y+road.height*.3,{steps:4});
  await page.mouse.up();
  const [dragged] = await body();
  assert.ok(dragged.args[0] < 0 && dragged.args[0] >= -100 && dragged.args[0] % 5 === 0,String(dragged.args[0]));
  await page.waitForTimeout(30);
  await undo();
  assert.deepEqual(await body(),[drive([50,1,'seconds',25])]);
  await page.locator('#drive .road').focus();
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await body(),[drive([45,1,'seconds',25])]);
  await page.waitForTimeout(30);
  await undo();
  assert.deepEqual(await body(),[drive([50,1,'seconds',25])]);

  // The speed keeps its direction.
  await pick('[data-way="-1"]');
  await pick('[data-pace="75"]');
  assert.deepEqual(await body(),[drive([50,1,'seconds',-75])]);
  await page.locator('#drive .slide').focus();
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await body(),[drive([50,1,'seconds',-80])]);
  await pick('[data-way="1"]');
  assert.deepEqual(await body(),[drive([50,1,'seconds',80])]);

  await pick('[data-turn="0"]');
  await pick('[data-way="-1"]');
  assert.ok(await page.evaluate(()=>{
    const road=document.querySelector('#drive .road'), grip=road.querySelector('.grip').getBBox();
    return grip.y>=0 && grip.y+grip.height<=road.viewBox.baseVal.height;
  }));
  // At full steering the spin switches sides when the speed is reversed.
  for (const value of [-100,100]) {
    await pick('[data-turn="'+value+'"]');
    for (const way of [-1,1]) {
      await pick('[data-way="'+way+'"]');
      assert.ok(await page.evaluate(([value,way])=>{
        const preset=document.querySelector('#drive [data-turn][aria-pressed=true]');
        const label=Symbols.words.turn(value*way);
        return preset.querySelector('path').getAttribute('d')===Symbols.draw.turn(value*way) &&
          preset.ariaLabel===label && document.querySelector('#drive .turnNow').textContent===label &&
          document.querySelector('#drive .road').getAttribute('aria-valuetext')===label;
      },[value,way]));
    }
  }
  // Any other number can be typed.
  await pick('.turnNow');
  const field = touch ? page.locator('#valueText') : page.locator('.blocklyHtmlInput:visible');
  await field.fill('-33');
  if (touch) await press(page.locator('#valueDone')); else await field.press('Enter');
  await answered();
  assert.deepEqual(await body(),[drive([-33,1,'seconds',80])]);
  await page.keyboard.press('Escape');
  assert.ok(await panel.isHidden());

  // A variable keeps its place. The panel then offers the other value only.
  await load([drive([{op:'variable',args:['turn']},1,'seconds',20]),{op:'motor_at',args:['A',1,'rotations',-25]},
    {op:'tank',args:[1,'seconds',10,20]},{op:'wait_until',args:[{op:'color_is',args:[3,'none']}]}]);
  await press(await slot('ev_drive','A3'));
  assert.equal(await page.locator('#drive .road').count(),0);
  await pick('[data-pace="50"]');
  assert.deepEqual((await body())[0],drive([{op:'variable',args:['turn']},1,'seconds',50]));
  await press(await slot('ev_motor_at','A3'));
  await pick('[data-way="1"]');
  assert.deepEqual((await body())[1].args,['A',1,'rotations',25]);
  await press(await slot('ev_tank','A3'));
  await pick('[data-pace="100"]');
  assert.deepEqual((await body())[2].args,[1,'seconds',10,100]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.ok(await panel.isHidden());

  // Symbols and dots keep their words: in the open menu, in the hint and for a screen reader.
  const words = await page.evaluate(async () => {
    const motor = editor.workspace.getBlocksByType('ev_motor_at')[0], color = editor.workspace.getBlocksByType('ev_color_is')[0];
    await new Promise(next => setTimeout(next,60));
    const item = Blockly.ContextMenuRegistry.registry.getItem('fullSentence');
    color.getField('A1').showEditor();
    const names = [...document.querySelectorAll('.blocklyMenuItem')].map(el => el.textContent.trim());
    Blockly.hideChaff();
    return {names,hint:Blockly.Tooltip.getTooltipOfObject(motor).split('\n')[0],label:motor.getSvgRoot().getAttribute('aria-label'),
      held:item.displayText({block:motor}),said:editor.outline()[2].words,dot:color.getField('A1').getText()};
  });
  assert.equal(new Set(words.names).size,8);
  assert.ok(words.names.every(Boolean));
  assert.equal(words.dot,words.names.at(-1));
  for (const key of ['hint','label','held']) assert.equal(words[key],words.said,key);
  if (language === 'en') assert.equal(words.said,'run motor A for 1 turns at 25 %');
  assert.deepEqual(errors,[]);
  await context.close();
}
(async () => {
  browser = await chromium.launch({channel:process.platform === 'win32' ? 'msedge' : 'chromium'});
  for (const language of ['en','nb','ru','de']) {
    for (const profile of [profiles[0],profiles[3]]) {
      if (profile.language !== language) await check({...profile,language},true);
    }
  }
  for (const profile of profiles) await check(profile).catch(error => { console.error(profile.name); throw error; });
  console.log('Direction, speed and symbols passed on '+profiles.length+' screens.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => { proc.kill(); if (browser) await browser.close(); });
