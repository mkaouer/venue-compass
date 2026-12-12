// Small bridge so the planner (app.mjs) and the collaboration UI (shared.mjs) share one list of shared papers.
export const bus = new EventTarget();
let papers = [];
let signature = '[]';

export const sharedPapers = () => papers;

export function setSharedPapers(list) {
  const next = list.map(p => ({
    ...p,
    title: String(p.title || 'Untitled paper'),
    status: p.status || 'Idea',
    type: p.type || 'Full',
    progress: Number(p.progress) || 0,
    tags: Array.isArray(p.tags) ? p.tags : [],
    milestones: Array.isArray(p.milestones) ? p.milestones : [],
    candidates: Array.isArray(p.candidates) ? p.candidates : [],
    history: Array.isArray(p.history) ? p.history : [],
    shared: true,
  }));
  const nextSignature = JSON.stringify(next);
  if (nextSignature === signature) return;
  signature = nextSignature;
  papers = next;
  bus.dispatchEvent(new Event('change'));
}
