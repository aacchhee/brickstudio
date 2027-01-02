'use strict';
const entry = new URL(location.href);
window.addEventListener('DOMContentLoaded', () => {
  const tabs = document.querySelector('.panel-tabset .nav-tabs');
  if (tabs) tabs.after(siteLanguage,siteAI);
  // What is loading, or what went wrong, stands right after the guides.
  tabs?.append(siteState);
  if (tabs) new ResizeObserver(() => {
    document.documentElement.style.setProperty('--tabs', tabs.getBoundingClientRect().bottom+window.scrollY+'px');
  }).observe(tabs);
  if (entry.searchParams.get('view')==='guides') tabs?.querySelector('.nav-item:nth-child(2) .nav-link')?.click();
  const credits = document.getElementById('credits');
  document.addEventListener('keydown', e => { if (e.key==='Escape') credits.open=false; });
  document.addEventListener('click', e => { if (!credits.contains(e.target)) credits.open=false; });
});

// The language of the site's bar and of both same-origin frames stays in step.
const editorFrame=document.getElementById('studioFrame'),guideFrame=document.getElementById('buildFrame');
const labels={
  en:['Build guides','About Brick Studio','Brick Studio source','changes','Isolation worker','Manuals and redraws based on',
    'Brick Studio, the EV3 compiler, and the redesign and redrawing of the guides:','Andrey Chesnokov and his digital minions'],
  nb:['Byggeveiledninger','Om Brick Studio','Kildekode for Brick Studio','endringer','Isolasjonsmodul','Byggeveiledninger og nye tegninger basert på',
    'Brick Studio, EV3-kompilatoren og omarbeiding og nytegning av veiledningene:','Andrey Chesnokov og hans digitale minioner'],
  ru:['Инструкции','О Brick Studio','Исходный код Brick Studio','изменения','Модуль изоляции','Инструкции и новые иллюстрации по материалам',
    'Brick Studio, компилятор для EV3, переработка и перерисовка инструкций:','Андрей Чесноков и его цифровые миньоны'],
  de:['Anleitungen','Über Brick Studio','Quellcode von Brick Studio','Änderungen','Isolationsmodul','Anleitungen und neue Zeichnungen nach Vorlagen von',
    'Brick Studio, der EV3-Compiler sowie Überarbeitung und Neuzeichnung der Anleitungen:','Andrey Chesnokov und seine digitalen Minions']
};
const loading={
  en:['Loading the editor…','The editor could not load. Check the internet connection.','Reload Brick Studio'],
  nb:['Laster redigeringen …','Redigeringen kunne ikke lastes. Sjekk nettforbindelsen.','Last Brick Studio på nytt'],
  ru:['Загружается редактор…','Редактор не загрузился. Проверьте подключение к интернету.','Перезагрузить Brick Studio'],
  de:['Editor wird geladen …','Der Editor konnte nicht geladen werden. Prüfe die Internetverbindung.','Brick Studio neu laden']
};
const siteState=document.getElementById('siteState');
siteState.lastChild.onclick=()=>location.reload();
let heard=false;
function showState({text,failed,ready,reload}) {
  siteState.firstChild.textContent=siteState.title=text;
  siteState.className=failed ? 'failed' : ready ? 'ready' : '';
  siteState.hidden=!text;
  siteState.lastChild.hidden=!failed;
  siteState.lastChild.textContent=reload;
}
// An editor that arrives without its scripts can't explain itself.
document.getElementById('studioFrame').addEventListener('load',()=>setTimeout(()=>{
  if (!heard) showState({text:loading[current][1],failed:true,reload:loading[current][2]});
},1500));
// A page on this website can link to a robot program: ?program=/course/robot/car.py
// The editor opens it once it is ready. The address is cleaned then, so a reload keeps the student's own text.
let linked=null;
try {
  const program=new URL(entry.searchParams.get('program'),location.origin);
  if (entry.searchParams.has('program') && program.origin===location.origin && /\.py$/.test(program.pathname))
    linked=program.pathname;
} catch {}
function openLinked() {
  if (!linked) return;
  editorFrame.contentWindow.postMessage({studioProgram:linked},location.origin);
  linked=null;
  entry.searchParams.delete('program');
  history.replaceState(history.state,'',entry);
}
const siteLanguage=document.getElementById('siteLanguage');
// Paint the visible tab before updating a hidden editor or guide. Skip stale choices.
function syncLanguage(frame) {
  const studioLanguage=current;
  const send=()=>{
    if (current===studioLanguage) frame.contentWindow.postMessage({studioLanguage},location.origin);
  };
  if (frame.getClientRects().length) send();
  else requestAnimationFrame(()=>requestAnimationFrame(send));
}
siteLanguage.onchange=()=>{
  setLanguage(siteLanguage.value);
  try { localStorage.setItem('lesson-language',current); } catch {}
  for (const frame of [editorFrame,guideFrame]) syncLanguage(frame);
};
// The settings belong to the editor, where the questions are asked.
const siteAI=document.getElementById('siteAI');
siteAI.onclick=()=>{
  document.querySelector('.nav-tabs .nav-link').click();
  editorFrame.contentWindow.postMessage({studioAI:true},location.origin);
};
let current='en';
function setLanguage(id) {
  if (typeof id!=='string' || !Object.hasOwn(labels,id)) return;
  siteLanguage.value=current=document.documentElement.lang=id;
  siteLanguage.title={en:'Language',nb:'Språk',ru:'Язык',de:'Sprache'}[id];
  siteLanguage.setAttribute('aria-label',siteLanguage.title);
  siteAI.title=siteAI.ariaLabel={en:'AI settings',nb:'KI-innstillinger',ru:'Настройки ИИ',de:'KI-Einstellungen'}[id];
  const [guides,about,...links]=labels[id];
  document.querySelector('.nav-tabs .nav-item:nth-child(2) .nav-link').textContent=guides;
  document.querySelector('#credits summary').setAttribute('aria-label',about+' · '+links[0]);
  document.querySelector('#credits summary').title=links[0];
  guideFrame.title='EV3 · '+guides;
  ['sourceLabel','changesLabel','workerLabel','manualLabel','makerLabel','maker'].forEach((key,i)=>{
    document.getElementById(key).textContent=links[i];
  });
}
try {
  // On a slow network a language can be chosen before this script arrives. The latest choice counts.
  const {chosen}=siteLanguage.dataset, requested=chosen || entry.searchParams.get('lang');
  setLanguage(requested || localStorage.getItem('lesson-language'));
  if (chosen) for (const frame of [editorFrame,guideFrame]) syncLanguage(frame);
  if (requested && Object.hasOwn(labels,requested)) {
    localStorage.setItem('lesson-language',current);
    entry.searchParams.delete('lang');
    history.replaceState(history.state,'',entry);
  }
} catch {}
if (!heard) showState({text:loading[current][0]});
window.addEventListener('message',event=>{
  if (event.origin!==location.origin) return;
  if (event.source===editorFrame.contentWindow && event.data?.studioState) {
    heard=true;
    showState(event.data.studioState);
    if (event.data.studioState.ready) openLinked();
    return;
  }
  // The editor only reports its state. A language is chosen here or in the guides, never echoed back.
  if (event.source!==guideFrame.contentWindow) return;
  if (event.data?.guide==='compact') {
    document.documentElement.classList.toggle('compact-guide',event.data.active===true);
    return;
  }
  if (event.data?.guide==='close') {
    const editorTab=document.querySelector('.nav-tabs .nav-link');
    editorTab.click();
    editorTab.focus();
    return;
  }
  if (event.data?.guide!=='ready') setLanguage(event.data?.studioLanguage);
  syncLanguage(event.data?.guide==='ready' ? guideFrame : editorFrame);
});

