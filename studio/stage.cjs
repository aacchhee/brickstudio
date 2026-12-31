// Prepare exactly the same local web assets and compiler for both shells.
const fs = require('node:fs'), path = require('node:path');
const {execFileSync} = require('node:child_process');
process.chdir(__dirname);
const dist = 'dist/editor', native = 'dist/native-editor', modules = '../android/generated';
for (const dir of [dist, native, modules]) {
  fs.rmSync(dir, {recursive: true, force: true});
  fs.mkdirSync(dir, {recursive: true});
}
fs.cpSync('web', dist, {recursive: true});
fs.copyFileSync('../LICENSE', dist+'/AGPL-3.0.txt');
for (const file of ['NOTICE','GPL-3.0.txt','ev3-dc-notice.txt'])
  fs.copyFileSync('../'+file,dist+'/'+file);
// One local script also works from file URLs inside the native apps.
require('esbuild').buildSync({
  entryPoints:['python-editor.js'], bundle:true, minify:true, format:'iife',
  globalName:'PythonEditor', outfile:dist+'/python-editor.js',
  loader:{'.ttf':'dataurl'},legalComments:'eof'
});
for(const file of ['LICENSE','ThirdPartyNotices.txt'])
  fs.copyFileSync('node_modules/monaco-editor/'+file,dist+'/Monaco-'+file);
const base = 'node_modules/blockly/';
// Keep the licence with the vendored runtime in both build outputs.
const apache = fs.readFileSync('node_modules/xml-name-validator/LICENSE.txt','utf8');
if (!apache.includes('Apache License') || !apache.includes('END OF TERMS AND CONDITIONS'))
  throw Error('Missing Apache licence');
fs.writeFileSync(dist+'/Blockly-LICENSE.txt',
  'Blockly 12.3.1, https://github.com/google/blockly\n\n'+apache);
require('./localize.cjs')(dist);
const modelProfiles = require('./stage-dependencies.cjs')();
require('./guides/stage.cjs')(dist);
const yaml = require('yaml');
const catalogue = JSON.parse(fs.readFileSync('guides/catalogue.json','utf8'));
const guideLabels = yaml.parse(fs.readFileSync('guides/labels.yml','utf8'));
const variants = yaml.parse(fs.readFileSync('guides/lessons/variants.yml','utf8'));
for (const id of fs.readdirSync('guides/own').filter(id=>id!=='parts').sort()) {
  const model=JSON.parse(fs.readFileSync('guides/own/'+id+'/model.json','utf8'));
  if (model.variantOf) catalogue.find(item=>item.id===model.variantOf).profiles.push({...model,id});
  else if (!model.designer) catalogue.push({id,profiles:[{...model,id}]});
}
const names = profile => guideLabels[profile.id] || Array(4).fill(profile.name);
const modelRoot = path.resolve('..', process.env.EV3_MODELS_SOURCE || '.deps/ev3-models');
const simulations = require('./profiles.cjs')(path.join(modelRoot,'robots'));
const wiring = catalogue.flatMap(({profiles})=>profiles.map(({id,ports,optional,drive})=>({
  id,ports,optional,simulation:simulations.get(id),drive:modelProfiles.get(id)?.drive ?? drive,front:modelProfiles.get(id)?.front,
  names:names(profiles[0]).map((name,index)=>variants[id] ? name+' · '+variants[id].name[index] : name)
})));
for (const id of simulations.keys()) {
  if (!wiring.some(row=>row.id===id)) throw Error('No guide for simulator profile '+id);
}
console.log(simulations.size+' simulation profiles checked against model wiring');
fs.writeFileSync(dist+'/port-profiles.js','const PortProfiles='+JSON.stringify(wiring)+';\n');
execFileSync(require('./localize.cjs').python,['-I','ctm.py',dist],{stdio:'inherit'});
for (const file of ['blockly_compressed.js']) {
  fs.copyFileSync(base + file, path.join(dist, path.basename(file)));
}
fs.cpSync(base+'media', dist+'/media', {recursive: true,
  filter: file => !/\.(mp3|ogg|wav)$/.test(file)});
const webOnly = new Set(['build.html','proprietary.html','illustrations','sources.json']);
// Existing installations validate an exact asset list before accepting an
// editor update. Keep the new sources separate for the web and concatenate
// them under the established native asset names.
const vendor = 'vendor/jsxgraph/';
for (const [name, digest] of Object.entries(require('./'+vendor+'sources.json').sha256)) {
  const bytes = fs.readFileSync(vendor+name);
  if (require('node:crypto').createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('Review the JSXGraph source and licence before updating '+name);
  fs.writeFileSync(dist+'/'+name,bytes);
}
const simScripts=['jsxgraphcore.js','robot-field.js','replay.js','scenarios.js','field.js','wheels.js','lab.js'];
const simStyles=['jsxgraph.css','simulator.css','scenarios.css','field.css'];
for (const name of [...simScripts,...simStyles]) webOnly.add(name);
fs.cpSync(dist, native, {recursive:true,
  filter:file=>!webOnly.has(path.relative(dist,file).split(path.sep)[0])});
fs.copyFileSync('native-guides.js',native+'/guides.js');
fs.copyFileSync('offline-guides.js',native+'/offline-guides.js');
let page = fs.readFileSync(native+'/index.html','utf8');
for (const name of simScripts) {
  fs.appendFileSync(native+'/simulation.js','\n;\n'+fs.readFileSync(dist+'/'+name,'utf8'));
  page=page.replace('<script defer src="'+name+'"></script>','');
}
for (const name of simStyles) {
  fs.appendFileSync(native+'/style.css','\n'+fs.readFileSync(dist+'/'+name,'utf8'));
  page=page.replace('<link rel="stylesheet" href="'+name+'">','');
}
fs.writeFileSync(native+'/index.html',page.replace('<script defer src="guides.js">',
  '<script defer src="offline-guides.js"></script><script defer src="guides.js">'));
fs.appendFileSync(native+'/style.css','\n'+fs.readFileSync('native-guides.css','utf8'));
fs.writeFileSync(native+'/reader.html','<!doctype html><meta charset="utf-8"><script>'+
  fs.readFileSync('reader-frame.js','utf8')+'</script>');
execFileSync(require('./localize.cjs').python, ['-I', '-m', 'ev3libs.build_resources', modules, '1.2.1'], {stdio:'inherit'});
fs.mkdirSync(modules+'/studio');
for (const name of fs.readdirSync('.').filter(s => s.endsWith('.py') && s !== 'windows.py')) {
  fs.copyFileSync(name, modules+'/studio/'+name);
}
execFileSync(require('./localize.cjs').python, ['-I', '../classroom/app_bundle.py'], {stdio:'inherit'});
