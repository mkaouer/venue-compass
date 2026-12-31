// End-to-end checks of the signed-in flows against a local copy of the site and a mock of the auth Worker.
// Real GitHub accounts are not needed, so this runs in CI on every pull request.
//   node tests/e2e.mjs
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {paperEvents, paperRisk, CHECKLIST, deadlineSnapshot, venueSuggestions, inText, buildICS, annotateMoved, checklistReminders} from '../dist/model.mjs';
import {launch, runner, expect, click, openImportDialog, submitDialogForm, fieldValues, WORKER} from './lib.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const types = {'.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.ics': 'text/calendar'};
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  try {
    const file = await readFile(join(dist, path));
    res.writeHead(200, {'Content-Type': types[extname(path)] || 'application/octet-stream'}).end(file);
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

// Mock of the auth Worker: one current account, one cloud copy per account.
const service = {collab: null, activity: {}, user: null, cloud: {}, puts: [], repoFiles: [], logoutCalls: 0, patches: [], texRefs: [], created: [], ownPapers: {}, activityGets: 0};
const accounts = {1: {id: 1, login: 'account-a', name: 'Account A'}, 2: {id: 2, login: 'account-b', name: 'Account B'}};
const signIn = id => { service.user = id ? accounts[id] : null; };
async function mockWorker(page) {
  await page.route(`${WORKER}/**`, route => {
    const req = route.request();
    const path = req.url().slice(WORKER.length).split('?')[0];
    const headers = {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE', 'Access-Control-Allow-Headers': 'Content-Type', 'Content-Type': 'application/json'};
    const reply = (status, body) => route.fulfill({status, headers, body: JSON.stringify(body)});
    if (req.method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    if (path === '/session') return service.user ? reply(200, {authenticated: true, user: service.user}) : reply(401, {authenticated: false});
    if (path === '/logout') { service.logoutCalls++; service.user = null; return reply(200, {ok: true}); }
    if (!service.user) return reply(401, {error: 'Sign in required.'});
    const cloud = service.cloud[service.user.id] ||= {papers: [], deleted: {}, rev: 0};
    if (path === '/sync' && req.method() === 'GET') return reply(200, {...cloud, disabled: Boolean(cloud.disabled)});
    if (path === '/sync' && req.method() === 'DELETE') { service.cloud[service.user.id] = {papers: [], deleted: {}, rev: cloud.rev + 1, disabled: true}; return reply(200, {ok: true}); }
    if (path === '/sync' && req.method() === 'PUT') {
      const body = JSON.parse(req.postData());
      if (cloud.disabled && body.enable !== true) return reply(403, {error: 'Sync was turned off for this account.', disabled: true});
      service.puts.push({user: service.user.id, titles: body.papers.map(p => p.title)});
      service.cloud[service.user.id] = {papers: body.papers, deleted: body.deleted, rev: cloud.rev + 1};
      return reply(200, service.cloud[service.user.id]);
    }
    if (path === '/collaboration') {
      const c = service.collab ||= {workspace: {id: 'w1', name: 'Shared', owner: accounts[1], members: [{...accounts[1], role: 'owner'}, {...accounts[2], role: 'collaborator', status: 'active'}]}, papers: [], invitations: []};
      // Like the service: each paper carries a short summary of its newest activity.
      const withRecent = list => list.map(p => (service.activity[p.id]?.length ? {...p, recent_activity: service.activity[p.id].slice(0, 5)} : p));
      const uid = service.user?.id;
      const groups = [{workspace: c.workspace, papers: withRecent(c.papers)}];
      // Like the real service: everyone also gets a workspace of their own.
      if (uid && c.workspace.owner?.id !== uid) {
        const mine = accounts[uid] || service.user;
        groups.push({workspace: {id: 'owner-' + uid, name: mine.login + ' shared workspace', owner: mine, members: [{...mine, role: 'owner', status: 'active'}]}, papers: withRecent(service.ownPapers[uid] ||= [])});
      }
      return reply(200, {workspaces: groups, invitations: c.invitations});
    }
    if (path === '/shared-papers' && req.method() === 'POST') {
      const {paper, workspace_id} = JSON.parse(req.postData());
      const saved={...paper,created_by:service.user.login,created_by_id:service.user.id,access_model:'paper',pending_collaborators:[]};
      service.created.push(workspace_id);
      if (workspace_id === 'owner-' + service.user.id) (service.ownPapers[service.user.id] ||= []).push(saved);
      else if (!service.collab.workspace.members.some(m => m.id === service.user.id && m.status !== 'pending')) return reply(403, {error: 'Shared workspace not found.'});
      else service.collab.papers.push(saved);
      return reply(201,{paper:saved});
    }
    if (path === '/paper-collaborators' && req.method() === 'POST') {
      const {paper_id,login} = JSON.parse(req.postData());
      const paper=service.collab.papers.find(p=>p.id===paper_id);
      if(!paper)return reply(404,{error:'Shared paper not found.'});
      if(paper.created_by_id!==service.user.id)return reply(403,{error:'Only the shared paper owner can invite collaborators.'});
      const target=Object.values(accounts).find(a=>a.login===login);
      if(!target)return reply(404,{error:'GitHub user not found.'});
      paper.pending_collaborators=[...(paper.pending_collaborators||[]),{...target,invited_at:Date.now()}];
      service.collab.invitations=[{type:'paper',workspace_id:'w1',workspace_name:'Shared',paper_id:paper.id,paper_title:paper.title,owner:service.user,invited_at:Date.now()}];
      return reply(201,{paper,status:'pending'});
    }
    if (path.startsWith('/paper-invitations/') && req.method() === 'PATCH') {
      const {paper_id,action}=JSON.parse(req.postData());
      service.patches.push(action);
      const paper=service.collab.papers.find(p=>p.id===paper_id);
      if(action==='accept'&&paper&&!paper.collaborator_ids.includes(service.user.id)){paper.collaborator_ids.push(service.user.id);paper.collaborators=[...(paper.collaborators||[]),service.user];}
      if(paper)paper.pending_collaborators=(paper.pending_collaborators||[]).filter(x=>x.id!==service.user.id);
      service.collab.invitations=[];
      return reply(200,{ok:true,status:action==='accept'?'active':'declined',paper});
    }
    if (path.startsWith('/paper-collaborators/') && req.method() === 'DELETE') {
      const memberId=Number(path.split('/').pop());
      const paperId=new URL(req.url()).searchParams.get('paper_id');
      const paper=service.collab.papers.find(p=>p.id===paperId);
      if(!paper)return reply(404,{error:'Shared paper not found.'});
      if(paper.created_by_id!==service.user.id)return reply(403,{error:'Only the shared paper owner can remove collaborators.'});
      paper.collaborator_ids=(paper.collaborator_ids||[]).filter(id=>id!==memberId);
      return reply(200,{ok:true,paper});
    }
    if (path.startsWith('/shared-papers/') && path.endsWith('/activity')) {
      const parts = path.split('/');
      const paperId = decodeURIComponent(parts[2] || '');
      if (req.method() === 'POST') {
        const body = JSON.parse(req.postData());
        const item = {id: 'a' + Date.now(), type: 'comment', text: body.text, user: service.user, created_at: Date.now()};
        (service.activity[paperId] ||= []).unshift(item);
        return reply(201, {activity: item});
      }
      service.activityGets++;
      return reply(200, {activity: service.activity[paperId] || []});
    }
    if (path.startsWith('/shared-papers/') && req.method() === 'PUT') { const {paper} = JSON.parse(req.postData()); service.collab.papers = service.collab.papers.map(x => x.id === paper.id ? paper : x); return reply(200, {paper}); }
    if (path.startsWith('/collaborators/') && req.method() === 'PATCH') { const {action} = JSON.parse(req.postData()); service.patches.push(action); service.collab.invitations = []; return reply(200, {ok: true}); }
    if (path === '/github/tex') { const ref = new URL(req.url()).searchParams.get('ref'); service.texRefs.push(ref); return reply(200, service.oldWorker ? {repo: 'o/r', files: service.repoFiles} : {repo: 'o/r', ref: ref || 'main', files: service.repoFiles}); }
    return reply(404, {error: 'not mocked'});
  });
}

const {check, finish} = runner('e2e (mock service)');
const browser = await launch();
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('venue-compass.v1') || '{}'));
async function newPage(hash = 'papers') {
  const context = await browser.newContext({viewport: {width: 1200, height: 900}});
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e.stack || e).split('\n').slice(0, 3).join(' <- ')));
  page.on('dialog', d => d.accept());
  await mockWorker(page);
  await page.goto(`${origin}/#${hash}`);
  await page.waitForSelector(hash.startsWith('shared') ? '#shared-page' : hash === 'calendar' ? '.calendar-grid' : '[data-action=import-overleaf]');
  await page.waitForTimeout(500);
  return page;
}
const assertClean = page => expect(!page.errors.length, `script errors: ${page.errors.join(' | ')}`);
const reload = async page => { await page.reload(); await page.waitForSelector('[data-action=import-overleaf]'); await page.waitForTimeout(700); };
const openSettings = async page => { await click(page, '[data-action=settings]'); await page.waitForTimeout(300); };

