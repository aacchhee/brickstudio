// Run the actual offline editor. The only bridge accepts portable requests.
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const path=require('node:path'),fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const playback=require('./web/replay.js');
process.chdir(__dirname);

function cursorTest() {
  const run={seconds:2,events:[],display:{},angles:{A:0,B:-400,C:0,D:0},led:'off',variables:{i:3},
    changes:[[0,'wheels','BC',-1],[0,'at',1,[0],1],[.2,'variable','i',1],[.3,'variable','i',2],
      [.35,'zero','B',-70],[1,'test',[0,'body',0],true,'if',1],[1,'at',1,null]],
    outputs:[[0,'move','BC',[-20,20],null],[.15,'led','green'],[.5,'tone',440,.3,50],
      [.6,'write','Hi',0,0,'normal'],[1,'move','C',[-20],null],[1.25,'clear']]};
  const readings={touch1:[[0,0],[.7,1],[.8,0]]};
  const cursor=playback(run,readings,[[.79,2]]);
  assert.equal(cursor.step(.7,1),.79);
  assert.equal(cursor.step(.79,-1),.7);
  const frame=cursor.seek(.75);
  assert.equal(frame.sensors.touch1,1);
  assert.equal(frame.positions.C,150);
  assert.equal(frame.sign,-1);
  assert.equal(frame.zeros.B,-70);
  assert.equal(frame.variables.i,2);
  assert.equal(frame.screen['0,0'][0],'Hi');
  for (const time of [.31,.22,1.05,.75,1.9,2,.02,0,.5]) {
    const next=cursor.seek(time);
    assert.deepEqual(next,playback(run,readings).seek(time));
  }
  assert.deepEqual(cursor.seek(.75),frame);
}
cursorTest();
const pending=[],methods=[];
const python=['../.venv/Scripts/python.exe','../.venv/bin/python'].find(fs.existsSync);
const proc=spawn(python?path.resolve(python):'python',['-u','-c',
  'import sys; from studio.api import request_json\nfor line in sys.stdin: print(request_json(line))'],
  {cwd:'..',stdio:['pipe','pipe','inherit'],env:{...process.env,PYTHONIOENCODING:'utf-8'}});
