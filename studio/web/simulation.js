'use strict';
// Replay the simulator's timestamped events locally. No serial or native bridge.
let playing=false, clockFrame, audio, oscillator;
function prepareAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state!=='running') audio.resume().catch(()=>{});
  } catch {} // A muted device still shows every cue.
}
function silence() {
  if (oscillator) oscillator.stop();
  oscillator=null;
}
function tone(hz,seconds,level) {
  silence();
  if (!audio || audio.state!=='running' || !hz || !(seconds>0) || !level) return;
  oscillator=audio.createOscillator();
  const gain=audio.createGain(),at=audio.currentTime;
  oscillator.frequency.value=hz;
  gain.gain.value=0;
  const edge=Math.min(.008,seconds/2);
  gain.gain.linearRampToValueAtTime(.001*level,at+edge);
  gain.gain.setValueAtTime(.001*level,at+seconds-edge);
  gain.gain.linearRampToValueAtTime(0,at+seconds);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(at);
  oscillator.stop(at+seconds);
}
function runState(on,badge) {
  playing=on;
  panel.classList.toggle('running',on);
  panel.querySelector('.badge').textContent=t(badge==='offline' && connected?'simulated':badge);
  const button=$('simulate'),label=t(on?'stopSim':'simulate');
  button.classList.toggle('stop',on);
  button.querySelector('b').textContent=on?'×':'▷';
  button.querySelector('span').textContent=label;
  button.title=label;
  button.setAttribute('aria-label',label);
  nameBarStop();
}

function simText(en,nb,ru,de) {
  return ({en,nb,ru,de})[language] || en;
}
let session;
function stopReplay() {
  if (!session) return;
  if (session.ended()) {
    // The result stays until the next run. Only its replay controls go.
    session=null;
    $('transport').hidden=true;
    SimLab.clear();
    return;
  }
  session.pause();
  session=null;
  runState(false,'offline');
  $('transport').hidden=true;
  SimLab.clear();
  $('cue').textContent=t('stoppedSim');
  drawScreen({'8,52':[t('stoppedSim'),'normal']});
  $('led').style.background='';
  $('events').querySelector('.current')?.classList.remove('current');
  status(t('stoppedSim'));
}
function replay(result,readings,markers) {
  const {seconds,events}=result, rows=$('events').querySelectorAll('.event');
  const notes=events.filter(e=>e[1]==='tone' && e[2]).map(e=>e[2]+' '+t('hz'));
  const caption=$('cue'),bar=$('timeline'),speed=$('simSpeed'),play=$('simPlay');
  const cursor=playback(result,readings,markers);
  let now=0,base=0,start,rate=Number(speed.value),current=-1,sounding;
  $('transport').hidden=caption.hidden=false;
  bar.max=seconds||1;
  bar.disabled=!seconds;
  bar.setAttribute('aria-label',simText('Time in the run','Tid i kjøringen','Время запуска','Zeit im Lauf'));
  $('events').scrollTop=0;
  function pause() {
    cancelAnimationFrame(clockFrame);
    silence();
    sounding=null;
    runState(false,'offline');
    play.title=play.ariaLabel=simText('Resume','Fortsett','Продолжить','Fortsetzen');
    play.querySelector('path').setAttribute('d','M6 3l14 9-14 9z');
  }
  function show(time) {
    now=Math.max(0,Math.min(seconds,time));
    const frame=cursor.seek(now),{done,led,screen,positions,row,last}=frame;
    if (current!==row) {
      rows[current]?.classList.remove('current');
      rows[row]?.classList.add('current');
      current=row;
    }
    if (playing && !done && frame.tone && frame.tone!==sounding) {
      sounding=frame.tone;
      const [at,,hz,length,level]=sounding;
      tone(hz,(Math.min(seconds,at+(length??seconds))-now)/rate,level);
    }
    if (done) pause();
    const label=done ? result.complete ? t('completed') :
      simText('Simulator time is up','Tiden i simulatoren er ute','Время симуляции истекло','Simulationszeit abgelaufen') :
      playing?t('running'):simText('Paused','Pause','Пауза','Pause');
    const message=done && result.programStop && result.complete ?
      simText('Program stopped the motors','Programmet stoppet motorene','Программа остановила моторы','Programm hat die Motoren gestoppt') : label;
    const cue=last ? eventLabel(last[1],last.slice(2)) : '';
    const heard=done && notes.length ? notes.slice(0,5).join(' → ')+(notes.length>5?' …':'') : '';
    caption.textContent=done ? heard||message : cue||label;
    $('simOutcome').textContent=message+(done && result.cleanup?.length?' · '+result.cleanup.join('')+' '+
      simText('switched off by simulator','slått av av simulatoren','выключены симулятором','vom Simulator ausgeschaltet'):'');
    $('simOutcome').classList.toggle('limited',done && !result.complete);
    $('simTime').textContent=now.toFixed(2)+' / '+seconds.toFixed(2)+' '+t('second');
    bar.value=now;
    $('simPrev').disabled=now<=0;
    $('simNext').disabled=done;
    drawScreen(Object.keys(screen).length ? screen : {
      '8,14':[label.slice(0,21),'bold'],
      '8,46':[(heard||cue||t('simulate')).slice(0,26),'normal'],
      '8,85':[$('simTime').textContent,'normal']
    });
    $('led').style.background=({red:'#f44554',green:'#14bd82',orange:'#f59928'})[led.split('_')[0]] || '';
    for (const [idx,span] of [...$('angles').querySelectorAll('span')].entries())
      span.textContent=Math.round(positions['ABCD'[idx]])+'°';
    SimLab.render(result,frame);
    if (!done && !playing) status(label);
    if (done) {
      runState(false,result.complete?'completed':'offline');
      status(t(result.complete?'finished':'limitReached'));
    }
  }
  function tick(time) {
    show(base+Math.max(0,time-start)*rate/1000);
    if (playing) clockFrame=requestAnimationFrame(tick);
  }
  function resume(from) {
    prepareAudio();
    pause();
    base=from;
    start=performance.now();
    play.title=play.ariaLabel=simText('Pause','Pause','Пауза','Pause');
    play.querySelector('path').setAttribute('d','M5 4h5v16H5zm9 0h5v16h-5z');
    runState(true,'running');
    status(t('running'));
    tick(start);
  }
  function seek(time) {
    pause();
    show(time);
  }
  session={pause,seek,ended:()=>!playing && now>=seconds,refresh:()=>show(now)};
  play.onclick=()=>playing ? seek(now) : resume(now>=seconds?0:now);
  $('simRestart').onclick=()=>resume(0);
  $('simPrev').onclick=()=>seek(cursor.step(now,-1));
  $('simNext').onclick=()=>seek(cursor.step(now,1));
  bar.oninput=()=>seek(Number(bar.value));
  speed.onchange=()=>{
    rate=Number(speed.value);
    if (playing) resume(now);
  };
  resume(0);
}
window.addEventListener('pagehide',stopReplay);
document.addEventListener('visibilitychange',()=>{ if (document.hidden && playing) stopReplay(); });
