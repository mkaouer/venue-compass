export const DAY = 86400000;
export const KINDS = ['Conference', 'Workshop', 'Journal', 'Journal special issue'];
export const RANKS = ['A*', 'A', 'B', 'C', 'Unranked'];
export const TYPES = ['Full', 'Short', 'Tool', 'Journal'];
export const STAGES = ['Idea', 'Experiments / Data collection', 'Writing', 'Internal review', 'Ready to submit', 'Submitted', 'Under review', 'Major revision', 'Minor revision', 'Accepted', 'Rejected'];
export const OUTCOMES = STAGES.slice(5);
export const DATE_NAMES = {abstract:'Abstract', paper:'Submission', notification:'Notification', camera:'Camera-ready'};
const localParts = new Intl.DateTimeFormat('en-CA', {year:'numeric',month:'2-digit',day:'2-digit'});
const formats = new Map();
const stampCache = new Map();

export function localKey(timestamp) {
  const pieces = Object.fromEntries(localParts.formatToParts(timestamp).map(({type,value}) => [type,value]));
  return [pieces.year,pieces.month,pieces.day].join('-');
}

function zoneParts(zone, instant) {
  if (!formats.has(zone)) formats.set(zone, new Intl.DateTimeFormat('en-GB', {
    timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23',
  }));
  const p = Object.fromEntries(formats.get(zone).formatToParts(instant).map(({type,value}) => [type,value]));
  return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
}

export function deadlineStamp(item) {
  if (!item) return NaN;
  const {date,time,zone='AoE'} = item;
  const clock = time || '23:59:59';
  const sourceZone = zone || 'AoE';
  const key = JSON.stringify([date,clock,sourceZone]);
  if (stampCache.has(key)) return stampCache.get(key);
  const normalized = clock.length === 5 ? clock + ':00' : clock;
  const wall = Date.parse(`${date}T${normalized}Z`);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0,19) !== `${date}T${normalized}`) return NaN;
  const fixed = /^UTC([+-])(\d\d)(?::?(\d\d))?$/i.exec(sourceZone);
  let stamp = NaN;
  if (/^(AoE|UTC-12)$/i.test(sourceZone)) stamp = wall + 12 * 3600000;
  else if (/^(UTC|Z|GMT)$/i.test(sourceZone)) stamp = wall;
  else if (fixed && Number(fixed[2]) <= 14 && Number(fixed[3] || 0) < 60 && (Number(fixed[2]) < 14 || !Number(fixed[3]))) {
    stamp = wall - (fixed[1] === '+' ? 1 : -1) * (Number(fixed[2]) * 60 + Number(fixed[3] || 0)) * 60000;
  } else if (!fixed) {
    try {
      const offsets = new Set([-DAY,0,DAY].map(shift => zoneParts(sourceZone, wall + shift) - (wall + shift)));
      const candidates = [...offsets].map(offset => wall - offset).filter(x => zoneParts(sourceZone,x) === wall);
      if (candidates.length === 1) [stamp] = candidates;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  stampCache.set(key,stamp);
  return stamp;
}

export function allEvents(venue) {
  return venue.rounds.flatMap((round,index) => Object.entries(round.dates).flatMap(([kind, item]) => {
    const ts = deadlineStamp(item);
    if (!Number.isFinite(ts)) return [];
    return [{venue, round, roundIndex:index, kind, item, ts, key:item.time ? localKey(ts) : item.date}];
  })).sort((a,b) => a.ts-b.ts);
}

export function targets(venue, now, abstractDone=false) {
  const events = allEvents(venue);
  return venue.rounds.flatMap((round,index) => {
    const options = events.filter(e => index === e.roundIndex);
    const submission = options.find(e => e.kind === 'paper');
    if (!submission || submission.ts <= now) return [];
    if (!round.required || abstractDone) return [submission];
    const abstract = options.find(e => e.kind === 'abstract');
    if (!abstract || abstract.ts <= now) return [];
    return [abstract];
  }).sort((a,b) => a.ts-b.ts);
}

export function paperPlan(paper, venues, now) {
  if (['Submitted','Under review','Major revision','Minor revision','Accepted'].includes(paper.status)) return null;
  const rejected = new Set(paper.history.filter(h => h.outcome === 'Rejected').map(h => h.venue));
  for (const [i,c] of paper.candidates.entries()) {
    const venue = venues.find(v => v.id === c.venue);
    if (!venue || rejected.has(venue.id)) continue;
    const options = targets(venue,now,c.abstractDone);
    const target = c.round === '' ? options[0] : options.find(e => String(e.round.id ?? e.roundIndex) === String(c.round));
    if (target || venue.rolling) return {venue,target,rank:i+1};
  }
  return null;
}

export function matches(paper, venues, now) {
  const rejected = new Set(paper.history.filter(h => h.outcome === 'Rejected').map(h => h.venue));
  const candidates = new Set(paper.candidates.map(c => c.venue));
  const tags = new Set(paper.tags.map(t => t.toLowerCase()));
  return venues.flatMap(venue => {
    if (rejected.has(venue.id) || candidates.has(venue.id) || !venue.types.includes(paper.type)) return [];
    const shared = venue.tags.filter(t => tags.has(t.toLowerCase()));
    if (venue.pages && paper.pages && paper.pages > venue.pages) return [];
    const target = targets(venue,now)[0];
    return target || venue.rolling ? [{venue,target,shared}] : [];
  }).sort((a,b) => {
    const rankScore = venue => /^Q[1-4]$/.test(venue.journalRank||'') ? Number(venue.journalRank.slice(1))-1 : Math.max(0,RANKS.indexOf(venue.rank));
    return (b.shared.length>0)-(a.shared.length>0) || (a.target?.ts ?? Infinity) - (b.target?.ts ?? Infinity) || rankScore(a.venue)-rankScore(b.venue);
  });
}

export const CHECKLIST_WARN_DAYS = 7;

export function paperRisk(paper, event, now) {
  if (!event) return '';
  const days = (event.ts - now) / DAY;
  const early = STAGES.indexOf(paper.status) < STAGES.indexOf('Ready to submit') || paper.status === 'Rejected';
  if (days < 14 && early && (paper.progress < 90 || paper.status !== 'Internal review')) return 'At risk';
  if (paper.milestones.some(m => !m.done && m.date && m.date < localKey(now))) return 'Milestone overdue';
  // Close to the deadline, unticked checklist items are the likeliest thing to be forgotten.
  if (days <= CHECKLIST_WARN_DAYS) { const {done, total} = checklistProgress(paper); if (done < total) return 'Checklist open'; }
  return event.item.time ? 'On track' : 'Check cutoff';
}

export function weekKey(event) {
  const start = new Date(event.key + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay()+6)%7);
  return start.toISOString().slice(0,10);
}

