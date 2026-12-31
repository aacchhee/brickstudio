'use strict';
// Simulator state stays out of capture(), portable lessons and the physical runner.
const SimLab=(()=>{
  let mode='constant', mounted=false, fieldConfig, oldDetails, marked=[], sourceLines;
  const examples={
    distance:"robot.drive_until(robot.distance(4, 'cm') < 5, 0, 50)",
    line:"for i in range(300):\n    if robot.reflection(3) < 25:\n        robot.start_tank(20, 35)\n    else:\n        robot.start_tank(35, 20)\n    robot.wait(0.02)\nrobot.stop_moving()",
    turn:"robot.drive(0, 1, 'seconds', 40)\nrobot.drive(-65, 0.6, 'seconds', 50)\nrobot.drive(0, 1, 'seconds', 40)",
    sumo:"robot.wheels('A', 'D')\nrobot.drive_until(robot.reflection(1) < 25, 0, 40)",
    bobb3e:"robot.drive_until(robot.proximity(4) < 20 or robot.timer() > 2, 0, -15)"
  };
  const title=()=>simText('Simulator','Simulator','Симулятор','Simulator');
  const more=()=>simText('Try more readings','Prøv flere målinger','Несколько измерений','Mehrere Messwerte');
  const modes=()=>({
    constant:simText('Fixed values','Faste verdier','Значения','Feste Werte'),
    series:simText('Readings & CSV','Målinger og CSV','Измерения и CSV','Messwerte & CSV'),
    field:simText('Driving field','Kjørebane','Поле','Fahrfeld')
  });
  const opened=()=>!$('simLab').hidden;
  function changed() {
    stopReplay();
    lastResult=null;
    if (mounted) {
      try { fieldConfig=mode==='field'?SimField.config():null; }
      catch { fieldConfig=mode==='field'?SimField.profile():null; } // The child can still move an overlapping wall.
      WheelStand.draw(undefined,fieldConfig);
    }
  }
  // A value typed beside the program is the one the student expects to be used.
  function typed() {
    if (!opened() && mode!=='constant') select('constant');
    else changed();
  }
  function localize() {
    $('openLab').textContent=title();
    $('moreSim').textContent='⤢  '+title()+(mode==='constant'?'':' · '+modes()[mode]);
    $('tryMore').textContent=more();
    $('backToCode').textContent='← '+t('guideEditor');
    $('labRun').textContent='▷ '+t('simulate');
    $('simLimit').ariaLabel=t('limit');
    $('simLimit').nextSibling.data=' '+t('second');
    $('simSpeed').ariaLabel=t('speed');
    $('simRestart').title=$('simRestart').ariaLabel=simText('Restart','Start på nytt','Сначала','Neustart');
    $('simPrev').title=$('simPrev').ariaLabel=simText('Previous change','Forrige endring','Назад','Vorige Änderung');
    $('simNext').title=$('simNext').ariaLabel=simText('Next change','Neste endring','Дальше','Nächste Änderung');
    $('saves').textContent=simText('My scenarios','Mine forsøk','Мои опыты','Meine Versuche');
    $('scenes').querySelector('h2').textContent=$('saves').textContent;
    $('scenes').querySelector('button').ariaLabel=t('close');
    $('sceneName').placeholder=$('sceneName').ariaLabel=simText('Name','Navn','Название','Name');
    $('saveScene').textContent=simText('Save here','Lagre her','Сохранить','Hier speichern');
    $('simExample').ariaLabel=t('examples');
    $('simExample').replaceChildren(new Option(t('examples'),''),
      new Option(simText('Stop below 5 cm','Stopp under 5 cm','Стоп ближе 5 см','Stopp unter 5 cm'),'distance'),
      new Option(simText('Follow the line','Følg linjen','По линии','Linie folgen'),'line'),
      new Option(simText('Turn left','Sving til venstre','Налево','Linkskurve'),'turn'),
      new Option('Simple SuGO · 25 %','sumo'), new Option('BOBB3E · IR','bobb3e'));
    for (const button of $('simModes').children) button.textContent=modes()[button.dataset.mode];
    if (mounted) { SimInputs.localize(); SimField.localize(); WheelStand.build(); }
  }
  function update() {
    const open=opened();
    $('simName').textContent=files.name;
    $('simLimit').value=$('limit').value;
    for (const button of $('simModes').children) {
      const id=button.dataset.mode;
      button.setAttribute('aria-pressed',String(mode===id));
      $(id+'View').hidden=mode!==id;
    }
    const details=$('fixedInputs');
    if (open && mode==='constant') {
      if (details.parentNode===panel) oldDetails=details.open;
      $('constantView').append(details);
      details.open=true;
    } else if (details.parentNode!==panel) {
      panel.append(details);
      details.open=oldDetails;
    }
    // Values that the chosen view doesn't use are faint until the student changes one.
    details.classList.toggle('unused',!open && mode!=='constant');
    $('moreSim').textContent='⤢  '+title()+(mode==='constant'?'':' · '+modes()[mode]);
    $('watch').hidden=!session;
    if (mounted && !session) {
      try { fieldConfig=mode==='field'?SimField.config():null; } catch { fieldConfig=mode==='field'?SimField.profile():null; }
      WheelStand.draw(undefined,fieldConfig);
    }
    if (open) session?.refresh();
  }
  function select(name) {
    if (mode!==name) {
      if (mode==='field') WheelStand.useProfile(SimField.profile());
      mode=name;
      changed();
    }
    update();
  }
  function open() {
    if (busy || stopping) return;
    Piano.close();
    DrivePanel.close();
    $('simLab').hidden=false;
    $('workbench').inert=panel.inert=true;
    $('watch').append($('transport'));
    if (!mounted) {
      SimInputs.mount($('seriesView'),changed);
      SimField.mount($('fieldView'),changed);
      WheelStand.build();
      mounted=true;
    }
    fields();
    update();
    $('backToCode').focus();
  }
  function close() {
    if (!opened()) return;
    $('simLab').hidden=true;
    $('workbench').inert=panel.inert=false;
    $('compactReplay').append($('transport'));
    update();
    if (!python) editor.resize();
  }
  function request() {
    const seconds=Number($('limit').value);
    if (seconds<.001 || seconds>60) throw Error(t('limit')+' 0.001–60');
    fieldConfig=mode==='field'?SimField.config():null;
    const values=fieldConfig ? (inputs.button0?{button0:inputs.button0}:{}) :
      {...inputs,...(mode==='series'?SimInputs.values():{})};
    sourceLines=python?$('code').value.split('\n'):null;
    const profile=SimField.profile();
    return {trace:true,seconds,inputs:values,...(fieldConfig?{field:fieldConfig}:{}),
      ...(profile.model==='bare'?{bare:profile}:{})};
  }
  let highlights='',lastLive='';
  function highlight(locations) {
    const key=JSON.stringify(locations);
    if (key===highlights) return;
    highlights=key;
    for (const node of marked) node.classList.remove('simAt');
    marked=[];
    window.PythonEditor?.executing?.(python ? locations.map(x=>x.line) : []);
    if (!python) for (const {path} of locations) {
      const node=editor.blockAt(path)?.getSvgRoot();
      if (node) { node.classList.add('simAt'); marked.push(node); }
    }
  }
  function clear() {
    highlight([]);
    $('watch').hidden=true;
    lastLive='';
    if (mounted) {
      SimInputs.render(null);
      SimField.render(null,0);
      WheelStand.draw(undefined,fieldConfig);
    }
  }
  function render(result,frame) {
    const {time,active,decisions,sensors,speeds,variables}=frame;
    const tests=[...decisions.values()].reverse();
    const locations=[...active.values()];
    for (const [at,,path,,,line] of tests) if (at===time) locations.push({path,line});
    highlight(locations);
    if (opened()) {
      $('watch').hidden=false;
      if (mode==='series') SimInputs.render(result,time,frame);
      if (mode==='field') SimField.render(result,time);
      WheelStand.draw(frame,fieldConfig);
    }
    const missing=result.missing || [];
    const values=Object.entries(sensors).filter(([key])=>!missing.includes(key))
      .map(([key,n])=>SimInputs.describe(key,n) || key+' '+n);
    const driving=Object.entries(speeds).map(([key,n])=>key+' '+(+n.toFixed(1))+' %');
    const data=Object.entries(variables).map(([key,n])=>key+' = '+String(n).slice(0,100));
    const signature=JSON.stringify([values,driving,data,tests]);
    if (signature===lastLive) return;
    lastLive=signature;
    const box=$('simLive');
    box.replaceChildren();
    function add(text,kind) {
      const el=document.createElement('span');
      el.className=kind;
      el.textContent=text;
      box.append(el);
    }
    for (const port of result.missingMotors || []) add(simText('No motor on','Ingen motor på',
      'Нет мотора на','Kein Motor an')+' '+port,'no');
    for (const key of missing) add((result.field?.length && /^(ambient|rgb|temperature|remote|beacon)/.test(key) ?
      simText('Not simulated on the field · default','Ikke simulert på banen · standardverdi',
        'На поле не моделируется · по умолчанию','Auf dem Feld nicht simuliert · Vorgabe') :
      simText('No matching sensor · default','Mangler sensor · standardverdi',
        'Нет датчика · по умолчанию','Kein passender Sensor · Vorgabe'))+' '+SimInputs.describe(key,sensors[key]),'no');
    for (const [at,,path,met,op,line,parts] of tests) {
      const block=!python && editor.blockAt(path), code=sourceLines?.[line-1]?.trim();
      // The virtual EV3 repeats until the opposite is true. Show the test as the student wrote it.
      const repeats=['until','wait_until'].includes(op) &&
        (block ? block.getFieldValue('MODE')==='while' : /^while\b/.test(code));
      const yes=repeats ? !met : met;
      const words=block ? editor.say(block) : code || pack().blocks[op]?.split('%')[0] || op;
      const sides=parts?'\n'+parts.map((part,i)=>(i?'② ':'① ')+(part===null?'—':choice(String(part)))).join('   '):'';
      add((yes?'✓ ':'× ')+choice(String(yes))+' · '+at.toFixed(2)+' '+t('second')+'\n'+words+sides,yes?'yes':'no');
    }
    for (const text of values) add(text,'measured');
    if (driving.length) add(driving.join('   '),'driving');
    for (const text of data) add(text,'stored');
    if (result.truncated) add(simText('Long run · partial replay','Lang kjøring · delvis avspilling',
      'Длинный запуск · неполный повтор','Langer Lauf · unvollständige Wiedergabe'),'no');
  }

  // One transaction per explicit save. A recording can exceed localStorage's
  // quota. The list reads only keys and never touches the lesson database.
  function storage(operation) {
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('brick-scenarios',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('scenes');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result;
        const tx=db.transaction('scenes','readwrite');
        const result=operation(tx.objectStore('scenes'));
        tx.oncomplete=()=>resolve(result.result);
        tx.onabort=()=>reject(tx.error);
        db.close();
      };
    });
  }
  function saveState() {
    return {version:1,mode,seconds:Number($('limit').value),fixed:{...inputs},wheels:WheelStand.config(),
      profile:SimField.profile(),readings:mode==='series'?SimInputs.config():null,field:mode==='field'?SimField.config():null};
  }
  function restore(state) {
    if (state?.version!==1 || !Object.hasOwn(modes(),state.mode) ||
        !Number.isFinite(state.seconds) || state.seconds<.001 || state.seconds>60 ||
        !Object.entries(state.fixed).every(([key,n])=>Number.isFinite(n) && SimInputs.describe(key,n)))
      throw Error(t('problem'));
    SimField.setProfile(state.profile ?? state.wheels?.model ?? '',true);
    WheelStand.load(state.wheels);
    if (state.mode==='series') SimInputs.load(state.readings);
    if (state.mode==='field') SimField.load(state.field);
    for (const key of Object.keys(inputs)) delete inputs[key];
    Object.assign(inputs,state.fixed);
    $('limit').value=state.seconds;
    $('button').value=String(inputs.button0 || 0);
    $('button').onchange();
    fields();
    mode=state.mode;
    changed();
    update();
  }
  const message=text=>{ $('scenes').querySelector('output').textContent=text; };
  // Our own messages explain the setup. Anything else came from the storage.
  const attempt=fn=>async()=>{ try { await fn(); } catch (e) { message(e?.constructor===Error ? e.message : t('local')); } };
  async function list() {
    const names=await storage(s=>s.getAllKeys()),box=$('sceneList');
    box.replaceChildren();
    for (const name of names) {
      const row=document.createElement('div'),load=document.createElement('button'),remove=document.createElement('button');
      load.textContent=name;
      load.onclick=attempt(async()=>{
        restore(await storage(s=>s.get(name)));
        $('scenes').close();
      });
      remove.ariaLabel=simText('Remove','Slett','Удалить','Löschen')+' '+name;
      remove.textContent='×';
      remove.onclick=()=>{
        remove.textContent=remove.ariaLabel+'?';
        remove.onclick=attempt(async()=>{
          await storage(s=>s.delete(name));
          await list();
        });
      };
      row.append(load,remove);
      box.append(row);
    }
  }
  function setup(simulate) {
    localize();
    $('moreSim').onclick=$('openLab').onclick=open;
    $('backToCode').onclick=()=>{
      close();
      if (document.documentElement.classList.contains('drawer')) {
        panel.classList.remove('shown');
        $('inspect').setAttribute('aria-expanded','false');
      }
      $('simulate').focus();
    };
    for (const button of $('simModes').children) button.onclick=()=>select(button.dataset.mode);
    $('tryMore').onclick=()=>{ open(); select('series'); };
    $('labRun').onclick=simulate;
    $('limit').oninput=()=>{ $('simLimit').value=$('limit').value; changed(); };
    $('simLimit').oninput=()=>{ $('limit').value=$('simLimit').value; changed(); };
    $('simExample').onchange=action(async()=>{
      const name=$('simExample').value;
      $('simExample').value='';
      if (!name) return;
      const result=await send('convert',{source:examples[name]});
      files.add(name,()=>fill(result));
      $('limit').value=10;
      if (name==='line'||name==='turn'||(name==='distance'&&mode==='field')) {
        select('field');
        SimField.choose(name==='distance'?'track':name);
      } else {
        select('series');
        WheelStand.example(({sumo:'simple-sugo',bobb3e:'bobb3e'})[name]);
        SimInputs.example(({sumo:'reflection1',bobb3e:'proximity4',distance:'distance4'})[name]);
      }
      update();
      status(t('example'));
    });
    $('saves').onclick=attempt(async()=>{
      $('scenes').showModal();
      $('sceneName').value='';
      message(simText('On this device · without code','På denne enheten · uten kode',
        'На этом устройстве · без кода','Auf diesem Gerät · ohne Code'));
      await list();
    });
    $('sceneName').onkeydown=e=>{ if (e.key==='Enter' && !e.repeat) $('saveScene').click(); };
    $('saveScene').onclick=attempt(async()=>{
      const name=$('sceneName').value.trim();
      if (!name) return $('sceneName').focus();
      const state=saveState();
      if (!state.seconds || state.seconds>60 || state.seconds<.001) return message(t('limit')+' 0.001–60');
      if (await storage(s=>s.count(name))) return message(simText('Choose a new name','Velg et annet navn',
        'Выберите другое имя','Anderen Namen wählen'));
      await storage(s=>s.add(state,name));
      $('sceneName').value='';
      message('✓ '+name);
      await list();
    });
  }
  function seriesButton(key) {
    const button=document.createElement('button');
    button.type='button';
    button.className='toSeries';
    button.title=button.ariaLabel=more()+' · '+SimInputs.describe(key,inputs[key]??SimInputs.untouched(key));
    button.innerHTML='<svg width="22" height="20" viewBox="0 0 22 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 5H8V12H15V17H21"/><circle cx="8" cy="5" r="2" fill="white"/><circle cx="15" cy="12" r="2" fill="white"/></svg>';
    button.onclick=()=>{ open(); select('series'); SimInputs.choose(key,inputs[key]); };
    return button;
  }
  return {setup,localize,seriesButton,opened,close,request,render,changed,typed,clear,
    markers:()=>mode==='series'?SimInputs.markers():[]};
})();
