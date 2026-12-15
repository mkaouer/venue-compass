import {STAGES,paperPlan,backwardPlan,milestoneId,submissionChecklist,checklistProgress,cleanChecklist} from './model.mjs';
import {setSharedPapers,setSharedNotices,bus} from './store.mjs';
import {AUTH_URL} from './config.mjs';
const AUTH=AUTH_URL;
const DATA_KEY='venue-compass.v1';
let session=null;
let model={workspaces:[],invitations:[]};
let activityNotices=[];
let venues=[];

const q=(s,r=document)=>r.querySelector(s);
const el=(tag,attrs={},text='')=>{
  const n=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
    if(k==='class') n.className=v;
    else if(k==='type') n.type=v;
    else n.setAttribute(k,v);
  }
  if(text) n.textContent=text;
  return n;
};
async function api(path,options={}){
  const r=await fetch(AUTH+path,{
    credentials:'include',
    ...options,
    headers:{Accept:'application/json','Content-Type':'application/json',...(options.headers||{})}
  });
  const data=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(data.error||'Shared workspace request failed.');
  return data;
}
async function load(){
  try{
    const s=await api('/session');
    if(!s.authenticated){session=null;model={workspaces:[],invitations:[]};activityNotices=[];publish();return;}
    session=s.user;
    const data=await api('/collaboration');
    model={workspaces:data.workspaces||[],invitations:data.invitations||[]};
    activityNotices=collectActivityNotices();
  }catch{
    session=null;
    model={workspaces:[],invitations:[]};
    activityNotices=[];
  }
  const first=!loaded;
  loaded=true;
  publish();
  const r=route();
  const host=q('#shared-page');
  // The hub follows data changes. A form is drawn once, so unsaved edits are never wiped by a background refresh.
  if(r&&host&&(first||!r[0]))renderRoute();
}
// Activity notices come from the short summary each paper carries in /collaboration (its newest few items), so a refresh
// is one request however many papers there are. The full stream is fetched only when a paper is opened.
function collectActivityNotices(){
  if(!session)return [];
  const out=[];
  for(const g of model.workspaces)for(const paper of g.papers||[])for(const item of paper.recent_activity||[]){
    if(!item?.id||item.user?.id===session.id||!['comment','updated','created'].includes(item.type))continue;
    out.push({
      id:'activity:'+g.workspace.id+':'+paper.id+':'+item.id,
      kind:item.type==='comment'?'comment':'activity',
      title:item.type==='comment'?'New comment on '+(paper.title||'shared paper'):(item.type==='created'?'Shared paper created':'Shared paper updated'),
      detail:item.type==='comment'?(item.text||'').slice(0,180):'@'+(item.user?.login||'A collaborator')+' · '+(paper.title||'Untitled paper'),
      paperId:paper.id,
      workspaceId:g.workspace.id,
      createdAt:Number(item.created_at)||0,
    });
  }
  return out.sort((a,b)=>b.createdAt-a.createdAt).slice(0,50);
}

