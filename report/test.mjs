// node --test report/test.mjs. GitHub is played by the test, so nothing is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createVerify,generateKeyPairSync} from 'node:crypto';
import {handle} from './service.js';

const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,
  publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs1',format:'pem'}});
const app={id:'Iv1.test',key:privateKey};
const good={id:'k3v9x2m7q1',kind:'problem',folder:'bobb3e',robot:'bobb3e',guide:'bobb3e',unit:'step',step:12,ticks:['issueFit'],note:'',edition:'0123abc',label:'green',from:'website'};
// Three robots as they stand in ev3-models: a plain one, one with parts of a guide, one with versions.
const lists={bobb3e:{id:'bobb3e',profiles:[{id:'bobb3e'}]},'driving-base':{id:'driving-base',modules:{gyro:'x'},profiles:[{id:'driving-base'}]},track3r:{id:'track3r',profiles:[{id:'track3r'},{id:'track3r-claw'}]}};
const RAW='https://raw.githubusercontent.com/aacchhee/ev3-models/main/robots/';
const issueOf=(hours,body='',login='guide-reports[bot]')=>({created_at:new Date(Date.now()-hours*36e5).toISOString(),body,user:{login},labels:[],
  html_url:'https://github.com/aacchhee/ev3-models/issues/9'});
let sent, reports;
globalThis.fetch=async(url,{method,headers,body}={})=>{
  if (url.startsWith(RAW)) {
    const list=lists[url.slice(RAW.length).replace('/profile.json','')];
    return list ? Response.json(list) : new Response('404: Not Found',{status:404});
  }
  const path=url.replace('https://api.github.com',''), token=headers.authorization.slice(7);
  sent.push([method,path.split('?')[0],body && JSON.parse(body)]);
  if (path==='/repos/aacchhee/ev3-models/installation' || path.startsWith('/app/')) {
    const [head,claims,signature]=token.split('.');
    assert.ok(createVerify('RSA-SHA256').update(head+'.'+claims).verify(publicKey,signature,'base64url'));
    const {iss,iat,exp}=JSON.parse(Buffer.from(claims,'base64url'));
    assert.ok(iss===app.id && exp-iat<=600);
    return Response.json(path.startsWith('/app/') ? {token:'short'} : {id:7,app_slug:'guide-reports'});
  }
  assert.equal(token,'short');
  if (method==='GET') return Response.json(reports);
  return Response.json({html_url:'https://github.com/aacchhee/ev3-models/issues/1'});
};
const send=async(report,host={})=>{
  sent=[];
  return handle(new Request('https://reports.example/',{method:'POST',body:typeof report==='string' ? report : JSON.stringify(report)}),{app,...host});
};
const created=()=>sent.find(([method,path])=>method==='POST' && path.endsWith('/issues'))?.[2];
test.beforeEach(()=>{ reports=[]; });

