// Turns one report from a building guide into one GitHub issue.
// It needs only Request, Response and fetch, so any host can run it. worker.js is the part for Cloudflare.
// It never looks at who sends a report and stores nothing.
import {createSign} from 'node:crypto';

const OWNER='aacchhee', REPO='ev3-models', LABEL='to be confirmed';
// Reports from everybody together in 24 hours. GitHub itself does the counting.
const DAILY=50;
const NOTE=300;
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
async function github(path,token,body) {
  const answer=await fetch('https://api.github.com'+path,{
    method:body ? 'POST' : 'GET',
    headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','user-agent':'ev3-guide-reports','x-github-api-version':'2022-11-28'},
    body:body && JSON.stringify(body),
  });
  if (!answer.ok) throw Error('GitHub answered '+answer.status+' to '+path);
  return answer.json();
}
// Words from strangers go into a code block. GitHub makes no links, mentions, pictures or HTML there.
function quote(note) {
  const plain=note.replace(/[\p{C}\p{Z}]+/gu,' ').replaceAll('`',"'").trim();
  return plain && ['','```text',...plain.match(/.{1,80}(?: |$)|.{1,80}/gu).map(line=>line.trim()),'```'].join('\n');
}
// Only values of a known shape get through. Returns nothing for anything else.
function issue(report) {
  const {kind,robot,guide,step,ticks,note,edition,label,from}=report || {};
  const slug=text=>typeof text==='string' && /^[a-z0-9-]{1,40}(\/[a-z0-9-]{1,40})?$/.test(text);
  if (!Object.hasOwn(TICKS,kind) || !slug(robot) || !slug(guide) || !(step===null || Number.isInteger(step) && step>0 && step<1000) ||
      !Array.isArray(ticks) || typeof note!=='string' || note.length>NOTE || !/^[0-9a-f]{7}$/.test(edition) ||
      !['green','yellow','red','white'].includes(label) || !['app','website'].includes(from)) return;
  const words=quote(note);
  if (!words && !ticks.some(key=>Object.hasOwn(TICKS[kind],key))) return;
  const place=kind==='built' ? '' : step ? ' · step '+step : ' · overview';
  return {
    title:(kind==='built' ? 'Built: ' : 'Problem: ')+robot+place,
    labels:[LABEL],
    body:['Sent from the '+from+', not confirmed yet.','',
      ...Object.entries(TICKS[kind]).map(([key,text])=>'- ['+(ticks.includes(key) ? 'x' : ' ')+'] '+text),
      ...words ? [words] : [],'',
      '[Robot files](https://github.com/'+OWNER+'/'+REPO+'/tree/main/robots/'+robot.split('/')[0]+')',
      '','`'+robot+' · '+guide+' · '+edition+' · '+label+'`'].join('\n'),
  };
}

const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type','cache-control':'no-store'};
const answer=(status,body)=>Response.json(body,{status,headers});
// app = {id, key} of the GitHub App. free() says whether the host has room for one more report right now.
export async function handle(request,{app,free=()=>true}) {
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers});
  if (request.method!=='POST') return answer(405,{error:'method'});
  let wanted;
  try {
    const text=await request.text();
    if (text.length<=4000) wanted=issue(JSON.parse(text));
  } catch {}
  if (!wanted) return answer(400,{error:'report'});
  if (!await free()) return answer(429,{error:'busy'});
  try {
    const own='/repos/'+OWNER+'/'+REPO, me=appToken(app);
    const {id}=await github(own+'/installation',me);
    const {token}=await github('/app/installations/'+id+'/access_tokens',me,{repositories:[REPO],permissions:{issues:'write'}});
    const [oldest]=await github(own+'/issues?state=all&sort=created&direction=desc&per_page=1&page='+DAILY+'&labels='+encodeURIComponent(LABEL),token);
    if (oldest && Date.now()-Date.parse(oldest.created_at)<864e5) return answer(429,{error:'busy'});
    return answer(201,{url:(await github(own+'/issues',token,wanted)).html_url});
  } catch (error) {
    console.error(error.message);
    return answer(502,{error:'github'});
  }
}
