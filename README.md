# Venue Compass

A static research submission planner for software engineering. Plain HTML, CSS, and JavaScript keep the site deployable on GitHub Pages with no build step, dependencies, server, or account configuration.

## Serve it

Run `python3 -m http.server 8000 --directory dist` and open http://localhost:8000. Use a web server since the app loads the catalog using fetch.

## GitHub Pages

Upload the contents of `dist/` to the root of a public GitHub repository, including the empty `.nojekyll` file. In **Settings → Pages** select **Deploy from a branch**, your default branch, and **/(root)**. The app uses relative URLs. You can also use a GitHub Actions workflow to publish `dist/` directly.

## Edit the venue catalog

Use **Venue tracker → Add from website** to start an entry with the venue’s official website URL. The address can suggest an acronym and edition year. Review the name, add the official details and deadlines, then save. Several tracks can use the same website.

Edit `dist/venues.json` in this repository, or `venues.json` at the root of a Pages repository set up as above. The Add/Edit venue form stores browser-local edits. **Data & settings → Export venue JSON** exports the merged catalog so you can commit it deliberately. Use stable venue IDs. Each round can have a stable `id`, a `label`, a `required` abstract flag, and a `dates` object containing any of `abstract`, `paper`, `notification`, and `camera`. Set `date` to YYYY-MM-DD, `time` to HH:MM or HH:MM:SS, and `zone` to AoE, an explicit UTC offset, or an IANA zone. Leave the time empty when it is unconfirmed. Such dates export as all-day iCal entries. The planner uses end-of-day in the supplied zone as an estimate. Use a UTC offset to resolve an ambiguous local time around a clock change.

`pages` is the main-text page limit. `format` can describe reference allowances and templates. `types` controls eligibility in suggestions. `rolling` marks an always-open journal. The bundled catalog is a curated starting point. Refer to each CFP for actual cutoffs and eligibility.

## Private data and recovery

In **My papers → Import from Overleaf**, paste the project editor URL to create a linked paper. Optionally select a project **source ZIP** downloaded from Overleaf or the main `.tex` file to prefill the working title, authors, and abstract when present. Review the details before saving. Source files are processed in the browser. The paper and its link are included in private JSON backups. Reimport a source file to read updated metadata for a new paper, or edit an existing paper’s details directly. Imports are snapshots, with the **Open in Overleaf** link providing access to the current draft.

