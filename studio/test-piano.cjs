// Enter notes and values by mouse and by touch, on every size of screen, without a browser prompt.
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
async function check({name,language,viewport,touch}) {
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
  const press = async locator => {
    // Tap the exposed end of a white key even when the panel is zoomed.
    if (touch && await locator.evaluate(el=>el.matches('.keys .white'))) {
      await locator.scrollIntoViewIfNeeded();
      const box=await locator.boundingBox();
      return page.touchscreen.tap(box.x+box.width/2,box.y+box.height*.82);
    }
    return touch ? locator.tap() : locator.click();
  };
  const key = midi => page.locator(`#piano [data-midi="${midi}"]`);
  const body = () => page.evaluate(() => editor.read()[0].body);
  const load = steps => page.evaluate(steps => editor.load([{op:'start',args:[],body:steps}]),steps);
  const slot = async (type,input) => {
    await page.evaluate(async ([type,input]) => {
      // The piano may still be moving its own note into view.
      await Blockly.renderManagement.finishQueuedRenders();
      await new Promise(next => setTimeout(next,30));
      document.querySelector('[data-slot]')?.removeAttribute('data-slot');
      const block = editor.workspace.getBlocksByType(type)[0];
      editor.workspace.centerOnBlock(block.getInputTargetBlock(input).id,true);
      block.getInputTargetBlock(input).getSvgRoot().setAttribute('data-slot','');
    },[type,input]);
    return page.locator('[data-slot]');
  };
  // A window closes first, and its answer follows.
  const answered = async () => {
    await page.waitForSelector('#value',{state:'hidden'});
    await page.evaluate(() => new Promise(next => setTimeout(next,30)));
  };
  await page.evaluate(()=>{
    const play=tone;
    window.previews=[];
    tone=(hz,seconds,level)=>{ previews.push(seconds); play(hz,seconds,level); };
  });
  const previews=()=>page.evaluate(()=>window.previews.splice(0));
  const beats = count => ({op:'divide',args:[count*60,{op:'variable',args:['tempo_bpm']}]});
  const note = (pitch,count) => ({op:'note',args:[pitch,beats(count)]});
  const tempo = {op:'set',args:['tempo_bpm',120]}, last = {op:'wait',args:[1]};
  // The first note and rest need no tempo block, even after reopening.
  const simple = [note('C4',1),{op:'wait',args:[beats(.5)]}];
  await load(simple);
  const result = await page.evaluate(async () => {
    const saved = JSON.parse(JSON.stringify(editor.snapshot()));
    editor.restore(saved);
    const program = editor.read();
    const {problems} = await send('check',{program});
    const {events,seconds} = await send('simulate',{program});
    const {digest} = await send('compile',{program});
    return {problems,duration:events[0][3],seconds,digest};
  });
  assert.deepEqual(result.problems,[]);
  assert.equal(result.duration,.5);
  assert.equal(result.seconds,.75);
  assert.ok(result.digest);
  assert.deepEqual(await body(),simple);

  // Reordering two Start stacks in Python changes what the timer and note see.
  const reordered = await page.evaluate(async () => {
    const source = (first,second) => `with robot.start():
    tempo_bpm = ${first}
with robot.start():
    tempo_bpm = ${second}
with robot.when_timer(60 / tempo_bpm):
    robot.note('A4', 60 / tempo_bpm)
`;
    editor.load((await send('convert',{source:source(60,120)})).program);
    $('code').value = source(120,60);
    switchTo(true);
    await convert();
    const program = editor.read();
    const {events} = await send('simulate',{program,seconds:2});
    return [python,program.slice(0,2).map(s=>s.body[0].args[1]),events.find(e=>e[1]==='tone')[3]];
  });
  assert.deepEqual(reordered,[false,[120,60],1]);
  await load([tempo,note('C4',1),last]);

  // One key changes the note. The tap that opens the piano must not press a key.
  if (name==='small phone') await page.evaluate(()=>$('larger').click());
  await press(await slot('ev_rhythm','A0'));
  await page.waitForSelector('#piano:not([hidden])');
  await page.waitForTimeout(450);
  assert.deepEqual(await body(),[tempo,note('C4',1),last]);
  assert.equal(await page.locator('.blocklyHtmlInput:visible').count(),touch ? 0 : 1);
  assert.deepEqual(await page.evaluate(() => {
    const box = $('piano'), bench = $('workbench').getBoundingClientRect(), block = document.querySelector('.tuned>.blocklyPath').getBoundingClientRect();
    return [box.scrollHeight <= box.clientHeight+1, box.scrollWidth <= box.clientWidth, block.top >= bench.top,
      block.bottom <= box.getBoundingClientRect().top,
      [...box.querySelectorAll('button')].filter(b => b.offsetParent).every(b => b.scrollWidth <= b.clientWidth+1)];
  }),[true,true,true,true,true],name);
  await press(key(63));
  await press(key(64));
  await press(page.locator('#piano [data-length=dottedWhole]'));
  assert.deepEqual(await body(),[tempo,note('E4',6),last]);
  assert.equal(await key(64).getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(() => audio?.state),'running');
  assert.deepEqual(await previews(),[.5,.5]);
  await press(key(64));
  assert.deepEqual(await previews(),[3]);

  const hint=page.locator('#piano .tuneHint');
  assert.ok(await hint.isHidden());
  // Then every key adds a block, once, in front of what followed.
  await press(page.locator('#piano .add'));
  assert.ok(await hint.isVisible());
  assert.equal(await hint.innerText(),await page.evaluate(()=>t('tuneBeats')));
  if (name==='sideways') {
    await page.setViewportSize({width:390,height:740});
    await page.waitForSelector('#piano #undo');
    const undo=page.locator('#undo');
    await undo.click({trial:true});
    await page.setViewportSize(viewport);
    await page.waitForSelector('#workbench > .history #undo');
    await page.evaluate(()=>{ $('larger').click(); $('larger').click(); });
    await page.waitForFunction(()=>$('scale').textContent==='150%');
    await undo.click({trial:true});
    await key(64).click({trial:true});
    await page.evaluate(()=>$('scale').click());
    await page.waitForFunction(()=>$('scale').textContent==='100%');
  }
  await press(page.locator('#piano [data-length=eighth]'));
  for (const midi of [63,64,63]) await press(key(midi));
  await press(page.locator('#piano .rest'));
  await press(page.locator('#piano [data-length=fourWhole]'));
  await press(page.locator('#piano .octaves button').filter({hasText:/^5$/}));
  await press(key(81));
  assert.deepEqual(await previews(),[.25,.25,.25,8]);
  const tune = [tempo,note('E4',6),note('D#4',.5),note('E4',.5),note('D#4',.5),{op:'wait',args:[beats(.5)]},note('A5',16),last];
  assert.deepEqual(await body(),tune);
  assert.deepEqual(await page.evaluate(async () => (await send('simulate',{program:editor.read(),seconds:30})).events.map(e => e[2])),
    [330,311,330,311,880]);

  // Undo, redo and the eraser follow the tune. The first note is not the piano's to remove.
  // Blockly records a change with the next picture. Undo before that would take the step before it.
  const drawn = () => page.evaluate(() => new Promise(next => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(next,30)))));
  await drawn();
  await page.evaluate(() => editor.workspace.undo(false));
  await drawn();
  assert.deepEqual(await body(),[...tune.slice(0,6),last]);
  await page.evaluate(() => editor.workspace.undo(true));
  await drawn();
  assert.deepEqual(await body(),tune);
  for (let i=0; i<5; i++) await press(page.locator('#piano .back'));
  assert.ok(await page.locator('#piano .back').isDisabled());
  assert.deepEqual(await body(),[tempo,note('E4',6),last]);

  // A name can still be typed.
  await press(page.locator('#piano .typed'));
  const typed = touch ? page.locator('#valueText') : page.locator('.blocklyHtmlInput:visible');
  await typed.fill('H?');
  if (touch) assert.ok(await page.locator('#valueDone').isDisabled());
  await typed.fill('Bb4');
  await typed.press('Enter');
  await answered();
  assert.deepEqual(await body(),[tempo,note('A#4',6),last]);
  await press(page.locator('#piano .done'));
  assert.ok(await page.locator('#piano').isHidden());

  await load([{op:'set',args:['tempo_bpm',60]},note('C4',1),tempo]);
  await press(await slot('ev_rhythm','A0'));
  await previews();
  await press(key(62));
  await press(page.locator('#piano [data-length=halfNote]'));
  await press(key(64));
  assert.deepEqual(await previews(),[1,2]);
  await press(page.locator('#piano .done'));

  // Notes in seconds have no lengths. Older pitch blocks open the piano too.
  await load([{op:'note',args:['C4',.5]},last,{op:'set',args:['note_pitch',60]}]);
  await press(await slot('ev_note','A0'));
  await press(key(67));
  await press(page.locator('#piano .add'));
  assert.equal(await hint.innerText(),await page.evaluate(()=>t('tuneSeconds')));
  await press(key(69));
  await press(page.locator('#piano .rest'));
  assert.deepEqual(await previews(),[.5,.5]);
  assert.ok(await page.locator('#piano [data-length=whole]').isHidden());
  assert.deepEqual((await body()).slice(0,4),[{op:'note',args:['G4',.5]},{op:'note',args:['A4',.5]},{op:'wait',args:[.5]},last]);
  await press(await slot('ev_set_pitch','A0'));
  assert.ok(await page.locator('#piano .add').isHidden());
  await press(key(62));
  assert.deepEqual((await body()).at(-1),{op:'set',args:['note_pitch',62]});
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#piano').isHidden());

  // Other values open the app's own window by touch.
  await load([tempo,{op:'set',args:['a4_hz',440]},note('A4',1),{op:'write',args:['Hello',1]}]);
  const words = () => page.evaluate(() => editor.outline()[2].words);
  const plain = await words();
  const enter = async (type,input,text) => {
    await press(await slot(type,input));
    const field = touch ? page.locator('#valueText') : page.locator('.blocklyHtmlInput:visible');
    await field.fill(text);
    if (touch) await press(page.locator('#valueDone')); else await field.press('Enter');
    await answered();
  };
  await enter('ev_tempo','A0','90,5');
  await enter('ev_write','A0','Hei');
  assert.ok(!/[+−]/.test(plain),plain);
  await enter('ev_tuning','A0','494');
  assert.deepEqual((await body()).map(b => b.args[0]),['tempo_bpm','a4_hz','A4','Hei']);
  assert.deepEqual((await body())[0].args,['tempo_bpm',90.5]);
  await page.waitForFunction(() => /\+2$/.test(editor.outline()[2].words));
  assert.equal(await page.evaluate(async () => (await send('simulate',{program:editor.read()})).events[0][2]),494);
  if (touch) {
    await press(await slot('ev_tempo','A0'));
    await press(page.locator('#valueSign'));
    assert.equal(await page.inputValue('#valueText'),'-90.5');
    await press(page.locator('#valueCancel'));
    await answered();
    assert.deepEqual((await body())[0].args,['tempo_bpm',90.5]);
  }

  // The menu offers one way to do each thing. Names look different from slots.
  const sounds = await page.evaluate(() => {
    const toolbox = editor.workspace.getToolbox();
    toolbox.setSelectedItem(toolbox.getToolboxItems()[3]);
    const types = editor.workspace.getFlyout().getWorkspace().getTopBlocks(true).map(b => b.type);
    toolbox.clearSelection();
    return types;
  });
  assert.ok(sounds.includes('ev_tuning'));
  for (const type of ['ev_pitch','ev_set_pitch','ev_frequency']) assert.ok(!sounds.includes(type),type);
  await load([{op:'set',args:['score',0]}]);
  assert.notEqual(...await page.evaluate(() => {
    const block = editor.workspace.getBlocksByType('ev_set')[0];
    return [block.getField('A0'),block.getInputTargetBlock('A1').getField('VALUE')].map(field =>
      getComputedStyle(field.getSvgRoot().querySelector('.blocklyText')).fill);
  }));
  if (!touch) {
    await load([note('C4',1)]);
    await press(await slot('ev_rhythm','A0'));
    await press(page.locator('#piano .add'));
    await press(page.locator('#piano [data-length=halfNote]'));
    await key(64).click({delay:850});
    await key(65).click();
    await key(67).press('Enter');
    assert.deepEqual(await body(),[note('C4',1),note('E4',2),note('F4',2),note('G4',2)]);
    await press(page.locator('#piano .done'));
  }
  // A later tuning at 400 Hz must not disable a preceding C4.
  await load([{op:'note',args:['C4',0.5]},{op:'set',args:['a4_hz',400]}]);
  await press(await slot('ev_note','A0'));
  await key(60).waitFor();
  assert.ok(await key(60).isEnabled());
  await press(page.locator('#piano .done'));
  // Renaming a Variables assignment to a4_hz is equivalent to Set tuning.
  await load([{op:'set',args:['score',400]},{op:'note',args:['C4',0.5]}]);
  await page.evaluate(()=>editor.workspace.getBlocksByType('ev_set')[0].setFieldValue('a4_hz','A0'));
  await press(await slot('ev_note','A0'));
  await key(60).waitFor();
  assert.ok(await key(60).isDisabled());
  await press(page.locator('#piano .done'));
  // A tuning outside the EV3 range must leave the editor and Stop responsive.
  await load([{op:'set',args:['a4_hz',1]},{op:'note',args:['C4',0.5]}]);
  await press(await slot('ev_note','A0'));
  await page.waitForFunction(()=>$('piano').querySelector('.keys')?.textContent===t('pianoRange'));
  assert.equal(await page.locator('#piano [data-midi]').count(),0);
  await press(page.locator('#piano .done'));
  assert.ok(await page.locator('#piano').isHidden());
  assert.deepEqual(errors,[]);
  await context.close();
}
(async () => {
  browser = await chromium.launch({channel:process.platform === 'win32' ? 'msedge' : 'chromium'});
  for (const profile of profiles) await check(profile).catch(error => { console.error(profile.name); throw error; });
  console.log('Piano, note names and typed values passed on '+profiles.length+' screens.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => { proc.kill(); if (browser) await browser.close(); });
