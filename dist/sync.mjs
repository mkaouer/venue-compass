// Merge logic for optional cross-device sync of private papers.
// Pure functions so the same code can be tested in Node and run in the browser.
export const TOMBSTONE_TTL = 1000*60*60*24*90;
export const MAX_SYNC_PAPERS = 200;
export const MAX_TOMBSTONES = 1000; // the Worker rejects more; the newest ones are kept

const stamp = p => Number.isFinite(p?.updated_at) ? p.updated_at : 0;

// Merge two paper lists per paper. The newest `updated_at` wins; a tie keeps the local copy.
// A deletion (tombstone) wins over an edit that is not newer than the deletion.
// Sample papers never leave the browser and are always kept locally.
export function mergePapers({local=[],remote=[],localDeleted={},remoteDeleted={},now=Date.now()}) {
  const samples = local.filter(p=>p.sample);
  const mine = local.filter(p=>!p.sample);
  const theirs = remote.filter(p=>!p.sample);
  const deleted = {};
  for (const source of [localDeleted,remoteDeleted])
    for (const [id,ts] of Object.entries(source||{}))
      if (Number.isFinite(ts) && now-ts<TOMBSTONE_TTL) deleted[id]=Math.max(deleted[id]||0,ts);
  // Keep only the newest tombstones, on purpose, so what we send is exactly what we keep.
  const newest = Object.entries(deleted).sort((a,b)=>b[1]-a[1]).slice(0,MAX_TOMBSTONES);
  for (const id of Object.keys(deleted)) delete deleted[id];
  for (const [id,ts] of newest) deleted[id]=ts;
  const byId = new Map();
  for (const p of theirs) byId.set(p.id,p);
  for (const p of mine) {
    const other = byId.get(p.id);
    if (!other || stamp(p)>=stamp(other)) byId.set(p.id,p);
  }
  const papers = [];
  for (const p of byId.values()) {
    if (deleted[p.id] && deleted[p.id]>=stamp(p)) continue;
    delete deleted[p.id];
    papers.push(p);
  }
  // keep the local order for papers we already had, then new ones
  const order = new Map(mine.map((p,i)=>[p.id,i]));
  papers.sort((a,b)=>(order.get(a.id)??1e9)-(order.get(b.id)??1e9));
  const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
  const key = list => [...list].sort((a,b)=>a.id<b.id?-1:1);
  return {
    papers: [...papers,...samples],
    syncable: papers,
    deleted,
    changedLocal: !same(key(papers),key(mine)),
    changedRemote: !same(key(papers),key(theirs)) || !same(deleted,Object.fromEntries(Object.entries(remoteDeleted||{}).filter(([,ts])=>now-ts<TOMBSTONE_TTL)))
  };
}