Overleaf has no public API for reading a project, so there are four ways to fill the details, applied in this order, with each field taken from the first source that has it: a source ZIP or `.tex` file, **pasted LaTeX** (title, authors and abstract are read in the browser and not uploaded), or a **GitHub repository** linked to the project (Overleaf's GitHub sync, Menu → Sync → GitHub). For the repository, the Worker's `GET /github/tex?repo=owner/name[&ref=branch]` route reads up to 8 `.tex` files (2 MB total) with the signed-in user's GitHub token and returns them to the browser, which extracts the metadata. It needs sign-in. Public repositories always work; a private one works only if the Venue Compass GitHub app has access to it. The repository link is saved as the paper's GitHub link. By default the repository's default branch is read. To read another branch or tag, paste a link ending in `/tree/<branch>` (names with slashes such as `/tree/feature/camera-ready` work) or fill in **Branch or tag**, which takes priority over the link; the saved GitHub link then points at that branch. Branch names may use letters, digits and `. _ / @ + -` (no spaces, no `..`, not starting with `-`), and a missing branch gives "not found". File links (`/blob/...`) are rejected. To deploy, replace the Worker code with `cloudflare/worker.js`. No new secrets or bindings are needed.

Papers, submission history, stars, and venue edits use browser localStorage. By default private data is never sent by the app or written to the repository; the one exception is the optional sync below. It is scoped to the browser profile and site origin. Use **Data & settings → Export backup** and import that JSON on another device or origin. Backup JSON contains readable private data. Keep it out of public repositories. Clearing browser storage erases the local workspace.

The submission planner tries choices in rank order, skips rejected venues and closed rounds, and targets the mandatory abstract first. After you register it, mark it complete for that candidate. Log a rejection via **Log submission** so the planner knows which venue to exclude. The same-week check uses Monday-start local calendar weeks. Progress warnings are advisory and use status, progress, and milestone dates.

Cross-device sync is available as an opt-in feature (see **Optional sync across devices** below). It is off by default, and the local backup format remains the way to recover or move data without it.



### Optional sync across devices

**Data & settings → Sync across devices** (GitHub sign-in required, off by default) copies your private papers to the auth Worker's KV under your GitHub user ID, so they follow you between browsers. It is **not** end-to-end encrypted: the person who runs the Worker can read the stored papers. It is not written to the repository. Turning it on asks for confirmation, and **Turn off and delete cloud copy** removes the stored papers and leaves a small marker (no paper data) that blocks devices that are still syncing from recreating the copy; those devices switch sync off the next time they connect. Turning sync on again from any device clears the marker.

- Synced: papers (details, notes, milestones, candidate venues, submission history). Not synced: venue edits, stars, theme, and sample papers.
- Account binding: sync records which GitHub account turned it on. If a different account signs in on the same browser, sync turns itself off before contacting the service, so one account's papers are never uploaded to another's cloud copy. The local papers are kept; turning sync on again is an explicit choice. Papers stay in the browser's storage after sign-out, so on a shared computer use **Export backup** and clear the site data.
- Merge: each paper carries an `updated_at` stamp. On every sync the newest copy of each paper wins, and deletions are kept as tombstones for 90 days so a deleted paper does not reappear from another device. Two devices editing the *same paper* at the same time keep whichever saved last; the other change is overwritten.
- When: on turning it on, on opening the app, when the tab becomes visible again, and about 1.5 seconds after each change.
- Limits: 200 papers, 1,000 deletion records (the newest are kept) and 1 MB (UTF-8 bytes) per account. The Worker rejects writes whose revision is stale (HTTP 409) and the app re-reads and merges again.
- Worker API: `GET /sync`, `PUT /sync` (body `{papers, deleted, base_rev}`), `DELETE /sync`, all behind the session cookie and the Origin check.
- Deploying: replace the Worker code with `cloudflare/worker.js` in the Cloudflare dashboard. No new bindings or secrets are needed. Until you do, the sync button reports a failure and the rest of the app works as before.

## Custom domain (fixes sign-in on Safari and strict Firefox)

By default the app lives on `mkaouer.github.io` and the sign-in service on `workers.dev`. Those are different sites, so the sign-in cookie is a third-party cookie, which Safari and Firefox's strict mode block: people on those browsers see themselves as signed out. `github.io` and `workers.dev` are public suffixes, so no setting can make them one site. The fix is to serve **both** from one domain you own, for example the app at `compass.example.org` and the service at `auth.example.org`. Then the cookie is first-party and every browser accepts it.

Nothing changes until you do these steps, in this order (the domain's DNS should be on Cloudflare so the Worker can use it):

1. **Before anything else, protect people's data.** Papers are stored in the browser per address, so the new address starts empty. Everyone should use **Data & settings → Export backup**, or turn on **Sync across devices** now: on the new address, sign in and turn sync on again and your cloud copy is merged in. Once Pages has a custom domain, `mkaouer.github.io/venue-compass` redirects to it.
2. **Worker domain.** Cloudflare dashboard → Workers & Pages → your Worker → Settings → Domains & Routes → Add → Custom domain → `auth.example.org`. The `workers.dev` address keeps working until you turn it off.
3. **GitHub App.** Settings → Developer settings → GitHub Apps → your app → add the callback URL `https://auth.example.org/github/callback` (keep the old one until the move is done).
4. **Pages domain.** Add a `dist/CNAME` file containing `compass.example.org`, then in the repository Settings → Pages set the custom domain, add the DNS `CNAME` record `compass` → `mkaouer.github.io`, and tick **Enforce HTTPS**.
5. **Point the app at the new service.** In `dist/config.mjs` set `AUTH_URL` to `https://auth.example.org`, and in `dist/index.html` replace the old origin in the Content-Security-Policy `connect-src` with the same one. `node scripts/check-config.mjs` (it also runs in CI) fails if the two disagree.
6. **Worker settings.** Set `APP_URL` to `https://compass.example.org/` and add two variables: `COOKIE_SAMESITE` = `Lax` and `COOKIE_SITE` = `example.org` (your domain, without `compass.` or `auth.`). Then deploy the current `cloudflare/worker.js`. Do this together with step 5 going live: until both are done, sign-in is refused.
7. **Check.** Sign in with Safari. Then run `tests/SMOKE-TEST.md` and update `LIVE_URL` in `tests/lib.mjs` to the new site address.

`Lax` is only used when `COOKIE_SITE` is set, is not a shared suffix such as `github.io`, `blogspot.com` or `co.uk`, and both the app (`APP_URL`) and the service are on that domain over `https`. Any other combination keeps `SameSite=None` instead of breaking sign-in, because browsers compare the scheme and registrable domain and the Worker does not carry a full public-suffix list. Everyone has to sign in once more after the move, because the old cookie belongs to the old address.

## Shared papers and collaborators

Venue Compass can also maintain shared papers for authenticated GitHub users. The collaboration UI is loaded from `dist/shared.mjs` and uses the same Cloudflare authentication service as GitHub sign-in.

**Shared papers** is a full page in the sidebar (`#shared`), not a pop-up: the paper list, collaborators, invitations and the actions to create, share and invite. A paper opens on its own page (`#shared/paper/<id>`, new ones at `#shared/new`) split into tabs, **Details**, **Team**, **Venues**, **Milestones** and (for existing papers) **Activity**, so the form no longer scrolls forever. Every tab belongs to one form: **Save shared paper** saves all of them, the tab titles show counts, arrow keys move between tabs, and a missing required field switches to the tab that has it. The comments & activity feed is the last tab, and every page can be bookmarked or reloaded. Only the short invite and share-a-private-paper forms stay as dialogs.

Shared papers have the same **Milestones** section as private ones. Pick a candidate venue with an open deadline and **Plan backwards from deadline** adds dated steps counted back from it (compressed when less than six weeks remain); milestones can also be added, ticked off and removed, and are saved with **Save shared paper**. Each paper card shows its next target and how many milestones are still open.

**Calendar and iCal.** Your shared papers appear in the **Calendar**: the deadline each is aiming at (its first open candidate venue) in yellow and dated milestones in green, with finished milestones struck through. The **My shared papers** checkbox above the calendar hides them, a day's "+ more" list includes them, and clicking one opens the paper. **Export iCal** has a checkbox, on by default, to add the targets (alerts 7 days and 1 day before) and unfinished milestones (alert 1 day before) to the file you download. The public subscription feed `venue-compass-deadlines.ics` never contains papers. The Worker keeps at most 50 milestones per paper (title, `YYYY-MM-DD` date, done).

The Cloudflare Worker source is versioned in `cloudflare/worker.js`. It stores shared workspace metadata, collaborator membership, and shared paper records in the existing `SESSIONS` KV namespace. Private papers remain in browser localStorage and are only copied to the shared workspace when the user explicitly chooses **Share one of my papers**, or to the user's own `private-sync:<userId>` key if they turn on optional sync.

The shared workspace owner can add collaborators by GitHub username. Collaborators must sign in with GitHub to access the workspace. All workspace members can create and edit shared paper copies; only the owner can add or remove collaborators.

When updating the deployed Worker in the Cloudflare dashboard, replace its code with `cloudflare/worker.js` and keep the existing bindings and secrets: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET`, `APP_URL`, the optional `COOKIE_SAMESITE` and `COOKIE_SITE` (see Custom domain), and the `SESSIONS` KV binding.

**Worker API policy.** Every request other than `GET`/`HEAD` must carry an `Origin` header equal to the origin of `APP_URL`; anything else gets `403`. This blocks cross-site request forgery, because the session cookie is sent cross-site (`SameSite=None`). It also means the write endpoints are for the browser app only: a script, CLI or test harness must send that `Origin` header itself. `APP_URL` must be set, or all writes are refused.

### Notifications

Signed-in users have a bell in the top bar. It lists pending invitations and shared papers that include you as a collaborator (not ones you created). It updates when the app is opened, when the window regains focus, and when you open the bell; there are no email or push notifications. Read state is kept per GitHub account in this browser.

## Importing from SE Deadlines

Many catalog entries (ids starting with `sed-`) were imported from [SE Deadlines](https://se-deadlines.github.io/) with the maintainers' permission. Thank you to its maintainers and contributors. Their CORE ranks and deadlines are only as current as their data, so check each call for papers.

To refresh from their data:

```
git clone --depth 1 https://github.com/se-deadlines/se-deadlines.github.io /tmp/se-deadlines
npm install
node scripts/import-se-deadlines.mjs /tmp/se-deadlines
```

Entries whose id starts with `sed-` belong to the importer and are regenerated from their data on every run, so edits made to them by hand are overwritten. To keep an edited entry, remove the `sed-` prefix from its id. Entries without that prefix are yours: the script never changes them, and it lists any whose paper deadline differs from theirs. A venue that disappears from their data is left in the catalog.

Cutoff times are left blank unless their note says the deadline is AoE, and topic tags are inferred from the description by simple keyword rules, so review both. Abstract deadlines are read from their notes where the wording allows. CORE ranks are conference-level: a conference's other tracks (demo, industry, workshops and so on) inherit the main conference's rank, which is not a separate CORE ranking of the track. Some venues share one call-for-papers link (for example the FSE workshops), so duplicate links in the catalog are expected.


### Venue rankings

Venue Compass uses different ranking systems for conferences and journals:

- **Conferences** use the existing CORE rank field (A*, A, B, C, or Unranked).
- **Journals and journal special issues** use SCImago Journal Rank quartiles (Q1–Q4), with the SJR value and source year stored alongside the quartile.
- The venue directory's **Rank** filter contains both CORE and SCImago choices so the systems are not conflated. Once a **Type** is chosen it offers only the matching system (CORE for conferences and workshops, SCImago for journals and special issues), plus Unranked.
- Journals link to their home page. Special issues keep their own call for papers and also carry the parent journal's home page (copied by the importer), so cards show **Journal** and **CFP** links and the detail view shows both.
- Journal special issues inherit SCImago metadata from their parent journal when the parent can be identified from the catalog entry. The SE Deadlines importer does the same for the `sed-*` special issues it regenerates (matched by acronym, for example IST-ISA to IST), so re-running it keeps their ranking.
- When recommending venues for a paper, a SCImago quartile ranks like the matching CORE grade (Q1 like A*, Q2 like A, Q3 like B, Q4 like C), so journals and conferences are ordered together after deadline.
- Ranking metadata is year-specific and should be refreshed as SCImago releases new annual data.

The initial SCImago data set uses 2025 values for TSE, TOSEM, EMSE, JSS, IST, Automated Software Engineering, STVR, and Software: Practice and Experience. Each ranked journal entry stores its SCImago profile URL as the source.

## Development and QA

The site has no build step; `package.json` only holds development tooling.

```
npm install
npm run lint        # ESLint over dist/*.mjs, cloudflare/worker.js and scripts/
npm run lint:fix    # apply the safe automatic fixes
```

```
npm run test:e2e   # signed-in flows against a local copy and a mock service (needs: npx playwright install chromium)
npm run smoke      # public checks against the live site; BASE_URL=... to test another copy
```

`tests/SMOKE-TEST.md` is the release checklist, including the steps that need two real GitHub accounts. The **E2E** workflow runs the mocked flows on every pull request, and **Production smoke test** runs `npm run smoke` against the live site after each Pages deployment (and on demand from the Actions tab).

The **Lint** workflow runs `npm ci` and ESLint (`--max-warnings 0`) on every pull request and on pushes to `main`, next to the **Checks** workflow (syntax checks, calendar feed, catalog validation). The rules in `eslint.config.mjs` are ESLint's recommended set plus a few that catch real mistakes in this code base: `eqeqeq`, `no-var`, `prefer-const`, and bans on `eval`, `new Function` and `javascript:` URLs. Unused function arguments and empty `catch` blocks are allowed. To make the lint check required before merging, add **Lint / eslint** under *Settings → Branches → Branch protection rules → Require status checks*.


### Shared-paper collaboration workflow

Shared workspaces support an explicit collaboration workflow:

- **Invitations:** workspace owners invite a GitHub user. The invitation remains pending until that user accepts or declines it. Pending invitees cannot read or edit workspace papers.
- **Ownership:** the workspace owner is shown separately from paper creators. New shared papers record who created them; existing shared papers fall back to their previous updater/workspace owner when creator metadata is unavailable.
- **Paper collaborators:** each shared paper can assign any accepted workspace members as active paper collaborators. For paper-scoped papers the collaborator list is the access list (see Paper-owned collaboration); older workspace-scoped papers stay open to all accepted workspace members.
- **Comments and activity:** shared papers have a per-paper activity stream. Creation and edits are recorded automatically, and accepted workspace members can add comments of up to 2,000 characters. The UI shows the newest 30 activity items; repeated edits by the same person within 10 minutes count as one entry.
- **Storage:** invitations and membership metadata are stored with the workspace in Cloudflare KV. Each person's list of workspaces uses one `user-workspace:<userId>:<workspaceId>` key per membership, so a decline and a new invitation arriving together can't overwrite each other (the older single-list key is migrated automatically). Comments over 2,000 characters are rejected with a 400 instead of being cut. Paper activity uses independent workspace-activity keys (named by the paper's own activity ID and a reverse timestamp, so the newest are listed first) to avoid a shared read-modify-write activity array. Deleting a paper removes its newest comments and orphans the rest, which no later paper can reach.

These collaboration endpoints are implemented in cloudflare/worker.js, so the Worker must be redeployed after this feature is merged.


### Collaboration notifications

When signed in, Venue Compass surfaces collaboration follow-up on the dashboard and in the notification bell:

- pending workspace invitations are counted and shown on the Shared papers navigation;
- shared papers assigned to the current GitHub user appear under **Assigned to me** on the dashboard;
- comments and create/update activity from other collaborators are fetched from the existing per-paper activity feed and shown as unread collaboration activity;
- opening a shared paper marks that paper's collaboration notices as read.

Read/unread state is intentionally browser-local and keyed by GitHub user ID. It is not synced to Cloudflare KV, so another browser can have its own unread state. The activity feed itself remains the source of truth and no Worker API change is required for this feature.


### Paper-owned collaboration

New shared papers use paper-scoped collaboration:

- the GitHub user who creates or shares a paper is recorded as the **paper owner**;
- only the paper owner can invite or remove collaborators for that paper;
- invitations name the specific paper and must be accepted before access is granted;
- accepted collaborators can edit and comment on that paper, but cannot invite others, change its team, or delete it;
- access to one paper does not automatically grant access to other paper-scoped papers in the same internal workspace;
- people invited to a paper are **not** added to the workspace member list, so they never gain access to the workspace's older papers; their profiles are stored on the paper itself;
- accepting, declining, removing a collaborator or deleting a paper never changes anyone's workspace membership, and the lookup entry that lets someone find the workspace is released once no membership or paper tie remains;
- someone who is not a workspace member sees only the owner and the people on the papers they can open;
- everyone always has a workspace of their own, and **New shared paper** and **Share one of my papers** always create there, whichever workspace is on screen, so a paper-only collaborator never hits a 403;
- the workspace-level collaborator routes (`/collaborators`) manage only workspace members, never paper collaborators.

For backward compatibility, shared papers created before paper-scoped access existed keep their legacy workspace access model until the owner first invites someone to them. At that moment the paper becomes paper-scoped, its recorded owner is kept (a paper that stored only a creator login keeps that person as owner), and the workspace members who could already work on it are kept as collaborators so nobody loses access. New papers are stored with `access_model: "paper"`. The Worker enforces paper-level access on reads, activity/comments, edits, invitations, collaborator removal, and deletion.

This feature changes `cloudflare/worker.js`, so redeploy the Venue Compass Worker after merge.


### Milestone reminders

Unfinished milestones that are overdue, or due within three days, appear in a **Milestones needing attention** panel on the Overview page and, when you are signed in, in the notification bell. Both private and shared papers are included. Finished milestones, undated ones, invalid dates and papers marked Accepted or Rejected are ignored. Reminders are computed in your browser from data it already has: nothing new is stored or sent, and no Worker change is needed.

### How collaboration refreshes stay cheap

`GET /collaboration` is the only request a refresh makes. Each shared paper carries a short summary of its newest five activity items (`recent_activity`: who, when, type and the first 180 characters of a comment), kept up to date whenever someone comments or saves. The bell and dashboard are built from that summary; a paper's full activity stream is fetched only when you open it, so cost no longer grows with the number of papers. Papers that have had no activity since this change show no notifications until their next comment or edit.

The service also sends `viewer_is_owner` with every paper. The page trusts it for the owner-only controls (invite, remove, delete), because only the service knows the workspace-owner rule for very old papers that never recorded a creator.


### Stable shared-milestone calendar IDs

Shared-paper milestones carry a persistent `id`. New manual and backward-planned milestones get UUIDs, and the Worker preserves and validates them on save. Older milestones without an ID use a deterministic legacy ID in the editor and receive a persisted ID the next time the paper is saved.

iCal milestone UIDs are based on the milestone ID rather than array position or due date. Changing a milestone date, deleting an earlier milestone, or reordering milestones therefore updates the same calendar event instead of creating a duplicate.

### Submission checklist

Each paper with an open target deadline has a five-item checklist: within the page limit, anonymized for review, abstract registered, artifact or data link ready, and ethics and disclosure statement. It appears in the paper's **Next target** section under the countdown, and as a `Checklist 2/5` badge next to the countdown on the dashboard rows. For shared papers it is in the **Venues** tab of the paper page, and the card shows the count.

Each item carries a hint from the target venue's CFP data (page limit against your page estimate, double-blind review, abstract due date) and from the paper (whether a GitHub or data link is on file). Hints only inform: you tick the boxes yourself. The checklist is hidden once a paper is Accepted or Rejected. Within 7 days of the target deadline, a paper with unticked items shows a **Checklist open** badge instead of On track. At risk and Milestone overdue still take priority, because they are the bigger problem. Private papers keep it in your browser (and in cloud sync when that is on); for shared papers the Worker stores only the five known items as true or false. Shared papers work before the Worker is redeployed; the redeploy adds the server-side sanitizing.

Each item carries a hint from the target venue's CFP data (page limit against your page estimate, double-blind review, abstract due date) and from the paper (whether a GitHub or data link is on file). Hints only inform: you tick the boxes yourself. The checklist is hidden once a paper is Accepted or Rejected. Private papers keep it in your browser (and in cloud sync when that is on); for shared papers the Worker stores only the five known items as true or false. Shared papers work before the Worker is redeployed; the redeploy adds the server-side sanitizing.

### Deadline-change alerts

Each time the site loads, Venue Compass compares the catalog's paper and abstract deadlines with the ones this browser saw last time. If a deadline moved, a round was added, or a round disappeared for a venue that one of your live papers targets (as a ranked candidate, for that round or any round), you get:

- a **Deadlines that changed** panel on the Overview, saying what moved, by how many days, and which papers are affected;
- a **Deadline changed** badge on those papers' rows and a banner in the paper's detail;
- an entry in the notification bell when you are signed in.

Each alert can be dismissed and stays dismissed. Alerts expire after 45 days, ignore papers that are Accepted or Rejected, and ignore venues you have edited locally (your own entry wins over the catalog). The last-seen deadlines live in this browser only (`venue-compass.deadline-watch.v1`): they are not part of backups or cloud sync, and the first visit on a new browser only records a baseline, so nothing is flagged until the catalog next changes. No Worker change is involved.

### Venue suggestions

The Overview shows **Venues that fit your papers**: up to five venues, at most two per paper, that

- share at least one research tag with the paper,
- accept its paper type and its page estimate,
- are not already one of its candidates and are not a venue that rejected it,
- and close their next paper (or required abstract) deadline within the next two months.

Each row says which topics matched and how far away the deadline is ("in 3 weeks"), and is marked **Tight for this paper** when the paper's status and progress would make it *At risk* by that date. **Add as backup** appends the venue to the paper's candidates (next open round); **Not interested** hides that venue for that paper, remembered in this browser only. Papers that are already submitted, under review, in revision or accepted get no suggestions, and neither do shared papers. Front-end only.

### Calendar alerts in the iCal export

The in-app **Export iCal** file now carries two kinds of alert:

- **Moved deadlines.** If the catalog moved a deadline that this browser has recorded (see *Deadline-change alerts*), the entry is titled `[Moved] …`, its description says `Deadline moved from … to … (7 days later)`, and it has a higher `SEQUENCE` and a `LAST-MODIFIED` stamp. Entry IDs are stable, so importing the new file updates the existing calendar entry instead of adding a second one. Venues you edited locally are left alone.
- **Checklist reminders** (opt-in, off by default). For each live paper with unticked checklist items, two all-day entries are added, 3 days and 1 day before its target deadline, with an alert at 9:00 and the list of open items. This puts your paper titles in the calendar, which is why it is a checkbox. A calendar file is a snapshot: the open items are those at export time, so tick items in the app and export again to refresh them. Reminders whose date has passed are not written.

The shared subscription feed (`venue-compass-deadlines.ics`) is built from the public catalog only and carries neither: moved-deadline and checklist information is stored per browser.

### Private papers in the calendar

Your private papers can appear in the calendar, but only when you ask:

- **In the app:** the Calendar page has a *My private papers* filter, off by default. Ticking it shows each live paper's target deadline and its unfinished, dated milestones in violet. Accepted and rejected papers, finished milestones and undated milestones are not shown. Nothing is sent anywhere; the entries are drawn from the papers stored in this browser.
- **In the iCal export:** the export dialog has an unchecked *Include targets and dated milestones of my private papers* box. A calendar file puts paper titles in your calendar app, which may sync them to other services, so it is never on by default. Entries use stable IDs, so exporting again updates them instead of duplicating them. Targets get alerts 7 days and 1 day before, milestones 1 day before.

The public subscription feed never contains private papers.
