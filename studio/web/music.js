// These blocks stand for steps that Python writes in another way.
// Sound shortcuts use ordinary assignments, note names and seconds in Python.
// Hidden blocks only open older programs. A note takes its name and its tuning without them.
// A quarter note is one beat. Each numerator below is 60 times the beat count.
function musicBlocks() {
  const lengths = {fourWhole:960, twoWhole:480, dottedWhole:360, whole:240, halfNote:120, quarter:60, eighth:30, sixteenth:15,
    thirtySecond:7.5, dottedHalf:180, dottedQuarter:90, dottedEighth:45};
  const choices = Object.keys(lengths);
  const action = (args,tip) => ({group:'Sound',kind:'action',args,tip});
  const specs = {
    // max() and min() are one block. More values are blocks inside each other.
    pick:{group:'Operators',kind:'value',args:{which:['most','least'],a:1,b:2},tip:'pickTip'},
    contains:{group:'Variables',kind:'bool',args:{value:1,name:'@scores'},tip:'containsTip'},
    find:{group:'Variables',kind:'value',args:{value:1,name:'@scores'},tip:'findTip'},
    tally:{group:'Variables',kind:'value',args:{which:['total','highest','lowest'],name:'@scores'},tip:'tallyTip'},
    tempo:action({bpm:120},'tempoTip'),
    tuning:action({hz:440},'tuningTip'),
    rhythm:action({note:'C4',length:choices},'tempoTip'),
    rest:action({length:choices},'tempoTip'),
    set_pitch:{...action({note:60},'pitchTip'),hidden:true},
    pitch:{group:'Sound',kind:'value',args:{},tip:'pitchTip',hidden:true},
    frequency:{group:'Sound',kind:'value',args:{note:69,tuning:440},tip:'frequencyTip',hidden:true}
  };
  const node = (op,...args) => ({op,args});
  const seconds = length => node('divide',lengths[length],node('variable','tempo_bpm'));
  // Equal temperament with a local A4 reference. Only the connected Hz input changes.
  const frequency = (pitch,hz) => node('round',node('multiply',hz,node('math','exp',
    node('divide',node('multiply',node('minus',pitch,69),node('math','ln',2)),12))));
  function expand(block) {
    const [a,b,c] = block.args;
    switch (block.op) {
      case 'pick': return node(a,b,c);
      case 'tally': return node(a,b);
      case 'math': return a === 'trunc' ? node('trunc',b) : block;
      case 'tempo': return node('set','tempo_bpm',a);
      case 'tuning': return node('set','a4_hz',a);
      case 'rhythm': return node('note',a,seconds(b));
      case 'rest': return node('wait',seconds(a));
      case 'set_pitch': return node('set','note_pitch',a);
      case 'pitch': return node('variable','note_pitch');
      case 'frequency': return frequency(a,b);
      default: return block;
    }
  }
  function shorten(block,parameters) {
    const {op,args:[a,b]} = block;
    if (op === 'most' || op === 'least') return node('pick',op,a,b);
    if (['total','highest','lowest'].includes(op)) return node('tally',op,a);
    if (op === 'trunc') return node('math','trunc',a);
    // A My Block parameter must remain visible and editable under its own name.
    if (['tempo_bpm','note_pitch','a4_hz'].some(name => parameters?.includes(name))) return block;
    if (op === 'set' && a === 'tempo_bpm') return node('tempo',b);
    if (op === 'set' && a === 'note_pitch') return node('set_pitch',b);
    if (op === 'set' && a === 'a4_hz') return node('tuning',b);
    if (op === 'variable' && a === 'note_pitch') return node('pitch');
    if (op === 'note' || op === 'wait') {
      const duration = op === 'note' ? b : a;
      if (duration?.op === 'divide' && duration.args[1]?.op === 'variable' &&
          duration.args[1].args[0] === 'tempo_bpm') {
        const length = choices.find(key => lengths[key] === duration.args[0]);
        if (length) return op === 'note' ? node('rhythm',a,length) : node('rest',length);
      }
    }
    if (op === 'round' && a?.op === 'multiply') {
      // Fold only the exact formula emitted above, including its rounding step.
      const [hz,factor] = a.args;
      const exponent = factor?.args?.[1];
      const difference = exponent?.args?.[0]?.args?.[0];
      const pitch = difference?.args?.[0];
      if (pitch !== undefined && JSON.stringify(block) === JSON.stringify(frequency(pitch,hz)))
        return node('frequency',pitch,hz);
    }
    return block;
  }
  return {specs,expand,shorten,lengths};
}

// The build checks these same menu choices and placeholders in every language.
if (typeof module !== 'undefined') module.exports = musicBlocks;
