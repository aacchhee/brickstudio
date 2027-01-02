'use strict';
// Reject recognisable foreign formats, leaving Python mistakes editable.
function foreignLesson(text) {
  return /^\s*(?:<|%PDF-|PK\x03\x04)/.test(text) || text.includes('\0');
}
// The programs in a stored lesson. The open one stands at the top level, beside the list of tabs.
// Earlier versions kept that list under a key of its own, or had only one program.
function programsIn(text,earlier) {
  const {tabs,...open} = JSON.parse(text);
  const {list,current} = tabs || earlier || {list:[{name:'my_lesson.py',dirty:true}],current:0};
  if (!Number.isInteger(current) || current<0 || current>=list.length) throw Error('No open program');
  // A damaged background tab can still contain the only copy of a student's text.
  // Keep the entire record if splitting it would lose information.
  const only=(value,keys)=>value && Object.keys(value).every(key=>keys.includes(key));
  if (tabs && !only(tabs,['list','current'])) throw Error('Unknown tab data');
  return list.map((tab,i) => {
    if (!only(tab,['name','dirty','state']) || (i===current && tab.state!=null)) throw Error('Unknown tab');
    const state=i===current ? open : tab.state;
    if (!only(state,['python','code','blocks'])) throw Error('Unknown program');
    const {python=false,code='',blocks}=state;
    if (typeof tab.name !== 'string' || typeof python !== 'boolean' || typeof code !== 'string' ||
        !blocks || typeof blocks !== 'object' || Array.isArray(blocks)) throw Error('Not a program');
    return {name:tab.name,dirty:tab.dirty,current:i===current,state:{python,code,blocks}};
  });
}
const hasPrograms = text => /"(state|blocks|code)"\s*:/.test(text);
// Return the stored programs that this copy reads completely. Put each other one aside, unchanged
// and under a key of its own. The apps do the same with a lesson that stops their editor, see engine.js.
// Without room for that this throws, and the stored lesson stays where it is.
function sortPrograms(reads) {
  const text = localStorage.getItem('lesson-v1');
  const earlier = localStorage.getItem('lesson-tabs');
  const putAside = value => {
    let number = 1;
    for (let kept; (kept = localStorage.getItem('lesson-aside-'+number)) !== null; number++) if (kept === value) return;
    localStorage.setItem('lesson-aside-'+number,value);
  };
  let programs = [];
  try {
    programs = programsIn(text,JSON.parse(earlier));
  } catch {
    // A broken tab list from the two-key format can hold its own programs.
    // Offer those bytes too, even if the open lesson is missing or still works.
    if (hasPrograms(earlier)) putAside(earlier);
    if (text===null) return [];
    try { programs = programsIn(text); }
    catch { putAside(text); }
  }
  programs = programs.filter(({name,dirty,state}) => {
    const fits = reads(state.blocks);
    if (!fits) putAside(programs.length===1 && !localStorage.getItem('lesson-tabs') ?
      text : JSON.stringify({...state,tabs:{current:0,list:[{name,dirty}]}}));
    return fits;
  });
  if (!programs.length) localStorage.removeItem('lesson-v1');
  return programs;
}
// Say what was put aside. Offer it again once this copy can read it, and until then as a file.
// A stuck lesson could not be put aside. It is still in its old place, and nothing may replace it.
function installKept({stuck, reads, open, save}) {
  let rows = [];
  try {
    const keys = Object.keys(localStorage).filter(key => /^lesson-aside-\d+$/.test(key)).sort();
    if (stuck) {
      if (localStorage.getItem('lesson-v1')!==null) keys.push('lesson-v1');
      if (hasPrograms(localStorage.getItem('lesson-tabs'))) keys.push('lesson-tabs');
    }
    rows = keys.map(key => {
      const text = localStorage.getItem(key);
      let programs = [], fits = false;
      try { programs = programsIn(text); } catch {}
      // Reading may never end. The mark then stays, and the next start leaves this lesson closed.
      if (programs.length && !localStorage.getItem(key+'-reading')) try {
        localStorage.setItem(key+'-reading','1');
        fits = programs.every(({state}) => reads(state.blocks));
        localStorage.removeItem(key+'-reading');
      } catch { /* No room for the mark. Offer the file. */ }
      return {key,text,programs,fits};
    }).filter(({key,fits}) => fits || !localStorage.getItem(key+'-saved'));
  } catch {}
  function render() {
    const box = $('kept');
    box.hidden = !rows.length;
    box.replaceChildren(...rows.map(row => {
      const {key,text,programs,fits} = row, line = document.createElement('div');
      const words = document.createElement('p'), act = document.createElement('button'), close = document.createElement('button');
      const name = programs.map(program => program.name).join(', ') || 'my_lesson.py';
      const done = () => { rows = rows.filter(other => other !== row); render(); };
      words.textContent = t(fits ? 'keptBack' : 'keptAside',{name});
      act.className = 'act';
      act.textContent = t(fits ? 'keptOpen' : 'keptSave');
      act.onclick = action(async () => {
        if (!fits) {
          await save(programs[0]?.name || name,text);
          try { localStorage.setItem(key+'-saved','1'); } catch { /* It is offered again at the next start. */ }
        } else {
          // Only a program that is safe in the open lesson may leave its own place.
          if (!open(programs)) return;
          for (const end of ['','-saved','-reading']) localStorage.removeItem(key+end);
        }
        done();
      });
      close.className = 'close';
      close.textContent = '×';
      close.title = close.ariaLabel = t('dismiss');
      close.onclick = done;
      line.append(words,act,close);
      return line;
    }));
  }
  render();
  return {render,any:rows.length > 0};
}
// Several programs can be open. The editor shows one, and the others wait here with their own state.
function installFiles({programs, open, capture, persist, show, renamed}) {
  const bar = $('tabs');
  let current = Math.max(0,open);
  let list = programs.map(({name,dirty,state},i) => ({name,dirty,state:i === current ? undefined : state}));
  if (!list.length) list = [{name:'my_lesson.py', dirty:false}];
  function clean(text) {
    const name = text.replace(/\.py$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').trim().slice(0,60);
    return name && name+'.py';
  }
  function unused(name) {
    const stem = name.replace(/\.py$/,'');
    let next = name;
    for (let i=2; list.some(tab => tab.name === next); ++i) next = `${stem}_${i}.py`;
    return next;
  }
  function snapshot() {
    return {current,list:list.map((tab,i)=>({
      name:tab.name,dirty:tab.dirty,state:i===current ? undefined : tab.state
    }))};
  }
  function rename(tab,button) {
    const input = document.createElement('input');
    input.value = tab.name.replace(/\.py$/,'');
    input.maxLength = 60;
    input.setAttribute('aria-label',t('rename'));
    button.replaceWith(input);
    input.select();
    let done = false;
    const finish = keep => {
      if (done) return;
      done = true;
      const name = keep && clean(input.value);
      if (name && name !== tab.name) { tab.name = name; renamed(name); }
      render();
    };
    input.onblur = () => finish(true);
    input.onkeydown = event => {
      if (event.key === 'Enter' || event.key === 'Escape') { event.stopPropagation(); finish(event.key === 'Enter'); }
    };
  }
  function render() {
    if (!list[current].starter) persist();
    // One program needs no tabs, so beginners never see them.
    bar.hidden = list.length < 2;
    bar.setAttribute('aria-label',t('openFiles'));
    bar.replaceChildren(...list.map((tab,i) => {
      const item = document.createElement('span'), name = document.createElement('button'), close = document.createElement('button');
      item.className = 'tab';
      name.textContent = (tab.dirty ? '• ' : '')+tab.name;
      name.title = tab.dirty ? tab.name+' · '+t('unsaved') : tab.name;
      name.setAttribute('aria-label',name.title);
      if (i === current) {
        item.classList.add('current');
        name.setAttribute('aria-current','true');
        name.title += ' · '+t('rename');
      }
      name.onclick = () => { if (!busy) i === current ? rename(tab,name) : go(i); };
      close.className = 'closeTab';
      close.textContent = '×';
      close.title = close.ariaLabel = t('closeFile',{name:tab.name});
      close.onclick = () => { if (!busy) remove(i); };
      item.append(name,close);
      return item;
    }));
    bar.querySelector('.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function go(next) {
    list[current].state = capture();
    current = next;
    const {state} = list[current];
    delete list[current].state;
    show(state);
    render();
  }
  function remove(i) {
    if (list[i].dirty && !confirm(t('closeUnsaved',{name:list[i].name}))) return;
    if (i === current) go(i ? i-1 : 1);
    list.splice(i,1);
    if (i < current) --current;
    render();
  }
  return {
    render, snapshot,
    get name() { return list[current].name; },
    front(name) {
      const i = list.findIndex(tab => tab.name === clean(name));
      if (i >= 0 && i !== current) go(i);
      return i >= 0;
    },
    // Put a program in a tab of its own. An untouched single program gives up its place.
    add(name, fill, dirty=false) {
      name = clean(name) || 'my_lesson.py';
      if (!list[current].starter || list[current].dirty) {
        name = unused(name);
        list[current].state = capture();
        list.push({name});
        current = list.length-1;
      }
      list[current] = {name, dirty};
      fill();
      render();
    },
    // Change the text of the programs that wait in other tabs.
    async rewrite(change) {
      for (const {state} of list) if (state?.code) state.code = await change(state.code);
      if (!list[current].starter) persist();
    },
    starter() { list[current].starter = true; },
    touch() {
      delete list[current].starter;
      if (list[current].dirty) return;
      list[current].dirty = true;
      render();
    },
    saved(name, hasLooseBlocks=false) {
      delete list[current].starter;
      list[current].name = clean(name || '') || list[current].name;
      list[current].dirty = hasLooseBlocks;
      render();
    }
  };
}
