// One panel for direction and speed. It draws the path the robot will take, and the path can be dragged.
const DrivePanel = (() => {
  const WIDTH = 340, HEIGHT = 190, X = WIDTH/2, Y = HEIGHT/2, HALF = 20;
  let block, workspace, turn, speed, side, backward, marked, dragging;
  const panel = () => $('drive');
  const make = (tag,className,text='') => Object.assign(document.createElement(tag),{className,textContent:text});
  const shape = (tag,attributes) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,value] of Object.entries(attributes)) el.setAttribute(key,value);
    return el;
  };
  const line = d => `<path d="${d}" stroke-width="2.6"/>`;
  const amount = field => Number(field.getValue());

  // The simulator's rule: at 50 one wheel stands still, at 100 the wheels run against each other.
  // The robot then circles around a point this far to its side.
  const radius = value => HALF*(100/Math.abs(value)-1);
  function track(value,offset=0) {
    const bend = value ? Math.sign(value)/radius(value) : 0, end = Math.min(80,bend ? 5/Math.abs(bend) : 80), points = [];
    for (let i=0; i<=40; i++) {
      const way = end*i/40*(backward ? -1 : 1), angle = bend*way;
      const x = bend ? (1-Math.cos(angle))/bend : 0, y = bend ? Math.sin(angle)/bend : way;
      points.push([X+x+offset*Math.cos(angle),Y-y+offset*Math.sin(angle),angle]);
    }
    return points;
  }
  const curve = points => 'M'+points.map(([x,y]) => x.toFixed(1)+' '+y.toFixed(1)).join('L');
  function arrow([x,y,angle]) {
    const head = 13, to = backward ? angle+Math.PI : angle;
    const wing = turned => (x-head*Math.sin(to+turned))+' '+(y+head*Math.cos(to+turned));
    return `M${wing(.7)}L${x} ${y}L${wing(-.7)}`;
  }
  const direction = value => Symbols.words.turn(backward && Math.abs(value)===100 ? -value : value);
  // The path is relative to the front. Show its motor sign only when known.
  // Other stacks, branches and calls can change the setting at run time.
  function frontSign() {
    const root = block.getRootBlock();
    if (root.type !== 'ev_start' || block.getSurroundParent() ||
        workspace.getBlocksByType('ev_wheels').some(b => b.getRootBlock() !== root)) return null;
    for (let b=block.getPreviousBlock(); b; b=b.getPreviousBlock()) {
      if (b.type === 'ev_wheels') return b.getFieldValue('A2');
      if (b.getInput('BODY')) break;
    }
    return null;
  }
  function drawRoad() {
    const road = panel().querySelector('.road'), value = Math.max(-100,Math.min(100,amount(turn)));
    const wheel = x => shape('rect',{x:x-4,y:Y-9,width:8,height:18,rx:3,class:'wheel'});
    const robot = [shape('rect',{x:X-14,y:Y-17,width:28,height:34,rx:6,class:'body'}),wheel(X-HALF),wheel(X+HALF),
      shape('path',{d:`M${X-6} ${Y-8}L${X} ${Y-14}L${X+6} ${Y-8}`,class:'nose'})];
    const front = frontSign();
    if (front) {
      const sign = shape('path',{class:'nose front',d:`M${X-6} ${Y+4}h12`+
        (front === 'turned' ? '' : `M${X} ${Y-2}v12`)});
      const title = shape('title',{});
      title.textContent = front === 'turned' ? choice(front) : t('normalFront');
      sign.append(title);
      robot.push(sign);
    }
    if (Math.abs(value) === 100) {
      const r = 40, way = Math.sign(value)*(backward ? -1 : 1);
      road.replaceChildren(shape('path',{class:'path',d:`M${X-way*r} ${Y}A${r} ${r} 0 1 ${way > 0 ? 1 : 0} ${X} ${Y+r}`}),
        shape('path',{class:'path',d:`M${X+way*9} ${Y+r-9}L${X} ${Y+r}L${X+way*9} ${Y+r+9}`}),...robot);
    } else {
      const path = track(value), [x,y] = path.at(-1);
      road.replaceChildren(...[-HALF,HALF].map(offset => shape('path',{class:'rut',d:curve(track(value,offset))})),
        shape('path',{class:'path',d:curve(path)+arrow(path.at(-1))}),...robot,shape('circle',{class:'grip',cx:x,cy:y,r:12}));
    }
    const label = direction(amount(turn));
    panel().querySelector('.turnNow').textContent = label;
    road.setAttribute('aria-valuenow',value);
    road.setAttribute('aria-valuetext',label);
  }
  function update() {
    if (!block || block.isDisposed()) return close();
    // A variable may have taken a place, or left it.
    if ((turn && turn.getSourceBlock()?.getParent() !== block) || (speed && speed.getSourceBlock()?.getParent() !== block)) return close();
    if (speed && amount(speed)) backward = amount(speed) < 0;
    const all = selector => panel().querySelectorAll(selector);
    const press = (el,on) => el.setAttribute('aria-pressed',String(on));
    if (turn) {
      drawRoad();
      for (const el of all('[data-turn]')) {
        const value=Number(el.dataset.turn);
        press(el,value===amount(turn));
        el.title=el.ariaLabel=direction(value);
        el.querySelector('path').setAttribute('d',Symbols.draw.turn(value,backward));
      }
    }
    if (speed) {
      const value = Math.abs(amount(speed));
      for (const el of all('[data-pace]')) press(el,Number(el.dataset.pace) === value);
      for (const el of all('[data-way]')) press(el,(el.dataset.way === '-1') === backward);
      panel().querySelector('.slide').value = value;
      panel().querySelector('.paceNow').textContent = Symbols.words[Symbols.kind(speed)](amount(speed));
    }
    if (marked !== block) {
      marked?.getSvgRoot()?.classList.remove('tuned');
      block.getSvgRoot().classList.add('tuned');
      marked = block;
    }
    fit();
  }
  // One drag is one step for undo.
  function change(field,value) {
    Blockly.WidgetDiv.hide();
    const before = Blockly.Events.getGroup();
    Blockly.Events.setGroup(dragging || true);
    try { field.setValue(value); } finally { Blockly.Events.setGroup(before); }
    update();
  }
  const setSpeed = value => change(speed,value && backward ? -value : value);
  function steer(event) {
    const road = panel().querySelector('.road');
    const {x:px,y:py} = new DOMPoint(event.clientX,event.clientY).matrixTransform(road.getScreenCTM().inverse());
    const x = px-X, y = py-Y, reach = Math.abs(x) < 3 ? Infinity : (x*x+y*y)/(2*Math.abs(x));
    // Steps of 5, as the rest of the panel. An exact number can be typed.
    const value = Math.round(100*HALF/(reach+HALF)/5)*5;
    if (value*Math.sign(x) !== amount(turn)) change(turn,value*Math.sign(x) || 0);
  }
  function button(className,label,press,...content) {
    const el = make('button',className);
    el.type = 'button';
    if (label) el.title = el.ariaLabel = label;
    el.append(...content);
    el.onclick = press;
    return el;
  }
  const choices = (className,label,...items) => {
    const el = make('div','choices '+className);
    el.setAttribute('role','group');
    el.setAttribute('aria-label',label);
    el.append(...items);
    return el;
  };
  const drag = el => {
    el.addEventListener('pointerdown',() => { dragging = Blockly.utils.idGenerator.genUid(); });
    for (const end of ['pointerup','pointercancel']) el.addEventListener(end,() => { dragging = null; });
  };
  function turning() {
    const box = make('div','part'), road = shape('svg',{viewBox:`0 0 ${WIDTH} ${HEIGHT}`,class:'road',tabindex:0,
      role:'slider','aria-label':t('steering'),'aria-valuemin':-100,'aria-valuemax':100});
    drag(road);
    road.addEventListener('pointerdown',event => { road.setPointerCapture(event.pointerId); steer(event); });
    road.addEventListener('pointermove',event => { if (dragging) steer(event); });
    road.addEventListener('keydown',event => {
      const step = {ArrowLeft:-5,ArrowDown:-5,ArrowRight:5,ArrowUp:5}[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      change(turn,Math.max(-100,Math.min(100,amount(turn)+step)));
    });
    box.append(button('typed turnNow',t('typeNumber'),() => turn.type()),road,
      choices('',t('steering'),...[-100,-50,-25,0,25,50,100].map(value => {
        const el = button('',Symbols.words.turn(value),() => change(turn,value),Symbols.inline(line(Symbols.draw.turn(value))),
          make('span','',String(Math.abs(value))));
        el.dataset.turn = value;
        return el;
      })));
    return box;
  }
  function pacing() {
    const box = make('div','part'), slide = make('input','slide'), kind = Symbols.kind(speed), top = make('div','paceTop');
    Object.assign(slide,{type:'range',min:0,max:100,step:5,ariaLabel:t('speed')});
    slide.oninput = () => setSpeed(Number(slide.value));
    drag(slide);
    if (side) top.append(Symbols.inline(Symbols.THINGS[side]));
    top.append(button('typed paceNow',t('typeNumber'),() => speed.type()));
    box.append(top,slide,choices('',t('speed'),...[10,25,50,75,100].map(value => {
      const el = button('',value+' %',() => setSpeed(value),Symbols.inline(line(Symbols.draw.pace(value))),make('span','',value+' %'));
      el.dataset.pace = value;
      return el;
    })));
    // A motor that goes to an angle finds the way itself.
    if (block.type === 'ev_motor_to') return box;
    const ways = kind === 'spin' ? ['clockwise','counterclockwise'] : ['forward','backward'];
    box.append(choices('ways',t('steering'),...ways.map((way,i) => {
      const symbol = kind === 'spin' ? Symbols.draw.spin(i ? -1 : 1) : Symbols.draw.turn(0,Boolean(i));
      const el = button('','',() => { backward = Boolean(i); setSpeed(Math.abs(amount(speed))); },
        Symbols.inline(line(symbol)),make('span','',choice(way)));
      el.dataset.way = i ? -1 : 1;
      return el;
    })));
    return box;
  }
  // The program gets the room above the panel.
  function fit() {
    const height = Math.ceil(panel().getBoundingClientRect().height)+'px', bench = $('workbench');
    if (bench.style.getPropertyValue('--piano') === height) return;
    bench.style.setProperty('--piano',height);
    editor.resize();
  }
  function reveal() {
    const {x,y} = block.getRelativeToSurfaceXY(), {scale} = workspace, {viewWidth,viewHeight} = workspace.getMetrics();
    const left = x*scale+workspace.scrollX, top = y*scale+workspace.scrollY, height = block.height*scale;
    const dx = left < 0 || left > viewWidth*.7 ? 22-left : 0;
    const dy = top < 0 || top+height+16 > viewHeight ? Math.max(8,viewHeight-height-40)-top : 0;
    if (dx || dy) workspace.scroll(workspace.scrollX+dx,workspace.scrollY+dy);
  }
  function follow(event) {
    const {CLICK,TOOLBOX_ITEM_SELECT} = Blockly.Events;
    if (event.type === CLICK && event.targetType === 'workspace') close();
    else if (event.type === TOOLBOX_ITEM_SELECT && event.newItem) close();
    else if (!event.isUiEvent) update();
  }
  const resized = new ResizeObserver(() => { if (!panel().hidden) fit(); });
  function open(field) {
    const next = field.getSourceBlock()?.getParent();
    if (!next || next.isInFlyout) return;
    Piano.close();
    const again = !panel().hidden && workspace === next.workspace;
    if (!again) close();
    block = next;
    ({workspace} = block);
    const kind = Symbols.kind(field);
    turn = Symbols.number(block,'turn');
    speed = kind === 'turn' ? Symbols.number(block,'pace') : field;
    // Two wheels have a speed each. Say which one this is.
    const slot = field.getSourceBlock().outputConnection.targetConnection.getParentInput().name;
    side = {ev_tank:{A2:'left',A3:'right'},ev_start_tank:{A0:'left',A1:'right'}}[block.type]?.[slot];
    backward = Boolean(speed && amount(speed) < 0);
    dragging = null;
    const done = button('done','',close,'✓ '+t('pianoDone'));
    panel().style.setProperty('--tone',block.getColour());
    panel().setAttribute('aria-label',t(turn ? 'steering' : 'speed'));
    panel().replaceChildren(...(turn ? [turning()] : []),...(speed ? [pacing()] : []),done);
    panel().hidden = false;
    $('workbench').classList.add('tuning');
    if (!again) {
      letTapPass(panel());
      workspace.getToolbox()?.clearSelection();
      workspace.addChangeListener(follow);
      resized.observe($('workbench'));
    }
    update();
    // Scroll first. A scroll closes the field where a mouse user can type.
    reveal();
  }
  function close() {
    if (panel().hidden) return;
    panel().hidden = true;
    resized.disconnect();
    workspace.removeChangeListener(follow);
    marked?.getSvgRoot()?.classList.remove('tuned');
    marked = null;
    $('workbench').classList.remove('tuning');
    $('workbench').style.removeProperty('--piano');
    if (!$('canvas').hidden) editor.resize();
  }
  window.addEventListener('keydown',event => { if (event.key === 'Escape' && !document.querySelector('dialog[open]')) close(); });
  return {open,close};
})();
