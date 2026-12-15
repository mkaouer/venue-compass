const SESSION_TTL=60*60*24*30;
const OAUTH_TTL=60*10;
const SYNC_MAX_BYTES=1_000_000;
const SYNC_MAX_PAPERS=200;
const SYNC_MAX_TOMBSTONES=1000;
const COMMENT_LIMIT=2000;
const ACTIVITY_LIMIT=30;
const ACTIVITY_CLEANUP=35;
const PAPER_PENDING_LIMIT=20;
const PAPER_COLLABORATOR_LIMIT=50;
const ACTIVITY_CLEANUP_SHARED=15;
const GITHUB_TEX_FILES=8;
const GITHUB_TEX_BYTES=2_000_000;

export default {
  async fetch(request,env){
    try{
      const url=new URL(request.url);

      if(!['GET','HEAD'].includes(request.method)){
        const allowedOrigin=appUrl(env)?.origin||'';
        if(!allowedOrigin||request.headers.get('Origin')!==allowedOrigin)return corsJson(request,env,{error:'Origin not allowed.'},403);
      }
      if(request.method==='OPTIONS')return corsResponse(request,env,null,204);

      if(url.pathname==='/')return new Response('Venue Compass authentication service is running.',{headers:securityHeaders()});

      if(url.pathname==='/github/login'&&request.method==='GET'){
        const state=randomString(32);
        const verifier=randomString(48);
        const challenge=await sha256Base64Url(verifier);
        const authorize=new URL('https://github.com/login/oauth/authorize');
        authorize.searchParams.set('client_id',env.GITHUB_CLIENT_ID);
        authorize.searchParams.set('redirect_uri',url.origin+'/github/callback');
        authorize.searchParams.set('state',state);
        authorize.searchParams.set('scope','offline_access');
        authorize.searchParams.set('code_challenge',challenge);
        authorize.searchParams.set('code_challenge_method','S256');
        const headers=new Headers({Location:authorize.toString(),...securityHeaders()});
        headers.append('Set-Cookie',cookie('vc_oauth_state',state,OAUTH_TTL,'Lax'));
        headers.append('Set-Cookie',cookie('vc_pkce',verifier,OAUTH_TTL,'Lax'));
        return new Response(null,{status:302,headers});
      }

      if(url.pathname==='/github/callback'&&request.method==='GET'){
        const code=url.searchParams.get('code');
        const state=url.searchParams.get('state');
        const cookies=parseCookies(request.headers.get('Cookie')||'');
        if(!code||!state||!cookies.vc_oauth_state||!cookies.vc_pkce||state!==cookies.vc_oauth_state){
          return new Response('Invalid GitHub authorization request.',{status:400,headers:securityHeaders()});
        }
        const tokenResponse=await fetch('https://github.com/login/oauth/access_token',{
          method:'POST',
          headers:{Accept:'application/json','Content-Type':'application/json'},
          body:JSON.stringify({
            client_id:env.GITHUB_CLIENT_ID,
            client_secret:env.GITHUB_CLIENT_SECRET,
            code,
            redirect_uri:url.origin+'/github/callback',
            code_verifier:cookies.vc_pkce
          })
        });
        const tokenData=await tokenResponse.json();
        if(!tokenResponse.ok||!tokenData.access_token)return new Response('GitHub authentication failed.',{status:502,headers:securityHeaders()});
        const user=await fetchGitHubUser(tokenData.access_token);
        if(!user)return new Response('Unable to retrieve GitHub account.',{status:502,headers:securityHeaders()});
        const sessionId=randomString(48);
        const now=Date.now();
        const session={
          user:{id:user.id,login:user.login,name:user.name||user.login,avatar_url:user.avatar_url,html_url:user.html_url},
          access_token:tokenData.access_token,
          refresh_token:tokenData.refresh_token||null,
          access_expires_at:tokenData.expires_in?now+Number(tokenData.expires_in)*1000:null,
          refresh_expires_at:tokenData.refresh_token_expires_in?now+Number(tokenData.refresh_token_expires_in)*1000:null,
          created_at:now
        };
        await env.SESSIONS.put('session:'+sessionId,JSON.stringify(session),{expirationTtl:SESSION_TTL});
        const signed=await makeSessionCookieValue(sessionId,env.SESSION_SECRET);
        const headers=new Headers({Location:url.origin+'/signed-in',...securityHeaders()});
        headers.append('Set-Cookie',clearCookie('vc_oauth_state','Lax'));
        headers.append('Set-Cookie',clearCookie('vc_pkce','Lax'));
        headers.append('Set-Cookie',cookie('vc_session',signed,SESSION_TTL,sessionSameSite(request,env)));
        return new Response(null,{status:302,headers});
      }

      if(url.pathname==='/signed-in'&&request.method==='GET'){
        const result=await requireSession(request,env);
        if(!result)return new Response('Session could not be established.',{status:401,headers:securityHeaders()});
        const name=escapeHtml(result.session.user.name||result.session.user.login);
        const login=escapeHtml(result.session.user.login);
        const avatar=escapeHtml(result.session.user.avatar_url||'');
        // In a popup the app closes this window itself. Only a full-page visit is sent back, and never from inside a popup.
        const app=appUrl(env);
        const appHref=app?escapeHtml(app.href):'';
        const back=app?'<p><a href="'+appHref+'">Return to Venue Compass</a></p>':'';
        const redirect=app?'<script>if(!window.opener)setTimeout(function(){location.replace('+JSON.stringify(app.href).replace(/</g,'\\u003c')+')},3000)</script>':'';
        const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+'<title>Venue Compass</title><style>body{font-family:system-ui,sans-serif;margin:0;background:#f5f7f4;color:#162018;min-height:100vh;display:grid;place-items:center}.card{background:white;padding:32px;border-radius:18px;box-shadow:0 14px 50px rgba(0,0,0,.08);max-width:420px;text-align:center}img{width:72px;height:72px;border-radius:50%}p{color:#5e685f}</style></head><body><main class="card">'+(avatar?'<img src="'+avatar+'" alt="">':'')+'<h1>Signed in successfully</h1><p>Welcome, '+name+' (<strong>@'+login+'</strong>).</p>'+back+'</main>'+redirect+'</body></html>';
        return new Response(html,{headers:{'Content-Type':'text/html; charset=UTF-8',...securityHeaders()}});
      }

      if(url.pathname==='/session'&&request.method==='GET'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{authenticated:false},401);
        return corsJson(request,env,{authenticated:true,user:result.session.user},200);
      }

      if(url.pathname==='/logout'&&request.method==='POST'){
        const result=await getSession(request,env);
        if(result)await env.SESSIONS.delete('session:'+result.id);
        const response=corsJson(request,env,{ok:true},200);
        response.headers.append('Set-Cookie',clearCookie('vc_session',sessionSameSite(request,env)));
        return response;
      }

      if(url.pathname==='/collaboration'&&request.method==='GET'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const user=result.session.user;
        let ids=await getUserWorkspaces(user.id,env);
        // Everyone always has a workspace of their own, even when they were first invited to someone else's paper:
        // that is where "New shared paper" and "Share one of my papers" create things.
        const own=await ensureOwnedWorkspace(user,env,ids.includes('owner-'+user.id));
        ids=[own.id,...ids.filter(id=>id!==own.id)];
        const groups=[];
        const invitations=[];
        for(const id of ids){
          const workspace=await getJson(env,'workspace:'+id);
          if(!workspace)continue;
          const membership=(workspace.members||[]).find(m=>m.id===user.id);
          const allPapers=await listWorkspacePapers(id,env);
          if(membership?.status==='pending'){
            invitations.push({type:'workspace',workspace_id:workspace.id,workspace_name:workspace.name,owner:workspace.owner,invited_at:membership.invited_at||null});
          }
          for(const paper of allPapers){
            const invite=(paper.pending_collaborators||[]).find(x=>x.id===user.id);
            if(invite)invitations.push({type:'paper',workspace_id:workspace.id,workspace_name:workspace.name,paper_id:paper.id,paper_title:paper.title,owner:{id:paper.created_by_id||workspace.owner?.id,login:paper.created_by||workspace.owner?.login},invited_at:invite.invited_at||null});
          }
          const member=isMember(workspace,user.id);
          const accessible=allPapers.filter(p=>canAccessPaper(p,user,workspace));
          const accessibleIds=new Set(accessible.map(p=>p.id));
          const recent=await listWorkspaceRecentActivity(workspace.id,env,50);
          const byPaper=new Map();
          for(const item of recent){
            if(!accessibleIds.has(item.paper_id))continue;
            const list=byPaper.get(item.paper_id)||[];
            if(list.length<5){list.push(item);byPaper.set(item.paper_id,list);}
          }
          const papers=accessible.map(p=>({...p,viewer_is_owner:isPaperOwner(p,user,workspace),recent_activity:byPaper.get(p.id)||[]}));
          if(member||papers.length)groups.push({workspace:workspaceView(workspace,papers,member),papers});
        }
        return corsJson(request,env,{workspaces:groups,invitations},200);
      }

      if(url.pathname==='/collaborators'&&request.method==='POST'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        return corsJson(request,env,{error:'Invite collaborators from a shared paper. Only the paper owner can send invitations.'},400);
      }

      if(url.pathname.startsWith('/collaborators/')&&request.method==='PATCH'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const memberId=Number(decodeURIComponent(url.pathname.slice('/collaborators/'.length)));
        if(memberId!==result.session.user.id)return corsJson(request,env,{error:'You can only respond to your own invitation.'},403);
        const body=await readJson(request);
        const workspaceId=String(body.workspace_id||'');
        const action=String(body.action||'');
        if(!['accept','decline'].includes(action))return corsJson(request,env,{error:'Choose accept or decline.'},400);
        const workspace=await getJson(env,'workspace:'+workspaceId);
        const member=workspace?.members?.find(m=>m.id===memberId);
        if(!workspace||!member||member.status!=='pending')return corsJson(request,env,{error:'Pending invitation not found.'},404);
        if(action==='decline'){
          workspace.members=workspace.members.filter(m=>m.id!==memberId);
          await env.SESSIONS.put('workspace:'+workspace.id,JSON.stringify(workspace));
          await releaseWorkspaceIndex(workspace,[memberId],env);
          return corsJson(request,env,{ok:true,status:'declined'},200);
        }
        member.status='active';
        member.accepted_at=Date.now();
        await env.SESSIONS.put('workspace:'+workspace.id,JSON.stringify(workspace));
        return corsJson(request,env,{ok:true,status:'active',workspace},200);
      }

      if(url.pathname.startsWith('/collaborators/')&&request.method==='DELETE'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const memberId=Number(decodeURIComponent(url.pathname.slice('/collaborators/'.length)));
        const workspace=await ensureOwnedWorkspace(result.session.user,env);
        if(workspace.owner.id!==result.session.user.id)return corsJson(request,env,{error:'Only the workspace owner can remove collaborators.'},403);
        const member=workspace.members.find(m=>m.id===memberId);
        if(!member||member.role==='owner')return corsJson(request,env,{error:'Collaborator not found.'},404);
        workspace.members=workspace.members.filter(m=>m.id!==memberId);
        await env.SESSIONS.put('workspace:'+workspace.id,JSON.stringify(workspace));
        await releaseWorkspaceIndex(workspace,[memberId],env);
        return corsJson(request,env,{ok:true},200);
      }

      // Paper-level collaboration. People invited to one paper are tied to that paper only: they are never added to the
      // workspace member list, which is what authorizes access to the workspace's older (workspace-scoped) papers.
      if(url.pathname==='/paper-collaborators'&&request.method==='POST'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const user=result.session.user;
        const body=await readJson(request);
        const ctx=await loadPaperContext(env,String(body.workspace_id||''),String(body.paper_id||''),user);
        if(ctx.error)return corsJson(request,env,{error:ctx.error},ctx.status);
        const {workspace,paper,paperKey}=ctx;
        if(!isPaperOwner(paper,user,workspace))return corsJson(request,env,{error:'Only the shared paper owner can invite collaborators.'},403);
        const login=String(body.login||'').trim().replace(/^@/,'');
        if(!login)return corsJson(request,env,{error:'GitHub username is required.'},400);
        const target=await fetchGitHubLogin(login,result.session.access_token);
        if(!target)return corsJson(request,env,{error:'GitHub user not found.'},404);
        if(target.id===user.id)return corsJson(request,env,{error:'You already own this shared paper.'},400);
        if(canAccessPaper(paper,target,workspace))return corsJson(request,env,{error:'This person already has access to this paper.'},409);
        paper.pending_collaborators=Array.isArray(paper.pending_collaborators)?paper.pending_collaborators:[];
        if(paper.pending_collaborators.some(x=>x.id===target.id))return corsJson(request,env,{error:'An invitation is already pending for this paper.'},409);
        if(paper.pending_collaborators.length>=PAPER_PENDING_LIMIT)return corsJson(request,env,{error:'Too many pending invitations on this paper. Wait for responses or cancel some.'},400);
        if((paper.collaborator_ids||[]).length>=PAPER_COLLABORATOR_LIMIT)return corsJson(request,env,{error:'This paper has reached its collaborator limit.'},400);
        // The owner is verified above, so record their ID on papers that only stored a login.
        if(!paper.created_by_id){paper.created_by_id=user.id;paper.created_by=paper.created_by||user.login;}
        if(paper.access_model!=='paper'){
          // First invitation on an older paper: keep the workspace members who could already work on it.
          const keep=(workspace.members||[]).filter(m=>m.status!=='pending'&&m.id!==paper.created_by_id);
          paper.collaborator_ids=[...new Set([...(paper.collaborator_ids||[]).map(Number),...keep.map(m=>m.id)])];
          paper.collaborators=[...(paper.collaborators||[]),...keep.filter(m=>!(paper.collaborators||[]).some(c=>c.id===m.id)).map(profileOf)];
          paper.access_model='paper';
        }
        paper.pending_collaborators.push({...profileOf(target),invited_at:Date.now(),invited_by:user.login});
        await env.SESSIONS.put(paperKey,JSON.stringify(paper));
        await addUserWorkspace(target.id,workspace.id,env);
        return corsJson(request,env,{paper:{...paper,viewer_is_owner:true},status:'pending'},201);
      }

      if(url.pathname.startsWith('/paper-invitations/')&&request.method==='PATCH'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const memberId=Number(decodeURIComponent(url.pathname.slice('/paper-invitations/'.length)));
        if(memberId!==result.session.user.id)return corsJson(request,env,{error:'You can only respond to your own invitation.'},403);
        const body=await readJson(request);
        const workspaceId=String(body.workspace_id||'');
        const paperId=String(body.paper_id||'');
        const action=String(body.action||'');
        if(!['accept','decline'].includes(action))return corsJson(request,env,{error:'Choose accept or decline.'},400);
        const workspace=await getJson(env,'workspace:'+workspaceId);
        const paperKey='workspace-paper:'+workspaceId+':'+paperId;
        const paper=await getJson(env,paperKey);
        const pending=paper?.pending_collaborators?.find(x=>x.id===memberId);
        if(!workspace||!paper||!pending)return corsJson(request,env,{error:'Pending paper invitation not found.'},404);
        paper.pending_collaborators=paper.pending_collaborators.filter(x=>x.id!==memberId);
        if(action==='accept'){
          paper.collaborator_ids=[...new Set([...(paper.collaborator_ids||[]).map(Number),memberId])];
          paper.collaborators=[...(paper.collaborators||[]).filter(c=>c.id!==memberId),{...profileOf(pending),joined_at:Date.now()}];
        }
        await env.SESSIONS.put(paperKey,JSON.stringify(paper));
        // Declining never touches workspace membership; it only drops the lookup entry when nothing else ties them here.
        if(action==='decline')await releaseWorkspaceIndex(workspace,[memberId],env);
        return corsJson(request,env,{ok:true,status:action==='accept'?'active':'declined'},200);
      }

      if(url.pathname.startsWith('/paper-collaborators/')&&request.method==='DELETE'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const user=result.session.user;
        const memberId=Number(decodeURIComponent(url.pathname.slice('/paper-collaborators/'.length)));
        const ctx=await loadPaperContext(env,String(url.searchParams.get('workspace_id')||''),String(url.searchParams.get('paper_id')||''),user);
        if(ctx.error)return corsJson(request,env,{error:ctx.error},ctx.status);
        const {workspace,paper,paperKey}=ctx;
        if(!isPaperOwner(paper,user,workspace))return corsJson(request,env,{error:'Only the shared paper owner can remove collaborators.'},403);
        const isCollaborator=(paper.collaborator_ids||[]).map(Number).includes(memberId);
        const isPending=(paper.pending_collaborators||[]).some(x=>x.id===memberId);
        if(!isCollaborator&&!isPending)return corsJson(request,env,{error:'Paper collaborator not found.'},404);
        paper.collaborator_ids=(paper.collaborator_ids||[]).map(Number).filter(id=>id!==memberId);
        paper.collaborators=(paper.collaborators||[]).filter(c=>c.id!==memberId);
        paper.pending_collaborators=(paper.pending_collaborators||[]).filter(x=>x.id!==memberId);
        await env.SESSIONS.put(paperKey,JSON.stringify(paper));
        await releaseWorkspaceIndex(workspace,[memberId],env);
        return corsJson(request,env,{ok:true,paper:{...paper,viewer_is_owner:true}},200);
      }

      if(url.pathname==='/shared-papers'&&request.method==='POST'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const body=await readJson(request);
        const workspace=await getAuthorizedWorkspace(body.workspace_id,result.session.user.id,env);
        if(!workspace)return corsJson(request,env,{error:'Shared workspace not found.'},403);
        const paper=normalizePaper(body.paper);
        if(!paper.title)return corsJson(request,env,{error:'Paper title is required.'},400);
        const paperKey='workspace-paper:'+workspace.id+':'+paper.id;
        if(await env.SESSIONS.get(paperKey))return corsJson(request,env,{error:'A shared paper with this ID already exists.'},409);
        paper.collaborator_ids=[];
        paper.collaborators=[];
        paper.pending_collaborators=[];
        paper.access_model='paper';
        paper.activity_id=crypto.randomUUID();
        paper.created_at=Date.now();
        paper.created_by=result.session.user.login;
        paper.created_by_id=result.session.user.id;
        paper.updated_at=paper.created_at;
        paper.updated_by=result.session.user.login;
        await env.SESSIONS.put(paperKey,JSON.stringify(paper));
        await addPaperActivity(workspace.id,paper.activity_id,{type:'created',paperId:paper.id,user:publicUser(result.session.user)},env);
        return corsJson(request,env,{paper},201);
      }

      if(url.pathname.startsWith('/shared-papers/')&&url.pathname.endsWith('/activity')&&(request.method==='GET'||request.method==='POST')){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const paperId=decodeURIComponent(url.pathname.slice('/shared-papers/'.length,-'/activity'.length));
        const body=request.method==='POST'?await readJson(request):{};
        const workspaceId=request.method==='GET'?url.searchParams.get('workspace_id'):String(body.workspace_id||'');
        const ctx=await loadPaperContext(env,String(workspaceId||''),paperId,result.session.user);
        if(ctx.error)return corsJson(request,env,{error:ctx.error},ctx.status);
        const {workspace,paper}=ctx;
        if(request.method==='GET'){
          const activity=paper.activity_id?await listPaperActivity(workspace.id,paper.activity_id,env):[];
          return corsJson(request,env,{activity},200);
        }
        const text=String(body.text||'').trim();
        if(!text)return corsJson(request,env,{error:'Comment cannot be empty.'},400);
        if(text.length>COMMENT_LIMIT)return corsJson(request,env,{error:'Comments can be at most '+COMMENT_LIMIT+' characters.'},400);
        // Papers shared before activity existed get their activity ID once; the activity entry itself is independent.
        if(!paper.activity_id){
          paper.activity_id=crypto.randomUUID();
          await env.SESSIONS.put('workspace-paper:'+workspace.id+':'+paperId,JSON.stringify(paper));
        }
        const item=await addPaperActivity(workspace.id,paper.activity_id,{type:'comment',text,paperId,user:publicUser(result.session.user)},env);
        return corsJson(request,env,{activity:item},201);
      }

      if(url.pathname.startsWith('/shared-papers/')&&(request.method==='PUT'||request.method==='DELETE')){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const paperId=decodeURIComponent(url.pathname.slice('/shared-papers/'.length));
        const body=request.method==='PUT'?await readJson(request):{};
        const workspaceId=request.method==='PUT'?body.workspace_id:url.searchParams.get('workspace_id');
        const ctx=await loadPaperContext(env,String(workspaceId||''),paperId,result.session.user);
        if(ctx.error)return corsJson(request,env,{error:ctx.error},ctx.status);
        const {workspace,paperKey}=ctx;
        const existing=ctx.paper;
        if(request.method==='DELETE'){
          if(!isPaperOwner(existing,result.session.user,workspace))return corsJson(request,env,{error:'Only the shared paper owner can delete this paper.'},403);
          await env.SESSIONS.delete(paperKey);
          const affected=[...(existing.collaborator_ids||[]),...(existing.pending_collaborators||[]).map(x=>x.id)].map(Number);
          // The comments belong to the paper's own activity ID, so a new paper with the same ID never sees them.
          // Remove the newest ones now (a Worker request can only make a limited number of KV calls); any older
          // leftovers are unreachable.
          if(existing.activity_id){
            // Fewer comments are removed when people also have to be released, to stay inside the per-request KV budget.
            const page=await env.SESSIONS.list({prefix:activityPrefix(workspace.id,existing.activity_id),limit:affected.length?ACTIVITY_CLEANUP_SHARED:ACTIVITY_CLEANUP});
            for(const key of page.keys)await env.SESSIONS.delete(key.name);
          }
          if(affected.length)await releaseWorkspaceIndex(workspace,affected,env);
          return corsJson(request,env,{ok:true},200);
        }
        const paper=normalizePaper(body.paper);
        if(!paper.title)return corsJson(request,env,{error:'Paper title is required.'},400);
        paper.id=paperId;
        paper.collaborator_ids=Array.isArray(existing.collaborator_ids)?existing.collaborator_ids:[];
        paper.collaborators=Array.isArray(existing.collaborators)?existing.collaborators:[];
        paper.pending_collaborators=Array.isArray(existing.pending_collaborators)?existing.pending_collaborators:[];
        paper.access_model=existing.access_model||'workspace';
        paper.activity_id=existing.activity_id||crypto.randomUUID();
        paper.created_at=existing.created_at||existing.updated_at||Date.now();
        // Owner fields come from the stored paper. Only when nothing was recorded does the workspace owner count as the owner,
        // and a login-only record is completed with the ID of that same person, never with someone else's.
        const unrecorded=!existing.created_by_id&&!existing.created_by;
        paper.created_by=existing.created_by||(unrecorded?workspace.owner?.login||'':'');
        paper.created_by_id=existing.created_by_id||(existing.created_by&&existing.created_by===result.session.user.login?result.session.user.id:(unrecorded?workspace.owner?.id||null:null));
        paper.updated_at=Date.now();
        paper.updated_by=result.session.user.login;
        await env.SESSIONS.put(paperKey,JSON.stringify(paper));
        await addPaperActivity(workspace.id,paper.activity_id,{type:'updated',paperId,user:publicUser(result.session.user)},env);
        return corsJson(request,env,{paper},200);
      }

      if(url.pathname==='/sync'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const key='private-sync:'+result.session.user.id;
        if(request.method==='GET'){
          const stored=await getJson(env,key)||{papers:[],deleted:{},rev:0};
          return corsJson(request,env,{papers:stored.papers||[],deleted:stored.deleted||{},rev:stored.rev||0,disabled:Boolean(stored.disabled)},200);
        }
        if(request.method==='DELETE'){
          // Keep a small marker instead of deleting the key. It holds no paper data, but it bumps the revision and
          // blocks writers that were already running, so they cannot recreate the cloud copy after the user deleted it.
          const current=await getJson(env,key)||{rev:0};
          await env.SESSIONS.put(key,JSON.stringify({papers:[],deleted:{},rev:(current.rev||0)+1,disabled:true,updated_at:Date.now()}));
          return corsJson(request,env,{ok:true},200);
        }
        if(request.method==='PUT'){
          const text=await request.text();
          if(new TextEncoder().encode(text).byteLength>SYNC_MAX_BYTES)return corsJson(request,env,{error:'Your papers are too large to sync.'},413);
          let body;try{body=JSON.parse(text);}catch{return corsJson(request,env,{error:'Invalid JSON.'},400);}
          const papers=Array.isArray(body.papers)?body.papers:null;
          if(!papers||papers.length>SYNC_MAX_PAPERS)return corsJson(request,env,{error:'Too many papers to sync.'},413);
          const ids=new Set();
          const clean=[];
          for(const input of papers){
            const paper=normalizePaper(input);
            if(!paper.title||ids.has(paper.id))return corsJson(request,env,{error:'Each paper needs a unique ID and a title.'},400);
            ids.add(paper.id);
            paper.updated_at=Number.isFinite(input.updated_at)?input.updated_at:0;
            delete paper.sample;
            clean.push(paper);
          }
          const entries=Object.entries(body.deleted&&typeof body.deleted==='object'?body.deleted:{});
          if(entries.length>SYNC_MAX_TOMBSTONES)return corsJson(request,env,{error:'Too many deleted-paper records to sync.'},413);
          const deleted={};
          for(const [id,ts] of entries){
            if(!Number.isFinite(ts)||String(id).length>100)return corsJson(request,env,{error:'Invalid deleted-paper record.'},400);
            deleted[id]=ts;
          }
          const current=await getJson(env,key)||{rev:0};
          if(current.disabled&&body.enable!==true)return corsJson(request,env,{error:'Sync was turned off for this account.',disabled:true,rev:current.rev},403);
          if(Number(body.base_rev)!==(current.rev||0))return corsJson(request,env,{error:'Your papers changed on another device. Syncing again.',rev:current.rev},409);
          const stored={papers:clean,deleted,rev:(current.rev||0)+1,updated_at:Date.now()};
          await env.SESSIONS.put(key,JSON.stringify(stored));
          return corsJson(request,env,stored,200);
        }
      }

      if(url.pathname==='/github/tex'&&request.method==='GET'){
        const result=await requireSession(request,env);
        if(!result)return corsJson(request,env,{error:'Sign in required.'},401);
        const match=/^([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})$/.exec(url.searchParams.get('repo')||'');
        if(!match||match[1]==='.'||match[1]==='..'||match[2]==='.'||match[2]==='..')return corsJson(request,env,{error:'Enter a repository as owner/name.'},400);
        const [,owner,name]=match;
        // The branch is validated exactly as sent (no trimming), so a blank or padded value is rejected instead of silently reading the default branch.
        const rawRef=url.searchParams.get('ref');
        if(rawRef!==null&&!/^(?!-)(?!.*\.\.)[A-Za-z0-9._/@+-]{1,200}$/.test(rawRef))return corsJson(request,env,{error:'That branch or tag name is not valid.'},400);
        const token=result.session.access_token;
        const meta=await githubApi('/repos/'+owner+'/'+name,token);
        if(meta.status===404)return corsJson(request,env,{error:'Repository not found, or the Venue Compass GitHub app cannot access it. Public repositories always work.'},404);
        if(!meta.ok)return corsJson(request,env,{error:'GitHub could not be reached. Try again shortly.'},502);
        const repo=await meta.json();
        const wanted=rawRef===null?'':rawRef;
        let treeRef=repo.default_branch;
        let usedRef=repo.default_branch;
        if(wanted){
          // A branch, tag or commit; the commit gives the exact tree to read, so names containing "/" work too.
          const commit=await githubApi('/repos/'+owner+'/'+name+'/commits/'+encodeURIComponent(wanted),token);
          if(commit.status===404||commit.status===422)return corsJson(request,env,{error:'Branch or tag "'+wanted+'" was not found in this repository.'},404);
          if(!commit.ok)return corsJson(request,env,{error:'GitHub could not be reached. Try again shortly.'},502);
          const data=await commit.json();
          treeRef=data&&data.commit&&data.commit.tree&&data.commit.tree.sha;
          if(!treeRef)return corsJson(request,env,{error:'That branch could not be read.'},502);
          usedRef=wanted;
        }
        const tree=await githubApi('/repos/'+owner+'/'+name+'/git/trees/'+encodeURIComponent(treeRef)+'?recursive=1',token);
        if(!tree.ok)return corsJson(request,env,{error:'The repository files could not be listed.'},502);
        let listing=await tree.json();
        if(listing.truncated){
          // Very large repository: GitHub cut the recursive listing short, so ranking it would miss files.
          // Fall back to the top level only, where main.tex normally lives.
          const top=await githubApi('/repos/'+owner+'/'+name+'/git/trees/'+encodeURIComponent(treeRef),token);
          listing=top.ok?await top.json():{tree:[]};
          if(!(listing.tree||[]).some(f=>f.type==='blob'&&/\.tex$/i.test(f.path)))return corsJson(request,env,{error:'This repository is too large to scan and has no .tex files at its top level. Paste your LaTeX instead.'},413);
        }
        const preferred=path=>/(^|\/)(main|paper|manuscript)\.tex$/i.test(path)?0:1;
        const candidates=(listing.tree||[])
          .filter(f=>f.type==='blob'&&/\.tex$/i.test(f.path)&&f.size<=1000000)
          .sort((a,b)=>preferred(a.path)-preferred(b.path)||a.path.split('/').length-b.path.split('/').length)
          .slice(0,GITHUB_TEX_FILES);
        const files=[];
        let total=0;
        for(const file of candidates){
          if(total+file.size>GITHUB_TEX_BYTES)continue;
          const blob=await githubApi('/repos/'+owner+'/'+name+'/git/blobs/'+encodeURIComponent(file.sha),token,'application/vnd.github.raw+json');
          if(!blob.ok)continue;
          const text=await blob.text();
          const bytes=new TextEncoder().encode(text).byteLength;
          if(total+bytes>GITHUB_TEX_BYTES)continue;
          total+=bytes;
          files.push({name:file.path,text});
        }
        return corsJson(request,env,{repo:owner+'/'+name,ref:usedRef,files},200);
      }

      return new Response('Not found',{status:404,headers:securityHeaders()});
    }catch(error){
      console.error(error);
      return new Response('Authentication service error.',{status:500,headers:securityHeaders()});
    }
  }
};

