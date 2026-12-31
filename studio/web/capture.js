'use strict';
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
  let latest, inspected;
  async function programControls() {
    const grid=$('variableChoices');
    grid.replaceChildren();
    $('recordEvents').checked=false;
    inspected=null;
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
    for (const {name,complete,size} of runs) {
      const row=document.createElement('div'), save=document.createElement('button');
      row.className='dataHeading';
      save.textContent=t(complete?'captureSave':'capturePartial');
      save.disabled=!complete;
      save.onclick=guarded(async()=>{
        note.textContent=t('captureRead');
        const {source}=await send('csv',{name});
        if (superseded()) return;
        await send('exportCsv',{name,source});
        if (superseded()) return;
        note.textContent=t('captureCopy',{rows:source.split('\n').length-2});
      });
      row.append(name+' · '+Math.ceil(size/1024)+' KiB',save);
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
