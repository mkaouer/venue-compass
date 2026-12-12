// Fails when the service address is configured inconsistently: the CSP must allow exactly the origin in dist/config.mjs,
// and no other module may hard-code a service address.
import {readFileSync, readdirSync} from 'node:fs';
import {AUTH_URL} from '../dist/config.mjs';

const problems = [];
let origin = '';
try {
  const url = new URL(AUTH_URL);
  origin = url.origin;
  if (url.protocol !== 'https:') problems.push('AUTH_URL must use https.');
  if (AUTH_URL !== origin) problems.push(`AUTH_URL must be an origin without a path or trailing slash (use ${origin}).`);
} catch { problems.push('AUTH_URL is not a valid URL.'); }

const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] || '';
const connect = (/connect-src([^;]*)/.exec(csp)?.[1] || '').trim().split(/\s+/).filter(Boolean);
if (origin && !connect.includes(origin)) problems.push(`index.html connect-src does not allow ${origin} (it has: ${connect.join(' ') || 'nothing'}).`);
const extra = connect.filter(x => /^https?:/.test(x) && x !== origin);
if (extra.length) problems.push(`connect-src allows other origins: ${extra.join(', ')}. Remove the old service address after moving.`);

for (const file of readdirSync(new URL('../dist/', import.meta.url)).filter(f => f.endsWith('.mjs') && f !== 'config.mjs')) {
  if (/workers\.dev/.test(readFileSync(new URL(`../dist/${file}`, import.meta.url), 'utf8'))) problems.push(`dist/${file} hard-codes a workers.dev address; import AUTH_URL from config.mjs.`);
}
if (problems.length) { console.error(problems.map(p => '✗ ' + p).join('\n')); process.exit(1); }
console.log(`ok: service address ${origin} is consistent`);
