// Production smoke test: checks the public parts of a deployed Venue Compass without signing in.
//   node tests/smoke.mjs                       (live GitHub Pages site)
//   BASE_URL=http://localhost:8000/ node tests/smoke.mjs
// Flows that need real GitHub accounts are in tests/SMOKE-TEST.md; their logic is covered with a mocked service in tests/e2e.mjs.
import {launch, runner, expect, click, openImportDialog, submitDialogForm, fieldValues, dialogError, LIVE_URL} from './lib.mjs';

const base = (process.env.BASE_URL || LIVE_URL).replace(/#.*$/, '').replace(/\/?$/, '/');
const onLive = base === LIVE_URL;
console.log(`Smoke test: ${base}`);
const {check, warn, finish} = runner('smoke');
const browser = await launch();

async function freshPage(viewport = {width: 1200, height: 900}) {
  const context = await browser.newContext({viewport});
  const page = await context.newPage();
  page.problems = [];
  page.on("pageerror", e => { if (onLive || !/CORS policy/.test(String(e))) page.problems.push(String(e)); });
  // The auth Worker answers 401 for a signed-out visitor; that is expected, anything else is a problem.
  // Off the live site (a local copy) the auth Worker refuses the foreign origin by design, so CORS errors are expected there.
  const ignorable = onLive ? /401|Failed to load resource/ : /401|Failed to load resource|CORS policy/;
  page.on('console', m => { if (m.type() === 'error' && !ignorable.test(m.text())) page.problems.push(m.text()); });
  await page.goto(base);
  await page.waitForSelector('.venue-list, [data-action=import-overleaf], main', {timeout: 20000});
  return page;
}

try {
  await check('site loads without script errors', async () => {
    const page = await freshPage();
    expect((await page.title()).includes('Venue Compass'), `unexpected title "${await page.title()}"`);
    await page.waitForTimeout(800);
    expect(!page.problems.length, `page errors: ${page.problems.join(' | ')}`);
    await page.context().close();
  });

  await check('catalog data is served and not empty', async () => {
    const page = await freshPage();
    const count = await page.evaluate(async () => (await (await fetch('./venues.json')).json()).length);
    expect(count >= 100, `only ${count} venues`);
    await page.context().close();
    return `${count} venues`;
  });

  await check('Sign in with GitHub opens GitHub', async () => {
    const page = await freshPage();
    await page.waitForSelector('[data-action=github-login]');
    const popup = page.waitForEvent('popup', {timeout: 20000});
    await click(page, '[data-action=github-login]');
    const win = await popup;
    await win.waitForURL(/github\.com/, {timeout: 20000});
    const url = new URL(win.url());
    expect(url.hostname === 'github.com', `went to ${url.hostname}`);
    await page.context().close();
    return 'redirected to github.com, nothing entered';
  });

  await check('import a paper from pasted LaTeX', async () => {
    const page = await freshPage();
    await openImportDialog(page);
    await page.fill('#dialog textarea[name=latex]', '\\title{Smoke Test Paper}\n\\author{Ada Lovelace \\and Alan Turing}\n\\begin{abstract}A short abstract for the smoke test.\\end{abstract}');
    await submitDialogForm(page);
    const [title, authors, description] = await fieldValues(page, ['title', 'authors', 'description']);
    expect(title === 'Smoke Test Paper', `title was "${title}"`);
    expect(/Ada Lovelace/.test(authors) && /Alan Turing/.test(authors), `authors were "${authors}"`);
    expect(/smoke test/.test(description), `abstract was "${description}"`);
    await page.context().close();
  });

  await check('GitHub repository root URL is accepted', async () => {
    const page = await freshPage();
    await openImportDialog(page);
    await page.fill('#dialog input[name=github]', 'https://github.com/mkaouer/venue-compass');
    await submitDialogForm(page);
    // Signed out, so the dialog stops at the sign-in message. Reaching it means the URL itself passed validation.
    const error = await dialogError(page);
    expect(/Sign in with GitHub to read a repository/.test(error), `unexpected message "${error}"`);
    await page.context().close();
  });

  await check('GitHub file links (/blob/...) and malformed branches are rejected', async () => {
    const page = await freshPage();
    for (const link of ['https://github.com/mkaouer/venue-compass/blob/main/main.tex', 'https://github.com/mkaouer/venue-compass/tree/a..b', 'https://github.com/mkaouer/venue-compass/tree/-x']) {
      await openImportDialog(page);
      await page.fill('#dialog input[name=github]', link);
      await submitDialogForm(page);
      const error = await dialogError(page);
      expect(/repository link such as/.test(error), `"${link}" gave "${error}"`);
    }
    await page.context().close();
  });

  const venuePage = await freshPage();
  await venuePage.goto(`${base}#venues`);
  await venuePage.waitForSelector('select[name=kind]');

  await check('Journal + SCImago Q1 filter lists TSE', async () => {
    await venuePage.selectOption('select[name=kind]', 'Journal');
    await venuePage.waitForTimeout(300);
    const options = await venuePage.evaluate(() => [...document.querySelectorAll('select[name=rank] option')].map(o => o.value));
    expect(options.includes('sjr:Q1') && !options.some(v => v.startsWith('core:')), `rank options were ${options.join(',')}`);
    await venuePage.selectOption('select[name=rank]', 'sjr:Q1');
    await venuePage.waitForTimeout(400);
    const names = await venuePage.evaluate(() => [...document.querySelectorAll('.venue-list article h2')].map(e => e.textContent.trim()));
    expect(names.includes('TSE'), `Q1 journals were ${names.join(', ')}`);
  });

  await check('TSE venue website link points to a real https page', async () => {
    const href = await venuePage.evaluate(() => {
      const card = [...document.querySelectorAll('.venue-list article')].find(a => a.querySelector('h2').textContent.trim() === 'TSE');
      return [...card.querySelectorAll('a')].find(a => /^Website$/i.test(a.textContent.trim()))?.href || '';
    });
    expect(/^https:\/\//.test(href), `no https Website link on the TSE card (got "${href}")`);
    try {
      const response = await venuePage.request.get(href, {timeout: 15000, maxRedirects: 5});
      if (response.status() >= 400) warn(`${href} answered ${response.status()} (publisher sites often block bots; open it by hand)`);
    } catch { warn(`${href} could not be fetched from here; open it by hand`); }
    return href;
  });
  await venuePage.context().close();

  await check('mobile layout (375 px): no sideways scroll, nothing clipped', async () => {
    const page = await freshPage({width: 375, height: 812});
    for (const hash of ['dashboard', 'venues', 'papers']) {
      await page.goto(`${base}#${hash}`);
      await page.waitForTimeout(700);
      const {scrollWidth, clientWidth} = await page.evaluate(() => ({scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth}));
      expect(scrollWidth <= clientWidth + 1, `#${hash} scrolls sideways (${scrollWidth} > ${clientWidth})`);
    }
    await page.goto(`${base}#dashboard`);
    await page.waitForTimeout(500);
    const heroArt = await page.evaluate(() => { const e = document.querySelector('.hero-art'); return e ? getComputedStyle(e).display : 'none'; });
    expect(heroArt === 'none', 'decorative hero card still shown on a phone');
    expect(!page.problems.length, `page errors: ${page.problems.join(' | ')}`);
    await page.screenshot({path: 'smoke-mobile.png'});
    await page.context().close();
  });
} finally {
  await browser.close();
}
process.exit(finish());
