// Small helpers shared by the smoke and end-to-end scripts. No test framework: each script runs checks in order,
// prints a line per check and exits non-zero if any check fails.
import {chromium} from 'playwright';

export const LIVE_URL = 'https://mkaouer.github.io/venue-compass/';
import {AUTH_URL} from '../dist/config.mjs';
export const WORKER = AUTH_URL;

export async function launch() {
  return chromium.launch({executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox']});
}

export function runner(title) {
  const results = [];
  return {
    async check(name, fn) {
      try { const note = await fn(); results.push({name, ok: true}); console.log(`  ok    ${name}${note ? ` (${note})` : ''}`); }
      catch (error) { results.push({name, ok: false, error}); console.log(`  FAIL  ${name}\n        ${String(error.message || error).split('\n')[0]}`); }
    },
    warn(message) { console.log(`  warn  ${message}`); },
    finish() {
      const failed = results.filter(r => !r.ok);
      console.log(`\n${title}: ${results.length - failed.length}/${results.length} checks passed`);
      return failed.length ? 1 : 0;
    },
  };
}

export function expect(condition, message) { if (!condition) throw new Error(message); }

// Playwright's own .click() does not open the venue cards reliably, so click through the DOM.
export const click = (page, selector) => page.evaluate(s => document.querySelector(s).click(), selector);

export async function openImportDialog(page) {
  await page.goto(page.url().split('#')[0] + '#papers');
  await page.waitForSelector('[data-action=import-overleaf]');
  await click(page, '[data-action=import-overleaf]');
  await page.waitForSelector('#dialog form');
}

export const submitDialogForm = async page => { await page.evaluate(() => document.querySelector('#dialog form').requestSubmit()); await page.waitForTimeout(900); };
export const fieldValues = (page, names) => page.evaluate(n => n.map(x => document.querySelector(`#dialog [name=${x}]`)?.value ?? null), names);
export const dialogError = page => page.evaluate(() => document.querySelector('#dialog .form-error')?.textContent?.trim() || '');