function icsText(value='') {
  return value.replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/[,;]/g,match=>'\\'+match);
}

function fold(line) {
  const encoder = new TextEncoder();
  let width = 0;
  let output = '';
  for (const char of line) {
    const next = encoder.encode(char).length;
    if (width + next > 75) {
      output += '\r\n ';
      width = 1;
    }
    output += char;
    width += next;
  }
  return output;
}

export function stampICS(value) {
  return new Date(value).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
}

export function titleEvent(event) {
  const label = event.kind === 'paper' && event.venue.track === 'Artifact' ? 'Artifact submission' : DATE_NAMES[event.kind];
  return `${event.venue.name} · ${event.venue.track} · ${label}`;
}

// Calendar entries for the user's shared papers: the deadline each one is aiming at, and its dated milestones.
// Only what the caller passes in is used. scope ('shared' or 'private') only labels the entries; private papers reach this function only when the caller opts in.
export function paperEvents(papers, venues, now = Date.now(), scope = 'shared') {
  const out = [];
  for (const paper of papers) {
    const plan = paperPlan({...paper, history: paper.history || [], candidates: paper.candidates || []}, venues, now);
    if (plan?.target) out.push({kind: 'paper-target', scope, paper, venue: plan.venue, target: plan.target, ts: plan.target.ts, key: plan.target.key, done: false});
    for (const [index, milestone] of (paper.milestones || []).entries()) {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(milestone?.date || ''));
      if (!match || !String(milestone.title || '').trim()) continue;
      // End of that local day, so a milestone due today is not treated as past.
      const ts = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59).getTime();
      if (!Number.isFinite(ts)) continue;
      out.push({kind: 'milestone', scope, paper, milestone, index, ts, key: match[0], done: milestone.done === true});
    }
  }
  return out.sort((a, b) => a.ts - b.ts);
}

