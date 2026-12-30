'use strict';
// A mat is independent of the program and any physical port assignments.
// All positions are in mm, including those returned by the virtual EV3.
const SimField = (() => {
  const width=1400, height=720;
  const colors=['','black','blue','green','yellow','red','white','brown'];
  const paint=['','#202a38','#3170d9','#25945c','#ffce26','#e54536','#fff','#8a5530'];
  const devices=['','touch','gyro','color','ultrasonic','infrared'];
  const strip=(x,y,w,h,color=1)=>({type:'strip',x,y,w,h,color});
  const wall=(x,y,w,h)=>({type:'wall',x,y,w,h});
  const layouts={
    track:{x:220,y:360,heading:0,items:[wall(925,360,50,420),strip(570,360,50,420)]},
    line:{x:220,y:353,heading:0,items:[strip(700,385,1200,50),wall(1260,360,40,320)]},
    turn:{x:190,y:550,heading:0,items:[wall(765,530,70,380),wall(420,125,60,250),
      strip(1110,240,400,50,5),strip(420,510,60,300,2)]}
  };
  const clone=data=>JSON.parse(JSON.stringify(data));
  const standard=()=>({model:'',ports:'',sign:1,diameter:56,spacing:120,
    sensors:['touch','gyro','color','ultrasonic'],rangeOffset:80,colorOffset:60,sideOffset:0});
  // Tyre centre spacing in the guide LDraw files for Discovery, Endeavour
  // and Simple SuGO Standard (0.4 mm per unit). Other sizes are adjustable
  // starting estimates. A tracked base is represented by equivalent wheels.
  const sizes={discovery:[56,118],endeavour:[56,102],'driving-base':[56,120],
    'simple-sugo-standard':[56,144],'simple-sugo':[56,144],bobb3e:[40,136]};
  // BOBB3E's profile lists the drive pair. The forks define the front in STUDIO.md.
  const signFor=model=>(model.front ?? (model.id==='bobb3e'?'minus':'plus'))==='minus'?-1:1;
  const radius=c=>Math.max(80,c.spacing/2+8);
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const overlap=c=>c.items.some(item=>item.type==='wall' &&
    Math.hypot(Math.max(0,Math.abs(item.x-c.x)-item.w/2),
      Math.max(0,Math.abs(item.y-c.y)-item.h/2))<radius(c));
  const invalid=()=>simText('Check the field.','Sjekk banen.','Проверьте поле.','Prüfe das Feld.');
  const blocked=()=>simText('Move the robot off the wall.','Flytt roboten bort fra veggen.',
    'Отодвиньте робота от стены.','Bewege den Roboter von der Wand weg.');
  const preset=name=>({...standard(),...clone(layouts[name]),layout:name});
  let setup=preset('track'), selected=-1, zoom=1, host, changed, svg, properties, notice;
  let frame, frames, at=0, drag=null;
  const target=()=>setup.items[selected]||setup;

  function check(c) {
    const bounds=(v,min,max)=>Number.isFinite(v) && v>=min && v<=max;
    if (!c || typeof c.layout!=='string' || !Object.hasOwn(layouts,c.layout) ||
        typeof c.model!=='string' || c.model && !Object.hasOwn(sizes,c.model) ||
        typeof c.ports!=='string' || c.ports && (!/^[A-D]{2}$/.test(c.ports) || c.ports[0]===c.ports[1]) ||
        ![-1,1].includes(c.sign) || !bounds(c.spacing,60,250) || !bounds(c.diameter,20,120) ||
        !bounds(c.x,radius(c),width-radius(c)) || !bounds(c.y,radius(c),height-radius(c)) ||
        !bounds(c.heading,-360,360) || !bounds(c.rangeOffset,0,radius(c)) ||
        !bounds(c.colorOffset,-150,150) || !bounds(c.sideOffset,-100,100) ||
        !Array.isArray(c.sensors) || c.sensors.length!==4 || !c.sensors.every(d=>devices.includes(d)) ||
        !Array.isArray(c.items) || c.items.length>24 || !c.items.every(i=>i &&
          (i.type==='wall' || (i.type==='strip' && Number.isInteger(i.color) && bounds(i.color,1,7))) &&
          bounds(i.w,10,width) && bounds(i.h,10,height) && bounds(i.x,i.w/2,width-i.w/2) &&
          bounds(i.y,i.h/2,height-i.h/2))) throw Error(invalid());
    if (overlap(c)) throw Error(blocked());
  }
  function config() {
    check(setup);
    return clone(setup);
  }
  function load(data) {
    check(data);
    setup=clone(data);
    selected=-1;
    zoom=1;
    frame=frames=null;
    build();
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
  function input(label,obj,key,min,max,scale=1) {
    const box=el('input');
    Object.assign(box,{type:'number',inputMode:'decimal',value:obj[key]/scale,
      min:min/scale,max:max/scale,step:scale===10 ? .1 : 1,ariaLabel:label});
    box.dataset.value=key;
    box.onchange=()=>{
      if (Number.isFinite(box.valueAsNumber)) {
        obj[key]=clamp(Math.round(box.valueAsNumber*scale*10)/10,Number(box.min)*scale,Number(box.max)*scale);
        update();
      }
      box.value=obj[key]/scale;
    };
    return el('label','',label,box);
  }

  // Preview the ruler before a run. During replay the length always comes
  // from the same sensor sample that the program received on the worker.
  function ruler() {
    if (!setup.sensors.some(kind=>kind==='ultrasonic'||kind==='infrared')) return null;
    const theta=setup.heading*Math.PI/180, dx=Math.cos(theta), dy=Math.sin(theta);
    const x=setup.x+setup.rangeOffset*dx, y=setup.y+setup.rangeOffset*dy;
    let hit=Infinity;
    function edge(start,other,direction,slope,side,low,high) {
      if (Math.abs(direction)<1e-12) return;
      const d=(side-start)/direction, cross=other+d*slope;
      if (d>=0 && cross>=low && cross<=high) hit=Math.min(hit,d);
    }
    function bounds(cx,cy,w,h) {
      for (const sign of [-1,1]) {
        edge(x,y,dx,dy,cx+sign*w/2,cy-h/2,cy+h/2);
        edge(y,x,dy,dx,cy+sign*h/2,cx-w/2,cx+w/2);
      }
    }
    bounds(width/2,height/2,width,height);
    for (const item of setup.items) if (item.type==='wall') bounds(item.x,item.y,item.w,item.h);
    return Math.round(hit);
  }

  function robot() {
    const {diameter,spacing,rangeOffset,colorOffset,sideOffset,sensors}=setup;
    const tyre=setup.model==='bobb3e'?126:Math.max(52,diameter);
    const wheels=[-1,1].map(side=>`<g transform="translate(0 ${side*spacing/2})">
      <rect x="${-tyre/2}" y="-13" width="${tyre}" height="26" rx="8" fill="url(#sfTyre)" stroke="#111827" stroke-width="4"/>
    </g>`).join('');
    const count=sensors.filter(s=>s==='color').length;
    const spots=Array.from({length:count},(_,i)=>`<g transform="translate(${colorOffset} ${sideOffset+(i-(count-1)/2)*64})">
      <circle r="10" fill="#fa4242" stroke="#fff" stroke-width="4"/><circle r="3" fill="#fff"/>
    </g>`).join('');
    const nose=sensors.includes('touch')?
      `<path d="M${radius(setup)-5} -26v52" stroke="#e03136" stroke-width="10" stroke-linecap="round"/>`:'';
    const range=sensors.some(s=>s==='ultrasonic'||s==='infrared')?
      `<g transform="translate(${rangeOffset} 0)"><rect x="-26" y="-26" width="25" height="52" rx="6"
       fill="#dfe7f2" stroke="#4c5f78" stroke-width="4"/><path d="M-4 -18v10 M-4 8v10"
       stroke="#233246" stroke-width="10" stroke-linecap="round"/></g>`:'';
    return `<g class="sf-robot" data-object="-1">
      <circle class="sf-halo" r="${radius(setup)}" fill="transparent" stroke-width="5"/>
      <rect x="-33" y="${-spacing/2}" width="66" height="${spacing}" fill="#9baec5" rx="10"/>
      ${wheels}
      <rect x="-66" y="-41" width="122" height="82" rx="16" fill="#dae1e8" stroke="#42536b" stroke-width="5"/>
      <rect x="-58" y="-34" width="106" height="68" rx="10" fill="#fff"/>
      <rect x="-52" y="-28" width="54" height="55" rx="7" fill="#26364b"/>
      <rect x="-46" y="-20" width="40" height="40" rx="2" fill="#c3d7af"/>
      <path d="M-32 -12l13 12-13 12" fill="none" stroke="#173c45" stroke-linecap="round" stroke-width="6"/>
      <path d="M10 0h32 M26 -16v32" stroke="#a2afbe" stroke-width="13" stroke-linecap="round"/>
      <circle cx="26" r="7" fill="#0c996b" stroke="white" stroke-width="2"/>
      ${nose}${range}${spots}
    </g>`;
  }

  function itemShape(item,i) {
    const {x,y,w,h,type,color}=item, solid=type==='wall';
    const edge=solid?'#a63626':color===6?'#b4c4d7':paint[color];
    const tile=Math.min(50,w,h);
    const studs=solid?`<rect transform="translate(${w%tile/2} ${h%tile/2}) scale(${tile/50})"
      width="${Math.floor(w/tile)*50}" height="${Math.floor(h/tile)*50}" fill="url(#sfStuds)"/>`:'';
    return `<g data-object="${i}" transform="translate(${x-w/2} ${y-h/2})">
      <rect width="${w}" height="${h}" rx="${solid?6:1}" stroke-width="3" stroke="${edge}"
        fill="${solid?'#e86146':paint[color]}"/>${studs}
      <rect x="-9" y="-9" width="${w+18}" height="${h+18}" rx="10" fill="transparent"
        stroke="${selected===i?'#5742c6':'none'}" stroke-width="5" stroke-dasharray="12 7"/>
    </g>`;
  }

  function draw() {
    if (!svg) return;
    // Only checked numeric dimensions and palette colours enter the illustration.
    const objects=setup.items.map((item,i)=>({item,i})).sort((a,b)=>
      Number(a.item.type==='wall')-Number(b.item.type==='wall'));
    svg.innerHTML=`<defs>
      <pattern id="sfGrid" width="100" height="100" patternUnits="userSpaceOnUse">
        <path d="M100 0H0V100" fill="none" stroke="#d5dee8" stroke-width="3"/>
        <circle cx="50" cy="50" r="2.5" fill="#d1daea"/>
      </pattern>
      <pattern id="sfStuds" width="50" height="50" patternUnits="userSpaceOnUse">
        <circle cx="25" cy="28" r="15" fill="#ba422d"/>
        <circle cx="25" cy="24" r="15" fill="#ff8463" stroke="#d44930" stroke-width="2"/>
      </pattern>
      <pattern id="sfTyre" width="10" height="10" patternUnits="userSpaceOnUse">
        <rect width="10" height="10" fill="#283343"/>
        <path d="M3 0v10" stroke="#546176" stroke-width="4"/>
      </pattern>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#sfGrid)"/>
    <path d="M40 664v22 M40 675h100 M140 664v22" stroke="#546480" stroke-width="5"/>
    <text x="158" y="687" font-size="34" font-weight="600" fill="#546480">10 ${choice('cm')}</text>
    ${objects.map(({item,i})=>itemShape(item,i)).join('')}
    <g class="sf-sight">
      <path stroke="#007b85" stroke-width="7" stroke-dasharray="14 11"/>
      <circle r="9" fill="#007b85" stroke="white" stroke-width="4"/>
      <g><rect x="-88" y="-33" width="176" height="66" rx="25" fill="#006972"/>
      <text fill="white" y="13" font-size="39" text-anchor="middle" font-weight="700"></text></g>
    </g>
    <g class="sf-trail" fill="none" stroke="white" stroke-width="15" stroke-linejoin="round">
      <polyline id="sfTrail"/>
      <use href="#sfTrail" stroke="#5742c6" stroke-width="9"/>
    </g>
    ${robot()}`;
    position();
  }

  function position() {
    const {x,y,heading,contact}=frame||setup;
    const body=svg.querySelector('.sf-robot');
    body.setAttribute('transform',`translate(${x} ${y}) rotate(${heading})`);
    body.querySelector('circle').setAttribute('stroke',contact||overlap(setup)?'#ec4326':
      selected===-1&&!frame?'#5742c6':'none');
    const trail=svg.querySelector('#sfTrail');
    if (frame) {
      const points=[];
      for (let i=0;i<=at;i++) {
        const p=frames[i][1];
        if (!i || i===at || Math.hypot(p.x-points.at(-1)[0],p.y-points.at(-1)[1])>3) points.push([p.x,p.y]);
      }
      trail.setAttribute('points',points.join(' '));
    } else trail.removeAttribute('points');
    const range=frame?frame.range:ruler(), sight=svg.querySelector('.sf-sight');
    sight.style.display=range==null?'none':'';
    if (range!=null) {
      const offset=setup.rangeOffset;
      const theta=heading*Math.PI/180, dx=Math.cos(theta), dy=Math.sin(theta);
      const end=offset+range, mid=offset+range/2;
      sight.querySelector('path').setAttribute('d',`M${x+offset*dx} ${y+offset*dy}l${dx*range} ${dy*range}`);
      sight.querySelector('circle').setAttribute('cx',x+end*dx);
      sight.querySelector('circle').setAttribute('cy',y+end*dy);
      // Keep the reading beside the ray even when it points up the mat.
      const label=(side,shift=0)=>[clamp(x+(mid+shift)*dx-side*dy,94,width-94),
        clamp(y+(mid+shift)*dy+side*dx,40,height-40)];
      const places=[label(-160),label(160),label(-160,-170),label(160,-170),label(-160,170),label(160,170)];
      const clear=([a,b])=>Math.hypot(a-x,b-y)>radius(setup)+70 &&
        !setup.items.some(o=>Math.abs(o.x-a)<o.w/2+92 && Math.abs(o.y-b)<o.h/2+38);
      const [labelX,labelY]=places.find(clear)||places[0];
      sight.querySelector('g').setAttribute('transform',`translate(${labelX} ${labelY})`);
      const port=setup.sensors.indexOf('infrared')+1;
      const ir=frame?frame.sensors['proximity'+port]:Math.min(100,Math.round(range/7));
      sight.querySelector('text').textContent=setup.sensors.includes('ultrasonic')?
        range/10+' '+choice('cm'):'IR '+ir;
    }
    notice.textContent=overlap(setup)?blocked():contact?
      simText('Contact','Kontakt','Контакт','Kontakt'):'';
  }
  function render(result,time) {
    if (!svg) return;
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
    position();
  }

  function extent(obj) {
    return obj===setup?[radius(setup),radius(setup)]:[obj.w/2,obj.h/2];
  }
  function update() {
    const obj=target(), [rx,ry]=extent(obj);
    obj.x=clamp(obj.x,rx,width-rx);
    obj.y=clamp(obj.y,ry,height-ry);
    const r=radius(setup);
    setup.x=clamp(setup.x,r,width-r);
    setup.y=clamp(setup.y,r,height-r);
    setup.rangeOffset=Math.min(setup.rangeOffset,r);
    Object.assign(host.querySelector('[data-value=rangeOffset]'),{max:r,value:setup.rangeOffset});
    frame=frames=null;
    draw();
    changed();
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
        const swatches=row();
        swatches.classList.add('sf-colors');
        for (let i=1;i<=7;i++) {
          const b=button(obj.color===i?'✓':'',()=>{
            obj.color=i;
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
        properties.append(swatches);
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
    return row(layoutsMenu,...addButtons,back,zoomTools);
  }
  function setZoom() {
    svg.style.width=zoom*100+'%';
    const viewport=svg.parentNode;
    const obj=selected<0&&frame?frame:target();
    viewport.scrollLeft=svg.clientWidth*obj.x/width-viewport.clientWidth/2;
    viewport.scrollTop=svg.clientHeight*obj.y/height-viewport.clientHeight/2;
    const [minus,plus]=host.querySelectorAll('.sf-zoom button');
    minus.disabled=zoom===1;
    plus.disabled=zoom===3;
  }

  function interactions() {
    const point=e=>new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    // Chromium can start scrolling even on an SVG group with touch-action:none.
    // Allow panning the mat and page everywhere outside the movable objects.
    svg.addEventListener('touchstart',e=>{
      if (e.cancelable&&e.target.closest('[data-object]')) e.preventDefault();
    },{passive:false});
    svg.onpointerdown=e=>{
      const hit=e.target.closest('[data-object]');
      if (!hit || drag || e.button!==0) return;
      selected=Number(hit.dataset.object);
      const start=point(e), obj=selected<0&&frame?frame:target();
      drag={id:e.pointerId,x:start.x-obj.x,y:start.y-obj.y};
      svg.setPointerCapture(e.pointerId);
      if (e.pointerType!=='touch') draw();
      inspect();
    };
    svg.onpointermove=e=>{
      if (e.pointerId!==drag?.id) return;
      const obj=target(), p=point(e);
      obj.x=Math.round((p.x-drag.x)/5)*5;
      obj.y=Math.round((p.y-drag.y)/5)*5;
      update();
    };
    svg.onlostpointercapture=svg.onpointerup=svg.onpointercancel=e=>{
      if (drag?.id===e.pointerId) {
        drag=null;
        if (e.pointerType==='touch') draw();
      }
    };
    svg.onkeydown=e=>{
      const direction={ArrowUp:[0,-1],ArrowLeft:[-1,0],ArrowDown:[0,1],ArrowRight:[1,0]}[e.key];
      if (!direction) return;
      e.preventDefault();
      e.stopPropagation();
      const obj=target(), step=e.shiftKey?1:10;
      obj.x+=direction[0]*step;
      obj.y+=direction[1]*step;
      update();
    };
  }

  function hardware(details) {
    const modelNames=Object.keys(sizes).map(id=>PortProfiles.find(p=>p.id===id)).filter(p=>p?.drive);
    const names=modelNames.map(p=>[p.id,p.names[['en','nb','ru','de'].indexOf(language)]]);
    const mount=simText('Wheel ports','Hjulporter','Порты колёс','Radanschlüsse');
    const program=simText('As programmed','Som programmert','Как в программе','Wie im Programm');
    const selectModel=menu(t('wireModel'),[['',t('wireNoModel')],...names],setup.model,id=>{
      const model=modelNames.find(p=>p.id===id);
      const settings=standard();
      if (model) {
        settings.model=id;
        settings.ports=model.drive.join('');
        settings.sign=signFor(model);
        [settings.diameter,settings.spacing]=sizes[id];
        settings.sensors=['1','2','3','4'].map(port=>model.ports[port]||'');
      }
      Object.assign(setup,settings);
      hardware(details);
      details.querySelector('select').focus({preventScroll:true});
      update();
    });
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
      setup,'diameter',20,120);
    const spacing=input(simText('Wheel spacing','Hjulavstand','Колея','Spurweite')+mm,setup,'spacing',60,250);
    const devicesMenu=devices.map((d,i)=>[d,t(['wireEmpty','devTouch','devGyro','devColor','devSonar','devIR'][i])]);
    const plugs=setup.sensors.map((d,i)=>el('label','',String(i+1),
      menu(t('port')+' '+(i+1),devicesMenu,d,value=>{ setup.sensors[i]=value; update(); })));
    const range=input(simText('Range sensor →','Avstandssensor →','Дальномер →','Abstandssensor →')+mm,
      setup,'rangeOffset',0,radius(setup));
    const ahead=input(t('color')+' →'+mm,setup,'colorOffset',-150,150);
    const side=input(t('color')+' ↓'+mm,setup,'sideOffset',-100,100);
    details.replaceChildren(el('summary','',simText('Wheels and sensors','Hjul og sensorer',
      'Колёса и датчики','Räder und Sensoren')),
      row(selectModel,pair,sign),el('div','sf-dims',size,spacing),
      el('div','sf-dims sf-plugs',...plugs),el('div','sf-dims',range,ahead,side),
      el('small','',simText('Offsets from the axle, forward → and right ↓. Approximate model sizes.',
        'Fra akselen, frem → og til høyre ↓. Omtrentlige mål.',
        'От оси вперёд → и вправо ↓. Размеры модели приблизительные.',
        'Abstand von der Achse nach vorn → und rechts ↓. Ungefähre Abmessungen.')));
  }

  function build() {
    if (!host) return;
    drag=null;
    const hint=simText('Drag the robot, walls and strips. Distances are estimates.',
      'Dra roboten, veggene og stripene. Avstandene er omtrentlige.',
      'Перемещайте робота, стены и полосы. Расстояния приблизительные.',
      'Ziehe den Roboter, Wände und Streifen. Abstände sind Schätzwerte.');
    const details=el('details');
    details.open=!!host.querySelector('details[open]');
    hardware(details);
    svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
    svg.setAttribute('tabindex','0');
    svg.setAttribute('aria-label',hint);
    properties=row();
    properties.classList.add('sf-props');
    notice=el('b','sf-notice');
    notice.setAttribute('role','status');
    host.replaceChildren(controls(),el('div','sf-view',svg),notice,properties,el('small','',hint),details);
    interactions();
    inspect();
    draw();
    setZoom();
  }

  function mount(container,onChange) {
    host=container;
    changed=onChange;
    host.classList.add('sf');
    build();
  }
  return {mount,config,load,render,choose,localize:build,sizes,signFor};
})();
