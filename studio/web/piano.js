const noteNames = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
// The octave changes at C. The blocks count the notes, people never see the number.
const noteName = midi => noteNames[midi%12]+(Math.floor(midi/12)-1);
function noteNumber(text) {
  const [,letter,accidental,octave] = /^([a-g])([#♯b♭]?)(-?\d)$/i.exec(text.trim()) || [];
  const midi = letter ? (Number(octave)+1)*12+noteNames.indexOf(letter.toUpperCase())+
    ({'#':1, '♯':1, b:-1, '♭':-1}[accidental.toLowerCase()] || 0) : NaN;
  return midi >= 0 && midi < 128 ? midi : NaN;
}

// A piano for every note socket. One key picks the note and plays it.
// With "Play a tune" each key also adds the next block, so a tune is one tap per note.
const Piano = (() => {
  const WHITE = [0,2,4,5,7,9,11];
  let workspace, trail = [], template, adding = false, length, base, shown, marked;
  const panel = () => $('piano');
  const make = (tag,className,text='') => Object.assign(document.createElement(tag),{className,textContent:text});
  // Undo can take the newest blocks away and redo can bring them back.
  const active = () => trail.map(id => workspace.getBlockById(id)).findLast(Boolean);
  const pitchField = block => {
    const shadow = block?.getInputTargetBlock('A0');
    return shadow?.type === 'lit_note' ? shadow.getField('VALUE') : null;
  };
  const lengthSlot = block => ({ev_rhythm:'A1',ev_rest:'A0'})[block?.type];
  const melodic = () => ['ev_rhythm','ev_note'].includes(template.type);
  // Preview literal settings before the note. Expressions need the simulator.
  function setting(type,name,fallback) {
    let block=active(), delta=0;
    while ((block=block?.getPreviousBlock())) {
      const variable=block.type==='ev_set' || block.type==='ev_change';
      if (block.type!==type && !(variable && block.getFieldValue('A0')===name)) continue;
      const input=block.getInputTargetBlock(variable?'A1':'A0');
      if (input?.type!=='lit_number') return fallback;
      delta+=Number(input.getFieldValue('VALUE'));
      if (block.type!=='ev_change') return delta>0 && Number.isFinite(delta) ? delta : fallback;
    }
    return fallback+delta>0 ? fallback+delta : fallback;
  }
  function tuning() {
    if (template.type!=='ev_frequency') return setting('ev_tuning','a4_hz',440);
    const input=active()?.getInputTargetBlock('A1');
    const hz=input?.type==='lit_number' && Number(input.getFieldValue('VALUE'));
    return hz>0 ? hz : 440;
  }
  const lengths=musicBlocks().lengths;
  function duration() {
    if (template.type==='ev_rhythm') return lengths[length]/setting('ev_tempo','tempo_bpm',120);
    if (template.type==='ev_note') {
      const input=active()?.getInputTargetBlock(active().type==='ev_wait'?'A0':'A1');
      if (input?.type==='lit_number') return Number(input.getFieldValue('VALUE'));
    }
    return .4;
  }
  const frequency = (midi,hz=tuning()) => Math.round(hz*2**((midi-69)/12));
  // The EV3 plays 250 to 10000 Hz.
  const playable = (midi,hz) => midi >= 0 && midi < 128 && frequency(midi,hz) >= 250 && frequency(midi,hz) <= 10000;
  async function sound(midi) {
    if (playing) return;
    const hz=frequency(midi), seconds=duration();
    prepareAudio();
    try { if (audio.state !== 'running') await audio.resume(); } catch { return; }
    if (!playing && !panel().hidden && Number.isFinite(seconds)) tone(hz,seconds,60);
  }
  function grouped(change) {
    const before = Blockly.Events.getGroup();
    if (!before) Blockly.Events.setGroup(true);
    try { return change(); } finally { Blockly.Events.setGroup(before); }
  }
  const save = block => Blockly.serialization.blocks.save(block,{addNextBlocks:false,saveIds:false});
  function insert(state,after) {
    const block = Blockly.serialization.blocks.append(state,workspace,{recordUndo:true});
    // Blockly moves the blocks that followed to the end of the new one.
    after.nextConnection.connect(block.previousConnection);
    trail.push(block.id);
    return block;
  }
  function noteState(midi) {
    const state = structuredClone(template);
    state.inputs.A0 = {shadow:{type:'lit_note',fields:{VALUE:midi}}};
    if (state.type === 'ev_rhythm') state.fields.A1 = length;
    return state;
  }
  const restState = () => template.type === 'ev_rhythm' ? {type:'ev_rest',fields:{A0:length}} :
    {type:'ev_wait',inputs:{A0:structuredClone(template.inputs.A1)}};
  function press(midi) {
    // Finish what was typed first. The key then decides.
    Blockly.WidgetDiv.hide();
    const block = active();
    if (!block) return close();
    sound(midi);
    grouped(() => {
      const field = pitchField(block);
      if (adding) insert(noteState(midi),block);
      else if (field) field.setValue(midi);
      else {
        insert(noteState(midi),block);
        block.dispose(true);
      }
    });
    update(true);
  }
  function choose(key) {
    Blockly.WidgetDiv.hide();
    length = key;
    const block = active();
    // While adding, the length belongs to the next key.
    if (!adding && lengthSlot(block)) grouped(() => block.setFieldValue(key,lengthSlot(block)));
    update();
  }
  function rest() {
    Blockly.WidgetDiv.hide();
    grouped(() => insert(restState(),active()));
    update(true);
  }
  function remove() {
    const block = active();
    if (!block || block.id === trail[0]) return;
    grouped(() => block.dispose(true));
    trail = trail.filter(id => workspace.getBlockById(id));
    update(true);
  }
  function button(className,text,label,press) {
    const el = make('button',className,text);
    el.type = 'button';
    if (label) el.title = el.ariaLabel = label;
    el.onclick = press;
    return el;
  }
  function group(className,label,...items) {
    const el = make('div',className);
    el.setAttribute('role','group');
    el.setAttribute('aria-label',label);
    el.append(...items);
    return el;
  }
  function build() {
    const modes = group('pianoMode',t('piano'),
      button('change',t('pianoChange'),'',() => { adding = false; length = active()?.getFieldValue(lengthSlot(active())) ?? length; update(); }),
      button('add',t('pianoAdd'),'',() => { Blockly.WidgetDiv.hide(); adding = true; update(); }));
    const typed = button('typed','',t('pianoType'),() => pitchField(active())?.type());
    const back = button('back','⌫',t('pianoRemove'),remove);
    const octaves = group('octaves',t('octave'));
    octaves.append(make('span','',t('octave')));
    const done = button('done','✓',t('pianoDone'),close);
    done.append(make('span','',' '+t('pianoDone')));
    const top = make('div','pianoTop');
    if (panel().contains($('undo'))) $('workbench').append($('undo').parentElement);
    top.prepend(modes);
    top.append(typed,back,octaves,done);
    // The button shows the number of the menu entry. Its full name is the hint.
    const lengths = group('lengths',t('noteLength'));
    for (const key of musicBlocks().specs.rest.args.length) {
      const el = button('',choice(key).split(' ')[0],choice(key),() => choose(key));
      el.dataset.length = key;
      lengths.append(el);
    }
    lengths.append(button('rest',t('pianoRest'),'',rest));
    const hint = make('div','tuneHint',t(template.type === 'ev_rhythm' ? 'tuneBeats' : 'tuneSeconds'));
    hint.setAttribute('role','status');
    panel().replaceChildren(top,lengths,hint,group('keys',t('piano')));
    panel().setAttribute('aria-label',t('piano'));
  }
  function drawKeys() {
    const hz=tuning(), range = [...Array(128).keys()].filter(midi=>playable(midi,hz));
    if (!range.length) {
      const octaves = panel().querySelector('.octaves');
      octaves.replaceChildren(octaves.firstChild);
      panel().querySelector('.keys').textContent = t('pianoRange');
      shown = null;
      return;
    }
    const lowest = Math.floor(range[0]/12)-1, highest = Math.floor(range.at(-1)/12)-1;
    if (!Number.isFinite(base)) base = lowest;
    base = Math.min(highest,Math.max(lowest,base));
    const box = panel().querySelector('.keys');
    const wide = Math.max(1,Math.min(3,Math.floor(box.clientWidth/330)));
    const key = [base,wide,lowest,highest,range[0],range.at(-1)].join();
    if (shown === key) return;
    shown = key;
    const octaves = panel().querySelector('.octaves');
    octaves.replaceChildren(octaves.firstChild);
    for (let i=lowest; i<=highest; i++) {
      const el = button('',String(i),t('octave')+' '+i,() => { base = i; drawKeys(); update(); });
      el.setAttribute('aria-pressed',String(i === base));
      octaves.append(el);
    }
    // One more C closes the last octave.
    const count = wide*7+1;
    box.style.setProperty('--count',count);
    box.replaceChildren();
    for (let offset=0, white=0; offset<=wide*12; offset++) {
      const midi = (base+1)*12+offset;
      const place = midi%12, black = !WHITE.includes(place);
      const el = button(black ? 'black' : 'white',place ? noteNames[place] : noteName(midi),noteName(midi));
      el.dataset.midi = midi;
      el.disabled = !playable(midi,hz);
      el.style.setProperty('--at',white);
      if (!black) white++;
      // Quick fingers overlap, and only the first of them makes a click.
      // A keyboard or a screen reader makes a click alone.
      el.onpointerdown = event => {
        if (event.button) return;
        press(midi);
      };
      el.onclick = event => { if (event.detail===0) press(midi); };
      box.append(el);
    }
  }
  function update(scroll=false) {
    const block = active();
    if (!block) return close();
    const field = pitchField(block), midi = field ? Number(field.getValue()) : null;
    if (lengthSlot(block) && !adding) length = block.getFieldValue(lengthSlot(block));
    const q = selector => panel().querySelector(selector);
    // Re-evaluate after rotation, when the floating buttons could cover a key.
    const top = q('.pianoTop'), history = $('undo').parentElement;
    if (document.documentElement.classList.contains('tiny')) {
      if (!top.contains(history)) top.insertBefore(history,q('.typed'));
    } else if (top.contains(history)) $('workbench').append(history);
    const rhythmic = template.type === 'ev_rhythm';
    q('.pianoMode').hidden = !melodic();
    q('.change').setAttribute('aria-pressed',String(!adding));
    q('.add').setAttribute('aria-pressed',String(adding));
    q('.typed').textContent = field ? field.getText() : t('pianoRest');
    q('.typed').disabled = !field;
    q('.tuneHint').hidden = q('.back').hidden = q('.rest').hidden = !adding;
    q('.back').disabled = block.id === trail[0];
    q('.lengths').hidden = !rhythmic && !adding;
    for (const el of panel().querySelectorAll('[data-length]')) {
      el.hidden = !rhythmic;
      el.setAttribute('aria-pressed',String(el.dataset.length === length));
    }
    drawKeys();
    for (const el of panel().querySelectorAll('[data-midi]'))
      el.setAttribute('aria-pressed',String(Number(el.dataset.midi) === midi));
    if (marked !== block) {
      marked?.getSvgRoot()?.classList.remove('tuned');
      block.getSvgRoot().classList.add('tuned');
      marked = block;
    }
    fit();
    if (scroll) reveal(block);
  }
  // The program gets the room above the piano.
  function fit() {
    const height = Math.ceil(panel().getBoundingClientRect().height)+'px', bench = $('workbench');
    if (bench.style.getPropertyValue('--piano') === height) return;
    bench.style.setProperty('--piano',height);
    editor.resize();
  }
  async function reveal(block) {
    await Blockly.renderManagement.finishQueuedRenders();
    if (panel().hidden || block.isDisposed()) return;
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
  const resized = new ResizeObserver(() => { if (!panel().hidden) update(); });
  function open(field) {
    const block = field.getSourceBlock()?.getParent();
    if (!block || block.isInFlyout) return;
    const again = !panel().hidden && workspace === block.workspace;
    if (!again) close();
    ({workspace} = block);
    trail = [block.id];
    template = save(block);
    length = block.type === 'ev_rhythm' ? block.getFieldValue('A1') : 'quarter';
    adding = again && adding && melodic();
    base = Math.floor(Number(field.getValue())/12)-1;
    shown = null;
    build();
    panel().hidden = false;
    $('workbench').classList.add('tuning');
    if (!again) {
      letTapPass(panel());
      workspace.getToolbox()?.clearSelection();
      workspace.addChangeListener(follow);
      resized.observe($('workbench'));
    }
    prepareAudio();
    update(true);
  }
  function close() {
    if (panel().hidden) return;
    if (!playing) silence();
    if (panel().contains($('undo'))) $('workbench').append($('undo').parentElement);
    panel().hidden = true;
    resized.disconnect();
    workspace.removeChangeListener(follow);
    marked?.getSvgRoot()?.classList.remove('tuned');
    marked = null;
    adding = false;
    $('workbench').classList.remove('tuning');
    $('workbench').style.removeProperty('--piano');
    if (!$('canvas').hidden) editor.resize();
  }
  window.addEventListener('keydown',event => { if (event.key === 'Escape' && !document.querySelector('dialog[open]')) close(); });
  return {open,close};
})();
