import {DAY,KINDS,RANKS,TYPES,STAGES,OUTCOMES,DATE_NAMES,localKey,deadlineStamp,allEvents,targets,paperPlan,paperRisk,matches,backwardPlan,weekKey,buildICS,paperEvents,milestoneReminders,reminderText,venueSuggestions,inText,annotateMoved,checklistReminders,submissionChecklist,checklistProgress,cleanChecklist,deadlineSnapshot,diffDeadlines,titlePaperEvent,stampICS,titleEvent} from './model.mjs';
import {AUTH_URL} from './config.mjs';
import {overleafProjectUrl,readOverleafSource,bestMetadata,githubRepo} from './overleaf.mjs';
import {sharedPapers,sharedNotices,bus as sharedBus} from './store.mjs';
import {mergePapers,MAX_SYNC_PAPERS} from './sync.mjs';
import {venueWebsiteUrl,venueWebsiteKey,suggestVenueName} from './venue-website.mjs';

const icons = {
 dashboard:'<rect x="3" y="3" width="7" height="8" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="3" y="15" width="7" height="6" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/>',
 venues:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/><path d="M8 7h8m-8 4h5"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-13 5h2m4 0h2"/>',
 papers:'<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Z"/><path d="M13 3v7h7M8 14h8m-8 3h5"/>',
 bell:'<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
 shared:'<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.3c1.8.8 3 2.6 3 4.7"/>',
 star:'<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>',
 plus:'<path d="M12 5v14M5 12h14"/>', moon:'<path d="M20.9 13.35A9 9 0 0 1 10.65 3.1 9 9 0 1 0 20.9 13.35Z"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
 chart:'<path d="M3 4v16h18M7 9h6m-3 4h8m-5 4h6"/>',
 chev:'<path d="m9 18 6-6-6-6"/>', prev:'<path d="m15 18-6-6 6-6"/>', close:'<path d="m6 6 12 12M18 6 6 18"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
 down:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',
 settings:'<circle cx="12" cy="12" r="3"/><path d="m10 3-1 3-3 1-3 3v4l3 3 3 1 1 3h4l1-3 3-1 3-3v-4l-3-3-3-1-1-3z"/>',
 pin:'<path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
 menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
 check:'<path d="m5 12 4 4L19 6"/>', warning:'<path d="M10.2 4.7 2.9 18A1.5 1.5 0 0 0 4.2 20h15.6a1.5 1.5 0 0 0 1.3-2L13.8 4.7a2 2 0 0 0-3.6 0ZM12 9v4m0 3h.01"/>',
 globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
 edit:'<path d="m14 5 5 5M4 20l4-1L20 7a1.5 1.5 0 0 0-4-4L4 15z"/>',
};
const icon = name => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icons[name] ?? ''}</svg>`;
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const list = value => [...new Set(String(value ?? '').split(',').map(s=>s.trim()).filter(Boolean))];
const uid = () => crypto.randomUUID();
const safeUrl = value => {
  try { const url = new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
};
const link = (url,label,css='') => safeUrl(url) ? `<a class="${css}" href="${esc(safeUrl(url))}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${esc(label)}</a>` : '';
const authBase = AUTH_URL;
let auth = {status:'loading',user:null};
let authPollTimer;
const dataKey = 'venue-compass.v1';
const defaults = {papers:[], overrides:{}, stars:['issta27','ease27','fse-demo27','icse28'], theme:'light',sync:{enabled:false,userId:null,deleted:{},last:0}};
let state = structuredClone(defaults);
try { Object.assign(state,JSON.parse(localStorage.getItem(dataKey) || '{}')); } catch {}
let seed = [];
let acceptance = {};
let catalogError = false;
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const monthFmt = new Intl.DateTimeFormat(undefined,{month:'long',year:'numeric'});
const localFmt = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
const dayFmt = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
const dateOnly = (date,options={month:'short',day:'numeric',year:'numeric'}) => new Intl.DateTimeFormat(undefined,{...options,timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
const views = {dashboard:'Overview',venues:'Venue tracker',calendar:'Calendar',papers:'My papers',shared:'Shared papers'};
const filters = {q:'',kind:'',track:'',rank:'',tag:'',past:false,star:false,shared:true,mine:false};
let month = new Date();
let current = 'dashboard';
let filterTimer;
let toastTimer;
const db = () => {
  const result = new Map(seed.map(venue=>[venue.id,venue]));
  for (const [id,venue] of Object.entries(state.overrides)) result.set(id,venue);
  return [...result.values()];
};
const isJournalVenue = venue => ['Journal','Journal special issue'].includes(venue?.kind);
const rankKey = venue => {
  if (isJournalVenue(venue) && /^Q[1-4]$/.test(venue?.journalRank||'')) return 'sjr:'+venue.journalRank;
  if (venue?.rank && venue.rank!=='Unranked') return 'core:'+venue.rank;
  return 'unranked';
};
const rankLabel = venue => {
  if (isJournalVenue(venue) && /^Q[1-4]$/.test(venue?.journalRank||'')) return `SCImago ${venue.journalRank}${venue.rankYear?' · '+venue.rankYear:''}`;
  return venue?.rank && venue.rank!=='Unranked' ? 'CORE '+venue.rank : 'Unranked';
};
const rankOptions = [
  ['core:A*','CORE A*'],['core:A','CORE A'],['core:B','CORE B'],['core:C','CORE C'],
  ['sjr:Q1','SCImago Q1'],['sjr:Q2','SCImago Q2'],['sjr:Q3','SCImago Q3'],['sjr:Q4','SCImago Q4'],
  ['unranked','Unranked']
];
// Conferences are ranked by CORE and journals by SCImago, so the Rank filter only offers the system that fits the chosen Type
// (plus the currently selected value, so a selection never silently disappears).
const rankChoices = () => {
  const journals = ['Journal','Journal special issue'].includes(filters.kind);
  const conferences = ['Conference','Workshop'].includes(filters.kind);
  return rankOptions.filter(([key])=>key==='unranked'||key===filters.rank||(journals?key.startsWith('sjr:'):conferences?key.startsWith('core:'):true));
};
const get = id => db().find(v=>v.id===id);
const getPaper = id => state.papers.find(p=>p.id===id);
const now = () => Date.now();
function toast(message) {
  const box = $('#toast');
  box.textContent = message;
  box.classList.add('shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>box.classList.remove('shown'),4200);
}
function persist(next, message) {
  try { localStorage.setItem(dataKey,JSON.stringify(next)); }
  catch { toast('Browser storage is unavailable or full. Changes could not be saved.'); return false; }
  state = next;
  if (message) toast(message);
  return true;
}
function authControl() {
  if (auth.status==='loading') return '<span class="auth-status">Checking sign-in…</span>';
  if (auth.status==='authenticated' && auth.user) {
    const avatar = safeUrl(auth.user.avatar_url);
    return `<div class="auth-user">${avatar?`<img class="auth-avatar" src="${esc(avatar)}" alt="">`:''}<span class="auth-name"><strong>${esc(auth.user.name || auth.user.login)}</strong><small>@${esc(auth.user.login)}</small></span>${mark('','Sign out','text-btn auth-signout',action('github-logout'))}</div>`;
  }
  return mark('','Sign in with GitHub','btn auth-login',action('github-login'));
}
// Which notifications this browser has already shown, kept per GitHub account.
const seenKey = () => `venue-compass.notices-seen.${auth.user.id}`;
function seenNotices() {
  try { const list=JSON.parse(localStorage.getItem(seenKey())); return new Set(Array.isArray(list)?list:[]); }
  catch { return new Set(); }
}
// Deadline watch. The last catalog deadlines this browser saw are kept apart from the private data (not exported, not synced);
// on each visit the new catalog is compared with them, and moved deadlines of venues a paper targets are surfaced.
const watchKey = 'venue-compass.deadline-watch.v1';
const WATCH_KEEP_DAYS = 45, WATCH_MAX = 200;
let watch = {snapshot:null,changes:[],dismissed:[]};
function loadWatch() {
  try {
    const value=JSON.parse(localStorage.getItem(watchKey));
    if (value && typeof value==='object' && value.snapshot && typeof value.snapshot==='object') watch={snapshot:value.snapshot,changes:Array.isArray(value.changes)?value.changes:[],dismissed:Array.isArray(value.dismissed)?value.dismissed:[]};
  } catch {}
}
function saveWatch() { try { localStorage.setItem(watchKey,JSON.stringify(watch)); } catch {} }
function updateWatch() {
  if (catalogError || !seed.length) return;
  const next=deadlineSnapshot(seed);
  if (!watch.snapshot) { watch={...watch,snapshot:next}; saveWatch(); return; }   // first visit: nothing to compare with
  const known=new Set(watch.changes.map(c=>c.id));
  const fresh=diffDeadlines(watch.snapshot,next).filter(c=>!known.has(c.id)).map(c=>({...c,detected:now()}));
  const cutoff=now()-WATCH_KEEP_DAYS*DAY;
  const changes=[...fresh,...watch.changes].filter(c=>c.detected>=cutoff).slice(0,WATCH_MAX);
  watch={snapshot:next,changes,dismissed:watch.dismissed.filter(id=>changes.some(c=>c.id===id))};
  saveWatch();
}
const finished = p => ['Accepted','Rejected'].includes(p.status);
// Changes that matter now: a live paper targets that venue (and round), the venue is not edited locally, and the date is not long past.
function deadlineAlerts() {
  const today=localKey(now());
  const papers=allPapers().filter(p=>!finished(p));
  return watch.changes.filter(c=>!watch.dismissed.includes(c.id)&&!state.overrides[c.venue]&&[c.from?.date,c.to?.date].some(d=>d&&d>=today)).map(change=>({
    change,
    papers:papers.filter(p=>(p.candidates||[]).some(x=>x.venue===change.venue&&(!x.round||String(x.round)===String(change.round)))),
  })).filter(x=>x.papers.length).sort((x,y)=>y.change.detected-x.change.detected);
}
const deadlineStamp_ = d => d ? `${dateOnly(d.date)}${d.time?' '+d.time.slice(0,5):''}${d.zone?' '+d.zone:''}` : '';
function deadlineChangeText(c) {
  const name=c.field==='abstract'?'Abstract':'Paper';
  if (c.kind==='added') return `New ${name.toLowerCase()} deadline: ${deadlineStamp_(c.to)}`;
  if (c.kind==='removed') return `${name} deadline ${deadlineStamp_(c.from)} is no longer listed`;
  const n=Math.abs(c.days);
  return `${name} deadline moved from ${deadlineStamp_(c.from)} to ${deadlineStamp_(c.to)}${n?` (${n} day${n===1?'':'s'} ${c.days>0?'later':'earlier'})`:' (time changed)'}`;
}
const deadlineTitle = c => `${c.name}${c.label&&c.label!=='Round 1'?' · '+c.label:''}`;
function deadlinePanel() {
  const list=deadlineAlerts();
  if (!list.length) return '';
  const rows=list.slice(0,5).map(({change,papers})=>`<div class="collab-paper-row deadline-row-change"><span class="paper-glyph">${icon('warning')}</span><span><strong>${esc(deadlineTitle(change))}</strong><small>${esc(deadlineChangeText(change))}</small><small>Affects: ${esc(papers.map(p=>p.title||'Untitled paper').join(', '))}</small></span><span class="row-actions">${mark('paper','Open paper','text-btn',action('paper',papers[0].id))}${mark('','Dismiss','text-btn',action('dismiss-deadline',change.id))}</span></div>`).join('');
  return `<section class="panel deadline-changes">${panelTitle('Deadlines that changed',`${list.length} deadline${list.length===1?'':'s'} moved for a venue your papers target. Check the plan before you rely on the old date.`,'')}${rows}${list.length>5?`<p class="muted">and ${list.length-5} more.</p>`:''}</section>`;
}
function deadlineNotices() {
  return deadlineAlerts().map(({change,papers})=>({
    id:`deadline:${change.id}`,
    kind:'deadline',
    title:`${deadlineTitle(change)}: deadline changed`,
    detail:deadlineChangeText(change),
    paperId:papers[0].id,
    workspaceId:papers[0].workspace_id,
    createdAt:change.detected,
  }));
}
// Suggestions the user waved away are remembered in this browser only.
const dismissKey = 'venue-compass.suggestions-dismissed.v1';
function dismissedSuggestions() {
  try { const list=JSON.parse(localStorage.getItem(dismissKey)); return Array.isArray(list)?list.filter(x=>typeof x==='string'):[]; } catch { return []; }
}
function dismissSuggestion(key) {
  try { localStorage.setItem(dismissKey,JSON.stringify([key,...dismissedSuggestions().filter(x=>x!==key)].slice(0,300))); } catch {}
}
function suggestionPanel() {
  const list=venueSuggestions(state.papers,db(),now(),{dismissed:dismissedSuggestions()});
  if (!list.length) return '';
  const rows=list.map(s=>`<div class="suggestion-row"><span class="paper-glyph">${icon('target')}</span><span class="suggestion-main"><strong>${esc(labelVenue(s.venue))}</strong><small>Good fit for ${esc(s.paper.title)} · shared topic${s.shared.length===1?'':'s'}: ${esc(s.shared.slice(0,3).join(', '))}</small><small>${esc(labelEvent(s.target))} ${esc(inText(s.days))} · ${esc(eventDate(s.target))}${s.venue.pages?` · ${s.venue.pages} main-text pages`:''} · CORE ${esc(s.venue.rank)}</small></span><span class="suggestion-state">${s.tight?badge('Tight for this paper','warm'):badge(inText(s.days))}</span><span class="row-actions">${mark('plus','Add as backup','text-btn',action('add-backup',s.paper.id)+' data-venue="'+esc(s.venue.id)+'"')}${mark('','Details','text-btn',action('venue',s.venue.id))}${mark('','Not interested','text-btn',action('dismiss-suggestion',s.paper.id+'|'+s.venue.id))}</span></div>`).join('');
  return `<section class="panel venue-suggestions">${panelTitle('Venues that fit your papers','Matching research topics, paper type and page count, with a deadline in the next two months.','')}${rows}</section>`;
}
// Milestones that are late or due within three days, for private and shared papers alike. Computed in this browser only.
const allPapers = () => [...state.papers,...sharedPapers()];
const reminders = () => milestoneReminders(allPapers(),now());
function reminderNotices() {
  return reminders().map(r=>({
    id:`due:${r.paper.id}:${r.index}:${r.key}:${r.state}`,
    kind:'milestone',
    title:`${r.milestone.title} · ${reminderText(r)}`,
    detail:r.paper.title||'Untitled paper',
    paperId:r.paper.id,
    workspaceId:r.paper.workspace_id,
    createdAt:r.ts,
  }));
}
function myNotices() {
  const {userId,items}=sharedNotices();
  if (auth.status!=='authenticated' || !auth.user) return [];
  return [...deadlineNotices(),...reminderNotices(),...(auth.user.id===userId?items:[])];
}
function bellControl() {
  if (auth.status!=='authenticated' || !auth.user) return '';
  const seen=seenNotices();
  const unread=myNotices().filter(n=>!seen.has(n.id)).length;
  const label=unread?`Notifications, ${unread} unread`:'Notifications';
  return `<button type="button" class="icon-btn notice-bell" ${action('notifications')} aria-label="${label}" title="${label}">${icon('bell')}${unread?`<span class="notice-count">${unread>9?'9+':unread}</span>`:''}</button>`;
}
let openNotices=new Set();
function showNotices() {
  const items=myNotices();
  const seen=seenNotices();
  for (const n of items) if (!seen.has(n.id)) openNotices.add(n.id);
  modal('Notifications', `<div class="notice-list">${items.length?items.map(n=>`<button type="button" class="notice-row" ${action('notice',n.id)}><span><strong>${esc(n.title)}</strong><small>${esc(n.detail)}</small></span>${openNotices.has(n.id)?'<span class="badge success">New</span>':''}</button>`).join(''):'<p class="muted">No notifications.</p>'}</div>`);
  try { localStorage.setItem(seenKey(),JSON.stringify(items.map(n=>n.id))); } catch {}
  updateBell();
}
function updateBell() {
  const bell=$('.notice-bell');
  if (bell) bell.outerHTML=bellControl();
}
function pendingInvitationCount() {
  return myNotices().filter(n=>n.kind==='invite').length;
}
function markPaperNoticesSeen(paperId,workspaceId) {
  if(auth.status!=='authenticated'||!auth.user)return;
  const seen=seenNotices();
  let changed=false;
  for(const notice of myNotices()){
    if(notice.paperId===paperId&&(!workspaceId||notice.workspaceId===workspaceId)&&!seen.has(notice.id)){
      seen.add(notice.id);
      changed=true;
    }
  }
  if(!changed)return;
  try { localStorage.setItem(seenKey(),JSON.stringify([...seen])); } catch {}
  updateBell();
  if(current==='dashboard')render();
}
function openNotice(id) {
  const notice=myNotices().find(n=>n.id===id);
  if (!notice) return;
  $('#dialog').close();
  if (['milestone','deadline'].includes(notice.kind) && getPaper(notice.paperId)) { paperDetail(getPaper(notice.paperId)); return; }
  if (notice.paperId) sharedBus.dispatchEvent(new CustomEvent('open-paper',{detail:{paperId:notice.paperId,workspaceId:notice.workspaceId}}));
  else location.hash='#shared';
}
async function loadAuth({silent=false}={}) {
  try {
    const response = await fetch(`${authBase}/session`,{credentials:'include',headers:{Accept:'application/json'}});
    if (!response.ok) auth={status:'anonymous',user:null};
    else {
      const data=await response.json();
      auth=data.authenticated&&data.user?{status:'authenticated',user:data.user}:{status:'anonymous',user:null};
    }
  } catch {
    auth={status:'anonymous',user:null};
    if (!silent) toast('GitHub sign-in service is temporarily unavailable.');
  }
  return auth;
}
function startGitHubLogin() {
  const popup=window.open(`${authBase}/github/login`,'venue-compass-github','popup=yes,width=720,height=780');
  if (!popup) {
    window.location.href=`${authBase}/github/login`;
    return;
  }
  clearInterval(authPollTimer);
  const started=Date.now();
  authPollTimer=setInterval(async()=>{
    if (Date.now()-started>120000) { clearInterval(authPollTimer); return; }
    const before=auth.status;
    await loadAuth({silent:true});
    if (auth.status==='authenticated') {
      clearInterval(authPollTimer);
      try { popup.close(); } catch {}
      render();
      sharedBus.dispatchEvent(new Event('signed-in'));
      if (before!=='authenticated') toast(`Signed in as @${auth.user.login}.`);
    }
  },1200);
}
async function logoutGitHub() {
  try {
    await fetch(`${authBase}/logout`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'}});
  } catch {}
  auth={status:'anonymous',user:null};
  render();
  toast('Signed out of GitHub.');
}
const mark = (name,label='',css='btn',attrs='') => `<button type="button" class="${css}" ${attrs}>${name?icon(name):''}${label?esc(label):''}</button>`;
const nav = (view,label,css='') => `<a class="${css}" href="#${view}">${esc(label)}</a>`;
const action = (key,id='') => `data-action="${key}"${id?' data-id="'+esc(id)+'"':''}`;
const badge = (label,color='') => `<span class="badge ${color}">${esc(label)}</span>`;
const check = (name,label,value) => `<label class="check"><input type="checkbox" name="${name}" ${value?'checked':''}> ${esc(label)}</label>`;
function counter(event,compact=false) {
  if (!event) return '';
  return `<span class="countdown" data-until="${event.ts}" data-compact="${compact?1:0}" data-estimate="${event.item.time?0:1}"></span>`;
}
function tick() {
  document.querySelectorAll('[data-until]').forEach(node=>{
    const diff = Number(node.dataset.until)-now();
    const mins = Math.max(0,Math.floor(diff/60000));
    const days = Math.floor(mins/1440), hours = Math.floor(mins/60)%24;
    node.dataset.urgency = diff <= 0 ? 'past' : diff < 7*DAY ? 'urgent' : diff < 30*DAY ? 'soon' : 'open';
    node.textContent = diff <= 0 ? 'Closed' : node.dataset.estimate==='1' ? (days ? `≈ ${days}d left` : 'Due today · verify cutoff') : node.dataset.compact==='1' ? `${days}d ${hours}h` : `${days}d ${hours}h ${mins%60}m`;
  });
}
const labelEvent = event => event.kind==='paper' && event.venue.track==='Artifact' ? 'Artifact submission' : DATE_NAMES[event.kind];
const eventDate = event => event.item.time ? localFmt.format(event.ts) : `${dateOnly(event.item.date)} · cutoff unconfirmed`;
const dateTile = event => {
  const k = event.key;
  return `<span class="date-tile"><span>${dateOnly(k,{month:'short'})}</span><strong>${Number(k.slice(-2))}</strong></span>`;
};
function nextOf(venue, t=now()) {
  return allEvents(venue).find(e=>e.ts>t && ['paper','abstract'].includes(e.kind)) || allEvents(venue).find(e=>e.ts>t);
}
function ordered(venues) {
  return [...venues].sort((a,b)=>{
    const at=nextOf(a)?.ts,bt=nextOf(b)?.ts;
    return (at ?? Infinity)-(bt ?? Infinity) || (allEvents(b).at(-1)?.ts ?? 0)-(allEvents(a).at(-1)?.ts ?? 0) || a.name.localeCompare(b.name);
  });
}
function selectOptions(values,chosen='',placeholder='') {
  return (placeholder?`<option value="">${esc(placeholder)}</option>`:'')+values.map(v=>{
    const [value,label] = Array.isArray(v)?v:[v,v];
    return `<option value="${esc(value)}" ${String(value)===String(chosen)?'selected':''}>${esc(label)}</option>`;
  }).join('');
}
function header() {
  $('#sidebar').innerHTML = `<a class="brand" href="#dashboard"><img src="compass.svg" alt=""><span>Smilevo Venue Compass<small>SE Research Workspace</small></span></a>
    <div class="nav-group"><div class="nav-label">WORKSPACE</div>${Object.entries(views).map(([key,title])=>`<a href="#${key}" class="nav-item ${key===current?'active':''}" ${key===current?'aria-current="page"':''}>${icon(key)}${title}${key==='papers'?`<span class="nav-end">${icon('lock')}</span>`:key==='shared'&&pendingInvitationCount()?`<span class="nav-end"><span class="nav-count">${pendingInvitationCount()}</span></span>`:''}</a>`).join('')}</div>
    <div class="nav-group secondary"><div class="nav-label">PREFERENCES</div>${mark('settings','Data & settings','nav-item',action('settings'))}</div>
    <div class="sidebar-foot"><div class="privacy-icon">${icon('lock')}</div><div><strong>Private workspace</strong><small>${syncOwned()?'Synced to your GitHub account':'Papers stay in this browser'}</small></div></div>`;
  $('#topbar').innerHTML = `<div class="breadcrumb">${mark('menu','','icon-btn menu-btn',action('menu')+' aria-label="Toggle navigation"')}<span>Workspace</span>${icon('chev')}<strong>${views[current]}</strong></div><div class="top-actions"><span class="today">${icon('calendar')} ${new Intl.DateTimeFormat(undefined,{weekday:'short',month:'short',day:'numeric'}).format(new Date())}</span>${mark(state.theme==='dark'?'sun':'moon','','icon-btn',action('theme')+' aria-label="Toggle theme" title="Toggle theme"')}${bellControl()}${authControl()}${mark('plus','New paper','btn primary',action('new-paper'))}</div>`;
}
const metric = (glyph,value,label,text,color) => `<div class="metric panel"><span class="metric-icon ${color}">${icon(glyph)}</span><div class="metric-value">${esc(value)}</div><strong>${esc(label)}</strong><small>${esc(text)}</small></div>`;
const empty = (glyph,title,copy,buttons='') => `<div class="empty"><span class="empty-icon">${icon(glyph)}</span><strong>${esc(title)}</strong><p>${esc(copy)}</p>${buttons}</div>`;
const panelTitle = (title,subtitle,button='')=>`<div class="panel-title"><div><h2>${esc(title)}</h2><p>${esc(subtitle)}</p></div>${button}</div>`;
function venueRow(e) {
  return `<button type="button" class="deadline-row" ${action('venue',e.venue.id)}>${dateTile(e)}<span class="deadline-name"><strong>${esc(e.venue.name)} ${badge(rankLabel(e.venue),'rank')}</strong><small>${esc(e.venue.track)} · ${esc(labelEvent(e))}</small></span>${counter(e)}${icon('chev')}</button>`;
}
function planned() {
  const venues = db();
  return [...state.papers,...sharedPapers()].map(paper=>({paper,plan:paperPlan(paper,venues,now())}));
}
function conflicts(plans) {
  const groups = new Map();
  plans.filter(p=>p.plan?.target).forEach(p=>{
    const key = weekKey(p.plan.target);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(p);
  });
  return [...groups].filter(([,items])=>items.length>1).map(([week,items])=>{
    const same = new Set(items.map(p=>p.plan.target.key)).size < items.length;
    return `<div class="conflict">${icon('warning')}<span><strong>${same?'Shared deadline date':'Deadlines in the same week'}.</strong> ${esc(items.map(p=>p.paper.title).join(', '))} · Week of ${dateOnly(week,{month:'short',day:'numeric'})}</span></div>`;
  }).join('');
}
function checklistBadge(paper) {
  const {done,total}=checklistProgress(paper);
  return `<span class="badge ${done===total?'success':''}" title="Submission checklist">Checklist ${done}/${total}</span>`;
}
function checklistSection(p,plan) {
  const {done,total}=checklistProgress(p);
  const rows=submissionChecklist(p,plan).map(i=>`<label class="check checklist-item${i.warn?' warn':''}"><input type="checkbox" data-checklist-item="${esc(i.id)}" data-paper="${esc(p.id)}" ${i.done?'checked':''}> <span><strong>${esc(i.label)}</strong>${i.hint?`<small>${esc(i.hint)}</small>`:''}</span></label>`).join('');
  return `<div class="submission-checklist"><div class="checklist-head"><strong>Submission checklist</strong>${checklistBadge(p)}</div>${rows}${done===total?'<p class="muted">Everything is ticked. Log the submission once it is sent.</p>':''}</div>`;
}
function paperRow({paper,plan}) {
  const risk = paperRisk(paper,plan?.target,now());
  return `<button type="button" class="plan-row" ${action('paper',paper.id)}><span class="paper-glyph">${icon('papers')}</span><span class="deadline-name"><strong>${esc(paper.title)}</strong><small>${esc(plan?.venue.name || paper.status)}${plan?.target?' · '+esc(labelEvent(plan.target)):plan?.venue.rolling?' · Rolling submissions':''}</small><span class="progress"><span style="width:${Number(paper.progress)}%"></span></span></span><span class="plan-state">${paper.shared?badge('Shared'):''}${deadlineAlerts().some(x=>x.papers.some(p=>p.id===paper.id))?badge('Deadline changed','warm'):''}${plan?.target?checklistBadge(paper):''}${counter(plan?.target,true)}${risk?badge(risk,risk==='On track'?'success':'warm'):badge(paper.status)}</span></button>`;
}
function timeline(plans) {
  const lanes = plans.filter(p=>p.plan?.target);
  const start = now();
  const finish = Math.max(start+28*DAY,...lanes.map(x=>x.plan.target.ts));
  const markers = Array.from({length:5},(_,i)=>dayFmt.format(start+(finish-start)*i/4));
  return `<section class="panel timeline">${panelTitle('Submission timeline','Compare your papers across target dates.',nav('calendar','Open calendar','text-btn'))}
  <div class="timeline-scroll"><div class="timeline-inner"><div class="timeline-axis"><span>Paper</span><div>${markers.map(m=>`<span>${esc(m)}</span>`).join('')}</div></div>
  ${lanes.length?lanes.map(({paper,plan})=>{
    const width = Math.max(2,(plan.target.ts-start)/(finish-start)*100);
    return `<button class="timeline-row" type="button" ${action('paper',paper.id)}><span>${esc(paper.title)}</span><span class="lane"><span class="bar" style="width:${width}%"><span style="width:${Number(paper.progress)}%"></span><i></i></span></span><span class="lane-note">${esc(plan.venue.name)} · ${esc(dayFmt.format(plan.target.ts))}</span></button>`;
  }).join(''):'<div class="timeline-empty">Add a candidate venue to a paper to see its target here.</div>'}</div></div></section>`;
}
function milestonePanel() {
  const list=reminders();
  if (!list.length) return '';
  const late=list.filter(r=>r.state==='overdue').length;
  const rows=list.slice(0,5).map(r=>`<button type="button" class="collab-paper-row milestone-row ${r.state}" ${action('paper',r.paper.id)}><span class="paper-glyph">${icon('calendar')}</span><span><strong>${esc(r.milestone.title)}</strong><small>${esc(r.paper.title||'Untitled paper')} · ${esc(r.key)}</small></span><span class="badge ${r.state==='overdue'?'overdue':'warm'}">${esc(reminderText(r))}</span></button>`).join('');
  return `<section class="panel milestone-reminders">${panelTitle('Milestones needing attention',late?`${late} overdue, ${list.length-late} due within 3 days.`:`${list.length} due within 3 days.`,'')}${rows}${list.length>5?`<p class="muted">and ${list.length-5} more. Open a paper to see all its milestones.</p>`:''}</section>`;
}
function collaborationDashboard(){
  if(auth.status!=='authenticated'||!auth.user)return '';
  const notices=myNotices();
  const seen=seenNotices();
  const unread=notices.filter(n=>!seen.has(n.id)&&['comment','activity'].includes(n.kind)).length;
  const invitations=notices.filter(n=>n.kind==='invite').length;
  const assigned=sharedPapers().filter(p=>(p.collaborator_ids||[]).map(Number).includes(auth.user.id));
  const assignedRows=assigned.slice(0,4).map(p=>{
    const workspace=p.workspace_id;
    const paperUnread=unreadForPaper(p.id,workspace);
    return `<button type="button" class="collab-paper-row" ${action('paper',p.id)} data-workspace="${esc(workspace||'')}"><span class="paper-glyph">${icon('shared')}</span><span><strong>${esc(p.title)}</strong><small>${esc(p.status||'Idea')} · ${esc(p.progress||0)}% complete</small></span>${paperUnread?badge(paperUnread+' new','success'):''}${icon('chev')}</button>`;
  }).join('');
  return `<section class="panel collaboration-followup">
    ${panelTitle('Collaboration follow-up','What needs your attention across shared papers.',nav('shared','Open shared papers','text-btn'))}
    <div class="collab-summary">
      <button type="button" class="collab-stat" ${action('notifications')}><strong>${unread}</strong><span>Unread activity</span></button>
      <a class="collab-stat" href="#shared"><strong>${invitations}</strong><span>Pending invitation${invitations===1?'':'s'}</span></a>
      <a class="collab-stat" href="#shared"><strong>${assigned.length}</strong><span>Assigned to me</span></a>
    </div>
    <div class="collab-assigned">
      <div class="collab-subhead"><strong>Assigned to me</strong><a href="#shared" class="text-btn">View all</a></div>
      ${assignedRows||'<p class="muted">No shared papers are assigned to you right now.</p>'}
    </div>
  </section>`;
}
function unreadForPaper(paperId,workspaceId){
  const seen=seenNotices();
  return myNotices().filter(n=>n.paperId===paperId&&(!workspaceId||n.workspaceId===workspaceId)&&!seen.has(n.id)&&['comment','activity'].includes(n.kind)).length;
}
function dashboard() {
  const venues = db();
  const starred = venues.filter(v=>state.stars.includes(v.id));
  const events = starred.map(v=>nextOf(v)).filter(Boolean).sort((a,b)=>a.ts-b.ts);
  const plans = planned(), active = plans.filter(p=>!['Accepted','Rejected'].includes(p.paper.status)).length;
  const near = venues.flatMap(allEvents).filter(e=>['paper','abstract'].includes(e.kind) && e.ts>now() && e.ts-now()<30*DAY).length;
  const heroEvent = events[0];
  return `<section class="hero"><div class="hero-content"><div class="eyebrow"><span></span> RESEARCH SUBMISSION PLANNER</div><h1>Plan your next<br>submission.</h1><p>Track software engineering deadlines and find the right venue for every paper.</p><div class="hero-actions">${nav('venues','Explore venues','btn primary')}${nav('calendar','View calendar','btn hero-secondary')}</div></div>
  <div class="hero-art" aria-hidden="true"><div class="orbital ring1"></div><div class="orbital ring2"></div><div class="orbital ring3"></div><div class="orbit-dot one"></div><div class="orbit-dot two"></div><div class="orbit-dot three"></div><div class="decor-card back"></div><div class="decor-card front"><span class="decor-icon">${icon('calendar')}</span><span class="decor-label">NEXT STARRED DEADLINE</span><strong>${esc(heroEvent?.venue.name || 'Your shortlist')}</strong><div class="decor-line"></div><span>${heroEvent?esc(dateOnly(heroEvent.key,{weekday:'short',month:'short',day:'numeric'}))+' · '+esc(labelEvent(heroEvent)):'Star a venue to get started'}</span></div><span class="art-cross">✦</span></div></section>
  <section class="metrics" aria-label="Workspace summary">${metric('calendar',near,'Upcoming deadlines','Submission dates in the next 30 days','green')}${metric('star',starred.length,'Starred venues','Your research shortlist','yellow')}${metric('papers',active,'Active papers','Tracked in this browser','purple')}</section>
  ${collaborationDashboard()}\n  ${deadlinePanel()}${milestonePanel()}${conflicts(plans)}<div class="dashboard-grid">
  <section class="panel deadlines">${panelTitle('Upcoming deadlines','Next dates from your starred venues.',nav('venues','View venues','text-btn'))}
  ${events.length?events.slice(0,4).map(venueRow).join(''):empty('star','No upcoming starred dates','Star venues in the tracker to follow their deadlines.')}</section>
  <section class="panel submissions">${panelTitle('Submission plan','Targets and progress for your papers.',nav('papers','View papers','text-btn'))}
  ${plans.length?plans.slice(0,4).map(paperRow).join(''):empty('papers','No papers yet','Import a paper from Overleaf and give it a first-choice venue and backups.',`<div class="button-row centered">${mark('down','Import paper','btn primary',action('import-overleaf'))}${mark('','Try a sample','text-btn',action('sample'))}</div>`)}</section></div>${suggestionPanel()}${timeline(plans)}`;
}
function pageHead(kicker,title,desc,buttons='') {
  return `<div class="page-head"><div><div class="eyebrow"><span></span> ${esc(kicker)}</div><h1>${esc(title)}</h1><p>${esc(desc)}</p></div><div class="button-row">${buttons}</div></div>`;
}
function selectedVenues() {
  const q=filters.q.trim().toLowerCase();
  return ordered(db().filter(v=>
    (!filters.star || state.stars.includes(v.id)) &&
    (!filters.kind || v.kind===filters.kind) && (!filters.track || v.track===filters.track) &&
    (!filters.rank || rankKey(v)===filters.rank) && (!filters.tag || v.tags.includes(filters.tag)) &&
    (!q || [v.name,v.full,v.track,v.kind,v.rank,v.journalRank,v.rankYear,v.sjr,v.location,v.colocation,v.notes,...v.tags].join(' ').toLowerCase().includes(q))
  ));
}
// Only offer tracks used by the selected type; drop a selection that no longer applies.
function trackOptions(venues) {
  const tracks = [...new Set(venues.filter(v=>!filters.kind || v.kind===filters.kind).map(v=>v.track))].sort();
  if (!tracks.includes(filters.track)) filters.track='';
  return tracks;
}
const filterControls = (withSearch,withShared=false) => {
  const venues = db();
  return `<form id="filters" class="panel filters" role="search">
    <div class="filter-top">${withSearch?`<label class="search-field">${icon('search')}<input name="q" aria-label="Search venues" placeholder="Search acronym, location, or topic…" value="${esc(filters.q)}"></label>`:''}
    ${check('star','Starred only',filters.star)}${check('past','Show past deadlines',filters.past)}${withShared&&sharedPapers().length?check('shared','My shared papers',filters.shared):''}${withShared&&state.papers.length?check('mine','My private papers',filters.mine):''}
    ${mark('','Reset','text-btn',action('reset-filters'))}</div>
    <div class="filter-grid">${[['kind','Type',KINDS],['track','Track',trackOptions(venues)],['rank','Rank',rankChoices()],['tag','Topic',[...new Set(venues.flatMap(v=>v.tags))].sort()]].map(([name,label,options])=>`<label>${label}<select name="${name}">${selectOptions(options,filters[name],'All '+(name==='kind'?'types':name==='rank'?'ranks':name==='tag'?'topics':'tracks'))}</select></label>`).join('')}</div></form>`;
};
function venueCard(v) {
  const events = allEvents(v);
  const active = nextOf(v);
  const displayed = active || events.filter(e=>e.kind==='paper').at(-1) || events.at(-1);
  const starred = state.stars.includes(v.id);
  const subtitle = v.kind==='Journal special issue' ? v.full : [v.full,v.location].filter(Boolean).join(' · ');
  return `<article class="panel venue-card ${displayed && displayed.ts<=now()?'past':''}"><div class="venue-main">
    <div class="venue-badges">${badge(v.kind,'success')}${badge(v.track)}${badge(rankLabel(v),'rank')}${v.ccf?badge('CCF '+v.ccf):''}</div>
    <button type="button" class="heading-button" ${action('venue',v.id)}><h2>${esc(v.name)}</h2></button><p>${esc(subtitle)}</p><div class="tags">${v.tags.slice(0,7).map(t=>badge(t)).join('')}</div></div>
    <div class="venue-when">${displayed?`<strong>${esc(labelEvent(displayed))} · ${esc(dateOnly(displayed.key,{month:'short',day:'numeric'}))}</strong>${counter(displayed)}`:badge(v.rolling?'Rolling submissions':'Dates TBA','success')}</div>
    <div class="venue-tools">${v.kind==='Journal special issue'&&v.website&&v.cfp?link(v.website,'Journal','text-btn venue-card-site')+link(v.cfp,'CFP','text-btn venue-card-site'):link(v.website||v.cfp,'Website','text-btn venue-card-site')}${mark('star','',`icon-btn ${starred?'starred':''}`,action('star',v.id)+` aria-label="${starred?'Unstar':'Star'} ${esc(v.name)}" aria-pressed="${starred}"`)}${mark('chev','','icon-btn',action('venue',v.id)+' aria-label="Venue details"')}</div></article>`;
}
function venueResults() {
  const shown = selectedVenues().filter(v=>filters.past || nextOf(v) || !allEvents(v).length);
  return `<div class="results-line"><span><strong>${shown.length}</strong> ${shown.length===1?'venue':'venues'} <span class="muted">· nearest deadline first</span></span><span>${icon('globe')} ${esc(zone)}</span></div>
  <div class="venue-list">${shown.length?shown.map(venueCard).join(''):empty('search','No matching venues','Adjust your filters or add a venue.')}</div>`;
}
function venuesView() {
  return pageHead('VENUE DIRECTORY','Venue tracker','Find calls for papers and keep your shortlist current.',mark('down','Export iCal','btn',action('export-ics'))+mark('plus','Add venue','btn',action('new-venue'))+mark('globe','Add from website','btn primary',action('venue-from-website'))) + filterControls(true) + `<div id="venue-results">${venueResults()}</div>`;
}
function sharedCalendarEvents() {
  if (!filters.shared) return [];
  return paperEvents(sharedPapers(),db(),now()).filter(e=>filters.past || e.ts>now());
}
// Private papers are shown only after the person ticks the filter, and they never leave this browser from here.
// Accepted and rejected papers are finished: like the reminders, they add nothing to the calendar.
const livePrivatePapers = () => state.papers.filter(p=>!['Accepted','Rejected'].includes(p.status));
function privateCalendarEvents() {
  if (!filters.mine) return [];
  return paperEvents(livePrivatePapers(),db(),now(),'private').filter(e=>!e.done&&(filters.past||e.ts>now()));
}
const calendarPaperEvents = () => [...sharedCalendarEvents(),...privateCalendarEvents()];
const paperChipText = e => e.kind==='paper-target' ? `${e.paper.title||'Untitled paper'} · ${labelEvent(e.target)}` : `${e.milestone.title} · ${e.paper.title||'Untitled paper'}`;
const sharedPaperRow = e => `<button type="button" class="deadline-row shared-row" ${action('paper',e.paper.id)}>${dateTile(e)}<span class="deadline-name"><strong>${esc(e.kind==='paper-target'?'Target: '+(e.paper.title||'Untitled paper'):e.milestone.title)}${e.done?' '+badge('Done','success'):''}</strong><small>${e.kind==='paper-target'?esc(e.venue.name)+' · '+esc(labelEvent(e.target)):'Milestone · '+esc(e.paper.title||'Untitled paper')}</small></span></button>`;
function calendarView() {
  const first = new Date(month.getFullYear(),month.getMonth(),1);
  const offset = (first.getDay()+6)%7;
  const events = [...selectedVenues().flatMap(allEvents).filter(e=>filters.past || e.ts>now()),...calendarPaperEvents()].sort((a,b)=>a.ts-b.ts);
  const byDate = Map.groupBy ? Map.groupBy(events,e=>e.key) : events.reduce((m,e)=>{m.set(e.key,[...(m.get(e.key)||[]),e]);return m;},new Map());
  const days = Array.from({length:42},(_,i)=>new Date(first.getFullYear(),first.getMonth(),i-offset+1));
  return pageHead('DEADLINE CALENDAR','Calendar','Abstracts, submissions, notifications, and camera-ready dates.',mark('down','Export iCal','btn',action('export-ics'))) + filterControls(true,true)+`<section class="panel calendar-panel">
  <div class="panel-title"><div><h2>${esc(monthFmt.format(first))}</h2><p>Local dates · ${esc(zone)}</p></div><div class="button-row">${mark('prev','','icon-btn',action('month-prev')+' aria-label="Previous month"')}${mark('','Today','btn',action('month-today'))}${mark('chev','','icon-btn',action('month-next')+' aria-label="Next month"')}</div></div>
  <div class="calendar-scroll"><div class="calendar-grid">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>`<strong class="weekday">${d}</strong>`).join('')}${days.map(d=>{
    const k=localKey(d); const items=byDate.get(k)||[];
    return `<div class="calendar-day ${d.getMonth()!==first.getMonth()?'outside':''}"><span class="daynum ${k===localKey(now())?'today-date':''}">${d.getDate()}</span>${items.slice(0,3).map(e=>e.paper?`<button class="calendar-event ${e.scope==='private'?'private':'shared'}-${e.kind} ${e.done?'done':''} ${e.ts<=now()?'past':''}" type="button" ${action('paper',e.paper.id)} title="${esc(titlePaperEvent(e))}">${esc(paperChipText(e))}</button>`:`<button class="calendar-event ${e.kind} ${e.ts<=now()?'past':''}" type="button" ${action('venue',e.venue.id)} title="${esc(titleEvent(e))}">${esc(e.venue.name)} · ${esc(labelEvent(e))}</button>`).join('')}${items.length>3?mark('',`+${items.length-3} more`,'text-btn',action('day',k)):''}</div>`;
  }).join('')}</div></div><div class="calendar-legend">${Object.entries(DATE_NAMES).map(([k,v])=>`<span class="${k}">${esc(v)}</span>`).join('')}${filters.shared&&sharedPapers().length?'<span class="shared-paper-target">Shared paper target</span><span class="shared-milestone">Shared milestone</span>':''}${filters.mine&&state.papers.length?'<span class="private-paper-target">My paper target</span><span class="private-milestone">My milestone</span>':''}</div></section>`;
}
function papersView() {
  const plans = planned();
  const mine = plans.filter(x=>!x.paper.shared);
  return pageHead('PRIVATE WORKSPACE','My papers','Track manuscripts, rank candidate venues, and review submission history.',mark('down','Import from Overleaf','btn primary',action('import-overleaf'))+mark('down','Export backup','btn',action('export-backup'))) + conflicts(plans) +
    (mine.length?`<div class="paper-grid">${mine.map(x=>`<section class="panel paper-card"><div class="venue-badges">${badge(x.paper.status,'success')}${badge(x.paper.type)}${x.paper.sample?badge('Sample'):''}</div><div class="paper-card-row">${paperRow(x)}</div><div class="paper-card-foot"><span>${esc(x.paper.candidates.length)} candidate${x.paper.candidates.length===1?'':'s'} · ${esc(x.paper.progress)}% complete</span><div class="button-row">${link(x.paper.overleaf,'Open in Overleaf','text-btn')}${mark('edit','Edit','text-btn',action('edit-paper',x.paper.id))}</div></div></section>`).join('')}</div>`:
    `<section class="panel">${empty('papers','No papers yet','Create your first paper or try an example. Paper data stays on this browser.',`<div class="button-row centered">${mark('plus','Add a paper','btn primary',action('new-paper'))}${mark('','Try a sample','btn',action('sample'))}</div>`)}</section>`) + timeline(plans);
}
const sharedPage=()=>'<div id="shared-page"><div class="loading">Loading shared papers…</div></div>';
function render(force=false) {
  const route=location.hash.slice(1).split('/')[0];
  current=Object.hasOwn(views,route)?route:'dashboard';
  document.documentElement.dataset.theme=state.theme;
  header();
  // The shared-papers page draws itself (it may hold an unsaved form), so background refreshes leave it alone.
  if (current==='shared' && !force && $('#shared-page')) { tick(); return; }
  const body=({dashboard,venues:venuesView,calendar:calendarView,papers:papersView,shared:sharedPage})[current]();
  $('#main').innerHTML=(catalogError?'<p class="conflict">The bundled catalog could not be loaded. Local edits are still available.</p>':'')+body;
  tick();
  if (current==='shared') sharedBus.dispatchEvent(new Event('render-shared'));
}

function modal(title,content,subtitle='') {
  const dialog = $('#dialog');
  dialog.innerHTML = `<div class="dialog-head"><div><h2 id="dialog-title">${esc(title)}</h2>${subtitle?`<p>${esc(subtitle)}</p>`:''}</div>${mark('close','','icon-btn',action('close')+' aria-label="Close dialog"')}</div><div class="dialog-body">${content}</div>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
  tick();
}
const field = (label,name,value='',options={}) => `<label class="${options.wide?'wide':''}">${esc(label)}<input type="${options.type || 'text'}" name="${name}" value="${esc(value)}" ${options.required?'required':''} ${options.attrs || ''}></label>`;
const area = (label,name,value='') => `<label class="wide">${esc(label)}<textarea name="${name}" rows="3">${esc(value)}</textarea></label>`;
const pick = (label,name,values,value='',placeholder='') => `<label>${esc(label)}<select name="${name}">${selectOptions(values,value,placeholder)}</select></label>`;
const formEnd = (label,tail='')=>`<p class="form-error" role="alert"></p><div class="form-actions">${tail}<button class="btn primary" type="submit">${esc(label)}</button></div>`;
const formSection = (title,button='')=>`<div class="form-section"><h3>${esc(title)}</h3>${button}</div>`;
const removeBtn = mark('close','','icon-btn',action('remove-row')+' aria-label="Remove row"');
const detailsList = entries => `<dl class="metadata">${entries.filter(([,v])=>v).map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
const fmtSource = e => e.item.time ? `${dateOnly(e.item.date)} · ${e.item.time} ${e.item.zone||'AoE'}` : 'Source gives a calendar date';
function googleLink(e) {
  const dates = e.item.time ? `${stampICS(e.ts)}/${stampICS(e.ts+60000)}` :
    `${e.item.date.replaceAll('-','')}/${new Date(Date.parse(e.item.date+'T00:00:00Z')+DAY).toISOString().slice(0,10).replaceAll('-','')}`;
  const params = new URLSearchParams({action:'TEMPLATE',text:titleEvent(e),dates,details:[e.venue.cfp,e.item.time?'':'Confirm the exact cutoff with the CFP.'].filter(Boolean).join('\n')});
  return link('https://calendar.google.com/calendar/render?'+params,'Add to Google Calendar','text-btn');
}
function acceptanceSection(v) {
  const rows = /^research( papers?| track)?$/i.test(String(v.track).trim()) ? (acceptance[String(v.name).split(/[ -]/)[0].toUpperCase()] || []) : [];
  const years = rows.filter(r=>r.year<=new Date().getFullYear()).sort((a,b)=>b.year-a.year).slice(0,8);
  if (!years.length) return '';
  const top = Math.max(...years.map(r=>r.rate));
  const recent = years.slice(0,5), average = recent.reduce((sum,r)=>sum+r.rate,0)/recent.length;
  return `<section class="detail-section"><h3>Acceptance history</h3><p class="muted">Main research track. Average of the last ${recent.length} years: ${average.toFixed(1)}%.</p>
    ${years.map(r=>`<div class="acceptance-row"><strong>${r.year}</strong><span class="progress"><span style="width:${(r.rate/top*100).toFixed(0)}%"></span></span><strong>${r.rate.toFixed(1)}%</strong><small>${r.accepted.toLocaleString()} of ${r.submissions.toLocaleString()}</small></div>`).join('')}
    <p class="muted">Data from SE Deadlines (se-deadlines.github.io), which draws on csconferences by Emery Berger. Counts may include or exclude some papers depending on the source, so treat them as a guide.</p></section>`;
}
function venueDetail(v) {
  const favored = state.stars.includes(v.id);
  const events=allEvents(v);
  modal(v.name,`<div class="venue-badges">${badge(v.kind,'success')}${badge(v.track)}${badge(rankLabel(v),'rank')}${v.ccf?badge('CCF '+v.ccf):''}</div>
    <div class="detail-actions">${mark('star',favored?'Starred':'Star venue',`btn ${favored?'starred':''}`,action('star-detail',v.id)+' aria-pressed="'+favored+'"')}${mark('edit','Edit venue','btn',action('edit-venue',v.id))}${mark('down','Download iCal','btn',action('ics-one',v.id)+(events.length?'':' disabled'))}</div>
    <div class="button-row source-links">${link(v.cfp,'Call for papers','text-btn')}${link(v.submission,'Submission portal','text-btn')}${link(v.website,isJournalVenue(v)?'Journal website':'Venue website','text-btn')}${link(v.rankSourceUrl,'SCImago profile','text-btn')}</div>
    ${detailsList([['Location',v.location],['Event dates',v.event],['Co-location',v.colocation],['Page limit / format',v.format||v.pages],['Review model',v.review],['Paper types',v.types.join(', ')],['SCImago ranking',v.journalRank?`${v.journalRank} (${v.rankYear||'year not set'})`:'' ],['SJR',v.sjr||'']])}
    ${v.notes?`<p class="detail-notes">${esc(v.notes)}</p>`:''}<div class="tags">${v.tags.map(t=>badge(t)).join('')}</div>
    ${acceptanceSection(v)}
    ${v.rounds.length?v.rounds.map((round,i)=>{
      const roundEvents=events.filter(e=>e.roundIndex===i);
      const shown=filters.past||current==='dashboard'||current==='papers'?roundEvents:roundEvents.filter(e=>e.ts>now());
      return `<section class="detail-section"><h3>${esc(round.label)} ${round.required?badge('Abstract required','warm'):''}</h3>
      ${shown.length?shown.map(e=>`<div class="event-detail ${e.ts<=now()?'past':''}"><div><strong>${esc(labelEvent(e))}</strong><small>${esc(eventDate(e))}</small><small>${esc(fmtSource(e))}</small></div><div>${counter(e)}${googleLink(e)}</div></div>`).join(''):'<p class="muted">No visible deadlines in this round.</p>'}</section>`;
    }).join(''):`<p class="detail-notes">${v.rolling?'Rolling submissions.':'Dates to be announced.'}</p>`}`,v.full);
}
function roundRow(round={id:uid(),label:'',required:false,dates:{}}) {
  return `<fieldset data-round data-repeat data-key="${esc(round.id ?? uid())}"><legend>Submission round</legend><div class="repeat-head">${field('Round label','round-label',round.label,{attrs:'placeholder="Round 1"'})}${removeBtn}</div>${check('required','Abstract / registration required',round.required)}
  <div class="deadline-fields">${Object.entries(DATE_NAMES).map(([key,label])=>{
    const item=round.dates[key]||{};
    return `<div class="deadline-field">${field(label,key+'-date',item.date,{type:'date'})}${field('Cutoff time',key+'-time',item.time,{type:'time',attrs:'step="1"'})}${field('Timezone',key+'-zone',item.zone||'AoE',{attrs:'placeholder="AoE" aria-label="'+label+' timezone"'})}</div>`;
  }).join('')}</div></fieldset>`;
}
const blankVenue = {id:'',tags:[],types:[],rounds:[]};
function venueForm(v=blankVenue, websiteMatches=null) {
  const fromWebsite = websiteMatches!==null;
  modal(fromWebsite?'Review venue from website':v.id?'Edit venue':'Add venue',`<form data-form="venue" data-id="${esc(v.id)}">
  ${fromWebsite && websiteMatches.length?`<div class="conflict">${icon('warning')}<span>This website is already linked to ${esc(websiteMatches.map(match=>match.name+' ('+match.track+')').join(', '))}. You can save a separate entry for another track or edition.</span></div>`:''}
  <div class="form-grid">${field('Acronym and year','name',v.name,{required:true,attrs:'placeholder="ICSE 2028"'})}${field('Full venue or issue name','full',v.full,{required:true})}
  ${pick('Type','kind',KINDS,v.kind || 'Conference')}${field('Track','track',v.track||'Research',{required:true})}${pick('CORE rank (conferences)','rank',RANKS,v.rank||'Unranked')}${field('CCF rank','ccf',v.ccf)}
  ${pick('SCImago quartile (journals)','journalRank',['Q1','Q2','Q3','Q4'],v.journalRank||'','Not set')}${field('SCImago year','rankYear',v.rankYear,{type:'number',attrs:'min="1999" max="2100"'})}
  ${field('SJR','sjr',v.sjr,{type:'number',attrs:'min="0" step="0.001"'})}${field('SCImago profile','rankSourceUrl',v.rankSourceUrl,{type:'url'})}
  ${field('City / country','location',v.location)}${field('Event dates','event',v.event,{attrs:'placeholder="Apr 29–May 7, 2028"'})}${field('Co-located with','colocation',v.colocation)}${field('Topic tags (comma-separated)','tags',v.tags.join(', '))}
  ${field('Main-text page limit','pages',v.pages,{type:'number',attrs:'min="1" max="10000"'})}${field('Page format and reference allowance','format',v.format)}
  ${field('Review model','review',v.review)}${field('CFP / track link','cfp',v.cfp,{type:'url'})}${field('Submission portal link','submission',v.submission,{type:'url'})}${field('Venue website link','website',v.website,{type:'url'})}${area('Notes','notes',v.notes)}</div>
  <div class="check-group"><strong>Eligible paper types</strong>${TYPES.map(t=>check('type-'+t,t,v.types.includes(t))).join('')}</div>${check('rolling','Accepts rolling submissions',v.rolling)}
  ${formSection('Deadlines',mark('plus','Add round','btn',action('add-round')))}<p class="muted">Use AoE (UTC−12), an offset such as UTC+05:30, or an IANA zone such as America/New_York. Leave the time blank if the CFP gives only a date.</p>
  <div id="rounds">${(v.rounds.length?v.rounds.map((r,i)=>({...r,id:r.id??String(i)})):[undefined]).map(roundRow).join('')}</div>
  ${formEnd('Save venue',state.overrides[v.id]?mark('','Reset local entry','btn danger',action('revert-venue',v.id)):'')}</form>`,fromWebsite?'Confirm the suggested acronym, then add the full name, track, and any deadlines you want to follow.':'Edits are stored in this browser. Export venue JSON to update your repository.');
}
function venueWebsiteForm() {
  modal('Add venue from website',`<form data-form="venue-website"><div class="form-grid">
    ${field('Venue website link','website','',{required:true,wide:true,attrs:'inputmode="url" placeholder="https://conf.researchr.org/home/icse-2028"'})}
    </div>${formEnd('Review venue')}</form>`,'Paste the official website URL. Venue Compass uses the address to suggest the acronym and year when available.');
}
function milestoneRow(m={title:'',date:'',done:false}) {
  return `<div data-repeat data-milestone class="repeat-row">${field('Milestone','milestone-title',m.title)}${field('Target date','milestone-date',m.date,{type:'date'})}${check('milestone-done','Done',m.done)}${removeBtn}</div>`;
}
const blankPaper = {id:'',title:'',tags:[],milestones:[],progress:0,status:'Idea',type:'Full'};
function paperForm(p=blankPaper, imported=false) {
  modal(imported?'Review Overleaf import':p.id?'Edit paper':'New paper',`<form data-form="paper" data-id="${esc(p.id)}"${imported?' data-imported="true"':''}><div class="form-grid">
  ${field('Working title','title',p.title,{required:true,wide:true,attrs:'maxlength="180"'})}${area('Description / abstract','description',p.description)}
  ${field('Co-authors','authors',p.authors)}${field('Research tags (comma-separated)','tags',p.tags.join(', '))}
  ${pick('Status','status',STAGES,p.status)}${pick('Paper type','type',TYPES,p.type)}
  ${field('Progress (%)','progress',p.progress,{type:'number',required:true,attrs:'min="0" max="100"'})}${field('Estimated main-text pages','pages',p.pages,{type:'number',attrs:'min="1" max="10000"'})}
  ${field('Overleaf link','overleaf',p.overleaf,{type:'url'})}${field('GitHub link','github',p.github,{type:'url'})}${field('Data folder link','data',p.data,{type:'url'})}${area('Notes','notes',p.notes)}</div>
  ${formSection('Milestones',mark('plus','Add milestone','btn',action('add-milestone')))}<div id="milestones">${p.milestones.map(milestoneRow).join('')}</div>
  ${formEnd(imported?'Save imported paper':'Save paper',p.id?mark('','Delete paper','btn danger',action('delete-paper',p.id)):'')}</form>`,imported?'Review the title, co-authors, and abstract before saving.':'Saved in this browser’s private workspace.');
}
function overleafImportForm() {
  modal('Import from Overleaf',`<p>Paste a project link to create a linked paper. To fill in the title, authors and abstract, use any one of: paste your LaTeX, link the GitHub repository your Overleaf project syncs with, or add a source ZIP or .tex file.</p>
    <form data-form="overleaf"><div class="form-grid">
    ${field('Overleaf project link','overleaf','',{type:'url',wide:true,attrs:'placeholder="https://www.overleaf.com/project/…" aria-describedby="overleaf-link-help"'})}
    </div><p id="overleaf-link-help" class="muted">Use the URL from your Overleaf editor. Anyone with a share link may have access to the project, so prefer the editor URL when saving backups.</p>
    <div class="form-grid">${field('GitHub repository (optional)','github','',{type:'url',wide:true,attrs:'placeholder="https://github.com/you/your-paper" aria-describedby="overleaf-gh-help"'})}${field('Branch or tag (optional)','branch','',{attrs:'placeholder="default branch" maxlength="200" autocomplete="off" spellcheck="false"'})}</div>
    <p id="overleaf-gh-help" class="muted">${auth.status==='authenticated'?'Reads the .tex files from the repository through the Venue Compass service, using your GitHub sign-in. It reads the default branch unless you give a branch or tag, or paste a link ending in /tree/branch. Private repositories work only if the Venue Compass GitHub app can access them. The link is saved as the paper’s GitHub link.':'Sign in with GitHub to read a repository. You can still save the link.'}</p>
    <label class="overleaf-source">Paste LaTeX (title, authors, abstract)<textarea name="latex" rows="5" maxlength="200000" spellcheck="false" placeholder="\\title{…}\n\\author{…}\n\\begin{abstract}…\\end{abstract}"></textarea></label>
    <label class="overleaf-source">Source ZIP or .tex file<input type="file" name="source" accept=".zip,.tex"></label>
    <p class="muted">Pasted text and files are read on this device and are not uploaded. Venue Compass saves the paper details and links in your workspace.</p>
    ${formEnd('Import paper')}</form>`);
}
async function readGitHubTex(repo) {
  let response;
  try { response = await fetch(`${authBase}/github/tex?repo=${encodeURIComponent(repo.owner+'/'+repo.repo)}${repo.ref?'&ref='+encodeURIComponent(repo.ref):''}`,{credentials:'include',headers:{Accept:'application/json'}}); }
  catch { throw new Error('The GitHub repository could not be reached. Paste your LaTeX instead.'); }
  const body = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(body.error || 'The repository could not be read.');
  // An older service ignores the branch and reads the default one, which would import the wrong files.
  if (repo.ref && body.ref !== repo.ref) throw new Error('The Venue Compass service has not been updated to read branches yet. Remove the branch to use the default one, or paste your LaTeX.');
  const texts = (Array.isArray(body.files)?body.files:[]).map(f=>String(f.text||'')).filter(Boolean);
  if (!texts.length) throw new Error('No readable .tex files were found in that repository.');
  return texts;
}
function linkedPaper(url,id='') {
  return url && state.papers.find(p=>p.id!==id && overleafProjectUrl(p.overleaf||'')===url);
}
async function reviewOverleaf(form,data,fail) {
  const raw = String(data.get('overleaf')||'').trim();
  const url = overleafProjectUrl(raw);
  const file = data.get('source');
  const pasted = String(data.get('latex')||'').trim();
  const rawRepo = String(data.get('github')||'').trim();
  const repo = githubRepo(rawRepo,String(data.get('branch')||''));
  if (raw && !url) return fail('Paste a valid HTTPS Overleaf project or share link.');
  if (rawRepo && !repo) return fail('Enter a repository link such as https://github.com/owner/repo or https://github.com/owner/repo/tree/branch (and a branch name without spaces). File links are not supported.');
  if (!url && !repo && !file?.name && !pasted) return fail('Enter a project link, a GitHub repository, pasted LaTeX or a source file.');
  const duplicate = linkedPaper(url);
  if (duplicate) {
    paperDetail(duplicate);
    toast('This Overleaf project is already linked to this paper.');
    return;
  }
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  submit.textContent = 'Reading source…';
  try {
    // Priority: uploaded file, pasted LaTeX, then GitHub repository. Gaps are filled from the next source.
    const found = [];
    if (file?.name) found.push(await readOverleafSource(file));
    if (pasted) found.push(bestMetadata([pasted]));
    if (repo) {
      if (auth.status!=='authenticated') {
        if (!found.length && !url) throw new Error('Sign in with GitHub to read a repository, or paste your LaTeX instead.');
      } else {
        try { found.push(bestMetadata(await readGitHubTex(repo))); }
        catch (error) { if (!found.length && !url) throw error; toast(error.message); }
      }
    }
    const metadata = {};
    for (const key of ['title','authors','description']) metadata[key] = found.map(m=>m[key]).find(Boolean) || '';
    if (form.isConnected && $('#dialog').open) paperForm({...blankPaper,status:'Writing',overleaf:url,github:repo?.url||'',...metadata},true);
  } catch (error) {
    fail(error.message || 'The source could not be read.');
  } finally {
    submit.disabled = false;
    submit.textContent = 'Import paper';
  }
}
function labelVenue(v) {
  return [v.name,v.kind==='Journal special issue'?v.full:v.track].filter(Boolean).join(' · ');
}
function roundOptions(v,chosen) {
  return selectOptions((v?.rounds || []).map((r,i)=>[r.id??String(i),r.label]),chosen,'Next open round');
}
function candidateRow(c={venue:'',round:'',abstractDone:false}) {
  const v=get(c.venue);
  const options=ordered(db()).map(row=>[row.id,labelVenue(row)]);
  if (c.venue && !v) options.push([c.venue,'Venue unavailable']);
  return `<div data-repeat data-candidate class="candidate-row"><span class="candidate-position"></span><div class="form-grid">
  ${pick('Candidate venue','candidate-venue',options,c.venue,'Choose a venue')}
  <label>Submission round<select name="candidate-round">${roundOptions(v,c.round)}</select></label></div>
  ${check('abstract-done','Abstract already registered',c.abstractDone)}<div class="button-row">${mark('','Move up','text-btn',action('move-up'))}${mark('','Move down','text-btn',action('move-down'))}${removeBtn}</div></div>`;
}
function positions() {
  document.querySelectorAll('[data-candidate]').forEach((r,i)=>r.querySelector('.candidate-position').textContent=i===0?'First choice':`Backup ${i}`);
}
function candidateForm(p) {
  modal('Rank candidate venues',`<form data-form="candidates" data-id="${esc(p.id)}"><p class="muted">The highest-ranked eligible venue becomes the target. For mandatory abstracts, mark registration complete to move the target to the full paper.</p><div id="candidate-list">${(p.candidates.length?p.candidates:[undefined]).map(candidateRow).join('')}</div>
  ${mark('plus','Add candidate','btn',action('add-candidate'))}${formEnd('Save candidates',mark('','Back to paper','btn',action('paper',p.id)))}</form>`,p.title);
  positions();
}
function historyForm(p,existing) {
  const history=existing||{id:'',venue:paperPlan(p,db(),now())?.venue.id||'',date:localKey(now()),outcome:'Submitted',notes:''};
  const options=ordered(db()).map(v=>[v.id,labelVenue(v)]);
  if (history.venue && !get(history.venue)) options.push([history.venue,history.venueName||'Venue unavailable']);
  modal(history.id?'Edit submission':'Log submission',`<form data-form="history" data-id="${esc(p.id)}" data-entry="${esc(history.id)}"><div class="form-grid">
  <label>Venue<select name="venue">${selectOptions(options,history.venue,'Venue outside the tracker')}</select></label>
  ${field('Venue name (if outside tracker)','venue-name',history.venueName)}
  ${field('Submission date','date',history.date,{type:'date',required:true})}${pick('Outcome','outcome',OUTCOMES,history.outcome)}
  ${field('Decision date','decision',history.decision,{type:'date'})}${area('Review notes','notes',history.notes)}</div>
  ${check('update-status','Update paper status to this outcome',true)}
  ${formEnd('Save submission',mark('','Back to paper','btn',action('paper',p.id)))}</form>`,p.title);
}
function paperDetail(p) {
  const plan=paperPlan(p,db(),now());
  const risk=paperRisk(p,plan?.target,now());
  const best=matches(p,db(),now());
  modal(p.title,`<div class="venue-badges">${badge(p.status,'success')}${badge(p.type)}${p.sample?badge('Sample'):''}${badge(p.progress+'% complete')}</div>
  <div class="detail-actions">${mark('edit','Edit paper','btn',action('edit-paper',p.id))}${mark('target','Rank candidates','btn',action('rank-paper',p.id))}${mark('plus','Log submission','btn',action('log-paper',p.id))}</div>
  ${p.description?`<p class="detail-notes">${esc(p.description)}</p>`:''}
  ${detailsList([['Co-authors',p.authors],['Estimated pages',p.pages]])}
  <div class="tags">${p.tags.map(t=>badge(t)).join('')}</div>
  <div class="button-row source-links">${link(p.overleaf,'Open in Overleaf','text-btn')}${link(p.github,'GitHub','text-btn')}${link(p.data,'Data folder','text-btn')}</div>
  ${p.notes?`<p class="detail-notes">${esc(p.notes)}</p>`:''}
  <section class="detail-section"><h3>${p.status==='Rejected'?'Rejection fallback':'Next target'}</h3>
  ${plan?`<div class="event-detail"><div><strong>${esc(labelVenue(plan.venue))}</strong><small>${plan.rank===1?'First choice':`Backup ${plan.rank-1}`} · ${plan.target?esc(eventDate(plan.target)):'Rolling submissions'}</small>${plan.target?`<small>${esc(labelEvent(plan.target))} · ${esc(plan.target.round.label)}</small>`:''}</div><div>${counter(plan.target)}${risk?badge(risk,risk==='On track'?'success':'warm'):''}</div></div>`: `<p class="muted">${['Submitted','Under review','Major revision','Minor revision','Accepted'].includes(p.status)?'Paper is past the planning stage.':'No eligible candidate deadline is open.'}</p>`}
  ${deadlineAlerts().filter(x=>x.papers.some(q=>q.id===p.id)).map(({change})=>`<div class="conflict deadline-banner">${icon('warning')}<span><strong>${esc(deadlineTitle(change))}: deadline changed.</strong> ${esc(deadlineChangeText(change))} ${mark('','Dismiss','text-btn',action('dismiss-deadline',change.id)+' data-paper="'+esc(p.id)+'"')}</span></div>`).join('')}
  ${plan?.target&&!finished(p)?checklistSection(p,plan):''}
  ${p.status==='Rejected' && !p.history.some(h=>h.outcome==='Rejected')?'<p class="muted">Log the rejected venue to exclude it from the fallback.</p>':''}
  ${p.candidates.length?`<ol class="candidates-display">${p.candidates.map(c=>{
    const v=get(c.venue);
    const declined=p.history.some(h=>h.venue===c.venue&&h.outcome==='Rejected');
    const chosen=v?.rounds.find((r,i)=>String(r.id??i)===String(c.round));
    const upcoming=v && targets(v,now(),c.abstractDone).find(e=>!c.round||String(e.round.id??e.roundIndex)===String(c.round));
    return `<li>${v?mark('',labelVenue(v),'text-btn',action('venue',v.id)):esc('Venue unavailable')}${chosen?' · '+esc(chosen.label):''} <small>${declined?'Rejected':upcoming?esc(eventDate(upcoming)):v?.rolling?'Rolling':'No open submission'}</small></li>`;
  }).join('')}</ol>`:''}</section>
  <section class="detail-section"><h3>Matching venues</h3>
  ${best.length?best.slice(0,8).map(x=>`<div class="event-detail"><div><strong>${esc(labelVenue(x.venue))}</strong><small>${x.shared.length?esc(x.shared.join(', ')):'Type and page fit only (no shared topic)'} · ${x.target?esc(eventDate(x.target)):'Rolling submissions'}</small><small>${x.venue.pages?`${x.venue.pages} main-text pages`:'Check page limit in CFP'} · CORE ${esc(x.venue.rank)}</small></div><div>${mark('plus','Add backup','btn',action('add-backup',p.id)+' data-venue="'+esc(x.venue.id)+'"')}</div></div>`).join(''):`<p class="muted">${p.tags.length?'No additional open venues match this paper’s type and known page limits.':'No additional open venues match this paper’s type and page limit. Add topic tags to rank better matches first.'}</p>`}${best.length>8?`<p class="muted">Showing the first 8 of ${best.length} open venues. Add topic tags to put better matches first.</p>`:''}</section>
  <section class="detail-section"><h3>Milestones</h3>${plan?.target&&backwardPlan(plan.target,p.milestones,now()).length?`<p class="muted">Add dated milestones counted back from ${esc(plan.venue.name)} (${esc(eventDate(plan.target))}).</p><div class="button-row">${mark('target','Plan backwards from deadline','btn',action('plan-milestones',p.id))}</div>`:''}${p.milestones.length?p.milestones.map((m,i)=>`<label class="milestone-item"><input type="checkbox" data-milestone-index="${i}" data-paper="${esc(p.id)}" ${m.done?'checked':''}><span>${esc(m.title)}</span><small>${m.date?esc(dateOnly(m.date)):'No target date'}</small></label>`).join(''):'<p class="muted">No milestones yet.</p>'}</section>
  <section class="detail-section"><h3>Submission history</h3>${p.history.length?[...p.history].sort((a,b)=>b.date.localeCompare(a.date)).map(h=>`<div class="event-detail"><div><strong>${esc(h.venueName||get(h.venue)?.name||'Unknown venue')}</strong>
  <small>${esc(dateOnly(h.date))} · ${esc(h.outcome)}${h.decision?' · Decision '+esc(dateOnly(h.decision)):''}</small>${h.notes?`<p class="detail-notes">${esc(h.notes)}</p>`:''}</div><div>${mark('edit','Edit','text-btn',action('edit-history',p.id)+' data-entry="'+esc(h.id)+'"')}</div></div>`).join(''):'<p class="muted">No submissions logged yet.</p>'}</section>`);
}

function download(filename,content,mime) {
  const url = URL.createObjectURL(new Blob([content],{type:mime}));
  const anchor = document.createElement('a');
  anchor.href=url;
  anchor.download=filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const includeSharedInExport = () => Boolean($('#dialog input[name=include-shared]')?.checked);
const includePrivateInExport = () => Boolean($('#dialog input[name=include-private]')?.checked);
const includeRemindersInExport = () => Boolean($('#dialog input[name=include-reminders]')?.checked);
function exportCalendar(venues,filename,onlyVisible=false,includeShared=false,includeReminders=false,includePrivate=false) {
  // Finished milestones are left out of a calendar file; they would only be noise.
  const mine=includeShared?paperEvents(sharedPapers(),db(),now()).filter(e=>!e.done&&(!onlyVisible||filters.past||e.ts>now())):[];
  // Catalog entries whose date moved say so (and carry a higher SEQUENCE, so re-importing updates them). Venues edited locally are the user's own.
  const catalog=annotateMoved(venues.flatMap(allEvents).filter(e=>!onlyVisible||filters.past||e.ts>now()),watch.changes.filter(c=>!state.overrides[c.venue]));
  // Checklist reminders carry paper titles into the calendar, so they are only added when asked for.
  const reminders=includeReminders?checklistReminders(allPapers(),db(),now()):[];
  // Private papers' targets and dated, unfinished milestones are written only when asked for: they put paper titles in the calendar.
  const own=includePrivate?paperEvents(livePrivatePapers(),db(),now(),'private').filter(e=>!e.done&&(!onlyVisible||filters.past||e.ts>now())):[];
  const events=[...catalog,...mine,...own,...reminders];
  if (!events.length) return toast('There are no dates to export.');
  download(filename,buildICS(events),'text/calendar;charset=utf-8');
  toast(`Exported ${events.length} calendar entries${own.length?` (${own.length} from your private papers)`:''}${reminders.length?` (${reminders.length} checklist reminders)`:''}.`);
}
function settings() {
  modal('Data & settings',`<div class="settings-options">
  <section><h3>GitHub account</h3><p>${auth.status==='authenticated'&&auth.user?`Signed in as @${esc(auth.user.login)}. Your GitHub token stays on the authentication service; your private papers stay in this browser unless you turn on sync below.`:'Sign in with GitHub to identify your workspace. Your private papers stay in this browser unless you turn on sync.'}</p><div class="button-row">${auth.status==='authenticated'?mark('','Sign out','btn',action('github-logout')):mark('','Sign in with GitHub','btn primary',action('github-login'))}</div></section>
  ${syncSection()}
  <section><h3>Private backup</h3><p>Export your manuscripts, notes, ranked choices, submission history, venue edits, and stars. The JSON is readable by anyone who has the file.</p><div class="button-row">${mark('down','Export backup','btn primary',action('export-backup'))}${mark('','Import backup','btn',action('import-backup'))}</div></section>
  <section><h3>Venue catalog</h3><p>Export the current venue catalog as JSON. To share your edits, replace the repository’s venues.json with this export.</p>${mark('down','Export venue JSON','btn',action('export-venues'))}</section>
  <section><h3>Display</h3><p>Dates are displayed in ${esc(zone)}. AoE is UTC−12.</p>${mark(state.theme==='dark'?'sun':'moon',state.theme==='dark'?'Use light mode':'Use dark mode','btn',action('theme'))}</section>
  <section><h3>Deadline reference</h3><p>The starter catalog is curated from venue calls and the SE Deadlines directory. Each entry links to its source.</p>${link('https://se-deadlines.github.io/','SE Deadlines','text-btn')}</section>
  </div>`);
}
let syncing = false, syncTimer, syncMessage = '', staleView = false;
$('#dialog').addEventListener('close',()=>{ if (staleView) { staleView = false; render(); } });
function syncSection() {
  const on = syncOwned();
  if (auth.status!=='authenticated') return `<section><h3>Sync across devices</h3><p>Optional. Sign in with GitHub to keep your private papers in step across your devices. Until you turn it on, papers never leave this browser.</p></section>`;
  const last = state.sync.last ? `Last synced ${localFmt.format(state.sync.last)}.` : 'Not synced yet.';
  return `<section><h3>Sync across devices</h3><p>${on
    ? `On. Your papers, notes, milestones and submission history are copied to the Venue Compass service under your GitHub account (@${esc(auth.user.login)}), stored unencrypted, so the service operator can read them. Venue edits, stars and theme are not synced. ${esc(syncMessage||last)}`
    : 'Optional. Turning this on uploads your private papers (titles, notes, authors, milestones, submission history) to the Venue Compass service under your GitHub account, where the service operator can read them. Nothing is uploaded until you turn it on. Venue edits, stars and theme stay in this browser, and sample papers are never uploaded.'}</p><div class="button-row">${on?mark('','Sync now','btn primary',action('sync-now'))+mark('','Turn off and delete cloud copy','btn',action('sync-disable')):mark('','Turn on sync','btn primary',action('sync-enable'))}</div></section>`;
}
// Sync belongs to the GitHub account that turned it on. If another account signs in on this browser, sync must not run,
// or the first account's papers would be uploaded to the second account's cloud copy.
const syncOwned = () => state.sync.enabled && auth.status==='authenticated' && state.sync.userId===auth.user?.id;
function syncOffForAccount() {
  clearTimeout(syncTimer);
  persist({...state,sync:{enabled:false,userId:null,deleted:{},last:0}});
  syncMessage = '';
  toast('Sync was turned on for a different GitHub account, so it is now off. Papers on this device are kept and nothing was uploaded. Turn it on again to sync this account.');
  render();
  if ($('#dialog').open) settings();
}
function scheduleSync() {
  if (!syncOwned()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(()=>void syncNow(),1500);
}
function syncOffRemotely() {
  clearTimeout(syncTimer);
  persist({...state,sync:{enabled:false,userId:null,deleted:{},last:0}});
  syncMessage = '';
  toast('Sync was turned off for this account, so it is now off here too. Your papers on this device are kept.');
  if ($('#dialog').open) settings();
}
async function syncNow({manual=false,enabling=false}={}) {
  if (state.sync.enabled&&auth.status==='authenticated'&&state.sync.userId!==auth.user?.id) { syncOffForAccount(); return; }
  if (!syncOwned()) return;
  if (syncing) { scheduleSync(); return; }
  syncing = true;
  let ok = false;
  try {
    for (let attempt=0;attempt<4&&!ok;attempt++) {
      const response = await fetch(`${authBase}/sync`,{credentials:'include',headers:{Accept:'application/json'}});
      if (response.status===401) { syncMessage='Sign in again to sync.'; return; }
      if (!response.ok) throw new Error('pull');
      const remote = await response.json();
      if (remote.disabled && !enabling) { syncOffRemotely(); return; }
      const merged = mergePapers({local:state.papers,remote:Array.isArray(remote.papers)?remote.papers:[],localDeleted:state.sync.deleted,remoteDeleted:remote.deleted});
      if (merged.syncable.length>MAX_SYNC_PAPERS) { syncMessage=`Sync stopped: more than ${MAX_SYNC_PAPERS} papers.`; return; }
      if (!validateBackup({version:1,papers:merged.papers,overrides:{},stars:[],theme:'light'})) { syncMessage='Sync stopped: the cloud copy is not valid.'; return; }
      if (merged.changedLocal) {
        if (!persist({...state,papers:merged.papers,sync:{...state.sync,deleted:merged.deleted}})) return;
        if ($('#dialog').open) staleView = true; else render();
      }
      if (merged.changedRemote || (enabling && remote.disabled)) {
        const put = await fetch(`${authBase}/sync`,{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({papers:merged.syncable,deleted:merged.deleted,base_rev:remote.rev||0,enable:enabling})});
        if (put.status===409) continue;
        if (put.status===403) { syncOffRemotely(); return; }
        if (!put.ok) throw new Error('push');
      }
      persist({...state,sync:{...state.sync,deleted:merged.deleted,last:now()}});
      ok = true;
    }
    syncMessage = ok ? '' : 'Another device is syncing. Try again in a moment.';
    if (ok && manual) toast('Papers synced.');
  } catch {
    syncMessage = 'Sync failed. It will retry when you next change something.';
    if (manual) toast('Sync failed. Check your connection and try again.');
  } finally {
    syncing = false;
    if ($('#dialog').open && $('#dialog').querySelector('[data-action="sync-now"],[data-action="sync-enable"]')) settings();
  }
}
async function enableSync() {
  if (auth.status!=='authenticated') return toast('Sign in with GitHub first.');
  if (!confirm('Upload your private papers to the Venue Compass service under your GitHub account? They are stored unencrypted and the service operator can read them. You can turn this off and delete the cloud copy at any time.')) return;
  if (!persist({...state,sync:{...state.sync,enabled:true,userId:auth.user.id}})) return;
  await syncNow({manual:true,enabling:true});
  settings();
}
async function disableSync() {
  if (!confirm('Turn off sync and delete the copy stored on the Venue Compass service? Papers on this browser are kept. Other devices keep their own copies.')) return;
  try {
    const response = await fetch(`${authBase}/sync`,{method:'DELETE',credentials:'include'});
    if (!response.ok) throw new Error('delete');
  } catch { return toast('The cloud copy could not be deleted, so sync is still on. Try again.'); }
  clearTimeout(syncTimer);
  persist({...state,sync:{enabled:false,userId:null,deleted:{},last:0}},'Sync turned off and cloud copy deleted.');
  syncMessage='';
  settings();
}
function savePaper(p,message,open=true) {
  p = {...p,updated_at:now()};
  const all = state.papers.some(x=>x.id===p.id) ? state.papers.map(x=>x.id===p.id?p:x) : [...state.papers,p];
  if (!persist({...state,papers:all},message)) return;
  scheduleSync();
  render();
  if (open) paperDetail(p);
}
function sample() {
  const p={id:uid(),title:'Example · Evaluating AI-assisted test generation',description:'A fictional example for exploring venue matching, milestones and ranked backups.',authors:'',tags:['testing','empirical','AI4SE'],status:'Writing',progress:55,type:'Full',pages:10,notes:'Sample workspace data.',sample:true,
    milestones:[{title:'Complete experiments',date:'',done:true},{title:'Draft results',date:localKey(now()+7*DAY),done:false},{title:'Prepare replication package',date:'',done:false}],
    candidates:['issta27','ease27','icse28'].map(venue=>({venue,round:'',abstractDone:false})),history:[]};
  savePaper(p,'Sample paper added.');
}
function readFilters() {
  const f = new FormData($('#filters'));
  for (const key of ['q','kind','track','rank','tag']) filters[key]=String(f.get(key)||'');
  for (const key of ['past','star']) filters[key]=f.has(key);
  if ($('#filters').elements.namedItem('shared')) filters.shared=f.has('shared');
  if ($('#filters').elements.namedItem('mine')) filters.mine=f.has('mine');
  if (current==='venues') {
    const tracks=trackOptions(db());
    $('#filters').elements.namedItem('track').innerHTML=selectOptions(tracks,filters.track,'All tracks');
    const rankSelect=$('#filters select[name=rank]');
    if (rankSelect) rankSelect.innerHTML=selectOptions(rankChoices(),filters.rank,'All ranks');
    $('#venue-results').innerHTML=venueResults();
    tick();
    return;
  }
  const active=document.activeElement;
  const name=active?.name;
  const caret=active?.selectionStart;
  render();
  const replacement=name ? $('#filters').elements.namedItem(name) : null;
  if (replacement) {
    replacement.focus();
    if (caret !== null && caret !== undefined && name==='q') replacement.setSelectionRange(caret,caret);
  }
}
document.addEventListener('click',event=>{
  if (event.target===$('#dialog')) {
    const box=$('#dialog').getBoundingClientRect();
    if (event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom) $('#dialog').close();
  }
  if (event.target.closest('#sidebar a')) $('#sidebar').classList.remove('mobile-open');
  const button=event.target.closest('[data-action]');
  if (!button) return;
  const {action:key,id}=button.dataset;
  const row=button.closest('[data-repeat]');
  const paper=id?getPaper(id):null;
  switch (key) {
    case 'menu': $('#sidebar').classList.toggle('mobile-open'); break;
    case 'close': $('#dialog').close(); break;
    case 'notifications': openNotices=new Set(); showNotices(); sharedBus.dispatchEvent(new Event('refresh-notices')); break;
    case 'notice': openNotice(id); break;
    case 'theme':
      if (persist({...state,theme:state.theme==='dark'?'light':'dark'})) {
        render();
        if ($('#dialog').open) settings();
      }
      break;
    case 'settings': settings(); break;
    case 'github-login': startGitHubLogin(); break;
    case 'github-logout': void logoutGitHub(); break;
    case 'sync-enable': void enableSync(); break;
    case 'sync-now': void syncNow({manual:true}); break;
    case 'sync-disable': void disableSync(); break;
    case 'sample': sample(); break;
    case 'venue': if (get(id)) venueDetail(get(id)); break;
    case 'new-venue': venueForm(); break;
    case 'venue-from-website': venueWebsiteForm(); break;
    case 'edit-venue': if (get(id)) venueForm(get(id)); break;
    case 'star':
    case 'star-detail': {
      const has=state.stars.includes(id);
      if (persist({...state,stars:has?state.stars.filter(x=>x!==id):[...state.stars,id]},has?'Removed from starred venues.':'Venue starred.')) {
        render();
        if (key==='star-detail') venueDetail(get(id));
        else [...document.querySelectorAll('[data-action="star"]')].find(b=>b.dataset.id===id)?.focus();
      }
      break;
    }
    case 'export-ics': {
      const feed=new URL('./venue-compass-deadlines.ics',document.baseURI.split('#')[0]).href;
      modal('Export iCal',`<p>Download a calendar file for Google Calendar, Outlook, or Apple Calendar.</p>${state.papers.length||sharedPapers().length?'<label class="check"><input type="checkbox" name="include-reminders"> <span>Add checklist reminders for my papers (3 days and 1 day before each target deadline, only for papers with open items). This puts paper titles in your calendar.</span></label>':''}${state.papers.length?'<label class="check"><input type="checkbox" name="include-private"> <span>Include targets and dated milestones of my private papers. This puts paper titles in your calendar.</span></label>':''}${sharedPapers().length?'<label class="check"><input type="checkbox" name="include-shared" checked> <span>Include my shared papers\u2019 targets and unfinished milestones</span></label>':''}<div class="button-row">${mark('down','All deadlines','btn primary',action('ics-all'))}${mark('down','Current filters','btn',action('ics-filtered'))}</div><p class="muted">The filtered export follows your filters across all months. Dates with unconfirmed times are all-day entries. Abstract and submission deadlines include alerts 7 days and 1 day before.</p><h3>Subscribe instead</h3><p>A calendar feed of every venue in the catalog updates automatically when the catalog changes. It does not include your papers, shared papers or stars. In Google Calendar choose <strong>Other calendars → From URL</strong> and paste:</p><p><code>${esc(feed)}</code></p><div class="button-row"><a class="btn" href="${esc(feed.replace(/^https?:/,'webcal:'))}">Open in calendar app</a></div>`);
      break;
    }
    case 'ics-all': exportCalendar(db(),'venue-compass-all.ics',false,includeSharedInExport(),includeRemindersInExport(),includePrivateInExport()); break;
    case 'ics-filtered': exportCalendar(selectedVenues(),'venue-compass-filtered.ics',true,includeSharedInExport(),includeRemindersInExport(),includePrivateInExport()); break;
    case 'ics-one': if (get(id)) exportCalendar([get(id)],'venue-compass-venue.ics'); break;
    case 'reset-filters': Object.assign(filters,{q:'',kind:'',track:'',rank:'',tag:'',past:false,star:false,shared:true,mine:false}); render(); break;
    case 'month-today': month=new Date(); render(); break;
    case 'month-prev': month=new Date(month.getFullYear(),month.getMonth()-1,1); render(); break;
    case 'month-next': month=new Date(month.getFullYear(),month.getMonth()+1,1); render(); break;
    case 'day': {
      const items=[...selectedVenues().flatMap(allEvents).filter(e=>e.key===id&&(filters.past||e.ts>now())),...calendarPaperEvents().filter(e=>e.key===id)].sort((a,b)=>a.ts-b.ts);
      modal(dateOnly(id),items.map(e=>e.paper?sharedPaperRow(e):venueRow(e)).join(''));
      break;
    }
    case 'new-paper': paperForm(); break;
    case 'import-overleaf': overleafImportForm(); break;
    case 'paper': if (paper) paperDetail(paper); else if (id) sharedBus.dispatchEvent(new CustomEvent('open-paper',{detail:{paperId:id,workspaceId:sharedPapers().find(x=>x.id===id)?.workspace_id}})); break;
    case 'dismiss-deadline': {
      if (!watch.dismissed.includes(id)) { watch={...watch,dismissed:[...watch.dismissed,id]}; saveWatch(); }
      const open=getPaper(button.dataset.paper);
      render();
      if ($('#dialog').open && open) paperDetail(open);
      break;
    }
    case 'dismiss-suggestion': dismissSuggestion(id); render(); break;
    case 'edit-paper': if (paper) paperForm(paper); break;
    case 'rank-paper': if (paper) candidateForm(paper); break;
    case 'log-paper': if (paper) historyForm(paper); break;
    case 'edit-history': if (paper) historyForm(paper,paper.history.find(h=>h.id===button.dataset.entry)); break;
    case 'plan-milestones': {
      const target=paper&&paperPlan(paper,db(),now())?.target;
      const added=target?backwardPlan(target,paper.milestones,now()):[];
      if (added.length) savePaper({...paper,milestones:[...paper.milestones,...added].sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'))},`Added ${added.length} milestone${added.length===1?'':'s'}.`);
      break;
    }
    case 'add-backup':
      if (paper && !paper.candidates.some(c=>c.venue===button.dataset.venue)) savePaper({...paper,candidates:[...paper.candidates,{venue:button.dataset.venue,round:'',abstractDone:false}]},'Backup venue added.');
      break;
    case 'add-milestone': $('#milestones').insertAdjacentHTML('beforeend',milestoneRow()); $('#milestones').lastElementChild.querySelector('input').focus(); break;
    case 'add-round': $('#rounds').insertAdjacentHTML('beforeend',roundRow()); $('#rounds').lastElementChild.querySelector('input').focus(); break;
    case 'add-candidate': $('#candidate-list').insertAdjacentHTML('beforeend',candidateRow()); positions(); $('#candidate-list').lastElementChild.querySelector('select').focus(); break;
    case 'remove-row': row?.remove(); positions(); break;
    case 'move-up': if (row?.previousElementSibling) row.previousElementSibling.before(row); positions(); button.focus(); break;
    case 'move-down': if (row?.nextElementSibling) row.nextElementSibling.after(row); positions(); button.focus(); break;
    case 'delete-paper':
      if (paper && confirm(`Delete “${paper.title}” and its submission history?`) && persist({...state,papers:state.papers.filter(x=>x.id!==id),sync:{...state.sync,deleted:paper.sample?state.sync.deleted:{...state.sync.deleted,[id]:now()}}},'Paper deleted.')) {
        scheduleSync(); $('#dialog').close(); render();
      }
      break;
    case 'revert-venue': {
      const original=seed.some(x=>x.id===id);
      if (!original && state.papers.some(p=>p.candidates.some(c=>c.venue===id)||p.history.some(h=>h.venue===id))) return toast('Remove this venue from paper plans and history before deleting it.');
      if (!confirm(original?'Restore the bundled venue entry?':'Delete this locally added venue?')) break;
      const overrides={...state.overrides};
      delete overrides[id];
      if (persist({...state,overrides,stars:original?state.stars:state.stars.filter(x=>x!==id)},'Local venue edit removed.')) {
        $('#dialog').close(); render();
      }
      break;
    }
    case 'export-backup': download('venue-compass-private-backup.json',JSON.stringify({version:1,papers:state.papers,overrides:state.overrides,stars:state.stars,theme:state.theme},null,2),'application/json'); toast('Private backup exported.'); break;
    case 'export-venues': download('venues.json',JSON.stringify(db(),null,2)+'\n','application/json'); toast('Venue catalog exported.'); break;
    case 'import-backup': $('#import-private').click(); break;
  }
});
document.addEventListener('input',e=>{
  if (e.target.form?.id==='filters' && e.target.name==='q') {
    clearTimeout(filterTimer);
    filterTimer=setTimeout(()=>{if ($('#filters')) readFilters();},180);
  }
});
document.addEventListener('change',e=>{
  const input=e.target;
  if (input.form?.id==='filters') readFilters();
  if (input.name==='candidate-venue') {
    const r=input.closest('[data-candidate]');
    r.querySelector('[name="candidate-round"]').innerHTML=roundOptions(get(input.value),'');
    r.querySelector('[name="abstract-done"]').checked=false;
  }
  if (input.matches('[data-checklist-item]')) {
    const p=getPaper(input.dataset.paper);
    if (!p) return;
    savePaper({...p,checklist:{...cleanChecklist(p.checklist),[input.dataset.checklistItem]:input.checked}},input.checked?'Checklist item ticked.':'Checklist item cleared.');
    // savePaper reopens nothing, so show the updated paper (its progress count) again.
    paperDetail(getPaper(p.id));
  }
  if (input.matches('[data-milestone-index]')) {
    const p=getPaper(input.dataset.paper);
    const milestones=p.milestones.map((m,i)=>i===Number(input.dataset.milestoneIndex)?{...m,done:input.checked}:m);
    savePaper({...p,milestones},input.checked?'Milestone completed.':'Milestone reopened.');
  }
});
const valueOf=(container,name)=>container.querySelector(`[name="${name}"]`).value.trim();
const checked=(container,name)=>container.querySelector(`[name="${name}"]`).checked;
document.addEventListener('submit',e=>{
  const form=e.target;
  // Forms drawn by shared.mjs (collaboration) handle their own submit.
  if (form.id!=='filters' && !form.dataset.form) return;
  e.preventDefault();
  if (form.id==='filters') return readFilters();
  const {form:kind,id}=form.dataset;
  const data=new FormData(form);
  const val=key=>String(data.get(key)??'').trim();
  const p=getPaper(id);
  const fail=message=>form.querySelector('.form-error').textContent=message;
  fail('');
  if (kind==='overleaf') {
    void reviewOverleaf(form,data,fail);
  } else if (kind==='venue-website') {
    const url=venueWebsiteUrl(val('website'));
    if (!url) return fail('Enter a valid HTTP or HTTPS website address.');
    const key=venueWebsiteKey(url.href);
    const sameWebsite=db().filter(v=>v.website && venueWebsiteKey(v.website)===key);
    venueForm({...blankVenue,name:suggestVenueName(url),website:url.href},sameWebsite);
  } else if (kind==='venue') {
    const rounds=[];
    for (const [i,row] of [...form.querySelectorAll('[data-round]')].entries()) {
      const round={id:row.dataset.key,label:valueOf(row,'round-label')||`Round ${i+1}`,required:checked(row,'required'),dates:{}};
      for (const key of Object.keys(DATE_NAMES)) {
        const date=valueOf(row,key+'-date');
        const time=valueOf(row,key+'-time');
        const zone=valueOf(row,key+'-zone')||'AoE';
        if (!date) continue;
        const item={date,time,zone};
        if (!Number.isFinite(deadlineStamp(item))) return fail(`${round.label}: ${DATE_NAMES[key]} has an invalid timezone or ambiguous local time. Use an explicit UTC offset if needed.`);
        round.dates[key]=item;
      }
      if (round.required && (!round.dates.abstract || !round.dates.paper || deadlineStamp(round.dates.abstract)>deadlineStamp(round.dates.paper))) return fail('A mandatory abstract requires both dates, with the abstract due by the paper deadline.');
      if (Object.keys(round.dates).length || valueOf(row,'round-label')) rounds.push(round);
    }
    if (!val('name')||!val('full')||!val('track')) return fail('Enter a venue acronym, full name, and track.');
    const venue={id:id||uid(),rounds,tags:list(val('tags')),types:TYPES.filter(type=>data.has('type-'+type)),rolling:data.has('rolling'),pages:Number(val('pages'))||null};
    for (const key of ['name','full','kind','track','rank','ccf','journalRank','rankYear','sjr','rankSourceUrl','location','event','colocation','format','review','cfp','submission','website','notes']) venue[key]=val(key);
    // The catalog stores the year and SJR as numbers, so the form does too (blank stays blank).
    for (const key of ['rankYear','sjr']) venue[key]=venue[key]!==''&&Number.isFinite(Number(venue[key]))?Number(venue[key]):'';
    if (persist({...state,overrides:{...state.overrides,[venue.id]:venue}},'Venue saved locally.')) { render(); venueDetail(venue); }
  } else if (kind==='paper') {
    if (!val('title')) return fail('Enter a working title.');
    const project = overleafProjectUrl(val('overleaf'));
    if (form.dataset.imported && val('overleaf') && !project) return fail('Paste a valid HTTPS Overleaf project or share link.');
    if (project && project!==overleafProjectUrl(p?.overleaf||'') && linkedPaper(project,id)) return fail('This Overleaf project is already linked to another paper.');
    const paper={...(p||{id:uid(),candidates:[],history:[]}),tags:list(val('tags')),progress:Number(val('progress')),pages:Number(val('pages'))||null};
    for (const key of ['title','description','authors','status','type','overleaf','github','data','notes']) paper[key]=val(key);
    paper.milestones=[...form.querySelectorAll('[data-milestone]')].map(r=>({title:valueOf(r,'milestone-title'),date:valueOf(r,'milestone-date'),done:checked(r,'milestone-done')})).filter(m=>m.title);
    savePaper(paper,'Paper saved.');
  } else if (kind==='candidates' && p) {
    const candidates=[...form.querySelectorAll('[data-candidate]')].map(r=>({venue:valueOf(r,'candidate-venue'),round:valueOf(r,'candidate-round'),abstractDone:checked(r,'abstract-done')})).filter(c=>c.venue);
    if (new Set(candidates.map(c=>c.venue+'|'+c.round)).size!==candidates.length) return fail('Choose each venue and round only once.');
    savePaper({...p,candidates},'Candidate ranking saved.');
  } else if (kind==='history' && p) {
    if (!val('venue')&&!val('venue-name')) return fail('Choose a venue or enter its name.');
    if (val('decision') && val('decision')<val('date')) return fail('The decision date must be on or after submission.');
    const entry={id:form.dataset.entry||uid(),venue:val('venue'),venueName:val('venue')?(get(val('venue'))?labelVenue(get(val('venue'))):val('venue-name')):val('venue-name'),date:val('date'),outcome:val('outcome'),decision:val('decision'),notes:val('notes')};
    const history=p.history.some(h=>h.id===entry.id)?p.history.map(h=>h.id===entry.id?entry:h):[...p.history,entry];
    savePaper({...p,history,status:data.has('update-status')?entry.outcome:p.status},'Submission history saved.');
  }
});
function validateBackup(x) {
  const arr=(value,test)=>Array.isArray(value)&&value.every(test);
  const str=value=>typeof value==='string';
  const boolean=value=>typeof value==='boolean';
  const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
  const fields=(obj,keys)=>plain(obj)&&keys.every(k=>str(obj[k]));
  const optDate=value=>!value||(str(value)&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(deadlineStamp({date:value,zone:'UTC'})));
  const blank=x=>x===undefined||x==='';
  const ranking=v=>(blank(v.journalRank)||/^Q[1-4]$/.test(v.journalRank))&&(blank(v.rankYear)||(Number.isInteger(v.rankYear)&&v.rankYear>=1999&&v.rankYear<=2100))&&(blank(v.sjr)||(Number.isFinite(v.sjr)&&v.sjr>=0))&&(blank(v.rankSourceUrl)||(typeof v.rankSourceUrl==='string'&&/^https:\/\//i.test(v.rankSourceUrl)));
  const venue=v=>fields(v,['id','name','full','track','kind','rank'])&&KINDS.includes(v.kind)&&RANKS.includes(v.rank)&&ranking(v)&&arr(v.tags,str)&&arr(v.types,t=>TYPES.includes(t))&&arr(v.rounds,r=>fields(r,['label'])&&boolean(r.required)&&plain(r.dates)&&Object.entries(r.dates).every(([k,d])=>Object.hasOwn(DATE_NAMES,k)&&fields(d,['date','time','zone'])&&Number.isFinite(deadlineStamp(d))));
  const paper=p=>fields(p,['id','title','status','type'])&&TYPES.includes(p.type)&&STAGES.includes(p.status)&&Number.isFinite(p.progress)&&p.progress>=0&&p.progress<=100&&arr(p.tags,str)&&arr(p.milestones,m=>fields(m,['title','date'])&&boolean(m.done)&&optDate(m.date))&&arr(p.candidates,c=>fields(c,['venue','round'])&&boolean(c.abstractDone))&&arr(p.history,h=>fields(h,['id','venue','date','outcome'])&&OUTCOMES.includes(h.outcome)&&h.date&&optDate(h.date)&&optDate(h.decision));
  return plain(x)&&x.version===1&&arr(x.papers,paper)&&new Set(x.papers.map(p=>p.id)).size===x.papers.length&&plain(x.overrides)&&Object.entries(x.overrides).every(([id,v])=>venue(v)&&id===v.id)&&arr(x.stars,str)&&['light','dark'].includes(x.theme);
}
$('#import-private').addEventListener('change',async e=>{
  const file=e.target.files[0];
  e.target.value='';
  if (!file) return;
  try {
    const backup=JSON.parse(await file.text());
    if (!validateBackup(backup)) return toast('This file is not a valid Venue Compass backup.');
    if (!confirm(`Replace this browser’s workspace with the backup containing ${backup.papers.length} papers?`)) return;
    const {overrides,stars,theme}=backup;
    // A restore should win over the cloud copy: stamp the restored papers and tombstone the ones it replaced.
    const stamped=state.sync.enabled?backup.papers.map(p=>p.sample?p:{...p,updated_at:now()}):backup.papers;
    const kept=new Set(stamped.map(p=>p.id));
    const deleted={...state.sync.deleted};
    if (state.sync.enabled) for (const p of state.papers) if (!p.sample&&!kept.has(p.id)) deleted[p.id]=now();
    if (persist({papers:stamped,overrides,stars,theme,sync:{...state.sync,deleted}},'Private backup restored.')) { scheduleSync(); render(); settings(); }
  } catch { toast('The backup could not be read.'); }
});
window.addEventListener('storage',e=>{
  if (e.key!==dataKey) return;
  try {
    const next=e.newValue?JSON.parse(e.newValue):structuredClone(defaults);
    if (validateBackup({version:1,...next})) {
      state={...next,sync:next.sync||structuredClone(defaults.sync)};
      if (!$('#dialog').open) render();
    }
  } catch {}
});
window.addEventListener('hashchange',()=>{
  if ($('#dialog').open) $('#dialog').close();
  $('#sidebar').classList.remove('mobile-open');
  render(true);
  window.scrollTo(0,0);
});
let ready=false;
sharedBus.addEventListener('change',()=>{ if (ready) render(); });
sharedBus.addEventListener('notices',()=>{
  if (!ready) return;
  if(current==='dashboard')render();
  else { updateBell(); header(); }
  if ($('#dialog').open && $('#dialog .notice-list')) showNotices();
});
sharedBus.addEventListener('paper-seen',e=>{
  const {paperId,workspaceId}=e.detail||{};
  if(paperId)markPaperNoticesSeen(paperId,workspaceId);
});
sharedBus.addEventListener('github-login',()=>startGitHubLogin());
await Promise.all([
  (async()=>{try { const r=await fetch('./acceptance-stats.json'); if (r.ok) acceptance=await r.json(); } catch {}})(),
  (async()=>{try {
    const response=await fetch('./venues.json');
    if (!response.ok) throw new Error('Catalog unavailable');
    seed=await response.json();
  } catch { catalogError=true; }})(),
  loadAuth({silent:true})
]);
loadWatch();
updateWatch();
ready=true;
render();
void syncNow();
document.addEventListener('visibilitychange',()=>{ if (document.visibilityState==='visible') void syncNow(); });
setInterval(tick,10000);
