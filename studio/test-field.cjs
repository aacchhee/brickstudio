// Exercise the real board and portable files offline, with no compiler or device bridge.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
process.chdir(__dirname);

async function check(browser) {
  const page=await browser.newPage({viewport:{width:780,height:920},hasTouch:true});
  const errors=[];
  page.setDefaultTimeout(30000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{ if (/^https?:/.test(r.url())) errors.push(r.url()); });
  await page.context().setOffline(true);
  await page.setContent('<section id="fieldView" class="simBox" hidden></section>');
  for (const path of ['web/style.css','dist/editor/jsxgraph.css','web/simulator.css','web/field.css'])
    await page.addStyleTag({path});
  for (const path of ['dist/editor/languages.js','web/locale.js','dist/editor/jsxgraphcore.js',
    'dist/editor/robot-field.js','web/field.js','dist/editor/port-profiles.js']) await page.addScriptTag({path});
  await page.evaluate(()=>{
    window.simText=(...words)=>words[Object.keys(Languages.names).indexOf(language)];
    window.browserStudio=true;
    window.pywebview={api:{request(){throw Error('Unexpected bridge call');}}};
    window.changes=0;
    const host=document.getElementById('fieldView');
    SimField.mount(host,()=>{changes++;});
    host.hidden=false;
  });
  const mat=page.locator('.sf-mat');
  const robot=mat.locator('[data-object="-1"]').first();
  const config=()=>page.evaluate(()=>SimField.config());
  const model=page.locator('.sf-model');
  const field=page.getByLabel('Start on',{exact:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  const show=async time=>page.evaluate(t=>SimField.render({field:[
    [0,{x:220,y:360,heading:0,range:600,sensors:{distance4:600}}],
    [1,{x:820,y:360,heading:0,range:0,sensors:{distance4:0},contact:true}]
  ]},t),time);
  await robot.waitFor();
  const initial=await config();
  const initialBox=await robot.boundingBox();
  await show(1);
  assert.ok((await robot.boundingBox()).x>initialBox.x+100);
  assert.equal(await page.locator('.sf-notice').textContent(),'Contact');
  await show(0);
  const back=await robot.boundingBox();
  assert.ok(Math.abs(back.x+back.width/2-initialBox.x-initialBox.width/2)<1);
  assert.deepEqual(await config(),initial);
  await button('Back to start').tap();

  // Drag the robot by mouse, then by touch. All coordinates are in mat mm.
  const box=await mat.boundingBox();
  const point=(x,y)=>[box.x+box.width*x/1400,box.y+box.height*y/720];
  await page.mouse.move(...point(220,360));
  await page.mouse.down();
  await page.mouse.move(...point(320,360),{steps:6});
  await page.mouse.up();
  assert.ok(Math.abs((await config()).x-320)<5);
  const client=await page.context().newCDPSession(page);
  const touch=async(type,x)=>{
    const [px,py]=point(x,360);
    await client.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x:px,y:py}]:[]});
  };
  await touch('touchStart',320);
  for (let x=340;x<=440;x+=20) await touch('touchMove',x);
  await touch('touchEnd');
  await client.detach();
  const moved=await config();
  assert.ok(Math.abs(moved.x-440)<5);
  await mat.press('ArrowUp');
  assert.ok((await config()).y<moved.y);
  await button('Zoom in').tap();
  assert.ok((await mat.boundingBox()).width>1.4*box.width);
  await button('Zoom out').tap();

  // Walls may temporarily overlap during an edit. The student can move them back.
  await page.mouse.move(...point(925,360));
  await page.mouse.down();
  await page.mouse.move(...point(moved.x,360),{steps:4});
  await page.mouse.up();
  assert.equal(await page.locator('.sf-notice').textContent(),'Move the robot off the wall.');
  await page.locator('.sf-props [data-value=x]').fill('92.5');
  await page.locator('.sf-props [data-value=x]').press('Enter');
  await mat.press('Shift+ArrowRight');
  assert.equal((await config()).items[0].x,926);

  await button('+ Strip').tap();
  await button('black').tap();
  const reflection=page.locator('[data-value=reflection]');
  assert.equal(await reflection.inputValue(),'8');
  await reflection.fill('41');
  await reflection.press('Enter');
  assert.equal((await config()).items.at(-1).reflection,41);
  await button('blue').tap();
  assert.equal(await reflection.inputValue(),'22');
  assert.equal((await config()).items.at(-1).reflection,undefined);
  assert.equal((await config()).items.at(-1).color,2);
  await button('Remove').click();
  await button('+ Wall').tap();
  await page.locator('.sf-picker').selectOption('-1');
  await button('+15°').tap();
  const course=await config();
  const before=await page.evaluate(()=>changes);
  await model.selectOption('simple-sugo');
  assert.equal(await page.evaluate(()=>changes),before+1);
  const saved=await config();
  assert.equal(saved.ports,'AD');
  assert.deepEqual(saved.items,course.items);
  assert.equal(saved.heading,15);
  const fold=page.locator('.sf-transfer');
  await fold.locator('> summary').click();
  const download=async kind=>{
    await fold.locator('select').selectOption(kind);
    const pending=page.waitForEvent('download');
    await button('Save JSON').click();
    const result=await pending;
    assert.ok(result.suggestedFilename().endsWith('.json'));
    return JSON.parse(fs.readFileSync(await result.path(),'utf8'));
  };
  const only=await download('field'), full=await download('setup'), profile=await download('robot');
  assert.deepEqual(Object.keys(only).sort(),['field','format','start','units','version']);
  assert.deepEqual(only.start,{x:saved.x,y:saved.y,heading:15});
  assert.deepEqual(only.field.items,saved.items);
  assert.equal(full.robot.model,'simple-sugo');
  assert.deepEqual(profile,{format:'robot-profile',version:1,units:'mm',robot:full.robot});

  // The generated profiles drive both the model menu and the wheel stand.
  const builtins=await page.evaluate(()=>PortProfiles.filter(p=>p.simulation)
    .map(p=>[p.id,JXG.RobotField.robot(p.simulation),SimField.sizes[p.id],SimField.signFor(p)]));
  for (const [id,spec,size,sign] of builtins) {
    if (id==='bare') continue;
    await model.selectOption(id);
    assert.deepEqual(await page.evaluate(()=>SimField.profile()),spec);
    assert.deepEqual(size,[spec.diameter,spec.spacing]);
    assert.equal(sign,spec.sign);
    assert.deepEqual((await config()).items,saved.items);
  }
  await model.selectOption('simple-sugo-standard');
  await page.locator('.sf-hardware > summary').click();
  const sensors=page.locator('.sf-plugs select');
  await sensors.nth(1).selectOption('touch');
  assert.deepEqual((await config()).colorOrder,[3,1]);
  await sensors.first().selectOption('gyro');
  assert.equal((await config()).colorOrder,undefined);
  assert.equal((await config()).sideOffset,-56);
  await sensors.first().selectOption('color');
  assert.deepEqual((await config()).colorOrder,[3,1]);
  assert.equal((await config()).colorSpacing,112);
  assert.equal((await config()).sideOffset,0);
  await page.locator('.sf-hardware > summary').click();
  await model.selectOption('simple-sugo');
  await field.selectOption('line');
  assert.equal((await config()).model,'simple-sugo');
  await model.selectOption('bobb3e');
  const other=await config();
  assert.equal(other.sign,-1);
  assert.ok(other.driveRatio>0 && other.driveRatio!==1);
  const upload=async text=>{
    const picker=page.waitForEvent('filechooser');
    await button('Open JSON').click();
    await (await picker).setFiles({name:'course.json',mimeType:'application/json',buffer:Buffer.from(text)});
  };
  await upload(JSON.stringify(profile));
  await fold.getByText('Robot opened',{exact:true}).waitFor();
  assert.deepEqual(await config(),{...other,...full.robot});
  await model.selectOption('bobb3e');
  await upload('\ufeff'+JSON.stringify(only));
  await fold.getByText('Field opened',{exact:true}).waitFor();
  assert.deepEqual(await config(),{...other,...only.start,items:saved.items,layout:saved.layout});
  await upload(JSON.stringify({...full,program:'ignore',recordings:[1],robot:{...full.robot,source:'ignore'}}));
  await page.waitForFunction(()=>SimField.config().model==='simple-sugo');
  assert.deepEqual(await config(),saved);
  const custom={...profile,robot:{...profile.robot,model:'my-robot',diameter:45.67,driveRatio:1.2}};
  await upload(JSON.stringify(custom));
  await page.waitForFunction(()=>SimField.config().model==='');
  assert.deepEqual(await config(),{...saved,...custom.robot,model:''});
  await page.evaluate(s=>SimField.load(s),saved);

  // Bad or oversized files may not erase a valid setup or introduce program data.
  for (const text of ['{',JSON.stringify({...full,version:99}),JSON.stringify({...full,start:{x:0,y:0,heading:0}}),
    JSON.stringify({...profile,robot:{...profile.robot,sensors:['bad']}}),
    JSON.stringify({...profile,robot:{...profile.robot,driveRatio:0}}),
    JSON.stringify({...full,robot:{...full.robot,ports:'AA'}}),' '.repeat(65536)+JSON.stringify(full)]) {
    await fold.locator('select').selectOption('field');
    assert.equal(await fold.locator('output').textContent(),'');
    await upload(text);
    await fold.locator('.sf-error').waitFor();
    assert.deepEqual(await config(),saved);
  }

  // Bare bricks start disconnected. The same port controls also work outside
  // the field tab, and restoring a profile must not trigger the change hook.
  await model.selectOption('bare');
  const plugs=page.locator('#fieldView .sf-plugs select');
  const motors=page.locator('#fieldView .sf-motors input');
  assert.equal(await motors.count(),4);
  assert.equal(await plugs.count(),4);
  assert.equal(await page.locator('[data-value=diameter],[data-value=driveRatio]').count(),0);
  assert.deepEqual((await config()).motors,[]);
  assert.deepEqual((await config()).sensors,['','','','']);
  await motors.nth(3).check();
  await motors.nth(0).check();
  await plugs.nth(2).selectOption('color');
  await page.evaluate(()=>{
    const box=SimField.attachments();
    box.id='extra';
    document.body.append(box);
  });
  await page.locator('#extra input[value=D]').uncheck();
  await page.locator('#extra select').first().selectOption('touch');
  await page.evaluate(()=>document.getElementById('extra').remove());
  assert.equal(await motors.nth(3).isChecked(),false);
  assert.equal(await plugs.first().inputValue(),'touch');
  const bare=await download('robot');
  assert.equal(bare.robot.model,'bare');
  assert.equal(bare.robot.ports,'');
  assert.deepEqual(bare.robot.motors,['A']);
  assert.deepEqual(bare.robot.sensors,['touch','','color','']);
  await model.selectOption('bobb3e');
  await upload(JSON.stringify(bare));
  await page.waitForFunction(()=>SimField.config().model==='bare');
  assert.deepEqual(await page.evaluate(()=>SimField.profile()),bare.robot);
  const count=await page.evaluate(()=>changes);
  await page.evaluate(()=>SimField.setProfile('',true));
  assert.equal(await page.evaluate(()=>changes),count);
  assert.deepEqual((await config()).items,saved.items);
  await page.evaluate(spec=>SimField.setProfile(spec),full.robot);
  assert.equal(await page.evaluate(()=>changes),count+1);
  assert.deepEqual(await config(),saved);
  await page.evaluate(({driveRatio,...legacy})=>SimField.load(legacy),saved);
  assert.equal((await config()).driveRatio,1);
  await page.evaluate(s=>SimField.load(s),saved);
  await fold.locator('select').selectOption('field');

  for (const bridge of ['mobile','studioCore','pywebview']) {
    await page.evaluate(key=>{
      window.browserStudio=false;
      window.mobile=window.studioCore=window.pywebview=undefined;
      const api={request(){throw Error('Unexpected device bridge call');}};
      window[key]=key==='pywebview'?{api}:api;
      SimField.localize();
    },bridge);
    assert.equal(await button('Save JSON').count(),0);
    assert.ok(await fold.locator('textarea').isVisible());
  }
  await button('Copy JSON').click();
  assert.deepEqual(JSON.parse(await fold.locator('textarea').inputValue()),only);
  await model.selectOption('endeavour');
  await fold.locator('textarea').fill(JSON.stringify(full));
  await button('Use pasted JSON').click();
  assert.deepEqual(await config(),saved);
  for (const lang of ['en','nb','ru','de']) {
    await page.evaluate(id=>{language=id;SimField.localize();},lang);
    await robot.waitFor();
    assert.equal(await page.evaluate(()=>Object.keys(JXG.boards).length),1);
    for (const width of [320,820]) {
      await page.setViewportSize({width,height:840});
      assert.ok(await page.locator('#fieldView').evaluate(el=>el.scrollWidth<=el.clientWidth));
    }
  }
  assert.deepEqual(errors,[]);
}
(async()=>{
  const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':'chromium'});
  try { await check(browser); } finally { await browser.close(); }
  console.log('JSXGraph field editing, replay, JSON transfer and offline layout passed.');
})().catch(e=>{ console.error(e);process.exitCode=1; });
