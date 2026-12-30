// Assemble an offline catalogue exclusively from the pinned model source.
// Use the same units, validation and defaults as the Quarto and Studio boards.
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('yaml');
const {RobotField} = require('./vendor/jsxgraph/robot-field.js');

function collect(root) {
  const profiles = new Map();
  for (const id of fs.readdirSync(root).sort()) {
    const file = path.join(root,id,'simulation.yml');
    if (!fs.existsSync(file)) continue;
    const data = yaml.parse(fs.readFileSync(file,'utf8'));
    const guide = JSON.parse(fs.readFileSync(path.join(root,id,'profile.json'),'utf8'));
    if (!data || !Object.keys(data).length) throw Error('No robot in '+file);
    for (const name of Object.keys(data)) {
      if (profiles.has(name)) throw Error('Duplicate simulator profile '+name);
      const p = RobotField.preset(data,name);
      const wiring = guide.profiles.find(row=>row.id===name);
      if (!wiring?.drive || wiring.drive.join('') !== p.ports ||
          p.sensors.some((sensor,i)=>sensor !== (wiring.ports[i+1] || '') &&
            (sensor || !wiring.optional?.includes(String(i+1)) || wiring.fitted?.includes(String(i+1)))) ||
          (wiring.front && p.sign !== (wiring.front === 'minus' ? -1 : 1)))
        throw Error('Simulator wiring disagrees with '+name);
      if (wiring.roles && p.colorOrder) {
        const ordered = p.colorOrder.map(port=>wiring.roles[port]);
        if (ordered.includes('wireColourLeft') && ordered.indexOf('wireColourLeft') !== 0)
          throw Error('Check colour sensor order for '+name);
      }
      profiles.set(name,p);
    }
  }
  if (!profiles.size) throw Error('Check out the pinned ev3-models revision with simulation.yml files.');
  return profiles;
}
module.exports = collect;
