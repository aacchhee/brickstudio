// Stage the released guide source without copying its repository metadata or tooling.
const fs = require('node:fs');
const path = require('node:path');

module.exports = function stageGuides() {
  const workspace = path.resolve(__dirname, '..');
  const checkout = path.resolve(workspace, process.env.EV3_MODELS_SOURCE || '.deps/ev3-models');
  const source = path.join(checkout, 'studio', 'guides');
  const target = path.join(__dirname, 'guides');
  const required = ['stage.cjs', 'catalogue.json', 'lessons', 'own'];
  if (source === target || !required.every(name => fs.existsSync(path.join(source, name)))) {
    throw new Error('Check out ev3-models a5a8b429 in .deps/ev3-models or set EV3_MODELS_SOURCE to its checkout');
  }
  fs.rmSync(target, {recursive: true, force: true});
  fs.cpSync(source, target, {recursive: true, filter: file => !file.split(path.sep).includes('__pycache__')});
  fs.cpSync(path.join(checkout,'proprietary'),path.join(target,'proprietary'),{recursive:true});
  fs.copyFileSync(path.join(checkout,'work-in-progress.json'),path.join(target,'work-in-progress.json'));
  fs.copyFileSync(path.join(checkout,'tools','routine-check','sets.json'),path.join(target,'part-inventory.json'));
  const profiles = new Map();
  for (const {id} of JSON.parse(fs.readFileSync(path.join(target,'catalogue.json'),'utf8'))) {
    const robot=path.join(checkout,'robots',id);
    const record=JSON.parse(fs.readFileSync(path.join(robot,'robot.json'),'utf8'));
    if (!record.api?.length) throw Error('Missing API profile for '+id);
    const file=path.join(robot,'profile.json');
    if (fs.existsSync(file)) {
      for (const profile of JSON.parse(fs.readFileSync(file,'utf8')).profiles || [])
        profiles.set(profile.id,profile);
    }
    const guide=path.join(robot,'guide');
    if (fs.existsSync(guide)) fs.cpSync(guide,path.join(target,'own',id),{recursive:true});
  }
  return profiles;
};