export function milestoneId(paperId, milestone, index) {
  const stored=String(milestone?.id||'').trim();
  return stored || `legacy-${paperId}-${index}`;
}

export function titlePaperEvent(event) {
  const paperTitle = event.paper.title || 'Untitled paper';
  return event.kind === 'paper-target'
    ? `Target for ${paperTitle} · ${event.venue.name} · ${DATE_NAMES[event.target.kind]}`
    : `Milestone: ${event.milestone.title} · ${paperTitle}`;
}

function paperVEvent(e, now) {
  const lines = ['BEGIN:VEVENT'];
  if (e.kind === 'paper-target') {
    lines.push(`UID:${encodeURIComponent(`paper-${e.paper.id}-target-${e.venue.id}-${e.target.key}`)}@venue-compass`, `DTSTAMP:${stampICS(now)}`);
    if (e.target.item.time) lines.push(`DTSTART:${stampICS(e.ts)}`, `DTEND:${stampICS(e.ts + 60000)}`);
    else lines.push(`DTSTART;VALUE=DATE:${e.target.item.date.replaceAll('-', '')}`);
  } else {
    lines.push(`UID:${encodeURIComponent(`paper-${e.paper.id}-milestone-${milestoneId(e.paper.id,e.milestone,e.index)}`)}@venue-compass`, `DTSTAMP:${stampICS(now)}`, `DTSTART;VALUE=DATE:${e.key.replaceAll('-', '')}`);
  }
  lines.push(`SUMMARY:${icsText(titlePaperEvent(e))}`);
  const detail = e.kind === 'paper-target'
    ? [`${e.scope === 'private' ? 'Paper' : 'Shared paper'}: ${e.paper.title || 'Untitled paper'}`, e.target.round?.label, e.target.item.time ? `${e.target.item.date} ${e.target.item.time} ${e.target.item.zone}` : 'Cutoff time unconfirmed; verify with the CFP.', e.venue.cfp]
    : [`${e.scope === 'private' ? 'Paper' : 'Shared paper'}: ${e.paper.title || 'Untitled paper'}`, e.scope === 'private' ? 'Milestone from your paper plan.' : 'Milestone from the shared paper plan.'];
  lines.push(`DESCRIPTION:${icsText(detail.filter(Boolean).join('\n'))}`);
  const alarms = e.kind === 'paper-target' ? [['-P7D', 'in 7 days'], ['-P1D', 'tomorrow']] : [['-P1D', 'tomorrow']];
  for (const [trigger, when] of alarms) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(titlePaperEvent(e) + ' is due ' + when)}`, `TRIGGER:${trigger}`, 'END:VALARM');
  lines.push('END:VEVENT');
  return lines;
}

export function buildICS(events,now=Date.now()) {
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Venue Compass//Submission deadlines//EN','CALSCALE:GREGORIAN','X-WR-CALNAME:Venue Compass deadlines','REFRESH-INTERVAL;VALUE=DURATION:P1D','X-PUBLISHED-TTL:PT24H'];
  for (const e of events) {
    if (e.paper) { lines.push(...(e.kind === 'checklist' ? checklistVEvent(e, now) : paperVEvent(e, now))); continue; }
    const uid = encodeURIComponent(`${e.venue.id}-${e.round.id ?? e.roundIndex}-${e.kind}`);
    lines.push('BEGIN:VEVENT',`UID:${uid}@venue-compass`,`DTSTAMP:${stampICS(now)}`);
    if (e.item.time) lines.push(`DTSTART:${stampICS(e.ts)}`,`DTEND:${stampICS(e.ts+60000)}`);
    else lines.push(`DTSTART;VALUE=DATE:${e.item.date.replaceAll('-','')}`);
    lines.push(`SUMMARY:${icsText((e.change ? '[Moved] ' : '') + titleEvent(e))}`,...(e.change ? [`SEQUENCE:${e.change.sequence}`, `LAST-MODIFIED:${stampICS(e.change.detected)}`] : []),`DESCRIPTION:${icsText([e.change ? e.change.note : '', e.round.label,e.item.time ? `${e.item.date} ${e.item.time} ${e.item.zone}` : 'Cutoff time unconfirmed; verify with the CFP.',e.venue.cfp].filter(Boolean).join('\n'))}`);
    if (['abstract','paper'].includes(e.kind)) for (const [trigger,when] of [['-P7D','in 7 days'],['-P1D','tomorrow']]) lines.push('BEGIN:VALARM','ACTION:DISPLAY',`DESCRIPTION:${icsText(titleEvent(e)+' is due '+when)}`,`TRIGGER:${trigger}`,'END:VALARM');
    lines.push('END:VEVENT');
  }
  return lines.map(fold).join('\r\n') + '\r\nEND:VCALENDAR\r\n';
}

const PLAN_STEPS = [
  ['Experiments and results complete', 42],
  ['Full draft complete', 21],
  ['Internal review finished', 10],
  ['Proofread and replication package ready', 3],
];

function shiftKey(key, days) {
  const date = new Date(key + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

// Milestones counted back from a target deadline. If less than six weeks remain, the steps are compressed
// to fit and none is dated before today. Titles already on the paper are not repeated.
export function backwardPlan(target, existing = [], now = Date.now()) {
  if (!target) return [];
  const round = target.round.dates || {};
  const paperDeadline = round.paper ? allEvents(target.venue).find(e => e.roundIndex === target.roundIndex && e.kind === 'paper') : null;
  const base = paperDeadline || target;
  const today = localKey(now);
  const left = Math.max(0, Math.floor((new Date(base.key + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / DAY));
  const scale = Math.min(1, left / PLAN_STEPS[0][1]);
  const steps = PLAN_STEPS.map(([title, days]) => [title, Math.round(days * scale)]);
  if (round.abstract) {
    const abstract = allEvents(target.venue).find(e => e.roundIndex === target.roundIndex && e.kind === 'abstract');
    if (abstract) steps.unshift(['Title and abstract ready for registration', -(Math.round((abstract.ts - base.ts) / DAY)) + 2]);
  }
  const have = new Set(existing.map(m => String(m.title).trim().toLowerCase()));
  return steps.flatMap(([title, days]) => {
    if (have.has(title.toLowerCase())) return [];
    const date = shiftKey(base.key, days);
    return [{title, date: date < today ? today : date, done: false}];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

// Milestones that are late or about to be, for papers still in play. Pure: the caller decides which papers to pass in.
export function milestoneReminders(papers, now = Date.now(), soonDays = 3) {
  const out = [];
  for (const paper of papers) {
    if (['Accepted', 'Rejected'].includes(paper.status)) continue;
    for (const [index, milestone] of (paper.milestones || []).entries()) {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(milestone?.date || ''));
      if (!match || milestone.done === true || !String(milestone.title || '').trim()) continue;
      const due = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59);
      // Reject dates JavaScript would roll over (2026-02-31).
      if (due.getMonth() !== Number(match[2]) - 1) continue;
      const ts = due.getTime();
      const today = new Date(now); today.setHours(0, 0, 0, 0);
      const days = Math.round((new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) - today) / DAY);
      if (ts < now) out.push({paper, milestone, index, key: match[0], ts, days, state: 'overdue'});
      else if (days <= soonDays) out.push({paper, milestone, index, key: match[0], ts, days, state: 'soon'});
    }
  }
  return out.sort((a, b) => a.ts - b.ts);
}

export function reminderText(r) {
  if (r.state === 'overdue') { const n = -r.days; return n <= 0 ? 'Was due earlier today' : `${n} day${n === 1 ? '' : 's'} overdue`; }
  return r.days === 0 ? 'Due today' : r.days === 1 ? 'Due tomorrow' : `Due in ${r.days} days`;
}

// Pre-submission checklist. The five items are fixed so every paper reads the same; only done/not done is stored.
export const CHECKLIST = [
  {id: 'pages', label: 'Within the page limit'},
  {id: 'anon', label: 'Anonymized for review'},
  {id: 'abstract', label: 'Abstract registered'},
  {id: 'artifact', label: 'Artifact or data link ready'},
  {id: 'ethics', label: 'Ethics and disclosure statement'},
];

export function cleanChecklist(value) {
  const source = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(CHECKLIST.map(item => [item.id, source[item.id] === true]));
}

// Items with a hint taken from the target venue's CFP data and from the paper itself. The hint never ticks a box.
export function submissionChecklist(paper, plan) {
  const saved = cleanChecklist(paper.checklist);
  const venue = plan?.venue || null;
  const pages = Number(paper.pages) || 0;
  const limit = Number(venue?.pages) || 0;
  const abstractDate = plan?.target?.round?.dates?.abstract?.date;
  const review = String(venue?.review || '').trim();
  const hints = {
    pages: limit ? (pages ? `${pages} of ${limit} main-text pages` : `Limit: ${limit} main-text pages`) : (venue ? 'Check the page limit in the CFP' : ''),
    anon: /double|anonym/i.test(review) ? 'Double-blind review: remove author names and identifying links' : (review ? `Review: ${review.slice(0, 80)}` : (venue ? 'Check the CFP for anonymization rules' : '')),
    abstract: abstractDate ? `Abstract due ${abstractDate}` : (venue ? 'No separate abstract deadline listed' : ''),
    artifact: paper.github || paper.data ? 'Link on file in this paper' : 'No GitHub or data link on this paper yet',
    ethics: venue ? 'Check the CFP for ethics, data-availability or AI-use statements' : '',
  };
  return CHECKLIST.map(item => ({
    ...item,
    done: saved[item.id],
    hint: hints[item.id],
    warn: item.id === 'pages' && limit > 0 && pages > limit,
  }));
}

export function checklistProgress(paper) {
  const saved = cleanChecklist(paper.checklist);
  return {done: CHECKLIST.filter(item => saved[item.id]).length, total: CHECKLIST.length};
}

// Deadline watch: remember the catalog's paper and abstract deadlines, and report what moved since the last visit.
const WATCHED_FIELDS = ['paper', 'abstract'];
export function deadlineSnapshot(venues) {
  const out = {};
  for (const venue of venues || []) {
    for (const [index, round] of (venue.rounds || []).entries()) {
      for (const field of WATCHED_FIELDS) {
        const d = round.dates?.[field];
        if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ''))) continue;
        const roundId = String(round.id ?? index);
        out[`${venue.id}|${roundId}|${field}`] = {venue: venue.id, name: venue.name || venue.id, round: roundId, label: round.label || '', field, date: d.date, time: d.time || '', zone: d.zone || ''};
      }
    }
  }
  return out;
}

const dayNumber = date => Date.UTC(...date.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0))) / DAY;
const sameDeadline = (a, b) => a.date === b.date && a.time === b.time && a.zone === b.zone;

// Compare two snapshots. A change has a stable id, so seeing the same difference twice never raises it twice.
export function diffDeadlines(prev, next) {
  const changes = [];
  const pick = e => (e ? {date: e.date, time: e.time, zone: e.zone} : null);
  for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    const a = prev[key], b = next[key];
    if (a && b && sameDeadline(a, b)) continue;
    const base = b || a;
    const kind = !a ? 'added' : !b ? 'removed' : 'moved';
    const id = `${key}|${a ? `${a.date} ${a.time} ${a.zone}` : '-'}>${b ? `${b.date} ${b.time} ${b.zone}` : '-'}`;
    changes.push({id, venue: base.venue, name: base.name, round: base.round, label: base.label, field: base.field, kind, from: pick(a), to: pick(b), days: a && b ? Math.round(dayNumber(b.date) - dayNumber(a.date)) : 0});
  }
  return changes;
}

// "In 3 weeks", "tomorrow": how far a deadline is, in the words people use.
export function inText(days) {
  if (days < 1) return 'today';
  if (days < 2) return 'tomorrow';
  if (days < 14) return `in ${Math.floor(days)} days`;
  if (days < 60) return `in ${Math.round(days / 7)} weeks`;
  return `in ${Math.round(days / 30)} months`;
}

// Venues worth considering for papers still in the planning stages: they share a research tag with the paper, accept its type
// and page count, are not already a candidate or a past rejection (matches() takes care of those), and close soon enough to matter.
export function venueSuggestions(papers, venues, now, {dismissed = [], windowDays = 60, perPaper = 2, total = 5} = {}) {
  const skip = new Set(dismissed);
  const out = [];
  for (const paper of papers) {
    if (paper.shared || ['Submitted', 'Under review', 'Major revision', 'Minor revision', 'Accepted'].includes(paper.status)) continue;
    let taken = 0;
    for (const match of matches(paper, venues, now)) {
      if (taken >= perPaper) break;
      const days = match.target ? (match.target.ts - now) / DAY : Infinity;
      if (!match.shared.length || !match.target || days < 0 || days > windowDays || skip.has(`${paper.id}|${match.venue.id}`)) continue;
      out.push({paper, venue: match.venue, target: match.target, shared: match.shared, days, tight: paperRisk(paper, match.target, now) === 'At risk'});
      taken++;
    }
  }
  return out.sort((a, b) => b.shared.length - a.shared.length || a.target.ts - b.target.ts).slice(0, total);
}

// --- Calendar alerts -------------------------------------------------------------------------------------------------

// A one-line account of a moved deadline, used in the calendar entry that carries the new date.
export function moveNote(change, fmt = d => `${d.date}${d.time ? ' ' + d.time.slice(0, 5) : ''}${d.zone ? ' ' + d.zone : ''}`) {
  if (change.kind === 'added') return `New deadline: ${fmt(change.to)}.`;
  if (change.kind === 'removed') return `No longer listed (was ${fmt(change.from)}).`;
  const n = Math.abs(change.days);
  return `Deadline moved from ${fmt(change.from)} to ${fmt(change.to)}${n ? ` (${n} day${n === 1 ? '' : 's'} ${change.days > 0 ? 'later' : 'earlier'})` : ''}. Re-importing this file updates the entry.`;
}

// Which watched changes apply to which calendar entry: by venue, round and kind (paper or abstract). The newest wins.
// `sequence` counts the changes seen for that entry so a calendar app treats the re-imported event as an update.
export function changeIndex(changes) {
  const out = new Map();
  for (const c of [...changes].sort((a, b) => a.detected - b.detected)) {
    const key = `${c.venue}|${c.round}|${c.field}`;
    out.set(key, {...c, sequence: (out.get(key)?.sequence || 0) + 1});
  }
  return out;
}

export function annotateMoved(events, changes) {
  const index = changeIndex(changes);
  return events.map(e => {
    const change = e.paper ? null : index.get(`${e.venue.id}|${e.round.id ?? e.roundIndex}|${e.kind}`);
    return change && change.kind !== 'removed' ? {...e, change: {sequence: change.sequence, detected: change.detected, note: moveNote(change)}} : e;
  });
}

// Reminders to look at the submission checklist 3 days and 1 day before a paper's target deadline, for papers that still have
// open items. A calendar file is a snapshot: the list of open items is the one at export time.
export function checklistReminders(papers, venues, now = Date.now(), leads = [3, 1]) {
  const out = [];
  for (const paper of papers) {
    if (['Accepted', 'Rejected'].includes(paper.status)) continue;
    const plan = paperPlan({...paper, history: paper.history || [], candidates: paper.candidates || []}, venues, now);
    if (!plan?.target) continue;
    const open = submissionChecklist(paper, plan).filter(i => !i.done).map(i => i.label);
    if (!open.length) continue;
    for (const lead of leads) {
      const ts = plan.target.ts - lead * DAY;
      const key = localKey(ts);
      if (key < localKey(now)) continue;
      out.push({kind: 'checklist', paper, venue: plan.venue, target: plan.target, lead, open, ts, key, done: false});
    }
  }
  return out.sort((a, b) => a.ts - b.ts);
}

function checklistVEvent(e, now) {
  const when = e.lead === 1 ? 'tomorrow' : `in ${e.lead} days`;
  const name = e.venue.name || e.venue.id;
  const lines = ['BEGIN:VEVENT', `UID:${encodeURIComponent(`checklist-${e.paper.id}-${e.venue.id}-${e.target.key}-${e.lead}d`)}@venue-compass`, `DTSTAMP:${stampICS(now)}`, `DTSTART;VALUE=DATE:${e.key.replaceAll('-', '')}`];
  lines.push(`SUMMARY:${icsText(`Submission checklist: ${e.paper.title || 'Untitled paper'} (${name} due ${when})`)}`);
  const detail = [`${e.paper.title || 'Untitled paper'} for ${name}, due ${when}.`, `${e.open.length} checklist item${e.open.length === 1 ? ' was' : 's were'} still open when this file was exported:`, ...e.open.map(x => '- ' + x), 'Tick items in Venue Compass and export again to refresh this list.'];
  lines.push(`DESCRIPTION:${icsText(detail.join('\n'))}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(`Check your submission checklist: ${name} deadline ${when}`)}`, 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT');
  return lines;
}