async function ensureOwnedWorkspace(user,env,indexed=false){
  const id='owner-'+user.id;
  let workspace=await getJson(env,'workspace:'+id);
  if(!workspace){
    workspace={
      id,
      name:(user.name||user.login)+' shared workspace',
      owner:{id:user.id,login:user.login,name:user.name||user.login,avatar_url:user.avatar_url},
      members:[{id:user.id,login:user.login,name:user.name||user.login,avatar_url:user.avatar_url,role:'owner',status:'active'}],
      created_at:Date.now()
    };
    await env.SESSIONS.put('workspace:'+id,JSON.stringify(workspace));
  }else{
    const owner=workspace.members.find(m=>m.id===user.id);
    if(owner){
      owner.login=user.login;owner.name=user.name||user.login;owner.avatar_url=user.avatar_url;owner.role='owner';owner.status='active';
    }
    workspace.owner={id:user.id,login:user.login,name:user.name||user.login,avatar_url:user.avatar_url};
    await env.SESSIONS.put('workspace:'+id,JSON.stringify(workspace));
  }
  if(!indexed)await addUserWorkspace(user.id,id,env);
  return workspace;
}
async function getAuthorizedWorkspace(id,userId,env){
  if(!id)return null;
  const workspace=await getJson(env,'workspace:'+id);
  return workspace&&isMember(workspace,userId)?workspace:null;
}
function isMember(workspace,userId){return Array.isArray(workspace.members)&&workspace.members.some(m=>m.id===userId&&m.status!=='pending');}
function profileOf(user){return {id:user.id,login:user.login,name:user.name||user.login,avatar_url:user.avatar_url||''};}
function isPaperOwner(paper,user,workspace){
  if(!paper)return false;
  if(paper.created_by_id)return paper.created_by_id===user.id;
  if(paper.created_by)return paper.created_by===user.login;
  // Very old papers recorded no creator at all: the workspace owner is the owner.
  return Boolean(workspace&&workspace.owner)&&workspace.owner.id===user.id;
}
function canAccessPaper(paper,user,workspace){
  if(!paper)return false;
  if(paper.access_model!=='paper')return isMember(workspace,user.id);
  return isPaperOwner(paper,user,workspace)||(Array.isArray(paper.collaborator_ids)&&paper.collaborator_ids.map(Number).includes(user.id));
}
function hasPaperTie(paper,userId){
  return paper.created_by_id===userId||(paper.collaborator_ids||[]).map(Number).includes(userId)||(paper.pending_collaborators||[]).some(x=>x.id===userId);
}
// A person invited to a paper is not a workspace member. The per-user workspace index below only lets them find the
// workspace, so it is dropped when no membership and no paper relationship remains.
async function releaseWorkspaceIndex(workspace,userIds,env){
  const ids=[...new Set(userIds.map(Number))].filter(id=>id&&!(workspace.members||[]).some(m=>m.id===id));
  if(!ids.length)return;
  const papers=await listWorkspacePapers(workspace.id,env);
  for(const id of ids){
    if(papers.some(p=>hasPaperTie(p,id)))continue;
    await removeUserWorkspace(id,workspace.id,env);
  }
}
// Someone who is not a workspace member sees only the people attached to the papers they can open.
function workspaceView(workspace,papers,member){
  if(member)return workspace;
  const ids=new Set([workspace.owner?.id]);
  for(const p of papers){
    if(p.created_by_id)ids.add(p.created_by_id);
    for(const id of p.collaborator_ids||[])ids.add(Number(id));
  }
  return {...workspace,members:(workspace.members||[]).filter(m=>ids.has(m.id)&&m.status!=='pending')};
}
async function loadPaperContext(env,workspaceId,paperId,user){
  const workspace=workspaceId?await getJson(env,'workspace:'+workspaceId):null;
  if(!workspace)return {error:'Shared workspace not found.',status:403};
  const paperKey='workspace-paper:'+workspace.id+':'+paperId;
  const paper=await getJson(env,paperKey);
  const member=isMember(workspace,user.id);
  if(!paper)return member?{error:'Shared paper not found.',status:404}:{error:'Shared workspace not found.',status:403};
  if(!canAccessPaper(paper,user,workspace))return member?{error:'You do not have access to this shared paper.',status:403}:{error:'Shared workspace not found.',status:403};
  return {workspace,paper,paperKey};
}
// One KV key per membership, so concurrent invitations or declines never overwrite each other's entry.
function userWorkspaceKey(userId,workspaceId){return 'user-workspace:'+userId+':'+workspaceId;}
async function getUserWorkspaces(userId,env){
  const legacyKey='user-workspaces:'+userId;
  const legacy=await getJson(env,legacyKey);
  if(Array.isArray(legacy)){
    // One-time migration from the old single-array index.
    for(const id of legacy)await env.SESSIONS.put(userWorkspaceKey(userId,id),'1');
    await env.SESSIONS.delete(legacyKey);
  }
  const prefix='user-workspace:'+userId+':';
  const ids=[];
  let cursor;
  do{
    const page=await env.SESSIONS.list({prefix,cursor,limit:1000});
    for(const k of page.keys)ids.push(k.name.slice(prefix.length));
    cursor=page.list_complete?undefined:page.cursor;
  }while(cursor);
  return ids;
}
async function addUserWorkspace(userId,workspaceId,env){await env.SESSIONS.put(userWorkspaceKey(userId,workspaceId),'1');}
async function removeUserWorkspace(userId,workspaceId,env){await env.SESSIONS.delete(userWorkspaceKey(userId,workspaceId));}
async function getJson(env,key){
  const raw=await env.SESSIONS.get(key);
  if(!raw)return null;
  try{return JSON.parse(raw);}catch{return null;}
}
async function listWorkspacePapers(workspaceId,env){
  const papers=[];
  let cursor=undefined;
  do{
    const page=await env.SESSIONS.list({prefix:'workspace-paper:'+workspaceId+':',cursor});
    for(const key of page.keys){
      const paper=await getJson(env,key.name);
      if(paper)papers.push(paper);
    }
    cursor=page.list_complete?undefined:page.cursor;
  }while(cursor);
  papers.sort((a,b)=>(b.updated_at||0)-(a.updated_at||0));
  return papers;
}
function publicUser(user){return{id:user.id,login:user.login,name:user.name||user.login,avatar_url:user.avatar_url||''};}
// Activity items are separate KV keys named <workspace>:<activity id>:<reverse time>-<uuid>. The reverse time makes a
// plain key listing newest first, so a request reads only the newest ACTIVITY_LIMIT items.
function activityPrefix(workspaceId,activityId){return 'workspace-activity:'+workspaceId+':'+activityId+':';}
function recentActivityPrefix(workspaceId){return 'workspace-recent-activity:'+workspaceId+':';}
async function addPaperActivity(workspaceId,activityId,input,env){
  const item={id:crypto.randomUUID(),type:String(input.type||'updated'),text:String(input.text||''),user:input.user||null,created_at:Date.now()};
  const reverse=String(9999999999999-item.created_at).padStart(13,'0');
  await env.SESSIONS.put(activityPrefix(workspaceId,activityId)+reverse+'-'+item.id,JSON.stringify(item));
  const summary={id:item.id,paper_id:String(input.paperId||''),type:item.type,text:item.text.slice(0,180),user:item.user?{id:item.user.id,login:item.user.login}:null,created_at:item.created_at};
  await env.SESSIONS.put(recentActivityPrefix(workspaceId)+reverse+'-'+item.id,JSON.stringify(summary));
  return item;
}
async function listWorkspaceRecentActivity(workspaceId,env,limit=50){
  const page=await env.SESSIONS.list({prefix:recentActivityPrefix(workspaceId),limit});
  const items=[];
  for(const key of page.keys){const item=await getJson(env,key.name);if(item)items.push(item);}
  return items.sort((a,b)=>(b.created_at||0)-(a.created_at||0));
}
async function listPaperActivity(workspaceId,activityId,env){
  const page=await env.SESSIONS.list({prefix:activityPrefix(workspaceId,activityId),limit:ACTIVITY_LIMIT});
  const items=[];
  for(const key of page.keys){const item=await getJson(env,key.name);if(item)items.push(item);}
  return items.sort((a,b)=>(b.created_at||0)-(a.created_at||0));
}
async function readJson(request){try{return await request.json();}catch{return {};}}
const MILESTONE_LIMIT=50;
function realDate(value){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||''));
  if(!m)return false;
  const date=new Date(Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3])));
  return date.toISOString().slice(0,10)===m[0];
}
function cleanMilestones(list){
  if(!Array.isArray(list))return [];
  const seen=new Set();
  // Drop unusable entries first, then cap, so blanks can't push valid milestones past the limit.
  return list.map(m=>{
    let id=/^[A-Za-z0-9._:-]{1,160}$/.test(String(m&&m.id||''))?String(m.id):crypto.randomUUID();
    while(seen.has(id))id=crypto.randomUUID();
    seen.add(id);
    return {
      id,
      title:String(m&&m.title||'').trim().slice(0,200),
      date:realDate(m&&m.date)?String(m.date):'',
      done:Boolean(m)&&m.done===true
    };
  }).filter(m=>m.title).slice(0,MILESTONE_LIMIT);
}
const CHECKLIST_IDS=['pages','anon','abstract','artifact','ethics'];
function cleanChecklist(value){
  const source=value&&typeof value==='object'?value:{};
  return Object.fromEntries(CHECKLIST_IDS.map(id=>[id,source[id]===true]));
}
function normalizePaper(input){
  const p=input&&typeof input==='object'?input:{};
  const out={
    ...p,
    id:String(p.id||crypto.randomUUID()),
    title:String(p.title||'').slice(0,180),
    description:String(p.description||''),
    authors:String(p.authors||''),
    tags:Array.isArray(p.tags)?p.tags.map(String).slice(0,50):[],
    status:String(p.status||'Idea'),
    type:String(p.type||'Full'),
    progress:Math.max(0,Math.min(100,Number(p.progress)||0)),
    pages:p.pages==null?null:Number(p.pages)||null,
    overleaf:String(p.overleaf||''),
    github:String(p.github||''),
    data:String(p.data||''),
    notes:String(p.notes||''),
    milestones:cleanMilestones(p.milestones),
    checklist:cleanChecklist(p.checklist),
    candidates:Array.isArray(p.candidates)?p.candidates:[],
    history:Array.isArray(p.history)?p.history:[]
  };
  delete out.viewer_is_owner;
  delete out.recent_activity;
  return out;
}

