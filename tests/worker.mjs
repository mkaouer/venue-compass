// Checks the Worker's session-cookie mode without a network: SameSite=None by default, Lax only when COOKIE_SITE
// names a domain of your own that the app and the service are both on, over https. No browser or dependencies needed.
//   node tests/worker.mjs
import worker from '../cloudflare/worker.js';

const kv = {get: async () => null, put: async () => {}, delete: async () => {}, list: async () => ({keys: [], list_complete: true})};
async function sameSite(serviceUrl, env) {
  const app = new URL(env.APP_URL).origin;
  const response = await worker.fetch(new Request(`${serviceUrl}/logout`, {method: 'POST', headers: {Origin: app}}), {SESSIONS: kv, SESSION_SECRET: 's', ...env});
  const cookie = response.headers.getSetCookie().find(c => c.startsWith('vc_session=')) || '';
  return /SameSite=(\w+)/.exec(cookie)?.[1] || 'missing';
}
// Tiny runner of its own: tests/lib.mjs needs Playwright, and this check runs in a job that does not install it.
let failed = 0;
const expect = (condition, message) => { if (!condition) throw new Error(message); };
async function check(name, fn) {
  try { await fn(); console.log(`  ok    ${name}`); } catch (error) { failed++; console.log(`  FAIL  ${name}\n        ${error.message}`); }
}
const finish = () => { console.log(`\nworker cookie mode: ${failed ? failed + ' failed' : 'all checks passed'}`); return failed ? 1 : 0; };
const app = 'https://compass.example.org/';
const cases = [
  ['default setup (github.io app, workers.dev service) stays SameSite=None', 'https://venue-compass-auth.mkaouer.workers.dev', {APP_URL: 'https://mkaouer.github.io/venue-compass/'}, 'None'],
  ['COOKIE_SAMESITE=Lax without COOKIE_SITE keeps None', 'https://auth.example.org', {APP_URL: app, COOKIE_SAMESITE: 'Lax'}, 'None'],
  ['Lax on a shared domain (compass.example.org and auth.example.org)', 'https://auth.example.org', {APP_URL: app, COOKIE_SAMESITE: 'Lax', COOKIE_SITE: 'example.org'}, 'Lax'],
  ['setting values are case and dot tolerant', 'https://auth.example.org', {APP_URL: app, COOKIE_SAMESITE: 'lax', COOKIE_SITE: '.Example.ORG.'}, 'Lax'],
  ['COOKIE_SITE not set to Lax mode is ignored', 'https://auth.example.org', {APP_URL: app, COOKIE_SITE: 'example.org'}, 'None'],
  ['a different site than COOKIE_SITE keeps None', 'https://auth.example.net', {APP_URL: app, COOKIE_SAMESITE: 'Lax', COOKIE_SITE: 'example.org'}, 'None'],
  ['app on another domain keeps None', 'https://auth.example.org', {APP_URL: 'https://compass.example.net/', COOKIE_SAMESITE: 'Lax', COOKIE_SITE: 'example.org'}, 'None'],
  ['lookalike hosts do not match (notexample.org)', 'https://auth.notexample.org', {APP_URL: app, COOKIE_SAMESITE: 'Lax', COOKIE_SITE: 'example.org'}, 'None'],
  ['a shared suffix as COOKIE_SITE is refused (blogspot.com)', 'https://auth.example.blogspot.com', {APP_URL: 'https://app.example.blogspot.com/', COOKIE_SAMESITE: 'Lax', COOKIE_SITE: 'blogspot.com'}, 'None'],
  ['a shared suffix as COOKIE_SITE is refused (github.io)', 'https://a.github.io', {APP_URL: 'https://b.github.io/', COOKIE_SAMESITE: 'Lax', COOKIE_SITE: 'github.io'}, 'None'],
  ['a single label as COOKIE_SITE is refused', 'https://auth.com', {APP_URL: 'https://app.com/', COOKIE_SAMESITE: 'Lax', COOKIE_SITE: 'com'}, 'None'],
  ['http app with https service is a different site, so None', 'https://auth.example.org', {APP_URL: 'http://compass.example.org/', COOKIE_SAMESITE: 'Lax', COOKIE_SITE: 'example.org'}, 'None'],
  ['co.uk domains of your own work when named', 'https://auth.alpha.co.uk', {APP_URL: 'https://compass.alpha.co.uk/', COOKIE_SAMESITE: 'Lax', COOKIE_SITE: 'alpha.co.uk'}, 'Lax'],
  ['co.uk itself is refused', 'https://auth.alpha.co.uk', {APP_URL: 'https://compass.beta.co.uk/', COOKIE_SAMESITE: 'Lax', COOKIE_SITE: 'co.uk'}, 'None'],
];
for (const [name, service, env, want] of cases) await check(name, async () => { const got = await sameSite(service, env); expect(got === want, `expected ${want}, got ${got}`); });
process.exit(finish());