function setConnectionSetup(state) {
  window.studioConnectionSetup = state;
  window.dispatchEvent(new Event('studio-connection-setup'));
}

// Pages cannot set the isolation headers needed by the synchronous serial bridge.
// Let the worker install the offline cache first. Never reload over student edits.
if ('serviceWorker' in navigator && isSecureContext) {
  const serviceWorker = navigator.serviceWorker;
  const retry = 'studio-isolation-reload';
  let touched = false;
  const mark = () => { touched = true; };
  for (const name of ['keydown','pointerdown','input','blur','studio-interaction']) {
    window.addEventListener(name,mark,{once:true,capture:true});
  }
  setConnectionSetup('preparing');
  serviceWorker.register('./coi-serviceworker.js').then(registration=>{
    const watch = () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener('statechange',()=>{
        if (worker.state==='redundant' && !registration.active)
          setConnectionSetup('blocked');
      });
    };
    watch();
    registration.addEventListener('updatefound',watch);
    return serviceWorker.ready;
  }).then(()=>{
    if (crossOriginIsolated) {
      setConnectionSetup('ready');
      try { sessionStorage.removeItem(retry); } catch {}
      return;
    }
    const failedReload = performance.getEntriesByType('navigation')[0]?.type==='reload';
    try {
      if (failedReload && sessionStorage.getItem(retry)) {
        setConnectionSetup('blocked');
        return;
      }
      setConnectionSetup('reload');
      if (window===top && !touched && !sessionStorage.getItem(retry)) {
        sessionStorage.setItem(retry,'1');
        location.reload();
      }
    } catch {
      setConnectionSetup('reload');
    } // If session storage is unavailable, keep the explicit reload action.
  }).catch(()=>setConnectionSetup('blocked'));
} else {
  setConnectionSetup('blocked');
}