async function requireSession(request,env){
  const result=await getSession(request,env);
  if(!result)return null;
  const refreshed=await refreshIfNeeded(result.id,result.session,env);
  return refreshed?{id:result.id,session:refreshed}:null;
}
async function getSession(request,env){
  const cookies=parseCookies(request.headers.get('Cookie')||'');
  if(!cookies.vc_session)return null;
  const id=await verifySessionCookieValue(cookies.vc_session,env.SESSION_SECRET);
  if(!id)return null;
  const stored=await env.SESSIONS.get('session:'+id);
  if(!stored)return null;
  try{return{id,session:JSON.parse(stored)}}catch{return null}
}
async function refreshIfNeeded(id,session,env){
  if(!session.access_expires_at||session.access_expires_at>Date.now()+5*60*1000)return session;
  if(!session.refresh_token){await env.SESSIONS.delete('session:'+id);return null;}
  const response=await fetch('https://github.com/login/oauth/access_token',{
    method:'POST',
    headers:{Accept:'application/json','Content-Type':'application/json'},
    body:JSON.stringify({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,grant_type:'refresh_token',refresh_token:session.refresh_token})
  });
  const data=await response.json();
  if(!response.ok||!data.access_token){await env.SESSIONS.delete('session:'+id);return null;}
  const now=Date.now();
  session.access_token=data.access_token;
  session.access_expires_at=data.expires_in?now+Number(data.expires_in)*1000:null;
  if(data.refresh_token)session.refresh_token=data.refresh_token;
  session.refresh_expires_at=data.refresh_token_expires_in?now+Number(data.refresh_token_expires_in)*1000:session.refresh_expires_at;
  await env.SESSIONS.put('session:'+id,JSON.stringify(session),{expirationTtl:SESSION_TTL});
  return session;
}
async function fetchGitHubUser(token){
  const r=await fetch('https://api.github.com/user',{headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'User-Agent':'Venue-Compass','X-GitHub-Api-Version':'2022-11-28'}});
  return r.ok?r.json():null;
}
function githubApi(path,token,accept='application/vnd.github+json'){
  return fetch('https://api.github.com'+path,{headers:{Accept:accept,Authorization:'Bearer '+token,'User-Agent':'Venue-Compass','X-GitHub-Api-Version':'2022-11-28'}});
}
async function fetchGitHubLogin(login,token){
  const r=await fetch('https://api.github.com/users/'+encodeURIComponent(login),{headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'User-Agent':'Venue-Compass','X-GitHub-Api-Version':'2022-11-28'}});
  return r.ok?r.json():null;
}
async function makeSessionCookieValue(id,secret){return id+'.'+await hmacSign(id,secret);}
async function verifySessionCookieValue(value,secret){
  const i=value.lastIndexOf('.');
  if(i<1)return null;
  const id=value.slice(0,i),sig=value.slice(i+1);
  const key=await hmacKey(secret);
  let provided;try{provided=base64UrlDecode(sig)}catch{return null}
  const valid=await crypto.subtle.verify('HMAC',key,provided,new TextEncoder().encode(id));
  return valid?id:null;
}
async function hmacSign(value,secret){
  const key=await hmacKey(secret);
  const sig=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(value));
  return base64UrlEncode(new Uint8Array(sig));
}
function hmacKey(secret){return crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
async function sha256Base64Url(value){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return base64UrlEncode(new Uint8Array(digest));
}
function cookie(name,value,maxAge,sameSite='Lax'){return name+'='+encodeURIComponent(value)+'; HttpOnly; Secure; SameSite='+sameSite+'; Path=/; Max-Age='+maxAge;}
function clearCookie(name,sameSite='Lax'){return name+'=; HttpOnly; Secure; SameSite='+sameSite+'; Path=/; Max-Age=0';}
function parseCookies(header){
  const out={};
  for(const part of header.split(';')){
    const item=part.trim();if(!item)continue;
    const i=item.indexOf('=');if(i<0)continue;
    try{out[item.slice(0,i)]=decodeURIComponent(item.slice(i+1));}catch{out[item.slice(0,i)]=item.slice(i+1);}
  }
  return out;
}
function corsJson(request,env,value,status=200){
  return corsResponse(request,env,JSON.stringify(value),status);
}
function corsResponse(request,env,body,status=200){
  const origin=request.headers.get('Origin');
  const allowed=appUrl(env)?.origin||'';
  const headers=new Headers({...securityHeaders(),'Content-Type':'application/json; charset=UTF-8','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'GET, POST, PUT, PATCH, DELETE, OPTIONS','Access-Control-Allow-Headers':'Content-Type',Vary:'Origin'});
  if(origin&&origin===allowed)headers.set('Access-Control-Allow-Origin',origin);
  return new Response(body,{status,headers});
}
function randomString(n=32){return base64UrlEncode(crypto.getRandomValues(new Uint8Array(n)));}
function base64UrlEncode(bytes){
  let binary='';for(const b of bytes)binary+=String.fromCharCode(b);
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
}
function base64UrlDecode(value){
  const normalized=value.replace(/-/g,'+').replace(/_/g,'/');
  const padded=normalized+'='.repeat((4-normalized.length%4)%4);
  return Uint8Array.from(atob(padded),c=>c.charCodeAt(0));
}
// Session cookie mode. By default the app (github.io) and this service (workers.dev) are different sites, so the cookie
// must be SameSite=None, which Safari and strict Firefox block. With COOKIE_SAMESITE=Lax and both on one domain of your own
// (for example compass.example.org and auth.example.org) the cookie is first-party and those browsers accept it.
// The owner names that domain in COOKIE_SITE (example.org). Lax is used only when COOKIE_SITE is set, is not a known shared
// suffix, and the app and this request are both https on that domain; any other combination keeps None, so a mistake
// cannot lock everyone out. (Browsers compare scheme and registrable domain, and a full public-suffix list is not carried here.)
const SHARED_SUFFIXES=new Set(['github.io','workers.dev','pages.dev','vercel.app','netlify.app','herokuapp.com','onrender.com','fly.dev','web.app','firebaseapp.com','azurewebsites.net','blogspot.com','appspot.com','co.uk','org.uk','ac.uk','gov.uk','com.au','co.jp','co.nz','co.in','com.br']);
function sessionSameSite(request,env){
  if(String(env.COOKIE_SAMESITE||'').toLowerCase()!=='lax')return 'None';
  const site=String(env.COOKIE_SITE||'').trim().toLowerCase().replace(/^\.+|\.+$/g,'');
  const app=appUrl(env);
  const here=new URL(request.url);
  if(!site||site.split('.').length<2||SHARED_SUFFIXES.has(site)||!app)return 'None';
  const inSite=host=>host===site||host.endsWith('.'+site);
  return here.protocol==='https:'&&app.protocol==='https:'&&inSite(here.hostname)&&inSite(app.hostname)?'Lax':'None';
}
// APP_URL must be a valid http(s) URL; anything else is treated as unset (so cross-origin writes are refused).
function appUrl(env){
  try{const u=new URL(env.APP_URL);return u.protocol==='https:'||u.protocol==='http:'?u:null;}catch{return null;}
}
function securityHeaders(){return{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};}
function escapeHtml(value){return String(value||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