// Built from collaboration data plus per-paper activity already available to accepted workspace members.
function notices(){
  if(!session)return [];
  const invites=model.invitations.map(i=>({
    id:'invite:'+i.workspace_id+':'+(i.invited_at||''),
    kind:'invite',
    title:'@'+(i.owner?.login||'Someone')+' invited you to collaborate',
    detail:i.workspace_name||'Shared workspace',
    workspaceId:i.workspace_id,
    createdAt:Number(i.invited_at)||0,
  }));
  const papers=model.workspaces.flatMap(g=>(g.papers||[])
    .filter(p=>(p.collaborator_ids||[]).map(Number).includes(session.id)
      // Older papers can carry the creator's login without a matching ID, so check both.
      &&!isOwnerOf(p))
    .map(p=>({
      id:'paper:'+g.workspace.id+':'+p.id,
      kind:'assignment',
      title:'You were added to a paper',
      detail:p.title||'Untitled paper',
      paperId:p.id,
      workspaceId:g.workspace.id,
      createdAt:Number(p.updated_at)||0,
    })));
  return [...invites,...papers,...activityNotices].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
}
function publish(){
  setSharedNotices(session?.id??null,notices());
  setSharedPapers(model.workspaces.flatMap(g=>(g.papers||[]).map(p=>({...p,workspace_id:g.workspace.id}))));
}
// viewer_is_owner is authoritative when the service sends it; older responses fall back to the recorded creator.
function isOwnerOf(p){
  if(typeof p.viewer_is_owner==='boolean')return p.viewer_is_owner;
  return Boolean(session)&&(p.created_by_id?p.created_by_id===session.id:Boolean(p.created_by)&&p.created_by===session.login);
}
let selectedId=null;
function current(){
  const groups=model.workspaces.filter(g=>g.workspace);
  const chosen=groups.find(g=>g.workspace.id===selectedId);
  if(chosen)return chosen;
  const mine=g=>g.workspace.owner&&session&&g.workspace.owner.id===session.id?1:0;
  const size=g=>(g.workspace.members||[]).length;
  return [...groups].sort((a,b)=>size(b)-size(a)||mine(b)-mine(a))[0]||null;
}
// New papers and shared copies are always created in the signed-in user's own workspace, whichever workspace is on screen:
// someone invited to a single paper is not a member of the owner's workspace and cannot create papers there.
function ownGroup(){
  return session?model.workspaces.find(g=>g.workspace&&g.workspace.owner&&g.workspace.owner.id===session.id)||null:null;
}
function allShared(){
  const g=current();
  return g?(g.papers||[]).map(p=>({paper:p,group:g})):[];
}
function privatePapers(){
  try{return JSON.parse(localStorage.getItem(DATA_KEY)||'{}').papers||[];}catch{return [];}
}
function dialog(){
  let d=q('#shared-dialog');
  if(!d){
    d=el('dialog',{id:'shared-dialog',class:'shared-dialog'});
    document.body.appendChild(d);
  }
  return d;
}
function openShell(title,subtitle='',{page=false,back=true}={}){
  if(page){
    const host=q('#shared-page');
    if(!host)return el('div');
    host.replaceChildren();
    host.dataset.ready='1';
    const head=el('div',{class:'page-head'});
    const copy=el('div');
    if(back)copy.append(el('a',{href:'#shared',class:'text-btn shared-back'},'← Shared papers'));
    else copy.append(el('div',{class:'eyebrow'},'COLLABORATION'));
    copy.append(el('h1',{},title));
    if(subtitle)copy.append(el('p',{},subtitle));
    head.append(copy);
    const body=el('div',{class:'shared-page-body'});
    host.append(head,body);
    return body;
  }
  const d=dialog();
  d.replaceChildren();
  const head=el('div',{class:'shared-dialog-head'});
  const copy=el('div');
  copy.append(el('h2',{},title));
  if(subtitle) copy.append(el('p',{},subtitle));
  const close=el('button',{type:'button',class:'icon-btn','aria-label':'Close'},'×');
  close.addEventListener('click',()=>d.close());
  head.append(copy,close);
  d.append(head,el('div',{class:'shared-dialog-body'}));
  if(!d.open)d.showModal();
  return q('.shared-dialog-body',d);
}
function button(label,primary=false){
  return el('button',{type:'button',class:primary?'btn primary':'btn'},label);
}
function field(label,name,value='',type='text'){
  const l=el('label');
  l.append(document.createTextNode(label));
  const i=el('input',{name,type});
  i.value=value||'';
  l.append(i);
  return {label:l,input:i};
}
// People attached to one paper: profiles stored on the paper, falling back to workspace members for older data.
function paperTeam(p,workspace){
  const ids=(p.collaborator_ids||[]).map(Number);
  const stored=Array.isArray(p.collaborators)?p.collaborators:[];
  const byId=new Map((workspace.members||[]).filter(m=>m.status!=='pending').map(m=>[m.id,m]));
  for(const c of stored)byId.set(c.id,c);
  return ids.map(id=>byId.get(id)).filter(Boolean);
}
function memberRow(member){
  const row=el('div',{class:'member-row'});
  const left=el('div',{class:'member-person'});
  if(member.avatar_url){
    const img=el('img',{src:member.avatar_url,alt:''});
    left.append(img);
  }
  const copy=el('span');
  copy.append(el('strong',{},member.name||member.login));
  const role=member.role==='owner'?'workspace owner':(member.status==='pending'?'pending workspace invite':(member.role==='collaborator'?'workspace member':'shared paper team'));
  copy.append(el('small',{},'@'+member.login+' · '+role));
  left.append(copy);
  row.append(left);
  return row;
}
function paperCard(item){
  const p=item.paper;
  const card=el('section',{class:'panel paper-card shared-card'});
  const badges=el('div',{class:'venue-badges'});
  badges.append(el('span',{class:'badge success'},'Shared'));
  badges.append(el('span',{class:'badge'},p.status||'Idea'));
  card.append(badges);
  card.append(el('h3',{},p.title||'Untitled paper'));
  const meta=el('p',{class:'muted'},(p.authors||'No co-authors listed')+' · '+String(p.progress||0)+'% complete');
  card.append(meta);
  const assigned=paperTeam(p,item.group.workspace);
  const owner=p.created_by?'Owner @'+p.created_by:'Legacy workspace paper';
  card.append(el('p',{class:'shared-ownership'},owner+(assigned.length?' · Collaborators: '+assigned.map(m=>'@'+m.login).join(', '):' · No paper collaborators yet')));
  const plan=paperPlan({...p,history:p.history||[],candidates:p.candidates||[]},venues,Date.now());
  if(plan)card.append(el('p',{class:'shared-target'},'Target: '+plan.venue.name+(plan.target?' · '+plan.target.item.date:' · rolling')));
  if(plan?.target){const c=checklistProgress(p);card.append(el('p',{class:'shared-ownership'},'Submission checklist: '+c.done+' of '+c.total+' ready'));}
  const open=(p.milestones||[]).filter(m=>!m.done).length;
  if((p.milestones||[]).length)card.append(el('p',{class:'shared-ownership'},open+' of '+p.milestones.length+' milestones open'));
  if(p.notes)card.append(el('p',{class:'detail-notes'},p.notes));
  const foot=el('div',{class:'paper-card-foot'});
  // Paper-scoped papers are open to their own team only, so the workspace roster would be misleading there.
  const members=(item.group.workspace.members||[]).filter(m=>m.status!=='pending').map(m=>'@'+m.login).join(', ');
  foot.append(el('span',{},p.access_model==='paper'?'Access: paper team only':'Workspace: '+members));
  const edit=el('a',{href:'#shared/paper/'+encodeURIComponent(p.id),class:'text-btn'},'Edit');
  foot.append(edit);
  card.append(foot);
  return card;
}
let loaded=false;
function route(){
  const h=location.hash.slice(1);
  return h==='shared'||h.startsWith('shared/')?h.split('/').slice(1):null;
}
function goShared(path=''){
  const target='#shared'+path;
  if(location.hash===target)renderRoute();else location.hash=target;
}
function renderRoute(){
  const r=route();
  const host=q('#shared-page');
  if(!r||!host)return;
  if(!loaded)return;
  if(session&&r[0]==='new'){
    const group=ownGroup();
    if(group){selectedId=group.workspace.id;openPaperForm(null,group.workspace.id);return;}
  }
  if(session&&r[0]==='paper'&&r[1]){
    const id=decodeURIComponent(r[1]);
    for(const g of model.workspaces){
      const paper=(g.papers||[]).find(x=>x.id===id);
      if(paper){
        selectedId=g.workspace.id;
        openPaperForm(paper,g.workspace.id);
        return;
      }
    }
    location.replace('#shared');
    return;
  }
  renderHub();
}
async function refreshAndOpen(){
  await load();
  const d=q('#shared-dialog');
  if(d?.open)d.close();
  renderRoute();
}
function renderHub(){
  const body=openShell('Shared papers','Common papers and collaborators.',{page:true,back:false});
  if(!session){
    body.append(el('p',{class:'muted'},'Sign in with GitHub to see and edit shared papers.'));
    const signIn=button('Sign in with GitHub',true);
    // app.mjs owns the sign-in flow; dispatch is synchronous, so the popup still counts as click-initiated.
    signIn.addEventListener('click',()=>bus.dispatchEvent(new Event('github-login')));
    const row=el('div',{class:'button-row shared-signin'});
    row.append(signIn);
    body.append(row);
    return;
  }
  if(model.invitations.length){
    const invites=el('section',{class:'panel shared-invites'});
    invites.append(el('h3',{},'Invitations'));
    for(const invite of model.invitations){
      const card=el('div',{class:'member-row invite-row'});
      const copy=el('div');
      copy.append(el('strong',{},invite.type==='paper'?(invite.paper_title||'Shared paper'):(invite.workspace_name||'Shared workspace')));
      copy.append(el('small',{},invite.type==='paper'
        ?'Paper invitation from @'+(invite.owner?.login||'paper owner')
        :'Invited by @'+(invite.owner?.login||'workspace owner')));
      const actions=el('div',{class:'button-row'});
      for(const action of ['accept','decline']){
        const b=button(action==='accept'?'Accept':'Decline',action==='accept');
        b.addEventListener('click',async()=>{
          b.disabled=true;
          try{
            const path=invite.type==='paper'?'/paper-invitations/':'/collaborators/';
            await api(path+encodeURIComponent(session.id),{method:'PATCH',body:JSON.stringify({workspace_id:invite.workspace_id,paper_id:invite.paper_id,action})});
            if(action==='accept')selectedId=invite.workspace_id;
            await refreshAndOpen();
          }catch(e){alert(e.message);b.disabled=false;}
        });
        actions.append(b);
      }
      card.append(copy,actions);
      invites.append(card);
    }
    body.append(invites);
  }
  const group=current();
  if(!group){
    body.append(el('p',{class:'muted'},model.invitations.length?'Accept an invitation to start collaborating.':'No shared workspace is available yet.'));
    return;
  }
  const toolbar=el('div',{class:'shared-toolbar'});
  const actions=el('div',{class:'button-row shared-actions'});
  const addPaper=el('a',{href:'#shared/new',class:'btn primary'},'New shared paper');
  actions.append(addPaper);
  const share=button('Share one of my papers');
  share.addEventListener('click',()=>{const mine=ownGroup();if(mine)openSharePrivate(mine.workspace.id);else alert('Your own shared workspace is not ready yet. Reload and try again.');});
  actions.append(share);

  toolbar.append(actions);
  if(model.workspaces.length>1){
    const pick=el('label',{class:'workspace-picker'});
    pick.append(document.createTextNode('Workspace'));
    const sel=el('select',{name:'workspace'});
    for(const g of model.workspaces){
      const o=el('option',{value:g.workspace.id},g.workspace.name+(g.workspace.owner&&g.workspace.owner.id===session.id?' (yours)':' · @'+(g.workspace.owner&&g.workspace.owner.login)));
      if(g.workspace.id===group.workspace.id)o.selected=true;
      sel.append(o);
    }
    sel.addEventListener('change',()=>{selectedId=sel.value;renderRoute();});
    pick.append(sel);
    toolbar.append(pick);
  }
  body.append(toolbar);
  const layout=el('div',{class:'shared-layout'});
  const papers=el('section',{class:'shared-main'});
  papers.append(el('h2',{class:'shared-heading'},'Papers'));
  const grid=el('div',{class:'paper-grid'});
  const items=allShared();
  if(items.length){
    for(const item of items)grid.append(paperCard(item));
  }else{
    grid.append(el('p',{class:'muted'},'No shared papers yet. Create one or share a private paper.'));
  }
  papers.append(grid);
  const members=el('aside',{class:'panel shared-side'});
  members.append(el('h2',{class:'shared-heading'},'Collaborators'));
  for(const m of group.workspace.members||[]) members.append(memberRow(m));
  layout.append(papers,members);
  body.append(layout);
}
function openPaperCollaboratorForm(workspaceId,paper){
  const body=openShell('Invite collaborator','Only the owner of this shared paper can invite collaborators.');
  const form=el('form',{class:'shared-form'});
  const f=field('GitHub username','login','','text');
  f.input.required=true;
  f.input.placeholder='octocat';
  const submit=el('button',{type:'submit',class:'btn primary'},'Send paper invitation');
  form.append(el('p',{class:'muted'},'Paper: '+(paper.title||'Untitled paper')),f.label,submit);
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const login=f.input.value.trim().replace(/^@/,'');
    if(!login)return;
    submit.disabled=true;
    try{
      await api('/paper-collaborators',{method:'POST',body:JSON.stringify({workspace_id:workspaceId,paper_id:paper.id,login})});
      await refreshAndOpen();
    }catch(err){alert(err.message);}
    finally{submit.disabled=false;}
  });
  body.append(form);
}
function openSharePrivate(workspaceId){
  const papers=privatePapers();
  const body=openShell('Share a private paper','Creates a shared copy; your private paper remains in this browser.');
  if(!papers.length){
    body.append(el('p',{class:'muted'},'You do not have any private papers to share yet.'));
    return;
  }
  const form=el('form',{class:'shared-form'});
  const label=el('label');
  label.append(document.createTextNode('Paper'));
  const select=el('select',{name:'paper'});
  for(const p of papers){
    const o=el('option',{value:p.id},p.title||'Untitled');
    select.append(o);
  }
  label.append(select);
  const submit=el('button',{type:'submit',class:'btn primary'},'Create shared copy');
  form.append(label,submit);
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const p=papers.find(x=>x.id===select.value);
    if(!p)return;
    const copy=structuredClone(p);
    copy.id=crypto.randomUUID();
    copy.shared_from=p.id;
    submit.disabled=true;
    try{
      await api('/shared-papers',{method:'POST',body:JSON.stringify({workspace_id:workspaceId,paper:copy})});
      selectedId=workspaceId;
      await refreshAndOpen();
    }catch(err){alert(err.message);}
    finally{submit.disabled=false;}
  });
  body.append(form);
}
function openPaperForm(existing,workspaceId){
  const p=existing||{id:'',title:'',description:'',authors:'',tags:[],status:'Idea',type:'Full',progress:0,pages:null,overleaf:'',github:'',data:'',notes:'',milestones:[],candidates:[],history:[],collaborator_ids:[]};
  if(existing)bus.dispatchEvent(new CustomEvent('paper-seen',{detail:{paperId:p.id,workspaceId}}));
  const group=model.workspaces.find(g=>g.workspace.id===workspaceId);
  // The service decides ownership (it also knows the workspace-owner rule for very old papers); the local fields are only a fallback.
  const paperOwner=!existing||isOwnerOf(p);
  const ownership=existing?(p.created_by?'Owner @'+p.created_by:(p.viewer_is_owner===true?'You are the paper owner':'Legacy workspace ownership')):'You will become the paper owner';
  const body=openShell(existing?'Edit shared paper':'New shared paper',ownership+'. The paper owner controls invitations and team membership; collaborators can edit and comment.',{page:true});
  const form=el('form',{class:'shared-form'});
  const title=field('Working title','title',p.title);
  title.input.required=true;
  const authors=field('Co-authors','authors',p.authors);
  const progress=field('Progress (%)','progress',String(p.progress||0),'number');
  progress.input.min='0';progress.input.max='100';
  const overleaf=field('Overleaf link','overleaf',p.overleaf||'','url');
  const notes=el('label');
  notes.append(document.createTextNode('Notes'));
  const ta=el('textarea',{name:'notes',rows:'4'});
  ta.value=p.notes||'';
  notes.append(ta);
  const statusLabel=el('label');
  statusLabel.append(document.createTextNode('Status'));
  const status=el('select',{name:'status'});
  for(const s of STAGES.includes(p.status)?STAGES:[...STAGES,p.status]){
    const o=el('option',{value:s},s); if(s===p.status)o.selected=true; status.append(o);
  }
  statusLabel.append(status);
  const collaboratorLabel=el('div',{class:'wide paper-team'});
  collaboratorLabel.append(el('strong',{},'Paper collaborators'));
  const paperCollaborators=group?paperTeam(p,group.workspace):[];
  if(paperCollaborators.length){
    for(const m of paperCollaborators){
      const row=el('div',{class:'member-row paper-member-row'});
      row.append(el('span',{},'@'+m.login));
      if(existing&&paperOwner){
        const remove=el('button',{type:'button',class:'text-btn'},'Remove');
        remove.addEventListener('click',async()=>{
          if(!confirm('Remove @'+m.login+' from this shared paper?'))return;
          try{
            await api('/paper-collaborators/'+encodeURIComponent(m.id)+'?workspace_id='+encodeURIComponent(workspaceId)+'&paper_id='+encodeURIComponent(p.id),{method:'DELETE'});
            await load();
            renderRoute();
          }catch(err){alert(err.message);}
        });
        row.append(remove);
      }
      collaboratorLabel.append(row);
    }
  }else{
    collaboratorLabel.append(el('p',{class:'muted'},existing?'No collaborators have accepted an invitation yet.':'Save the paper first, then invite collaborators.'));
  }
  const pending=Array.isArray(p.pending_collaborators)?p.pending_collaborators:[];
  if(pending.length)collaboratorLabel.append(el('small',{class:'muted'},'Pending: '+pending.map(x=>'@'+x.login).join(', ')));
  collaboratorLabel.append(el('small',{class:'muted'},paperOwner
    ?'Only the paper owner can invite or remove collaborators.'
    :'Only the paper owner can change the collaborator list.'));
  if(existing&&paperOwner){
    const teamActions=el('div',{class:'button-row paper-team-actions'});
    const invite=button('Invite collaborator',true);
    invite.addEventListener('click',()=>openPaperCollaboratorForm(workspaceId,p));
    teamActions.append(invite);
    collaboratorLabel.append(teamActions);
  }
  const candidateLabel=el('label',{class:'wide'});
  candidateLabel.append(document.createTextNode('Candidate venues'));
  const candidate=el('select',{name:'candidates',multiple:'',size:'7'});
  for(const v of venues){
    const o=el('option',{value:v.id},[v.name,v.track].filter(Boolean).join(' · '));
    if((p.candidates||[]).some(c=>c.venue===v.id))o.selected=true;
    candidate.append(o);
  }
  candidateLabel.append(candidate);
  const pickedCandidates=()=>[...candidate.selectedOptions].flatMap(o=>{const kept=(p.candidates||[]).filter(c=>c.venue===o.value);return kept.length?kept:[{venue:o.value,round:'',abstractDone:false}];});
  const MAX_MILESTONES=50;
  const milestones=structuredClone(Array.isArray(p.milestones)?p.milestones:[]).slice(0,MAX_MILESTONES).map((m,i)=>({...m,id:milestoneId(p.id||'new',m,i)}));
  const milestoneBox=el('section',{class:'wide shared-milestones'});
  const drawMilestones=()=>{
    milestoneBox.replaceChildren(el('h3',{},'Milestones'));
    const plan=paperPlan({...p,history:p.history||[],candidates:pickedCandidates()},venues,Date.now());
    const room=Math.max(0,MAX_MILESTONES-milestones.length);
    const added=(plan?.target?backwardPlan(plan.target,milestones,Date.now()):[]).slice(0,room).map(m=>({...m,id:crypto.randomUUID()}));
    if(plan?.target){
      const row=el('div',{class:'button-row'});
      row.append(el('p',{class:'muted'},'Target: '+plan.venue.name+' · '+plan.target.item.date+(plan.target.round?.label?' · '+plan.target.round.label:'')));
      if(added.length){
        const planBtn=button('Plan backwards from deadline');
        planBtn.addEventListener('click',()=>{milestones.push(...added);milestones.sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));drawMilestones();});
        row.append(planBtn);
      }
      milestoneBox.append(row);
    }else{
      milestoneBox.append(el('p',{class:'muted'},'Pick a candidate venue with an open deadline to plan backwards from it.'));
    }
    if(!milestones.length)milestoneBox.append(el('p',{class:'muted'},'No milestones yet.'));
    milestones.forEach((m,i)=>{
      const row=el('label',{class:'milestone-item'});
      const box=el('input',{type:'checkbox'});
      box.checked=Boolean(m.done);
      box.addEventListener('change',()=>{m.done=box.checked;});
      const rm=el('button',{type:'button',class:'text-btn'},'Remove');
      rm.addEventListener('click',e=>{e.preventDefault();milestones.splice(i,1);drawMilestones();});
      row.append(box,el('span',{},m.title||'Untitled'),el('small',{},m.date||'No target date'),rm);
      milestoneBox.append(row);
    });
    const add=el('div',{class:'button-row shared-milestone-add'});
    const mt=el('input',{type:'text',placeholder:'New milestone','aria-label':'New milestone title',maxlength:'200'});
    const md=el('input',{type:'date','aria-label':'New milestone date'});
    const addBtn=button('Add');
    if(!room){addBtn.disabled=true;mt.disabled=true;md.disabled=true;}
    addBtn.addEventListener('click',()=>{const title=mt.value.trim();if(!title||milestones.length>=MAX_MILESTONES)return;milestones.push({id:crypto.randomUUID(),title,date:md.value||'',done:false});milestones.sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));drawMilestones();});
    add.append(mt,md,addBtn);
    milestoneBox.append(add,el('small',{class:'muted'},room?'Milestones are saved with the paper (Save shared paper). Up to '+MAX_MILESTONES+' per paper.':'Limit of '+MAX_MILESTONES+' milestones reached. Remove one to add another.'));
  };
  candidate.addEventListener('change',drawMilestones);
  drawMilestones();
  const actions=el('div',{class:'button-row wide'});
  if(existing&&paperOwner){
    const del=button('Delete');
    del.classList.add('danger');
    del.addEventListener('click',async()=>{
      if(!confirm('Delete this shared paper for all collaborators?'))return;
      try{
        await api('/shared-papers/'+encodeURIComponent(p.id)+'?workspace_id='+encodeURIComponent(workspaceId),{method:'DELETE'});
        await load();
        goShared();
      }catch(err){alert(err.message);}
    });
    actions.append(del);
  }
  const cancel=el('a',{href:'#shared',class:'btn'},'Cancel');
  actions.append(cancel);
  const submit=el('button',{type:'submit',class:'btn primary'},'Save shared paper');
  actions.append(submit);
  // Sections: one <form>, so Save always saves everything; tabs only decide which fields are shown.
  const panel=(id,...children)=>{const d=el('div',{class:'shared-tab-panel shared-form-grid',role:'tabpanel',id:'sp-'+id,'aria-labelledby':'st-'+id,tabindex:'0'});d.append(...children);return d;};
  const detailsPanel=panel('details',title.label,authors.label,statusLabel,progress.label,overleaf.label,notes);
  const teamPanel=panel('team',collaboratorLabel);
  const checklist=cleanChecklist(p.checklist);
  const checklistBox=el('fieldset',{class:'wide shared-checklist'});
  checklistBox.append(el('legend',{},'Submission checklist'));
  const drawChecklist=()=>{
    checklistBox.querySelectorAll('.checklist-item').forEach(n=>n.remove());
    const target=paperPlan({...p,history:p.history||[],candidates:pickedCandidates()},venues,Date.now());
    for(const item of submissionChecklist({...p,checklist},target)){
      const box=el('input',{type:'checkbox'});box.checked=item.done;
      box.addEventListener('change',()=>{checklist[item.id]=box.checked;});
      const text=el('span',{},'');text.append(el('strong',{},item.label));if(item.hint)text.append(el('small',{class:item.warn?'warn':''},item.hint));
      const row=el('label',{class:'check checklist-item'+(item.warn?' warn':'')});row.append(box,text);checklistBox.append(row);
    }
  };
  drawChecklist();
  candidate.addEventListener('change',drawChecklist);
  const venuesPanel=panel('venues',candidateLabel,checklistBox);
  const milestonesPanel=panel('milestones',milestoneBox);
  const tabs=[
    {id:'details',label:'Details',panel:detailsPanel},
    {id:'team',label:'Team',panel:teamPanel,count:()=>(p.collaborator_ids||[]).length},
    {id:'venues',label:'Venues',panel:venuesPanel,count:()=>candidate.selectedOptions.length},
    {id:'milestones',label:'Milestones',panel:milestonesPanel,count:()=>milestones.length}
  ];
  form.append(detailsPanel,teamPanel,venuesPanel,milestonesPanel,actions);
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const selected=pickedCandidates();
    const collaborator_ids=p.collaborator_ids||[];
    const paper={...p,id:p.id||crypto.randomUUID(),title:title.input.value.trim(),authors:authors.input.value.trim(),status:status.value,progress:Number(progress.input.value)||0,overleaf:overleaf.input.value.trim(),notes:ta.value.trim(),collaborator_ids,candidates:selected,milestones,checklist:{...checklist}};
    if(!paper.title)return;
    submit.disabled=true;
    try{
      await api(existing?'/shared-papers/'+encodeURIComponent(paper.id):'/shared-papers',{
        method:existing?'PUT':'POST',
        body:JSON.stringify({workspace_id:workspaceId,paper})
      });
      await load();
      goShared();
    }catch(err){alert(err.message);}
    finally{submit.disabled=false;}
  });
  const tablist=el('div',{class:'shared-tabs',role:'tablist','aria-label':'Paper sections'});
  body.append(tablist,form);
  if(existing){
    const activity=el('section',{class:'shared-section shared-activity shared-tab-panel',role:'tabpanel',id:'sp-activity','aria-labelledby':'st-activity',tabindex:'0'});
    activity.append(el('h3',{},'Comments & activity'));
    const list=el('div',{class:'activity-list'});
    list.append(el('p',{class:'muted'},'Loading activity…'));
    activity.append(list);
    const commentForm=el('form',{class:'comment-form'});
    const comment=el('textarea',{name:'comment',rows:'2',placeholder:'Add a comment for collaborators…',maxlength:'2000'});
    const send=el('button',{type:'submit',class:'btn'},'Comment');
    commentForm.append(comment,send);
    commentForm.addEventListener('submit',async e=>{
      e.preventDefault();
      const text=comment.value.trim();
      if(!text)return;
      send.disabled=true;
      try{
        await api('/shared-papers/'+encodeURIComponent(p.id)+'/activity',{method:'POST',body:JSON.stringify({workspace_id:workspaceId,text})});
        comment.value='';
        await loadActivity(p.id,workspaceId,list);
      }catch(err){alert(err.message);}
      finally{send.disabled=false;}
    });
    activity.append(commentForm);
    body.append(activity);
    tabs.push({id:'activity',label:'Activity',panel:activity,outside:true});
    void loadActivity(p.id,workspaceId,list);
  }
  const buttons=new Map();
  const select=(id,focus=false)=>{
    for(const t of tabs){
      const on=t.id===id;
      t.panel.hidden=!on;
      const b=buttons.get(t.id);
      b.setAttribute('aria-selected',String(on));
      b.tabIndex=on?0:-1;
      if(on&&focus)b.focus();
    }
    actions.hidden=id==='activity';
  };
  const labelFor=t=>t.label+(t.count&&t.count()?' ('+t.count()+')':'');
  for(const t of tabs){
    const b=el('button',{type:'button',class:'shared-tab',role:'tab',id:'st-'+t.id,'aria-controls':'sp-'+t.id},labelFor(t));
    b.addEventListener('click',()=>select(t.id));
    b.addEventListener('keydown',e=>{
      const i=tabs.findIndex(x=>x.id===t.id);
      const next={ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:tabs.length-1}[e.key];
      if(next===undefined)return;
      e.preventDefault();
      select(tabs[(next+tabs.length)%tabs.length].id,true);
    });
    buttons.set(t.id,b);
    tablist.append(b);
  }
  const refreshCounts=()=>{for(const t of tabs)buttons.get(t.id).textContent=labelFor(t);};
  form.addEventListener('change',refreshCounts);
  milestoneBox.addEventListener('click',()=>setTimeout(refreshCounts));
  // A browser validation message must never point at a field on a hidden tab.
  form.addEventListener('invalid',e=>{const t=tabs.find(x=>x.panel.contains(e.target));if(t&&t.panel.hidden)select(t.id);},true);
  select('details');
}
function activityText(item){
  const who=item.user?.login?'@'+item.user.login:'A collaborator';
  if(item.type==='comment')return {title:who,text:item.text||''};
  if(item.type==='created')return {title:who+' created this shared paper',text:''};
  return {title:who+' updated this shared paper',text:''};
}
async function loadActivity(paperId,workspaceId,list){
  try{
    const data=await api('/shared-papers/'+encodeURIComponent(paperId)+'/activity?workspace_id='+encodeURIComponent(workspaceId));
    list.replaceChildren();
    const items=data.activity||[];
    if(!items.length){list.append(el('p',{class:'muted'},'No activity yet.'));return;}
    for(const item of items){
      const copy=activityText(item);
      const row=el('div',{class:'activity-row'});
      const top=el('div',{class:'activity-head'});
      top.append(el('strong',{},copy.title));
      if(item.created_at)top.append(el('time',{datetime:new Date(item.created_at).toISOString()},new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(item.created_at))));
      row.append(top);
      if(copy.text)row.append(el('p',{},copy.text));
      list.append(row);
    }
  }catch(err){
    list.replaceChildren(el('p',{class:'muted'},err.message));
  }
}
async function init(){
  try{venues=await fetch('./venues.json').then(r=>r.ok?r.json():[]);}catch{venues=[];}
  try{
    const overrides=JSON.parse(localStorage.getItem(DATA_KEY)||'{}').overrides||{};
    const merged=new Map(venues.map(v=>[v.id,v]));
    for(const [id,v] of Object.entries(overrides))merged.set(id,v);
    venues=[...merged.values()];
  }catch{}
  bus.addEventListener('open-paper',e=>{
    const {paperId,workspaceId}=e.detail||{};
    if(workspaceId)selectedId=workspaceId;
    if(paperId)location.hash='#shared/paper/'+encodeURIComponent(paperId);
  });
  bus.addEventListener('render-shared',renderRoute);
  bus.addEventListener('refresh-notices',load);
  bus.addEventListener('signed-in',async()=>{
    await load();
    renderRoute();
  });
  await load();
  renderRoute();
  window.addEventListener('focus',async()=>{await load();});
}
init();
