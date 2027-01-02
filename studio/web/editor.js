'use strict';
const $ = id => document.getElementById(id);
const panel = document.querySelector('aside');
const samples = {
  touch:"if robot.pressed(1):\n    robot.write('Hello!', 1)\n    robot.beep(660, 0.2)\nelse:\n    robot.write('Try touch 1', 1)",
  loops:"for _ in range(3):\n    robot.drive(0, 1, 'seconds', 20)\n    robot.drive(100, 0.5, 'rotations', 20)",
  message:"with robot.start():\n    robot.broadcast_wait('go')\n    robot.led('green')\nwith robot.receive('go'):\n    robot.image('smile')\n    robot.beep(523, 0.15)"
};
let editor, files, problems, kept, python = false, busy = false, ticket = 0, connected = null;
let activeRun, stopping=false, stopCount=0, runId=0;
const requests = new Map();
window.complete = (id, result) => {
  requests.get(id)?.(result);
  requests.delete(id);
};
async function send(method, args={}) {
  const raw = JSON.stringify({method, lang:language, ...args});
  const response = window.studioCore ? await window.studioCore.request(raw) : window.mobile ?
    await new Promise(resolve => { requests.set(++ticket, resolve); window.mobile.request(ticket,raw); }) :
    await window.pywebview.api.request(raw);
  const data = JSON.parse(response);
  if (data.ports && connected) showPorts(data.ports);
  if ('error' in data) {
    if (data.transportError || data.error==='interrupted') {
      lostConnection();
      throw Error(t(method==='connect'?'noBatteryReply':'interrupted'));
    }
    if (data.mismatch) {
      const {port,allowed,found}=data.mismatch;
      const device=id=>t(deviceKey(id));
      if (!allowed.length) throw Error(t('devConflict',{port}));
      const both=allowed.length>1, need=t(both && allowed.includes(7) ? 'devMotor' :
        both && allowed.includes(2) ? 'devReflection' : deviceKey(allowed[0]));
      const matches=Object.keys(data.ports).filter(p=>allowed.includes(data.ports[p]));
      const hint=matches.length?t('devAt',{ports:matches.join(', ')}):'';
      throw Error(t('wiringMismatch',{port,need,found:device(found),hint}));
    }
    const message = data.error;
    if ((method==='runs' || method==='csv' || args.capture) &&
        (message==='robotBusy' || /user program already active/.test(message)))
      throw Error(t('captureBusy'));
    if (Object.hasOwn(pack().ui,message)) throw Object.assign(Error(t(message,{limit:data.limit,port:data.port})),{key:message});
    const kind = /classroom runtime/.test(message) ? 'simOnly' :
      /user program already active/.test(message) ? 'robotBusy' :
      /refused a (direct|file) command/.test(message) ? 'robotRefused' :
      /read-back mismatch/.test(message) ? 'copyFailed' :
      method==='connect' ? 'portOpenFailed' : method==='play' ? 'stopFailed' :
      method==='open' ? 'file' : ['export','exportCsv'].includes(method) ? 'saveError' : 'problem';
    throw Error(t(kind));
  }
  return data;
}
const deviceKey=id=>({1:'devTouch',2:'devLight',5:'devSonar',6:'devTemperature',7:'devLarge',8:'devMedium',16:'devTouch',
  29:'devColor',30:'devSonar',32:'devGyro',33:'devIR',125:'devWait',126:'devEmpty',127:'devError'})[id]||'devOther';
// Device symbols come from the same drawings as the blocks.
const portSymbol={devLarge:'motor',devMedium:'motor',devIR:'infrared',devSonar:'distance',
  devGyro:'gyro',devColor:'color',devTouch:'touch',devLight:'light',devTemperature:'temperature'};
