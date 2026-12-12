// Imports venues from a local clone of https://github.com/se-deadlines/se-deadlines.github.io
// (used with the maintainers' permission) into dist/venues.json.
//
// Entries whose id starts with `sed-` were created by this script and are regenerated on every run.
// Any other entry is yours and is never changed. To protect an edited imported entry, remove the `sed-` prefix from its id.
//
//   git clone --depth 1 https://github.com/se-deadlines/se-deadlines.github.io /tmp/se-deadlines
//   npm install        (installs yaml, declared in package.json)
//   node scripts/import-se-deadlines.mjs /tmp/se-deadlines
//
// Topic tags are inferred from the venue description with simple keyword rules; review them.
import {readFileSync, writeFileSync} from 'node:fs';
import YAML from 'yaml';

const dir = process.argv[2];
if (!dir) { console.error('Usage: node scripts/import-se-deadlines.mjs <path to se-deadlines clone>'); process.exit(1); }
const catalogUrl = new URL('../dist/venues.json', import.meta.url);
const catalog = JSON.parse(readFileSync(catalogUrl, 'utf8'));
const source = YAML.parse(readFileSync(`${dir}/_data/conferences.yml`, 'utf8'));

// Conference-level CORE ranks (a conference's other tracks inherit the main conference's rank).
const coreRanks = new Map();
for (const [rank, list] of Object.entries(YAML.parse(readFileSync(`${dir}/_data/core_rankings.yml`, 'utf8')) || {})) {
  for (const item of Array.isArray(list) ? list : []) coreRanks.set(String(item.name).toLowerCase(), /^unclassified$/i.test(rank) ? 'Unranked' : rank);
}
const RANK = {'CORE-ASTAR':'A*','CORE-A':'A','CORE-B':'B','CORE-C':'C','CORE-UNCLASSIFIED':'Unranked'};
const slug = text => text.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const normUrl = url => String(url || '').trim().replace(/\/+$/,'').toLowerCase();
const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];

function topics(text) {
  const t = [];
  if (/test/i.test(text)) t.push('testing');
  if (/security|privacy|vulnerab/i.test(text)) t.push('security');
  if (/requirement/i.test(text)) t.push('requirements');
  if (/maintenance|evolution|reengineering|program comprehension|refactor/i.test(text)) t.push('maintenance');
  if (/\bAI\b|\bLLM|machine learning|intelligen/i.test(text)) t.push('AI4SE');
  if (/AI engineering|SE4AI|AI-based|AI systems/i.test(text)) t.push('SE4AI');
  if (/empirical|mining|evaluation and assessment|measurement/i.test(text)) t.push('empirical');
  if (/human|\bHCI\b|\buser/i.test(text)) t.push('HCI');
  if (/\btool|demonstration|\bdemo/i.test(text)) t.push('tools');
  if (/artifact|reproducib/i.test(text)) t.push('reproducibility');
  if (/agent/i.test(text)) t.push('agents');
  return [...new Set(t)];
}

