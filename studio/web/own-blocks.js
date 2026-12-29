// My Blocks. A student names a block and its inputs, and gets a rainbow block with one
// slot for each input. In Python it is a function: def greet(name, times).
const OWN = ['define','call','result'];
const names = text => text.split(',').map(s => s.trim()).filter(Boolean);
// The program keeps several inputs as nested pairs. The block shows them side by side.
const spread = v => typeof v === 'object' && v.op === 'args' ? v.args.flatMap(spread) : [v];
const nest = values => !values.length ? '' : values.length === 1 ? values[0] :
  {op:'args',args:[values[0],nest(values.slice(1))]};
// A phrase becomes a Python name. An unusable one becomes empty.
const RESERVED = new Set(('False None True and as assert async await break class continue def del elif else except '+
  'finally for from global if import in is lambda nonlocal not or pass raise return try while with yield '+
  'robot range _ lesson studio math random time abs bool float int len list max min pow print round str sum').split(' '));
function pythonName(text) {
  const name = text.normalize('NFKC').trim().replace(/[\s-]+/g,'_');
  return /^[\p{L}_][\p{L}\p{M}\p{N}_]*$/u.test(name) && name.length <= 32 && !RESERVED.has(name) ? name : '';
}

// Every block of a saved workspace, with the shadows that wait under other blocks.
function everyBlock(data,look) {
  function visit(b) {
    for (; b; b=b.next?.block) {
      look(b);
      for (const input of Object.values(b.inputs || {})) { visit(input.block); visit(input.shadow); }
    }
  }
  (data.blocks?.blocks || []).forEach(visit);
}

// Upgrade saved numeric sensor ports and older My Blocks on a copy of the workspace.
function upgradeWorkspace(data,portMenu) {
  // Use the same JSON format as the lesson store. Some engines exhaust
  // the structured-clone stack on long chains of consecutive blocks.
  const copy = JSON.parse(JSON.stringify(data)), known = {};
  // Only flatten the plain pairs used by the earlier editor. Anything else
  // must stay in the original file, including a covered input we cannot read.
  function plain(value,keys) {
    if (Object.keys(value).some(key=>!keys.includes(key))) throw Error('Unknown argument data');
  }
  function parts(input,empty=false,placeholder='Hi') {
    const {block,shadow}=input;
    if (!empty && block?.type!=='ev_args') return [input];
    if (shadow) {
      plain(shadow,['type','id','fields']);
      plain(shadow.fields || {},['VALUE']);
      // The call started with “Hi”. Each pair started with the numbers 1 and 2.
      const type=typeof placeholder==='string' ? 'lit_string' : 'lit_number';
      if (shadow.type!==type || shadow.fields?.VALUE!==placeholder)
        throw Error('Unknown argument placeholder');
    }
    if (empty) {
      if (block) throw Error('Unexpected argument');
      return [];
    }
    plain(block,['type','id','inputs']);
    plain(block.inputs || {},['A0','A1']);
    return ['A0','A1'].flatMap((key,i)=>parts(block.inputs?.[key] || {},false,i+1));
  }
  everyBlock(copy,b => {
    portMenu(b);
    if (b.type !== 'ev_define') return;
    if (!b.extraState) {
      b.extraState = {name:b.fields?.A0 || 'greet', params:names(b.fields?.A1 || '')};
      delete b.fields;
    }
    known[b.extraState.name] = b.extraState.params;
  });
  everyBlock(copy,b => {
    if (b.type !== 'ev_call' || b.extraState) return;
    const name = b.fields?.A0 || 'greet', input = b.inputs?.A1 || {}, params = known[name];
    const slots = parts(input,params?.length===0);
    b.extraState = {name, params:slots.map((_,i) => params?.[i] || '')};
    b.inputs = Object.fromEntries(slots.map((slot,i) => ['V'+i,slot]));
    delete b.fields;
  });
  return copy;
}

