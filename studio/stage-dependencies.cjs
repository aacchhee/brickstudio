// Stage the released guide source without copying its repository metadata or tooling.
const fs = require('node:fs');
const path = require('node:path');

module.exports = function stageGuides() {
  const workspace = path.resolve(__dirname, '..');
  const checkout = path.resolve(workspace, process.env.EV3_MODELS_SOURCE || '.deps/ev3_models');
  const source = path.join(checkout, 'studio', 'guides');
  const target = path.join(__dirname, 'guides');
  const required = ['stage.cjs', 'catalogue.json', 'lessons', 'own'];
  if (source === target || !required.every(name => fs.existsSync(path.join(source, name)))) {
    throw new Error('Check out ev3_models v1.0.0 in .deps/ev3_models or set EV3_MODELS_SOURCE to its checkout');
  }
  fs.rmSync(target, {recursive: true, force: true});
  fs.cpSync(source, target, {recursive: true, filter: file => !file.split(path.sep).includes('__pycache__')});
};