try {
  await check('GitHub sign-in is detected and sign-out returns to signed-out', async () => {
    signIn(1);
    const page = await newPage();
    expect(await page.locator('.auth-user').count() === 1, 'signed-in account not shown');
    expect((await page.innerText('.auth-user')).includes('account-a'), 'wrong account name');
    await click(page, '[data-action=github-logout]');
    await page.waitForSelector('[data-action=github-login]', {timeout: 5000});
    expect(service.logoutCalls === 1, 'logout was not sent to the service');
    assertClean(page); await page.context().close();
  });

  await check('private sync: account A signs out, account B signs in, sync turns itself off without uploading', async () => {
    service.cloud = {}; service.puts = [];
    signIn(1);
    const page = await newPage();
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('venue-compass.v1') || '{}');
      s.papers = [{id: 'p1', title: 'Account A private paper', description: '', authors: '', tags: [], status: 'Idea', progress: 0, type: 'Full', notes: '', milestones: [], candidates: [], history: []}];
      localStorage.setItem('venue-compass.v1', JSON.stringify(s));
    });
    await reload(page);
    await openSettings(page);
    await click(page, '[data-action=sync-enable]');
    await page.waitForTimeout(1200);
    let sync = (await stored(page)).sync;
    expect(sync.enabled && sync.userId === 1, `sync state after enabling: ${JSON.stringify(sync)}`);
    expect(service.cloud[1].papers.length === 1, 'A paper was not uploaded to A');
    signIn(null); await reload(page);
    signIn(2); await reload(page);
    await page.waitForTimeout(800);
    sync = (await stored(page)).sync;
    expect(!sync.enabled && !sync.userId, `sync should be off for B, state: ${JSON.stringify(sync)}`);
    expect(!service.puts.some(p => p.user === 2), 'A\'s papers were uploaded to B');
    expect(!service.cloud[2] || service.cloud[2].papers.length === 0, 'B cloud copy is not empty');
    expect((await stored(page)).papers.length === 1, 'local papers were not kept');
    assertClean(page); await page.context().close();
  });

  await check('private sync: turning it off deletes the cloud copy and a second device switches itself off', async () => {
    service.cloud = {}; service.puts = [];
    signIn(1);
    const device1 = await newPage();
    await openSettings(device1);
    await click(device1, '[data-action=sync-enable]');
    await device1.waitForTimeout(1000);
    const device2 = await newPage();
    await openSettings(device2);
    await click(device2, '[data-action=sync-enable]');
    await device2.waitForTimeout(1000);
    expect((await stored(device2)).sync.enabled, 'second device did not turn sync on');
    await openSettings(device1);
    await click(device1, '[data-action=sync-disable]');
    await device1.waitForTimeout(900);
    expect(!(await stored(device1)).sync.enabled, 'first device is still syncing');
    expect(service.cloud[1].disabled && service.cloud[1].papers.length === 0, 'cloud copy was not deleted');
    await device2.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await device2.waitForTimeout(1000);
    expect(!(await stored(device2)).sync.enabled, 'second device is still syncing after the cloud copy was deleted');
    expect(!service.cloud[1].papers.length, 'second device recreated the cloud copy');
    assertClean(device1); assertClean(device2); await device1.context().close(); await device2.context().close();
  });

  await check('GitHub repository root import fills the paper and saves the GitHub link', async () => {
    signIn(1);
    service.repoFiles = [
      {name: 'main.tex', text: '\\title{Repo Paper}\\author{Ann \\and Bob}'},
      {name: 'abstract.tex', text: '\\begin{abstract}From the repo.\\end{abstract}'},
    ];
    const page = await newPage();
    await openImportDialog(page);
    await page.fill('#dialog input[name=github]', 'https://github.com/o/r');
    await submitDialogForm(page);
    const [title, authors, description, github] = await fieldValues(page, ['title', 'authors', 'description', 'github']);
    expect(title === 'Repo Paper' && /Ann/.test(authors) && description === 'From the repo.', `got ${JSON.stringify({title, authors, description})}`);
    expect(github === 'https://github.com/o/r', `GitHub link was "${github}"`);
    assertClean(page); await page.context().close();
  });

  await check('GitHub file links (/blob/...) are rejected even when signed in', async () => {
    signIn(1);
    const page = await newPage();
    await openImportDialog(page);
    await page.fill('#dialog input[name=github]', 'https://github.com/o/r/blob/main/main.tex');
    await submitDialogForm(page);
    const error = await page.evaluate(() => document.querySelector('#dialog .form-error')?.textContent || '');
    expect(/repository link such as/.test(error), `message was "${error}"`);
    assertClean(page); await page.context().close();
  });

  await check('GitHub import can read a chosen branch: from a /tree/ link, a branch with slashes, or the Branch field', async () => {
    signIn(1);
    service.repoFiles = [{name: 'main.tex', text: '\\title{Branch Paper}\\author{Ann}'}];
    const cases = [
      {link: 'https://github.com/o/r/tree/manuscript', branch: '', ref: 'manuscript', saved: 'https://github.com/o/r/tree/manuscript'},
      {link: 'https://github.com/o/r/tree/feature/camera-ready', branch: '', ref: 'feature/camera-ready', saved: 'https://github.com/o/r/tree/feature/camera-ready'},
      {link: 'https://github.com/o/r', branch: 'v1.0', ref: 'v1.0', saved: 'https://github.com/o/r/tree/v1.0'},
      {link: 'https://github.com/o/r/tree/old', branch: 'new', ref: 'new', saved: 'https://github.com/o/r/tree/new'},
      {link: 'https://github.com/o/r', branch: '', ref: null, saved: 'https://github.com/o/r'},
    ];
    for (const c of cases) {
      service.texRefs = [];
      const page = await newPage();
      await openImportDialog(page);
      await page.fill('#dialog input[name=github]', c.link);
      if (c.branch) await page.fill('#dialog input[name=branch]', c.branch);
      await submitDialogForm(page);
      const [title, github] = await fieldValues(page, ['title', 'github']);
      expect(title === 'Branch Paper', `${c.link} + "${c.branch}": title "${title}"`);
      expect(service.texRefs.length === 1 && service.texRefs[0] === c.ref, `${c.link} + "${c.branch}": sent ref ${JSON.stringify(service.texRefs)} instead of ${c.ref}`);
      expect(github === c.saved, `${c.link} + "${c.branch}": saved link "${github}"`);
      assertClean(page); await page.context().close();
    }
  });

  await check('A service that ignores the branch is detected instead of importing the wrong files', async () => {
    signIn(1);
    service.oldWorker = true;
    try {
      const page = await newPage();
      await openImportDialog(page);
      await page.fill('#dialog input[name=github]', 'https://github.com/o/r/tree/manuscript');
      await submitDialogForm(page);
      const error = await page.evaluate(() => document.querySelector('#dialog .form-error')?.textContent || '');
      expect(/not been updated to read branches/.test(error), `message was "${error}"`);
      await page.context().close();
    } finally { service.oldWorker = false; }
  });

  await check('A branch name with a space or ".." is rejected before anything is sent', async () => {
    signIn(1);
    const page = await newPage();
    for (const branch of ['my branch', 'a..b', '-rf']) {
      service.texRefs = [];
      await openImportDialog(page);
      await page.fill('#dialog input[name=github]', 'https://github.com/o/r');
      await page.fill('#dialog input[name=branch]', branch);
      await submitDialogForm(page);
      const error = await page.evaluate(() => document.querySelector('#dialog .form-error')?.textContent || '');
      expect(/repository link such as/.test(error) && !service.texRefs.length, `"${branch}": message "${error}", requests ${service.texRefs.length}`);
    }
    assertClean(page); await page.context().close();
  });

  await check('Shared papers opens as a full page, not a pop-up', async () => {
    signIn(1);
    service.collab = null;
    const page = await newPage('dashboard');
    await page.click('#sidebar a[href="#shared"]');
    await page.waitForSelector('#shared-page .shared-layout');
    const state = await page.evaluate(() => ({hash: location.hash, dialogs: [...document.querySelectorAll('dialog')].filter(d => d.open).length, h1: document.querySelector('#shared-page h1')?.textContent, members: document.querySelectorAll('#shared-page .member-row').length, active: document.querySelector('#sidebar a.active')?.getAttribute('href')}));
    expect(state.hash === '#shared' && state.dialogs === 0, `route/dialog state ${JSON.stringify(state)}`);
    expect(state.h1 === 'Shared papers' && state.members === 2 && state.active === '#shared', `page content ${JSON.stringify(state)}`);
    assertClean(page); await page.context().close();
  });

  await check('New shared paper is a page that saves and returns to the list; Edit and deep links work', async () => {
    signIn(1);
    service.collab = null;
    const page = await newPage('shared');
    await page.waitForSelector('#shared-page .shared-layout');
    await page.click('#shared-page a[href="#shared/new"]');
    await page.waitForSelector('#shared-page form');
    expect(await page.evaluate(() => location.hash) === '#shared/new', 'new-paper route not used');
    await page.fill('#shared-page input[name=title]', 'Full page paper');
    await page.evaluate(() => document.querySelector('#shared-page form').requestSubmit());
    await page.waitForSelector('#shared-page .shared-card');
    expect(await page.evaluate(() => location.hash) === '#shared', 'did not return to the list after saving');
    expect((await page.innerText('#shared-page .shared-card')).includes('Full page paper'), 'saved paper missing from the list');
    await page.click('#shared-page .shared-card a.text-btn');
    await page.waitForSelector('#shared-page form');
    expect((await page.evaluate(() => location.hash)).startsWith('#shared/paper/'), 'edit route not used');
    // A background refresh (window focus) must not wipe unsaved edits.
    await page.fill('#shared-page input[name=title]', 'Edited, unsaved');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(800);
    expect(await page.inputValue('#shared-page input[name=title]') === 'Edited, unsaved', 'unsaved edit was lost on refresh');
    expect(await page.locator('#shared-page .shared-activity').count() === 1, 'comments section missing');
    await page.reload();
    await page.waitForSelector('#shared-page form');
    expect(await page.inputValue('#shared-page input[name=title]') === 'Full page paper', 'deep link did not load the paper');
    assertClean(page); await page.context().close();
  });

  await check('A paper-only collaborator creates and shares papers in their own workspace, not the owner\'s', async () => {
    signIn(2);
    service.created = []; service.ownPapers = {};
    // Account 2 can open one paper of account 1's workspace but is not a member of it.
    service.collab = {
      workspace: {id: 'w1', name: 'Primary', owner: accounts[1], members: [{...accounts[1], role: 'owner', status: 'active'}]},
      papers: [{id: 'only1', title: 'Invited paper', status: 'Writing', progress: 5, candidates: [], collaborator_ids: [2], collaborators: [{...accounts[2]}], pending_collaborators: [], created_by: 'account-a', created_by_id: 1, access_model: 'paper'}],
      invitations: []
    };
    const page = await newPage('shared');
    await page.waitForSelector('#shared-page .shared-layout');
    // Viewing the owner's workspace (as happens after opening the invited paper) must not change where new papers go.
    await page.selectOption('#shared-page .workspace-picker select', 'w1');
    await page.waitForSelector('#shared-page .shared-card');
    expect((await page.innerText('#shared-page')).includes('Invited paper'), 'the invited paper should be listed');
    await page.click('#shared-page a[href="#shared/new"]');
    await page.waitForSelector('#shared-page form');
    await page.fill('#shared-page input[name=title]', 'My own new paper');
    await page.evaluate(() => document.querySelector('#shared-page form').requestSubmit());
    await page.waitForSelector('#shared-page .shared-card');
    expect(service.created.join() === 'owner-2', 'new paper went to ' + service.created);
    expect((await page.innerText('#shared-page')).includes('My own new paper'), 'new paper is not shown after saving');
    // Share a private paper: same rule.
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('venue-compass.v1') || '{}');
      s.papers = [{id: 'priv1', title: 'Private to share', description: '', authors: '', tags: [], status: 'Idea', progress: 0, type: 'Full', notes: '', milestones: [], candidates: [], history: []}];
      localStorage.setItem('venue-compass.v1', JSON.stringify(s));
    });
    await page.click('#shared-page .shared-actions button');
    await page.waitForSelector('#shared-dialog select[name=paper]');
    await page.evaluate(() => document.querySelector('#shared-dialog form').requestSubmit());
    await page.waitForFunction(() => document.body.innerText.includes('Private to share') && !document.querySelector('#shared-dialog[open]'));
    expect(service.created.join() === 'owner-2,owner-2', 'shared copy went to ' + service.created);
    assertClean(page); await page.context().close();
  });

  await check('Deep-linked shared paper keeps its workspace selected', async () => {
    signIn(1);
    service.collab = {
      workspace: {id: 'w1', name: 'Primary', owner: accounts[1], members: [{...accounts[1], role: 'owner'}]},
      papers: [],
      invitations: []
    };
    const page = await newPage('shared');
    await page.waitForSelector('#shared-page .shared-layout');
    await page.route(`${WORKER}/collaboration`, route => {
      route.fulfill({
        status: 200,
        headers: {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Content-Type': 'application/json'},
        body: JSON.stringify({
          workspaces: [
            {workspace: {id:'w1',name:'Primary',owner:accounts[1],members:[{...accounts[1],role:'owner'}]},papers:[]},
            {workspace: {id:'w2',name:'Second',owner:accounts[2],members:[{...accounts[2],role:'owner'},{...accounts[1],role:'collaborator',status:'active'}]},papers:[{id:'p2',title:'Second workspace paper',status:'Writing',progress:20,candidates:[],collaborator_ids:[]}]}
          ],
          invitations: []
        })
      });
    });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(300);
    await page.evaluate(() => { location.hash = '#shared/paper/p2'; });
    await page.waitForSelector('#shared-page input[name=title]');
    await page.click('#shared-page a[href="#shared"]');
    await page.waitForSelector('#shared-page .workspace-picker select');
    const selected = await page.inputValue('#shared-page .workspace-picker select');
    expect(selected === 'w2', 'workspace selection after deep link: ' + selected);
    assertClean(page); await page.context().close();
  });

  await check('Only a shared paper owner can invite collaborators', async () => {
    signIn(1);
    service.collab = {
      workspace: {id:'w1',name:'Shared',owner:accounts[1],members:[{...accounts[1],role:'owner',status:'active'},{...accounts[2],role:'collaborator',status:'active'}]},
      papers: [{id:'owned1',title:'Owner paper',status:'Writing',progress:20,candidates:[],collaborator_ids:[],pending_collaborators:[],created_by:'account-a',created_by_id:1,access_model:'paper'}],
      invitations: []
    };
    const ownerPage = await newPage('shared/paper/owned1');
    await ownerPage.waitForSelector('#shared-page input[name=title]');
    await ownerPage.click('#st-team');
    expect((await ownerPage.innerText('#shared-page')).includes('Invite collaborator'), 'owner invite control missing');
    expect(!(await ownerPage.innerText('#shared-page')).includes('Invite collaborator') || await ownerPage.locator('#shared-page button', {hasText:'Invite collaborator'}).count() === 1, 'unexpected invite controls');
    assertClean(ownerPage); await ownerPage.context().close();

    signIn(2);
    const collaboratorPage = await newPage('shared/paper/owned1');
    await collaboratorPage.waitForSelector('#shared-page input[name=title]');
    await collaboratorPage.click('#st-team');
    expect(await collaboratorPage.locator('#shared-page button', {hasText:'Invite collaborator'}).count() === 0, 'collaborator can see invite control');
    expect(await collaboratorPage.locator('#shared-page button', {hasText:'Delete'}).count() === 0, 'collaborator can see delete control');
    assertClean(collaboratorPage); await collaboratorPage.context().close();

    // A paper-only collaborator is not in the workspace member list: the team comes from the profiles stored on the paper.
    service.collab = {
      workspace: {id:'w1',name:'Shared',owner:accounts[1],members:[{...accounts[1],role:'owner',status:'active'}]},
      papers: [{id:'owned2',title:'Paper-only team',status:'Writing',progress:20,candidates:[],collaborator_ids:[2],collaborators:[{...accounts[2],joined_at:1}],pending_collaborators:[],created_by:'account-a',created_by_id:1,access_model:'paper'}],
      invitations: []
    };
    const teamPage = await newPage('shared/paper/owned2');
    await teamPage.waitForSelector('#shared-page input[name=title]');
    await teamPage.click('#st-team');
    expect((await teamPage.innerText('#shared-page .paper-team')).includes('@' + accounts[2].login), 'paper-only collaborator missing from the team');
    assertClean(teamPage); await teamPage.context().close();
  });

  await check('The service decides paper ownership: a very old paper still shows the owner their controls', async () => {
    signIn(2);
    service.collab = {
      workspace: {id: 'w1', name: 'Shared', owner: accounts[2], members: [{...accounts[2], role: 'owner', status: 'active'}]},
      papers: [
        // No creator recorded at all: only the service knows the workspace owner owns it.
        {id: 'old1', title: 'Very old paper', status: 'Writing', progress: 5, candidates: [], collaborator_ids: [], pending_collaborators: [], viewer_is_owner: true},
        // The service says no, even though the local fields would suggest yes.
        {id: 'old2', title: 'Not mine paper', status: 'Writing', progress: 5, candidates: [], collaborator_ids: [], pending_collaborators: [], created_by: 'account-b', created_by_id: 2, viewer_is_owner: false}
      ],
      invitations: []
    };
    const ownerPage = await newPage('shared/paper/old1');
    await ownerPage.waitForSelector('#shared-page input[name=title]');
    await ownerPage.click('#st-team');
    expect(await ownerPage.locator('#shared-page button', {hasText: 'Invite collaborator'}).count() === 1, 'owner of a very old paper cannot invite');
    expect(await ownerPage.locator('#shared-page button', {hasText: 'Delete'}).count() === 1, 'owner of a very old paper cannot delete');
    assertClean(ownerPage); await ownerPage.context().close();
    const otherPage = await newPage('shared/paper/old2');
    await otherPage.waitForSelector('#shared-page input[name=title]');
    await otherPage.click('#st-team');
    expect(await otherPage.locator('#shared-page button', {hasText: 'Invite collaborator'}).count() === 0, 'a non-owner was shown the invite control');
    expect(await otherPage.locator('#shared-page button', {hasText: 'Delete'}).count() === 0, 'a non-owner was shown Delete');
    assertClean(otherPage); await otherPage.context().close();
  });

  await check('Paper invitation is accepted for that paper', async () => {
    signIn(2);
    service.patches = [];
    service.collab = {
      workspace: {id:'w1',name:'Shared',owner:accounts[1],members:[{...accounts[1],role:'owner',status:'active'},{...accounts[2],role:'collaborator',status:'pending'}]},
      papers: [{id:'invite1',title:'Invited paper',status:'Idea',progress:0,candidates:[],collaborator_ids:[],pending_collaborators:[{...accounts[2],invited_at:5}],created_by:'account-a',created_by_id:1,access_model:'paper'}],
      invitations: [{type:'paper',workspace_id:'w1',workspace_name:'Shared',paper_id:'invite1',paper_title:'Invited paper',owner:accounts[1],invited_at:5}]
    };
    const page = await newPage('shared');
    await page.waitForSelector('#shared-page .invite-row');
    expect((await page.innerText('#shared-page .invite-row')).includes('Invited paper'), 'paper invitation title missing');
    await page.evaluate(() => document.querySelector('#shared-page .invite-row .btn.primary').click());
    await page.waitForFunction(() => !document.querySelector('#shared-page .invite-row'));
    expect(service.patches.join() === 'accept', 'paper invitation PATCH missing');
    expect(service.collab.papers[0].collaborator_ids.includes(2), 'accepted user not added to paper');
    assertClean(page); await page.context().close();
  });

  await check('Accepting an invitation sends PATCH and refreshes the page', async () => {
    signIn(2);
    service.patches = [];
    service.collab = null;
    const page = await newPage('shared');
    await page.waitForSelector('#shared-page .shared-layout');
    service.collab.invitations = [{workspace_id: 'w1', workspace_name: 'Shared', owner: accounts[1]}];
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForSelector('#shared-page .invite-row');
    await page.evaluate(() => document.querySelector('#shared-page .invite-row .btn.primary').click());
    await page.waitForFunction(() => !document.querySelector('#shared-page .invite-row'));
    expect(service.patches.join() === 'accept', `PATCH calls: ${service.patches}`);
    assertClean(page); await page.context().close();
  });

  await check('Shared papers can plan backwards from a candidate venue and keep the milestones', async () => {
    signIn(1);
    service.collab = null;
    const page = await newPage('shared');
    await page.waitForSelector('#shared-page .shared-layout');
    await page.click('#shared-page a[href="#shared/new"]');
    await page.waitForSelector('#shared-page form');
    await page.fill('#shared-page input[name=title]', 'Planned shared paper');
    const picked = await page.evaluate(() => {
      const sel = document.querySelector('#shared-page select[name=candidates]');
      for (const o of sel.options) {
        for (const x of sel.options) x.selected = x === o;
        sel.dispatchEvent(new Event('change', {bubbles: true}));
        if ([...document.querySelectorAll('#shared-page .shared-milestones button')].some(b => b.textContent.startsWith('Plan backwards'))) return o.textContent;
      }
      return '';
    });
    expect(picked, 'no candidate venue offered a backward plan');
    await page.evaluate(() => [...document.querySelectorAll('#shared-page .shared-milestones button')].find(b => b.textContent.startsWith('Plan backwards')).click());
    const count = await page.locator('#shared-page .shared-milestones .milestone-item').count();
    expect(count >= 3, `only ${count} milestones were added`);
    expect(!(await page.locator('#shared-page .shared-milestones button', {hasText: 'Plan backwards'}).count()), 'plan button should disappear once the steps exist');
    await page.evaluate(() => document.querySelector('#shared-page .shared-milestones .milestone-item input').click());
    await page.evaluate(() => document.querySelector('#shared-page form').requestSubmit());
    await page.waitForSelector('#shared-page .shared-card');
    const card = await page.innerText('#shared-page .shared-card');
    expect(/Target:/.test(card) && new RegExp(`${count - 1} of ${count} milestones open`).test(card), `card text: ${card}`);
    expect(service.collab.papers[0].milestones.length === count, 'milestones not saved');
    assertClean(page); await page.context().close();
  });

  await check('Dashboard shows collaboration follow-up and clears paper activity when opened', async () => {
    signIn(2);
    service.activity = {};
    service.collab = {
      workspace: {id: 'w1', name: 'Shared', owner: accounts[1], members: [{...accounts[1], role: 'owner'}, {...accounts[2], role: 'collaborator', status: 'active'}]},
      papers: [{id:'follow1',title:'Follow-up paper',status:'Writing',progress:35,candidates:[],collaborator_ids:[2],created_by_id:1}],
      invitations: [{workspace_id:'w9',workspace_name:'Other lab',owner:accounts[1],invited_at:10}]
    };
    service.activity.follow1 = [{id:'act1',type:'comment',text:'Please review the latest draft.',user:accounts[1],created_at:20}];
    service.activityGets = 0;
    const page = await newPage('dashboard');
    await page.waitForSelector('.collaboration-followup');
    await page.waitForSelector('.collab-paper-row');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(600);
    expect(service.activityGets === 0, 'refreshing collaboration data fetched the activity stream of ' + service.activityGets + ' paper(s)');
    const stats = await page.locator('.collab-stat strong').allTextContents();
    expect(stats.join(',') === '1,1,1', 'collaboration stats: ' + stats.join(','));
    expect(await page.innerText('#sidebar a[href="#shared"] .nav-count') === '1', 'pending invitation nav count missing');
    const row = await page.innerText('.collab-paper-row');
    expect(row.includes('Follow-up paper') && row.includes('1 new'), 'assigned paper row: ' + row);
    await page.click('.collab-paper-row');
    await page.waitForSelector('#shared-page input[name=title]');
    await page.click('#shared-page a[href="#shared"]');
    await page.waitForSelector('#shared-page .shared-layout');
    await page.evaluate(() => { location.hash = '#dashboard'; });
    await page.waitForSelector('.collaboration-followup');
    const after = await page.locator('.collab-stat strong').allTextContents();
    expect(after[0] === '0', 'paper activity was not marked read: ' + after.join(','));
    assertClean(page); await page.context().close();
  });

  await check('The bell counts invitations and paper assignments, then marks them read', async () => {
    signIn(2);
    service.collab = null;
    const page = await newPage('shared');
    // Waiting for the layout means /collaboration has been answered, which is what creates service.collab.
    await page.waitForSelector('#shared-page .shared-layout');
    expect(await page.locator('.notice-count').count() === 0, 'badge shown with nothing new');
    service.collab.invitations = [{workspace_id: 'w9', workspace_name: 'Other lab', owner: accounts[1], invited_at: 5}];
    service.collab.papers = [
      {id: 'n1', title: 'Assigned paper', collaborator_ids: [2], created_by_id: 1},
      {id: 'n2', title: 'My own paper', collaborator_ids: [2], created_by_id: 2},
      {id: 'n3', title: 'Someone else', collaborator_ids: [1], created_by_id: 1},
      {id: 'n4', title: 'My legacy paper', collaborator_ids: [2], created_by: 'account-b'},
    ];
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForSelector('.notice-count');
    expect(await page.innerText('.notice-count') === '2', 'unread count: ' + await page.innerText('.notice-count'));
    await click(page, '.notice-bell');
    await page.waitForSelector('#dialog .notice-row');
    const text = await page.innerText('#dialog .notice-list');
    expect(text.includes('Assigned paper') && text.includes('Other lab') && !text.includes('My own paper') &&  !text.includes('Someone else') && !text.includes('My legacy paper'), 'wrong entries: ' + text);
    expect(await page.locator('.notice-count').count() === 0, 'badge not cleared');
    await click(page, '[data-action=notice][data-id="paper:w1:n1"]');
    await page.waitForSelector('#shared-page input[name=title]');
    expect(await page.inputValue('#shared-page input[name=title]') === 'Assigned paper', 'wrong paper opened');
    await page.reload();
    await page.waitForSelector('.notice-bell');
    await page.waitForTimeout(700);
    expect(await page.locator('.notice-count').count() === 0, 'read state lost on reload');
    assertClean(page); await page.context().close();
  });

  await check('Shared paper form is split into tabs, saves every tab at once, and never hides an invalid field', async () => {
    signIn(1);
    service.collab = null;
    const page = await newPage('shared');
    await page.waitForSelector('#shared-page .shared-layout');
    await page.click('#shared-page a[href="#shared/new"]');
    await page.waitForSelector('#shared-page .shared-tabs');
    const tabNames = () => page.evaluate(() => [...document.querySelectorAll('#shared-page [role=tab]')].map(t => t.textContent));
    const visiblePanels = () => page.evaluate(() => [...document.querySelectorAll('#shared-page [role=tabpanel]')].filter(p => !p.hidden).map(p => p.id));
    expect((await tabNames()).join() === 'Details,Team,Venues,Milestones', `new-paper tabs: ${await tabNames()}`);
    expect((await visiblePanels()).join() === 'sp-details', `visible panels: ${await visiblePanels()}`);
    // Saving with an empty title from another tab jumps back to the field that needs attention.
    await page.click('#st-milestones');
    expect((await visiblePanels()).join() === 'sp-milestones', 'Milestones tab did not open');
    await page.evaluate(() => document.querySelector('#shared-page form').requestSubmit());
    await page.waitForTimeout(300);
    expect((await visiblePanels()).join() === 'sp-details', `invalid title left on ${await visiblePanels()}`);
    // Keyboard: arrows move between tabs.
    await page.focus('#st-details');
    await page.keyboard.press('ArrowRight');
    expect(await page.evaluate(() => document.activeElement.id) === 'st-team', 'ArrowRight did not move to Team');
    await page.keyboard.press('End');
    expect(await page.evaluate(() => document.activeElement.id) === 'st-milestones', 'End did not move to the last tab');
    // Fields on different tabs are all saved together.
    await page.click('#st-details');
    await page.fill('#shared-page input[name=title]', 'Tabbed paper');
    await page.click('#st-milestones');
    await page.fill('#shared-page .shared-milestone-add input[type=text]', 'Write related work');
    await page.evaluate(() => [...document.querySelectorAll('#shared-page .shared-milestone-add button')][0].click());
    expect(/Milestones \(1\)/.test((await tabNames())[3]), `count badge: ${(await tabNames())[3]}`);
    await page.click('#st-venues');
    await page.evaluate(() => { const s = document.querySelector('#shared-page select[name=candidates]'); s.options[0].selected = true; s.dispatchEvent(new Event('change', {bubbles: true})); });
    expect(/Venues \(1\)/.test((await tabNames())[2]), `venue badge: ${(await tabNames())[2]}`);
    await page.evaluate(() => document.querySelector('#shared-page form').requestSubmit());
    await page.waitForSelector('#shared-page .shared-card');
    const saved = service.collab.papers[0];
    expect(saved.title === 'Tabbed paper' && saved.milestones.length === 1 && saved.candidates.length === 1 && saved.milestones[0].id, `saved ${JSON.stringify({t: saved.title, m: saved.milestones.length, c: saved.candidates.length, id: saved.milestones[0].id})}`);
    // Existing paper: Activity tab, and the Save row is hidden there.
    await page.click('#shared-page .shared-card a.text-btn');
    await page.waitForSelector('#shared-page .shared-tabs');
    expect((await tabNames()).join().endsWith('Activity'), `existing-paper tabs: ${await tabNames()}`);
    await page.click('#st-activity');
    expect((await visiblePanels()).join() === 'sp-activity', 'Activity tab did not open');
    expect(await page.evaluate(() => document.querySelector('#shared-page form > .button-row').hidden), 'Save row should be hidden on Activity');
    assertClean(page); await page.context().close();
  });

  await check('Calendar and iCal export include shared papers\' targets and milestones, and can leave them out', async () => {
    signIn(1);
    service.collab = null;
    const page = await newPage('calendar');
    const venueId = await page.evaluate(async () => {
      const model = await import('./model.mjs');
      const venues = await (await fetch('./venues.json')).json();
      return venues.find(v => model.targets(v, Date.now()).length)?.id;
    });
    expect(venueId, 'no venue with an open deadline');
    const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    service.collab.papers.push({id: 'sp1', title: 'Calendar paper', status: 'Writing', progress: 10, created_by: 'account-a', candidates: [{venue: venueId, round: '', abstractDone: false}], history: [], milestones: [{title: 'Write intro', date: today, done: false}, {title: 'Old finished step', date: today, done: true}]});
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForSelector('.calendar-event.shared-milestone');
    const chips = await page.evaluate(() => [...document.querySelectorAll('.calendar-event.shared-milestone')].map(b => b.textContent));
    expect(chips.some(t => /Write intro/.test(t) && /Calendar paper/.test(t)), `chips: ${chips}`);
    expect(await page.locator('.calendar-event.shared-milestone.done').count() === 1, 'finished milestone should be struck through, not hidden');
    expect(await page.locator('.calendar-legend .shared-milestone').count() === 1, 'legend entry missing');
    // The toggle hides them and shows them again.
    await page.evaluate(() => document.querySelector('#filters input[name=shared]').click());
    await page.waitForTimeout(300);
    expect(await page.locator('.calendar-event.shared-milestone').count() === 0, 'toggle did not hide shared entries');
    await page.evaluate(() => document.querySelector('#filters input[name=shared]').click());
    await page.waitForSelector('.calendar-event.shared-milestone');
    // Export: shared entries are included by default, finished milestones are not.
    const exportFile = async (keepShared) => {
      await click(page, '[data-action=export-ics]');
      await page.waitForSelector('#dialog input[name=include-shared]');
      if (!keepShared) await page.evaluate(() => document.querySelector('#dialog input[name=include-shared]').click());
      const [download] = await Promise.all([page.waitForEvent('download'), click(page, '[data-action=ics-all]')]);
      const text = await readFile(await download.path(), 'utf8');
      await page.evaluate(() => document.querySelector('#dialog').close());
      return text;
    };
    const withShared = await exportFile(true);
    expect(/SUMMARY:Milestone: Write intro/.test(withShared) && /SUMMARY:Target for Calendar paper/.test(withShared), 'shared entries missing from the export');
    expect(!/Old finished step/.test(withShared), 'a finished milestone was exported');
    const without = await exportFile(false);
    expect(!/Calendar paper/.test(without) && /BEGIN:VEVENT/.test(without), 'unchecking should leave shared entries out and keep the venues');
    const stableUid = await page.evaluate(async today => {
      const model = await import('./model.mjs');
      const tomorrow = new Date(today + 'T00:00:00');
      tomorrow.setDate(tomorrow.getDate() + 1);
      const next = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth()+1).padStart(2,'0')}-${String(tomorrow.getDate()).padStart(2,'0')}`;
      const base = {id:'uid-paper',title:'UID paper',status:'Writing',candidates:[],history:[]};
      const first = {...base,milestones:[{id:'m-first',title:'First',date:today,done:false},{id:'m-stable',title:'Stable',date:today,done:false}]};
      const changed = {...base,milestones:[{id:'m-stable',title:'Stable',date:next,done:false}]};
      const uidFor = paper => model.buildICS(model.paperEvents([paper],[],Date.now())).split('\r\n').find(x=>x.startsWith('UID:')&&x.includes('m-stable'));
      return {before:uidFor(first),after:uidFor(changed),legacy:model.milestoneId('uid-paper',{title:'Old'},1)};
    }, today);
    expect(stableUid.before && stableUid.before === stableUid.after, `milestone UID changed: ${JSON.stringify(stableUid)}`);
    expect(stableUid.legacy === 'legacy-uid-paper-1', `legacy fallback: ${stableUid.legacy}`);
    assertClean(page); await page.context().close();
  });

  await check('Late and soon-due milestones show on the dashboard and in the bell; finished work stays quiet', async () => {
    signIn(1);
    service.collab = null;
    const page = await newPage();
    await page.evaluate(() => {
      location.hash = '#dashboard';
      const key = d => { const x = new Date(Date.now() + d * 86400000); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
      const base = {description: '', authors: '', tags: [], type: 'Full', notes: '', progress: 10, candidates: [], history: []};
      const s = JSON.parse(localStorage.getItem('venue-compass.v1') || '{}');
      s.papers = [
        {...base, id: 'r1', title: 'Reminder paper', status: 'Writing', milestones: [
          {title: 'Late step', date: key(-2), done: false}, {title: 'Tomorrow step', date: key(1), done: false},
          {title: 'Far step', date: key(20), done: false}, {title: 'Finished step', date: key(-5), done: true}, {title: 'Undated step', date: '', done: false}]},
        {...base, id: 'r2', title: 'Accepted paper', status: 'Accepted', milestones: [{title: 'Ignored late step', date: key(-9), done: false}]}
      ];
      localStorage.setItem('venue-compass.v1', JSON.stringify(s));
    });
    await page.reload();
    await page.waitForSelector('.milestone-reminders');
    const rows = await page.evaluate(() => [...document.querySelectorAll('.milestone-reminders .milestone-row')].map(r => r.textContent));
    expect(rows.length === 2, `expected 2 reminders, got ${rows.length}: ${rows}`);
    expect(/Late step/.test(rows[0]) && /2 days overdue/.test(rows[0]), `first row: ${rows[0]}`);
    expect(/Tomorrow step/.test(rows[1]) && /Due tomorrow/.test(rows[1]), `second row: ${rows[1]}`);
    expect(!rows.join().match(/Far step|Finished step|Undated|Ignored/), 'a milestone that should stay quiet is listed');
    expect(/2 count|\b2\b/.test(await page.innerText('.notice-count')), 'bell should count both reminders');
    await click(page, '[data-action=notifications]');
    const list = await page.innerText('#dialog .notice-list');
    expect(/Late step/.test(list) && /Tomorrow step/.test(list), 'bell list is missing the reminders');
    await page.evaluate(() => document.querySelector('#dialog .notice-row').click());
    await page.waitForSelector('#dialog');
    expect((await page.innerText('#dialog')).includes('Reminder paper'), 'a reminder should open its paper');
    assertClean(page); await page.context().close();
  });

  await check('Submission checklist: hints from the target venue, ticks persist, progress shows next to the countdown', async () => {
    signIn(1);
    service.collab = null;
    // A catalog venue with a page limit and a round that has not closed yet (the catalog changes, so pick it at run time).
    const catalog = JSON.parse(await readFile(join(dist, 'venues.json'), 'utf8'));
    const today = new Date().toISOString().slice(0, 10);
    const venue = catalog.find(v => v.pages && v.rounds.some(r => Object.values(r.dates).some(d => d?.date > today)));
    expect(venue, 'no catalog venue with a page limit and an open round');
    const page = await newPage();
    await page.evaluate(({id, pages}) => {
      location.hash = '#dashboard';
      const s = JSON.parse(localStorage.getItem('venue-compass.v1') || '{}');
      s.papers = [{id: 'cl1', title: 'Checklist paper', description: '', authors: '', tags: [], type: 'Full', status: 'Writing', notes: '', progress: 40, pages: pages + 2, github: '',
        data: '', milestones: [], candidates: [{venue: id, round: '', abstractDone: false}], history: []}];
      localStorage.setItem('venue-compass.v1', JSON.stringify(s));
    }, {id: venue.id, pages: venue.pages});
    await page.reload();
    await page.waitForSelector('.plan-row');
    expect((await page.innerText('.plan-row')).includes('Checklist 0/5'), 'dashboard row should show Checklist 0/5: ' + await page.innerText('.plan-row'));
    await page.click('.plan-row');
    await page.waitForSelector('.submission-checklist');
    const text = await page.innerText('.submission-checklist');
    expect(text.includes(`${venue.pages + 2} of ${venue.pages} main-text pages`), 'page-limit hint missing: ' + text);
    expect(await page.locator('.submission-checklist .checklist-item.warn').count() === 1, 'an over-limit paper should be flagged');
    expect(text.includes('No GitHub or data link on this paper yet'), 'artifact hint missing');
    expect(await page.locator('.submission-checklist input:checked').count() === 0, 'nothing should start ticked');
    await page.check('.submission-checklist [data-checklist-item=pages]');
    await page.waitForSelector('.submission-checklist input:checked');
    await page.check('.submission-checklist [data-checklist-item=ethics]');
    await page.waitForFunction(() => document.querySelectorAll('.submission-checklist input:checked').length === 2);
    expect((await page.innerText('.submission-checklist .checklist-head')).includes('2/5'), 'progress badge should read 2/5');
    await page.reload();
    await page.waitForSelector('.plan-row');
    expect((await page.innerText('.plan-row')).includes('Checklist 2/5'), 'ticks were lost on reload');
    // A finished paper no longer shows the checklist
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('venue-compass.v1'));
      s.papers[0].status = 'Accepted';
      localStorage.setItem('venue-compass.v1', JSON.stringify(s));
    });
    await page.reload();
    await page.click('[data-action=paper]');
    await page.waitForSelector('#dialog');
    expect(await page.locator('.submission-checklist').count() === 0, 'an accepted paper should not show the checklist');
    assertClean(page); await page.context().close();
  });

  await check('Shared paper form saves the submission checklist with the paper', async () => {
    signIn(1);
    service.collab = {
      workspace: {id: 'w1', name: 'Shared', owner: accounts[1], members: [{...accounts[1], role: 'owner', status: 'active'}]},
      papers: [{id: 'clshared', title: 'Shared checklist paper', status: 'Writing', progress: 10, candidates: [], collaborator_ids: [], pending_collaborators: [], created_by: 'account-a', created_by_id: 1, access_model: 'paper', checklist: {anon: true}}],
      invitations: []
    };
    const page = await newPage('shared/paper/clshared');
    await page.waitForSelector('#shared-page input[name=title]');
    await page.click('#st-venues');
    expect(await page.locator('#shared-page .shared-checklist input:checked').count() === 1, 'saved tick should show');
    await page.locator('#shared-page .shared-checklist .checklist-item').nth(4).locator('input').check();
    await page.evaluate(() => document.querySelector('#shared-page form').requestSubmit());
    await page.waitForFunction(() => true);
    await page.waitForTimeout(400);
    const saved = service.collab.papers[0].checklist;
    expect(saved && saved.anon === true && saved.ethics === true && saved.pages === false, 'saved checklist: ' + JSON.stringify(saved));
    assertClean(page); await page.context().close();
  });

  await check('Risk badge: open checklist items matter within 7 days, but never outrank real risks', async () => {
    const day = 86400000, at = Date.now();
    const event = days => ({ts: at + days * day, item: {time: '23:59:59'}});
    const paper = (extra = {}) => ({status: 'Ready to submit', progress: 100, milestones: [], ...extra});
    const full = Object.fromEntries(CHECKLIST.map(i => [i.id, true]));
    expect(paperRisk(paper(), event(30), at) === 'On track', 'a distant deadline stays On track');
    expect(paperRisk(paper(), event(6), at) === 'Checklist open', 'open items within 7 days: ' + paperRisk(paper(), event(6), at));
    expect(paperRisk(paper({checklist: {...full, ethics: false}}), event(3), at) === 'Checklist open', 'one open item is enough');
    expect(paperRisk(paper({checklist: full}), event(3), at) === 'On track', 'a complete checklist stays On track');
    expect(paperRisk(paper(), event(8), at) === 'On track', 'eight days out is still early');
    expect(paperRisk(paper({status: 'Writing', progress: 40}), event(5), at) === 'At risk', 'At risk outranks the checklist');
    expect(paperRisk(paper({milestones: [{title: 'x', date: '2000-01-01', done: false}]}), event(5), at) === 'Milestone overdue', 'an overdue milestone outranks the checklist');
    expect(paperRisk(paper(), null, at) === '', 'no target, no risk');
  });

  await check('A moved catalog deadline is flagged for papers that target the venue, in the bell, and can be dismissed', async () => {
    signIn(1);
    service.collab = null;
    const catalog = JSON.parse(await readFile(join(dist, 'venues.json'), 'utf8'));
    const today = new Date().toISOString().slice(0, 10);
    const venue = catalog.find(v => v.rounds.some(r => r.dates.paper?.date > today));
    expect(venue, 'no catalog venue with an open paper deadline');
    const roundIndex = venue.rounds.findIndex(r => r.dates.paper?.date > today);
    const round = venue.rounds[roundIndex];
    // What this browser saw last time: the same catalog, with that deadline a week earlier.
    const before = deadlineSnapshot(catalog);
    const key = `${venue.id}|${round.id ?? roundIndex}|paper`;
    const moved = new Date(round.dates.paper.date + 'T00:00:00Z'); moved.setUTCDate(moved.getUTCDate() - 7);
    before[key] = {...before[key], date: moved.toISOString().slice(0, 10)};
    const paperBase = {description: '', authors: '', tags: [], type: 'Full', notes: '', progress: 10, pages: null, github: '', data: '', milestones: [], history: []};
    const seedPage = async (page, withSnapshot) => page.evaluate(({id, before, withSnapshot, paperBase}) => {
      localStorage.removeItem('venue-compass.deadline-watch.v1');
      if (withSnapshot) localStorage.setItem('venue-compass.deadline-watch.v1', JSON.stringify({snapshot: before, changes: [], dismissed: []}));
      const s = JSON.parse(localStorage.getItem('venue-compass.v1') || '{}');
      s.papers = [
        {...paperBase, id: 'dc1', title: 'Targets the moved venue', status: 'Writing', candidates: [{venue: id, round: '', abstractDone: false}]},
        {...paperBase, id: 'dc2', title: 'Targets nothing relevant', status: 'Writing', candidates: []}
      ];
      s.overrides = {};
      localStorage.setItem('venue-compass.v1', JSON.stringify(s));
      location.hash = '#dashboard';
    }, {id: venue.id, before, withSnapshot, paperBase});

    // First visit: no earlier snapshot, so nothing is flagged, and a baseline is stored for next time.
    const page = await newPage();
    await seedPage(page, false);
    await page.reload();
    await page.waitForSelector('.plan-row');
    expect(await page.locator('.deadline-changes').count() === 0, 'a first visit must not raise alerts');
    expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('venue-compass.deadline-watch.v1')).snapshot).length > 10), 'baseline snapshot was not stored');

    // Later visit: the deadline moved.
    await seedPage(page, true);
    await page.reload();
    await page.waitForSelector('.deadline-changes');
    const panel = await page.innerText('.deadline-changes');
    expect(/7 days later/.test(panel) && panel.includes('Targets the moved venue') && !panel.includes('Targets nothing relevant'), 'panel text: ' + panel);
    const rows = await page.evaluate(() => [...document.querySelectorAll('.plan-row')].map(r => r.textContent));
    expect(rows.filter(r => r.includes('Deadline changed')).length === 1 && rows.find(r => r.includes('Targets the moved venue'))?.includes('Deadline changed'), 'only the targeting paper should carry the badge');
    expect(/\b1\b/.test(await page.innerText('.notice-count')), 'the bell should count the alert');
    await click(page, '[data-action=notifications]');
    expect((await page.innerText('#dialog .notice-list')).includes('deadline changed'), 'bell list is missing the alert');
    await page.keyboard.press('Escape');
    await page.click('.deadline-changes [data-action=paper]');
    await page.waitForSelector('.deadline-banner');
    await page.click('.deadline-banner [data-action=dismiss-deadline]');
    await page.waitForSelector('#dialog:not(.deadline-banner)');
    expect(await page.locator('.deadline-banner').count() === 0, 'banner should go after dismissing');
    await page.keyboard.press('Escape');
    expect(await page.locator('.deadline-changes').count() === 0, 'panel should go after dismissing');
    await page.reload();
    await page.waitForSelector('.plan-row');
    expect(await page.locator('.deadline-changes').count() === 0, 'a dismissed alert came back after reload');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('venue-compass.deadline-watch.v1')).dismissed.length === 1), 'dismissal was not stored');

    // A locally edited venue is the user's own data: catalog moves do not alert.
    await seedPage(page, true);
    await page.evaluate(({id}) => {
      const s = JSON.parse(localStorage.getItem('venue-compass.v1'));
      s.overrides = {[id]: {id, name: 'Mine', full: 'Mine', track: 'Main', kind: 'Conference', rank: 'A', tags: [], types: ['Full'], rounds: []}};
      localStorage.setItem('venue-compass.v1', JSON.stringify(s));
    }, {id: venue.id});
    await page.reload();
    await page.waitForSelector('.plan-row');
    expect(await page.locator('.deadline-changes').count() === 0, 'a locally edited venue must not alert');
    assertClean(page); await page.context().close();
  });

  await check('Venue suggestions: the digest picks fitting venues with soon deadlines, and can add or dismiss them', async () => {
    // Pure rules first.
    const at = Date.now(), day = 86400000;
    const fake = (id, tags, days, extra = {}) => ({id, name: id.toUpperCase(), tags, types: ['Full'], rank: 'A', rounds: [{id: '0', label: 'Round 1', required: false, dates: {paper: {date: new Date(at + days * day).toISOString().slice(0, 10), time: '23:59:59', zone: 'AoE'}}}], ...extra});
    const paper = (extra = {}) => ({id: 'p', title: 'P', status: 'Writing', type: 'Full', progress: 20, tags: ['testing'], candidates: [], history: [], milestones: [], pages: null, ...extra});
    const venues = [fake('near', ['testing'], 5), fake('mid', ['testing'], 21), fake('far', ['testing'], 120), fake('offtopic', ['other'], 10), fake('small', ['testing'], 15, {pages: 6}), fake('third', ['Testing'], 30)];
    const ids = list => list.map(x => x.venue.id).join();
    const got = venueSuggestions([paper()], venues, at);
    expect(ids(got) === 'near,small', 'soonest two within two months, capped at 2 per paper: ' + ids(got));
    expect(got[0].tight === true && got[1].tight === false, 'a 5-day deadline for a 20% paper is tight, 15 days is not');
    expect(ids(venueSuggestions([paper({pages: 9})], venues, at)) === 'near,mid', 'a page estimate over the limit excludes that venue');
    expect(ids(venueSuggestions([paper()], venues, at, {dismissed: ['p|near']})) === 'small,mid', 'dismissed suggestions are skipped and the next one steps in');
    expect(ids(venueSuggestions([paper({candidates: [{venue: 'near', round: '', abstractDone: false}]})], venues, at)) === 'small,mid', 'existing candidates are not suggested');
    expect(venueSuggestions([paper({status: 'Under review'})], venues, at).length === 0, 'papers already out for review get none');
    expect(venueSuggestions([paper({tags: []})], venues, at).length === 0, 'no shared topic, no suggestion');
    expect([inText(0.4), inText(1.5), inText(5), inText(21), inText(90)].join('|') === 'today|tomorrow|in 5 days|in 3 weeks|in 3 months', 'wording');

    signIn(1);
    service.collab = null;
    const page = await newPage();
    const venue = (id, name, days) => {
      const v = fake(id, ['zzz-topic'], days, {full: name, track: 'Main', kind: 'Conference', rank: 'A', location: '', event: '', colocation: '', notes: '', cfp: '', website: '', submission: ''});
      v.name = name; return v;
    };
    const seedPage = async () => page.evaluate(({near, far, paperBase}) => {
      localStorage.removeItem('venue-compass.suggestions-dismissed.v1');
      const s = JSON.parse(localStorage.getItem('venue-compass.v1') || '{}');
      s.overrides = {[near.id]: near, [far.id]: far};
      s.papers = [
        {...paperBase, id: 'sg1', title: 'Fits the topic', tags: ['zzz-topic'], status: 'Writing', progress: 30},
        {...paperBase, id: 'sg2', title: 'Unrelated paper', tags: ['elsewhere'], status: 'Writing', progress: 30}
      ];
      localStorage.setItem('venue-compass.v1', JSON.stringify(s));
      location.hash = '#dashboard';
    }, {near: venue('sgnear', 'NEARCONF', 21), far: venue('sgfar', 'FARCONF', 150), paperBase: {description: '', authors: '', type: 'Full', notes: '', pages: null, github: '', data: '', milestones: [], candidates: [], history: []}});
    await seedPage();
    await page.reload();
    await page.waitForSelector('.venue-suggestions');
    const text = await page.innerText('.venue-suggestions');
    expect(text.includes('NEARCONF') && /in 3 weeks/.test(text) && text.includes('Fits the topic'), 'suggestion text: ' + text);
    expect(!text.includes('FARCONF') && !text.includes('Unrelated paper'), 'far venue or unrelated paper leaked in: ' + text);
    await page.click('.venue-suggestions [data-action=add-backup]');
    await page.waitForSelector('.venue-suggestions', {state: 'detached'});
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('venue-compass.v1')).papers.find(p => p.id === 'sg1').candidates.some(c => c.venue === 'sgnear')), 'the venue should now be a backup of the paper');
    await seedPage();
    await page.reload();
    await page.waitForSelector('.venue-suggestions');
    await page.click('.venue-suggestions [data-action=dismiss-suggestion]');
    await page.waitForSelector('.venue-suggestions', {state: 'detached'});
    await page.reload();
    await page.waitForSelector('.plan-row');
    expect(await page.locator('.venue-suggestions').count() === 0, 'a dismissed suggestion came back');
    assertClean(page); await page.context().close();
  });

  await check('Calendar alerts: moved deadlines are marked in the export, checklist reminders only when asked for', async () => {
    // Pure: marker, sequence, description, and the reminder dates.
    const at = Date.parse('2027-03-01T12:00:00Z'), day = 86400000;
    const venue = {id: 'cv', name: 'CV', track: 'Main', tags: [], types: ['Full'], rounds: [{id: '0', label: 'Round 1', required: false, dates: {paper: {date: '2027-03-21', time: '23:59:59', zone: 'AoE'}}}]};
    const event = {venue, round: venue.rounds[0], roundIndex: 0, kind: 'paper', item: venue.rounds[0].dates.paper, ts: Date.parse('2027-03-22T11:59:59Z'), key: '2027-03-21'};
    const change = {id: 'c1', venue: 'cv', round: '0', field: 'paper', kind: 'moved', from: {date: '2027-03-14', time: '23:59:59', zone: 'AoE'}, to: {date: '2027-03-21', time: '23:59:59', zone: 'AoE'}, days: 7, detected: at - day};
    const marked = annotateMoved([event, {...event, kind: 'abstract'}], [change]);
    expect(marked[0].change && marked[0].change.sequence === 1 && !marked[1].change, 'only the matching entry is marked');
    const moved = buildICS(marked, at).replace(/\r\n /g, '');
    expect(/SUMMARY:\[Moved\] CV/.test(moved) && /SEQUENCE:1/.test(moved) && /LAST-MODIFIED:/.test(moved) && /moved from 2027-03-14 23:59 AoE to 2027-03-21 23:59 AoE \(7 days later\)/.test(moved), 'moved entry: ' + moved);
    expect(!/\[Moved\]/.test(buildICS([marked[1]], at)), 'an unmarked entry stays plain');
    const twice = annotateMoved([event], [change, {...change, id: 'c2', detected: at}]);
    expect(twice[0].change.sequence === 2, 'a second change raises SEQUENCE');
    const papers = [
      {id: 'k1', title: 'Open items', status: 'Writing', type: 'Full', progress: 10, tags: [], candidates: [{venue: 'cv', round: '', abstractDone: false}], history: [], milestones: [], checklist: {pages: true}},
      {id: 'k2', title: 'All done', status: 'Writing', type: 'Full', progress: 10, tags: [], candidates: [{venue: 'cv', round: '', abstractDone: false}], history: [], milestones: [], checklist: {pages: true, anon: true, abstract: true, artifact: true, ethics: true}},
      {id: 'k3', title: 'Accepted one', status: 'Accepted', type: 'Full', progress: 100, tags: [], candidates: [{venue: 'cv', round: '', abstractDone: false}], history: [], milestones: []}
    ];
    const rem = checklistReminders(papers, [venue], at);
    expect(rem.length === 2 && rem.every(r => r.paper.id === 'k1'), 'reminders only for the paper with open items: ' + rem.map(r => r.paper.id));
    expect(rem[0].key === '2027-03-19' && rem[1].key === '2027-03-21' && rem[0].open.length === 4, 'dates and open items: ' + JSON.stringify(rem.map(r => [r.key, r.open.length])));
    expect(checklistReminders(papers, [venue], Date.parse('2027-03-21T20:00:00Z')).length === 1, 'a reminder date already past is dropped');
    const text = buildICS(rem, at).replace(/\r\n /g, '');
    expect(/SUMMARY:Submission checklist: Open items \(CV due in 3 days\)/.test(text) && /due tomorrow/.test(text) && /TRIGGER:PT9H/.test(text) && /4 checklist items were still open/.test(text) && !/Within the page limit/.test(text), 'reminder text: ' + text);

    // Browser: the opt-in checkbox decides whether paper titles reach the file.
    signIn(1);
    service.collab = null;
    const page = await newPage();
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('venue-compass.v1') || '{}');
      const key = d => { const x = new Date(Date.now() + d * 86400000); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
      s.overrides = {calv: {id: 'calv', name: 'CALV', full: 'CALV', track: 'Main', kind: 'Conference', rank: 'A', tags: [], types: ['Full'], rounds: [{id: '0', label: 'Round 1', required: false, dates: {paper: {date: key(10), time: '23:59:59', zone: 'AoE'}}}]}};
      s.papers = [{id: 'cal1', title: 'Calendar paper', description: '', authors: '', tags: [], type: 'Full', status: 'Writing', notes: '', progress: 10, pages: null, github: '', data: '', milestones: [], candidates: [{venue: 'calv', round: '', abstractDone: false}], history: []}];
      localStorage.setItem('venue-compass.v1', JSON.stringify(s));
    });
    await page.reload();
    await page.waitForSelector('.plan-row');
    const exportFile = async tick => {
      await page.goto(page.url().split('#')[0] + '#calendar');
      await click(page, '[data-action=export-ics]');
      await page.waitForSelector('#dialog input[name=include-reminders]');
      if (tick) await page.check('#dialog input[name=include-reminders]');
      const [download] = await Promise.all([page.waitForEvent('download'), click(page, '[data-action=ics-all]')]);
      const file = (await readFile(await download.path(), 'utf8')).replace(/\r\n /g, '');
      await page.keyboard.press('Escape');
      return file;
    };
    const plain = await exportFile(false);
    expect(!plain.includes('Calendar paper') && !plain.includes('Submission checklist'), 'paper titles must not be exported without the opt-in');
    const withReminders = await exportFile(true);
    expect(withReminders.includes('SUMMARY:Submission checklist: Calendar paper (CALV due in 3 days)') && withReminders.includes('due tomorrow'), 'reminders missing after opting in');
    assertClean(page); await page.context().close();
  });

  await check('Private papers in the calendar: hidden until asked for, targets and open dated milestones only', async () => {
    // Pure: the scope only labels entries; done and undated milestones are not calendar entries.
    const at = Date.parse('2027-03-01T12:00:00Z');
    const venue = {id: 'pv', name: 'PV', track: 'Main', tags: [], types: ['Full'], rounds: [{id: '0', label: 'Round 1', required: false, dates: {paper: {date: '2027-03-21', time: '23:59:59', zone: 'AoE'}}}]};
    const paper = {id: 'pp1', title: 'Quiet paper', status: 'Writing', type: 'Full', tags: [], candidates: [{venue: 'pv', round: '', abstractDone: false}], history: [], milestones: [{id: 'm1', title: 'Draft results', date: '2027-03-10', done: false}, {id: 'm2', title: 'Finished step', date: '2027-03-05', done: true}, {id: 'm3', title: 'Undated step', date: '', done: false}]};
    const own = paperEvents([paper], [venue], at, 'private');
    expect(own.length === 3 && own.every(e => e.scope === 'private'), 'target plus both dated milestones: ' + own.map(e => e.kind + e.done));
    const text = buildICS(own.filter(e => !e.done), at).replace(/\r\n /g, '');
    expect(/SUMMARY:Target for Quiet paper/.test(text) && /SUMMARY:Milestone: Draft results · Quiet paper/.test(text) && /Paper: Quiet paper/.test(text) && !/Shared paper/.test(text) && !/Finished step|Undated step/.test(text), 'private entry text: ' + text);
    expect(paperEvents([paper], [venue], at)[0].scope === 'shared', 'the default scope stays shared');

    signIn(1);
    service.collab = null;
    const page = await newPage();
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('venue-compass.v1') || '{}');
      const key = d => { const x = new Date(Date.now() + d * 86400000); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
      s.overrides = {privv: {id: 'privv', name: 'PRIVV', full: 'PRIVV', track: 'Main', kind: 'Conference', rank: 'A', tags: [], types: ['Full'], rounds: [{id: '0', label: 'Round 1', required: false, dates: {paper: {date: key(10), time: '23:59:59', zone: 'AoE'}}}]}};
      s.papers = [{id: 'priv1', title: 'Hidden manuscript', description: '', authors: '', tags: [], type: 'Full', status: 'Writing', notes: '', progress: 10, pages: null, github: '', data: '', milestones: [{id: 'a1', title: 'Open dated step', date: key(3), done: false}, {id: 'a2', title: 'Finished step', date: key(2), done: true}, {id: 'a3', title: 'Undated step', date: '', done: false}], candidates: [{venue: 'privv', round: '', abstractDone: false}], history: []}, {id: 'priv2', title: 'Accepted manuscript', description: '', authors: '', tags: [], type: 'Full', status: 'Accepted', notes: '', progress: 100, pages: null, github: '', data: '', milestones: [{id: 'b1', title: 'Camera step', date: key(3), done: false}], candidates: [], history: []}];
      localStorage.setItem('venue-compass.v1', JSON.stringify(s));
    });
    await page.reload();
    await page.waitForSelector('.plan-row');
    await page.goto(page.url().split('#')[0] + '#calendar');
    await page.waitForSelector('#filters input[name=mine]');
    expect(!(await page.locator('#filters input[name=mine]').isChecked()), 'the private filter must start off');
    const chips = async () => {
      let n = await page.locator('.calendar-event.private-paper-target, .calendar-event.private-milestone').count();
      if (!n) { await click(page, '[data-action=month-next]'); n = await page.locator('.calendar-event.private-paper-target, .calendar-event.private-milestone').count(); }
      return n;
    };
    expect(await page.locator('.calendar-event.private-paper-target, .calendar-event.private-milestone').count() === 0, 'no private entry may show before the filter is ticked');
    await page.check('#filters input[name=mine]');
    expect(await chips() > 0, 'ticking the filter should show private targets or milestones');
    expect(await page.locator('.calendar-event', {hasText: 'Accepted manuscript'}).count() === 0 && await page.locator('.calendar-event', {hasText: 'Camera step'}).count() === 0, 'accepted papers stay out of the calendar');
    expect(await page.locator('.calendar-event', {hasText: 'Finished step'}).count() === 0 && await page.locator('.calendar-event', {hasText: 'Undated step'}).count() === 0, 'finished and undated milestones stay out');

    const exportFile = async tick => {
      await page.goto(page.url().split('#')[0] + '#calendar');
      await click(page, '[data-action=export-ics]');
      await page.waitForSelector('#dialog input[name=include-private]');
      if (tick) await page.check('#dialog input[name=include-private]');
      const [download] = await Promise.all([page.waitForEvent('download'), click(page, '[data-action=ics-all]')]);
      const file = (await readFile(await download.path(), 'utf8')).replace(/\r\n /g, '');
      await page.keyboard.press('Escape');
      return file;
    };
    const plain = await exportFile(false);
    expect(!plain.includes('Hidden manuscript'), 'private titles must not be exported without the opt-in');
    const withPrivate = await exportFile(true);
    expect(withPrivate.includes('SUMMARY:Target for Hidden manuscript · PRIVV') && withPrivate.includes('SUMMARY:Milestone: Open dated step · Hidden manuscript') && !withPrivate.includes('Finished step') && !withPrivate.includes('Undated step') && !withPrivate.includes('Shared paper:'), 'private entries missing after opting in');
    expect(!withPrivate.includes('Accepted manuscript') && !withPrivate.includes('Camera step'), 'an accepted paper must not reach the export');
    assertClean(page); await page.context().close();
  });

} finally {
  await browser.close();
  server.close();
}
process.exit(finish());