const portIcons={
  devEmpty:'M7 12H17',devError:'M12 4V13 M12 18V20',
  devWait:'M4 12H5 M12 12H13 M20 12H21',devOther:'M7 8C7 1 19 2 17 9Q17 11 12 13V15 M12 19V20'
};
function showLegend() {
  if (busy || stopping) return;
  const dialog=$('legend'), list=dialog.querySelector('ul');
  list.replaceChildren();
  const ports=Object.entries(connected?.ports || {});
  for (const [key,label] of Object.entries(pack().legend)) {
    const row=document.createElement('li');
    row.dataset.symbol=key;
    const icon=Symbols.inline(Symbols.THINGS[key] || `<path d="${Symbols.draw[key](key==='turn'?0:50)}"/>`);
    icon.setAttribute('aria-hidden','true');
    const text=document.createElement('span');
    text.textContent=label;
    for (const [port,id] of ports) {
      const device=deviceKey(id);
      if (portSymbol[device]!==key) continue;
      const note=document.createElement('small');
      note.textContent=port+' · '+t(device);
      text.append(note);
    }
    row.append(icon,text);
    list.append(row);
  }
  dialog.showModal();
  dialog.scrollTop=0;
}
function showPorts(ports) {
  const box=$('physical'), grid=$('portGrid'), note=$('deviceName');
  grid.replaceChildren();
  box.hidden=!connected;
  if (!connected) return;
  connected.ports=ports;
  $('portsLabel').textContent=t('physical');
  $('readPorts').textContent=t('scan');
  note.textContent=ports?t('scanHint'):t('scanAgain');
  if (!ports) return;
  for (const port of 'ABCD1234') {
    const key=deviceKey(ports[port]), label=port+' · '+t(key);
    const btn=document.createElement('button');
    btn.type='button';
    btn.dataset.socket=port;
    btn.className=key==='devEmpty'?'vacant':['devWait','devError','devOther'].includes(key)?
      'uncertain':'ABCD'.includes(port)?'motor':'sensor';
    btn.title=label;
    btn.setAttribute('aria-label',label);
    const symbol=portSymbol[key];
    if (symbol) {
      btn.dataset.symbol=symbol;
      btn.append(port,Symbols.inline(Symbols.THINGS[symbol]));
    } else {
      btn.append(port,Symbols.inline('<path transform="scale(.8333)" d="'+portIcons[key]+'"/>'));
    }
    btn.lastChild.setAttribute('aria-hidden','true');
    btn.onfocus=btn.onclick=()=>{note.textContent=label;};
    grid.append(btn);
  }
}
function renderConnection() {
  showPorts(connected?.ports);
  $('scanPorts').disabled = !connected;
  $('recordings').disabled = !connected;
  if (!panel.classList.contains('running')) panel.querySelector('.badge').textContent=t(connected?'simulated':'offline');
  const button = $('connect');
  button.classList.toggle('connected',Boolean(connected));
  if (connected) {
    const level = t('batteryLevel',{level:connected.battery});
    $('brickGauge').style.setProperty('--charge',connected.battery+'%');
    button.title = connected.device+' · '+level;
    button.classList.toggle('low',connected.battery <= 20);
    button.setAttribute('aria-label',t('connect')+' · '+button.title);
  } else {
    button.title = t(window.browserStudio || window.mobile ? 'connect' : 'pair');
    button.setAttribute('aria-label',t('connect'));
  }
  for (const control of document.querySelectorAll('[data-robot]')) control.disabled = !connected || stopping;
}
// An earlier editor action may finish after Stop. Keep the physical result visible.
let actionStart=0;
function status(message, error=false, good=false) {
  if (!stopping && (!busy || actionStart===stopCount)) writeStatus(message,error,good);
}
function writeStatus(message,error,good) {
  const bar = document.querySelector('footer');
  bar.textContent = message;
  bar.classList.toggle('error',error);
  bar.classList.toggle('good',good);
}
function robotStatus(key,error=false) {
  writeStatus(t(key),error,key==='robotStopped');
  if ($('dataDialog').open) $('dataMessage').textContent=t(key);
}
function lostConnection() {
  connected=null;
  renderConnection();
  robotStatus('interrupted',true);
}
async function playOnRobot(lesson,method='play') {
  const id=++runId, start=stopCount;
  const response=send(method,{...lesson,runId:id});
  activeRun={id,method,response};
  try { return await response; }
  catch (error) {
    if (start===stopCount) throw error;
    // Stop owns the final status, even if preflight rejected this Run.
    return {};
  } finally { activeRun=null; }
}
// Stop stays available while Play owns the usual action lock. Interrupt its
// monitor first. Once monitoring has ended, use a fresh guarded Stop instead.
async function stopRobot() {
  if (!connected || stopping) return;
  const device=connected, run=activeRun;
  ++stopCount;
  stopping=true;
  lockEditor();
  stopReplay();
  renderConnection();
  robotStatus('stopping');
  try {
    let result;
    if (run) {
      await send('interrupt',{runId:run.id});
      // A rejected Run may have left an earlier Studio program running.
      // Fall through to guarded Stop only if this same connection survived.
      result=await run.response.catch(error=>{
        if (error.key==='stopFailed') throw error;
        return null;
      });
    }
    if (device!==connected) return;
    if (run?.method==='direct') {
      if (result?.stopped) robotStatus('directStopped');
      else if (result?.tones) robotStatus('streamed');
      else robotStatus('stopFailed',true);
      return;
    }
    if (typeof result?.stopped!=='boolean') result=await send('stop');
    if (device===connected) robotStatus(result.stopped?'robotStopped':'noLesson');
  } catch {
    if (device===connected) robotStatus('stopFailed',true);
  } finally {
    stopping=false;
    lockEditor();
    renderConnection();
  }
}
// One lamp with words: what is loading, or what went wrong and what to do.
// Inside the website it stands in the site's own bar, beside the guides.
let runtime = {key:'loadingPython'}, slow;
function showRuntime() {
  const {key,detail} = runtime, failed = Boolean(key && !/^(loading|slow|loaded)/.test(key));
  const text = key ? t(key) : '', el = $('runtime');
  el.textContent = text;
  el.title = detail || '';
  el.classList.toggle('ready',key === 'loaded');
  el.classList.toggle('failed',failed);
  if (window.browserStudio && window !== parent)
    parent.postMessage({studioState:{text,failed,ready:key === 'loaded',reload:t('reloadPage')}},location.origin);
}
function setRuntime(key,detail) {
  clearTimeout(slow);
  runtime = {key,detail};
  showRuntime();
  if (key?.startsWith('loading')) slow = setTimeout(() => setRuntime('slowLoad'),12000);
}
function active() {
  if (python) editor.checkWorkspace();
  return python ? {source:$('code').value} : {program:editor.read()};
}
const capture = () => ({python, code:$('code').value, blocks:editor.snapshot()});
// What the blocks say, leaving out where they stand. Moving a block is not an unsaved change.
let known;
function meaning() {
  try { return JSON.stringify(editor.read(true))+editor.loose().length; } catch { return ''; }
}
// A new program or an example opens in Python or blocks, whichever was in use.
function fill({program,source}) {
  editor.load(program);
  $('code').value = source;
  switchTo(python);
}
// Keep the open lesson and its tab names in one atomic localStorage value.
// A stale window can still export its program, but cannot silently replace
// another window's newer workspace.
let lastWorkspace = null;
function persist() {
  try {
    const value=JSON.stringify({...capture(),tabs:files.snapshot()});
    const current=localStorage.getItem('lesson-v1');
    if (current!==lastWorkspace && current!==value) {
      status(t('local'),true);
      return false;
    }
    if (current!==value) localStorage.setItem('lesson-v1',value);
    lastWorkspace=value;
    return true;
  } catch {
    status(t('local'),true);
    return false;
  }
}
function showPanel(open) {
  if (!open && !SimLab.opened()) stopReplay();
  panel.classList.toggle('shown',open);
  if (open) fields();
  $('inspect').setAttribute('aria-expanded',String(open));
}
function switchTo(py) {
  Piano.close();
  DrivePanel.close();
  python = py;
  $('canvas').hidden = py;
  $('surface').hidden = py;
  if (py) {
    editor.workspace.getToolbox().clearSelection();
    $('pan').hidden = true;
  }
  $('palette').hidden = py;
  $('code').hidden = !py;
  window.PythonEditor?.display(py,t('code'));
  $('python').setAttribute('aria-pressed',String(py));
  $('blocks').setAttribute('aria-pressed',String(!py));
  problems.clear();
  problems.show([]);
  scheduleCheck();
  if (!py) editor.resize();
  showPanel(false);
  known = meaning();
  persist();
}
// An editor action and a physical Stop can finish in either order. Keep
// controls that can cover the Stop result inert until both have finished.
function lockEditor() {
  for (const id of ['tools','files','view','sample','tabs','workbench','simLab']) $(id).inert = busy || stopping;
  if (SimLab.opened()) $('workbench').inert=true;
}
function action(fn) {
  return async () => {
    if (busy || stopping || !editor) return;
    stopReplay();
    actionStart = stopCount;
    busy = true;
    lockEditor();
    try { await fn(); }
    catch (e) {
      if (e.key==='notPython' && actionStart===stopCount && !stopping) problems.fileWarning();
      status(e.message,true);
    }
    finally {
      busy = false;
      lockEditor();
    }
  };
}
let pendingCheck, revision = 0;
// Advice stands in the same list, after the problems.
function findings({problems:found,indent}) {
  return indent && !found.some(p => p.line === indent) ?
    [...found,{stage:'advice',advice:t('indent'),line:indent}] : found;
}
// Look for problems before connecting, sending or simulating.
async function blocked(simulating=false) {
  if (!python && editor.loose().length) return problems.loose();
  const invalid = !python && editor.invalidTempo();
  if (invalid) {
    problems.report([{text:t('tempoTip')}]);
    editor.point(invalid.id);
    return true;
  }
  const {problems:found} = await send('problems',active());
  for (const p of found) {
    if (python || p.code !== 'Unset') continue;
    const step = p.path && editor.blockAt(p.path);
    const type = step?.type;
    if (p.params.name === 'tempo_bpm' && ['ev_rhythm','ev_rest'].includes(type)) p.text = t('tempoTip');
    if (p.params.name === 'a4_hz' && ['ev_rhythm','ev_note'].includes(type)) p.text = t('tuningTip');
    if (p.params.name === 'note_pitch' && step) {
      const usesPitch = block => block.type === 'ev_pitch' || block.inputList.some(input =>
        input.type === Blockly.inputs.inputTypes.VALUE && input.connection.targetBlock() &&
        usesPitch(input.connection.targetBlock()));
      if (usesPitch(step)) p.text = t('pitchTip');
    }
  }
  return problems.report(found.filter(p => !simulating || p.stage === 'python' || p.text));
}
async function checkSource() {
  const ticket = ++revision;
  const source = $('code').value;
  const result = await send('check',{source});
  if (ticket === revision && python && source === $('code').value) problems.show(findings(result));
  return result.issue && result.problems[0];
}
function scheduleCheck() {
  clearTimeout(pendingCheck);
  ++revision;
  // Incomplete stacks are normal while dragging, and half a line is normal while typing.
  if (python) pendingCheck = setTimeout(() => checkSource().catch(e => status(e.message,true)),900);
}
function generate() {
  return send('convert',python ? active() : {...active(),previous:$('code').value});
}
// Ask before a switch that cannot show the lesson one to one.
function mismatch(title,text,stay,skip) {
  if (stopping || actionStart!==stopCount) return false;
  const dialog = $('mismatch');
  $('mismatchTitle').textContent = t(title);
  $('mismatchText').textContent = text;
  $('mismatchStay').textContent = t(stay);
  $('mismatchSkip').hidden = !skip;
  if (skip) $('mismatchSkip').textContent = t(skip);
  dialog.returnValue = 'stay';
  return new Promise(resolve => {
    dialog.onclose = () => resolve(dialog.returnValue === 'skip');
    dialog.showModal();
  });
}
let converted;
async function convert() {
  if (python) {
    const problem = await checkSource();
    if (problem) {
      status(t('pythonTitle'),true);
      await mismatch('pythonTitle',(problem.line ? t('line',{number:problem.line})+': ' : '')+
        problems.words(problem).join(' '),'pythonStay');
      return;
    }
    const source = $('code').value, result = await generate();
    if (result.pythonOnly?.length) {
      status(t('noBlocksTitle'),true);
      await mismatch('noBlocksTitle',t('noBlocks',{steps:[...new Set(result.pythonOnly.map(step => step.name==='*' ? t('textRepeat') : step.name))].join(', ')}),'pythonStay');
      return;
    }
    if (!result.keeps && converted?.source !== source &&
        !await mismatch('layoutTitle',t('layoutText'),'pythonStay','layoutSkip')) return;
    // Keep block positions when no structural edit was made, and always keep loose blocks.
    // As in language.meaning, preserve execution order and ignore definition layout.
    const stacks = program => JSON.stringify([
      program.filter(stack => stack.op !== 'define'),
      program.filter(stack => stack.op === 'define').map(stack => JSON.stringify(stack)).sort()
    ]);
    let same = false;
    try { same = stacks(editor.read(true)) === stacks(result.program); } catch {}
    if (!same) editor.load(result.program,
      editor.loose().map(b => Blockly.serialization.blocks.save(b,{addCoordinates:true})));
    converted = {source,program:JSON.stringify(result.program),told:!result.keeps};
    switchTo(false);
    status(t('convertedBlocks')+(source.replace(/(['"])(?:\\.|(?!\1).)*\1/g,'').includes('#') ? ' '+t('pythonOnly') : ''));
    return;
  }
  editor.checkWorkspace();
  const count = editor.loose().length;
  if (count) {
    const attached = editor.read(true).length > 0;
    if (!await mismatch('looseTitle',t('looseText',{count}),'looseShow',attached && 'looseSkip')) {
      editor.showLoose();
      status(t('loose'),true);
      return;
    }
  }
  const result = await send('convert',{program:editor.read(true),previous:$('code').value});
  // An unchanged lesson gets its own text back, spacing included.
  const same = converted?.source === $('code').value;
  if (!same || converted.program !== JSON.stringify(result.program)) {
    if (!result.keeps && !(same && converted.told) &&
        !await mismatch('layoutTitle',t('layoutBack'),'blocksStay','pythonSkip')) return;
    $('code').value = result.source;
  }
  switchTo(true);
  status(t('converted'));
}
const inputs = {};
const sensors = {
  touch:['Touch',['Released','Pressed']], reflection:['Reflection %',0,100],
  ambient:['Ambient %',0,100], color:['Color',['None','Black','Blue','Green','Yellow','Red','White','Brown']],
  distance:['Distance (mm)',0,2550], angle:['Gyro (°)',-32768,32767], gyro_rate:['Rate (°/s)',-440,440]
};
// The number that the infrared sensor gives for each button of the remote, or for two at once.
const remoteKeys = [[],['red up'],['red down'],['blue up'],['blue down'],['red up','blue up'],['red up','blue down'],
  ['red down','blue up'],['red down','blue down'],['beacon'],['red up','red down'],['blue up','blue down']];
// Shown only when the lesson uses them.
const rareSensors = {
  temperature:['temperature',-55,128], proximity:['proximity',0,100],
  rgb_red:['rgb',0,1023], rgb_green:['rgb',0,1023], rgb_blue:['rgb',0,1023]
};
function lessonText() {
  try { return python ? $('code').value : JSON.stringify(editor.read(true)); } catch { return ''; }
}
// Ports and channels can be expressions. Let the student set any channel in either view.
function remoteChannels(text) {
  return /\bremote(?:_is)?(?:\s*\(|")/.test(text) ? [1,2,3,4] : [];
}
function beaconChannels(text) {
  return /\bbeacon_(?:heading|distance)(?:\s*\(|")/.test(text) ? [1,2,3,4] : [];
}
function fields() {
  $('sensorFields').replaceChildren();
  const text = lessonText(), none = t('noColor');
  const rows = [...Object.entries(sensors),...Object.entries(rareSensors).filter(([,[op]]) => text.includes(op))]
    .map(([key,[title,lo,hi]]) => [key,t(key),Array.isArray(lo) ? lo.map(txt => txt === 'None' ? none : choice(txt.toLowerCase())) : lo,hi]);
  for (const channel of remoteChannels(text)) {
    const names = remoteKeys.map((keys,i) => i+' · '+(keys.map(choice).join(' + ') || choice('none')));
    rows.push([channel === 1 ? 'remote' : `remote_${channel}_`,t('remote',{channel}),names]);
  }
  for (const channel of beaconChannels(text)) {
    const place = channel === 1 ? '' : `_${channel}_`;
    rows.push(['beacon_heading'+place,t('beacon_heading',{channel}),-25,25],
      ['beacon_distance'+place,t('beacon_distance',{channel}),-1,100]);
  }
  for (const [key,title,lo,hi] of rows) {
    const label = document.createElement('label'), k = key+$('port').value;
    const input = document.createElement(Array.isArray(lo) ? 'select' : 'input');
    if (Array.isArray(lo)) lo.forEach((txt,i) => input.add(new Option(txt,i)));
    else { input.type = 'number'; input.min = lo; input.max = hi; }
    if (key === 'temperature') input.step = 'any';
    // No beacon is in sight until the student sets a distance. A room has 20 °C.
    input.value = inputs[k] ?? (key.startsWith('beacon_distance') ? -1 : key === 'temperature' ? 20 : 0);
    input.oninput = () => { inputs[k] = Number(input.value); SimLab.typed(); };
    label.append(title,input);
    const row=document.createElement('div');
    row.append(label,SimLab.seriesButton(k));
    $('sensorFields').append(row);
  }
}
let lastResult;
function display(result) {
  lastResult = result;
  const {angles,led,display,seconds} = result;
  $('cue').hidden=$('transport').hidden=true;
  panel.querySelector('.badge').textContent=t(connected?'simulated':'offline');
  $('elapsed').textContent = seconds.toFixed(2)+' '+t('second');
  $('angles').replaceChildren();
  for (const [name,angle] of Object.entries(angles)) {
    const el = document.createElement('div'), val = document.createElement('span');
    val.textContent = Math.round(angle)+'°';
    el.append(name,val);
    $('angles').append(el);
  }
  $('led').style.background = ({red:'#f44554',green:'#14bd82',orange:'#f59928'})[led.split('_')[0]] || '';
  drawScreen(display);
  renderEvents(result);
}
function drawScreen(display) {
  const ctx = $('screen').getContext('2d');
  ctx.clearRect(0,0,178,128);
  ctx.fillStyle = '#29364b';
  ctx.textBaseline = 'top';
  if (display.image) {
    ctx.font = '70px sans-serif';
    ctx.fillText(({heart:'♥',smile:'☺',arrow:'➜',cross:'×',tick:'✓',surprised:'⊙'})[display.image],52,26);
  }
  for (const [key,value] of Object.entries(display)) {
    if (key === 'image') continue;
    const [x,y] = key.split(',').map(Number), [text,font] = value;
    if (font === 'line') {
      const [,,toX,toY] = key.split(',').map(Number);
      ctx.beginPath();
      ctx.moveTo(x+.5,y+.5);
      ctx.lineTo(toX+.5,toY+.5);
      ctx.lineCap = 'square';
      ctx.strokeStyle = ctx.fillStyle;
      ctx.stroke();
      continue;
    }
    ctx.font = ({small:'8px',normal:'10px',large:'17px',bold:'bold 12px'})[font]+' monospace';
    ctx.fillText(text,x,y);
  }
  $('screen').setAttribute('aria-label',[t('screen'),display.image,...Object.values(display).filter(Array.isArray).map(row=>row[0])].filter(Boolean).join(' · '));
}
function renderEvents(result) {
  const {events,variables,lists,complete}=result;
  $('events').replaceChildren();
  for (const [at,what,...data] of events) {
    const row = document.createElement('div'), time = document.createElement('time');
    row.className='event';
    time.textContent = at.toFixed(2)+' '+t('second');
    const description = eventLabel(what,data);
    row.append(time,description);
    $('events').append(row);
  }
  for (const [name,value] of Object.entries({...variables,...lists})) {
    const row = document.createElement('div');
    row.textContent = name+' = '+JSON.stringify(value).slice(0,300);
    $('events').append(row);
  }
  if (!$('events').childElementCount) $('events').textContent = t('noOutput');
  status(t(complete ? 'finished' : 'limitReached'));
  showPanel(true);
}
async function start() {
  const initial = await send('init');
  for (const [id,name] of Object.entries(Languages.names)) $('language').add(new Option(name,id));
  recallLanguage();
  localize(language);
  let removeZoom;
  function create() {
    editor = createEditor(initial.blocks,initial.groups);
    removeZoom = installZoom(editor);
    editor.workspace.addChangeListener(e => {
      if (e.isUiEvent) return;
      if (!python) problems.clear();
      if (document.querySelector('#canvas .loose')) editor.markLoose(true);
      const now = meaning();
      if (known !== undefined && now !== known) { stopReplay(); files.touch(); }
      known = now;
      persist();
    });
  }
  problems = installProblems();
  create();
  // Nothing in a stored lesson may keep the editor from opening.
  let programs = [], stuck = false;
  try {
    programs = sortPrograms(editor.reads);
    lastWorkspace=localStorage.getItem('lesson-v1');
  } catch { stuck = true; } // Then persist() never replaces the stored lesson.
  const saved = programs.find(program => program.current) || programs[0];
  function show({blocks,code,python}) {
    editor.restore(blocks);
    $('code').value = code;
    switchTo(python);
  }
  files = installFiles({programs, open:programs.indexOf(saved), capture, persist, renamed:name => { $('simName').textContent=name; status(name); }, show(state) {
    show(state);
    SimLab.close();
    welcome();
    status(files.name);
  }});
  // The banner and footer can both wrap without a window resize.
  let unseen = false;
  new ResizeObserver(([{contentRect}]) => {
    if (!contentRect.width) { unseen = true; return; }
    if (!python) editor.resize();
    // The observer is silent while the whole page is hidden, so ask the editor too.
    if (unseen || editor.away()) editor.redraw();
    unseen = false;
  }).observe($('canvas'));
  document.fonts?.ready.then(() => editor.redraw());
  const changeLanguage=action(async () => {
    const id = $('language').value;
    const snapshot = editor.snapshot(), zoom = editor.workspace.scale;
    const showing = panel.classList.contains('shown');
    Piano.close();
    DrivePanel.close();
    removeZoom();
    editor.workspace.dispose();
    $('pan').hidden = true;
    $('surface').hidden = $('canvas').hidden = false;
    localize(id);
    create();
    editor.restore(snapshot);
    editor.workspace.setScale(zoom);
    editor.home();
    switchTo(python);
    SimLab.localize();
    if (lastResult) display(lastResult);
    else welcome();
    showPanel(showing);
    status(t('langChanged'));
    if (python) await checkSource();
  });
  $('language').onchange = changeLanguage;
  window.addEventListener('message',event=>{
    if (window===parent || event.source!==parent || event.origin!==location.origin) return;
    if (event.data?.studioAI) return AI.settings();
    const path=event.data?.studioProgram;
    if (typeof path==='string') {
      const fetchIt=()=>busy || stopping ? setTimeout(fetchIt,100) : openLinked(path);
      return fetchIt();
    }
    const id=event.data?.studioLanguage;
    if (typeof id!=='string' || !Object.hasOwn(Languages.names,id) || id===language) return;
    const apply=()=>{
      if (busy || stopping) { setTimeout(apply,100); return; }
      $('language').value=id;
      changeLanguage();
    };
    apply();
  });
  // Returns whether the device keeps these programs together with the others.
  function reopen(programs) {
    for (const {name,dirty,state} of programs) files.add(name,() => show(state),dirty);
    status(t('restored'));
    return persist();
  }
  kept = installKept({stuck, reads:data => editor.reads(data), open:reopen, async save(name,source) {
    await send('export',{source,name});
    status(t('saved'));
  }});
  if (saved) {
    show(saved.state);
    // Earlier versions put the lines for other Python editors into every program. Take them out once.
    if (!localStorage.getItem('own-code-v1')) {
      // A text that the compiler refuses stays as it is.
      const plain = source => send('unwrap',{source}).then(result => result.source,() => source);
      $('code').value = await plain(saved.state.code);
      await files.rewrite(plain);
      switchTo(python);
    }
  } else {
    // With a lesson put aside, start with an empty program instead of the first example.
    if (kept.any) fill(await send('convert',{source:'pass'}));
    else editor.load(initial.program);
    known = meaning();
    files.starter();
  }
  try { localStorage.setItem('own-code-v1','1'); } catch {}
  files.render();

  // The keys on the virtual brick and the menu below it hold the same input.
  const keys = document.querySelectorAll('.keypad button');
  function hold(value) {
    if (inputs.button0!==value) SimLab.changed();
    inputs.button0 = value;
    $('button').value = String(value);
    for (const key of keys) key.setAttribute('aria-pressed',String(Number(key.dataset.key) === value));
  }
  $('button').onchange = () => hold(Number($('button').value));
  for (const key of keys) key.onclick = () =>
    hold(key.getAttribute('aria-pressed') === 'true' ? 0 : Number(key.dataset.key));
  $('port').onchange = fields;
  $('code').oninput = () => { stopReplay(); files.touch(); persist(); scheduleCheck(); };
  let tabNavigates = false;
  $('code').onkeydown = e => {
    if (e.key === 'Tab' && !tabNavigates && !e.shiftKey) {
      e.preventDefault();
      e.target.setRangeText('    ',e.target.selectionStart,e.target.selectionEnd,'end');
      files.touch();
      persist();
      scheduleCheck();
    }
    tabNavigates = e.key === 'Escape';
  };
  $('ai').onclick = AI.settings;
  $('undo').onclick = () => editor.workspace.undo(false);
  $('redo').onclick = () => editor.workspace.undo(true);
  $('inspect').onclick = () => showPanel(!panel.classList.contains('shown'));
  $('close').onclick = () => showPanel(false);
  $('blocks').onclick = action(() => { SimLab.close(); return python && convert(); });
  $('python').onclick = action(() => { SimLab.close(); return !python && convert(); });
  $('sample').onchange = action(async () => {
    const choice = $('sample').value;
    $('sample').value = '';
    if (!choice) return;
    const result = await send('convert',choice === 'chime' ? {program:initial.program} : {source:samples[choice]});
    SimLab.close();
    files.add(choice,() => fill(result));
    status(t('example'));
  });
  $('new').onclick = action(async () => {
    const result = await send('convert',{source:'pass'});
    SimLab.close();
    files.add('my_lesson.py',() => fill(result));
    status(t('newReady'));
  });
  const tooLong = text => text.length>40000 && Array.from(text).length>40000;
  // A large draft may be editable even though the compiler cannot read it.
  // Use the same portable workspace as the recovery notice, with its own name.
  async function saveDraft() {
    if (actionStart!==stopCount) return;
    const name=files.name, source=JSON.stringify({...capture(),tabs:{current:0,list:[{name,dirty:true}]}});
    if (source.length>5*1024*1024) throw Error(t('tooLarge'));
    await send('export',{source,name:name.replace(/\.py$/i,'')+'-studio.py'});
    status(t('savedDraft'));
  }
  $('save').onclick = action(async () => {
    if (python && tooLong($('code').value)) return saveDraft();
    editor.checkWorkspace();
    const raw = python && await checkSource();
    // The file also runs in other Python editors. The lines for that stay out of the student's way here.
    const result = python ? {source:$('code').value,keeps:true} : await generate();
    if (!result.keeps && !await mismatch('layoutTitle',t('layoutBack'),'blocksStay','saveRewrite')) return;
    const {source} = await send('wrap',{source:result.source});
    // A native picker must never open over the result of a physical Stop.
    if (actionStart!==stopCount) return;
    if (tooLong(source)) return saveDraft();
    const {name} = await send('export',{source,name:files.name});
    const loose = editor.loose().length > 0;
    files.saved(name, loose);
    status(t(loose ? 'savedLoose' : raw ? 'original' : 'saved'));
  });
  async function openFile(file) {
    if (foreignLesson(file.source)) throw Object.assign(Error(t('notPython')),{key:'notPython'});
    // A program that was put aside and saved as a file still has its blocks.
    let programs;
    try { programs = programsIn(file.source); } catch {}
    if (programs) {
      if (!programs.every(({state}) => editor.reads(state.blocks))) throw Error(t('keptAside',{name:file.name}));
      reopen(programs);
      return;
    }
    if (tooLong(file.source)) throw Error(t('tooLarge'));
    const {source} = await send('unwrap',{source:file.source.replace(/^\uFEFF/,'')});
    const {issue} = await send('check',{source});
    const program = issue ? [] : (await send('convert',{source})).program;
    SimLab.close();
    files.add(file.name || '',() => {
      editor.load(program);
      $('code').value = source;
      switchTo(true);
    });
    status(t(issue ? issue.kind : 'opened'));
  }
  $('open').onclick = action(async () => openFile(await send('open')));
  // A page on the same website can link to a robot program. A copy that is open already, with any
  // changes the student made, comes to the front instead.
  const openLinked = path => action(async () => {
    const name = path.split('/').pop();
    if (files.front(name)) return;
    const reply = await fetch(path,{cache:'no-cache'}).catch(() => null);
    if (!reply?.ok) throw Error(t('linkMissing',{name}));
    await openFile({name,source:await reply.text()});
  })();
  const simulate = action(async () => {
    if (await blocked(true) || actionStart!==stopCount) { SimLab.close(); return; }
    const lesson=active();
    prepareAudio();
    showPanel(true);
    panel.scrollTop=0;
    status(t('running'));
    const setup=SimLab.request();
    const result=await send('simulate',{...lesson,...setup});
    if (actionStart!==stopCount) return;
    // The virtual brick met a step it cannot do. Point at it.
    if (result.problem) {
      SimLab.close();
      showPanel(false);
      problems.report([result.problem]);
      return;
    }
    display(result);
    replay(result,setup.inputs,SimLab.markers());
  });
  $('simulate').onclick = () => playing ? stopReplay() : simulate();
  SimLab.setup(simulate);
  $('compile').onclick = action(async () => {
    if (await blocked()) return;
    const result = await send('compile',active());
    status(t(result.advice ? 'compiledTip' : 'compiled',{size:result.size}),false,true);
    if (!result.advice) return;
    if (python) { clearTimeout(pendingCheck); await checkSource(); }
    problems.advise(result.advice);
  });
  $('stopRobot').onclick=$('stopRecording').onclick=stopRobot;
  setupRecording();
  setupWiring();
  $('symbols').onclick=$('portSymbols').onclick=showLegend;
  $('readPorts').onclick=action(async()=>{
    showPorts(null);
    await send('ports');
  });
  const pair=$('pair'), manual=$('manualPair'), list=$('pairedBricks');
  const confirmPair=pair.querySelector('[value=ok]');
  let listing=0, refreshing=false, submitted;
  function submitPair(event) {
    event.preventDefault();
    if (refreshing || !pair.open || (!manual.open && !list.value)) return;
    // The close event runs later. Capture the confirmed address now.
    submitted=manual.open ? $('address').value : list.value;
    ++listing;
    pair.close('ok');
  }
  pair.querySelector('form').onsubmit=submitPair;
  function pairMode() {
    list.disabled=refreshing || manual.open;
    $('address').disabled=$('refreshBricks').disabled=refreshing;
    confirmPair.disabled=refreshing || (!manual.open && !list.value);
  }
  manual.ontoggle=pairMode;
  // The details toggle event can run after focus and Enter. Submit the
  // visible ID directly, even if the empty paired list disabled Connect.
  $('address').onfocus=pairMode;
  $('address').onkeydown=event=>{
    if (event.key!=='Enter' || event.isComposing || !manual.open) return;
    submitPair(event);
  };
  list.onchange=pairMode;
  for (const value of ['cancel','disconnect']) {
    pair.querySelector('[value='+value+']').onclick = ()=>pair.close(value);
  }
  $('bluetoothSettings').onclick=async()=>{
    try { await send('bluetoothSettings'); }
    catch { $('pairNotice').textContent=t('pairUnavailable'); }
  };
  async function loadBricks() {
    const attempt=++listing;
    refreshing=true;
    pairMode();
    let last;
    try { last=localStorage.getItem('lastEV3'); } catch {}
    const result=window.studioCore ? await send('paired').catch(()=>({})) : {};
    if (attempt!==listing) return;
    refreshing=false;
    const bricks=result.bricks || [];
    $('pairTools').hidden=!result.bricks;
    $('pairNotice').textContent=result.unavailable ? t('pairUnavailable') :
      result.bricks && !bricks.length ? t('pairEmpty') : '';
    list.replaceChildren(...bricks.map(b=>new Option(b.name+' · '+b.address,b.address)));
    list.hidden=!bricks.length;
    if (bricks.some(b=>b.address===last)) list.value=last;
    else if (bricks.length>1) {
      list.prepend(new Option(t('pair'),''));
      list.value='';
    }
    manual.open=!bricks.length;
    if (manual.open && last && !$('address').value) $('address').value=last;
    pairMode();
  }
  $('refreshBricks').onclick=loadBricks;
  $('connect').onclick = action(async () => {
    let target='';
    if (!window.mobile && !window.browserStudio) {
      const disconnect=pair.querySelector('[value=disconnect]');
      disconnect.hidden = !connected?.canDisconnect;
      disconnect.textContent = t('disconnect');
      list.ariaLabel=t('pair');
      $('refreshBricks').textContent=t('scan');
      $('bluetoothSettings').textContent=t('pairSettings');
      manual.querySelector('summary').textContent=t('pairManual');
      await loadBricks();
      if (actionStart!==stopCount) return;
      submitted=undefined;
      pair.returnValue = 'cancel';
      const answer = new Promise(resolve => pair.onclose = () => resolve(pair.returnValue));
      pair.showModal();
      (manual.open ? $('address') : list).focus();
      const choice=await answer;
      ++listing;
      if (choice==='disconnect' && connected?.canDisconnect) {
        connected=null;
        renderConnection();
        try { await send('disconnect'); }
        catch (error) {
          problems.connectionWarning(t('previousBrick')+' '+error.message);
          throw error;
        }
        status(t('disconnected'));
        return;
      }
      if (choice!=='ok' || submitted===undefined) return;
      target=submitted;
    }
    // Stop must never queue against a different brick while changing targets.
    problems.connectionWarning();
    const previous=connected;
    const reminder=previous && !window.browserStudio ? t('previousBrick')+' ' : '';
    if (!window.browserStudio) {
      connected=null;
      renderConnection();
      status(t(previous ? 'switchBrick' : 'openingPort'));
    }
    try {
      const result = await send('connect',{address:target});
      if (result.disconnected) {
        connected = null;
        renderConnection();
        status(t('disconnected'));
        return;
      }
      connected = result;
      if (target) {
        const mac=target.replace(/[:-]/g,'').trim().toUpperCase().match(/../g)?.join(':');
        if (mac) try { localStorage.setItem('lastEV3',mac); } catch {}
      }
    } catch (error) {
      if (!window.mobile && !window.browserStudio && error.key!=='cancelled')
        problems.connectionWarning(reminder+error.message);
      if (error.key==='cancelled' && !window.browserStudio) {
        connected=previous;
        renderConnection();
      } else if (reminder) {
        status(reminder+error.message,true);
        return;
      }
      throw error;
    }
    renderConnection();
    status((connected.sameTarget===true ? '' : reminder)+t('battery'));
  });
  for (const [method,done] of Object.entries({play:'played',upload:'uploaded',direct:'streamed'})) $(method).onclick = action(async () => {
    const start=stopCount, device=connected;
    if (!device || await blocked() || start!==stopCount || device!==connected) return;
    const lesson = active();
    const result = await send('compile',lesson);
    if (start!==stopCount || device!==connected) return;
    if (method === 'direct' && !result.tones) throw Error(t('onlySound'));
    status(t(method === 'play' && result.mask ? 'moving' : method+'Hint'));
    const interruptible = method==='play' || method==='direct';
    const {running} = await (interruptible ? playOnRobot(lesson,method) : send(method,lesson));
    if (start!==stopCount || device!==connected) return;
    status(t(running === 'stopped' ? 'stoppedOnRobot' : running ? 'onRobot' : done));
  });
  // The main action also leads to the connection. Running still needs its own press.
  const run = $('play').onclick, ready = action(async () => { clear = !await blocked(); });
  let clear;
  $('play').onclick = async () => {
    if (connected) return run();
    clear = false;
    await ready();
    if (clear) $('connect').click();
  };
  setRuntime('loaded');
  $('compile').disabled = $('simulate').disabled = $('play').disabled = false;
  function welcome() {
    display({angles:{A:0,B:0,C:0,D:0},led:'off',display:{'18,46':['Brick Studio','large'],'18,72':[t('ready'),'normal']},
             seconds:0,events:[],variables:{},lists:{}});
    lastResult = null;
    showPanel(false);
    $('events').textContent = t('hint');
  }
  welcome();
  status(t(saved ? 'restored' : 'welcome'));
  window.studioCore?.ready();
}
function begin() {
  start().catch(e => {
    window.studioCore?.failed();
    setRuntime(['noPython','noTools'].includes(e.key) ? e.key : 'noStart',e.message);
    status(e.message,true);
  });
}
setRuntime(window.studioStage || 'loadingPython');
if (window.mobile || window.pywebview?.api) begin();
else window.addEventListener('pywebviewready',begin,{once:true});
