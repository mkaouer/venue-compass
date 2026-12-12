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
  }).sort((a,b) => (b.shared.length>0)-(a.shared.length>0) || (a.target?.ts ?? Infinity) - (b.target?.ts ?? Infinity) || RANKS.indexOf(a.venue.rank)-RANKS.indexOf(b.venue.rank));
}

export function paperRisk(paper, event, now) {
  if (!event) return '';
  const days = (event.ts - now) / DAY;
  const early = STAGES.indexOf(paper.status) < STAGES.indexOf('Ready to submit') || paper.status === 'Rejected';
  if (days < 14 && early && (paper.progress < 90 || paper.status !== 'Internal review')) return 'At risk';
  if (paper.milestones.some(m => !m.done && m.date && m.date < localKey(now))) return 'Milestone overdue';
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

export function buildICS(events,now=Date.now()) {
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Venue Compass//Submission deadlines//EN','CALSCALE:GREGORIAN','X-WR-CALNAME:Venue Compass deadlines','REFRESH-INTERVAL;VALUE=DURATION:P1D','X-PUBLISHED-TTL:PT24H'];
  for (const e of events) {
    const uid = encodeURIComponent(`${e.venue.id}-${e.round.id ?? e.roundIndex}-${e.kind}`);
    lines.push('BEGIN:VEVENT',`UID:${uid}@venue-compass`,`DTSTAMP:${stampICS(now)}`);
    if (e.item.time) lines.push(`DTSTART:${stampICS(e.ts)}`,`DTEND:${stampICS(e.ts+60000)}`);
    else lines.push(`DTSTART;VALUE=DATE:${e.item.date.replaceAll('-','')}`);
    lines.push(`SUMMARY:${icsText(titleEvent(e))}`,`DESCRIPTION:${icsText([e.round.label,e.item.time ? `${e.item.date} ${e.item.time} ${e.item.zone}` : 'Cutoff time unconfirmed; verify with the CFP.',e.venue.cfp].filter(Boolean).join('\n'))}`);
    if (['abstract','paper'].includes(e.kind)) for (const [trigger,when] of [['-P7D','in 7 days'],['-P1D','tomorrow']]) lines.push('BEGIN:VALARM','ACTION:DISPLAY',`DESCRIPTION:${icsText(titleEvent(e)+' is due '+when)}`,`TRIGGER:${trigger}`,'END:VALARM');
    lines.push('END:VEVENT');
  }
  return lines.map(fold).join('\r\n') + '\r\nEND:VCALENDAR\r\n';
}