function abstractDate(note, paperDate) {
  const m = /abstract[^.]*?\b(?:on|by|:)\s+([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{4})/i.exec(note || '');
  if (!m) return '';
  const month = MONTHS.indexOf(m[1].toLowerCase());
  if (month < 0) return '';
  const date = `${m[3]}-${String(month + 1).padStart(2,'0')}-${String(m[2]).padStart(2,'0')}`;
  return date < paperDate ? date : '';
}

function convert(x) {
  const tags = x.tags || [];
  const [head, ...rest] = String(x.description || x.name).split(' - ');
  const journal = tags.includes('JO');
  const kind = journal ? 'Journal special issue' : tags.includes('WO') ? 'Workshop' : 'Conference';
  const full = journal ? (rest.join(' - ') || head) : head;
  const track = journal ? 'Special issue' : (rest.join(' - ') || 'Research');
  const aoe = /AoE|anywhere on earth/i.test(x.note || '');
  const rounds = (Array.isArray(x.deadline) ? x.deadline : []).flatMap((value, i, all) => {
    const match = /^(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?/.exec(String(value));
    if (!match) return [];
    const dates = {};
    const abstract = abstractDate(x.note, match[1]);
    if (abstract) dates.abstract = {date:abstract, zone:'AoE', time:''};
    dates.paper = {date:match[1], zone:'AoE', time:aoe && match[2] ? match[2] + ':59' : ''};
    return [{label:all.length > 1 ? `Round ${i + 1}` : 'Round 1', required:Boolean(abstract), dates, id:String(i)}];
  });
  const types = journal ? ['Journal'] : tags.includes('TOT') ? ['Tool'] :
    tags.some(t => ['SPT','NIER','POS','DOS','SRC'].includes(t)) ? ['Short'] : ['Full'];
  const rank = RANK[tags.find(t => t in RANK)] || coreRanks.get(String(x.name).split('-')[0].toLowerCase()) || 'Unranked';
  const venue = {
    id:'sed-' + slug(`${x.name}-${x.year}${track === 'Research' ? '' : '-' + track}`),
    name:`${x.name} ${x.year}`, full, track, kind, rank,
    website:'', cfp:String(x.link || ''), location:String(x.place || ''), event:String(x.date || ''),
    tags:topics(String(x.description || '')), types, rounds,
    notes:[x.note && String(x.note).trim(), 'Imported from SE Deadlines (se-deadlines.github.io); verify cutoff time and details with the CFP.'].filter(Boolean).join(' '),
  };
  // A special issue has the same SCImago ranking as its parent journal (matched by acronym, e.g. IST-ISA -> IST).
  if (journal) {
    const parent = catalog.find(v => v.kind === 'Journal' && v.journalRank && String(v.name).toLowerCase() === String(x.name).split('-')[0].toLowerCase());
    if (parent) Object.assign(venue, {journalRank:parent.journalRank, rankYear:parent.rankYear, sjr:parent.sjr, rankSourceUrl:parent.rankSourceUrl});
    // The special issue's own page is its call for papers (cfp); the website is the journal's home page.
    const home = catalog.find(v => v.kind === 'Journal' && v.website && String(v.name).toLowerCase() === String(x.name).split('-')[0].toLowerCase());
    if (home) venue.website = home.website;
  }
  return venue;
}

const have = catalog.slice();
const added = [], updated = [], skipped = [], differs = [];
const seenInSource = new Set();
for (const entry of source) {
  if (!entry || !entry.name || !entry.year) continue;
  const venue = convert(entry);
  // Several entries can share one call-for-papers page (for example the FSE workshops), so a shared link alone is not a match.
  // The source also lists a few venues twice under different names, with the same link and description.
  const key = normUrl(venue.cfp) + '|' + String(entry.description || '').toLowerCase().replace(/^the\s+/,'').replace(/[^a-z0-9]+/g,' ').trim();
  if (seenInSource.has(key) || seenInSource.has(venue.id)) continue;
  seenInSource.add(key); seenInSource.add(venue.id);
  // Your own entries match on the same call-for-papers link too (so FSE-TD is not added next to your FSE demo entry),
  // except a workshop entry, which stands for a whole workshop page.
  const sameLink = v => venue.cfp && normUrl(v.cfp) === normUrl(venue.cfp);
  const index = have.findIndex(v => v.id === venue.id || (v.name === venue.name && (v.track === venue.track || sameLink(v))) ||
    (!String(v.id).startsWith('sed-') && v.kind !== 'Workshop' && sameLink(v)));
  const twin = have[index];
  if (twin && String(twin.id).startsWith('sed-')) {
    if (JSON.stringify(twin) !== JSON.stringify(venue)) { have[index] = venue; updated.push(venue.name + ' / ' + venue.track); }
    continue;
  }
  if (twin) {
    skipped.push(venue.name + ' / ' + venue.track);
    const a = twin.rounds?.[0]?.dates?.paper?.date, b = venue.rounds?.[0]?.dates?.paper?.date;
    if (a && b && a !== b) differs.push(`${venue.name} (${venue.track}): yours ${a}, SE Deadlines ${b}`);
    continue;
  }
  have.push(venue);
  added.push(venue.name + ' / ' + venue.track);
}
writeFileSync(catalogUrl, JSON.stringify(have, null, 2) + '\n');
console.log(`Added ${added.length}, updated ${updated.length}, left ${skipped.length} of your own entries alone.`);
if (updated.length) console.log('Updated:\n  ' + updated.join('\n  '));
if (differs.length) console.log('Paper deadlines that differ from your entries (yours were kept):\n  ' + differs.join('\n  '));

// Acceptance statistics (submissions, accepted, rate per year) for the conferences SE Deadlines tracks.
try {
  const stats = YAML.parse(readFileSync(`${dir}/_data/conference_statistics.yml`, 'utf8')) || {};
  const out = {};
  for (const [name, rows] of Object.entries(stats)) {
    out[name] = (Array.isArray(rows) ? rows : []).flatMap(r => {
      const submissions = Number(r.submissions), accepted = Number(r.accepted);
      if (!Number.isFinite(submissions) || !Number.isFinite(accepted) || submissions <= 0) return [];
      return [{year:Number(r.year), submissions, accepted, rate:Math.round(accepted / submissions * 1000) / 10}];
    }).sort((a, b) => a.year - b.year);
  }
  writeFileSync(new URL('../dist/acceptance-stats.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
  console.log(`Wrote acceptance statistics for ${Object.keys(out).join(', ')}.`);
} catch (error) {
  console.log('No acceptance statistics written: ' + error.message);
}
