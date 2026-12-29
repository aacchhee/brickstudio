// node --test report/test.mjs. GitHub is played by the test, so nothing is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createVerify,generateKeyPairSync} from 'node:crypto';
import {handle} from './service.js';

const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,
  publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs1',format:'pem'}});
const app={id:'Iv1.test',key:privateKey};
const good={kind:'problem',robot:'bobb3e',guide:'bobb3e',step:12,ticks:['issueFit'],note:'',edition:'0123abc',label:'green',from:'website'};
let sent, reports;
globalThis.fetch=async(url,{method,headers,body})=>{
  const path=url.replace('https://api.github.com',''), token=headers.authorization.slice(7);
  sent.push([method,path.split('?')[0],body && JSON.parse(body)]);
  if (path==='/repos/aacchhee/ev3-models/installation' || path.startsWith('/app/')) {
    const [head,claims,signature]=token.split('.');
    assert.ok(createVerify('RSA-SHA256').update(head+'.'+claims).verify(publicKey,signature,'base64url'));
    const {iss,iat,exp}=JSON.parse(Buffer.from(claims,'base64url'));
    assert.ok(iss===app.id && exp-iat<=600);
    return Response.json(path.startsWith('/app/') ? {token:'short'} : {id:7});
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
  assert.match(body,/`bobb3e · bobb3e · 0123abc · green`$/);
});
test('keeps strangers\' words inside a code block',async()=>{
  await send({...good,note:'hi @aacchhee\n```\n# big <img src=x> [a](https://bad.example) #1 \u202Eoops '+'x'.repeat(200)});
  const [,inside,...rest]=created().body.split('```');
  assert.equal(rest.length,1);
  assert.match(inside,/^text\nhi @aacchhee ''' # big <img/);
  assert.ok(!/[\u202E]/.test(inside) && inside.split('\n').every(line=>line.length<=81));
});
test('refuses everything else without asking GitHub',async()=>{
  for (const bad of ['no json','x'.repeat(5000),null,{...good,kind:'toString'},{...good,robot:'a b'},{...good,robot:'../x'},{...good,step:'1'},
    {...good,step:0},{...good,ticks:'issueFit'},{...good,ticks:[]},{...good,ticks:['constructor']},{...good,note:'x'.repeat(301)},
    {...good,edition:'`'},{...good,label:'orange'},{...good,from:'@me'}]) {
    assert.equal((await send(bad)).status,400,JSON.stringify(bad));
    assert.equal(sent.length,0);
  }
  assert.equal((await handle(new Request('https://reports.example/'),{app})).status,405);
  assert.equal((await handle(new Request('https://reports.example/',{method:'OPTIONS'}),{app})).status,204);
});
test('stops at a burst and at fifty reports in a day',async()=>{
  assert.equal((await send(good,{free:()=>false})).status,429);
  assert.equal(sent.length,0);
  reports=[{created_at:new Date(Date.now()-36e5).toISOString()}];
  assert.equal((await send(good)).status,429);
  assert.equal(created(),undefined);
  reports=[{created_at:new Date(Date.now()-9e7).toISOString()}];
  assert.equal((await send(good)).status,201);
});
test('says so when GitHub does not answer',async()=>{
  const real=globalThis.fetch;
  globalThis.fetch=async()=>new Response('secret detail',{status:500});
  const answer=await send(good);
  globalThis.fetch=real;
  assert.equal(answer.status,502);
  assert.deepEqual(await answer.json(),{error:'github'});
});
