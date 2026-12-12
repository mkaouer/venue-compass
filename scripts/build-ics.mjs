// Builds dist/venue-compass-deadlines.ics from dist/venues.json so calendar apps can subscribe to it.
// Run from the repository root: node scripts/build-ics.mjs
import {readFileSync, writeFileSync} from 'node:fs';
import {allEvents, buildICS, DAY} from '../dist/model.mjs';

const venues = JSON.parse(readFileSync(new URL('../dist/venues.json', import.meta.url), 'utf8'));
const now = Date.now();
const events = venues.flatMap(allEvents).filter(e => e.ts > now - 30 * DAY).sort((a, b) => a.ts - b.ts);
writeFileSync(new URL('../dist/venue-compass-deadlines.ics', import.meta.url), buildICS(events, now));
console.log(`Wrote ${events.length} events from ${venues.length} venues.`);