createInterface({input:proc.stdout}).on('line',line=>pending.shift()(line));
async function check(browser) {
  const page=await browser.newPage({viewport:{width:1350,height:870},hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
  page.on('request',req=>{if (/^https?:/.test(req.url())) errors.push(req.url());});
  await page.context().setOffline(true);
  await page.exposeFunction('nativeRequest',raw=>{
    const method=JSON.parse(raw).method;
    methods.push(method);
    assert.ok(['init','convert','check','problems','simulate'].includes(method),method);
    return new Promise(resolve=>{pending.push(resolve);proc.stdin.write(raw+'\n');});
  });
  await page.addInitScript(()=>{ window.pywebview={api:{request:window.nativeRequest}}; });
  page.setDefaultTimeout(30000);
  await page.goto(pathToFileURL(path.resolve('dist/editor/index.html')).href);
  await page.waitForSelector('#simulate:enabled');
  const ready=()=>page.waitForFunction(()=>!busy);
  const click=async id=>{ await page.click('#'+id); await ready(); };
  const sample=async key=>{ await page.selectOption('#simExample',key); await ready(); };
  const view=mode=>page.click('[data-mode="'+mode+'"]');
  const text=id=>page.textContent('#'+id);
  const capture=async name=>{
    if (process.env.SIM_PICTURES) await page.screenshot({path:path.join(process.env.SIM_PICTURES,name+'.png')});
  };
  await click('moreSim');
  await sample('distance');
  await click('labRun');
  await click('simPlay');
  assert.equal(await page.evaluate(()=>playing),false);
  assert.equal(await page.evaluate(()=>lastResult.seconds),2);
  const paused=await text('simTime');
  await click('saves');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#scenes',{state:'hidden'});
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(200);
  await page.locator('#simPlay').waitFor();
  const button=await page.locator('#simPlay').boundingBox();
  assert.ok(button.y>=0 && button.y+button.height<844);
  await page.setViewportSize({width:1350,height:870});
  await page.waitForTimeout(200);
  assert.equal(await text('simTime'),paused);
  await click('simNext');
  assert.match(await text('simTime'),/^1.00/);
  assert.match(await text('simLive'),/5 cm/);
  assert.match(await text('simLive'),/false/);
  await capture('readings');
  await click('simNext');
  assert.match(await text('simOutcome'),/Program stopped/);
  assert.match(await text('simLive'),/true/);
  await click('simPrev');
  assert.equal(await page.locator('.simAt').count(),1);
  await click('backToCode');
  await capture('editor');
  await click('moreSim');
  await page.selectOption('#simSpeed','.25');
  await click('simRestart');
  assert.equal(await page.evaluate(()=>playing),true);
  await click('simPlay');
  await page.locator('#timeline').fill('1.5');
  assert.match(await text('simTime'),/^1.50/);
  assert.match(await text('wheelNumbers'),/750°/);
  await click('flipRig');
  assert.match(await text('heading'),/backward/);
  await click('swapRig');
  assert.match(await text('wheelNumbers'),/^C/);
  await page.selectOption('#rig','');
  await click('saves');
  await page.fill('#sceneName','Stop');
  await page.click('#saveScene');
  await page.waitForSelector('#sceneList button');
  await page.click('#scenes form button');
  await view('field');
  await click('labRun');
  await click('simPlay');
  const stop=await page.evaluate(()=>lastResult.seconds);
  assert.equal(stop,2.26);
  await page.locator('#timeline').fill('1.6');
  await capture('track');
  await sample('line');
  await click('labRun');
  await click('simPlay');
  assert.equal(await page.evaluate(()=>lastResult.seconds),6);
  await page.locator('#timeline').fill('4');
  await capture('line');
  await click('saves');
  await page.click('#sceneList button:first-child');
  await page.waitForSelector('#scenes',{state:'hidden'});
  assert.equal(await page.evaluate(()=>SimInputs.values().distance4[1][1]),50);
  assert.equal(await page.evaluate(()=>files.name),'line.py');
  assert.equal(await page.isVisible('#seriesView'),true);
  await sample('bobb3e');
  await click('labRun');
  assert.equal(await page.evaluate(()=>lastResult.seconds),1.1);
  await click('simPlay');
  await page.locator('#timeline').fill('0.8');
  assert.equal(await page.inputValue('#rig'),'bobb3e');
  assert.match(await text('heading'),/Front −.*forward/);
  assert.deepEqual(await page.evaluate(()=>Object.keys(SimInputs.values())),['proximity4']);
  await click('simNext');
  assert.match(await text('simLive'),/① true.*② —/);
  await capture('bobb3e');
  await sample('sumo');
  assert.equal(await page.inputValue('#rig'),'simple-sugo');
  await click('labRun');
  assert.equal(await page.evaluate(()=>lastResult.seconds),.84);
  await click('simPlay');
  await page.locator('#timeline').fill('0.65');
  await capture('sumo');
  await page.evaluate(async()=>{ $('sample').value='touch'; await $('sample').onchange(); });
  assert.equal(await page.isVisible('#simLab'),false);
  await click('moreSim');
  assert.equal(await text('simName'),'touch.py');
  assert.equal(methods.filter(m=>m==='simulate').length,5);

  // A loop shows its test as the student wrote it, in both views.
  await view('constant');
  const lesson=async source=>{ await page.evaluate(async source=>fill(await send('convert',{source})),source); await ready(); };
  await lesson("x = 0\nwhile x < 3:\n    robot.beep(440, 0.4)\n    x += 1\nrobot.write('Score 7', 3)");
  for (const tab of ['blocks','python']) {
    await click('backToCode');
    await click(tab);
    await click('moreSim');
    await click('labRun');
    await click('simPlay');
    await page.locator('#timeline').fill('0.2');
    assert.match(await text('simLive'),/✓ true/,tab);
    await page.locator('#timeline').fill('1.2');
    assert.match(await text('simLive'),/× false/,tab);
  }
  // A finished result stays when the drawer closes or the program changes.
  await click('backToCode');
  const shown=()=>page.evaluate(()=>[$('screen').getAttribute('aria-label'),panel.querySelector('.badge').textContent]);
  const finished=await shown();
  assert.match(finished[0],/Score 7/);
  await click('compile');
  await page.evaluate(()=>{ $('code').value+='\n'; $('code').oninput(); });
  assert.deepEqual(await shown(),finished);
  // A value typed beside the program is used, also after an experiment on the field.
  await click('moreSim');
  await view('field');
  await click('backToCode');
  await lesson("robot.write(robot.distance(4, 'cm'), 1)");
  const faint=()=>page.evaluate(()=>$('fixedInputs').classList.contains('unused'));
  assert.equal(await faint(),true);
  await page.evaluate(()=>{ $('port').value='4'; showPanel(true); fields(); $('fixedInputs').open=true; });
  await page.locator('#sensorFields label').filter({hasText:'Distance'}).locator('input').fill('70');
  await click('simulate');
  assert.equal(await faint(),false);
  assert.match(JSON.stringify(await page.evaluate(()=>lastResult.display)),/"7(\.0)?"/);
  assert.deepEqual(errors,[]);
  console.log('Offline simulator, execution, replay, wheel stand, scenarios and field passed.');
}
(async()=>{
  const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':'chromium'});
  try { await check(browser); } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>proc.kill());
