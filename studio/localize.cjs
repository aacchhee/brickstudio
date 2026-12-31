// Only the build reads YAML. Both apps ship the same validated strings and Blockly messages.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const YAML = require('yaml');

const python = ['../.venv/Scripts/python.exe','../.venv/bin/python'].find(s => fs.existsSync(s))
  || (process.platform === 'win32' ? 'python' : 'python3');
const command = "import json,sys; sys.path.insert(0,'..'); from studio.catalog import BLOCKS, GROUPS; print(json.dumps([BLOCKS,GROUPS]))";
const [blocks,groups] = JSON.parse(execFileSync(python,['-I','-c',command], {encoding:'utf8'}));
const Symbols = require('./web/symbols.js');
const music = require('./web/music.js')().specs;
const choices = new Set(['true','false','absolute','relative','trunc','until','while']);
for (const spec of Object.values({...blocks,...music})) {
  for (const d of Object.values(spec.args)) if (Array.isArray(d)) d.forEach(x => choices.add(x));
}
const names = {en:'English', nb:'Norsk bokmål', ru:'Русский', de:'Deutsch'};
const packs = {}, messages = {};
const keys = obj => Object.keys(obj).sort();
const placeholders = text => (text.match(/%\d+|\{\w+\}/g) || []).sort();
// The motor target block also has unit and reference-point dropdowns, and a loop one for until or while.
const editorFields = {motor_to:2,until:1};
function validate(pack, id, base) {
  for (const [name,spec] of Object.entries(music)) {
    assert.ok(pack.ui[name] && pack.ui[spec.tip],id+'/ui/'+name);
    assert.deepEqual(placeholders(pack.ui[name]),keys(spec.args).map((_,i) => '%'+(i+1)),id+'/ui/'+name);
  }
  for (const {heading} of Object.values(blocks)) if (heading) assert.ok(pack.ui[heading],id+'/ui/'+heading);
  // A missing unit can make two different readings look like the same number.
  const units = {
    '%':['motor_at','motor_to','motor_speed','motor_start_at','motor_power','speed','move_speed',
      'drive','start_drive','drive_until','motor_until','volume','light_is','reflection','ambient_is','ambient'],
    '°':['degrees','when_angle','wait_angle','angle_is','angle'],
    '°C':['temperature'],
    [id === 'ru' ? '°/с' : '°/s']:['gyro_rate']
  };
  for (const [unit,ops] of Object.entries(units)) {
    for (const op of ops) for (const label of [pack.blocks[op],pack.symbols[op]]) {
      // A slot for speed shows its own unit.
      if (!label || (unit === '%' && label === pack.symbols[op] && Symbols.slots[op])) continue;
      assert.ok(label.replace(/%\d+/g,'').includes(unit),id+'/'+op+' needs '+unit);
    }
  }
  for (const op of ['tank','start_tank'])
    assert.equal(pack.blocks[op].match(/%(?!\d)/g)?.length,2,id+'/'+op+' needs two speeds in %');
  for (const [op,label] of Object.entries(pack.symbols))
    for (const [,name] of label.matchAll(/\{(\w+)\}/g)) assert.ok(Symbols.THINGS[name],id+'/symbols/'+op+' has no symbol '+name);
  const schema = {groups, blocks, legend:{...Symbols.THINGS,...Symbols.draw}, symbols:base.symbols, choices:Object.fromEntries([...choices].map(k => [k,true])), ui:base.ui};
  assert.deepEqual(keys(pack),keys(schema),id);
  for (const group of keys(schema)) {
    assert.deepEqual(keys(pack[group]),keys(schema[group]),id+'/'+group);
    for (const [key,text] of Object.entries(pack[group])) {
      const path = id+'/'+group+'/'+key;
      assert.ok(typeof text === 'string' && text.trim(),path);
      const signature = blocks[key] || music[key];
      const required = ['blocks','symbols'].includes(group) ?
        Array.from({length:keys(signature.args).length+(editorFields[key] || 0)},(_,i) => '%'+(i+1)) :
        placeholders(base[group][key]);
      if (group === 'symbols') required.push(...placeholders(base.symbols[key]).filter(name => name.startsWith('{')));
      assert.deepEqual(placeholders(text),required.sort(),path);
    }
  }
}
for (const id of keys(names)) {
  packs[id] = YAML.parse(fs.readFileSync('locales/'+id+'.yml','utf8'));
  messages[id] = require('./node_modules/blockly/msg/'+id+'.js');
}
for (const id of keys(names)) validate(packs[id],id,packs.en);

module.exports = function stage(dist) {
  fs.writeFileSync(dist+'/languages.js',
    'const Languages='+ JSON.stringify({names,packs,messages})+';\n');
  const ui = Object.fromEntries(keys(names).map(id => [id,packs[id].ui]));
  fs.writeFileSync(dist+'/ui.json',JSON.stringify(ui));
  console.log(keys(names).length+' languages checked against '+keys(blocks).length+' block signatures');
};
module.exports.python = python;
