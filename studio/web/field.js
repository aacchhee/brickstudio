'use strict';
// A mat is independent of the program and any physical port assignments.
// All positions are in mm, including those returned by the virtual EV3.
const SimField = (() => {
  const width=1400, height=720;
  const colors=['','black','blue','green','yellow','red','white','brown'];
  const paint=['','#202a38','#3170d9','#25945c','#ffce26','#e54536','#fff','#8a5530'];
  const devices=['','touch','gyro','color','ultrasonic','infrared'];
  const {wall,strip,robot:standard}=JXG.RobotField;
  const layouts={
    track:{x:220,y:360,heading:0,items:[wall(925,360,50,420),strip(570,360,50,420)]},
    line:{x:220,y:353,heading:0,items:[strip(700,385,1200,50),wall(1260,360,40,320)]},
    turn:{x:190,y:550,heading:0,items:[wall(765,530,70,380),wall(420,125,60,250),
      strip(1110,240,400,50,5),strip(420,510,60,300,2)]}
  };
  const clone=data=>JSON.parse(JSON.stringify(data));
  // The generated port catalogue is loaded later in the editor.
  const models=()=>PortProfiles.filter((p,i)=>p.simulation && p.id!=='bare' && PortProfiles.findIndex(q=>q.id===p.id)===i);
  let dimensions;
  const sizes=()=>dimensions??=Object.fromEntries(models().map(({id,simulation})=>{
    const {diameter,spacing}=standard(simulation);
    return [id,[diameter,spacing]];
  }));
  const signFor=model=>standard(model.simulation).sign;
  const known=id=>!id || id==='bare' || Object.hasOwn(sizes(),id);
  const bareName=()=>simText('Bare brick','Bare klossen','Только модуль','Nur EV3-Stein');
  const radius=c=>Math.max(80,c.spacing/2+8);
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const overlap=c=>c.items.some(item=>item.type==='wall' &&
    Math.hypot(Math.max(0,Math.abs(item.x-c.x)-item.w/2),
      Math.max(0,Math.abs(item.y-c.y)-item.h/2))<radius(c));
  const invalid=()=>simText('Check the field.','Sjekk banen.','Проверьте поле.','Prüfe das Feld.');
  const blocked=()=>simText('Move the robot off the wall.','Flytt roboten bort fra veggen.',
    'Отодвиньте робота от стены.','Bewege den Roboter von der Wand weg.');
  const preset=name=>({...standard(),...clone(layouts[name]),layout:name});
  let setup=preset('track'), selected=-1, zoom=1, host, changed, properties, notice;
  let mat, view, waiting, frame, frames, at=0;
  const target=()=>setup.items[selected]||setup;

  // Share the file validator with course authors. The local scenario shape
  // also requires its layout and items, which the field() factory can default.
  function check(c) {
    if (!c || !Object.hasOwn(layouts,c.layout) || !Array.isArray(c.items)) throw Error(invalid());
    if (c.items.every(Boolean) && overlap(c)) throw Error(blocked());
    let doc;
    try { doc=JXG.RobotField.encode(c); }
    catch { throw Error(invalid()); }
    if (!known(doc.robot.model)) doc.robot.model='';
    return {...doc.robot,...doc.start,items:doc.field.items,layout:doc.field.layout};
  }
  const config=()=>check(setup);
  const profile=()=>standard(setup);
  function load(data) {
    setup=check({driveRatio:1,...data});
    selected=-1;
    zoom=1;
    frame=frames=null;
    build();
  }
  function setProfile(value,silent=false) {
    let options=value;
    if (typeof value==='string') {
      if (!known(value)) throw Error(invalid());
      options=models().find(p=>p.id===value)?.simulation || {model:value};
    }
    const robot=standard(options);
    if (!known(robot.model)) robot.model='';
    delete setup.motors;
    delete setup.colorOrder;
    delete setup.colorSpacing;
    Object.assign(setup,robot);
    if (host) {
      const details=host.querySelector('.sf-hardware');
      hardware(details);
      host.querySelector('.sf-model').value=setup.model;
      if (setup.model==='bare') details.open=true;
    }
    update(silent);
  }
  function choose(name) {
    load(preset(name));
    changed?.();
  }

  const el=(tag,cls,...children)=>{
    const node=document.createElement(tag);
    if (cls) node.className=cls;
    node.append(...children);
    return node;
  };
  const row=(...children)=>el('div','sf-row',...children);
  function button(name,handler,title) {
    const b=el('button','',name);
    b.type='button';
    if (title) b.title=b.ariaLabel=title;
    b.onclick=handler;
    return b;
  }
  function menu(label,options,value,apply) {
    const select=el('select');
    select.title=select.ariaLabel=label;
    for (const [key,name] of options) select.add(new Option(name,key));
    select.value=value;
    select.onchange=()=>apply(select.value);
    return select;
  }
  function input(label,obj,key,min,max,scale=1,decimals=1,fallback) {
    const box=el('input');
    Object.assign(box,{type:'number',inputMode:'decimal',value:(obj[key]??fallback?.())/scale,
      min:min/scale,max:max/scale,step:decimals>1 ? 'any' : scale===10 ? .1 : 1,ariaLabel:label});
    box.dataset.value=key;
    box.onchange=()=>{
      if (Number.isFinite(box.valueAsNumber)) {
        const value=+(box.valueAsNumber*scale).toFixed(decimals);
        obj[key]=clamp(value,Number(box.min)*scale,Number(box.max)*scale);
        update();
      }
      box.value=(obj[key]??fallback?.())/scale;
    };
    return el('label','',label,box);
  }

  // The simulation tab can start hidden. Wait for real dimensions before
  // handing the surface to JSXGraph. The shared board owns subsequent resizes.
  function startBoard() {
    if (view) return;
    if (!mat.clientWidth || !mat.clientHeight) {
      if (!waiting) {
        waiting=new ResizeObserver(startBoard);
        waiting.observe(mat);
      }
      return;
    }
    waiting?.disconnect();
    waiting=null;
    view=JXG.RobotField.createBoard(mat,{
      setup:clone(setup),cm:choice('cm'),editable:'all',
      onSelect(index) {
        selected=index;
        inspect();
      },
      onMove(index,x,y) {
        if (selected!==index) {
          selected=index;
          inspect();
        }
        Object.assign(target(),{x,y});
        update();
      }
    });
    draw();
    setZoom();
  }

  function draw() {
    view?.setSetup(clone(setup),selected);
    if (frame) position();
    else feedback();
  }
  function feedback() {
    notice.textContent=overlap(setup)?blocked():frame?.contact?
      simText('Contact','Kontakt','Контакт','Kontakt'):'';
  }
  function position() {
    const trail=[];
    if (view && frame) {
      for (let i=0;i<=at;i++) {
        const p=frames[i][1];
        if (!i || i===at || Math.hypot(p.x-trail.at(-1)[0],p.y-trail.at(-1)[1])>3) trail.push([p.x,p.y]);
      }
    }
    view?.show(frame??null,trail);
    feedback();
  }
  function render(result,time) {
    if (!mat) return;
    const previous=frame;
    frames=result?.field;
    frame=null;
    if (frames?.length) {
      let low=0, high=frames.length;
      while (low+1<high) {
        const mid=(low+high)>>1;
        if (frames[mid][0]<=time) low=mid;
        else high=mid;
      }
      at=low;
      frame=frames[at][1];
    }
    if (frame!==previous) position();
  }

  function extent(obj) {
    return obj===setup?[radius(setup),radius(setup)]:[obj.w/2,obj.h/2];
  }
  function update(silent=false) {
    const obj=target(), [rx,ry]=extent(obj);
    obj.x=clamp(obj.x,rx,width-rx);
    obj.y=clamp(obj.y,ry,height-ry);
    const r=radius(setup);
    setup.x=clamp(setup.x,r,width-r);
    setup.y=clamp(setup.y,r,height-r);
    setup.rangeOffset=Math.min(setup.rangeOffset,r);
    frame=frames=null;
    if (!host) return;
    const range=host.querySelector('[data-value=rangeOffset]');
    if (range) Object.assign(range,{max:r,value:setup.rangeOffset});
    draw();
    if (!silent) changed();
    const [x,y]=properties.querySelectorAll('input');
    Object.assign(x,{value:obj.x/10,min:rx/10,max:(width-rx)/10});
    Object.assign(y,{value:obj.y/10,min:ry/10,max:(height-ry)/10});
    for (const b of host.querySelectorAll('.sf-add')) b.disabled=setup.items.length>=24;
  }

  const labels=()=>({
    track:simText('Straight track','Rett bane','Прямая','Gerade Strecke'),
    line:simText('Follow the line','Følg linjen','По линии','Linie folgen'),
    turn:simText('Obstacle course','Hinderløype','Лабиринт','Hindernisse'),
    wall:simText('Wall','Vegg','Стена','Wand'), strip:simText('Strip','Stripe','Полоса','Streifen'),
    robot:simText('Robot','Robot','Робот','Roboter')
  });

  function inspect() {
    const name=labels(), obj=target(), [rx,ry]=extent(obj), cm=choice('cm');
    const list=[[-1,name.robot],...setup.items.map(({type},i)=>[i,name[type]+' '+(i+1)])];
    const picker=menu(simText('Move','Flytt','Переместить','Verschieben'),list,selected,value=>{
      selected=+value;
      inspect();
      draw();
      properties.querySelector('.sf-picker').focus({preventScroll:true});
    });
    picker.className='sf-picker';
    const start=simText('Start','Start','Старт','Start');
    properties.replaceChildren(obj===setup?el('label','',start,picker):picker,input('X · '+cm,obj,'x',rx,width-rx,10),
      input('Y · '+cm,obj,'y',ry,height-ry,10));
    if (obj===setup) {
      const rotate=angle=>{
        setup.heading=(setup.heading+angle+540)%360-180;
        properties.querySelector('[data-value=heading]').value=setup.heading;
        update();
      };
      properties.append(input(simText('Heading','Retning','Курс','Richtung')+' °',obj,'heading',-360,360),
        button('↶',()=>rotate(-15),'-15°'),button('↷',()=>rotate(15),'+15°'));
    } else {
      properties.append(input('↔ '+cm,obj,'w',10,width,10),input('↕ '+cm,obj,'h',10,height,10),
        button('⤾',()=>{
          [obj.w,obj.h]=[obj.h,Math.min(height,obj.w)];
          properties.querySelector('[data-value=w]').value=obj.w/10;
          properties.querySelector('[data-value=h]').value=obj.h/10;
          update();
        },simText('Rotate','Drei','Повернуть','Drehen')),
        button('×',()=>{ setup.items.splice(selected,1); selected=-1; inspect(); update(); },
          simText('Remove','Fjern','Удалить','Entfernen')));
      if (obj.type==='strip') {
        const level=input(simText('Reflection %','Refleksjon %','Отражение %','Reflexion %'),
          obj,'reflection',0,100,1,0,()=>JXG.RobotField.reflection[obj.color]);
        const reflect=level.querySelector('input');
        const swatches=row();
        swatches.classList.add('sf-colors');
        for (let i=1;i<=7;i++) {
          const b=button(obj.color===i?'✓':'',()=>{
            obj.color=i;
            delete obj.reflection;
            reflect.value=JXG.RobotField.reflection[i];
            for (const sibling of swatches.children) {
              sibling.setAttribute('aria-pressed',String(sibling===b));
              sibling.textContent=sibling===b?'✓':'';
            }
            update();
          },choice(colors[i]));
          b.style.backgroundColor=paint[i];
          b.style.color=i===4||i===6?'#162745':'white';
          b.setAttribute('aria-pressed',String(obj.color===i));
          swatches.append(b);
        }
        properties.append(level,swatches);
      }
    }
  }

  function add(type) {
    if (setup.items.length>=24) return;
    const obj=type==='wall'?wall(1180,360,100,240):strip(1180,360,50,320,5);
    // Prefer free space, even on a mat with long horizontal strips.
    search: for (const y of [360,180,540]) {
      for (let x=1280;x>=100;x-=120) {
        if (Math.abs(setup.x-x)<radius(setup)+obj.w/2 && Math.abs(setup.y-y)<radius(setup)+obj.h/2 ||
            setup.items.some(i=>Math.abs(i.x-x)<(i.w+obj.w)/2 && Math.abs(i.y-y)<(i.h+obj.h)/2)) continue;
        obj.x=x;
        obj.y=y;
        break search;
      }
    }
    setup.items.push(obj);
    selected=setup.items.length-1;
    inspect();
    update();
  }

  function controls() {
    const names=labels();
    const layoutsMenu=menu(simText('Start on','Start på','Трасса','Strecke'),
      Object.keys(layouts).map(k=>[k,names[k]]),setup.layout,key=>{
        Object.assign(setup,clone(layouts[key]),{layout:key});
        selected=-1;
        inspect();
        update();
      });
    const scale=step=>{
      zoom=clamp(zoom+step,1,3);
      setZoom();
    };
    const back=button('↺',()=>{ selected=-1; inspect(); update(); },
      simText('Back to start','Til start','К старту','Zum Start'));
    const zoomTools=row(button('−',()=>scale(-.5),simText('Zoom out','Forminsk','Уменьшить','Verkleinern')),
      button('+',()=>scale(.5),simText('Zoom in','Forstørr','Увеличить','Vergrößern')));
    zoomTools.classList.add('sf-zoom');
    const addButtons=['wall','strip'].map(kind=>{
      const b=button('+ '+names[kind],()=>add(kind));
      b.className='sf-add sf-'+kind;
      b.disabled=setup.items.length>=24;
      return b;
    });
    return row(layoutsMenu,robotMenu(),...addButtons,back,zoomTools);
  }
  function setZoom() {
    mat.style.width=zoom*100+'%';
    view?.resize();
    const viewport=mat.parentNode;
    const obj=selected<0&&frame?frame:target();
    viewport.scrollLeft=mat.clientWidth*obj.x/width-viewport.clientWidth/2;
    viewport.scrollTop=mat.clientHeight*obj.y/height-viewport.clientHeight/2;
    const [minus,plus]=host.querySelectorAll('.sf-zoom button');
    minus.disabled=zoom===1;
    plus.disabled=zoom===3;
  }

  function robotMenu() {
    const names=models().map(p=>[p.id,p.names[Object.keys(Languages.names).indexOf(language)]]);
    const option=simText('Default robot','Standardrobot','Обычный робот','Standardroboter');
    const model=menu(t('wireModel'),[['',option],['bare',bareName()],...names],setup.model,id=>setProfile(id));
    model.className='sf-model';
    return model;
  }

  function sensorPorts(change) {
    const choices=devices.map((d,i)=>[d,t(['wireEmpty','devTouch','devGyro','devColor','devSonar','devIR'][i])]);
    return el('div','sf-dims sf-plugs',...setup.sensors.map((d,i)=>el('label','',String(i+1),
      menu(t('port')+' '+(i+1),choices,d,value=>{
        if ((setup.sensors[i]==='color')!==(value==='color')) {
          // Preserve the remaining physical lens when unplugging one sensor.
          const preset=models().find(p=>p.id===setup.model)?.simulation;
          if (setup.colorOrder?.length===2 && setup.sensors[i]==='color') {
            const direction=setup.colorOrder.indexOf(i+1)===0 ? 1 : -1;
            setup.sideOffset=clamp(setup.sideOffset+direction*(setup.colorSpacing??64)/2,-100,100);
          }
          delete setup.colorOrder;
          delete setup.colorSpacing;
          if (preset?.colorOrder && setup.sensors.every((d,j)=>
              ((j===i?value:d)==='color')===preset.colorOrder.includes(j+1))) {
            setup.colorOrder=[...preset.colorOrder];
            setup.sideOffset=preset.sideOffset;
            setup.colorSpacing=preset.colorSpacing??64;
          }
          const side=host?.querySelector('[data-value=sideOffset]');
          if (side) side.value=setup.sideOffset;
        }
        setup.sensors[i]=value;
        change();
      }))));
  }

  // Shared with the simulator's other modes. Changes made in those views
  // must also be reflected when the field tab becomes visible again.
  function attachments() {
    const box=el('div','sf sf-attachments');
    const change=()=>{
      if (host && !host.contains(box)) hardware(host.querySelector('.sf-hardware'));
      update();
    };
    const motors=el('fieldset','sf-motors',el('legend','',simText('Motors','Motorer','Моторы','Motoren')));
    for (const port of 'ABCD') {
      const input=el('input');
      Object.assign(input,{type:'checkbox',value:port,checked:setup.motors?.includes(port) || false});
      input.onchange=()=>{
        setup.motors=[...motors.querySelectorAll(':checked')].map(m=>m.value);
        change();
      };
      motors.append(el('label','',input,port));
    }
    box.append(motors,sensorPorts(change));
    return box;
  }

  function hardware(details) {
    if (setup.model==='bare') {
      details.replaceChildren(el('summary','',simText('Motors and sensors','Motorer og sensorer',
        'Моторы и датчики','Motoren und Sensoren')),
        el('small','',simText('No wheels. Choose which ports to use.',
          'Ingen hjul. Velg hvilke porter du vil bruke.',
          'Без колёс. Выберите порты для подключения.',
          'Keine Räder. Wähle die Anschlüsse aus.')),attachments());
      return;
    }
    const mount=simText('Wheel ports','Hjulporter','Порты колёс','Radanschlüsse');
    const program=simText('As programmed','Som programmert','Как в программе','Wie im Programm');
    const ports=[['',program]];
    for (const left of 'ABCD') for (const right of 'ABCD') {
      if (left!==right) ports.push([left+right,'← '+left+'  '+right+' →']);
    }
    const sign=menu(simText('Front','Foran','Перед','Vorn'),[[1,t('normalFront')],[-1,choice('turned')]],
      setup.sign,value=>{ setup.sign=Number(value); update(); });
    sign.disabled=!setup.ports;
    const pair=menu(mount,ports,setup.ports,value=>{
      setup.ports=value;
      sign.disabled=!value;
      update();
    });
    const mm=' · '+choice('mm');
    const size=input(simText('Wheel diameter','Hjuldiameter','Диаметр колёс','Raddurchmesser')+mm,
      setup,'diameter',20,120,1,2);
    const spacing=input(simText('Wheel spacing','Hjulavstand','Колея','Spurweite')+mm,setup,'spacing',60,250);
    const ratio=input(simText('Wheel turns per motor turn','Hjulrunder per motorrunde',
      'Оборотов колеса на оборот мотора','Radumdrehungen pro Motorumdrehung'),setup,'driveRatio',.05,10,1,4);
    const range=input(simText('Range sensor →','Avstandssensor →','Дальномер →','Abstandssensor →')+mm,
      setup,'rangeOffset',0,radius(setup));
    const ahead=input(t('color')+' →'+mm,setup,'colorOffset',-150,150);
    const side=input(t('color')+' ↓'+mm,setup,'sideOffset',-100,100);
    details.replaceChildren(el('summary','',simText('Wheels and sensors','Hjul og sensorer',
      'Колёса и датчики','Räder und Sensoren')),
      row(pair,sign),el('div','sf-dims',size,spacing,ratio),
      sensorPorts(update),el('div','sf-dims',range,ahead,side),
      el('small','',simText('Offsets from the axle, forward → and right ↓. Approximate model sizes.',
        'Fra akselen, frem → og til høyre ↓. Omtrentlige mål.',
        'От оси вперёд → и вправо ↓. Размеры модели приблизительные.',
        'Abstand von der Achse nach vorn → und rechts ↓. Ungefähre Abmessungen.')));
  }

  // Only the course and virtual robot can cross the file boundary.
  // The current program, physical port map and recordings stay in the editor.
  function transfer() {
    const limit=64*1024;
    const title=simText('Share fields and robots · JSON','Del baner og roboter · JSON',
      'Обмен полями и роботами · JSON','Felder und Roboter teilen · JSON');
    const previous=host.querySelector('.sf-transfer');
    const fold=el('details','sf-transfer',el('summary','',title));
    fold.open=!!previous?.open;
    const file=el('input');
    file.type='file';
    file.accept='.json,application/json';
    file.hidden=true;
    const state=el('output');
    state.setAttribute('role','status');
    const report=(message,error=false)=>{
      state.classList.toggle('sf-error',error);
      state.textContent=message;
    };
    const bad=()=>report(simText('Choose a valid field or robot JSON file.',
      'Velg en gyldig JSON-fil for en bane eller robot.',
      'Выберите корректный JSON-файл поля или робота.',
      'Wähle eine gültige JSON-Datei für ein Feld oder einen Roboter.'),true);
    const scope=menu(simText('Save','Lagre','Сохранить','Speichern'),[
      ['field',simText('Field only','Bare banen','Только поле','Nur Feld')],
      ['robot',simText('Robot only','Bare roboten','Только робот','Nur Roboter')],
      ['setup',simText('Full setup','Hele oppsettet','Полная настройка','Kompletter Aufbau')]
    ],previous?.querySelector('select').value||'field',()=>report(''));
    const hint=el('small','',simText(
      'The start belongs to the field. A full setup includes both the field and the robot.',
      'Startpunktet hører til banen. Et helt oppsett inneholder både banen og roboten.',
      'Стартовая позиция относится к полю. Полная настройка включает и поле, и робота.',
      'Der Start gehört zum Feld. Der komplette Aufbau enthält Feld und Roboter.'));
    function apply(text) {
      if (text.length>limit) return bad();
      let data;
      try {
        data=JSON.parse(text.replace(/^\uFEFF/,''));
        load(JXG.RobotField.decode(data,clone(setup)));
      } catch (error) {
        if (error.message===blocked()) report(blocked(),true);
        else bad();
        return;
      }
      changed();
      const fresh=host.querySelector('.sf-transfer');
      fresh.querySelector('output').textContent=data.format==='robot-profile'?
        simText('Robot opened','Roboten er åpnet','Робот открыт','Roboter geöffnet'):
        simText('Field opened','Banen er åpnet','Поле открыто','Feld geöffnet');
      fresh.querySelector('summary').focus({preventScroll:true});
    }
    file.onchange=async()=>{
      const chosen=file.files[0];
      file.value='';
      if (!chosen) return;
      if (chosen.size>limit) return bad();
      try {
        const text=await chosen.text();
        if (host.contains(file)) apply(text);
      } catch { bad(); }
    };
    function encode() {
      try {
        const data=scope.value==='robot'?JXG.RobotField.encodeRobot(config()):
          JXG.RobotField.encode(config(),scope.value==='field');
        return JSON.stringify(data,null,2);
      }
      catch (error) { report(error.message===blocked()?blocked():invalid(),true); }
    }
    const open=button(simText('Open JSON','Åpne JSON','Открыть JSON','JSON öffnen'),()=>file.click());
    const save=button(simText('Save JSON','Lagre JSON','Сохранить JSON','JSON speichern'),()=>{
      const text=encode();
      if (!text) return;
      const link=el('a');
      link.download='brick-'+scope.value+'.json';
      link.href=URL.createObjectURL(new Blob([text],{type:'application/json'}));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      report(link.download);
    });
    // The installed apps have no JSON save dialog. Keep a local text transfer
    // available there and in browsers where clipboard access is disabled.
    const native=!!(window.mobile||window.studioCore||window.pywebview?.api&&!window.browserStudio);
    const text=el('textarea');
    Object.assign(text,{rows:4,spellcheck:false,maxLength:limit,ariaLabel:title});
    const copy=button(simText('Copy JSON','Kopier JSON','Копировать JSON','JSON kopieren'),async()=>{
      const data=encode();
      if (!data) return;
      text.value=data;
      try {
        await navigator.clipboard.writeText(data);
        report(t('wireCopied'));
      } catch {
        text.focus();
        text.select();
        report(t('wireSelect'));
      }
    });
    const use=button(simText('Use pasted JSON','Bruk innlimt JSON','Загрузить из текста','Eingefügtes JSON verwenden'),
      ()=>apply(text.value));
    const manual=el('details','sf-text',el('summary','',simText('Copy or paste','Kopier eller lim inn',
      'Копировать или вставить','Kopieren oder einfügen')),text,row(copy,use));
    manual.open=native;
    fold.append(row(scope,...(native?[]:[save]),file,open),hint,manual,state);
    return fold;
  }

  function build() {
    if (!host) return;
    waiting?.disconnect();
    view?.destroy();
    waiting=view=null;
    const hint=simText('Drag the robot, walls and strips. Distances are estimates.',
      'Dra roboten, veggene og stripene. Avstandene er omtrentlige.',
      'Перемещайте робота, стены и полосы. Расстояния приблизительные.',
      'Ziehe den Roboter, Wände und Streifen. Abstände sind Schätzwerte.');
    const details=el('details','sf-hardware');
    details.open=!!host.querySelector('.sf-hardware[open]');
    hardware(details);
    mat=el('div','sf-mat');
    mat.tabIndex=0;
    mat.setAttribute('aria-label',hint);
    properties=row();
    properties.classList.add('sf-props');
    notice=el('b','sf-notice');
    notice.setAttribute('role','status');
    host.replaceChildren(controls(),el('div','sf-view',mat),notice,properties,el('small','',hint),details,transfer());
    inspect();
    startBoard();
  }

  function mount(container,onChange) {
    host=container;
    changed=onChange;
    host.classList.add('sf');
    build();
  }
  return {mount,config,load,render,choose,localize:build,get sizes() { return sizes(); },
    signFor,profile,setProfile,attachments};
})();
