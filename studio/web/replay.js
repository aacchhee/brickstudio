'use strict';
// A cursor over immutable observations. Stepping never invokes the lesson,
// the speaker, or any device API. All operations at the same instant belong together.
function playback(result, inputs, markers=[]) {
  const outputs=result.outputs || result.events, changes=result.changes || [];
  const times=new Set([0,result.seconds]);
  for (const [time] of [...outputs,...markers]) times.add(time);
  for (const [time,kind] of changes) if (kind!=='at') times.add(time);
  // Include actual sensor changes on the field, even during a long drive.
  let previousSensors='';
  for (const [time,{sensors}] of result.field || []) {
    const signature=JSON.stringify(sensors);
    if (signature!==previousSensors) times.add(time);
    previousSensors=signature;
  }
  for (const values of Object.values(inputs))
    if (Array.isArray(values)) for (const [time] of values) times.add(time);
  const stops=[...times].filter(t=>t>=0 && t<=result.seconds).sort((a,b)=>a-b);

  // The last available value is held until the next sample (including on a seek).
  function index(rows,time) {
    let lo=0,hi=rows.length;
    while (lo<hi) {
      const mid=(lo+hi)>>>1;
      if (rows[mid][0]<=time) lo=mid+1; else hi=mid;
    }
    return lo-1;
  }
  function step(time,way) {
    if (way>0) return stops.find(t=>t>time) ?? result.seconds;
    for (let i=stops.length-1;i>=0;i--) if (stops[i]<time) return stops[i];
    return 0;
  }
  let state, next, change, at;
  function reset() {
    next=change=at=0;
    state={screen:{}, printed:0, led:'off', speeds:{}, positions:{A:0,B:0,C:0,D:0}, ends:{},
      zeros:{}, variables:Object.create(null), active:new Map(), decisions:new Map(), ports:'BC', sign:1};
  }
  function advance(to) {
    for (const [port,speed] of Object.entries(state.speeds)) {
      const end=state.ends[port] ?? Infinity;
      state.positions[port]+=speed*10*Math.max(0,Math.min(to,end)-at);
      if (to>=end) delete state.speeds[port];
    }
    at=to;
  }
  function print(value) {
    const text=String(value);
    for (let i=0;i<Math.max(1,text.length);i+=22) {
      if (state.printed===12) {
        const moved={};
        for (const [key,entry] of Object.entries(state.screen)) {
          const [x,y,...rest]=key.split(',');
          if (!rest.length && +y>=10) moved[x+','+(y-10)]=entry;
        }
        state.screen=moved;
        state.printed--;
      }
      state.screen['0,'+(10*state.printed++)]=[text.slice(i,i+22),'normal'];
    }
  }
  function apply(event) {
    const [time,kind,...args]=event,[value,a,b,c]=args;
    advance(time);
    if (kind==='tone') state.tone=event;
    if (kind==='led') state.led=value;
    if (kind==='clear') { state.screen={}; state.printed=0; }
    if (kind==='print') print(value);
    if (kind==='line') state.screen[args.join(',')]=['','line'];
    if (kind==='pixel') state.screen[[value,a,value,a].join(',')]=['','line'];
    if (kind==='write'||kind==='draw') state.screen[a+','+b]=[String(value),c];
    if (kind==='image'||kind==='image_for') { state.screen={image:value}; state.printed=0; }
    if (kind==='move'||kind==='power') Array.from(value).forEach((port,i)=>{
      state.speeds[port]=a[i];
      state.ends[port]=b==null ? null : time+b;
    });
    if (kind==='stop') delete state.speeds[value];
  }
  let previous=0;
  function seek(time) {
    if (!state || time<previous) reset();
    previous=time;
    while (next<outputs.length && outputs[next][0]<=time) apply(outputs[next++]);
    while (change<changes.length && changes[change][0]<=time) {
      const row=changes[change++], [,kind,key,value,extra]=row;
      if (kind==='at') {
        if (value) state.active.set(key,{path:value,line:extra});
        else state.active.delete(key);
      }
      if (kind==='variable') state.variables[key]=value;
      if (kind==='zero') state.zeros[key]=value;
      if (kind==='wheels') { state.ports=key; state.sign=value; }
      if (kind==='test') {
        state.decisions.delete(String(key));
        state.decisions.set(String(key),row);
      }
    }
    // Integrate from the last motor event, never accumulate frame-rounding error.
    const positions={...state.positions}, speeds={...state.speeds}, prev=at;
    advance(time);
    const sensors={...result.observed};
    for (const [key,values] of Object.entries(inputs)) {
      if (result.missing?.includes(key)) continue;
      sensors[key]=Array.isArray(values) ? values[index(values,time)]?.[1] : values;
    }
    if (result.field?.length) Object.assign(sensors,result.field[index(result.field,time)][1].sensors);
    const done=time>=result.seconds;
    const frame={...state,time,done,sensors,last:outputs[next-1],row:Math.min(next,result.events.length)-1,
      active:new Map(state.active),decisions:new Map(state.decisions),zeros:{...state.zeros},
      variables:{...state.variables},screen:{...state.screen}};
    state.positions=positions;
    state.speeds=speeds;
    at=prev;
    if (done) Object.assign(frame,{screen:result.display,led:result.led,positions:result.angles,
      speeds:{},variables:result.variables});
    return frame;
  }
  return {stops,step,seek};
}
if (typeof module!=='undefined') module.exports=playback;