function defineOwnBlocks(blocks) {
  const colour = '#7a3fb0';
  // Room for a finger.
  Object.assign(Blockly.FlyoutButton,{TEXT_MARGIN_X:16,TEXT_MARGIN_Y:10});
  const shape = {
    saveExtraState() { return structuredClone(this.own); },
    // Undo also hands over the plain numbers and texts, which no other event remembers.
    loadExtraState({name,params,literals}) { this.own = {name,params:[...params]}; this.draw(literals); }
  };
  const pencil = 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" '+
    'fill="none" stroke="white" stroke-width="2.4" stroke-linejoin="round"><path d="M4 20l1-5L16 4l4 4L9 19z"/></svg>');
  for (const op of OWN.filter(op => blocks[op])) {
    const type = 'ev_'+op;
    delete Blockly.Blocks[type];
    Blockly.Blocks[type] = {...shape,
      init() {
        this.own = {name:'greet',params:[]};
        this.setColour(colour);
        this.setInputsInline(true);
        if (op === 'result') this.setOutput(true,null);
        else {
          this.setNextStatement(true,null);
          if (op === 'call') this.setPreviousStatement(true,null);
        }
        this.getSvgRoot?.().classList.add('rainbow');
        this.draw();
      },
      draw(literals=[]) {
        for (const input of [...this.inputList]) this.removeInput(input.name);
        const {name,params} = this.own;
        if (op === 'define') {
          const row = this.appendDummyInput('HEAD').appendField(t('ownDefine')).appendField(name.replaceAll('_','_\u200b'));
          for (const param of params) row.appendField(new Blockly.FieldLabel('('+param+')','ownInput'));
          if (!this.isInFlyout) row.appendField(new Blockly.FieldImage(pencil,22,22,t('ownEdit'),
            () => this.workspace.ownBlocks?.edit(this)));
          return;
        }
        this.appendDummyInput('HEAD').appendField(name);
        params.forEach((param,i) => {
          const slot = this.appendValueInput('V'+i);
          if (param) slot.appendField(param);
          slot.connection.setShadowState(literals[i] || {type:'lit_number',fields:{VALUE:'1'}});
        });
      }
    };
  }
}

