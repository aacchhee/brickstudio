// Exercise the real sensor editor offline, without any physical or native bridge.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {spawnSync}=require('node:child_process');
const fs=require('node:fs'), path=require('node:path');
process.chdir(__dirname);

async function check(browser) {
  const page=await browser.newPage({viewport:{width:760,height:750},hasTouch:true});
  const errors=[];
  page.setDefaultTimeout(30000);
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>errors.push(request.url()));
  await page.context().setOffline(true);
  await page.setContent('<div id="readings"></div>');
  for (const path of ['dist/editor/jsxgraph.css','web/style.css','web/scenarios.css']) await page.addStyleTag({path});
  for (const path of ['dist/editor/jsxgraphcore.js','dist/editor/languages.js','web/locale.js','web/symbols.js','web/scenarios.js'])
    await page.addScriptTag({path});
  await page.evaluate(()=>{
    window.simText=(...translations)=>translations[Object.keys(Languages.names).indexOf(language)];
    SimInputs.mount(document.getElementById('readings'),()=>{});
  });
  const values=()=>page.evaluate(()=>SimInputs.values());
  const load=saved=>page.evaluate(saved=>SimInputs.load(saved),saved);
  const save=()=>page.evaluate(()=>SimInputs.config());
  const label=key=>page.getByLabel(key,{exact:true});
  const type=async(key,text)=>{
    await label(key).fill(String(text));
    await label(key).press('Tab');
  };
  // Use the same offline board as the editor. Rebuilding a channel must
  // release the old board, including when its parent is hidden or detached.
  const boardCount=n=>page.waitForFunction(n=>Object.keys(JXG.boards).length===n,n);
  await boardCount(1);
  const boardRows=()=>page.evaluate(()=>Object.values(JXG.boards)[0].objectsList
    .filter(p=>p.elType==='point').map(p=>[p.X(),p.Y()]));
  const initial=await save();
  assert.deepEqual(await boardRows(),initial.series.distance4);
  await page.evaluate(()=>document.getElementById('readings').hidden=true);
  await boardCount(0);
  await page.evaluate(()=>document.getElementById('readings').hidden=false);
  await boardCount(1);
  assert.deepEqual(await values(),{distance4:[[0,180],[1,50],[2,40]]});
  assert.equal(await label('s').isDisabled(),true);
  assert.equal(await label('Remove reading').isDisabled(),true);
  await label('Next').tap();
  await type('s',1.5);
  assert.equal(await label('Distance').evaluate(el=>el===document.activeElement),true);
  await type('Distance',6.5);
  await type('Distance',300);
  assert.equal(await label('Distance').inputValue(),'6.5');
  assert.deepEqual((await values()).distance4[1],[1.5,65]);
  await label('Unit').selectOption('mm');
  await label('Next').tap();
  assert.equal(await label('Distance').inputValue(),'40');
  await page.getByText('+ Reading').tap();
  assert.equal((await values()).distance4.length,4);
  await type('s',12);
  const edge=await page.locator('.si-edit').boundingBox();
  assert.ok((await page.locator('.picked').boundingBox()).x<edge.x+edge.width);
  await label('Remove reading').tap();
  await label('Port').selectOption('2');
  assert.deepEqual((await values()).distance2,[[0,180],[1.5,65],[2,40]]);
  await load(initial);

  // Drag, add and delete directly on a step chart.
  const dot=await page.locator('.si-dot').nth(1).boundingBox();
  const x=dot.x+dot.width/2,y=dot.y+dot.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+60,y-25,{steps:5});
  await page.mouse.up();
  const [seconds,reading]=(await values()).distance4[1];
  assert.ok(seconds>1 && seconds<2 && reading>50);
  assert.deepEqual(await boardRows(),(await values()).distance4);
  await page.locator('.si-edit').tap({position:{x:110,y:110}});
  assert.equal((await values()).distance4.length,4);
  await label('Remove reading').tap();
  await load(initial);
  // A finger that scrolls over the graph adds nothing. A finger on a reading drags it.
  const touch=await page.context().newCDPSession(page);
  const swipe=async(x,y,dx,dy)=>{
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for (let i=1;i<=6;i++) await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/6,y:y+dy*i/6}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  const chart=await page.locator('.si-edit').boundingBox();
  await swipe(chart.x+110,chart.y+110,0,-90);
  assert.deepEqual(await values(),initial.series);
  const handle=await page.locator('.si-dot').nth(1).boundingBox();
  await swipe(handle.x+handle.width/2,handle.y+handle.height/2,40,-30);
  assert.equal((await values()).distance4.length,3);
  assert.ok((await values()).distance4[1][0]>1 && (await values()).distance4[1][1]>50);
  await load(initial);
  // Match pointer coordinates to the actual display scale on a zoomed tablet.
  await page.evaluate(()=>document.getElementById('readings').style.zoom='1.5');
  await page.waitForFunction(()=>Object.values(JXG.boards)[0].canvasWidth===document.getElementById('sensorChart').clientWidth);
  const zoomed=await page.locator('.si-dot').last().boundingBox();
  await page.touchscreen.tap(zoomed.x+zoomed.width/2,zoomed.y+zoomed.height/2);
  assert.equal(await label('s').inputValue(),'2');
  await page.evaluate(()=>document.getElementById('readings').style.zoom='1');
  for (const key of ['reflection1','touch1','ambient3','angle2','proximity4'])
    await label('Sensor examples').selectOption(key);
  const multiple=await save();
  assert.deepEqual(multiple.series.proximity4,[[0,70],[.8,20],[1.1,12]]);
  assert.deepEqual(multiple.series.reflection1,[[0,70],[.6,62],[.84,18],[.96,72]]);
  assert.equal(Object.keys(multiple.series).length,6);
  await page.evaluate(()=>SimInputs.choose('button0',0));
  await label('Brick button').selectOption('2');
  assert.deepEqual((await values()).button0,[[0,2]]);
  await load(multiple);
  assert.deepEqual(await values(),multiple.series);
  for (const rows of [[],[[1,0]],[[0,5],[0,3]],[[0,-4]],[[0,3000]],[[0,1],[2,0],[1,1]]])
    await assert.rejects(load({...initial,series:{distance4:rows}}));
  assert.deepEqual(await save(),multiple);
  assert.match(await page.evaluate(()=>SimInputs.describe('distance4',180)),/18 cm/);
  assert.doesNotMatch(await page.evaluate(()=>SimInputs.describe('proximity4',18)),/cm|mm|%/);

  const upload=text=>page.locator('input[type=file]').setInputFiles({
    name:'measurements.csv',mimeType:'text/csv',buffer:Buffer.from(text)
  });
  const csv=[
    'elapsed_ms,event,event_seq,p4_range_mm,p1_pressed,B_deg,B_speed_pct,v_count',
    '0,0,0,180,0,20,0,',
    '103,0,0,167,0,30,50,1',
    '314,0,0,,1,77,50,2',
    '314,7,1,,,,,3',
    '567,0,0,broken,0,150,50,4',
    '1080,0,0,50,0,160,50,5',
    '1660,0,0,40,1,170,0,6'
  ].join('\r\n');
  await upload('\ufeff'+csv);
  await page.locator('.si-compare').waitFor();
  assert.deepEqual((await values()).distance4,[[0,180],[.103,167],[1.08,50],[1.66,40]]);
  assert.deepEqual((await values()).touch1,[[0,0],[.103,0],[.314,1],[.567,0],[1.08,0],[1.66,1]]);
  assert.deepEqual(await page.evaluate(()=>SimInputs.markers()),[[.314,7]]);
  assert.match(await page.locator('.si-warning').innerText(),/2/);
  const inspect=page.getByRole('slider');
  await inspect.press('ArrowRight');
  assert.equal(await page.locator('.si-sample').innerText(),'CSV · 0.103 s · 16.7 cm');
  await inspect.press('End');
  assert.equal(await page.locator('.si-sample').innerText(),'CSV · 1.66 s · 4 cm');
  await type('From',.5);
  await type('From',.2);
  assert.equal(await label('To').evaluate(el=>el===document.activeElement),true);
  await type('To',1.08);
  await label('Port').selectOption('3');
  const clipped=await save();
  assert.deepEqual(await values(),{distance3:[[0,167],[.88,50]],touch1:[[0,0],[.114,1],[.367,0],[.88,0]]});
  assert.deepEqual(await page.evaluate(()=>SimInputs.markers()),[[.114,7]]);
  await load(initial);
  await load(clipped);
  assert.deepEqual(await save(),clipped);
  await page.evaluate(()=>SimInputs.render({events:[[.1,'mark',9]]},.114,
    {positions:{B:37},speeds:{B:30},variables:{count:8}}));
  assert.deepEqual(await page.locator('.si-compare td').allTextContents(),
    ['47','37','50','30','3','8','7','9']);
  await page.evaluate(()=>SimInputs.render({events:[]},.1,{positions:{B:0},speeds:{},variables:{}}));
  assert.deepEqual(await page.locator('.si-compare td').allTextContents(),
    ['0','0','50','0','1','—','—','—']);

  for (const text of ['invalid','elapsed_ms,p4_range_mm\n1,NaN','elapsed_ms,p1_pressed\n0,0\n0,1',
    'elapsed_ms,p1_pressed\n20,0\n10,1','elapsed_ms,p4_range_mm,p4_range_mm\n1,10,20']) {
    await assert.rejects(load({...clipped,recording:{...clipped.recording,text}}));
    assert.deepEqual(await save(),clipped);
  }
  await upload('elapsed_ms,p2_gyro_deg,p3_ir_relative,p1_ambient_pct,p4_light_pct\n0,-90,50,5,60\n');
  await page.getByText('2 · Gyro (°)').waitFor();
  assert.deepEqual(await values(),{angle2:[[0,-90]],proximity3:[[0,50]],ambient1:[[0,5]],reflection4:[[0,60]]});
  await upload('elapsed_ms,p1_color_id,p2_red_raw,p2_green_raw,p2_blue_raw,p3_gyro_dps\n0,1,15,8,4,-87');
  await page.getByText('1 · Color',{exact:false}).waitFor();
  assert.deepEqual(await values(),{color1:[[0,1]],rgb_red2:[[0,15]],rgb_green2:[[0,8]],rgb_blue2:[[0,4]],gyro_rate3:[[0,-87]]});

  await upload('elapsed_ms,p1_temperature_C\n0,21.50\n500,-3.25');
  await page.getByText('1 · Temperature',{exact:false}).first().waitFor();
  assert.deepEqual(await values(),{temperature1:[[0,21.5],[.5,-3.25]]});
  assert.match(await page.evaluate(()=>SimInputs.describe('temperature1',21.5)),/21\.5 °C/);
  const recorded=await save();
  await page.evaluate(()=>SimInputs.choose('temperature2'));
  assert.deepEqual((await values()).temperature2,[[0,20]]);
  await load(recorded);

  // Run the imported measurements through the shared Python runtime.
  await upload('elapsed_ms,p4_range_mm\n0,180\n1000,50\n2000,40');
  await page.getByText('4 · Distance').waitFor();
  const venv=path.resolve('../.venv/Scripts/python.exe');
  const run=spawnSync(fs.existsSync(venv)?venv:'python',['-c',
    'import sys,json\nfrom studio.api import request_json\nprint(request_json(sys.stdin.read()))'],
    {cwd:'..',input:JSON.stringify({method:'simulate',trace:true,seconds:3,inputs:await values(),
      source:"robot.drive_until(robot.distance(4, 'cm') < 5, 0, 30)"}),encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  const result=JSON.parse(run.stdout);
  assert.equal(result.seconds,2,run.stdout);
  // Missing baselines start at the first usable reading. Cropping never
  // imports a future value or changes the original absolute time scale.
  await upload('elapsed_ms,p1_pressed,p3_light_pct\n0,,70\n100,1,65\n61403,0,10\n70000,1,60');
  await page.getByText('1 · Touch').waitFor();
  assert.equal(await label('From').inputValue(),'0.1');
  assert.equal(await label('To').inputValue(),'60.1');
  assert.deepEqual(await values(),{touch1:[[0,1]],reflection3:[[0,65]]});
  await type('From',61);
  assert.deepEqual(await values(),{touch1:[[0,1],[.403,0],[9,1]],reflection3:[[0,65],[.403,10],[9,60]]});
  await label('Port').selectOption('0');
  assert.deepEqual(await values(),{reflection3:[[0,65],[.403,10],[9,60]]});
  await type('From',0);
  assert.deepEqual((await values()).reflection3[0],[0,70]);
  const single=await save();
  await load(initial);
  await load(single);
  assert.equal(await label('From').inputValue(),'0');
  await label('Port').selectOption('1');
  assert.equal(await label('From').inputValue(),'0.1');
  assert.deepEqual((await values()).touch1[0],[0,1]);
  // A one-sample peak must remain visible after drawing a dense file. The
  // playback cursor moves without rebuilding the curve or losing samples.
  const dense=await page.evaluate(()=>{
    const rows=Array.from({length:6001},(_,i)=>(10*i)+','+(i===3001?2500:10));
    SimInputs.load({unit:'cm',current:'p4_range_mm',recording:{
      text:'elapsed_ms,p4_range_mm\n'+rows.join('\n'),start:0,end:60000,ports:[4]
    }});
    const board=Object.values(JXG.boards)[0];
    const trace=board.objectsList.find(o=>o.rendNode?.classList.contains('si-trace'));
    const original=trace.dataX;
    const result={events:[]};
    for (let i=0;i<100;i++) SimInputs.render(result,i*.6,{});
    return {width:board.canvasWidth,length:trace.dataX.length,peak:Math.max(...trace.dataY),
      unchanged:original===trace.dataX,readings:SimInputs.values().distance4.length};
  });
  assert.equal(dense.peak,2500);
  assert.equal(dense.readings,6001);
  assert.ok(dense.length<=dense.width*8 && dense.unchanged);
  await inspect.press('End');
  assert.equal(await page.locator('.si-sample').innerText(),'CSV · 60 s · 1 cm');
  for (const saved of [multiple,clipped]) {
    await load(saved);
    for (const width of [300,660,850]) {
      await page.setViewportSize({width,height:740});
      for (const lang of ['en','de','nb','ru']) {
        await page.evaluate(l=>{language=l;SimInputs.localize();},lang);
        assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),lang+' at '+width);
      }
    }
  }
  await boardCount(1);
  await page.evaluate(()=>document.getElementById('readings').remove());
  await boardCount(0);
  assert.deepEqual(errors,[]);
  console.log('Sensor timeline, CSV measurements and replay passed.');
}
(async()=>{
  const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':'chromium'});
  try { await check(browser); } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
