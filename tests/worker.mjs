// Checks the Worker's session-cookie mode without a network: SameSite=None by default, Lax only when the app and the
// service share a registrable domain of your own. No browser or dependencies needed.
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
const cases = [
  ['default setup (github.io app, workers.dev service) stays SameSite=None', 'https://venue-compass-auth.mkaouer.workers.dev', {APP_URL: 'https://mkaouer.github.io/venue-compass/'}, 'None'],
  ['COOKIE_SAMESITE=Lax is ignored when the sites differ (would break sign-in)', 'https://venue-compass-auth.mkaouer.workers.dev', {APP_URL: 'https://mkaouer.github.io/venue-compass/', COOKIE_SAMESITE: 'Lax'}, 'None'],
  ['Lax on a shared domain (compass.example.org and auth.example.org)', 'https://auth.example.org', {APP_URL: 'https://compass.example.org/', COOKIE_SAMESITE: 'Lax'}, 'Lax'],
  ['Lax is not used unless it was asked for', 'https://auth.example.org', {APP_URL: 'https://compass.example.org/'}, 'None'],
  ['Lax with two different example domains falls back to None', 'https://auth.example.org', {APP_URL: 'https://compass.example.net/', COOKIE_SAMESITE: 'Lax'}, 'None'],
  ['co.uk style suffixes are not treated as one site', 'https://auth.alpha.co.uk', {APP_URL: 'https://compass.beta.co.uk/', COOKIE_SAMESITE: 'Lax'}, 'None'],
  ['co.uk domains of your own are one site', 'https://auth.alpha.co.uk', {APP_URL: 'https://compass.alpha.co.uk/', COOKIE_SAMESITE: 'Lax'}, 'Lax'],
  ['lowercase setting value is accepted', 'https://auth.example.org', {APP_URL: 'https://compass.example.org/', COOKIE_SAMESITE: 'lax'}, 'Lax'],
];
for (const [name, service, env, want] of cases) await check(name, async () => { const got = await sameSite(service, env); expect(got === want, `expected ${want}, got ${got}`); });
process.exit(finish());
