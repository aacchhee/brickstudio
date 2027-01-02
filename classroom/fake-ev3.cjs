'use strict';
// An EV3 over Bluetooth for the browser tests. It answers only the commands that Brick Studio may send.
function fakeBluetooth() {
  const state = window.link={ports:[126,7,7,8,16,32,29,30],commands:[],starts:0,writes:0,tones:0,corrupt:false,file:[],pending:[],
    running:false,identifications:0,stops:0,stopChecks:0,monitors:0,overlaps:0};
  let mayStop=false;
  function respond(frame) {
    if (state.pending.length) {state.overlaps++;throw Error('overlapping serial exchanges');}
    const counter=frame.slice(2,4);
    const identified=mayStop;
    mayStop=false;
    let body;
    state.commands.push(frame[4]);
    if (frame[4]===0) {
      const size=frame[5]+256*(frame[6]&3);
      if (size===9 && state.dropBattery) {state.pending.push(null);return;}
      if (size===9) body=[2,0,0,0,0,0,0,0,0,93];
      else if (size===16) {
        const expected=[16,17,18,19,0,1,2,3].flatMap((address,i)=>[0x99,5,0,address,96+2*i,97+2*i]);
        if (frame.slice(7).join()!==expected.join()) throw Error('expected only GET_TYPEMODE');
        body=[2,...state.ports.flatMap(type=>[type,0])];
      }
      else if (size===0 && frame[7]===0x94 && frame[8]===1) {
        if (state.refuseTone) body=[4];
        else {
          state.tones++;
          state.holdingReply=state.holdTone;
          state.holdTone=false;
          body=[2];
        }
      }
      else if (size===0 && frame[7]===0x94 && frame[8]===0) {
        state.silenced=true;
        body=[2];
      }
      else if (size===0 && frame[7]===0x02) {
        const stop=[0x02,1,0xa3,0,15,0,0x94,0]; // Stop user slot, four motors and sound.
        if (!identified || frame.slice(7).join()!==stop.join()) throw Error('invalid lesson stop');
        state.stops++;
        state.running=false;
        body=[2];
      }
      else if (size===1) {
        const start=new TextDecoder().decode(Uint8Array.from(frame)).includes('Lesson.rbf');
        if (start) {state.starts++;state.poll=0;state.running=true;}
        body=[2,state.running||state.busySlot?16:64];
      } else if (size===6) {
        const idle=[0x0c,0x16,1,0x60,0xa9,0,15,0x61,
          ...[0,1,2,3].flatMap(port=>[0xa8,0,port,0x62+port,0x40])];
        if (frame.slice(7).join()!==idle.join() || state.running || state.busySlot) throw Error('expected stopped slot and four idle motors');
        state.stopChecks++;
        body=[2,64,0,0,0,0,0];
      } else if (size===8 && frame[7]===0xc5) {
        body=[2,112,23,0,0,...(state.full?[0,0,0,0]:[136,19,0,0])];
      } else if (size===8 || size===10) {
        if (state.busySlot) body=[2,16,1,0,0,0,0,0,0]; // The slot belongs to another program.
        else if (state.running && state.keepRunning) body=[2,16,1,0,0,73,0,0,0];
        else if (state.running && !state.backPressed && !state.poll++) body=[2,16,1,0,0,73,state.steps||3,0,1];
        else {state.running=false;body=[2,64,0,0,0,0,0,0,0];}
        if (size===8) {
          state.identifications++;
          mayStop=body[1]===16 && body[5]===73;
        } else {
          state.monitors++;
          state.holdingReply=state.holdRunningPoll && state.running;
          state.holdRunningPoll=false;
          body.push(0,0);
        }
      } else throw Error('unexpected direct command');
    } else {
      const code=frame[5];
      const text=at=>new TextDecoder().decode(Uint8Array.from(frame.slice(at,-1)));
      const read=data=>[8,data.length&255,data.length>>8,0,0,1,...data];
      let result;
      if (code===0x99) {
        let file=state.file.length?'0'.repeat(32)+' '+state.file.length.toString(16)+' Lesson.rbf\n':'';
        for (const [key,value] of Object.entries(state.recordings||{})) file+='0'.repeat(32)+' '+value.length.toString(16)+' '+key+'\n';
        result=read(Array.from(new TextEncoder().encode(text(8)==='../prjs'?'PyRBF/\n':file)));
      }
      else if (code===0x92 && text(10)==='../prjs/PyRBF/Lesson.rbf') result=[0,1];
      else if (code===0x93) {state.writes++;state.file=frame.slice(7);result=[8,1];}
      else if (code===0x94) result=read(state.recordings?.[text(8).split('/').pop()] || (state.corrupt?[0]:state.file));
      else throw Error('unexpected filesystem command');
      body=[3,code,...result];
    }
    const packet=Uint8Array.from([(body.length+2)&255,(body.length+2)>>8,...counter,...body]);
    state.pending.push(packet.slice(0,1),packet.slice(1,4),packet.slice(4));
  }
  const serial = new EventTarget();
  serial.requestPort = async opts => {
    if(opts.filters[0].bluetoothServiceClassId!==0x1101)throw Error('wrong service');
    if (state.refusePicker) throw new DOMException('No port selected','NotFoundError');
    if (state.denyPicker) throw new DOMException('Permission denied','NotAllowedError');
    state.poll=0;
    let dropped=false;
    const port={open(){if (state.refuseOpen) throw new DOMException('Offline test','NetworkError');},close(){state.closes=(state.closes||0)+1;},
      writable:{getWriter(){return {write(bytes){if (dropped) throw Error('serial disconnected');respond(Array.from(bytes));},abort(){},releaseLock(){}};}},
      readable:{getReader(){return {read:async()=>{
        if (state.holdingReply) await new Promise(resolve=>{
          state.releasePoll=()=>{state.releasePoll=null;state.holdingReply=false;resolve();};
        });
        const value=state.pending.shift();
        return dropped || !value ? {done:true} : {value};
      },cancel(){state.pending.length=0;state.releasePoll?.();},releaseLock(){}};}}
    };
    state.disconnect=()=>{
      dropped=true;
      const event=new Event('disconnect');
      Object.defineProperty(event,'target',{value:port});
      serial.dispatchEvent(event);
    };
    return port;
  };
  Object.defineProperty(navigator,'serial',{value:serial});
}
module.exports=fakeBluetooth;
