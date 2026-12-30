'use strict';
// Shafts turn in motor coordinates. A minus front changes the direction of
// travel, never the encoder. Looking from outside, the two hubs face opposite ways.
const WheelStand=(()=>{
  const idle={ports:'BC',sign:1,positions:{},zeros:{},speeds:{}};
  let mount={model:'',ports:'',sign:1,diameter:56}, latest=idle, field;
  const config=()=>({...mount});
  function load(value) {
    if (!value || typeof value.ports!=='string' || value.ports &&
        (!/^[A-D]{2}$/.test(value.ports) || value.ports[0]===value.ports[1]) ||
        typeof value.model!=='string' || value.model && !Object.hasOwn(SimField.sizes,value.model) ||
        ![1,-1].includes(value.sign) || !Number.isFinite(value.diameter) ||
        value.diameter<20 || value.diameter>120) throw Error(t('problem'));
    mount={...value};
    build();
  }
  function build() {
    const hub=(id,x)=>`<g transform="translate(${x} 68)">
      <circle r="37" fill="#283244" stroke="#151f32" stroke-width="3"/>
      <g id="hub${id}">
        <circle r="34" fill="none" stroke="#556275" stroke-width="6" stroke-dasharray="4 5"/>
        <circle r="26" fill="#e6ebef" stroke="#8b9baa" stroke-width="3"/>
        ${Array.from({length:6},(_,i)=>`<circle transform="rotate(${i*60})" cy="-17" r="4.3" fill="#344154"/>`).join('')}
        <circle r="10" fill="#da4541"/><path d="M0 -6V6M-6 0H6" stroke="#671e25" stroke-width="4"/>
        <path d="M0 -36V-26" stroke="#ffcf38" stroke-width="5"/>
      </g>
      <path id="direction${id}" d="M-36 -30A47 47 0 0 1 36 -30L25 -32M36 -30L36 -41"
       fill="none" stroke="#08776e" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`;
    $('stand').innerHTML=`<div class="simRow"><h2></h2><select id="rig"></select></div>
      <svg viewBox="0 0 320 122" aria-hidden="true">
        <path d="M63 68H255" stroke="#788596" stroke-width="12"/>
        <rect x="111" y="12" width="98" height="104" rx="12" fill="#bbc6d4" stroke="#8594a9"/>
        <rect x="111" y="8" width="98" height="102" rx="12" fill="#e8edf3" stroke="#a7b4c7"/>
        <rect x="121" y="18" width="78" height="53" rx="4" fill="#22304a"/>
        <rect x="126" y="23" width="68" height="43" rx="2" fill="#cfddbe"/>
        <path id="roadArrow" transform="translate(140 24) scale(2)" stroke="#182939" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M148 91H172M160 79V103" stroke="#8191a3" stroke-width="10"/>
        <rect x="154" y="85" width="12" height="12" rx="2" fill="#234152" stroke="#4acaad" stroke-width="2"/>
        <path d="M149 11L160 2L171 11Z" fill="#5947bf"/>
        ${hub(0,51)}${hub(1,269)}
      </svg>
      <div id="wheelNumbers"><div></div><div></div></div>
      <div id="heading"></div>
      <div id="rigSettings" class="simRow">
        <button id="swapRig">⇄</button><button id="flipRig"></button>
        <label>Ø <input id="tyre" type="number" min="20" max="120"> mm</label>
      </div>`;
    $('stand').querySelector('h2').textContent=simText('Wheels','Hjul','Колёса','Räder');
    const rig=$('rig');
    rig.ariaLabel=simText('Wheel setup','Hjuloppsett','Установка колёс','Radanordnung');
    rig.add(new Option(t('program'),''));
    for (const id of Object.keys(SimField.sizes)) {
      const profile=PortProfiles.find(p=>p.id===id);
      if (profile?.drive) rig.add(new Option(profile.names[Object.keys(Languages.names).indexOf(language)],id));
    }
    rig.add(new Option(simText('Custom','Egne valg','Своя','Eigene'),'custom'));
    rig.value=mount.model || (mount.ports?'custom':'');
    const pair=()=>mount.ports || latest.ports;
    const sign=()=>mount.ports ? mount.sign : latest.sign;
    const adjust=(ports,front,diameter=mount.diameter,model='')=>{
      mount={model,ports,sign:front,diameter};
      rig.value=model || (ports?'custom':'');
      $('tyre').value=diameter;
      draw(latest);
    };
    rig.onchange=()=>{
      const profile=PortProfiles.find(p=>p.id===rig.value);
      if (profile) adjust(profile.drive.join(''),SimField.signFor(profile),SimField.sizes[rig.value][0],rig.value);
      else if (!rig.value) adjust('',1);
      else adjust(pair(),sign());
    };
    $('swapRig').title=$('swapRig').ariaLabel=simText('Swap left and right','Bytt venstre og høyre','Поменять стороны','Links und rechts tauschen');
    $('swapRig').onclick=()=>adjust(pair()[1]+pair()[0],sign());
    $('flipRig').onclick=()=>adjust(pair(),-sign());
    $('tyre').ariaLabel=simText('Wheel diameter (mm)','Hjuldiameter (mm)','Диаметр колеса (мм)','Raddurchmesser (mm)');
    $('tyre').value=mount.diameter;
    $('tyre').onchange=()=>adjust(mount.ports,mount.sign,Math.max(20,Math.min(120,+$('tyre').value)));
    draw(latest,field);
  }
  function draw(frame=idle,setup=null) {
    latest=frame;
    field=setup;
    const rig=setup||mount;
    $('rig').hidden=$('rigSettings').hidden=!!setup;
    const ports=rig.ports || frame.ports, sign=rig.ports ? rig.sign : frame.sign;
    const speeds=[];
    for (let i=0;i<2;i++) {
      const port=ports[i], angle=frame.positions[port]||0, speed=frame.speeds[port]||0;
      const travel=angle*sign*Math.PI*rig.diameter/3600;
      const outside=sign*(i?1:-1);
      speeds.push(speed*sign);
      $('hub'+i).setAttribute('transform','rotate('+(outside*angle)+')');
      $('direction'+i).setAttribute('transform','scale('+Math.sign(outside*speed)+' 1)');
      const encoder=Math.round(angle)-(frame.zeros[port]||0);
      $('wheelNumbers').children[i].textContent=port+'  '+(+speed.toFixed(1))+' %\n'+encoder+'° · '+travel.toFixed(1)+' '+choice('cm');
    }
    const [left,right]=speeds, back=left+right<0, max=Math.max(Math.abs(left),Math.abs(right));
    const turn=max ? 50*(left-right)/max*(back?-1:1) : 0;
    const spin=Math.abs(turn)>=100;
    $('roadArrow').setAttribute('d',max ? Symbols.draw.turn(turn,back) : 'M6 6H14V14H6Z');
    const motion=!max?t('stop'):spin?
      simText('Spin','Snurr','Разворот','Drehung'):choice(back?'backward':'forward');
    const front=simText('Front','Front','Вперёд','Vorne')+' '+(sign===1?'+':'−');
    $('heading').textContent='▲ '+front+'  ·  '+motion+(turn?' '+choice(left>right?'right':'left'):'');
    $('flipRig').textContent=simText('Flip front','Snu fronten','Сменить перед','Front drehen');
  }
  function example(id) {
    const model=PortProfiles.find(p=>p.id===id);
    load(model?{model:id,ports:model.drive.join(''),diameter:SimField.sizes[id][0],sign:SimField.signFor(model)}:
      {model:'',ports:'',diameter:56,sign:1});
  }
  return {build,draw,config,load,example};
})();
