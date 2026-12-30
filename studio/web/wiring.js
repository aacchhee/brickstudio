'use strict';

let suggestedWheels=()=>null;
function setupWiring() {
  const dialog=$('wiringDialog'), model=$('wireModel'), chart=$('wireSockets'), fields=$('wireFields');
  const scan=$('scanPorts'), scanInfo=$('wireScanInfo'), message=$('wireStatus');
  const output=$('wirePython'), code=output.querySelector('pre'), copy=$('copyWiring');
  const manual=$('manualPorts'), useGuide=$('useGuide');
  const choices=new Map();
  let profile, detected, rows=[];
  const element=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
  const pins=new Map();
  for (const ports of ['ABCD','1234']) {
    const row=element('div');
    for (const port of ports) {
      const pin=element('span');
      pin.append(element('b',port),element('small'));
      pins.set(port,pin);
      row.append(pin);
    }
    chart.append(row);
  }
  const device={large:'devLarge',medium:'devMedium',touch:'devTouch',color:'devColor',
    ultrasonic:'devSonar',gyro:'devGyro',infrared:'devIR'};
  const matches=(port,socket,scan=detected)=>{
    const required=profile.ports[port], found=deviceKey(scan[socket]);
    return required==='motor' ? ['devLarge','devMedium'].includes(found) : found===device[required];
  };
  function update() {
    const targets=new Map(), wrong=new Set(), duplicates=new Set();
    const missing=[], declarations=[], mapping=[];
    const picks=profile && (choices.get(profile.id) || {});
    for (const {port,role,name,optional,select} of rows) {
      const socket=select.value;
      picks[port]=socket;
      if (!socket && !optional) missing.push(port+' · '+role);
      if (socket) {
        if (detected && !matches(port,socket)) wrong.add(socket);
        if (targets.has(socket)) duplicates.add(socket);
        targets.set(socket,role);
      }
      const literal=socket ? ('ABCD'.includes(socket)?JSON.stringify(socket):socket) : 'None';
      declarations.push(name+' = '+literal);
      mapping.push('    '+JSON.stringify(port)+': '+name+',');
    }
    if (profile) choices.set(profile.id,picks);
    // Check the latest scan when the drawer opens, including a read after mapping.
    suggestedWheels=()=>{
      const drive=profile?.drive;
      if (!Array.isArray(drive) || drive.length!==2 || duplicates.size || wrong.size) return null;
      const mapped=drive.map(port=>picks[port]);
      // With no wheel assignments yet, offer the guide pair. Never fill a partial mapping.
      const assigned=mapped.some(Boolean);
      const pair=assigned ? mapped : drive;
      if (pair[0]===pair[1] || pair.some(p=>!/^[A-D]$/.test(p) || (!assigned && targets.has(p)))) return null;
      const scan=connected?.ports || detected;
      if (scan && (scan[pair[0]]!==scan[pair[1]] || !drive.every((port,i)=>matches(port,pair[i],scan)))) return null;
      return {A0:pair[0],A1:pair[1],A2:profile.front==='minus'?'turned':'normal'};
    };
    chart.hidden=!detected;
    for (const [port,pin] of pins) {
      const type=deviceKey(detected?.[port]);
      pin.classList.toggle('occupied',!!detected && type!=='devEmpty');
      pin.classList.toggle('conflict',duplicates.has(port)||wrong.has(port));
      pin.lastChild.textContent=t(type);
    }
    for (const {select} of rows)
      select.setAttribute('aria-invalid',String(duplicates.has(select.value)||wrong.has(select.value)));
    const errors=[...duplicates].map(port=>t('wireConflict',{port}));
    if (wrong.size) errors.push(t('wireBad')+' '+[...wrong].join(', '));
    if (missing.length) errors.push(t('wireMissing')+' '+missing.join(', '));
    message.textContent=errors.join(' ') || t('wireReady');
    message.classList.toggle('conflict',Boolean(duplicates.size || wrong.size));
    output.hidden=!rows.length || !!errors.length;
    if (output.hidden) output.open=false;
    copy.textContent=t('wireCopy');
    code.textContent=output.hidden?'':['from models import robot_for','',...declarations,'',
      'ports = {',...mapping,'}', 'Build = robot_for('+JSON.stringify(profile.id)+', ports=ports)'].join('\n');
  }
  function pickProfile() {
    profile=PortProfiles.find(item=>item.id===model.value);
    const picks=profile && choices.get(profile.id);
    const heading=element('div');
    heading.className='wireColumns';
    heading.append(element('b',t('wireGuide')),element('b',t('wireActual')));
    fields.replaceChildren(heading);
    rows=[];
    for (const port of 'ABCD1234') {
      const kind=profile?.ports[port];
      if (!kind) continue;
      const optional=profile.optional?.includes(port), side=profile.drive?.indexOf(port) ?? -1;
      const role=t(side===0?'wireLeft':side===1?'wireRight':device[kind] || 'devMotor');
      const name=side===0?'left_motor':side===1?'right_motor':kind+'_'+port.toLowerCase();
      const select=element('select');
      select.dataset.guidePort=port;
      select.append(new Option(optional?t('wireEmpty'):'—',''));
      for (const socket of 'ABCD'.includes(port)?'ABCD':'1234') select.append(new Option(socket,socket));
      select.value=picks?.[port] || '';
      const row=element('label');
      row.className='wireColumns';
      row.append(element('span',port+' · '+role+(optional?' · '+t('wireOptional'):'')),select);
      fields.append(row);
      rows.push({port,role,name,optional,select});
    }
    fields.hidden=message.hidden=useGuide.hidden=!rows.length;
    manual.hidden=!detected || !rows.length;
    update();
  }
  function readInfo() {
    scan.disabled=!connected;
    scanInfo.textContent=t(detected?'wireScan':connected?'wireReadHint':'wireConnect');
  }
  const read=action(async()=>{
    try {
      detected=(await send('ports')).ports || null;
      if (!detected) throw Error();
      // Identical motors and sensors never establish a role by themselves.
      const taken=new Set(rows.map(row=>row.select.value).filter(Boolean));
      for (const row of rows) {
        const options=Object.keys(detected).filter(socket=>matches(row.port,socket));
        if (!row.optional && !row.select.value && options.length===1 && !taken.has(options[0]) &&
            rows.filter(other=>matches(other.port,options[0])).length===1) row.select.value=options[0];
      }
      manual.hidden=!rows.length;
      readInfo();
    } catch {
      detected=null;
      manual.hidden=true;
      scanInfo.textContent=t(connected?'wireFailed':'interrupted');
    }
    update();
  });
  scan.onclick=async()=>{
    if (busy || !connected) return;
    scan.disabled=manual.disabled=useGuide.disabled=model.disabled=true;
    fields.inert=true;
    try { await read(); }
    finally {
      scan.disabled=!connected;
      manual.disabled=useGuide.disabled=model.disabled=fields.inert=false;
    }
  };
  manual.onclick=()=>{detected=null;manual.hidden=true;readInfo();update();};
  useGuide.onclick=()=>{
    // A model can be built without its accessories. Keep optional devices opt-in,
    // even when a matching device was detected on an EV3 port.
    for (const row of rows) if (!row.optional) row.select.value=row.port;
    update();
  };
  model.onchange=pickProfile;
  fields.onchange=update;
  copy.onclick=async()=>{
    try {
      await navigator.clipboard.writeText(code.textContent);
      copy.textContent=t('wireCopied');
    } catch {
      const range=document.createRange();
      range.selectNodeContents(code);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      copy.textContent=t('wireSelect');
    }
  };
  dialog.addEventListener('close',()=>editor.workspace.getToolbox().refreshSelection());
  $('closeWiring').onclick=()=>dialog.close();
  $('mapPorts').onclick=$('mapPhysicalPorts').onclick=()=>{
    if (busy || stopping || dialog.open) return;
    const previous=model.value;
    const index=Object.keys(Languages.names).indexOf(language);
    const options=PortProfiles.map(item=>new Option(item.names[index],item.id));
    options.sort((a,b)=>a.text.localeCompare(b.text,language));
    model.replaceChildren(new Option(t('wireNoModel'),''),...options);
    model.value=previous;
    for (const [id,key] of Object.entries({
      wireTitle:'mapPorts',wireModelLabel:'wireModel',scanPorts:'wireRead',useGuide:'wireDefault',
      manualPorts:'wireReset',wireExport:'wireExport',wireInstructions:'wirePython'
    })) $(id).textContent=t(key);
    $('closeWiring').setAttribute('aria-label',t('wireClose'));
    detected=connected?.ports || null;
    readInfo();
    pickProfile();
    output.open=false;
    dialog.showModal();
  };
}
