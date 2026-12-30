// Both suites read the same staged files. Wait for both and keep either failure.
const {spawn}=require('node:child_process');
for (const suite of ['test:editor','test:guides']) {
  const child=spawn(process.execPath,[process.env.npm_execpath,'run',suite],{cwd:__dirname,stdio:'inherit'});
  child.on('exit',(code,signal)=>{
    if (code!==0) {
      console.error(suite+' failed ('+(signal || code)+')');
      process.exitCode=1;
    }
  });
}
