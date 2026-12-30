// Exercise the real, local Blockly build against a Python subprocess. No device methods.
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
const methods = [];
const smoke = process.argv.includes('--smoke');
createInterface({input:proc.stdout}).on('line',line => waiting.shift()(line));
let browser, page, file;
(async () => {
  browser = await chromium.launch({channel:process.platform === 'win32' ? 'msedge' : 'chromium',
                                   args:['--disable-background-networking']});
  const errors = [];
  const context = await browser.newContext({viewport:{width:1250,height:800}});
  page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror',e => { console.error(e); errors.push(e.message); });
  page.on('dialog', dialog => dialog.accept());
  page.on('request', req => {
    if (/^https?:/.test(req.url())) errors.push(req.url());
  });
  await page.context().setOffline(true);
  await page.exposeFunction('nativeRequest', raw => {
    const req = JSON.parse(raw);
    methods.push(req.method);
    if (req.method === 'export') { file = req.source; return '{}'; }
    if (req.method === 'open') return JSON.stringify({source:file});
    assert.ok(['init','check','problems','convert','wrap','unwrap','compile','simulate','practice'].includes(req.method));
    return new Promise(resolve => {waiting.push(resolve);proc.stdin.write(raw+'\n');});
  });
  await page.addInitScript(() => { window.pywebview = {api:{request:window.nativeRequest}}; });
  await page.goto(pathToFileURL(path.resolve('dist/editor/index.html')).href);
  await page.waitForSelector('#play:enabled');
  // One row above the program at every size. What does not fit is in the menu.
  const asOpened = page.viewportSize();
  for (const width of smoke ? [1600,820,360] : [1600,1300,1100,900,600,360]) {
    await page.setViewportSize({width,height:700});
    await page.waitForTimeout(150);
    assert.deepEqual(await page.evaluate(() => {
      const bar = document.querySelector('header');
      return [bar.scrollWidth <= bar.clientWidth, bar.offsetHeight < 64,
        document.querySelector('main').getBoundingClientRect().top <= bar.getBoundingClientRect().bottom + 1];
    }),[true,true,true],`one row at ${width}`);
    assert.equal(await page.evaluate(() => $('sample').closest('header') !== null),width >= 1300);
  }
  await page.setViewportSize(asOpened);
  const done = () => page.waitForFunction(() => !busy);
  const reveal = async id => {
    await page.waitForFunction(() => document.documentElement.classList.contains('narrow') ===
      (innerWidth / Number(getComputedStyle(document.documentElement).getPropertyValue('--size')) < 1000 ||
       innerHeight / Number(getComputedStyle(document.documentElement).getPropertyValue('--size')) < 450));
    if (await page.isVisible('#'+id)) return;
    if (await page.isVisible('#menu')) await page.click('#menu');
  };
  const click = async id => { await reveal(id); await page.click('#'+id); await done(); };
  const status = () => page.textContent('footer');
  await click('simulate');
  assert.match(await page.textContent('#events'),/523 Hz.*784 Hz/);
  await page.waitForFunction(()=>!playing);
  assert.match(await page.getAttribute('#screen','aria-label'),/523 Hz.*784 Hz/);
  assert.match(await page.textContent('#cue'),/523 Hz.*784 Hz/);
  assert.deepEqual(await page.locator('[data-robot]:disabled').evaluateAll(buttons=>buttons.map(b=>b.id).sort()),
    ['direct','stopRecording','stopRobot','upload']);
  await page.click('#play');
  // The connection dialog opens after lesson validation and the brick list.
  await page.locator('#pair').waitFor({state:'visible'});
  await page.click('#pair [value=cancel]');
  await done();
  assert.ok(await page.evaluate(()=>document.querySelector('header').scrollWidth<=innerWidth));
  await click('simulate');
  await click('simulate');
  assert.equal(await page.textContent('#cue'),'Simulation stopped');
  await click('compile');
  assert.match(await status(),/84 bytes/);
  if (!smoke) await page.screenshot({path:'desktop.png'});
  const book = await context.newPage();
  book.on('pageerror',e=>errors.push(e.message));
  try {
    await book.goto(pathToFileURL(path.resolve('dist/editor/build.html')).href);
    // Keep this check independent of catalogue size and inventory parsing.
    await book.locator('#cards [data-id="discovery"]').dispatchEvent('click');
    await book.locator('#startBuild').click();
    for (const [lang,width] of [['nb',390],['ru',820],['de',1250],['en',390]]) {
      await book.setViewportSize({width,height:820});
      await book.locator('#lang').selectOption(lang);
      assert.equal(await book.locator('html').getAttribute('lang'),lang);
      assert.equal(await book.locator('.step:visible span[lang]:visible').getAttribute('lang'),lang);
      await book.locator('#drawings img:visible').first().evaluate(img=>img.decode());
      assert.ok(await book.locator('#stepNext').evaluate(button=>{
        const r=button.getBoundingClientRect();
        return r.width>0 && r.top>=0 && r.left>=0 && r.bottom<=innerHeight+1 && r.right<=innerWidth+1;
      }),lang);
      assert.ok(await book.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),lang);
      await book.locator('#stepNext').click();
      assert.equal(await book.locator('#stepNumber').inputValue(),'1');
      await book.locator('#stepPrev').click();
    }
    await book.locator('#list').click();
    assert.ok(await book.locator('#cards').isVisible());
  } finally { await book.close(); }
  if (smoke) {
    assert.deepEqual(errors,[]);
    console.log('Editor, simulation, compilation and one guide in four languages passed offline.');
    return;
  }
  await require('./test-review.cjs')({page, click, methods});
  const dimensions = () => page.evaluate(() => {
    const rect = s => document.querySelector(s).getBoundingClientRect();
    return {
      label:rect('.blocklyToolboxCategoryLabel').height,
      row:rect('.blocklyToolboxCategory').height,
      trash:rect('.blocklyTrash').height,
      button:rect('#play').height,
      block:rect('.blocklyBlockCanvas .blocklyDraggable').height,
      scale:editor.workspace.scale
    };
  });
  const base = await dimensions();
  for (let i=0; i<4; ++i) await click('larger');
  const enlarged = await dimensions();
  for (const k of Object.keys(base)) assert.ok(enlarged[k] > base[k]*1.8, k+' must enlarge');
  assert.ok(await page.evaluate(() => {
    const bin = document.querySelector('.blocklyTrash').getBoundingClientRect();
    return bin.x < innerWidth && bin.y < innerHeight && bin.y > 0;
  }));
  await page.screenshot({path:'large.png'});
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#tools'),false);
  await page.locator('.blocklyToolboxCategory').filter({hasText:'My Blocks'}).click();
  await page.waitForSelector('.blocklyFlyout .blocklyFlyoutButton');
  assert.ok(await page.evaluate(() => editor.workspace.getFlyout().getWorkspace().scale > 1.8));
  await click('palette');
  await click('palette');
  await page.keyboard.press('Control+Equal');
  await click('larger');
  await page.reload();
  await page.waitForSelector('#play:enabled');
  assert.equal(await page.textContent('#scale'),'300%');
  await page.setViewportSize({width:820,height:600});
  await page.locator('.blocklyToolboxCategory').filter({hasText:'Movement'}).click();
  await page.waitForFunction(() => $('surface').scrollWidth > $('surface').clientWidth);
  await page.screenshot({path:'largest.png'});
  await page.locator('#pan').press('End');
  // Wait past Blockly's focusout and the next drawer layout.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(()=>resolve()))));
  assert.ok(await page.evaluate(() => !$('pan').hidden && $('surface').scrollLeft > 0 &&
    editor.workspace.getFlyout().isVisible()));
  await page.locator('#pan').press('Home');
  await click('palette');
  await click('python');
  assert.equal(await page.evaluate(() => getComputedStyle($('code')).fontSize),'48px');
  await page.click('#fewer');
  assert.equal(await page.evaluate(() => getComputedStyle($('code')).fontSize),'36px');
  // The fit button makes way on a bar this small.
  await page.click('#more');
  assert.equal(await page.evaluate(() => getComputedStyle($('code')).fontSize),'48px');
  await click('simulate');
  assert.match(await page.textContent('#events'),/523 Hz/);
  await click('close');
  await page.keyboard.press('Control+0');
  assert.equal(await page.textContent('#scale'),'100%');
  await page.setViewportSize({width:1250,height:800});
  await click('blocks');
  await click('palette');
  await click('python');
  const initial = await page.inputValue('#code');
  assert.match(initial,/^robot\.volume\(20\)\n/);
  await page.locator('#pythonEditor .view-line').first().waitFor();
  assert.ok(await page.locator('#pythonEditor .view-line span').evaluateAll(spans=>
    new Set(spans.map(span=>getComputedStyle(span).color)).size>=3));
  await require('./type-python.cjs')(page,'if robot.pressed(1):');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const indented=await page.inputValue('#code');
  assert.equal(indented,'if robot.pressed(1):\n    ');
  // One paste creates one undo stop. IME input can split a line at punctuation.
  await require('./type-python.cjs')(page,'robot.wait(0.1)',false);
  assert.equal(await page.inputValue('#code'),'if robot.pressed(1):\n    robot.wait(0.1)');
  await page.keyboard.press('Control+z');
  assert.equal(await page.inputValue('#code'),indented);
  await require('./type-python.cjs')(page,'if robot.pressed(1):\n  robot.wait(0.1)');
  await page.click('#problems .bar');
  await page.locator('#problems').filter({hasText:'four spaces'}).waitFor();
  await page.click('#problems .bar');
  await page.locator('#pythonEditor .squiggly-warning').first().waitFor();
  assert.match(await page.inputValue('#code'),/\n  robot\.wait/);
  await require('./type-python.cjs')(page,'import os');
  const refused = async id => {
    await reveal(id);
    await page.click('#'+id);
    await page.waitForSelector('#mismatch[open]');
    assert.equal(await page.isVisible('#mismatchSkip'),false);
    await page.click('#mismatchStay');
    await done();
  };
  await refused('blocks');
  assert.equal(await page.inputValue('#code'),'import os');
  assert.equal(await page.textContent('#problems .count'),'1');
  assert.equal(await page.isVisible('#problems .row'),false);
  await page.click('#problems .bar');
  assert.match(await page.textContent('#problems .row'),/Line 1.*The EV3 has no os/);
  await page.evaluate(()=>problems.show([{line:1,stage:'python',code:'Syntax',params:{},detail:'invalid syntax'}]));
  assert.equal(await page.isVisible('#problems .exact small'),false);
  await page.click('#problems .exact summary');
  assert.match(await page.innerText('#problems .exact'),/invalid syntax/);
  await page.click('#problems .bar');
  await require('./type-python.cjs')(page,initial.replace('523','600'));
  await click('blocks');
  await click('simulate');
  assert.match(await page.textContent('#events'),/600 Hz/);
  await click('save');
  assert.match(file,/^from studio import classroom[^]*600/);
  await click('open');
  assert.equal(await page.inputValue('#code'),initial.replace('523','600'));
  await page.reload();
  await page.waitForSelector('#play:enabled');
  assert.equal(await page.inputValue('#code'),initial.replace('523','600'));
  // The virtual brick stands beside the code where both fit, and a simulation opens it elsewhere.
  const brick = () => page.isVisible('#screen');
  await page.setViewportSize({width:920,height:620});
  await page.waitForFunction(() => !document.documentElement.classList.contains('drawer'));
  assert.ok(await brick());
  await page.setViewportSize({width:880,height:620});
  await page.waitForFunction(() => document.documentElement.classList.contains('drawer'));
  assert.ok(!await brick());
  for (const id of ['compile','simulate']) assert.ok(await page.isVisible('#'+id));
  await reveal('sample');
  await page.selectOption('#sample','touch');
  await done();
  await click('inspect');
  await page.click('summary');
  await page.selectOption('#sensorFields select:first-of-type','1');
  await click('simulate');
  assert.match(await page.textContent('#events'),/Hello!/);
  await click('close');
  await page.screenshot({path:'tablet.png'});
  await page.setViewportSize({width:400,height:750});
  await reveal('sample');
  await page.selectOption('#sample','message');
  await done();
  await click('python');
  assert.match(await page.inputValue('#code'),/broadcast_wait/);
  await click('blocks');
  await click('simulate');
  assert.match(await page.textContent('#events'),/smile/);
  await click('close');
  await page.screenshot({path:'phone.png'});
  await page.setViewportSize({width:1360,height:840});
  const language = async id => {
    await reveal('language');
    await page.selectOption('#language',id);
    await done();
    assert.equal(await page.getAttribute('html','lang'),id);
  };
  const asPython = async () => page.inputValue('#code');
  // A saved file has the lines around the lesson that other Python editors need.
  const framed = text => 'from studio import classroom, ClassroomRobot\n\n\n@classroom\ndef lesson(robot: ClassroomRobot):\n'+
    text.trimEnd().replace(/^(?=.)/gm,'    ')+'\n\n\nif __name__ == "__main__":\n    lesson.run()\n';
  await click('python');
  const edited = '# Føler · Датчик · Gerät\n'+initial.replace('523, 0.15)','523, 0.15)  # пуск');
  await require('./type-python.cjs')(page,edited);
  await click('save');
  assert.equal(file,framed(edited));
  await language('ru');
  assert.equal(await asPython(),edited);
  await click('blocks');
  assert.match((await page.textContent('#canvas')).replaceAll('\u00a0',' '),/при запуске программы/);
  await click('save');
  assert.equal(file,framed(edited));
  await page.screenshot({path:'russian.png'});
  const target = {nb:'når programmet starter',de:'wenn das Programm startet',en:'when the program starts'};
  for (const id of ['nb','de','en']) {
    await language(id);
    assert.ok(((await page.textContent('#canvas')).replaceAll('\u00a0',' ')).includes(target[id]));
    await click('save');
    assert.equal(file,framed(edited));
  }
  await page.evaluate(() => {
    const volume = editor.workspace.getTopBlocks()[0].getNextBlock();
    volume.getNextBlock().getInputTargetBlock('A0').setFieldValue(629,'VALUE');
    volume.dispose(true);
  });
  await click('python');
  assert.equal(await asPython(),edited.replace('523','629').replace('robot.volume(20)\n',''));
  const beforeError = await page.evaluate(() => editor.read());
  const complex = '# keep\nimport os\nx = os.name\n';
  await require('./type-python.cjs')(page,complex);
  await page.waitForSelector('#problems:not([hidden])');
  await language('de');
  await refused('blocks');
  assert.match(await page.textContent('#problems'),/Probleme/);
  assert.equal(await asPython(),complex);
  assert.deepEqual(await page.evaluate(() => editor.read()),beforeError);
  await click('save');
  assert.equal(file,complex);
  await require('./type-python.cjs')(page,initial);
  await click('blocks');
  assert.equal(await page.isVisible('#warning'),false);
  assert.equal(await page.isVisible('#problems'),false);
  // A new language keeps the zoom and shows the start of the program beside the palette.
  const placed = () => page.evaluate(() => {
    const [start] = editor.workspace.getTopBlocks(true), box = start.getSvgRoot().querySelector('.blocklyPath').getBoundingClientRect();
    const canvas = document.getElementById('canvas').getBoundingClientRect();
    const gap = box.left-document.querySelector('.blocklyToolbox').getBoundingClientRect().right;
    // One cell of the grid.
    return {scale:editor.workspace.scale, inside:Math.abs(gap-22*editor.workspace.scale) < 2 &&
      box.top >= canvas.top && box.right <= canvas.right && box.bottom <= canvas.bottom};
  });
  const shift = by => page.evaluate(by => editor.workspace.getTopBlocks(true)[0].moveBy(by,by),by);
  for (const [scale,away] of [[1.6,0],[.6,0],[1.3,-900],[1,1800]]) {
    await shift(away);
    for (const id of ['nb','ru','en','de']) {
      const inPython = id === 'ru' || id === 'de';
      await page.evaluate(scale => { editor.workspace.setScale(scale); editor.workspace.scroll(-300,-200); },scale);
      if (inPython) await click('python');
      await language(id);
      if (inPython) await click('blocks');
      await page.waitForTimeout(150);
      assert.deepEqual(await placed(),{scale,inside:true},[id,scale,away].join(' '));
    }
    await shift(-away);
  }
  await page.evaluate(() => { editor.workspace.setScale(.95); editor.home(); });
  // Each program keeps its own contents, name and unsaved mark.
  const tabs = () => page.locator('.tab button:first-child').allTextContents();
  while (await page.locator('.tab').count() > 1) await page.locator('.closeTab').last().click();
  assert.equal(await page.isVisible('#tabs'),false);
  const first = await page.evaluate(() => JSON.stringify(editor.read()));
  await page.evaluate(() => files.saved('first.py'));
  await click('new');
  assert.deepEqual(await tabs(),['first.py','my_lesson.py']);
  assert.equal(await page.evaluate(() => editor.read()[0].body.length),0);
  await reveal('sample');
  await page.selectOption('#sample','touch');
  await done();
  assert.deepEqual(await tabs(),['first.py','my_lesson.py','touch.py']);
  await page.locator('.tab button').filter({hasText:'first.py'}).click();
  assert.equal(await page.evaluate(() => JSON.stringify(editor.read())),first);
  await page.evaluate(() => editor.workspace.getBlocksByType('ev_beep')[0].getInputTargetBlock('A0').setFieldValue(700,'VALUE'));
  await page.locator('.tab.current button').filter({hasText:'• first.py'}).click();
  await page.fill('.tab input','Über/uns');
  await page.keyboard.press('Enter');
  assert.deepEqual(await tabs(),['• Über uns.py','my_lesson.py','touch.py']);
  await page.reload();
  await page.waitForSelector('#play:enabled');
  assert.deepEqual(await tabs(),['• Über uns.py','my_lesson.py','touch.py']);
  await page.locator('.tab button').filter({hasText:'touch.py'}).click();
  assert.equal(await page.evaluate(() => editor.read()[0].body[0].op),'if_else');
  await page.locator('.tab button').filter({hasText:'Über uns.py'}).click();
  await click('save');
  assert.match(file,/beep\(700/);
  assert.deepEqual(await tabs(),['Über uns.py','my_lesson.py','touch.py']);
  await page.locator('.closeTab').nth(1).click();
  await page.locator('.closeTab').nth(1).click();
  assert.equal(await page.isVisible('#tabs'),false);
  await page.evaluate(() => editor.workspace.getBlocksByType('ev_beep')[0].getInputTargetBlock('A0').setFieldValue(523,'VALUE'));
  // Loose blocks have no Python. Switching must ask, mark them, and never drop them.
  const attached = await page.evaluate(() => {
    const program = JSON.stringify(editor.read());
    for (const type of ['ev_wait','lit_number']) {
      const b = editor.workspace.newBlock(type);
      b.initSvg(); b.render(); b.moveBy(420,type === 'ev_wait' ? 40 : 160);
    }
    return program;
  });
  await page.click('#python');
  assert.match(await page.textContent('#mismatchText'),/· 2\./);
  await page.click('#mismatchStay');
  await done();
  assert.equal(await page.locator('#canvas .loose').count(),2);
  assert.equal(await page.getAttribute('#blocks','aria-pressed'),'true');
  await page.click('#python');
  await page.click('#mismatchSkip');
  await done();
  const typed = (await asPython()).replace('523','  611');
  await require('./type-python.cjs')(page,typed);
  await click('blocks');
  assert.equal(await page.evaluate(() => editor.loose().length),2);
  assert.equal(await page.evaluate(() => JSON.stringify(editor.read(true))),attached.replace('523','611'));
  await page.evaluate(() => editor.loose().forEach(b => b.dispose()));
  await click('python');
  assert.equal(await asPython(),typed);
  await require('./type-python.cjs')(page,initial);
  await click('blocks');
  // Motor targets use degrees internally, even for a variable in full turns.
  await language('nb');
  const motorTarget = [{op:'start',args:[],body:[{op:'motor_to',args:['D',-80,15]}]}];
  const oldTarget = await page.evaluate(program=>{
    editor.load(program);
    const saved=editor.snapshot();
    delete saved.blocks.blocks[0].next.block.fields.UNIT;
    delete saved.blocks.blocks[0].next.block.fields.MODE;
    editor.restore(saved);
    const motor=editor.workspace.getBlocksByType('ev_motor_to')[0];
    motor.getField('UNIT').getSvgRoot().setAttribute('data-test','motor-unit');
    return [motor.getFieldValue('UNIT'),editor.read(),editor.outline()[1].words];
  },motorTarget);
  assert.deepEqual(oldTarget,['degrees',motorTarget,'kjør motor D til −80° · fart 15 %']);
  const dropdown = page.locator('.blocklyDropDownDiv:visible .blocklyMenuItem');
  await page.locator('[data-test=motor-unit]').click();
  assert.deepEqual((await dropdown.allTextContents()).map(word=>word.trim()),['°','omdr.']);
  await dropdown.filter({hasText:'omdr.'}).click();
  const enterNumber = async (value,type='ev_motor_to') => {
    await page.evaluate(type=>{
      const target=editor.workspace.getBlocksByType(type)[0].getInputTargetBlock('A1');
      target.getSvgRoot().setAttribute('data-test',type);
    },type);
    await page.locator(`[data-test=${type}]`).click();
    const input=page.locator('.blocklyHtmlInput:visible');
    await input.fill(value);
    await input.press('Enter');
  };
  for (const [value,n,angle] of [['1',1,360],['−0,25',-0.25,-90],['0.5',0.5,180]]) {
    await enterNumber(value);
    const [actual,actualAngle]=await page.evaluate(async ()=>{
      const program=editor.read();
      const result=await send('simulate',{program});
      return [program,result.angles.D];
    });
    motorTarget[0].body[0].args[1]={op:'multiply',args:[n,360]};
    assert.deepEqual(actual,motorTarget);
    assert.equal(actualAngle,angle);
    if (n < 0) {
      await click('python');
      assert.match(await asPython(),/-0\.25\s*\*\s*360/);
      await click('blocks');
    }
  }
  for (const [id,label] of [['ru','об.'],['de','Umdrehungen'],['en','turns']]) {
    await language(id);
    assert.deepEqual(await page.evaluate(()=>{
      const field=editor.workspace.getBlocksByType('ev_motor_to')[0].getField('UNIT');
      return [field.getText(),editor.read()];
    }),[label,motorTarget]);
    await enterNumber('0,4');
    assert.equal(await page.evaluate(()=>editor.read()[0].body[0].args[1].args[0]),0.4);
    await enterNumber('0.5');
    assert.deepEqual(await page.evaluate(()=>editor.read()),motorTarget);
  }
  await click('python');
  assert.match(await asPython(),/0\.5\s*\*\s*360/);
  await require('./type-python.cjs')(page,
    "turns = -0.5\nrobot.motor_to('D', 360, 15)\nrobot.motor_to('D', turns * 360, 15)");
  await click('blocks');
  await language('nb');
  await enterNumber('−0,25','ev_set');
  const motorMove = await page.evaluate(async ()=>{
    const program=editor.read(), [degreeMove,turnMove]=editor.workspace.getTopBlocks()[0]
      .getDescendants(false).filter(b=>b.type==='ev_motor_to');
    const simulation=await send('simulate',{program});
    const compiled=await send('compile',{program});
    const variable=turnMove.getInputTargetBlock('A1');
    variable.unplug();
    variable.dispose();
    return {
      units:[degreeMove.getFieldValue('UNIT'),turnMove.getFieldValue('UNIT')],
      targets:program[0].body.slice(1).map(b=>b.args[1]),
      turns:program[0].body[0].args[1],
      degrees:simulation.angles.D,
      mask:compiled.mask,
      fallback:editor.read()[0].body[2].args[1]
    };
  });
  assert.deepEqual(motorMove,{
    units:['degrees','rotations'],
    targets:[360,{op:'multiply',args:[{op:'variable',args:['turns']},360]}],
    turns:-0.25,
    degrees:-90,
    mask:8,
    fallback:{op:'multiply',args:[1,360]}
  });

  // From +30°, a move to −80° travels −110°. A move by −80° finishes at −50°.
  const fromThirty=[{op:'start',args:[],body:[
    {op:'motor_to',args:['D',30,15]}, {op:'motor_to',args:['D',-80,15]}
  ]}];
  const checkMove=()=>page.evaluate(async ()=>{
    const program=editor.read(), motor=editor.workspace.getTopBlocks()[0].getNextBlock().getNextBlock();
    const simulation=await send('simulate',{program}), compiled=await send('compile',{program});
    return [motor.getFieldValue('MODE'),motor.getFieldValue('UNIT'),simulation.angles.D,compiled.mask];
  });
  await page.evaluate(program=>{
    editor.load(program);
    const motor=editor.workspace.getTopBlocks()[0].getNextBlock().getNextBlock();
    motor.getField('MODE').getSvgRoot().setAttribute('data-test','motor-mode');
  },fromThirty);
  assert.deepEqual(await checkMove(),['absolute','degrees',-80,8]);
  await page.locator('[data-test=motor-mode]').click();
  assert.equal(await dropdown.count(),2);
  await dropdown.nth(1).click();
  assert.deepEqual(await checkMove(),['relative','degrees',-50,8]);
  await click('python');
  assert.match(await asPython(),/robot\.degrees\(['"]D['"]\)\s*\+\s*-80/);
  await require('./type-python.cjs')(page,
    "robot.motor_to('D', 30, 15)\nrobot.motor_to('D', robot.degrees('D') + -0.25 * 360, 15)");
  await click('blocks');
  for (const lang of ['en','ru','de','nb']) {
    await language(lang);
    assert.deepEqual(await checkMove(),['relative','rotations',-60,8]);
  }
  const differentCounter={op:'plus',args:[{op:'degrees',args:['A']},30]};
  fromThirty[0].body[1].args[1]=differentCounter;
  await page.evaluate(program=>editor.load(program),fromThirty);
  assert.deepEqual(await checkMove(),['absolute','degrees',30,8]);
  assert.deepEqual(await page.evaluate(()=>editor.read()),fromThirty);

  // A decimal comma or point means the same duration, regardless of UI language.
  const timed = [{op:'start',args:[],body:[{op:'motor_at',args:['D',1,'seconds',15]}]}];
  await page.evaluate(program=>editor.load(program),timed);
  let durationDigest;
  for (const lang of ['en','ru','de','nb']) {
    await language(lang);
    for (const value of ['0.75','0,75']) {
      await enterNumber(value,'ev_motor_at');
      const [seconds,digest]=await page.evaluate(async ()=>{
        const program=editor.read();
        return [program[0].body[0].args[1],(await send('compile',{program})).digest];
      });
      assert.equal(seconds,0.75);
      assert.ok(digest);
      durationDigest ??= digest;
      assert.equal(digest,durationDigest);
    }
  }
  await click('python');
  assert.match(await asPython(),/0\.75/);
  await click('blocks');

  // The port dropdown keeps its numeric value and can be replaced by a variable.
  await language('nb');
  const distance = [{op:'start',args:[],body:[
    {op:'move_brake',args:['brake']},
    {op:'start_drive',args:[0,10]},
    {op:'wait_distance',args:[4,'<=',5,'cm']},
    {op:'stop_moving',args:[]}
  ]}];
  const checkPort = () => page.evaluate(() => {
    const sensor=editor.workspace.getBlocksByType('ev_wait_distance')[0];
    const port=sensor.getInputTargetBlock('A0');
    return [port.type,port.getField('VALUE').getOptions().map(row=>row[1]),editor.read()];
  });
  await page.evaluate(program => editor.load(program),distance);
  assert.deepEqual(await checkPort(),['lit_port',['1','2','3','4'],distance]);
  const words=await page.evaluate(() => editor.outline().map(row=>row.words));
  assert.equal(words[1],'drivmotorene skal bremse ved stopp');
  assert.equal(words[2],'start å kjøre og fortsett · fart 10 % · sving 0');
  assert.equal(words[3],'vent til sensoren i port 4 måler ≤ 5 cm');
  await page.evaluate(() => {
    const port=editor.workspace.getBlocksByType('ev_wait_distance')[0].getInputTargetBlock('A0');
    port.getSvgRoot().setAttribute('data-test','sensor-port');
  });
  await page.locator('[data-test=sensor-port]').click();
  assert.deepEqual((await dropdown.allTextContents()).map(word=>word.trim()),['1','2','3','4']);
  await dropdown.filter({hasText:/^2$/}).click();
  distance[0].body[2].args[0]=2;
  await language('en');
  assert.deepEqual(await checkPort(),['lit_port',['1','2','3','4'],distance]);
  await click('python');
  assert.match(await asPython(),/wait_distance\(2, ['"]<=['"], 5, ['"]cm['"]\)/);
  await click('blocks');
  const restored=await page.evaluate(() => {
    const saved=editor.snapshot();
    const sensor=saved.blocks.blocks[0].next.block.next.block.next.block;
    const shadow=sensor.inputs.A0.shadow;
    const check=value=>{
      shadow.type='lit_number';
      shadow.fields.VALUE=value;
      editor.restore(saved);
      const port=editor.workspace.getBlocksByType('ev_wait_distance')[0].getInputTargetBlock('A0');
      return [port.type,editor.read()[0].body[2].args[0]];
    };
    return [check(3),check(5)];
  });
  assert.deepEqual(restored,[['lit_port',3],['lit_number',5]]);
  await click('python');
  await require('./type-python.cjs')(page,"sensor_port = 2\nreading = robot.distance(sensor_port, 'cm')");
  await click('blocks');
  await language('de');
  const variablePort = await page.evaluate(async ()=>{
    const program=editor.read();
    const {variables}=await send('simulate',{program,inputs:{distance2:240}});
    const sensor=editor.workspace.getBlocksByType('ev_distance')[0];
    sensor.getInputTargetBlock('A0').unplug();
    const shadow=sensor.getInputTargetBlock('A0');
    return [program[0].body[1].args[1].args[0],variables.reading,shadow.type,shadow.getFieldValue('VALUE')];
  });
  assert.deepEqual(variablePort,[{op:'variable',args:['sensor_port']},24,'lit_port','4']);
  await require('./test-music.cjs')({page,click,language,asPython});
  // A move that holds its own stop condition always shows one, in the menu, in Python and after an undo.
  await language('en');
  const stops = await page.evaluate(async () => {
    const toolbox = editor.workspace.getToolbox(), flyout = editor.workspace.getFlyout();
    const menu = [0,1].map(index => {
      toolbox.setSelectedItem(toolbox.getToolboxItems()[index]);
      return flyout.getContents().map(item => item.getElement()).filter(item => item.isLabel?.() || item.type)
        .map(item => item.type || item.getButtonText());
    });
    const first = flyout.getWorkspace().getTopBlocks(true)[0];
    const shadow = first.getInputTargetBlock('A0');
    const chosen = [first.type,shadow.type,shadow.isShadow()];
    toolbox.clearSelection();
    const pressed = {op:'pressed',args:[1,'pressed']}, black = {op:'color_is',args:[3,'black']};
    const program = [{op:'start',args:[],body:[{op:'drive_until',args:[black,0,25]},{op:'motor_until',args:['A',black,25]}]}];
    editor.load(program);
    const same = JSON.stringify(editor.read()) === JSON.stringify(program);
    const words = editor.outline().slice(1).map(row => row.words);
    editor.workspace.getBlocksByType('ev_drive_until')[0].getInputTargetBlock('A0').dispose(true);
    editor.workspace.getBlocksByType('ev_motor_until')[0].getInputTargetBlock('A1').dispose(true);
    const emptied = editor.read()[0].body.map(b => b.args.find(v => v.op));
    const result = await send('simulate',{program:editor.read(),inputs:{touch1:[[0,0],[1,1]]}});
    return {menu,chosen,same,words,emptied,pressed,moves:result.events.filter(e => e[1] === 'move').length,seconds:result.seconds};
  });
  assert.deepEqual(stops.menu[0].slice(0,2),['Stops by itself','ev_motor_until']);
  assert.deepEqual(stops.menu[1],['Stops by itself','ev_drive_until','ev_drive','ev_tank',
    'Keeps driving until “stop moving”','ev_start_drive','ev_start_tank','ev_stop_moving',
    'Settings','ev_wheels','ev_move_brake']);
  assert.deepEqual(stops.chosen,['ev_drive_until','ev_pressed',true]);
  assert.ok(stops.same);
  assert.deepEqual(stops.words,['drive until (sensor 3 sees black) · speed 25 % · steering 0',
    'run motor A at 25 % until (sensor 3 sees black)']);
  assert.deepEqual(stops.emptied,[stops.pressed,stops.pressed]);
  assert.deepEqual([stops.moves,stops.seconds],[1,1]);
  // max() and min() are one block with a menu, from Python and back, also inside each other.
  await language('en');
  const picked = await page.evaluate(async () => {
    const source = 'speed = 130\nx = max(-100, min(100, speed))\ny = max(3, 1, 2)\nrobot.write(x, 1)\nrobot.write(y, 2)\n';
    const {program} = await send('convert',{source});
    editor.load(program);
    const same = JSON.stringify(editor.read()) === JSON.stringify(program);
    const words = editor.outline().slice(2,4).map(row => row.words);
    const back = (await send('convert',{program:editor.read()})).source;
    const {events} = await send('simulate',{program:editor.read()});
    editor.workspace.getBlocksByType('ev_pick').find(b => !b.getSurroundParent().type.endsWith('pick')).setFieldValue('least','A0');
    const least = editor.read()[0].body[1].args[1];
    const toolbox = editor.workspace.getToolbox();
    toolbox.setSelectedItem(toolbox.getToolboxItems()[7]);
    const [block] = editor.workspace.getFlyout().getWorkspace().getBlocksByType('ev_pick');
    const menu = block.getField('A0').getOptions().map(([label]) => label);
    toolbox.clearSelection();
    return {same,words,back,shown:events.filter(e => e[1] === 'write').map(e => e[2]),least:[least.op,least.args[1].op],menu};
  });
  assert.ok(picked.same);
  assert.deepEqual(picked.words,['set x to (larger of -100 and (smaller of 100 and (speed)))','set y to (larger of (larger of 3 and 1) and 2)']);
  assert.match(picked.back,/x = max\(-100, min\(100, speed\)\)\n *y = max\(max\(3, 1\), 2\)/);
  assert.deepEqual(picked.shown,[100,3]);
  assert.deepEqual(picked.least,['least','least']);
  assert.deepEqual(picked.menu,['larger','smaller']);
  // A button of the remote is one yes or no block, and one loop block takes "until" or "while".
  const far = await page.evaluate(async () => {
    const source = "while robot.remote_is('beacon', 'released', 4, 1):\n    if robot.remote_is('blue down', 'pressed', 4, 2):\n"+
      "        robot.beep(523, 0.1)\n    while robot.pressed(1, 'pressed'):\n        robot.wait(0.1)\n";
    const {program} = await send('convert',{source});
    editor.load(program);
    const same = JSON.stringify(editor.read()) === JSON.stringify(program);
    const words = editor.outline().map(row => row.words);
    const back = (await send('convert',{program:editor.read()})).source;
    $('port').value = '4';
    fields();
    const rows = [...$('sensorFields').children].slice(-4), {options} = rows[1].querySelector('select');
    const panel = [...rows.map(row => row.querySelector('label').firstChild.textContent),options.length,options[8].text];
    const heard = async codes => (await send('simulate',{program:editor.read(),inputs:codes,seconds:1})).events
      .some(e => e[1] === 'tone');
    const tones = [await heard({remote_2_4:4}),await heard({remote_2_4:8}),await heard({remote4:4})];
    const [,inner] = editor.workspace.getBlocksByType('ev_until');
    const loop = async mode => {
      inner.setFieldValue(mode,'MODE');
      return (await send('convert',{program:editor.read()})).source.split('\n')[3].trim();
    };
    const modes = [await loop('until'),await loop('while')];
    inner.getInputTargetBlock('A0').dispose(false);
    modes.push(await loop('while'),await loop('until'));
    // A file from before the menu has a loop without it.
    const saved = editor.snapshot();
    delete saved.blocks.blocks[0].next.block.fields.MODE;
    editor.restore(saved);
    const picture = editor.workspace.getBlocksByType('ev_remote_is')[0].getField('A0').getOptions().map(([label]) => label.alt);
    return {same,words,back:back === source,panel,tones,modes,old:editor.read()[0].body[0].args[0].op,picture};
  });
  assert.ok(far.same && far.back);
  for (const text of ["robot.remote_is ('red up', channel=3)", "robot.remote(4, 2+1)",
      '{"op":"remote_is","args":["red up","pressed",{"op":"variable","args":["p"]},4]}'])
    assert.deepEqual(await page.evaluate(value=>remoteChannels(value),text),[1,2,3,4]);
  assert.deepEqual(far.words.slice(1),['repeat while (remote button beacon is released · port 4 · channel 1)',
    'if (remote button blue down is pressed · port 4 · channel 2) then','beep 523 Hz for 0.1 s',
    'repeat while (touch sensor 1 is pressed)','wait 0.1 s']);
  assert.deepEqual(far.panel,['Remote, channel 1','Remote, channel 2','Remote, channel 3','Remote, channel 4',12,'8 · red down + blue down']);
  assert.deepEqual(far.tones,[true,true,false]);
  assert.deepEqual(far.modes,["while not robot.pressed(1, 'pressed'):","while robot.pressed(1, 'pressed'):",'while True:','while not True:']);
  assert.equal(far.old,'remote_is');
  for (const test of ['not not False','not not not (n < 2)','not not True']) {
    const source = 'n = 0\nwhile '+test+':  # loop\n    n += 1\n';
    const roundTrip = await page.evaluate(async source => {
      const {program} = await send('convert',{source});
      editor.load(program);
      return {original:program, restored:editor.read()};
    },source);
    assert.deepEqual(roundTrip.restored,roundTrip.original,test);
  }
  assert.deepEqual(far.picture,['red up','red down','blue up','blue down','beacon']);
  // A beacon block names its channel, and the simulator has no beacon until the student sets one.
  const lights = await page.evaluate(async () => {
    const source = 'if robot.beacon_distance(4, 3) > robot.beacon_heading(4, 1):\n    robot.beep(523, 0.1)\n';
    editor.load((await send('convert',{source})).program);
    const back = (await send('convert',{program:editor.read()})).source;
    const block = editor.workspace.getBlocksByType('ev_beacon_distance')[0];
    const menu = block.getInputTargetBlock('A1').getField('VALUE').getOptions().map(([,value]) => value);
    $('port').value = '4';
    fields();
    const rows = [...$('sensorFields').children].slice(-8).map(row => [row.querySelector('label').firstChild.textContent,row.querySelector('input').value]);
    const heard = async inputs => (await send('simulate',{program:editor.read(),inputs,seconds:1})).events.some(e => e[1] === 'tone');
    const tones = [await heard({}),await heard({beacon_distance_3_4:5}),await heard({beacon_distance4:5})];
    const words = editor.outline().map(row => row.words);
    // A lesson saved before the channel menu has blocks without it.
    const saved = editor.snapshot();
    const strip = node => {
      if (!node || typeof node !== 'object') return;
      if (String(node.type).startsWith('ev_beacon')) delete node.inputs.A1;
      Object.values(node).forEach(strip);
    };
    strip(saved);
    editor.restore(saved);
    const old = (await send('convert',{program:editor.read()})).source;
    const others = ["robot.remote_is('beacon')",'robot.beacon_heading (p)','"op":"beacon_distance","args"'].map(text => beaconChannels(text).length);
    return {back:back === source,menu,rows,tones,words,old,others};
  });
  assert.ok(lights.back);
  assert.deepEqual(lights.menu,['1','2','3','4']);
  assert.deepEqual(lights.rows.slice(4),[['Beacon direction, channel 3','0'],['Beacon distance, channel 3 (−1 if missing)','-1'],
    ['Beacon direction, channel 4','0'],['Beacon distance, channel 4 (−1 if missing)','-1']]);
  assert.deepEqual(lights.tones,[false,true,false]);
  assert.match(lights.words.join(' | '),/IR beacon distance · port 4 · channel 3.*IR beacon direction · port 4 · channel 1/);
  assert.match(lights.old,/robot\.beacon_distance\(4, 1\) > robot\.beacon_heading\(4, 1\)/);
  assert.deepEqual(lights.others,[0,4,4]);
  // Searching and adding up a list, and int(), from blocks to Python and back.
  const lists = await page.evaluate(async () => {
    const node = (op,...args) => ({op,args}), value = node('find',9,'s');
    const program = [{op:'start',args:[],body:[node('append',4,'s'),node('append',9,'s'),
      {op:'if',args:[node('contains',9,'s')],body:[node('write',value,1)]},
      ...['total','highest','lowest'].map(op => node('write',node(op,'s'),2)),
      node('write',node('trunc',node('divide',-7,2)),3)]}];
    editor.load(program);
    const {source} = await send('convert',{program:editor.read()});
    const again = (await send('convert',{source})).program;
    editor.load(again);
    const {events} = await send('simulate',{program:editor.read()});
    const toolbox = editor.workspace.getToolbox();
    toolbox.setSelectedItem(toolbox.getToolboxItems()[8]);
    const flyout = editor.workspace.getFlyout().getWorkspace();
    const menu = ['contains','find','tally'].map(op => flyout.getBlocksByType('ev_'+op).length);
    toolbox.clearSelection();
    return {same:[again,editor.read()].every(p => JSON.stringify(p) === JSON.stringify(program)),source,menu,
      words:editor.outline().slice(3).map(row => row.words),shown:events.filter(e => e[1] === 'write').map(e => e[2])};
  });
  assert.ok(lists.same,lists.source);
  assert.deepEqual(lists.menu,[1,1,1]);
  assert.deepEqual(lists.shown,[2,13,9,4,-3]);
  assert.deepEqual(lists.words,['if (9 is in s) then','write (position of 9 in s) on line 1','write (sum of s) on line 2',
    'write (largest of s) on line 2','write (smallest of s) on line 2','write (without decimals ((-7 ÷ 2))) on line 3']);
  // Menu labels fit their subject. The stored state is identical in every language.
  await language('ru');
  const states = await page.evaluate(()=>{
    const program=[{op:'start',args:[],body:[
      {op:'wait_button',args:['left','pressed']},{op:'wait_touch',args:[1,'pressed']},
      {op:'wait_color',args:[3,'none']},{op:'wait_angle',args:[2,'>=',45]}
    ]}];
    editor.load(program);
    return [editor.outline().slice(1).map(row=>row.words),editor.read()[0].body.map(b=>b.args[1])];
  });
  assert.match(states[0][0],/«влево» будет нажата/);
  assert.match(states[0][1],/будет нажат$/);
  assert.match(states[0][2],/нет цвета$/);
  assert.match(states[0][3],/≥ 45°$/);
  assert.deepEqual(states[1],['pressed','pressed','none','>=']);
  await language('nb');
  assert.equal(await page.evaluate(()=>editor.outline()[3].words),'vent til fargesensor 3 viser ingen farge');
  const branchWords = await page.evaluate(()=>{
    editor.load([{op:'start',args:[],body:[{op:'if_else',args:[true],
      body:[{op:'broadcast',args:['hello , ( world )']}],otherwise:[{op:'wait',args:[1]}]}]}]);
    return editor.outline().slice(1).map(row=>row.words);
  });
  assert.deepEqual(branchWords,['hvis sann','send meldingen hello , ( world )','ellers','vent 1 s']);
  const sweep = () => page.evaluate(async () => {
    const {blocks} = await send('init');
    if (blocks.mark?.group !== 'Events' || blocks.mark.hidden) throw Error('Missing marker in Events');
    const start = body => [{op:'start', args:[], body}];
    for (const [op, {kind,args}] of Object.entries(blocks)) {
      const b = {op, args:Object.values(args).map(x => Array.isArray(x) ? x[0] :
        typeof x === 'string' && x.startsWith('@') ? x.slice(1) : x)};
      if (op === 'wheels') b.args[2] = 'turned';
      if (['hat','loop','branch'].includes(kind)) b.body = [{op:'wait',args:[1]}];
      if (kind === 'branch') b.otherwise = [{op:'clear',args:[]}];
      const program = kind === 'hat' ? [b] : start(['bool','value'].includes(kind) ?
        [{op:'set',args:['result', b]}] : [b]);
      editor.load(program);
      const actual = editor.read();
      if (typeof args.port === 'number') {
        const sensor=editor.workspace.getBlocksByType('ev_'+op)[0];
        const port=sensor.getInputTargetBlock('A'+Object.keys(args).indexOf('port'));
        if (port.type !== 'lit_port') throw Error('Missing sensor port menu on '+op);
      }
      if (JSON.stringify(actual) !== JSON.stringify(program)) throw Error(op+' was changed by Blockly');
    }
    const toolbox = editor.workspace.getToolbox();
    for (const item of toolbox.getToolboxItems()) toolbox.setSelectedItem(item);
    return Object.keys(blocks).length;
  });
  let count = 0;
  for (const id of ['nb','ru','de','en']) {
    await language(id);
    const operations = await sweep();
    assert.equal(operations,122,id+' operation count');
    count += operations;
  }
  // A Python file cannot preserve a loose stack. Even the starter tab must survive New.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('#play:enabled');
  await page.evaluate(() => {
    const block = editor.workspace.newBlock('ev_wait');
    block.initSvg(); block.render(); block.moveBy(420,40);
  });
  await page.click('#python');
  await page.click('#mismatchSkip');
  await done();
  await click('save');
  assert.equal(await status(),await page.evaluate(() => t('savedLoose')));
  await click('new');
  assert.deepEqual(await tabs(),['• my_lesson.py','my_lesson_2.py']);
  await page.locator('.tab button').first().click();
  assert.equal(await page.evaluate(() => editor.loose().length),1);
  assert.deepEqual(errors,[]);
  console.log(count+' blocks round-tripped. Desktop, tablet and phone passed offline.');
})().catch(async error => {
  console.error(error);
  if (page) console.error(await page.textContent('footer').catch(() => 'No footer'));
  process.exitCode = 1;
}).finally(async () => { proc.kill(); if (browser) await browser.close(); });
