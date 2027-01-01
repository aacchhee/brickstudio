// Run each test, also after one that failed, and try a failed one once more. Name all that failed twice at the end.
const {spawnSync}=require('node:child_process'), path=require('node:path');
const passes=test=>{
  const [file,...args]=test.split(' ');
  return spawnSync(process.execPath,[path.join(__dirname,file),...args],{stdio:'inherit'}).status===0;
};
const failed=process.argv.slice(2).filter(test=>{
  if (passes(test)) return false;
  console.error('Trying once more: '+test);
  return !passes(test);
});
if (failed.length) {
  console.error('Failed twice: '+failed.join(', '));
  process.exitCode=1;
}