test('opens one issue with the least access',async()=>{
  const answer=await send(good);
  assert.equal(answer.status,201);
  assert.deepEqual(await answer.json(),{url:'https://github.com/aacchhee/ev3-models/issues/1'});
  assert.deepEqual(sent[1],['POST','/app/installations/7/access_tokens',{repositories:['ev3-models'],permissions:{issues:'write'}}]);
  const {title,labels,body}=created();
  assert.equal(title,'Problem: bobb3e · step 12');
  assert.deepEqual(labels,['to be confirmed']);
  assert.match(body,/^Sent from the website, not confirmed yet\.\n\n- \[x\] A part does not fit\n- \[ \] The picture is unclear/);
  assert.match(body,/\/tree\/main\/robots\/bobb3e\)\n\n`bobb3e · bobb3e · 0123abc · green`\n<!-- report k3v9x2m7q1 -->$/);
});
test('keeps strangers\' words inside a code block',async()=>{
  await send({...good,note:'hi @aacchhee\n```\n# big <img src=x> [a](https://bad.example) #1 \u202Eoops '+'x'.repeat(200)});
  const [,inside,...rest]=created().body.split('```');
  assert.equal(rest.length,1);
  assert.match(inside,/^text\nhi @aacchhee ''' # big <img/);
  // The first link gives the issue its robot label, so ours stands before theirs.
  await send({...good,note:'https://github.com/aacchhee/ev3-models/tree/main/robots/rac3r'});
  assert.equal(created().body.match(/https:\/\/github\.com\/[^\s<>)\]]+/)[0],'https://github.com/aacchhee/ev3-models/tree/main/robots/bobb3e');
  assert.ok(!/[\u202E]/.test(inside) && inside.split('\n').every(line=>line.length<=81));
});
test('refuses everything else without asking GitHub',async()=>{
  for (const bad of ['no json','x'.repeat(5000),null,{...good,kind:'toString'},{...good,robot:'a b'},{...good,robot:'../x'},{...good,step:'1'},
    {...good,step:0},{...good,ticks:'issueFit'},{...good,ticks:[]},{...good,ticks:['constructor']},{...good,note:'x'.repeat(301)},
    {...good,edition:'`'},{...good,label:'orange'},{...good,from:'@me'},{...good,id:'-->'},{...good,unit:'page'},{...good,folder:'../x'},
    // A list with one right word in it is not that word.
    {...good,kind:['built'],ticks:['builtHolds']},{...good,ticks:[['issueFit']]},{...good,ticks:['issueFit',['issueFit']]},{...good,robot:['bobb3e']},
    {...good,guide:['bobb3e']},{...good,folder:['bobb3e']},{...good,edition:['0123abc']},{...good,unit:['step']},{...good,label:['green']},{...good,note:['x']}]) {
    assert.equal((await send(bad)).status,400,JSON.stringify(bad));
    assert.equal(sent.length,0);
  }
  assert.equal((await handle(new Request('https://reports.example/'),{app})).status,405);
  assert.equal((await handle(new Request('https://reports.example/',{method:'OPTIONS'}),{app})).status,204);
});
test('takes only robots and guides that exist',async()=>{
  for (const bad of [{robot:'teacher-anna-is-late'},{guide:'teacher-anna'},{folder:'teacher-anna'},{folder:'track3r'},{guide:'bobb3e/claw'}]) {
    assert.equal((await send({...good,...bad})).status,400,JSON.stringify(bad));
    assert.equal(sent.length,0);
  }
  for (const [folder,robot,guide] of [['track3r','track3r-claw','track3r'],['track3r','track3r-claw','track3r-claw'],['driving-base','driving-base','driving-base/gyro']]) {
    assert.equal((await send({...good,folder,robot,guide})).status,201,guide);
    assert.equal(created().title,'Problem: '+robot+' · step 12');
    assert.ok(created().body.includes('/tree/main/robots/'+folder+')'));
  }
});
test('says note where the guide has notes',async()=>{
  await send({...good,unit:'note'});
  assert.equal(created().title,'Problem: bobb3e · note 12');
  await send({...good,unit:'note',step:null});
  assert.equal(created().title,'Problem: bobb3e · overview');
});
test('stops reading a body that is too long',async()=>{
  let read=0, left=false;
  const body=new ReadableStream({pull(stream) {
    read++;
    stream.enqueue(new Uint8Array(1000));
    if (read===1000) stream.close();
  },cancel() { left=true; }});
  assert.equal((await handle(new Request('https://reports.example/',{method:'POST',body,duplex:'half'}),{app})).status,400);
  assert.ok(left && read<10,read+' parts read');
  let touched=0;
  const told={method:'POST',headers:new Headers({'content-length':'200000000'}),get body() { touched++; return new Blob([JSON.stringify(good)]).stream(); }};
  assert.equal((await handle(told,{app})).status,400);
  assert.equal(touched,0);
  // The longest report that the form can send.
  assert.equal((await send({...good,note:'\u0001"\\'.repeat(99)+'end'})).status,201);
});
test('stops at a burst and at fifty reports in a day',async()=>{
  assert.equal((await send(good,{free:()=>false})).status,429);
  assert.equal(sent.length,0);
  const fifty=(...issue)=>Array.from({length:50},()=>issueOf(...issue));
  // None of them has the label any more. They count all the same.
  reports=fifty(1);
  assert.equal((await send(good)).status,429);
  assert.equal(created(),undefined);
  reports=fifty(25);
  assert.equal((await send(good)).status,201);
  reports=fifty(1,'','somebody');
  assert.equal((await send(good)).status,201);
  reports=[...fifty(1,'','somebody'),...fifty(1,'','somebody')];
  assert.equal((await send(good)).status,429);
});
test('does not open the same report twice',async()=>{
  await send(good);
  reports=[issueOf(0,'@me '+created().body,'somebody')];
  assert.equal((await send(good)).status,201);
  assert.ok(created());
  reports=[...Array.from({length:60},()=>issueOf(1)),issueOf(1,created().body)];
  const answer=await send(good);
  assert.equal(answer.status,201);
  assert.deepEqual(await answer.json(),{url:'https://github.com/aacchhee/ev3-models/issues/9'});
  assert.equal(created(),undefined);
});
test('says so when GitHub does not answer',async()=>{
  const real=globalThis.fetch;
  globalThis.fetch=async()=>new Response('secret detail',{status:500});
  const answer=await send(good);
  globalThis.fetch=real;
  assert.equal(answer.status,502);
  assert.deepEqual(await answer.json(),{error:'github'});
  // The guide can read an answer only with this header, also when the host's own count fails.
  const failed=await send(good,{free:()=>{ throw Error('limiter'); }});
  assert.equal(failed.status,502);
  assert.equal(failed.headers.get('access-control-allow-origin'),'*');
});
// A limit that is missing shows as an answer that never comes, and that must not hang the test itself.
const soon=async answer=>{
  let timer;
  const late=new Promise((_,reject)=>{ timer=setTimeout(()=>reject(Error('No answer after 2 seconds')),2000); });
  try { return await Promise.race([answer,late]); } finally { clearTimeout(timer); }
};
test('does not wait for GitHub for ever',async()=>{
  const real=globalThis.fetch;
  try {
    for (const silent of ['raw.githubusercontent.com','/installation','/access_tokens','/issues?','/issues']) {
      const mute=url=>silent==='/issues' ? url.endsWith(silent) : url.includes(silent);
      globalThis.fetch=(url,init={})=>!mute(url) ? real(url,init) :
        new Promise((_,reject)=>init.signal?.addEventListener('abort',()=>reject(init.signal.reason)));
      assert.equal((await soon(send(good,{wait:100}))).status,502,silent);
    }
  } finally {
    globalThis.fetch=real;
  }
});
test('does not wait for the end of a report for ever',async()=>{
  let left=false;
  const body=new ReadableStream({start:stream=>stream.enqueue(new TextEncoder().encode(JSON.stringify(good))),cancel() { left=true; }});
  sent=[];
  const answer=await soon(handle(new Request('https://reports.example/',{method:'POST',body,duplex:'half'}),{app,wait:100}));
  assert.equal(answer.status,400);
  assert.ok(left);
  assert.equal(sent.length,0);
});
