// A symbol stands for the thing a block is about, a word for what it does.
// Each symbol is drawn in a box of 20 by 20, bold enough to read at the size of a letter.
const Symbols = (() => {
  const THINGS = {
    motor:'<circle cx="10" cy="10" r="8.6" fill="white" stroke="none"/><path d="M6 13.8V6.4L10 11.4L14 6.4V13.8" stroke="#2465c5" stroke-width="2.3"/>',
    left:'<rect x="8.6" y="2.6" width="10" height="14.8" rx="2"/><path d="M3.6 5.2V14.8" stroke-width="6"/>',
    right:'<rect x="1.4" y="2.6" width="10" height="14.8" rx="2"/><path d="M16.4 5.2V14.8" stroke-width="6"/>',
    wheels:'<rect x="7" y="2.6" width="6" height="14.8" rx="1.4"/><path d="M2.8 6V14M17.2 6V14" stroke-width="5"/>',
    power:'<path d="M12 1.4L4.2 11.4H9.4L8 18.6L15.8 8.4H10.6Z" fill="white" stroke-width="1"/>',
    touch:'<path d="M2 17.6H18" stroke-width="3"/><path d="M6 16.2V12.6H14V16.2Z" fill="white" stroke-width="1.6"/><path d="M10 1.8V8.4M6.3 5.4L10 9L13.7 5.4" stroke-width="2.6"/>',
    color:'<g stroke="white" stroke-width="1.5"><circle cx="6.6" cy="7" r="4.4" fill="#ff5a4f"/><circle cx="13.4" cy="7" r="4.4" fill="#ffd23c"/><circle cx="10" cy="13.4" r="4.4" fill="#3f8cff"/></g>',
    light:'<path d="M1.5 17.2H18.5" stroke-width="3.2"/><path d="M3 2.6L9.6 13.4L16 4M16.9 8.4L16.2 3.4L11.6 5.6" stroke-width="2.4"/>',
    ambient:'<circle cx="10" cy="10" r="4" fill="white"/><path d="M10 1.4V3M10 17V18.6M1.4 10H3M17 10H18.6M3.9 3.9L5 5M15 15L16.1 16.1M3.9 16.1L5 15M15 5L16.1 3.9" stroke-width="2.4"/>',
    distance:'<path d="M2 3V17M18 3V17" stroke-width="2.8"/><path d="M5.4 10H14.6M8 7L5.2 10L8 13M12 7L14.8 10L12 13" stroke-width="2.4"/>',
    temperature:'<path d="M10 4.6V12" stroke-width="7.4"/><circle cx="10" cy="14.4" r="4.9" fill="white" stroke="none"/><path d="M10 6.4V14.4" stroke="#007e90" stroke-width="2"/><circle cx="10" cy="14.4" r="2.5" fill="#007e90" stroke="none"/>',
    gyro:'<path d="M17.6 16.6H2.6L13.6 3" stroke-width="2.7"/><path d="M12.6 16.2A10 10 0 0 0 9.4 9" stroke-width="2.4"/>',
    infrared:'<rect x="1.4" y="4.4" width="17.2" height="11.2" rx="3" fill="white" stroke="none"/><path d="M6.4 10H6.41M13.6 10H13.61" stroke="#007e90" stroke-width="5"/>',
    beacon:'<circle cx="10" cy="10" r="3" fill="white" stroke="none"/><path d="M5.6 5.4A6.4 6.4 0 0 0 5.6 14.6M14.4 5.4A6.4 6.4 0 0 1 14.4 14.6M2.6 2.8A10.6 10.6 0 0 0 2.6 17.2M17.4 2.8A10.6 10.6 0 0 1 17.4 17.2" stroke-width="2.2"/>',
    remote:'<rect x="2" y="7" width="8" height="11.6" rx="2" fill="white" stroke="none"/><path d="M13 9A4 4 0 0 0 9.6 4.8M17 9A8.2 8.2 0 0 0 10 1.4" stroke-width="2.4"/>',
    buttons:'<rect x="7" y="7" width="6" height="6" rx="1.2" fill="white" stroke="none"/><path d="M10 .8L13.4 4.8H6.6ZM10 19.2L13.4 15.2H6.6ZM.8 10L4.8 6.6V13.4ZM19.2 10L15.2 6.6V13.4Z" fill="white" stroke="none"/>',
    timer:'<circle cx="10" cy="11.6" r="6.9" stroke-width="2.5"/><path d="M10 11.6V7.8M7.6 1.6H12.4M10 1.8V4.4" stroke-width="2.5"/>',
    message:'<rect x="1.6" y="4" width="16.8" height="12.4" rx="1.8" stroke-width="2.4"/><path d="M2.4 5.4L10 11.4L17.6 5.4" stroke-width="2.4"/>',
    speaker:'<path d="M2 7.4H5.4L10 3.4V16.6L5.4 12.6H2Z" fill="white" stroke-width="1.4"/><path d="M13 7A4.4 4.4 0 0 1 13 13M15.6 4.2A8.4 8.4 0 0 1 15.6 15.8" stroke-width="2.4"/>',
    note:'<ellipse cx="7" cy="15" rx="4.2" ry="3.3" fill="white" stroke="none"/><path d="M10.2 15V2.2C10.6 5 15.6 5 14.8 9.6" stroke-width="2.4"/>',
    tone:'<path d="M1.6 10C3.6 1.6 6 1.6 8 10S12.6 18.4 14.4 10S17.6 4 18.4 6" stroke-width="2.7"/>',
    tempo:'<path d="M7 2H13L16.6 18H3.4Z" stroke-width="2.3"/><path d="M10 13.6L16.6 4.4" stroke-width="2.4"/>',
    screen:'<rect x="1.8" y="3.6" width="16.4" height="12.8" rx="1.8" stroke-width="2.6"/><path d="M5.4 8H14.6M5.4 12H11" stroke-width="2.2"/>',
    lamp:'<path d="M10 1.4A6 6 0 0 1 13.4 12.4V14.4H6.6V12.4A6 6 0 0 1 10 1.4Z" fill="white" stroke-width="1"/><path d="M7.4 17.4H12.6" stroke-width="2.6"/>',
    font:'<path d="M1.6 16L6.4 3.6L11.2 16M3.2 12H9.6" stroke-width="2.4"/><circle cx="15" cy="13" r="3" stroke-width="2.2"/><path d="M18.2 9.6V16.2" stroke-width="2.2"/>',
    line:'<path d="M3.4 16.6L16.6 3.4" stroke-width="3"/>',
    dot:'<circle cx="10" cy="10" r="4.6" fill="white" stroke="none"/>',
    to:'<path d="M2.4 10H17M12 5L17.2 10L12 15" stroke-width="2.6"/>',
    dice:'<rect x="2" y="2" width="16" height="16" rx="3" fill="white" stroke="none"/><path d="M6.4 6.4H6.41M13.6 6.4H13.61M10 10H10.01M6.4 13.6H6.41M13.6 13.6H13.61" stroke="#26774e" stroke-width="3.1"/>'
  };
  const COLORS = {red:'#e5342b',black:'#16181d',blue:'#2f6fe4',green:'#2aa34a',yellow:'#ffd11a',white:'#ffffff',brown:'#8a5530'};
  const svg = inner => `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 20 20" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  const picture = inner => 'data:image/svg+xml,'+encodeURIComponent(svg(inner));
  // The menu entries that a block shows as a picture. The open menu names each of them.
  const key = (up,color) => `<path d="M10 ${up ? 2.4 : 17.6}L18.4 ${up ? 16.4 : 3.6}H1.6Z" fill="${color}" stroke-width="1.6"/>`;
  // The arrow always points to the front. The sign is the motor speed that gets us there.
  const front = plus => '<path stroke-width="2.4" d="M5 18V2L1 7M5 2L9 7M10 13H19'+
    (plus ? 'M14.5 8.5V17.5' : '')+'"/>';
  const PICTURES = {'red up':key(true,COLORS.red), 'red down':key(false,COLORS.red),
    'blue up':key(true,COLORS.blue), 'blue down':key(false,COLORS.blue), beacon:THINGS.beacon};
  for (const [name,color] of Object.entries(COLORS)) PICTURES[name] = `<circle cx="10" cy="10" r="7.6" fill="${color}"/>`;
  const image = inner => ({src:picture(inner), width:30, height:30, alt:''});

  // The direction of a drive, from −100 to 100. The arrow bends as far as the robot turns.
  function turn(value,back=false) {
    if (Math.abs(value) >= 100) return spin(value > 0 !== back);
    const steps = 14, length = 15+Math.abs(value)/12, head = 6, points = [];
    let x = 0, y = 0, angle = 0;
    for (let i=0; i<=steps; i++) {
      points.push([x,y]);
      if (i === steps) break;
      x += Math.sin(angle)*length/steps;
      y -= Math.cos(angle)*length/steps;
      angle += value/100*3.4/steps;
    }
    const wings = [1,-1].map(side => [x-head*Math.sin(angle+side*.72),y+head*Math.cos(angle+side*.72)]);
    const middle = i => { const all = [...points,...wings].map(p => p[i]); return (Math.min(...all)+Math.max(...all))/2; };
    const [mx,my] = [middle(0),middle(1)];
    const at = ([px,py]) => (px-mx+10).toFixed(1)+' '+(10+(back ? my-py : py-my)).toFixed(1);
    return 'M'+points.map(at).join('L')+'M'+[wings[0],[x,y],wings[1]].map(at).join('L');
  }
  // A circle with the arrow at its right end, or its mirror image.
  function spin(right) {
    const across = x => (right ? x : 20-x).toFixed(1);
    return `M${across(15.5)} 15.4A7.4 7.4 0 1 ${right ? 1 : 0} ${across(16.9)} 7.6`+
      `M${across(11.3)} 6L${across(17.3)} 8.2L${across(18.7)} 2`;
  }
  function pace(value) {
    const angle = Math.PI*(1-Math.min(100,Math.abs(value))/100);
    return `M2.2 15.4A8 8 0 1 1 17.8 15.4M10 13L${(10+5.4*Math.cos(angle)).toFixed(1)} ${(13-5.4*Math.sin(angle)).toFixed(1)}`;
  }
  const draw = {turn, pace, spin:value => spin(value >= 0)};
  // Shown on the block itself when a variable has taken the place of the number.
  const open = {turn:'M2 10H18M6 5.6L1.8 10L6 14.4M14 5.6L18.2 10L14 14.4', pace:pace(30), spin:spin(true)};
  const size = value => Math.abs(value)+' %';
  const minus = text => String(text).replace(/^-/,'−');
  const text = {turn:value => String(Math.abs(value)), pace:value => minus(value)+' %', spin:size};
  const words = {
    turn:value => value ? t(value < 0 ? 'turnLeft' : 'turnRight',{value:Math.abs(value)}) : t('straight'),
    pace:value => size(value)+(value < 0 ? ' · '+choice('backward') : ''),
    spin:value => size(value)+' · '+choice(value < 0 ? 'counterclockwise' : 'clockwise')
  };

  // The slots that show their number with a symbol.
  const slots = {
    drive_until:{A1:'turn',A2:'pace'}, drive:{A0:'turn',A3:'pace'}, start_drive:{A0:'turn',A1:'pace'},
    tank:{A2:'pace',A3:'pace'}, start_tank:{A0:'pace',A1:'pace'},
    motor_until:{A2:'spin'}, motor_at:{A3:'spin'}, motor_to:{A2:'pace'}, motor_start_at:{A1:'spin'}, motor_power:{A1:'spin'}
  };
  const row = block => slots[block?.type.slice(3)] || {};
  // The number in the first slot of this kind, unless a variable stands there.
  function number(block,kind) {
    const name = Object.keys(row(block)).find(key => row(block)[key] === kind);
    const child = name && block.getInputTargetBlock(name);
    return child?.type === 'lit_'+kind ? child.getField('VALUE') : null;
  }
  const drawn = (kind,field) => draw[kind](Number(field.getValue()),
    kind === 'turn' && Number(number(field.getSourceBlock()?.getParent(),'pace')?.getValue()) < 0);

  function install() {
    const B = Blockly, {FIELD} = B.registry.Type;
    const Typed = B.registry.getClass(FIELD,'field_lesson_number');
    for (const kind of Object.keys(draw)) {
      if (B.registry.hasItem(FIELD,'field_'+kind)) continue;
      B.fieldRegistry.register('field_'+kind,class extends Typed {
        initView() {
          super.initView();
          this.symbol = B.utils.dom.createSvgElement('path',{class:'symbol'},this.fieldGroup_);
        }
        getText_() { return super.getText_() ?? text[kind](Number(this.getValue())); }
        updateSize_(margin) {
          super.updateSize_(margin);
          if (!this.symbol) return;
          const room = 30, {width,height} = this.size_, words = this.getTextElement();
          this.size_ = new B.utils.Size(width+room,height);
          words.setAttribute('x',Number(words.getAttribute('x'))+room);
          this.symbol.setAttribute('transform',`translate(-3 ${height/2-14}) scale(1.4)`);
          this.redraw();
        }
        redraw() { this.symbol?.setAttribute('d',drawn(kind,this)); }
        // The panel opens for every pointer. A mouse or keyboard can also type at once.
        showEditor_(event,...how) {
          const {MOBILE,ANDROID,IPAD} = B.utils.userAgent;
          DrivePanel.open(this);
          if (!MOBILE && !ANDROID && !IPAD && !['touch','pen'].includes(event?.pointerType)) super.showEditor_(event,...how);
        }
        type() { askingFor(this,() => super.showEditor_()); }
      });
    }
    if (!B.registry.hasItem(FIELD,'field_color')) {
      B.fieldRegistry.register('field_color',class extends B.FieldDropdown {
        // The open menu names every colour. A dot alone is not enough for everyone.
        getOptions(useCache) {
          const options = super.getOptions(useCache);
          return this.listing ? options.map(([label,value]) => [typeof label === 'string' ? label : named(label),value]) : options;
        }
        showEditor_(event) {
          this.listing = true;
          try { super.showEditor_(event); } finally { this.listing = false; }
        }
      });
    }
    if (B.Extensions.isRegistered('symbol_slots')) return;
    B.Extensions.register('symbol_slots',function() {
      this.setOnChange(() => {
        for (const [name,kind] of Object.entries(row(this))) {
          const input = this.getInput(name), child = input.connection.targetBlock(), mark = 'S'+name;
          const wanted = Boolean(child && !child.type.startsWith('lit_'));
          if (wanted === Boolean(this.getField(mark))) continue;
          if (wanted) input.insertFieldAt(input.fieldRow.length,
            B.fieldRegistry.fromJson({type:'field_image',...image(`<path d="${open[kind]}" stroke-width="2.6"/>`)}),mark);
          else input.removeField(mark);
        }
        number(this,'turn')?.redraw();
      });
    });
  }
  function named({src,alt}) {
    const label = document.createElement('span'), dot = document.createElement('img');
    label.className = 'colorName';
    label.title = alt;
    Object.assign(dot,{src,alt:'',width:26,height:26});
    label.append(dot,alt);
    return label;
  }
  // The definition of a slot's own number, and its place in a block.
  const definitions = groups => Object.keys(draw).map(kind => ({type:'lit_'+kind, message0:'%1', output:null,
    colour:kind === 'spin' ? groups.Motors : groups.Movement, args0:[{type:'field_'+kind, name:'VALUE', value:0}]}));
  function upgrade(block) {
    for (const [name,kind] of Object.entries(row(block))) {
      const shadow = block.inputs?.[name]?.shadow;
      if (shadow?.type === 'lit_number') shadow.type = 'lit_'+kind;
    }
  }
  // Replace each {name} in a label by its symbol, and each colour or key in a menu by its picture.
  function place(def,op) {
    def.message0 = def.message0.replace(/\{(\w+)\}/g,(_,name) => {
      def.args0.push({type:'field_image',...image(THINGS[name])});
      return '%'+def.args0.length;
    });
    for (const arg of def.args0) {
      if (op === 'wheels' && arg.name === 'A2') {
        arg.type = 'field_color';
        arg.options = arg.options.map(([alt,value]) => [
          {width:26,height:26,alt,src:picture(front(value === 'normal'))},value]);
      }
      if (arg.type !== 'field_dropdown' || !arg.options.some(([,value]) => ['brown','beacon'].includes(value))) continue;
      arg.type = 'field_color';
      arg.options = arg.options.map(([label,value]) => [PICTURES[value] ? {width:26, height:26, alt:label,
        src:picture(PICTURES[value])} : label,value]);
    }
    if (slots[op]) def.extensions = [...(def.extensions || []),'symbol_slots'];
  }
  return {THINGS, slots, draw, words, install, definitions, upgrade, place, number,
    kind:field => field.getSourceBlock().type.slice(4),
    isNumber:type => Object.keys(draw).some(kind => type === 'lit_'+kind),
    // The same symbols in the panel, in the colour of the text around them.
    inline(inner) {
      const box = document.createElement('span');
      box.className = 'symbolText';
      box.innerHTML = svg(inner).replaceAll('white','currentColor');
      return box;
    }};
})();

// The build checks that every label uses symbols that exist.
if (typeof module !== 'undefined') module.exports = Symbols;
