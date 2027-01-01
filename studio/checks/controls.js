// Runs inside the packaged WebView under the two platform test harnesses.
(() => {
  const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
  const check = (ok,label) => { if (!ok) throw Error(language+' '+innerWidth+' '+label); };
  const body = () => editor.read()[0].body;
  const load = steps => editor.load([{op:'start',args:[],body:steps}]);
  async function choose(element) {
    element.scrollIntoView({block:'nearest',inline:'nearest'});
    await pause(60);
    const r=element.getBoundingClientRect();
    const zoom=parseFloat(getComputedStyle(element.closest('#piano,#drive')).zoom)||1;
    // Older WebViews report client rectangles before CSS zoom. Android
    // instrumentation needs a point on the visible, scaled control.
    const inside=(x,y)=>element.contains(document.elementFromPoint(x,y));
    const point=[1,zoom].map(scale=>({
      x:(r.left+r.width/2)*scale,
      y:(r.top+r.height*(element.matches('.white') ? .8 : .5))*scale,
      scale
    })).find(({x,y})=>inside(x,y));
    check(point,'covered '+[element.title,r.left,r.top,r.width,r.height,zoom,innerWidth,innerHeight]);
    const {x,y,scale}=point;
    check(r.height*scale>=32 && r.width*scale>=25 && r.left*scale>=-1 && r.right*scale<=innerWidth+1 &&
      r.top*scale>=-1 && r.bottom*scale<=innerHeight+1,'unreachable '+element.outerHTML.slice(0,70));
    if (!window.testPointer) return element.click();
    let hit;
    const track=e=>{hit=[e.pointerType,Math.round(e.clientX),Math.round(e.clientY),
      e.target.closest('button')?.dataset.midi || e.target.tagName];};
    document.addEventListener('pointerdown',track,true);
    window.testPoint=[x,y];
    for (let i=0; i<600 && window.testPoint; i++) await pause(50);
    check(!window.testPoint,'pointer timed out');
    for (let i=0; i<100 && !hit; i++) await pause(50);
    document.removeEventListener('pointerdown',track,true);
    window.lastHit=JSON.stringify({x,y,hit});
    await pause(150);
  }
  async function panel(step,id,selector) {
    load([step]);
    await Blockly.renderManagement.finishQueuedRenders();
    const block=editor.workspace.getBlocksByType('ev_'+step.op)[0];
    editor.workspace.centerOnBlock(block.id,true);
    const field=block.getInputTargetBlock('A0').getField('VALUE');
    (id==='piano'?Piano:DrivePanel).open(field);
    await pause(480);
    const box=$(id);
    check(!box.hidden && box.scrollWidth<=box.clientWidth+1,id+' overflow '+[box.hidden,box.scrollWidth,box.clientWidth]);
    await choose(box.querySelector(selector));
    const chosen=id==='piano'?'E4':50;
    for (let i=0; i<200 && body()[0].args[0]!==chosen; i++) await pause(50);
    check(body()[0].args[0]===chosen,id+' selection '+window.lastHit);
    if (id==='drive') {
      await choose(box.querySelector('[data-pace="50"]'));
      for (let i=0; i<200 && body()[0].args[3]!==50; i++) await pause(50);
      check(body()[0].args[3]===50,'speed');
    }
    (id==='piano'?Piano:DrivePanel).close();
  }
  // Drive once on the field, with the packaged compiler and the packaged drawing code.
  async function drivingField() {
    const wasShown=document.querySelector('aside').classList.contains('shown');
    const until=async(ok,label)=>{
      for (let i=0; i<600 && !ok(); i++) await pause(50);
      check(ok(),label);
    };
    editor.load((await send('convert',{source:"robot.drive(0, 1, 'seconds', 40)"})).program);
    $('openLab').click();
    check(SimLab.opened(),'simulator closed');
    $('simModes').querySelector('[data-mode=field]').click();
    const robot=()=>document.querySelector('#fieldView .sf-mat [data-object="-1"]');
    await until(robot,'no robot on the field');
    lastResult=null;
    $('labRun').click();
    await until(()=>lastResult && !busy,'no run on the field');
    const {field}=lastResult, first=field?.[0][1], last=field?.at(-1)[1];
    check(field?.length>1 && Math.hypot(last.x-first.x,last.y-first.y)>50,'robot did not drive');
    check(robot().getBoundingClientRect().width>10,'robot not visible');
    stopReplay();
    $('simModes').querySelector('[data-mode=constant]').click();
    $('backToCode').click();
    check(!SimLab.opened(),'simulator still open');
    showPanel(wasShown);
  }
  async function run() {
    // The same dry run gates activation of a downloaded compiler.
    await studioCore.verifyRunner();
    // Exercise the installed engine's saved-workspace migration depth.
    const stack={type:'ev_start'};
    let tail=stack, count=0;
    for (let i=0; i<900; i++) tail=(tail.next={block:{type:'ev_clear'}}).block;
    upgradeWorkspace({blocks:{blocks:[stack]}},()=>count++);
    check(count===901,'incomplete saved stack');
    const before=editor.snapshot(), ws=editor.workspace;
    const toolbox=ws.getToolbox(), flyout=ws.getFlyout();
    const menus=new Set();
    for (const item of toolbox.getToolboxItems()) {
      toolbox.setSelectedItem(item);
      await Blockly.renderManagement.finishQueuedRenders();
      for (const block of flyout.getWorkspace().getAllBlocks(false)) {
        for (const field of block.getFields()) {
          if (!(field instanceof Blockly.FieldDropdown)) continue;
          const options=field.getOptions(false);
          check(options.length && options.every(([name])=>name && !String(name).includes('file://')),block.type);
          menus.add(block.type+field.name);
        }
      }
    }
    toolbox.clearSelection();
    await pause(180);
    check(menus.size>10,'missing field menus '+menus.size);
    await panel({op:'note',args:['C4',0.25]},'piano','[data-midi="64"]');
    await panel({op:'drive',args:[0,1,'seconds',25]},'drive','[data-turn="50"]');
    for (const source of [ ...Object.values(samples),
        "robot.note('E4', 0.25)\nrobot.drive_until(robot.pressed(1), 0, 25)\nrobot.motor_until('A', robot.pressed(1), 25)"]) {
      const {program}=await send('convert',{source});
      editor.load(program);
      const fromBlocks=(await send('convert',{program:editor.read()})).source;
      const {size}=await send('compile',{source:fromBlocks});
      const result=await send('simulate',{source:fromBlocks,inputs:{touch1:[[0,0],[1,1]]}});
      check(size>0 && result.events,'lesson');
    }
    await drivingField();
    editor.restore(before);
    return 'passed';
  }
  window.controlsResult=null;
  run().then(value=>window.controlsResult=value,error=>window.controlsResult=String(error));
})();
