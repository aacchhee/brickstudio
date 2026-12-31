'use strict';
// The recorder writes elapsed milliseconds and physical units. Keep these separate
// from the units a student picks for the graph and from the lesson's source file.
const SimInputs = (() => {
  const presets = {
    distance4:[[0,180],[1,50],[2,40]],
    reflection1:[[0,70],[.6,62],[.84,18],[.96,72]],
    touch1:[[0,0],[.5,1],[1.5,0]],
    ambient3:[[0,85],[.5,60],[1,25],[1.5,10],[2,75]],
    angle2:[[0,0],[.25,15],[.5,45],[.75,75],[1,90]],
    proximity4:[[0,70],[.8,20],[1.1,12]]
  };
  const scales = {mm:1,cm:10,inches:25.4};
  const limits = {
    distance:[0,2550], reflection:[0,100], touch:[0,1], ambient:[0,100],
    angle:[-32768,32767], temperature:[-55,128], proximity:[0,100], color:[0,7], gyro_rate:[-440,440],
    rgb_red:[0,1023], rgb_green:[0,1023], rgb_blue:[0,1023], button:[0,5]
  };
  for (const suffix of ['', '_2_', '_3_', '_4_']) {
    limits['remote'+suffix]=[0,11];
    limits['beacon_heading'+suffix]=[-25,25];
    limits['beacon_distance'+suffix]=[-1,100];
  }
  const suffixes = {
    range_mm:'distance', light_pct:'reflection', ambient_pct:'ambient', color_id:'color',
    pressed:'touch', ir_relative:'proximity', gyro_deg:'angle', gyro_dps:'gyro_rate', temperature_C:'temperature',
    red_raw:'rgb_red', green_raw:'rgb_green', blue_raw:'rgb_blue'
  };
  const fileLimit=6*1024*1024, maxPoints=128;
  const within=(x,a,b)=>Number.isFinite(x) && x>=a && x<=b;
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const round=(x,n=3)=>+x.toFixed(n);
  const kindOf=key=>key.slice(0,-1);
  // No beacon is in sight and a room has 20 °C until the student sets a value.
  const untouched=key=>key.startsWith('beacon_distance')?-1:key.startsWith('temperature')?20:0;
  const decimal=kind=>kind==='distance'||kind==='temperature';
  const keyValid=key=>typeof key==='string' && (key==='button0' ||
    (/[1-4]$/.test(key) && kindOf(key)!=='button' && Object.hasOwn(limits,kindOf(key))));
  const valid=(kind,n)=>within(n,...limits[kind]) && (decimal(kind)||Number.isInteger(n));
  const copy=rows=>rows.map(pair=>pair.slice());
  const invalid=()=>simText('Check the readings and times.','Sjekk målingene og tidene.',
    'Проверьте значения и время.','Prüfe die Messwerte und Zeiten.');
  const badCsv=()=>simText('Choose a Brick Studio CSV with elapsed_ms and readings.',
    'Velg en CSV-fil fra Brick Studio med elapsed_ms og målinger.',
    'Выберите CSV из Brick Studio со столбцом elapsed_ms и измерениями.',
    'Wähle eine Brick Studio CSV mit elapsed_ms und Messwerten.');
  function check(ok,message=invalid) {
    if (!ok) throw Error(message());
  }

  // A recording contains numeric fields only. Never interpret expressions or
  // feed recorded motor outputs back to the virtual device.
  function readCSV(text) {
    check(typeof text==='string' && text.length<=fileLimit,badCsv);
    const lines=text.trim().split(/\r?\n/);
    const header=lines[0].split(',').map(word=>word.trim());
    const event=header.indexOf('event'), seq=header.indexOf('event_seq');
    check(header[0]==='elapsed_ms' && new Set(header).size===header.length &&
      header.length<=32 && (event<0)===(seq<0),badCsv);
    let skipped=0, last=-1, lastSample=-1, lastMarker=0;
    const columns=[], marks=[];
    header.forEach((name,index)=>{
      if (!index||index===event||index===seq) return;
      const sensor=name.match(/^p([1-4])_(\w+)$/);
      const motor=name.match(/^([A-D])_(deg|speed_pct)$/);
      const scalar=name.match(/^v_([A-Za-z_]\w{0,39})$/);
      const column={name,index,rows:[]};
      if (sensor && Object.hasOwn(suffixes,sensor[2])) {
        column.kind=suffixes[sensor[2]];
        column.port=Number(sensor[1]);
      } else if (motor) {
        column.motor=motor[1];
        column.degrees=motor[2]==='deg';
      } else if (scalar) column.variable=scalar[1];
      else { skipped++; return; }
      columns.push(column);
    });
    const number=/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
    for (let i=1;i<lines.length;i++) {
      const cells=lines[i].split(',').map(x=>x.trim());
      const stamp=Number(cells[0]);
      check(cells.length===header.length && /^\d+$/.test(cells[0]) &&
        within(stamp,Math.max(0,last),1999999999),badCsv);
      last=stamp;
      const code=event<0?0:Number(cells[event]);
      if (event>=0) {
        check(/^\d+$/.test(cells[event]) && /^\d+$/.test(cells[seq]) &&
          code<=16777215 && Number(cells[seq])===(code?++lastMarker:0) && lastMarker<=1024,badCsv);
      }
      if (code) marks.push([stamp,code]);
      else {
        check(stamp>lastSample,badCsv);
        lastSample=stamp;
      }
      for (const c of columns) {
        if (code && !c.variable) continue;
        const cell=cells[c.index], value=Number(cell);
        if (!cell && c.variable) continue; // The program hasn't assigned this variable yet.
        if (!number.test(cell) || !(c.kind ? valid(c.kind,value) :
          c.motor ? Number.isInteger(value) && (c.degrees ? within(value,-2147483648,2147483647) :
            within(value,-100,100)) : Number.isFinite(value))) {
          skipped++;
          continue;
        }
        c.rows.push([stamp,value]);
      }
    }
    const channels=columns.filter(c=>c.rows.length);
    check(channels.length,badCsv);
    // Start at the first point where every selected input has a real reading.
    const start=earliest(channels);
    return {text,channels,marks,skipped,earliest:start,start,end:Math.min(last,start+60000),last};
  }

  function after(rows,time) {
    let lo=0, hi=rows.length;
    while (lo<hi) {
      const mid=(lo+hi)>>1;
      if (rows[mid][0]<=time) lo=mid+1;
      else hi=mid;
    }
    return lo;
  }
  const at=(rows,time)=>rows[after(rows,time)-1]?.[1];
  function clip(record,rows) {
    const {start,end}=record, initial=at(rows,start);
    const points=initial===undefined?[]:[[0,initial]];
    for (let i=after(rows,start);i<rows.length && rows[i][0]<=end;i++)
      points.push([(rows[i][0]-start)/1000,rows[i][1]]);
    return points;
  }
  function assigned(record,kind,port,except) {
    return record.channels.some(c=>c!==except && c.kind===kind && c.port===port);
  }
  const earliest=channels=>Math.max(0,...channels.filter(c=>c.kind && c.port).map(c=>c.rows[0][0]));
  function importRecord({text,start,end,ports}) {
    const rec=readCSV(text);
    check(Number.isInteger(start) && Number.isInteger(end) && within(start,0,rec.last) &&
      within(end,start,Math.min(rec.last,start+60000)) && Array.isArray(ports));
    const sensors=rec.channels.filter(c=>c.kind);
    check(ports.length===sensors.length);
    sensors.forEach((c,i)=>{
      check(Number.isInteger(ports[i]) && within(ports[i],0,4));
      c.port=ports[i];
    });
    for (const c of sensors) check(!c.port||!assigned(rec,c.kind,c.port,c));
    rec.earliest=earliest(rec.channels);
    check(start>=rec.earliest);
    return {...rec,start,end};
  }
  function checkTimeline(rows) {
    check(Array.isArray(rows) && rows.length && rows.length<=maxPoints);
    let prev=-1;
    for (const row of rows) {
      check(Array.isArray(row) && row.length===2 && within(row[0],0,60) && row[0]>prev && round(row[0])===row[0]);
      prev=row[0];
    }
    check(rows[0][0]===0);
  }

  let box, changed, chart, redraw, response, frame, cursor=null, recording=null;
  let series={distance4:copy(presets.distance4)}, csv=false, current='distance4', point=0, unit='cm';
  const notify=()=>{
    cursor=response=frame=null;
    changed();
  };
  function values() {
    if (!csv) return Object.fromEntries(Object.entries(series).map(([key,rows])=>[key,copy(rows)]));
    const inputs={};
    for (const c of recording.channels) if (c.kind && c.port) {
      inputs[c.kind+c.port]=clip(recording,c.rows);
    }
    return inputs;
  }
  function markers() {
    if (!csv) return [];
    const {marks,start,end}=recording;
    return marks.filter(([t])=>t>=start && t<=end).map(([t,code])=>[(t-start)/1000,code]);
  }
  function config() {
    if (!csv) return {unit,current,series:values()};
    const {text,start,end,channels}=recording;
    return {unit,current,recording:{text,start,end,ports:channels.filter(c=>c.kind).map(c=>c.port)}};
  }
  function load(saved) {
    check(saved && Object.hasOwn(scales,saved.unit) && typeof saved.unit==='string' &&
      typeof saved.current==='string');
    if (saved.recording) {
      const next=importRecord(saved.recording);
      check(next.channels.some(c=>c.name===saved.current));
      recording=next;
      csv=true;
    } else {
      const next={};
      check(saved.series && Object.hasOwn(saved.series,saved.current));
      for (const [key,rows] of Object.entries(saved.series)) {
        check(keyValid(key));
        checkTimeline(rows);
        check(rows.every(row=>valid(kindOf(key),row[1])));
        next[key]=copy(rows);
      }
      series=next;
      csv=false;
    }
    unit=saved.unit;
    current=saved.current;
    point=0;
    cursor=response=frame=null;
    build();
  }
  function example(key) {
    load({current:key,unit:'cm',series:{[key]:presets[key]}});
    notify();
  }
  function choose(key,initialValue) {
    check(keyValid(key));
    const kind=kindOf(key);
    if (!series[key]) {
      const example=Object.keys(presets).find(x=>kindOf(x)===kind);
      series[key]=example?copy(presets[example]):[[0,untouched(kind)]];
    }
    if (valid(kind,initialValue)) series[key][0][1]=initialValue;
    csv=false;
    select(key,true);
  }
  function select(key,update=false) {
    current=key;
    point=0;
    if (update) notify();
    build();
  }
  const optionsFor=kind=>{
    if (kind==='touch') return ['released','pressed'].map(choice);
    if (kind==='color') return [t('noColor'),...['black','blue','green','yellow','red','white','brown'].map(choice)];
    if (kind==='button') return ['none','left','center','right','up','down'].map(choice);
    if (kind.startsWith('remote')) return remoteKeys.map((keys,i)=>i+' · '+(keys.map(choice).join(' + ')||choice('none')));
  };
  function sensorName(kind) {
    const [name,channel]=kind.split(/_(?=\d)/);
    if (name==='proximity') return t('measure_proximity');
    if (name==='distance') return t(name).replace(/\s*\(.*$/,'');
    return t(name,{channel:channel?.[0]||1});
  }
  const scale=kind=>kind==='distance'?scales[unit]:1;
  function format(kind,n) {
    if (n==null) return '—';
    const label=optionsFor(kind)?.[n];
    if (label) return label;
    if (kind==='distance') return round(n/scale(kind))+' '+choice(unit);
    if (kind==='angle'||kind==='gyro_rate') return n+'°'+(kind==='angle'?'':'/'+t('second'));
    return String(n)+(['reflection','ambient'].includes(kind)?' %':kind==='temperature'?' °C':'');
  }
  function describe(key,n) {
    if (!keyValid(key)) return null;
    const kind=kindOf(key);
    return (kind==='button'?'':key.at(-1)+' · ')+sensorName(kind).replace(/\s*(?:%|\(°.*\))$/,'')+' '+format(kind,n);
  }

  const el=(tag,cls,...items)=>{
    const node=document.createElement(tag);
    if (cls) node.className=cls;
    node.append(...items);
    return node;
  };
  const row=(...items)=>el('div','si-row',...items);
  function button(label,action,title) {
    const b=el('button','',label);
    b.type='button';
    if (title) b.ariaLabel=b.title=title;
    b.onclick=action;
    return b;
  }
  function menu(label,items,selected,apply) {
    const sel=el('select');
    sel.ariaLabel=sel.title=label;
    for (const [value,name,disabled] of items) {
      const option=new Option(name,value);
      option.disabled=!!disabled;
      sel.add(option);
    }
    sel.value=selected;
    sel.onchange=()=>apply(sel.value);
    return sel;
  }
  function numberBox(label,value,min,max,apply) {
    const input=el('input');
    Object.assign(input,{type:'number',step:'any',defaultValue:value,min,max,inputMode:'decimal',ariaLabel:label});
    input.onchange=()=>{
      if (!input.validity.valid||!Number.isFinite(input.valueAsNumber)) {
        input.value=input.defaultValue;
        warn(invalid());
      } else {
        if (!csv) warn('');
        input.defaultValue=input.value;
        apply(input.valueAsNumber);
      }
    };
    return input;
  }
  const warn=message=>{ box.querySelector('.si-warning').textContent=message; };
  function presetsMenu() {
    const labels=[
      simText('Approaching a wall','Mot en vegg','Подъезд к стене','Vor einer Wand'),
      simText('Black line','Svart linje','Чёрная линия','Schwarze Linie'),
      simText('Press and release','Trykk og slipp','Нажать и отпустить','Drücken und loslassen'),
      simText('Lights out','Lyset slås av','Свет гаснет','Licht aus'),
      simText('Quarter turn','En kvart omdreining','Поворот на 90°','Vierteldrehung'),
      simText('IR approach','Nærmere IR-sensoren','Приближение к ИК-датчику','Annäherung an IR-Sensor')
    ];
    const items=Object.keys(presets).map((key,i)=>[key,labels[i]]);
    const title=simText('Sensor examples','Sensoreksempler','Примеры показаний','Sensorbeispiele');
    return menu(title,[['',title,true],...items],'',key=>{
      const target=kindOf(current)===kindOf(key)?current:key;
      series[target]=copy(presets[key]);
      select(target,true);
    });
  }
  function addSensor() {
    const title='+ '+simText('Sensor','Sensor','Датчик','Sensor');
    const list=Object.keys(limits).map(kind=>{
      const port=kind==='button'?[0]:[1,2,3,4];
      const example=Object.keys(presets).find(key=>kindOf(key)===kind);
      const free=example&&!series[example]?example:port.map(i=>kind+i).find(key=>!series[key]);
      return [free||kind,sensorName(kind),!free];
    });
    const add=menu(title,[['',title,true],...list],'',key=>choose(key));
    add.className='si-add';
    return add;
  }
  function toolbar() {
    const file=el('input');
    file.type='file';
    file.accept='.csv,text/csv';
    file.hidden=true;
    file.onchange=async()=>{
      const selected=file.files[0];
      if (!selected) return;
      try {
        check(selected.size<=fileLimit,()=>simText('Maximum 6 MiB','Maks. 6 MiB','До 6 МиБ','Höchstens 6 MiB'));
        const rec=readCSV(await selected.text());
        if (!box.contains(file)) return;
        recording=rec;
        csv=true;
        select(rec.channels[0].name,true);
      } catch (e) {
        warn(e.message);
        file.value='';
      }
    };
    const tools=row();
    if (recording) {
      const toggle=button(csv?simText('Edit readings','Endre målinger','Задать значения','Messwerte bearbeiten'):
        simText('Use recording','Bruk opptak','К записи','Aufnahme nutzen'),()=>{
        csv=!csv;
        select(csv?recording.channels[0].name:Object.keys(series)[0],true);
      });
      tools.append(toggle);
    }
    if (!csv) tools.append(presetsMenu(),addSensor());
    const open=button(simText('Open CSV','Åpne CSV','Открыть CSV','CSV öffnen'),()=>file.click());
    open.className='si-open';
    tools.append(file,open);
    return tools;
  }
  function symbol(kind) {
    const family=kind.split('_')[0];
    const name={reflection:'light',angle:'gyro',proximity:'infrared',button:'buttons',rgb:'color'}[family]||family;
    return Symbols.inline(Symbols.THINGS[name]||Symbols.THINGS.message);
  }
  function channelLabel(c) {
    if (c.variable) return c.variable;
    if (c.kind==='button') return t('button');
    if (c.motor) return c.motor+' · '+t(c.degrees?'measure_degrees':'measure_speed');
    return (c.port||'−')+' · '+sensorName(c.kind);
  }
  function channelTabs(channels) {
    const tabs=row();
    tabs.classList.add('si-tabs');
    for (const c of channels) {
      const b=button(symbol(c.kind|| (c.motor?'motor':'message')),()=>select(c.name));
      b.setAttribute('aria-pressed',c.name===current);
      const output=el('b');
      b.append(el('span','si-label',channelLabel(c),output));
      c.output=output;
      tabs.append(b);
    }
    return tabs;
  }
  function unitMenu() {
    return menu(simText('Unit','Enhet','Единица','Einheit'),Object.keys(scales).map(k=>[k,choice(k)]),
      unit,key=>{ unit=key; build(); });
  }
  function mapping(c) {
    const line=row();
    if (c.kind && c.kind!=='button') {
      const ports=(csv?[0,1,2,3,4]:[1,2,3,4]).map(n=>[n,n?t('port')+' '+n:t('measure_'),
        n && (csv?assigned(recording,c.kind,n,c):series[c.kind+n] && n!==c.port)]);
      line.append(menu(t('port'),ports,c.port,v=>{
        if (csv) {
          c.port=+v;
          recording.earliest=earliest(recording.channels);
          recording.start=Math.max(recording.start,recording.earliest);
          recording.end=Math.max(recording.start,recording.end);
          notify();
          build();
        }
        else {
          const key=c.kind+v;
          series[key]=series[current];
          delete series[current];
          select(key,true);
        }
      }));
    }
    if (c.kind==='distance') line.append(unitMenu());
    if (csv) line.prepend(el('code','',c.name+(c.kind?' →':'')));
    else {
      const remove=button('×',()=>{
        delete series[current];
        select(Object.keys(series)[0],true);
      },simText('Remove sensor','Fjern sensor','Удалить датчик','Sensor entfernen'));
      remove.disabled=Object.keys(series).length===1;
      line.append(remove);
    }
    return line;
  }

  // Time zero stays anchored. Editing a later point cannot reorder its neighbours.
  function bounds(rows,index) {
    const lo=index?round(rows[index-1][0]+.001):0;
    return [lo,index?round((rows[index+1]?.[0]??60.001)-.001):0];
  }
  function insert(rows,seconds,value) {
    if (rows.length>=maxPoints || seconds<=0 || seconds>60 || rows.some(([s])=>s===seconds)) return;
    const after=rows.findIndex(([s])=>s>seconds);
    point=after<0?rows.length:after;
    rows.splice(point,0,[seconds,value]);
    notify();
  }
  function editPoints(c) {
    const {rows,kind}=c;
    const bar=el('div','si-points');
    const edit=(key,value)=>{
      rows[point][key]=value;
      notify();
      // Keep the inputs in place when Tab or a tap commits the previous value.
      updateAdd();
      redraw(false);
    };
    const [lo,hi]=bounds(rows,point);
    const seconds=t('second'), time=numberBox(seconds,rows[point][0],lo,hi,v=>edit(0,round(v)));
    time.disabled=point===0;
    time.step='.001';
    const options=optionsFor(kind), factor=scale(kind);
    const label=sensorName(kind);
    const input=options?menu(label,options.map((name,i)=>[i,name]),rows[point][1],v=>edit(1,+v)):
      numberBox(label,round(rows[point][1]/factor),limits[kind][0]/factor,limits[kind][1]/factor,
        v=>edit(1,decimal(kind)?round(v*factor,6):Math.round(v)));
    if (!options && !decimal(kind)) input.step='1';
    const remove=button('−',()=>{
      rows.splice(point--,1);
      notify();
      redraw();
    },simText('Remove reading','Fjern måling','Удалить значение','Messwert löschen'));
    remove.disabled=!point;
    const previous=button('‹',()=>{ point--; redraw(); },simText('Previous','Forrige','Назад','Zurück'));
    const next=button('›',()=>{ point++; redraw(); },simText('Next','Neste','Далее','Weiter'));
    previous.disabled=!point;
    next.disabled=point===rows.length-1;
    const add=button('+ '+simText('Reading','Måling','Значение','Messwert'),()=>{
      const at=rows[point][0], after=rows[point+1]?.[0];
      insert(rows,round(after?(at+after)/2:Math.min(60,at+1)),rows[point][1]);
      redraw();
    });
    function updateAdd() {
      add.disabled=rows.length>=maxPoints || (rows[point+1]
        ? round(rows[point+1][0]-rows[point][0])<=.001 : rows[point][0]===60);
    }
    updateAdd();
    const status=el('b','',point+1+' / '+rows.length);
    bar.append(row(previous,status,next),row(el('label','',time,seconds),
      el('label','',input,kind==='distance'?choice(unit):'')),row(remove,add));
    return bar;
  }

  function chartRange(kind,rows) {
    if (kind && !['distance','angle','gyro_rate','beacon_heading'].includes(kind)) return limits[kind];
    let low=0,high=0;
    for (const [,value] of rows) {
      low=Math.min(low,value);
      high=Math.max(high,value);
    }
    const step=10**Math.floor(Math.log10(high-low||1));
    return [Math.floor(low/step)*step,Math.ceil(high/step)*step || (low<0?0:step)];
  }
  // Preserve narrow peaks and the value held between pixels. The full CSV
  // stays available to the sensor, keyboard inspector and comparison table.
  function visibleRows(rows,span,width) {
    if (rows.length<=4*width) return rows;
    const reduced=[];
    for (let i=0;i<rows.length;) {
      const column=Math.floor(rows[i][0]*width/span);
      let min=i,max=i,end=i+1;
      while (end<rows.length && Math.floor(rows[end][0]*width/span)===column) {
        if (rows[end][1]<rows[min][1]) min=end;
        if (rows[end][1]>rows[max][1]) max=end;
        end++;
      }
      for (const index of new Set([i,Math.min(min,max),Math.max(min,max),end-1]))
        reduced.push(rows[index]);
      i=end;
    }
    return reduced;
  }

  // Board coordinates are seconds and unconverted sensor readings. The
  // margins are screen pixels, so a change of units only changes the labels.
  function plot(canvas,c,markers,span,low,high) {
    const {rows,kind}=c, width=canvas.clientWidth, height=canvas.clientHeight;
    const left=Math.min(46,width/4), right=Math.min(25,width/6);
    const dx=span/(width-left-right), dy=(high-low)/(height-53);
    const board=JXG.JSXGraph.initBoard(canvas.id,{
      boundingbox:[-left*dx,high+23*dy,span+right*dx,low-30*dy],
      renderer:'svg',showCopyright:false,showNavigation:false,showInfobox:false,
      registerEvents:false,pan:{enabled:false},zoom:{enabled:false,wheel:false},
      resize:{enabled:false},keyboard:{enabled:false}
    });
    board.suspendUpdate();
    const fixed={fixed:true,highlight:false,withLabel:false,transitionDuration:0};
    const line=(x,y,style)=>board.create('curve',[x,y],{...fixed,strokeWidth:1,...style});
    function text(x,y,value,style={}) {
      return board.create('text',[x,y,value],{...fixed,display:'internal',parse:false,
        anchorX:'middle',anchorY:'middle',strokeColor:'#53637d',fontSize:12,...style});
    }
    const ticks=!csv && span<=4?span:width<430?2:4;
    for (let i=0;i<=ticks;i++) {
      const time=i*span/ticks;
      line([time,time],[low,high],{strokeColor:'#d8e1eb'});
      text(time,low-18*dy,round(time)+' '+t('second'));
    }
    for (const value of [low,(high+low)/2,high]) {
      line([0,span],[value,value],{strokeColor:'#d8e1eb'});
      text(-10*dx,value,String(Number((value/scale(kind)).toPrecision(3))),{anchorX:'right'});
    }

    // A change is instantaneous. Join the samples with horizontal runs,
    // then follow the clock with one independent cursor, even for a long CSV.
    const shown=csv?visibleRows(rows,span,width-left-right):rows;
    const curve='#08786f';
    if (shown.length) {
      const area=line([],[],{strokeWidth:0,fillColor:curve,fillOpacity:.09});
      const trace=line([],[],{strokeColor:curve,strokeWidth:3});
      trace.rendNode.classList.add('si-trace');
      area.updateDataArray=()=>{
        const xs=[],ys=[];
        for (const [at,value] of shown) {
          if (xs.length) { xs.push(at); ys.push(ys.at(-1)); }
          xs.push(at);
          ys.push(value);
        }
        trace.dataX=[...xs,span];
        trace.dataY=[...ys,ys.at(-1)];
        area.dataX=[...trace.dataX,span,xs[0]];
        area.dataY=[...trace.dataY,low,low];
      };
    }
    if (markers.length) {
      const xs=[],ys=[];
      let last=-Infinity;
      for (const [at,code] of markers) {
        xs.push(at,at,NaN);
        ys.push(low,high,NaN);
        if (at-last<52*dx) continue;
        text(at,high+13*dy,'⚑'+code,{strokeColor:'#5142be'});
        last=at;
      }
      line(xs,ys,{dash:2,strokeColor:'#5142be'});
    }

    const dots=[];
    if (!csv || rows.length<=25) rows.forEach((_,i)=>{
      const active=()=>!csv && point===i;
      const x=()=>rows[i][0],y=()=>rows[i][1];
      const dot=board.create('point',[x,y],{...fixed,name:'',size:()=>csv?2:active()?8:5,
        strokeWidth:csv?2:3,strokeColor:curve,fillColor:'white'});
      dot.rendNode.classList.add('si-dot');
      dots.push(dot);
      if (!csv && rows.length<=Math.floor(width/80))
        text(x,()=>y()+17*dy,()=>String(round(y()/scale(kind))),{strokeColor:'#172541',cssClass:'si-number'});
    });
    if (!csv && rows.length>Math.floor(width/80)) {
      text(()=>rows[point][0],()=>rows[point][1]+17*dy,
        ()=>String(round(rows[point][1]/scale(kind))),{strokeColor:'#172541',cssClass:'si-number'});
    }
    function indicator(color,dash) {
      const bar=line([0,0],[low,high],{strokeColor:color,strokeWidth:2,dash,layer:9});
      return time=>{
        bar.rendNode.style.display=time==null?'none':'';
        if (time==null) return;
        bar.dataX.fill(Math.min(time,span));
        bar.prepareUpdate().update().updateRenderer();
      };
    }
    const play=indicator('#cd4f15',0), sample=indicator('#5142be',2);
    board.unsuspendUpdate();
    sample(null);
    return {board,dots,play,sample};
  }

  // Inspect any original sample before a program has run. This cursor is
  // independent of playback and never changes the measurements.
  function inspect(host,c,controls,coordinates,sample) {
    const {rows,kind}=c;
    if (!rows.length) return;
    const out=el('output','si-sample');
    controls.append(out);
    host.setAttribute('role','slider');
    host.tabIndex=0;
    host.ariaValueMin=0;
    host.ariaValueNow=0;
    host.ariaValueMax=rows.length-1;
    let index=0;
    function show(i) {
      index=clamp(i,0,rows.length-1);
      const [s,v]=rows[index];
      const time=round(recording.start/1000+s);
      host.ariaValueNow=index;
      out.textContent=host.ariaValueText='CSV · '+time+' '+t('second')+' · '+(kind?format(kind,v):displayNumber(v));
      sample(s);
    }
    function pick(event) {
      show(after(rows,coordinates(event).seconds)-1);
    }
    host.onkeydown=e=>{
      const keys={Home:0,End:rows.length-1,ArrowLeft:index-1,ArrowRight:index+1,ArrowUp:index+1,ArrowDown:index-1};
      if (!Object.hasOwn(keys,e.key)) return;
      e.preventDefault();
      show(keys[e.key]);
    };
    host.onfocus=()=>show(index);
    host.onpointerdown=e=>{
      host.setPointerCapture(e.pointerId);
      host.focus({preventScroll:true});
      pick(e);
    };
    host.onpointermove=e=>{ if (host.hasPointerCapture(e.pointerId)) pick(e); };
    host.onblur=()=>{
      out.textContent='';
      sample(null);
    };
  }

  let freePlot, observer;
  function graph(c,controls,markers) {
    const {kind,rows}=c;
    const canvas=el('div','jxgbox'), host=el('div','si-chart',canvas);
    canvas.id='sensorChart';
    canvas.setAttribute('aria-hidden','true');
    host.setAttribute('role','img');
    let drag, view, span, range, layout;
    freePlot=()=>{
      if (view) JXG.JSXGraph.freeBoard(view.board);
      view=null;
    };
    chart=time=>view?.play(time);
    function draw(rebuildControls=true) {
      if (!canvas.clientWidth || !canvas.clientHeight) { freePlot(); return; }
      if (!drag) {
        const duration=csv?(recording.end-recording.start)/1000:
          Math.max(1,...Object.values(series).map(rows=>rows.at(-1)[0]));
        span=csv?duration||1:Math.min(60,Math.ceil(duration*1.25));
        range=chartRange(kind,rows);
      }
      const key=[canvas.clientWidth,canvas.clientHeight,span,...range,rows.length].join(',');
      if (!view || key!==layout) {
        freePlot();
        view=plot(canvas,c,markers,span,...range);
        layout=key;
      } else if (!csv) view.board.update();
      chart(cursor);
      if (!csv) {
        view.dots.forEach((dot,i)=>dot.rendNode.classList.toggle('picked',point===i));
        host.ariaLabel=channelLabel(c)+' · '+rows.map(([s,v])=>s+' '+t('second')+' '+format(kind,v)).join(', ');
        if (rebuildControls) {
          const index=[...controls.querySelectorAll('button,input,select')].indexOf(document.activeElement);
          controls.replaceChildren(editPoints(c));
          const focus=controls.querySelectorAll('button,input,select')[index];
          if (focus && !drag) (focus.disabled?controls.querySelector('input:not(:disabled),select'):focus)?.focus({preventScroll:true});
        }
      } else {
        host.ariaLabel=channelLabel(c);
        if (document.activeElement===host) host.onfocus?.();
      }
      refreshValues();
    }
    // Use the board's coordinate system while the editor handles touch hit
    // areas, ordered times and the anchored first reading at every zoom level.
    function coordinates(event) {
      if (!view) draw();
      const rect=canvas.getBoundingClientRect(), {board}=view;
      const x=(event.clientX-rect.left)*board.canvasWidth/rect.width;
      const y=(event.clientY-rect.top)*board.canvasHeight/rect.height;
      const [,seconds,value]=new JXG.Coords(JXG.COORDS_BY_SCREEN,[x,y],board).usrCoords;
      return {x,y,seconds,value};
    }
    redraw=draw;
    if (csv) {
      inspect(host,c,controls,coordinates,t=>view?.sample(t));
      return host;
    }
    host.classList.add('si-edit');
    const near=p=>{
      const distances=view.dots.map(dot=>{
        const [,x,y]=dot.coords.scrCoords;
        return Math.hypot(p.x-x,p.y-y);
      });
      const nearest=Math.min(...distances);
      return nearest<=23 ? distances.indexOf(nearest) : -1;
    };
    const place=p=>{
      const before=rows.length;
      insert(rows,round(p.seconds,2),clamp(Math.round(p.value),...limits[kind]));
      return before!==rows.length;
    };
    // A finger can scroll the page over the graph. Only a finger on a reading drags it.
    let tap=null;
    host.addEventListener('touchstart',e=>{
      if (e.touches.length===1 && near(coordinates(e.touches[0]))>=0) e.preventDefault();
    },{passive:false});
    host.onpointercancel=()=>{ tap=null; };
    host.onpointerup=e=>{
      const p=tap?.id===e.pointerId && coordinates(e);
      if (p && Math.hypot(p.x-tap.x,p.y-tap.y)<9 && place(p)) draw();
      tap=null;
    };
    host.onpointerdown=e=>{
      if (drag || e.button!==0) return;
      const p=coordinates(e), found=near(p);
      if (found>=0) point=found;
      else if (e.pointerType==='touch') { tap={id:e.pointerId,x:p.x,y:p.y}; return; }
      else if (!place(p)) return;
      host.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,dt:rows[point][0]-p.seconds,dv:rows[point][1]-p.value};
      draw();
    };
    host.onpointermove=e=>{
      if (drag?.id!==e.pointerId) return;
      const p=coordinates(e);
      const seconds=clamp(round(p.seconds+drag.dt,2),...bounds(rows,point));
      const value=clamp(Math.round(p.value+drag.dv),...limits[kind]);
      if (rows[point][0]!==seconds || rows[point][1]!==value) {
        rows[point]=[seconds,value];
        notify();
        draw();
      }
    };
    host.onlostpointercapture=()=>{ drag=null; draw(); };
    return host;
  }

  function interval() {
    const {start,end,last}=recording;
    const from=simText('From','Fra','От','Von'), to=simText('To','Til','До','Bis');
    const a=numberBox(from,start/1000,recording.earliest/1000,last/1000,n=>{
      const stamp=Math.round(n*1000);
      recording.end=Math.min(last,stamp+Math.max(recording.end-recording.start,1));
      recording.start=stamp;
      b.min=stamp/1000;
      b.max=Math.min(last,stamp+60000)/1000;
      b.value=b.defaultValue=recording.end/1000;
      notify();
      build(line);
    });
    const b=numberBox(to,end/1000,start/1000,Math.min(start+60000,last)/1000,n=>{
      recording.end=Math.round(n*1000);
      notify();
      build(line);
    });
    a.step=b.step='.001';
    const line=row(el('label','',from,a,t('second')),el('label','',to,b,t('second')),
      el('small','', '/ '+last/1000+' '+t('second')));
    return line;
  }
  const displayNumber=x=>Number.isFinite(x)?String(round(x)):typeof x==='boolean'?(x?'1':'0'):'—';
  function comparison(outputs,markers) {
    const table=el('table','si-compare');
    const heading=el('tr','',el('th',''),el('th','',simText('Recorded','Målt','Запись','Gemessen')),
      el('th','',simText('Simulated','Simulert','Модель','Simuliert')));
    table.append(heading);
    for (const c of outputs) {
      c.observed=el('td');
      c.simulated=el('td');
      table.append(el('tr','',el('th','',(c.degrees?'Δ ':'')+channelLabel(c)),c.observed,c.simulated));
    }
    const marked=el('td'), simulated=el('td');
    if (markers.length) table.append(el('tr','',el('th','','⚑'),marked,simulated));
    return {table,update(time) {
      for (const c of outputs) {
        const value=at(c.rows,time), base=at(c.rows,0);
        c.observed.textContent=displayNumber(c.degrees?value-base:value);
        const n=c.motor?(c.degrees?frame?.positions?.[c.motor]:frame&& (frame.speeds?.[c.motor]??0)):
          frame?.variables?.[c.variable];
        c.simulated.textContent=displayNumber(n);
      }
      if (markers.length) {
        marked.textContent=at(markers,time)??'—';
        simulated.textContent=response?at(simulatedMarks,time)??'—':'—';
      }
    }};
  }

  let refreshValues=()=>{}, simulatedMarks=[];
  function build(keepInterval=null) {
    if (!box) return;
    const channels=csv?recording.channels.map(c=>({...c,rows:clip(recording,c.rows)})):
      Object.entries(series).map(([name,rows])=>({name,kind:kindOf(name),rows,port:+name.at(-1)}));
    const c=channels.find(c=>c.name===current);
    const flags=markers(), controls=el('div'), warning=el('small','si-warning');
    warning.setAttribute('role','alert');
    const tabs=channelTabs(channels);
    const links=mapping(csv?recording.channels.find(c=>c.name===current):c);
    const heading=el('div','si-heading',tabs,links);
    const outputs=channels.filter(c=>!c.kind);
    const compare=csv && (outputs.length||flags.length)?comparison(outputs,flags):null;
    refreshValues=()=>{
      const time=cursor??0;
      for (const item of channels) {
        const value=at(item.rows,time);
        item.output.textContent=item.kind?format(item.kind,value):
          displayNumber(value)+(item.degrees?'°':item.motor?' %':'');
      }
      compare?.update(time);
    };
    freePlot?.();
    const host=graph(c,controls,flags);
    if (keepInterval) {
      box.querySelector('.si-warning').replaceWith(warning);
      while (keepInterval.nextSibling) keepInterval.nextSibling.remove();
    } else box.replaceChildren(toolbar(),warning);
    if (csv) {
      if (!keepInterval) box.append(interval());
      if (recording.skipped) warning.textContent=simText('Skipped values or columns','Utelatte verdier eller kolonner',
        'Пропущено значений или столбцов','Werte oder Spalten übersprungen')+' · '+recording.skipped;
    }
    box.append(heading,host,controls);
    if (compare) box.append(compare.table);
    if (outputs.some(c=>c.motor)) box.append(el('small','',simText(
      'Δ from the start. Compare measured speed with the motor command.',
      'Δ fra start. Sammenlign målt fart med motorens kommando.',
      'Δ от начала. Сравните измеренную скорость с командой мотора.',
      'Δ seit dem Start. Vergleiche gemessene Geschwindigkeit und Motorbefehl.')));
    box.append(el('small','si-hint',csv?simText(
      'The recording stays the same at any motor speed. The last reading holds.',
      'Opptaket er likt uansett motorfart. Siste verdi gjelder videre.',
      'Скорость моторов не меняет запись. Последнее значение сохраняется.',
      'Das Motortempo ändert die Aufnahme nicht. Der letzte Wert bleibt.'):
      simText('Drag a dot or tap to add one. Motor speed won’t change your readings.',
        'Dra et punkt eller trykk for å legge til. Du bestemmer hva sensoren ser.',
        'Перетащите точку или нажмите, чтобы добавить. Скорость моторов не влияет на показания.',
        'Punkt ziehen oder durch Tippen hinzufügen. Das Motortempo ändert deine Messwerte nicht.')));
    redraw();
  }

  function mount(container,onChange) {
    observer?.disconnect();
    freePlot?.();
    if (box && box!==container) box.replaceChildren();
    box=container;
    changed=onChange;
    box.classList.add('si');
    build();
    let width=box.clientWidth;
    observer=new ResizeObserver(()=>{
      if (width===box.clientWidth) return;
      width=box.clientWidth;
      redraw();
    });
    observer.observe(box);
  }
  function render(result,time,state) {
    if (result!==response) {
      simulatedMarks=(result?.outputs||result?.events||[]).filter(e=>e[1]==='mark').map(e=>[e[0],e[2]]);
      response=result;
    }
    frame=state;
    cursor=result?time:null;
    chart?.(cursor);
    refreshValues();
  }
  return {mount,config,load,values,markers,render,localize:()=>build(),choose,example,describe,untouched};
})();
