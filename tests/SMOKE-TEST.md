# Production smoke test

Run after a release, with the **live site**: https://mkaouer.github.io/venue-compass/

Most of this is automated. Two commands cover it, and the **Production smoke test** workflow runs the first one after every Pages deployment:

| Command | Needs | Covers |
| --- | --- | --- |
| `npm run smoke` | nothing (live site, signed out) | step 1 (only that the button reaches github.com), 4, 5 (only that the URL is accepted), 6, 7, 8, 9 |
| `npm run test:e2e` | nothing (local site, mock service) | step 1 (sign-out), 3 (account switch and delete-cloud-copy, with two fake accounts), 5 (full import), 6 |

Steps 1, 2 and 3 need **real GitHub accounts** (step 2, shared papers, has no automated check at all), so they are checked by hand below. Use two GitHub accounts: **A** (yours) and **B** (a second account or a colleague).

Before starting: the deployed Worker must have the latest `cloudflare/worker.js` from `main` (Cloudflare does not deploy from GitHub). Open `https://venue-compass-auth.mkaouer.workers.dev/sync` while signed out; it should say sign-in is required (HTTP 401), not "not found".

## By hand (needs real accounts)

### 1. Sign in and sign out
1. Open the site in a private window and click **Sign in with GitHub** as **A**. Authorise.
2. Expect: your name and **Sign out** appear in the top bar and Settings says "Signed in as @A".
3. Click **Sign out**. Expect: the **Sign in with GitHub** button returns. Reload; you stay signed out.

### 2. Collaborator and shared paper
1. As **A**: create a paper, open **Shared papers**, create or choose a workspace, add **B** as a collaborator, and share the paper.
2. As **B** in a second browser or private window: sign in, open **Shared papers**, choose A's workspace.
3. Expect: the shared paper is listed; opening it shows A's title and notes. An edit by B appears for A after a reload.
4. Expect: B cannot see A's *private* (unshared) papers.

### 3. Private sync across accounts
1. As **A**: **Settings → Sync across devices → Turn on sync** (confirm). Expect "Papers synced." and the sidebar says "Synced to your GitHub account".
2. **Sign out**. In the same browser sign in as **B**.
3. Expect: a message that sync was on for a different account and is now **off**; Settings shows "Turn on sync" again.
4. Expect: **B's cloud copy is empty and A's papers were not uploaded**. Check by turning sync on as B on a clean browser profile and confirming A's papers do not appear.
5. As A on another browser, **Turn off and delete cloud copy**. Expect: a browser still syncing as A switches sync off the next time it opens or regains focus.

## Automated (also run by hand if you want a second look)

### 4. Import from pasted LaTeX
**Import from Overleaf → Paste LaTeX** with `\title{…}`, `\author{… \and …}` and an abstract. Expect the review form filled in.

### 5. Import from a GitHub repository root
Signed in, **Import from Overleaf → GitHub repository** with `https://github.com/<you>/<repo>` for a repository that contains `.tex` files. Expect title, authors and abstract filled in and the repository saved as the paper's GitHub link. (Signed out, the dialog asks you to sign in.)

### 6. Branch choice, and file links are rejected
Use `https://github.com/<you>/<repo>/tree/<branch>` for a branch that differs from the default (or put the name in **Branch or tag**). Expect the title from that branch and a saved link ending in `/tree/<branch>`. A branch that doesn't exist gives "was not found". A `/blob/...` link gives "Enter a repository link such as…".

### 7. Journal, SCImago Q1, TSE
**Venues → Type: Journal**. Expect the Rank list to offer only Q1–Q4 and Unranked. Choose **Q1**: **TSE** is listed with its SCImago badge.

### 8. Venue website link
On the TSE card click **Website**. Expect the IEEE Computer Society page (publisher sites sometimes block automated checks, so the automated test only warns here).

### 9. Mobile
On a phone (or a 375 px window): Dashboard, Venues and Papers must not scroll sideways, the **New paper** button is fully visible, the decorative card does not cover the hero text, and dialogs fit the screen. The automated run saves `smoke-mobile.png`.

## Result log

| Date | Version (commit) | Tester | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |  |  |  |  |  |  |
