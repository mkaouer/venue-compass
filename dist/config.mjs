// Where the sign-in and collaboration service (the Cloudflare Worker) lives.
// To move it to your own domain, see "Custom domain" in the README. dist/index.html must allow the same origin in connect-src
// (scripts/check-config.mjs verifies this in CI).
export const AUTH_URL = 'https://venue-compass-auth.mkaouer.workers.dev';