function installOwnBlocks(workspace,blocks) {
  const definitions = () => workspace.getBlocksByType('ev_define',true);
  const under = root => root.getDescendants(false);
  const gives = b => blocks.result && under(b).some(x => x.type === 'ev_return');
  const slots = params => Object.fromEntries(params.map((_,i) => ['V'+i,{shadow:{type:'lit_number',fields:{VALUE:'1'}}}]));

  workspace.registerButtonCallback('MAKE_BLOCK',() => ask());
  workspace.registerToolboxCategoryCallback('OWN',() => {
    const rows = [{kind:'button',text:t('ownMake'),callbackKey:'MAKE_BLOCK'}];
    for (const b of definitions()) {
      const {name,params} = b.own;
      rows.push({kind:'block',type:gives(b) ? 'ev_result' : 'ev_call',extraState:{name,params:[...params]},inputs:slots(params)});
      for (const param of params) rows.push({kind:'block',type:'ev_variable',fields:{A0:param}});
    }
    if (blocks.return && definitions().length)
      rows.push({kind:'block',type:'ev_return',inputs:{A0:{shadow:{type:'lit_number',fields:{VALUE:'1'}}}}});
    if (!definitions().length) rows.push({kind:'label',text:t('ownHint')});
    return rows;
  });

  // Change a block and everything that uses it, as one step for Undo.
  function reshape(b,own,moved) {
    const uses = b.type !== 'ev_define', slots = uses ? b.own.params.map((_,i) => b.getInput('V'+i).connection) : [];
    const children = slots.map(slot => {
      const child = slot.targetBlock();
      if (!child || child.isShadow()) return null;
      child.unplug();
      return child;
    });
    const literals = slots.map(slot => slot.getShadowState(true));
    const before = JSON.stringify({...b.own,literals}), after = {...own,literals:moved.map(from => literals[from])};
    b.loadExtraState(after);
    Blockly.Events.fire(new (Blockly.Events.get(Blockly.Events.BLOCK_CHANGE))(b,'mutation',null,before,JSON.stringify(after)));
    if (!uses) return;
    moved.forEach((from,i) => {
      if (children[from]) b.getInput('V'+i).connection.connect(children[from].outputConnection);
    });
    // The value of an input that is gone stays beside the program.
    children.forEach((child,i) => { if (child && !moved.includes(i)) child.bumpNeighbours(); });
  }
  function apply(b,name,rows) {
    const old = b.own, own = {name,params:rows.map(row => row.name)}, moved = rows.map(row => row.from);
    const renamed = new Map(rows.filter(row => row.from !== undefined).map(row => [old.params[row.from],row.name]));
    Blockly.Events.setGroup(true);
    try {
      for (const x of under(b)) {
        const field = ['ev_variable','ev_set','ev_change'].includes(x.type) && x.getField('A0');
        if (field && renamed.has(field.getValue())) field.setValue(renamed.get(field.getValue()));
      }
      for (const x of workspace.getAllBlocks(false))
        if (['ev_call','ev_result'].includes(x.type) && x.own.name === old.name) reshape(x,structuredClone(own),moved);
      reshape(b,own,moved);
    } finally { Blockly.Events.setGroup(false); }
  }
  function add(name,rows) {
    Blockly.Events.setGroup(true);
    try {
      const b = Blockly.serialization.blocks.append({type:'ev_define',extraState:{name,params:rows.map(row => row.name)}},workspace,
        {recordUndo:true});
      const others = workspace.getTopBlocks(false).filter(x => x !== b);
      // Beside the program, where neither of the two can grow into the other.
      const right = Math.max(0,...others.map(x => x.getBoundingRectangle().right));
      const top = Math.min(...others.map(x => x.getBoundingRectangle().top),others.length ? Infinity : 65);
      const at = b.getRelativeToSurfaceXY();
      b.moveBy(right+(innerWidth < 710 ? 40 : 180)-at.x,top-at.y);
      workspace.scrollBoundsIntoView(b.getBoundingRectangle());
    } finally { Blockly.Events.setGroup(false); }
  }

  // One small window makes a block and changes it later. The last line shows the same thing in Python.
  function ask(b) {
    const dialog = $('own'), name = $('ownName'), list = $('ownInputs');
    workspace.getToolbox().clearSelection();
    $('ownTitle').textContent = t(b ? 'ownEdit' : 'ownMake');
    $('ownNameLabel').textContent = t('ownName');
    $('ownAdd').textContent = '+ '+t('ownAdd');
    $('ownCancel').textContent = t('cancel');
    $('ownDone').textContent = t('ownDone');
    const taken = new Set(definitions().filter(x => x !== b).map(x => x.own.name));
    const read = () => [...list.children].map(row => ({name:pythonName(row.querySelector('input').value),
      from:row.dataset.from === undefined ? undefined : Number(row.dataset.from)}));
    function check() {
      const label = pythonName(name.value), rows = read(), inputs = rows.map(row => row.name);
      const clash = Object.hasOwn(blocks,label) && label !== b?.own.name;
      const key = !name.value.trim() ? '' : !label || clash ? 'ownBadName' : taken.has(label) ? 'ownTaken' :
        inputs.some((x,i) => !x && list.children[i].querySelector('input').value.trim()) ? 'ownBadName' :
        new Set(inputs.filter(Boolean)).size < inputs.filter(Boolean).length ? 'ownSame' : '';
      $('ownNote').textContent = key ? t(key) : '';
      $('ownPython').textContent = 'def '+(label || '…')+'('+inputs.map(x => x || '…').join(', ')+'):';
      $('ownDone').disabled = Boolean(key) || !label || inputs.includes('');
      $('ownAdd').disabled = inputs.length >= 24;
    }
    function row(value='',from) {
      const el = document.createElement('div'), input = document.createElement('input'), gone = document.createElement('button');
      input.value = value;
      input.maxLength = 32;
      input.setAttribute('aria-label',t('ownInput'));
      input.placeholder = t('ownInput');
      input.autocomplete = 'off';
      gone.type = 'button';
      gone.textContent = '×';
      gone.title = gone.ariaLabel = t('ownRemove');
      gone.onclick = () => { el.remove(); check(); $('ownAdd').focus(); };
      if (from !== undefined) el.dataset.from = from;
      el.append(input,gone);
      list.append(el);
      return input;
    }
    name.value = b?.own.name || '';
    list.replaceChildren();
    b?.own.params.forEach((param,i) => row(param,i));
    $('ownAdd').onclick = () => { row().focus(); check(); };
    dialog.oninput = check;
    dialog.returnValue = 'cancel';
    dialog.onclose = () => {
      if (dialog.returnValue !== 'done' || $('ownDone').disabled) return;
      const label = pythonName(name.value), rows = read();
      if (b) apply(b,label,rows);
      else add(label,rows);
    };
    check();
    dialog.showModal();
    name.focus();
  }
  return workspace.ownBlocks = {edit:ask, make:() => ask()};
}
