// The Python catalogue is the single source of block signatures and menus.
// My Blocks take their shape from the student instead, see own-blocks.js.
function createEditor(commands, groups) {
  const music = musicBlocks();
  let inputsOf = {}, parameters = [];
  const blocks = {...commands,...music.specs};
  // int() has no command of its own on the robot. It stands beside the other ways to round.
  const {args:mathArgs} = commands.math;
  blocks.math = {...commands.math,args:{...mathArgs,
    function:mathArgs.function.flatMap(name => name === 'ceil' ? [name,'trunc'] : [name])}};
  const B = Blockly;
  const isName = x => typeof x === 'string' && x.startsWith('@');
  const option = (op,v) => {
    if (op === 'wheels' && v === 'normal') return t('normalFront');
    if (v === 'none' && ['when_color','color_is','wait_color'].includes(op)) return t('noColor');
    if (['when_button','wait_button','button_is','remote_is'].includes(op)) {
      if (v === 'pressed') return t('buttonPressed');
      if (v === 'released') return t('buttonReleased');
    }
    return choice(v);
  };
  const field = (x, name, op) => {
    if (Array.isArray(x)) return {type:'field_dropdown', name, options:x.map(v => [option(op,v),v])};
    if (isName(x)) return {type:'field_name', name, text:x.slice(1)};
    return {type:'input_value', name};
  };
  // A sensor port or a remote's channel stays numeric in Python. Use a shadow so a variable
  // can replace the dropdown and removing the variable brings the menu back.
  const sensorPorts = ['1','2','3','4'];
  const portSockets = new Map();
  function upgradeShadows(block) {
    Symbols.upgrade(block);
    if (['ev_note','ev_rhythm','ev_set_pitch','ev_frequency'].includes(block.type)) {
      const note = block.inputs?.A0?.shadow;
      const midi = note?.type === 'lit_string' ? noteNumber(note.fields.VALUE) : NaN;
      if (Number.isInteger(midi)) note.fields.VALUE = midi;
      if (note?.type === 'lit_number' || Number.isInteger(midi)) note.type = 'lit_note';
    }
    // The beacon blocks read channel 1 before they had a menu for it.
    if (['ev_beacon_heading','ev_beacon_distance'].includes(block.type) && !block.inputs?.A1)
      block.inputs = {...block.inputs,A1:{shadow:{type:'lit_port',fields:{VALUE:'1'}}}};
    for (const name of portSockets.get(block.type) || []) {
      const shadow = block.inputs?.[name]?.shadow;
      if (shadow?.type !== 'lit_number') continue;
      const value = String(shadow.fields?.VALUE);
      // Preserve invalid values in saved files for the usual validation message.
      if (!sensorPorts.includes(value)) continue;
      shadow.type = 'lit_port';
      shadow.fields.VALUE = value;
    }
  }
  // Interpret decimal commas before Blockly removes commas as digit separators.
  if (!B.registry.hasItem(B.registry.Type.FIELD,'field_lesson_number')) {
    B.fieldRegistry.register('field_lesson_number',class extends B.FieldNumber {
      getValueFromEditorText_(text) {
        return text.replaceAll(',','.').replaceAll('−','-');
      }
      // A number too large for the computer becomes infinite, and a saved lesson cannot hold that.
      doClassValidation_(value) {
        const number = super.doClassValidation_(value);
        return Number.isFinite(number) ? number : null;
      }
      showEditor_(...how) {
        askingFor(this,() => super.showEditor_(...how));
      }
    });
  }
  // A name is typed and takes no block. It must not look like the white slot beside it.
  if (!B.registry.hasItem(B.registry.Type.FIELD,'field_name')) {
    B.fieldRegistry.register('field_name',class extends B.FieldTextInput {
      isFullBlockField() { return false; }
      // Some keyboards write ä as two characters. Python takes both spellings for one name.
      doClassValidation_(text) {
        return super.doClassValidation_(text)?.normalize('NFKC');
      }
      initView() {
        super.initView();
        this.getSvgRoot().classList.add('nameField');
      }
    });
  }
  if (!B.registry.hasItem(B.registry.Type.FIELD,'field_note_pitch')) {
    B.fieldRegistry.register('field_note_pitch',class extends B.FieldNumber {
      getEditorText_(midi) {
        return Number.isInteger(midi) && midi >= 0 && midi < 128 ? noteName(midi) : super.getEditorText_(midi);
      }
      getText_() {
        return super.getText_() ?? this.getEditorText_(this.getValue());
      }
      getValueFromEditorText_(text) {
        const value = text.trim().replaceAll('−','-').replaceAll(',','.');
        const note = noteNumber(value);
        if (Number.isInteger(note)) return note;
        const midi = Number(value);
        // NaN reaches Blockly's invalid-edit styling instead of cancelling validation.
        return Number.isFinite(midi) && /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(value) ? midi : NaN;
      }
      // The piano opens for every pointer. A mouse or keyboard can also type at once.
      showEditor_(event,...how) {
        const {MOBILE,ANDROID,IPAD} = B.utils.userAgent;
        DrivePanel.close();
        Piano.open(this);
        if (!MOBILE && !ANDROID && !IPAD && !['touch','pen'].includes(event?.pointerType)) super.showEditor_(event,...how);
      }
      type() { askingFor(this,() => super.showEditor_()); }
    });
  }
  if (B.Extensions.isRegistered('full_sentence')) B.Extensions.unregister('full_sentence');
  B.Extensions.register('full_sentence',function() {
    const tip = this.tooltip;
    this.setTooltip(() => [say(this),tip].filter(Boolean).join('\n'));
  });
  Symbols.install();
  // Moving A4 moves the whole scale. Say how far.
  if (B.Extensions.isRegistered('note_shift')) B.Extensions.unregister('note_shift');
  B.Extensions.register('note_shift',function() {
    this.appendDummyInput('SHIFT').appendField('','SHIFT');
    const show = () => {
      const value = this.getInputTargetBlock('A0');
      const steps = value?.type === 'lit_number' ? 12*Math.log2(Number(value.getFieldValue('VALUE'))/440) : 0;
      const count = Number.isFinite(steps) ? Math.round(steps*10)/10 : 0;
      const text = count ? t('tuningShift',{count:(count > 0 ? '+' : '−')+Math.abs(count)}) : '';
      if (this.getFieldValue('SHIFT') === text) return;
      B.Events.disable();
      try { this.setFieldValue(text,'SHIFT'); } finally { B.Events.enable(); }
    };
    this.setOnChange(show);
  });
  // Blockly normally aims the left connector, which can be a long way
  // from the finger holding a comparison. Aim at the whole placeholder.
  // Keep Blockly in charge of preview, replacement, undo and cancellation.
  if (!B.Extensions.isRegistered('condition_drop')) B.Extensions.register('condition_drop',function() {
    if (!this.getDragStrategy) return;
    const base=this.getDragStrategy();
    // Dragging by one of the numbers forwards the position without its
    // pointer event. Keep that pointer only for the lifetime of this drag.
    let targets=[], pointer;
    const track=e=>{ if (e.pointerId===pointer?.pointerId) pointer=e; };
    const clear=()=>{
      window.removeEventListener('pointermove',track,true);
      targets=[];
      pointer=null;
    };
    this.setDragStrategy({
      isMovable:()=>base.isMovable(),
      startDrag:event=>{
        base.startDrag(event);
        pointer=event;
        window.addEventListener('pointermove',track,true);
        targets=this.workspace.getAllBlocks(false).filter(b=>b.isShadow() &&
          ['lit_boolean','ev_pressed'].includes(b.type) && b.getRootBlock()!==this);
      },
      drag:(position,event=pointer)=>{
        if (event) for (const target of targets) {
          if (target.isDisposed()) continue;
          const r=target.getSvgRoot().getBoundingClientRect();
          if (!r.width || event.clientX<r.left || event.clientX>r.right ||
              event.clientY<r.top-5 || event.clientY>r.bottom+5) continue;
          const at=target.getRelativeToSurfaceXY();
          position=new B.utils.Coordinate(at.x,at.y+(target.height-this.height)/2);
          break;
        }
        base.drag(position,event);
      },
      endDrag:event=>{ clear(); base.endDrag(event); },
      revertDrag:()=>{ clear(); base.revertDrag(); }
    });
  });
  // A step that ends on a condition always shows one, also when the student takes it out again.
  const untils = ['drive_until','motor_until','wait_until'];
  const touched = {type:'ev_pressed', fields:{A1:'pressed'},
    inputs:{A0:{shadow:{type:'lit_port', fields:{VALUE:'1'}}}}};
  const sentence = op => blocks[op].tip ? t(op) : pack().blocks[op];
  const literal = {
    number: {type:'field_lesson_number', value:1},
    string: {type:'field_input', text:'Hello'},
    boolean: {type:'field_dropdown', options:['true','false'].map(v => [choice(v),v])}
  };
  const definitions = Object.entries(literal).map(([type, spec]) => ({
    type:'lit_'+type, message0:'%1', args0:[{...spec, name:'VALUE'}],
    output:type === 'boolean' ? 'Boolean' : null, colour:'#445071'
  }));
  definitions.push({type:'lit_port', message0:'%1', output:null, colour:groups.Sensors,
    args0:[{type:'field_dropdown', name:'VALUE', options:sensorPorts.map(port => [port,port])}]});
  definitions.push({type:'lit_note', message0:'%1', output:null, colour:groups.Sound, tooltip:t('noteTip'),
    args0:[{type:'field_note_pitch', name:'VALUE', value:60}]});
  definitions.push(...Symbols.definitions(groups));
  const categories = Object.entries(groups).map(([name, colour]) => ({
    kind:'category', name, colour, contents:[]
  }));
  for (const [op, spec] of Object.entries(blocks)) {
    const {group, args, kind} = spec, label = pack().symbols[op] || sentence(op);
    if (OWN.includes(op)) continue;
    portSockets.set('ev_'+op,Object.keys(args).flatMap((key,i) =>
      ['port','channel'].includes(key) && typeof args[key] === 'number' ? ['A'+i] : []));
    const def = {type:'ev_'+op, message0:label.replace(/%(?!\d)/g,'%%'),
      args0:Object.values(args).map((d,i) => field(d,'A'+i,op)), inputsInline:true, colour:groups[group]};
    if (['bool','value'].includes(kind)) def.output = kind === 'bool' ? 'Boolean' : null;
    else {
      def.nextStatement = null;
      if (kind !== 'hat') def.previousStatement = null;
      if (['loop','branch'].includes(kind)) {
        def.message1 = '%1';
        def.args1 = [{type:'input_statement', name:'BODY'}];
        if (kind === 'branch') {
          def.message2 = t('else')+' %1';
          def.args2 = [{type:'input_statement', name:'OTHER'}];
        }
      }
    }
    if (['when_angle','wait_angle','angle_is','angle','reset_angle','gyro_rate'].includes(op)) def.tooltip = t('gyroTip');
    if (['steer','start_steer','drive','start_drive'].includes(op)) def.tooltip = t('steeringTip');
    if (['drive_until','motor_until'].includes(op)) def.tooltip = t('untilTip')+(op === 'drive_until' ? '\n'+t('steeringTip') : '');
    if (['motor_brake','move_brake'].includes(op)) def.tooltip = t('brakeTip');
    if (['beacon_heading','beacon_distance'].includes(op)) def.tooltip = t('beaconTip');
    if (op === 'temperature') def.tooltip = t('temperatureTip');
    if (op === 'wheels') def.tooltip = t('wheelsTip');
    if (op === 'remote_is') def.tooltip = t('remoteTip');
    if (op === 'until') {
      // Python has one word for both. The condition of "while" is the opposite of the condition of "until".
      def.args0.push({type:'field_dropdown', name:'MODE', options:['until','while'].map(v => [choice(v),v])});
      def.tooltip = t('loopTip');
    }
    if (spec.tip) def.tooltip = t(spec.tip);
    if (op === 'note') def.tooltip = t('noteTip');
    if (op === 'tuning') def.extensions = ['note_shift'];
    if (op === 'motor_to') {
      // The Python method has three inputs. Its target is always in degrees.
      def.args0.push(
        {type:'field_dropdown', name:'UNIT', options:[['°','degrees'],[choice('rotations'),'rotations']]},
        {type:'field_dropdown', name:'MODE', options:['absolute','relative'].map(v => [choice(v),v])}
      );
      def.tooltip = t('motorTargetTip');
    }
    if (pack().symbols[op]) {
      Symbols.place(def,op);
      def.extensions = [...(def.extensions || []),'full_sentence'];
    }
    if (kind === "bool") def.extensions = [...(def.extensions || []),"condition_drop"];
    definitions.push(def);
    const argsDefault = Object.values(args).map(x => Array.isArray(x) ? x[0] : isName(x) ? x.slice(1) : x);
    if (op === 'rhythm' || op === 'rest') argsDefault[argsDefault.length-1] = 'quarter';
    if (untils.includes(op)) argsDefault[Object.keys(args).indexOf('condition')] = undefined;
    const initial = encode({op, args:argsDefault}), {contents} = categories.find(c => c.name === group);
    if (spec.heading) contents.push({kind:'label', text:t(spec.heading)});
    if (!spec.hidden) contents.push({kind:'block', ...initial});
  }
  for (const key of Object.keys(literal)) {
    categories.find(c => c.name === 'Operators').contents.push({kind:'block', type:'lit_'+key});
  }
  Object.assign(categories.find(c => c.name === 'My Blocks'),{contents:undefined,custom:'OWN',
    cssconfig:{row:'blocklyToolboxCategory ownCategory'}});
  const movement = categories.find(c => c.name === 'Movement');
  const moves = movement.contents;
  Object.assign(movement,{contents:undefined,custom:'MOVEMENT'});
  for (const group of categories) group.name = pack().groups[group.name];
  for (const d of definitions) delete B.Blocks[d.type];
  B.defineBlocksWithJsonArray(definitions);
  defineOwnBlocks(blocks);
  const CELL = 22;
  // A frame that has not been seen yet has no width of its own.
  const small = () => (innerWidth || screen.width) < 710;
  const workspace = B.inject('canvas', {
    renderer:'zelos', media:'media/', sounds:false, trashcan:true,
    comments:false, disable:false,
    toolbox:{kind:'categoryToolbox', contents:categories},
    grid:{spacing:CELL, length:2, colour:'#c6cede', snap:false},
    zoom:{controls:false, wheel:false, pinch:true, startScale:small() ? .72 : .95, minScale:.35, maxScale:5},
    move:{scrollbars:true,drag:true,wheel:true}
  });
  // Offer the mapped ports only in the drawer. Saved blocks and copies keep their own fields.
  workspace.registerToolboxCategoryCallback('MOVEMENT',() => {
    const fields = suggestedWheels();
    return moves.map(item => item.type === 'ev_wheels' && fields ? {...item,fields} : item);
  });
  // A hidden page has no size, and some browsers measure its texts in the wrong font.
  let away = false;
  const seen = () => document.getElementById('canvas').getClientRects().length>0;
  // The start of the program stands one cell of the grid beside the palette, wherever the student has moved it.
  const home = () => {
    away = !seen();
    const [first] = workspace.getTopBlocks(true), {viewHeight} = workspace.getMetrics(), {scale} = workspace;
    const {x,y} = first?.getRelativeToSurfaceXY() ?? {x:CELL,y:0}, top = y*scale;
    workspace.scroll((CELL-x)*scale,top >= 0 && top < viewHeight/3 ? 0 : CELL*scale-top);
  };

  // Name the blocks once after a change, not once for every event of it.
  let naming;
  workspace.addChangeListener(event => {
    if (event.isUiEvent || naming) return;
    naming = requestAnimationFrame(() => {
      naming = null;
      for (const b of workspace.getAllBlocks(false)) {
        if (!pack().symbols[b.type.slice(3)]) continue;
        const root = b.getSvgRoot(), words = say(b);
        if (root.getAttribute('aria-label') === words) continue;
        root.setAttribute('role','group');
        root.setAttribute('aria-label',words);
      }
    });
  });
  // Touch screens have no pointer to hover with. A long press opens this menu.
  const menu = B.ContextMenuRegistry.registry;
  if (menu.getItem('fullSentence')) menu.unregister('fullSentence');
  menu.register({id:'fullSentence', scopeType:B.ContextMenuRegistry.ScopeType.BLOCK, weight:0, callback() {},
    displayText:({block}) => say(block),
    preconditionFn:({block}) => pack().symbols[block.type.slice(3)] ? 'enabled' : 'hidden'});

  const own = installOwnBlocks(workspace,commands);
  function stack(body) {
    return body?.length ? {block:body.reduceRight((next,b) => encode(b, next), null)} : undefined;
  }
  const socket = v => typeof v === 'object' ? {shadow:{type:'lit_number',fields:{VALUE:'1'}},block:encode(v)} :
    {shadow:{type:'lit_'+typeof v,fields:{VALUE:String(v)}}};
  function encode(b, next) {
    b = music.shorten(b,parameters);
    const fields = {}, inputs = {};
    if (OWN.includes(b.op)) {
      const result = {type:'ev_'+b.op};
      if (b.op === 'define') {
        result.extraState = {name:b.args[0], params:names(b.args[1])};
        parameters = result.extraState.params;
        next = stack(b.body)?.block;
        parameters = [];
      } else {
        const known = inputsOf[b.args[0]], values = known && !known.length ? [] : spread(b.args[1]);
        result.extraState = {name:b.args[0], params:values.map((_,i) => known?.[i] || '')};
        result.inputs = Object.fromEntries(values.map((v,i) => ['V'+i,socket(v)]));
      }
      if (next) result.next = {block:next};
      return result;
    }
    let target = b.args[1];
    if (b.op === 'motor_to') {
      // Recognise the relative move only when the counter is for this motor.
      const origin = target?.op === 'plus' ? target.args[0] : null;
      if (origin?.op === 'degrees' && origin.args[0] === b.args[0]) {
        fields.MODE = 'relative';
        target = target.args[1];
      }
      // A plain angle, including 360, is already in degrees.
      if (target?.op === 'multiply' && target.args[1] === 360) {
        fields.UNIT = 'rotations';
        target = target.args[0];
      }
    }
    let {args} = b;
    // Match the Python writer. A literal or another "not" would be simplified
    // by the while menu and change the structure of an untouched lesson.
    const inner = b.op === 'until' && args[0]?.op === 'not' && args[0].args[0];
    if (inner?.op && inner.op !== 'not') {
      fields.MODE = 'while';
      args = [inner];
    }
    const defaults = Object.values(blocks[b.op].args);
    args.forEach((v,i) => {
      const name = 'A'+i;
      let d = defaults[i];
      if (b.op === 'motor_to' && i === 1) {
        v = target;
        if (fields.UNIT === 'rotations') d = 1;
      }
      if (Array.isArray(d) || isName(d)) fields[name] = v;
      else {
        const value = typeof v === 'object' ? d : v;
        const stops = untils.includes(b.op) && d === true && value !== v;
        inputs[name] = {shadow:stops || v === undefined ? touched :
          {type:'lit_'+typeof value, fields:{VALUE:String(value)}}};
        if (typeof v === 'object') inputs[name].block = encode(v);
      }
    });
    if (blocks[b.op].kind === 'hat') next = stack(b.body)?.block;
    else if (b.body?.length) inputs.BODY = stack(b.body);
    if (b.otherwise?.length) inputs.OTHER = stack(b.otherwise);
    const result = {type:'ev_'+b.op, fields, inputs};
    upgradeShadows(result);
    if (next) result.next = {block:next};
    return result;
  }
  function sequence(child) {
    const out = [];
    for (let b=child; b; b=b.getNextBlock()) out.push(decode(b));
    return out;
  }
  function decode(b) {
    if (!b) throw Error(t('socket'));
    if (b.type.startsWith('lit_')) {
      const v = b.getFieldValue('VALUE');
      // Python shows the name of a note. The older pitch and frequency blocks count with it.
      if (b.type === 'lit_note' && ['ev_note','ev_rhythm'].includes(b.getParent()?.type) &&
          Number.isInteger(Number(v)) && v >= 0 && v < 128) return noteName(Number(v)).replace('♯','#');
      if (['lit_number','lit_port','lit_note'].includes(b.type) || Symbols.isNumber(b.type)) return Number(v);
      return b.type === 'lit_boolean' ? v === 'true' : v;
    }
    const op = b.type.slice(3), {kind,args} = blocks[op];
    if (op === 'define') return {op, args:[b.own.name,b.own.params.join(', ')], body:sequence(b.getNextBlock())};
    if (OWN.includes(op)) return {op, args:[b.own.name,nest(b.own.params.map((_,i) => decode(b.getInputTargetBlock('V'+i))))]};
    const result = {op, args:Object.values(args).map((x,i) => {
      const name = 'A'+i;
      return Array.isArray(x) || isName(x) ? b.getFieldValue(name) : decode(b.getInputTargetBlock(name));
    })};
    if (op === 'wheels' && result.args[2] === 'normal') result.args.pop();
    if (op === 'motor_to') {
      const [port,amount] = result.args;
      const angle = b.getFieldValue('UNIT') === 'rotations' ? {op:'multiply', args:[amount,360]} : amount;
      result.args[1] = b.getFieldValue('MODE') === 'relative' ?
        {op:'plus', args:[{op:'degrees',args:[port]},angle]} : angle;
    }
    if (op === 'until' && b.getFieldValue('MODE') === 'while') {
      const [test] = result.args;
      // Python reads "while not x" as until and "while True" as forever.
      if (test === true) Object.assign(result,{op:'forever',args:[]});
      else result.args = [test === false ? true : test.op === 'not' ? test.args[0] : {op:'not',args:[test]}];
    }
    if (kind === 'hat') result.body = sequence(b.getNextBlock());
    if (['loop','branch'].includes(kind)) result.body = sequence(b.getInputTargetBlock('BODY'));
    if (kind === 'branch') result.otherwise = sequence(b.getInputTargetBlock('OTHER'));
    return music.expand(result);
  }
  function checkWorkspace() {
    // A previously saved workspace can contain state that the Python format
    // cannot express, including notes on reporters and disabled nested blocks.
    const all = workspace.getAllBlocks(false);
    if (all.some(b => !b.isEnabled())) throw Error(t('disabledBlock'));
    if (workspace.getTopComments().length || all.some(b => b.getCommentText() !== null))
      throw Error(t('blockComment'));
  }
  const restore = data => {
    B.serialization.workspaces.load(upgradeWorkspace(data,upgradeShadows),workspace);
    workspace.clearUndo();
    home();
  };
  // Whether a stored workspace opens here with nothing left out. Blockly refuses an unknown
  // block or input. It drops an unknown field or choice without a word, so look for each one.
  function reads(data) {
    const trial = new B.Workspace();
    try {
      // Check before upgrading. An upgrade may replace fields and connections entirely.
      function only(object,allowed) {
        if (!object || typeof object!=='object' || Array.isArray(object) ||
            !Object.keys(object).every(key=>allowed.includes(key))) throw Error('Unknown lesson data');
      }
      // Only read workspace parts used by this editor. A registered Blockly
      // serializer can accept future properties and silently omit them on save.
      only(data,['blocks','workspaceComments','variables']);
      function comment(note,extra) {
        only(note,['text','height','width','x','y',...extra]);
        for (const [key,value] of Object.entries(note)) {
          const expected=['text','id'].includes(key) ? 'string' :
            ['height','width','x','y'].includes(key) ? 'number' : 'boolean';
          if (typeof value!==expected) throw Error('Unknown comment data');
        }
      }
      for (const note of data.workspaceComments || [])
        comment(note,['id','collapsed','editable','movable','deletable']);
      for (const variable of data.variables || []) {
        only(variable,['name','type','id']);
        if (Object.values(variable).some(value=>typeof value!=='string')) return false;
      }
      if ('blocks' in data) {
        only(data.blocks,['languageVersion','blocks']);
        if ((data.blocks.languageVersion ?? 0)!==0 || !Array.isArray(data.blocks.blocks)) return false;
      }
      // Earlier versions stored a number that was too large as null. It opens with its first value.
      const isNumber = ({type}) => type==='lit_number' || Symbols.isNumber(type);
      const keys = new Set(['type','id','x','y','collapsed','deletable','movable','editable','enabled',
        'disabledReasons','inline','data','extraState','icons','fields','inputs','next']);
      everyBlock(data,block => {
        if (!Object.keys(block).every(key => keys.has(key))) throw Error('Unknown block data');
        // All lesson fields are scalar. Blockly would silently turn [5] into 5.
        for (const value of Object.values(block.fields || {}))
          if (!['string','number','boolean'].includes(typeof value) && !(value===null && isNumber(block)))
            throw Error('Unknown field value');
        if (block.icons) {
          only(block.icons,['comment']);
          if ('comment' in block.icons) comment(block.icons.comment,['pinned']);
        }
        if ('next' in block) only(block.next,['block']);
        for (const input of Object.values(block.inputs || {})) only(input,['block','shadow']);
        if (!block.extraState && ['ev_define','ev_call'].includes(block.type)) {
          const call=block.type==='ev_call';
          only(block.fields || {},call ? ['A0'] : ['A0','A1']);
          only(block.inputs || {},call ? ['A1'] : []);
        }
      });
      const copy = upgradeWorkspace(data,upgradeShadows);
      const ids = new Set();
      everyBlock(copy,block => {
        // An older file need not have IDs. Give the trial copy IDs so we can check its fields.
        block.id ||= B.utils.idGenerator.genUid();
        if (ids.has(block.id)) throw Error('Duplicate block ID');
        ids.add(block.id);
      });
      B.serialization.workspaces.load(copy,trial);
      let whole = true;
      everyBlock(copy,block => {
        const {id,fields,extraState}=block;
        // Blockly does not open a covered shadow until the child is lifted out.
        // Open it here too, before autosave can discard an unfamiliar choice.
        const b = trial.getBlockById(id) || B.serialization.blocks.append(block,trial);
        const own = b.saveExtraState?.() || {};
        if (!Object.keys(extraState || {}).every(key => key in own)) whole = false;
        for (const [name,value] of Object.entries(fields || {})) {
          const now = b.getFieldValue(name), field = b.getField(name);
          if (field && value===null && isNumber(block)) continue;
          // Earlier versions kept a name as the keyboard wrote it. The field now has one spelling for it.
          if (field instanceof B.registry.getClass(B.registry.Type.FIELD,'field_name') &&
              typeof value==='string' && now===value.normalize('NFKC')) continue;
          const numeric=typeof now==='number' && typeof value==='string' && value.trim() && now===Number(value);
          if (!field || value==null || (String(now)!==String(value) && !numeric)) whole = false;
        }
      });
      return whole;
    } catch { return false; }
    finally { trial.dispose(); }
  }
  // Stacks and values that hang under no event have no Python equivalent.
  const attached = b => blocks[b.type.slice(3)]?.kind === 'hat';
  const loose = () => workspace.getTopBlocks(true).filter(b => !attached(b));
  function markLoose(on) {
    const now = new Set(on ? loose() : []);
    for (const b of workspace.getAllBlocks(false)) b.getSvgRoot().classList.toggle('loose',now.has(b));
    return now.size;
  }
  // Follow a place in the program, such as [0,'body',2], to the block on screen.
  function blockAt(path) {
    let b = workspace.getTopBlocks(true).filter(attached)[path[0]];
    for (let i=1; b && i<path.length; i+=2) {
      b = blocks[b.type.slice(3)].kind === 'hat' ? b.getNextBlock() :
        b.getInputTargetBlock(path[i] === 'body' ? 'BODY' : 'OTHER');
      for (let n=path[i+1]; b && n; n--) b = b.getNextBlock();
    }
    return b;
  }
  // A block with symbols still has its full sentence: as a hint, in the menu of a long press and for screen readers.
  function speak(b) {
    const op = b.type.slice(3), value = name => {
      const field = b.getField(name);
      if (field) return field.getText();
      const child = b.getInputTargetBlock(name);
      if (!child) return '…';
      if (!child.type.startsWith('lit_')) return '('+say(child)+')';
      if (Symbols.isNumber(child.type)) return String(child.getFieldValue('VALUE')).replace(/^-/,'−');
      const text = child.getField('VALUE').getText();
      return op === 'motor_to' ? text.replace(/^-/,'−') : text;
    };
    return sentence(op).split(/(%\d+)/).reduce((line,part) => {
      const slot = /^%(\d+)$/.exec(part)?.[1];
      const text = slot ? value(op === 'motor_to' && slot > 3 ? ['UNIT','MODE'][slot-4] : 'A'+(slot-1)) : part;
      return (text.startsWith('°') ? line.trimEnd() : line)+text;
    },'')+(b.getFieldValue('SHIFT') ? ' '+b.getFieldValue('SHIFT') : '');
  }
  // The program as a list of what each block says, for a reader without the picture.
  function say(b) {
    if (pack().symbols[b.type.slice(3)]) return speak(b);
    // The other branch has its own row. Keep punctuation inside student text intact.
    const words = [];
    for (const input of b.inputList) {
      if (input.name === 'OTHER') continue;
      for (const field of input.fieldRow) {
        if (b.type === 'ev_define' && field instanceof B.FieldImage) continue;
        const text = field.getText();
        if (text) words.push(b.type === 'ev_define' ? text.replaceAll('\u200b','') : text);
      }
      if (input.type !== B.inputs.inputTypes.VALUE) continue;
      const child = input.connection.targetBlock();
      if (!child) words.push('…');
      else if (!child.type.startsWith('lit_')) words.push('('+say(child)+')');
      else {
        const text = say(child);
        words.push(b.type === 'ev_motor_to' && child.type === 'lit_number' ? text.replace(/^-/,'−') : text);
      }
    }
    return words.reduce((line,word) => {
      const space = line && !/[«„(]$/.test(line) && !/^[»“),°]/.test(word);
      return line+(space ? ' ' : '')+word;
    },'');
  }
  function outline() {
    const rows = [];
    function add(b,depth) {
      for (; b; b = b.getNextBlock()) {
        const {kind} = blocks[b.type.slice(3)];
        rows.push({id:b.id,depth,words:say(b)});
        for (const name of ['BODY','OTHER']) {
          const inner = b.getInputTargetBlock(name);
          if (name === 'OTHER' && kind === 'branch') rows.push({id:b.id,depth,words:t('else')});
          if (inner) add(inner,depth+1);
        }
      }
    }
    workspace.getTopBlocks(true).filter(attached).forEach(b => add(b,0));
    return rows;
  }
  function mark(target) {
    for (const b of workspace.getAllBlocks(false)) b.getSvgRoot().classList.toggle('problem',b === target);
    if (target) workspace.centerOnBlock(target.id,true);
  }
  return {
    commands, blockAt, outline, say, own,
    point(id) { mark(workspace.getBlockById(id)); },
    markProblem(path) { mark(path && blockAt(path)); },
    workspace, restore, reads, checkWorkspace, loose, markLoose,
    invalidTempo() {
      if (!workspace.getBlocksByType('ev_rhythm').length && !workspace.getBlocksByType('ev_rest').length)
        return null;
      return workspace.getBlocksByType('ev_tempo').find(b => {
        const value = b.getInputTargetBlock('A0');
        return value?.type === 'lit_number' && Number(value.getFieldValue('VALUE')) <= 0;
      });
    },
    showLoose() {
      const [first] = loose();
      markLoose(true);
      if (first) workspace.centerOnBlock(first.id);
    },
    home,
    resize() { B.svgResize(workspace); workspace.resize(); },
    // Measure and draw every block again once the page can be seen.
    away:() => away,
    redraw() {
      if (!seen()) return;
      this.resize();
      workspace.refreshTheme();
      for (const block of workspace.getAllBlocks(false)) for (const field of block.getFields()) field.forceRerender();
      if (away) home();
    },
    snapshot() {
      const data = B.serialization.workspaces.save(workspace);
      everyBlock(data,b => {
        if (b.type === 'ev_wheels' && b.fields?.A2 === 'normal') delete b.fields.A2;
      });
      return data;
    },
    load(program, keep=[]) {
      inputsOf = Object.fromEntries(program.filter(b => b.op === 'define').map(b => [b.args[0],names(b.args[1])]));
      const saved = program.map((b,i) => ({...encode(b), x:small() ? 15 : 55, y:70+i*40}));
      restore({blocks:{languageVersion:0,blocks:saved}});
      let y = 65;
      for (const b of workspace.getTopBlocks(true)) {
        b.moveBy(0, y-b.getRelativeToSurfaceXY().y);
        y += b.getHeightWidth().height+40;
      }
      for (const state of keep) {
        const b = B.serialization.blocks.append(state,workspace);
        const at = b.getRelativeToSurfaceXY();
        b.moveBy((small() ? 15 : 55)-at.x, y-at.y);
        y += b.getHeightWidth().height+40;
      }
      home();
      workspace.clearUndo();
    },
    read(skipLoose=false) {
      checkWorkspace();
      if (!skipLoose && loose().length) throw Error(t('loose'));
      return workspace.getTopBlocks(true).filter(attached).map(decode);
    }
  };
}
