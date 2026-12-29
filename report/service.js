// Turns one report from a building guide into one GitHub issue.
// It needs only Request, Response and fetch, so any host can run it. worker.js is the part for Cloudflare.
// It never looks at who sends a report and stores nothing.
import {createSign} from 'node:crypto';

const OWNER='aacchhee', REPO='ev3-models', LABEL='to be confirmed';
// About so many reports from everybody together in 24 hours. GitHub itself does the counting.
const DAILY=50;
const NOTE=300, BYTES=4000;
// The ticks that the guide offers. The issue is in English, whatever language the reader has.
const TICKS={
  built:{builtHolds:'It holds together',builtSame:'It looks like the picture',builtMoves:'The moving parts turn freely',builtRuns:'I ran a program on it'},
  problem:{issueFit:'A part does not fit',issuePicture:'The picture is unclear',issueParts:'The parts list is wrong',
    issueText:'The text is wrong or hard to follow',issueLoose:'Something falls off or gets stuck'},
};

const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
function appToken({id,key}) {
  const now=Math.floor(Date.now()/1000);
  const claim=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iat:now-60,exp:now+300,iss:id});
  return claim+'.'+createSign('RSA-SHA256').update(claim).sign(key,'base64url');
}
async function github(path,token,signal,body) {
  const answer=await fetch('https://api.github.com'+path,{
    method:body ? 'POST' : 'GET',
    headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','user-agent':'ev3-guide-reports','x-github-api-version':'2022-11-28'},
    body:body && JSON.stringify(body),signal,
  });
  if (!answer.ok) throw Error('GitHub answered '+answer.status+' to '+path);
  return answer.json();
}
// Words from strangers go into a code block. GitHub makes no links, mentions, pictures or HTML there.
function quote(note) {
  const plain=note.replace(/[\p{C}\p{Z}]+/gu,' ').replaceAll('`',"'").trim();
  return plain && ['','```text',...plain.match(/.{1,80}(?: |$)|.{1,80}/gu).map(line=>line.trim()),'```'].join('\n');
}
// Stops at the first byte too many and when the time is up, so nobody can fill the memory or hold the line.
async function read(request,signal) {
  if (Number(request.headers.get('content-length'))>BYTES) return;
  const reader=request.body.getReader(), parts=[];
  const stop=()=>reader.cancel().catch(()=>{});
  signal.addEventListener('abort',stop);
  try {
    for (let size=0;;) {
      const {done,value}=await reader.read();
      // Stopping ends the reading as if the body were complete.
      if (signal.aborted) return;
      if (done) return JSON.parse(Buffer.concat(parts).toString());
      size+=value.length;
      if (size>BYTES) return void stop();
      parts.push(value);
    }
  } finally {
    signal.removeEventListener('abort',stop);
  }
}
const is=(text,shape)=>typeof text==='string' && shape.test(text);
// Only values of a known shape get through.
function fits({id,kind,folder,robot,guide,unit,step,ticks,note,edition,label,from}) {
  return is(id,/^[a-z0-9]{8,20}$/) && typeof kind==='string' && Object.hasOwn(TICKS,kind) &&
    is(folder,/^[a-z0-9-]{1,40}$/) && is(robot,/^[a-z0-9-]{1,40}$/) && is(guide,/^[a-z0-9-]{1,40}(\/[a-z0-9-]{1,40})?$/) &&
    ['step','note'].includes(unit) && (step===null || Number.isInteger(step) && step>0 && step<1000) &&
    typeof note==='string' && note.length<=NOTE && is(edition,/^[0-9a-f]{7}$/) &&
    ['green','yellow','red','white'].includes(label) && ['app','website'].includes(from) &&
    Array.isArray(ticks) && ticks.every(key=>typeof key==='string') &&
    !!(quote(note) || ticks.some(key=>Object.hasOwn(TICKS[kind],key)));
}
// The public list of the robot's versions and guides. Nobody can put a name of their own into a title.
async function known({folder,robot,guide},signal) {
  const answer=await fetch('https://raw.githubusercontent.com/'+OWNER+'/'+REPO+'/main/robots/'+folder+'/profile.json',{signal});
  if (answer.status===404) return false;
  if (!answer.ok) throw Error('The list of '+folder+' answered '+answer.status);
  const {id,modules={},profiles}=await answer.json();
  return profiles.some(profile=>profile.id===robot) &&
    [id,...Object.keys(modules).map(part=>id+'/'+part),robot].includes(guide);
}
const mark=id=>'<!-- report '+id+' -->';
function issue({id,kind,folder,robot,guide,unit,step,ticks,note,edition,label,from}) {
  const words=quote(note);
  const place=kind==='built' ? '' : step ? ' · '+unit+' '+step : ' · overview';
  return {
    title:(kind==='built' ? 'Built: ' : 'Problem: ')+robot+place,
    labels:[LABEL],
    body:['Sent from the '+from+', not confirmed yet.','',
      ...Object.entries(TICKS[kind]).map(([key,text])=>'- ['+(ticks.includes(key) ? 'x' : ' ')+'] '+text),
      '',
      // Before the words, because the first link gives the issue its robot label.
      '[Robot files](https://github.com/'+OWNER+'/'+REPO+'/tree/main/robots/'+folder+')',
      ...words ? [words] : [],'','`'+robot+' · '+guide+' · '+edition+' · '+label+'`',mark(id)].join('\n'),
  };
}

const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type','cache-control':'no-store'};
const answer=(status,body)=>Response.json(body,{status,headers});
// app = {id, key} of the GitHub App. free() says whether the host has room for one more report right now.
// wait is the time in milliseconds for reading the report and for everything that GitHub has to do.
export async function handle(request,{app,free=()=>true,wait=15000}) {
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers});
  if (request.method!=='POST') return answer(405,{error:'method'});
  const signal=AbortSignal.timeout(wait);
  let report;
  try {
    report=await read(request,signal);
  } catch {}
  if (!report || !fits(report)) return answer(400,{error:'report'});
  try {
    if (!await free()) return answer(429,{error:'busy'});
    if (!await known(report,signal)) return answer(400,{error:'report'});
    const own='/repos/'+OWNER+'/'+REPO, me=appToken(app);
    const {id,app_slug:name}=await github(own+'/installation',me,signal);
    const {token}=await github('/app/installations/'+id+'/access_tokens',me,signal,{repositories:[REPO],permissions:{issues:'write'}});
    const latest=await github(own+'/issues?state=all&sort=created&direction=desc&per_page=100',token,signal);
    const ours=latest.filter(({user})=>user?.login===name+'[bot]');
    // The answer to the first try may have got lost on its way. The same report is not opened twice.
    const twin=ours.find(({body})=>body?.includes(mark(report.id)));
    if (twin) return answer(201,{url:twin.html_url});
    const today=list=>list.filter(({created_at})=>Date.now()-Date.parse(created_at)<864e5).length;
    // A hundred issues of any kind in a day hide the older ones, so that is too many as well.
    if (today(ours)>=DAILY || today(latest)>=100) return answer(429,{error:'busy'});
    return answer(201,{url:(await github(own+'/issues',token,signal,issue(report))).html_url});
  } catch (error) {
    console.error(error.message);
    return answer(502,{error:'github'});
  }
}
