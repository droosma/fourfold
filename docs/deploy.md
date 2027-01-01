# Fourfold: put the site online

This guide is for you, the owner of the repository. It takes you from the
Cloudflare account of Milestones to a running site of Fourfold. Do the steps in
order. Each step ends with a check.

You need:

- the GitHub repository, with you as its owner,
- the Cloudflare account that Milestones uses, with the free plan,
- a Google account, and for step 5 a second one,
- two phones.

The names of buttons and menus below come from the Cloudflare, Google and GitHub
documentation. These screens change. When a screen differs, follow the linked
page.

Fourfold gets its own Worker and database (both named `fourfold`), its own API
token, its own Google client and its own GitHub environment. Do not change those
of Milestones.

## Keep the secrets secret

You will handle four values: a Cloudflare API token, the Cloudflare account id, a
Google client id and a Google client secret. Put them only in the GitHub
environment of [step 3](#3-give-github-the-four-secrets). Never send one to
anyone: not by mail or chat, not in an issue or a pull request, not to a helper
or an AI assistant. Never put one in a file of the repository: the repository is
public.

If the API token leaks, delete it first, then make a new one (step 1) and replace
it in GitHub. The running site does not need the token. If the client secret
leaks, add a new one (step 2.3), replace it in GitHub, deploy again and then
delete the old one. The account id and the client id are not passwords: one of
them alone gives no access.

## 1. Create the API token

1. Sign in at <https://dash.cloudflare.com> to the account of Milestones. Open
   **Workers & Pages**. The page shows **Your subdomain**, which ends in
   `.workers.dev`. If there is none, choose one. See
   [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/).

   Your site will be at `https://fourfold.<your-name>.workers.dev`. Write this
   address down. The rest of the guide calls it `<site>`.

2. The log of a failed deploy can show the name of the account, and anyone can
   read the log. If the name contains your email address, change it in
   [Configurations](https://dash.cloudflare.com/?to=/:account/configurations).
3. Open
   [Account API tokens](https://dash.cloudflare.com/?to=/:account/settings/api-tokens)
   (**Manage account** > **Account API tokens**) and press **Create token**. Do
   not use the token of Milestones again.
4. Give it a name, for example `fourfold-deploy`.
5. Under **Policies**, choose **Start from scratch**, then an account policy for
   your account. Do not use a template: it gives more rights than the deploy
   needs.
6. Set **Workers Scripts** to **Edit** and **D1** to **Edit**. Add nothing else.
7. Press **Continue to summary**, then **Create token**.
8. The token is shown only one time. Keep this tab open until you have pasted the
   token in [step 3](#3-give-github-the-four-secrets). Do the other steps in new
   tabs.

The two rights are for the whole account. This token can also change the Worker
and the database of Milestones. Its own name lets you delete it without a change
to Milestones.

For the account id, open **Workers & Pages** in a new tab. Under **Account
Details**, press the copy button next to **Account ID**. See
[Find account IDs](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)
and
[Create an API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/).

**Check:** the list of **Account API tokens**, in a new tab, shows the new token
with two rights. The first deploy proves that the token works.

## 2. Set up Google sign-in

Fourfold has its own project and client. The consent screen belongs to a project,
so players then see the name Fourfold.

### 2.1 Create the project

1. In a new tab, open <https://console.cloud.google.com/projectcreate>.
2. Enter the **Project Name** `Fourfold` and press **Create**. You need no billing
   account. See
   [Create a project](https://developers.google.com/workspace/guides/create-project).
3. Select the new project in the bar at the top of the console. The next screens
   act on the selected project.

**Check:** the bar at the top shows the project `Fourfold`.

### 2.2 Fill in the consent screen

1. Open [Google Auth platform](https://console.cloud.google.com/auth/overview) and
   press **Get Started**.
2. **App Information:** enter the **App name** `Fourfold` and your address as
   **User support email**.
3. **Audience:** choose **External**.
4. **Contact Information:** enter your address.
5. **Finish:** accept the user data policy and press **Create**.

See
[Configure the consent screen](https://developers.google.com/workspace/guides/configure-oauth-consent).

Then open **Branding**, enter these values and press **Save**:

| Field                           | Value                     |
| ------------------------------- | ------------------------- |
| Authorized domain               | `<your-name>.workers.dev` |
| Application home page           | `<site>/`                 |
| Application privacy policy link | `<site>/privacy`          |

Both pages work after the first deploy. Do not upload a logo: a logo needs a
review by Google. Without that review, the sign-in screen of Google can show the
domain `<your-name>.workers.dev` instead of the name Fourfold. This is no error.

Then open **Data Access**, press **Add or Remove Scopes**, select `openid` and
`.../auth/userinfo.profile` (`profile`), and save. Add no other scope. Then open
**Audience**, press **Publish app** and confirm. See
[Manage the audience](https://support.google.com/cloud/answer/15549945).

**Check:** **Audience** shows the user type **External** and the publishing
status **In production**. **Data Access** lists no sensitive and no restricted
scope.

### 2.3 Create the OAuth client

1. Open [Clients](https://console.cloud.google.com/auth/clients) and press
   **Create client**.
2. **Application type:** **Web application**. Give it a name, for example
   `Fourfold site`.
3. Under **Authorized redirect URIs**, add exactly this, with your own name:

   ```text
   https://fourfold.<your-name>.workers.dev/api/auth/google/callback
   ```

   `https`, no slash at the end, and no other difference. Leave **Authorized
   JavaScript origins** empty.

4. Press **Create**. Google shows the **Client ID** and the **Client secret**.
   Keep this tab open until you have pasted both in
   [step 3](#3-give-github-the-four-secrets). If you lose the secret, add a new
   one on the page of the client.

A change to a client can take from 5 minutes to some hours. See
[Manage OAuth clients](https://support.google.com/cloud/answer/15549257).

**Check:** the client is in the list of **Clients**, and its page shows your
redirect URI.

## 3. Give GitHub the four secrets

1. In a new tab, open the repository `fourfold` on GitHub, then **Settings** >
   **Environments** and press **New environment**. Name it `production` and press
   **Configure environment**.
2. At **Deployment branches and tags**, choose **Selected branches and tags**.
   Press **Add deployment branch or tag rule**, keep **Branch** as the ref type,
   enter `main` and press **Add rule**. Only `main` can then read the secrets.
3. Under **Environment secrets**, press **Add environment secret** four times,
   with these names and your values:

   | Name                    | Value from |
   | ----------------------- | ---------- |
   | `CLOUDFLARE_API_TOKEN`  | step 1     |
   | `CLOUDFLARE_ACCOUNT_ID` | step 1     |
   | `GOOGLE_CLIENT_ID`      | step 2.3   |
   | `GOOGLE_CLIENT_SECRET`  | step 2.3   |

Use environment secrets, not repository secrets. See
[Manage environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).

**Check:** the page of `production` lists the branch `main` and the four names.

## 4. Run the first deploy

1. Open the **Actions** tab. Check that the run of **ci** for the newest commit
   of `main` has a green mark. The deploy stops without it.
2. Choose **Deploy** on the left and press
   **Run workflow**. Keep the branch `main` and press the green **Run workflow**.
   See
   [Manually running a workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
3. Open the new run, then the job **deploy**. It runs these steps, among others:

   | Step                            | Does                                                |
   | ------------------------------- | --------------------------------------------------- |
   | Check the secrets               | stops when one of the four is missing               |
   | Check the CI run of this commit | stops when **ci** did not succeed for this commit   |
   | `npm run lint` and the next     | checks, tests and builds the code                   |
   | Write the deploy configuration  | creates the database `fourfold` the first time      |
   | Apply the database migrations   | brings the tables of the database up to date        |
   | Deploy                          | uploads the site, the server and the Google secrets |
   | Check the site                  | checks the running site from outside                |

**Check:** the run has a green mark. **Check the site** shows nine lines that
start with `ok`. The log of **Deploy** shows the address of the site; it must be
`<site>`. Open `<site>/api/health`: it shows `"ok":true`.

A new Worker can take a few minutes to answer. If only **Check the site** fails,
wait and run the workflow again.

To check the site again later, run this in the repository, with your address:

```sh
node scripts/smoke.mjs https://fourfold.<your-name>.workers.dev
```

## 5. Test on two phones

Use two Google accounts, one on each phone. One account is one player and cannot
play against itself. Open the site and the link in Chrome or Safari, not in the
browser inside a chat or mail app: Google refuses to sign in there.

1. On the first phone, open `<site>` and tap **Play with someone**.
2. Tap **Continue with Google**, choose the account. Check your name and tap
   **Continue**.
3. Keep **Live** and tap **Get a link**. Then tap **Share the link** (or **Copy
   the link**) and send it to the second phone. The link works for 10 minutes.
4. On the second phone, open the link and tap **Play**. Sign in with the other
   account and confirm that name.
5. Play some turns on both phones.
6. Open **Profile** and tap **Privacy**. Check that the page opens.

**Check:** the sign-in screen offers no **Play as Ana**. Each phone shows its own
hand, a move on one phone shows on the other, and Google shows no warning that
the app is not verified.

| What you see                            | Look at                                                |
| --------------------------------------- | ------------------------------------------------------ |
| Google says `redirect_uri_mismatch`     | the redirect URI in step 2.3; a change takes some time |
| Google says that access is blocked      | **Publish app** and **External** in step 2.2           |
| The site says that sign-in did not work | the client id and secret in step 3; then deploy again  |
| The site says sign-in is not possible   | `<site>/api/auth/config` shows `"google":false`: step 3 |
| The second phone says the game is gone  | a game that is not started is deleted after 10 minutes |

## Notifications (optional)

The server needs two keys of your own to offer
[notifications](web.md#notifications). Without them the site works as before,
`<site>/api/push` shows `"publicKey":null`, and a deploy succeeds.

1. On your own computer, in the repository, run
   `node apps/server/scripts/vapid-keys.mjs`. It prints a new key pair and stores
   it nowhere.
2. In the environment `production` of [step 3](#3-give-github-the-four-secrets),
   under **Environment variables**, add `VAPID_PUBLIC_KEY` with the public value.
3. Under **Environment secrets**, add `VAPID_PRIVATE_KEY` with the private value.
   The private key is a secret, like the values in
   [Keep the secrets secret](#keep-the-secrets-secret).
4. [Deploy](#4-run-the-first-deploy) again.

The server names the address of the site to the push services as its contact. It
needs no email address.

**Check:** `<site>/api/push` shows your public key, and **Profile** shows **Turn
on notifications**. On an iPhone, first add the site to the home screen and open it
from there.

A new key pair ends each subscription: players must turn notifications on again.
To stop the offer, delete the variable `VAPID_PUBLIC_KEY` and deploy.

## Update the site

A merge to `main` changes nothing online. When you want the new version, do
[step 4](#4-run-the-first-deploy) again. Running games go on: the players connect
again, and the current turn gets 60 new seconds. An open page gets the new app
when the player loads it again.

To replace a secret, change it in the environment `production` and run the
workflow.

## When a deploy fails

Open the failed run, the job **deploy**, and the first step with a red mark.

| Failed step                     | What to do                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------ |
| The job did not start           | run it from `main`, and check the branch rule of step 3                                          |
| Check the secrets               | add the secret that the error names to `production`                                              |
| Check the CI run of this commit | wait until **ci** is green on `main`; if it failed, run it again or report it in an issue        |
| lint, typecheck, test or build  | the code is wrong, not your setup: report it in an issue                                         |
| Write the deploy configuration  | usually the token or the account id: see step 1                                                  |
| Apply the database migrations   | the same; else report it in an issue                                                             |
| Deploy                          | read the error. An authentication error means the token or the account id                        |
| Check the site                  | each line with `FAIL` says what is wrong. Wait some minutes and run again; then report the lines |

A failure before **Deploy** leaves the old version online. Migrations that were
applied stay. A failure in **Check the site** means that the new version **is**
online. If it is broken, [go back](#go-back-to-an-older-version).

## Read server errors

Cloudflare stores no log and no trace of the server, because a stored log can
keep the IP address of a player. Do not turn logs on in the dashboard: the
privacy page would then not be true. To watch errors while they happen, open
**Workers & Pages** > `fourfold` > **Logs** and select **Live**. See
[Real-time logs](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/).
A live entry can contain an IP address: do not save or copy it.

## Go back to an older version

Choose one way. None of them undoes a change to the database: a migration must
also work with the version before it.

- **Revert the change (lasts).** On the merged pull request that broke the site,
  press **Revert**, merge the new pull request and
  [deploy](#4-run-the-first-deploy). See
  [Reverting a pull request](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/reverting-a-pull-request).
  If the old pull request adds a file in `apps/server/migrations/`, do not press
  **Revert**: the revert deletes that file. Use the Cloudflare rollback and report
  the fault in an issue.
- **Cloudflare rollback (fastest).** In **Workers & Pages** > `fourfold` >
  **Deployments**, open the three dots of the good version and press
  **Rollback**. It is not possible across a change of the Durable Object classes.
  The next deploy from `main` brings the broken code back unless you have
  reverted it. See
  [Rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).
- **Run an old deploy again.** Open a good run of **Deploy** and press
  **Re-run jobs** > **Re-run all jobs**. It deploys the commit of that run. The
  next deploy from `main` brings the broken code back unless you have reverted it.
  GitHub allows a re-run for 30 days. See
  [Re-running workflows](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs).

## The shared limits

Fourfold and Milestones are in one account, so they **share** the daily limits of
the free plan. Much play in one game can stop the other. The daily limits reset at
00:00 UTC. These were the numbers on 2026-12-31; check the linked pages.

| What                                        | Free limit, for the whole account     |
| ------------------------------------------- | ------------------------------------- |
| Requests to the servers                     | 100,000 a day                         |
| Durable Object (game) requests              | 100,000 a day                         |
| Durable Object duration                     | 13,000 GB-s a day                     |
| Rows read, in D1 and in the Durable Objects | 5 million a day, each of the two      |
| Rows written, in D1 and in the objects      | 100,000 a day, each of the two        |
| D1 databases                                | 10, of 500 MB each, and 5 GB together |
| Durable Object storage                      | 5 GB                                  |

Requests for the files of the app are free and are not counted. One request can
use 10 ms of processor time. Past a daily limit, requests or database calls fail
until the reset: players see errors, and you get no bill. See the limits of
[Workers](https://developers.cloudflare.com/workers/platform/limits/),
[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)
and [D1](https://developers.cloudflare.com/d1/platform/pricing/).
