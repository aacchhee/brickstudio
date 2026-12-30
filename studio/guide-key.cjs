// The standalone guide walk reads the staged sources and the self-contained
// reader, including local pictures. Hash actual bytes even for linked assets.
const fs=require('node:fs'), path=require('node:path');
const hash=require('node:crypto').createHash('sha256');
const record=value=>hash.update(JSON.stringify(value)+'\n');
record([process.platform,process.arch,process.version,process.env.ImageVersion]);
function include(name) {
  const file=path.join(__dirname,name);
  if (fs.statSync(file).isDirectory()) {
    record([name]);
    for (const entry of fs.readdirSync(file).sort()) include(name+'/'+entry);
  } else {
    const bytes=fs.readFileSync(file);
    record([name,bytes.length]);
    hash.update(bytes);
  }
}
for (const name of [
  'guides','dist/editor/build.html','dist/editor/proprietary.html',
  'dist/editor/illustrations','dist/editor/sources.json',
  'guide-key.cjs','test-guides.cjs','test-page.cjs','test-ci.cjs',
  'stage.cjs','stage-dependencies.cjs','package.json','package-lock.json',
  '../.github/workflows/classroom.yml','../.github/workflows/publish.yml'
]) include(name);
console.log('key=offline-guides-'+hash.digest('hex'));
