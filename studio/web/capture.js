'use strict';
// A lesson can state in its opening comments how it should be recorded:
//   # record: 4 distance, B degrees, C degrees, 50 ms, 12 s, power_pct
//   # record (trial = 2): B degrees, 100 ms, 60 s    only while the code says trial = 2
//   # names: run1, run2
//   # project: https://example.org/course/project.html
// The dialog then opens with these choices. Unknown words are ignored.
function recordingPlan(source) {
  const notes=source.split(/^(?!#|\s*$)/m)[0], code=source.split('\n').map(row=>row.split('#')[0].trim());
  const line=key=>Array.from(notes.matchAll(new RegExp('^#\\s*'+key+'(?:\\s*\\((.+?)\\))?:\\s*(.+)$','gm')))
    .find(([,when])=>!when || code.includes(when))?.[2].trim();
  const list=text=>text ? text.split(',').map(word=>word.trim()).filter(Boolean) : [];
  const plan={channels:{},variables:[],names:list(line('names')).filter(name=>/^[A-Za-z0-9_-]{1,40}$/.test(name))};
  for (const word of list(line('record'))) {
    const [,port,mode]=/^([A-D1-4])\s+(\w+)$/.exec(word) || [];
    const [,number,unit]=/^(\d+)\s*(ms|s)$/.exec(word) || [];
    if (port) plan.channels[port]=mode;
    else if (number) plan[unit==='ms' ? 'period' : 'seconds']=number;
    else if (word==='events') plan.events=true;
    else plan.variables.push(word);
  }
  // A page on this website can read the recordings itself. Any other page gets a file.
  try {
    const page=new URL(line('project'));
    if (window.browserStudio && page.origin===location.origin) plan.project=page.pathname;
  } catch {}
  return plan;
}
// Recordings that wait for a project page, kept in this browser only.
function projectShelf(mode,work) {
  return new Promise((resolve,reject)=>{
    const opening=indexedDB.open('brick-studio-recordings',1);
    opening.onupgradeneeded=()=>opening.result.createObjectStore('recordings',{keyPath:['project','name']});
    opening.onerror=()=>reject(opening.error);
    opening.onsuccess=()=>{
      const db=opening.result, change=db.transaction('recordings',mode);
      const request=work(change.objectStore('recordings'));
      change.oncomplete=()=>{ db.close(); resolve(request.result); };
      change.onabort=()=>{ db.close(); reject(change.error); };
    };
  });
}
// A recording is an explicit run. Ordinary Run, Save and Simulate keep their usual behaviour.
function setupRecording() {
  const dialog=$('dataDialog'), note=$('dataMessage'), files=$('savedRuns');
  const motors=['both','degrees','speed'];
  const choices={7:motors,8:motors,1:['touch'],16:['touch'],2:['reflection','ambient'],
    5:['distance'],6:['temperature'],29:['reflection','ambient','color','rgb'],
    30:['distance'],32:['angle','gyro_rate'],33:['proximity']};
  // The modal covers the footer. A late read or export must not hide a Stop warning.
  const superseded=()=>actionStart!==stopCount;
  const guarded=fn=>action(async()=>{
    dialog.setAttribute('aria-busy','true');
    try { await fn(); }
    catch(e) {
      if (superseded()) return;
      note.textContent=e.message;
      if (dialog.open) $('stopRecording').scrollIntoView({block:'center'});
      if (!dialog.open) throw e;
    } finally { dialog.removeAttribute('aria-busy'); }
  });
  function controls(ports) {
    const grid=$('channels');
    grid.replaceChildren();
    for (const port of 'ABCD1234') {
      const id=ports?.[port], modes=choices[id];
      if (!modes) continue;
      const label=document.createElement('label'), menu=document.createElement('select');
      menu.name=port;
      for (const mode of ['',...modes]) menu.add(new Option(t('measure_'+mode),mode));
      label.append(port+' · '+t(deviceKey(id)),menu);
      grid.append(label);
    }
    if (!grid.childElementCount) grid.textContent=t('captureChannels');
  }
  // Opening the modal takes a fresh snapshot of the active Blocks or Python lesson.
  // An invalid or empty draft must never prevent a passive recording.
  let latest, inspected, plan=recordingPlan('');
  const given=new Map(); // What the student called each recording.
  const offered=(port,mode)=>Array.from($('channels').querySelectorAll(`select[name="${port}"] option`)).some(option=>option.value===mode);
  function applyPlan() {
    for (const [port,mode] of Object.entries(plan.channels)) {
      if (offered(port,mode)) $('channels').querySelector(`select[name="${port}"]`).value=mode;
    }
    if (plan.period && Array.from($('period').options).some(option=>option.value===plan.period)) $('period').value=plan.period;
    if (plan.seconds) $('secondsData').value=plan.seconds;
    $('recordEvents').checked=Boolean(plan.events);
    for (const box of $('variableChoices').querySelectorAll('input')) box.checked=plan.variables.includes(box.value);
  }
  async function programControls() {
    const grid=$('variableChoices');
    grid.replaceChildren();
    $('recordEvents').checked=false;
    inspected=null;
    plan=recordingPlan(python ? $('code').value : '');
    applyPlan();
    try {
      const lesson=active();
      const {variables,limit}=await send('recordable',lesson);
      if (superseded() || !dialog.open) return;
      inspected=JSON.stringify(lesson);
      if (!Object.keys(variables).length) return;
      const hint=document.createElement('p');
      hint.textContent=t('captureSelect',{limit});
      grid.append(hint);
      for (const [name,column] of Object.entries(variables)) {
        const label=document.createElement('label'), box=document.createElement('input');
        box.type='checkbox';
        box.value=name;
        label.append(box,name+' → '+column);
        grid.append(label);
      }
      applyPlan();
    } catch {
      grid.textContent=t('captureCheck');
    }
  }
  async function refresh() {
    files.replaceChildren();
    note.textContent=t('captureRead');
    const {runs,free}=await send('runs');
    if (superseded()) return;
    // A successful listing means the slot is idle. Replace stale busy feedback
    // for complete, interrupted and missing files alike, preserving a later Stop.
    let outcome='';
    const busyShown=document.querySelector('footer').textContent===t('captureBusy');
    if (latest?.device===connected) {
      const {name,start}=latest;
      const complete=runs.some(run=>run.name===name && run.complete);
      outcome=t(complete?'captureDone':'captureUnconfirmed',{name});
      if (start===stopCount || busyShown) status(outcome);
      latest=null;
    } else if (busyShown) {
      status(t('captureFree',{free}));
    }
    note.textContent=(outcome?outcome+' ':'')+t('captureFree',{free});
    if (!runs.length) files.textContent=t('captureEmpty');
    const shelf=plan.project ? await projectShelf('readonly',store=>store.getAll(
      IDBKeyRange.bound([plan.project],[plan.project,[]]))).catch(()=>[]) : [];
    if (superseded()) return;
    const sent=new Map(shelf.map(({original,name})=>[original,name]));
    for (const [original,name] of sent) given.set(original,name);
    const used=new Set(given.values());
    for (const {name,complete,size} of runs) {
      const row=document.createElement('div'), save=document.createElement('button');
      row.className='dataHeading';
      // With a plan the student chooses what the run is called. Without one the original name stays.
      const named=plan.names.length && complete, title=document.createElement('input');
      title.value=named && (given.get(name) || plan.names.find(free=>!used.has(free))) || name.replace('.csv','');
      title.maxLength=40;
      title.ariaLabel=t('captureName',{name});
      const chosen=()=>{
        const text=title.value.trim().replace(/\.csv$/i,'');
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(text)) throw Error(t('captureNaming'));
        return text;
      };
      const read=async()=>{
        note.textContent=t('captureRead');
        const {source}=await send('csv',{name});
        return source;
      };
      const rows=source=>source.split('\n').length-2;
      save.textContent=t(complete?'captureSave':'capturePartial');
      save.disabled=!complete;
      save.onclick=guarded(async()=>{
        const file=chosen()+'.csv', source=await read();
        if (superseded()) return;
        await send('exportCsv',{name:file,source});
        if (superseded()) return;
        if (named) { given.set(name,file.slice(0,-4)); await refresh(); }
        note.textContent=t('captureCopy',{rows:rows(source)});
      });
      row.append(name+' · '+Math.ceil(size/1024)+' KiB');
      if (named) row.append(title);
      if (plan.project && complete) {
        const hand=document.createElement('button');
        hand.className='handOver';
        hand.textContent=t(sent.has(name)?'captureAgain':'captureProject');
        hand.onclick=guarded(async()=>{
          const file=chosen(), project=plan.project;
          const taken=shelf.find(run=>run.name===file && run.original!==name);
          if (taken && !confirm(t('captureReplace',{name:file}))) return;
          const source=await read();
          if (superseded()) return;
          await projectShelf('readwrite',store=>{
            if (sent.has(name)) store.delete([project,sent.get(name)]);
            return store.put({project,name:file,original:name,source,saved:Date.now()});
          }).catch(()=>{ throw Error(t('captureShelf')); });
          if (superseded()) return;
          await refresh();
          note.textContent=t('captureHanded',{name:file,rows:rows(source)});
        });
        row.append(hand);
      }
      row.append(save);
      files.append(row);
    }
    return outcome;
  }
  $('recordData').onclick=$('recordings').onclick=guarded(async()=>{
    if (!connected) return;
    for (const [id,key] of Object.entries({dataTitle:'captureTitle',dataPeriod:'capturePeriod',
      dataSeconds:'captureSeconds',stopHint:'captureHint',sampleData:'captureOnly',runData:'capturePlay',
      programTitle:'captureOptions',eventHint:'captureEvents',dataFiles:'captureFiles',refreshData:'captureRefresh'})) $(id).textContent=t(key);
    $('closeData').ariaLabel=t('wireClose');
    files.replaceChildren();
    controls(null);
    $('variableChoices').replaceChildren();
    note.textContent=t('captureRead');
    dialog.showModal();
    const {ports}=await send('ports');
    if (superseded()) return;
    controls(ports);
    await programControls();
    if (!superseded()) await refresh();
  });
  $('refreshData').onclick=guarded(refresh);
  $('closeData').onclick=()=>dialog.close();
  $('dataForm').onsubmit=e=>e.preventDefault();
  function start(withProgram) {
    return guarded(async()=>{
      if (!connected || !$('dataForm').reportValidity()) return;
      const start=stopCount, device=connected;
      const channels={};
      for (const menu of $('channels').querySelectorAll('select')) if (menu.value) channels[menu.name]=menu.value;
      const absent=Object.entries(plan.channels).filter(([port,mode])=>!offered(port,mode)).map(([port])=>port);
      if (withProgram && absent.length) throw Error(t('captureAbsent',{ports:absent.join(', ')}));
      if (!Object.keys(channels).length) throw Error(t('captureChannels'));
      if (withProgram && await blocked()) {
        if (!superseded()) dialog.close();
        return;
      }
      if (superseded() || !dialog.open) return;
      const lesson=withProgram?active():{source:'pass'};
      lesson.capture={channels,only:!withProgram,period:Number($('period').value),seconds:Number($('secondsData').value)};
      if (withProgram) {
        if (inspected!==JSON.stringify(active())) {
          await programControls();
          throw Error(t('captureCheck'));
        }
        lesson.capture.events=$('recordEvents').checked;
        lesson.capture.variables=Array.from($('variableChoices').querySelectorAll('input:checked'),box=>box.value);
      }
      const {mask}=await send('compile',lesson);
      // Closing the dialog cancels preflight. After dispatch only Stop or EV3 Back stops a run.
      if (!dialog.open || start!==stopCount || device!==connected) return;
      if (withProgram && inspected!==JSON.stringify(active())) {
        await programControls();
        throw Error(t('captureCheck'));
      }
      note.textContent=withProgram?t('captureStart')+(mask?' '+t('moving'):''):t('captureSignals');
      $('stopRecording').scrollIntoView({block:'center'});
      status(note.textContent);
      let result;
      try { result=await playOnRobot(lesson); }
      catch (error) {
        // A rejected second request must not discard the first file's confirmation.
        if (start===stopCount && device===connected) status(error.message,true);
        throw error;
      }
      if (start!==stopCount || device!==connected) return;
      latest=null;
      const name=result.recording;
      let message=t('stoppedOnRobot');
      if (result.running!=='stopped') {
        latest={device,name,start};
        if (result.running) {
          message=withProgram?t('captureActive',{name}):t('captureSignals')+' '+t('captureRefresh')+' · '+name;
        } else {
          // Program completion alone cannot confirm that the CSV is readable.
          message=t('captureEnded',{name});
          status(message);
          if (dialog.open) message=await refresh() || message;
        }
      }
      if (superseded() || device!==connected) return;
      status(message);
      note.textContent=message;
      if (dialog.open) $('stopRecording').scrollIntoView({block:'center'});
    });
  }
  $('sampleData').onclick=start(false);
  $('runData').onclick=start(true);
}
