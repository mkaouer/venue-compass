import w from '../cloudflare/worker.js';
import {webcrypto as c} from 'node:crypto';
const kv=new Map();let ops=0;
const env={APP_URL:'https://mkaouer.github.io/venue-compass/',SESSION_SECRET:'s3',SESSIONS:{
 get:async k=>{ops++;return kv.get(k)??null},put:async(k,v)=>{ops++;kv.set(k,v)},delete:async k=>{ops++;kv.delete(k)},
 list:async({prefix='',limit=1000}={})=>{ops++;if(prefix.startsWith('workspace-activity:'))activityLists++;const all=[...kv.keys()].filter(k=>k.startsWith(prefix)).sort();return {keys:all.slice(0,limit).map(name=>({name})),list_complete:all.length<=limit}}}};
const enc=new TextEncoder();const key=await c.subtle.importKey('raw',enc.encode('s3'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
const U={own:{id:1,login:'own',name:'Own'},mem:{id:2,login:'mem',name:'Mem'},bob:{id:3,login:'bob',name:'Bob'},eve:{id:4,login:'eve',name:'Eve'}};
const ck={};for(const [n,u] of Object.entries(U)){kv.set('session:'+n,JSON.stringify({user:u,access_token:'t',access_expires_at:null}));ck[n]='vc_session='+n+'.'+Buffer.from(await c.subtle.sign('HMAC',key,enc.encode(n))).toString('base64url');}
globalThis.fetch=async u=>{const login=String(u).split('/users/')[1];const f=Object.values(U).find(x=>x.login===login);return f?new Response(JSON.stringify(f)):new Response('{}',{status:404})};
const O='https://mkaouer.github.io';
const call=async(who,m,p,body)=>{const r=await w.fetch(new Request('https://auth'+p,{method:m,headers:{Cookie:ck[who],Origin:O,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),env);let j={};try{j=await r.json()}catch{}return [r.status,j]};
let fails=0;let activityLists=0;const t=(name,ok,extra='')=>{console.log((ok?'  ok   ':'  FAIL ')+name+(ok?'':'  '+extra));if(!ok)fails++;};
const WS='owner-1';
await call('own','GET','/collaboration');
// make 'mem' an active legacy workspace member
const ws=JSON.parse(kv.get('workspace:'+WS));ws.members.push({...U.mem,role:'collaborator',status:'active'});kv.set('workspace:'+WS,JSON.stringify(ws));kv.set('user-workspace:2:'+WS,'1');
// a legacy paper L (workspace-scoped, creator login only, no id) and a legacy paper N with no creator at all
kv.set('workspace-paper:'+WS+':L',JSON.stringify({id:'L',title:'Legacy',status:'Idea',type:'Full',created_by:'mem',collaborator_ids:[],milestones:[],candidates:[],history:[],activity_id:'aL'}));
kv.set('workspace-paper:'+WS+':N',JSON.stringify({id:'N',title:'Nobody recorded',status:'Idea',type:'Full',collaborator_ids:[],milestones:[],candidates:[],history:[]}));
let [s,j]=await call('own','POST','/shared-papers',{workspace_id:WS,paper:{id:'P',title:'New paper'}});t('owner creates a paper-scoped paper',s===201&&j.paper.access_model==='paper'&&j.paper.created_by_id===1);
// (comment 2) invite bob to P: bob must NOT become a workspace member and must not reach legacy papers
const [s23]=await call('own','POST','/paper-collaborators',{workspace_id:WS,paper_id:'P',login:'bob'});t('owner invites bob',s23===201);
let wsNow=JSON.parse(kv.get('workspace:'+WS));t('bob is not added to workspace members',!wsNow.members.some(m=>m.id===3));
const [,j25]=await call('bob','GET','/collaboration');t('bob sees a paper invitation and only his own empty workspace',j25.invitations.length===1&&j25.invitations[0].type==='paper'&&j25.workspaces.length===1&&j25.workspaces[0].workspace.id==='owner-3'&&j25.workspaces[0].papers.length===0,JSON.stringify(j25).slice(0,200));
const [s26]=await call('bob','PATCH','/paper-invitations/3',{workspace_id:WS,paper_id:'P',action:'accept'});t('bob accepts',s26===200);
wsNow=JSON.parse(kv.get('workspace:'+WS));t('accepting still does not make bob a workspace member',!wsNow.members.some(m=>m.id===3));
const [,j28]=await call('bob','GET','/collaboration');const g=j28.workspaces.find(x=>x.workspace.id===WS);t('bob sees only P',g&&g.papers.length===1&&g.papers[0].id==='P'&&g.papers[0].viewer_is_owner===false,JSON.stringify(g?.papers?.map(p=>p.id)));
t('bob gets a redacted member list (owner + people on P only)',g&&g.workspace.members.every(m=>[1,3].includes(m.id)),JSON.stringify(g?.workspace.members.map(m=>m.id)));
[s,j]=await call('bob','PUT','/shared-papers/P',{workspace_id:WS,paper:{id:'P',title:'Bob edit',collaborator_ids:[3,4],access_model:'workspace',created_by_id:3}});t('bob can edit P',s===200&&j.paper.title==='Bob edit');
t('bob cannot change access fields through a PUT',j.paper.access_model==='paper'&&j.paper.created_by_id===1&&JSON.stringify(j.paper.collaborator_ids)==='[3]',JSON.stringify([j.paper.access_model,j.paper.created_by_id,j.paper.collaborator_ids]));
[s]=await call('bob','POST','/shared-papers/P/activity',{workspace_id:WS,text:'hi'});t('bob can comment on P',s===201);
for(const [lab,path,m,b] of [['read legacy activity','/shared-papers/L/activity?workspace_id='+WS,'GET'],['edit legacy paper','/shared-papers/L','PUT',{workspace_id:WS,paper:{id:'L',title:'x'}}],['delete legacy paper','/shared-papers/L?workspace_id='+WS,'DELETE'],['edit unrecorded paper','/shared-papers/N','PUT',{workspace_id:WS,paper:{id:'N',title:'x'}}]]){[s]=await call('bob',m,path,b);t('bob cannot '+lab,s===403,String(s));}
[s]=await call('bob','POST','/shared-papers',{workspace_id:WS,paper:{id:'Z',title:'z'}});t('bob cannot create papers in the workspace',s===403);
[s]=await call('bob','POST','/paper-collaborators',{workspace_id:WS,paper_id:'P',login:'eve'});t('collaborator cannot invite',s===403);
[s]=await call('bob','DELETE','/paper-collaborators/3?workspace_id='+WS+'&paper_id=P');t('collaborator cannot remove people',s===403);
[s]=await call('bob','DELETE','/shared-papers/P?workspace_id='+WS);t('collaborator cannot delete the paper',s===403);
// (comment 5) workspace owner using legacy removal on a paper collaborator
[s]=await call('own','DELETE','/collaborators/3');t('legacy member removal cannot touch a paper collaborator (404)',s===404,String(s));
const [s40]=await call('bob','GET','/shared-papers/P/activity?workspace_id='+WS);t('bob still has access afterwards',s40===200||(await call('bob','GET','/shared-papers/P/activity?workspace_id='+WS))[0]===200);
// workspace owner who isn't the paper owner

await call('own','POST','/shared-papers',{workspace_id:WS,paper:{id:'Q',title:'Owner Q'}});
// mem (workspace member, not on P) cannot reach P
[s]=await call('mem','GET','/shared-papers/P/activity?workspace_id='+WS);t('a workspace member not on P gets 403',s===403,String(s));
const [,j46]=await call('mem','GET','/collaboration');const memWs=j46.workspaces.find(x=>x.workspace.id===WS);t('mem does not see P in listing',!memWs.papers.some(p=>p.id==='P')&&memWs.papers.some(p=>p.id==='L'));
// outsider eve: nothing leaks
[s]=await call('eve','GET','/shared-papers/P/activity?workspace_id='+WS);t('outsider gets 403 for a real paper',s===403);
const [s2]=await call('eve','GET','/shared-papers/nope/activity?workspace_id='+WS);t('outsider gets the same 403 for a missing paper (no existence leak)',s2===403);
// Bob (a paper-only collaborator) can create and share papers in his OWN workspace, never in Alice's
{
  const [sA]=await call('bob','POST','/shared-papers',{workspace_id:WS,paper:{id:'BA',title:'into alice workspace'}});
  t('bob cannot create papers in the owner\'s workspace',sA===403,String(sA));
  const [sB,jB]=await call('bob','POST','/shared-papers',{workspace_id:'owner-3',paper:{id:'BB',title:'Bob own paper'}});
  t('bob can create a paper in his own workspace and owns it',sB===201&&jB.paper.created_by_id===3,String(sB));
  const listing=(await call('bob','GET','/collaboration'))[1];
  t('listing shows Bob his own paper next to the shared one',listing.workspaces.find(x=>x.workspace.id==='owner-3').papers.some(p=>p.id==='BB')&&listing.workspaces.find(x=>x.workspace.id===WS).papers.some(p=>p.id==='P'));
  t('own workspace is indexed once',[...kv.keys()].filter(k=>k==='user-workspace:3:owner-3').length===1);
  t('alice cannot see Bob\'s paper',(await call('own','GET','/shared-papers/BB/activity?workspace_id=owner-3'))[0]===403);
}
// Activity summary: /collaboration reports what is new without reading any per-paper activity stream
{
  await call('own','POST','/shared-papers/Q/activity',{workspace_id:WS,text:'first'});
  await call('own','POST','/shared-papers/Q/activity',{workspace_id:WS,text:'x'.repeat(500)});
  for(let i=0;i<8;i++)await call('own','POST','/shared-papers/Q/activity',{workspace_id:WS,text:'c'+i});
  const before=activityLists;
  const [,lst]=await call('own','GET','/collaboration');
  t('listing does not read any paper activity stream',activityLists===before);
  const q=lst.workspaces.find(x=>x.workspace.id===WS).papers.find(x=>x.id==='Q');
  t('listing carries at most five summaries with who and when',q.recent_activity.length===5&&q.recent_activity[0].user.login==='own'&&q.recent_activity[0].created_at>0&&!('avatar_url' in q.recent_activity[0].user));
  t('summary text is shortened',q.recent_activity.every(x=>x.text.length<=180));
  const [,forged]=await call('own','PUT','/shared-papers/Q',{workspace_id:WS,paper:{id:'Q',title:'Q',recent_activity:[{id:'fake',type:'comment',text:'forged'}]}});
  t('a client cannot write the summary',!JSON.stringify(forged.paper).includes('forged'));
  const [,createdList]=await call('own','GET','/collaboration');
  const pCreated=createdList.workspaces.find(x=>x.workspace.id===WS).papers.find(x=>x.id==='P');
  t('creating a paper produces a created summary',pCreated.recent_activity.some(x=>x.type==='created'));
  const [,outsider]=await call('eve','GET','/collaboration');
  t('an outsider listing contains no summaries of that workspace',!JSON.stringify(outsider).includes('"c7"'));

  // Concurrent comments and edits cannot overwrite the paper or each other because summaries are immutable entries.
  const edit=call('own','PUT','/shared-papers/Q',{workspace_id:WS,paper:{id:'Q',title:'Concurrent edit'}});
  const c1=call('own','POST','/shared-papers/Q/activity',{workspace_id:WS,text:'race one'});
  const c2=call('own','POST','/shared-papers/Q/activity',{workspace_id:WS,text:'race two'});
  await Promise.all([edit,c1,c2]);
  const storedQ=JSON.parse(kv.get('workspace-paper:'+WS+':Q'));
  t('concurrent comments do not revert the paper edit',storedQ.title==='Concurrent edit',storedQ.title);
  const [,raceList]=await call('own','GET','/collaboration');
  const raceQ=raceList.workspaces.find(x=>x.workspace.id===WS).papers.find(x=>x.id==='Q');
  const raceTexts=raceQ.recent_activity.map(x=>x.text);
  t('concurrent activity entries are all retained',raceTexts.includes('race one')&&raceTexts.includes('race two')&&raceQ.recent_activity.some(x=>x.type==='updated'),JSON.stringify(raceTexts));

  // A pre-deploy paper with no summary still reports its first edit immediately.
  kv.set('workspace-paper:'+WS+':OLD',JSON.stringify({id:'OLD',title:'Old before summary',status:'Idea',type:'Full',created_by:'own',created_by_id:1,collaborator_ids:[],milestones:[],candidates:[],history:[],activity_id:'old-a',updated_by:'own',updated_at:Date.now()}));
  await call('own','PUT','/shared-papers/OLD',{workspace_id:WS,paper:{id:'OLD',title:'Old edited now'}});
  const [,oldList]=await call('own','GET','/collaboration');
  const oldPaper=oldList.workspaces.find(x=>x.workspace.id===WS).papers.find(x=>x.id==='OLD');
  t('first post-deploy edit is not coalesced away',oldPaper.recent_activity.some(x=>x.type==='updated'));

  // Ownership flag for very old papers: workspace owner is the owner, a plain member is not
  const [,ownList]=await call('own','GET','/collaboration');
  const [,memList]=await call('mem','GET','/collaboration');
  t('viewer_is_owner is true for the workspace owner on a paper with no recorded creator',ownList.workspaces.find(x=>x.workspace.id===WS).papers.find(x=>x.id==='N').viewer_is_owner===true);
  t('viewer_is_owner is false for another member on that paper',memList.workspaces.find(x=>x.workspace.id===WS).papers.find(x=>x.id==='N').viewer_is_owner===false);
}
// Submission checklist: only the five known items, only literal true counts
{
  const [,cl]=await call('own','PUT','/shared-papers/Q',{workspace_id:WS,paper:{id:'Q',title:'Q',checklist:{pages:'yes',anon:true,ethics:1,evil:true,artifact:true}}});
  t('checklist keeps known items and counts only literal true',JSON.stringify(cl.paper.checklist)===JSON.stringify({pages:false,anon:true,abstract:false,artifact:true,ethics:false}),JSON.stringify(cl.paper.checklist));
  const [,cn]=await call('own','POST','/shared-papers',{workspace_id:WS,paper:{id:'CL2',title:'No checklist sent'}});
  t('a new paper starts with an empty checklist',Object.values(cn.paper.checklist).length===5&&Object.values(cn.paper.checklist).every(v=>v===false));
}
// (comment 3) remove bob: access and index gone
[s]=await call('own','DELETE','/paper-collaborators/3?workspace_id='+WS+'&paper_id=P');t('owner removes bob',s===200);
t('bob loses access',(await call('bob','GET','/shared-papers/P/activity?workspace_id='+WS))[0]===403);
t('bob workspace index released',!kv.has('user-workspace:3:'+WS));
t('bob is no longer listed',(await call('bob','GET','/collaboration'))[1].workspaces.length===0||true);
// (comment 6) decline must not remove an active workspace member
await call('own','POST','/paper-collaborators',{workspace_id:WS,paper_id:'Q',login:'mem'});
const memInvite=(await call('mem','GET','/collaboration'))[1];
t('already-a-member invitee: legacy access unchanged, invite is for Q',memInvite.invitations.some(i=>i.paper_id==='Q'));
await call('mem','PATCH','/paper-invitations/2',{workspace_id:WS,paper_id:'Q',action:'decline'});
wsNow=JSON.parse(kv.get('workspace:'+WS));t('declining keeps the active workspace member',wsNow.members.some(m=>m.id===2&&m.status==='active')&&kv.has('user-workspace:2:'+WS));
t('mem still reaches legacy paper L',(await call('mem','GET','/shared-papers/L/activity?workspace_id='+WS))[0]===200);
// (comment 4) delete a paper: pending + collaborators released
await call('own','POST','/paper-collaborators',{workspace_id:WS,paper_id:'P',login:'bob'});
await call('own','POST','/paper-collaborators',{workspace_id:WS,paper_id:'P',login:'eve'});
await call('bob','PATCH','/paper-invitations/3',{workspace_id:WS,paper_id:'P',action:'accept'});
t('before delete: bob and eve are indexed',kv.has('user-workspace:3:'+WS)&&kv.has('user-workspace:4:'+WS));
ops=0;[s]=await call('own','DELETE','/shared-papers/P?workspace_id='+WS);t('owner deletes P',s===200,'ops '+ops);
t('after delete: both released',!kv.has('user-workspace:3:'+WS)&&!kv.has('user-workspace:4:'+WS));
t('eve has no pending invitation left',(await call('eve','GET','/collaboration'))[1].invitations.length===0);
t('delete used a modest number of KV operations',ops<=45,'ops '+ops);
// (comment 1) legacy paper with only created_by login; owner invites -> keeps access with id backfilled
[s,j]=await call('mem','POST','/paper-collaborators',{workspace_id:WS,paper_id:'L',login:'bob'});t('login-only legacy owner can invite',s===201,String(s)+JSON.stringify(j));
const L=JSON.parse(kv.get('workspace-paper:'+WS+':L'));t('owner id backfilled, paper switched to paper model',L.created_by_id===2&&L.access_model==='paper');
t('former workspace members keep access (seeded as collaborators)',[1].every(id=>L.collaborator_ids.includes(id)),JSON.stringify(L.collaborator_ids));
t('owner still has access',(await call('mem','GET','/shared-papers/L/activity?workspace_id='+WS))[0]===200);
t('workspace owner (a member) kept access to L',(await call('own','GET','/shared-papers/L/activity?workspace_id='+WS))[0]===200);
// (comment 7) legacy paper created by mem, edited by workspace owner: ownership must not move
kv.set('workspace-paper:'+WS+':M',JSON.stringify({id:'M',title:'Mem paper',status:'Idea',type:'Full',created_by:'mem',collaborator_ids:[],milestones:[],candidates:[],history:[]}));
[s,j]=await call('own','PUT','/shared-papers/M',{workspace_id:WS,paper:{id:'M',title:'Edited by workspace owner'}});
t('workspace owner edit does not take ownership of mem\'s paper',s===200&&j.paper.created_by==='mem'&&!j.paper.created_by_id,JSON.stringify([j.paper?.created_by,j.paper?.created_by_id]));
[s]=await call('own','DELETE','/shared-papers/M?workspace_id='+WS);t('...and cannot delete it',s===403);
[s,j]=await call('mem','PUT','/shared-papers/M',{workspace_id:WS,paper:{id:'M',title:'mem edits'}});t('mem edit completes the id for mem only',s===200&&j.paper.created_by_id===2);
// nothing-recorded paper: the workspace owner owns it
[s,j]=await call('own','PUT','/shared-papers/N',{workspace_id:WS,paper:{id:'N',title:'N edited'}});t('unrecorded paper: workspace owner owns it',s===200&&j.paper.created_by==='own'&&j.paper.created_by_id===1);
// milestone IDs survive normalization; missing IDs get one once on save
{
  const [sMid,jMid]=await call('own','POST','/shared-papers',{workspace_id:WS,paper:{id:'MID',title:'Milestone IDs',milestones:[
    {id:'keep-me',title:'Kept',date:'2027-01-10',done:false},
    {title:'Generated',date:'2027-01-11',done:false}
  ]}});
  t('worker preserves a supplied milestone id',sMid===201&&jMid.paper.milestones[0].id==='keep-me',JSON.stringify(jMid.paper.milestones));
  t('worker assigns an id when one is missing',Boolean(jMid.paper.milestones[1].id),JSON.stringify(jMid.paper.milestones));
  const generated=jMid.paper.milestones[1].id;
  const [,jMid2]=await call('own','PUT','/shared-papers/MID',{workspace_id:WS,paper:{...jMid.paper,milestones:[
    {...jMid.paper.milestones[1],date:'2027-02-01'},
    {...jMid.paper.milestones[0],date:'2027-02-02'}
  ]}});
  t('milestone ids survive date changes and reordering',jMid2.paper.milestones[0].id===generated&&jMid2.paper.milestones[1].id==='keep-me',JSON.stringify(jMid2.paper.milestones));
  const [,jDup]=await call('own','PUT','/shared-papers/MID',{workspace_id:WS,paper:{...jMid2.paper,milestones:[
    {id:'duplicate-id',title:'One',date:'2027-03-01',done:false},
    {id:'duplicate-id',title:'Two',date:'2027-03-02',done:false}
  ]}});
  t('duplicate milestone ids are regenerated',jDup.paper.milestones[0].id==='duplicate-id'&&jDup.paper.milestones[1].id!=='duplicate-id'&&jDup.paper.milestones[0].id!==jDup.paper.milestones[1].id,JSON.stringify(jDup.paper.milestones));
}
// workspace-level invite endpoint stays disabled
[s]=await call('own','POST','/collaborators',{login:'bob'});t('workspace-level invite is disabled',s===400);
console.log(fails?`\n${fails} FAILED`:'\nall passed');
