# Verification: checking generated guides against real sources

We took four guides the live pipeline generated (saved in the database on Dec 6–7, 2026, model `kimi-k3`) and checked their important claims two ways:

- **Docs:** each claim against the provider's current official pages, quoted word for word.
- **Probes:** real HTTP requests to each guide's OAuth endpoints with a fake `client_id`, to see whether the endpoint exists and how it answers.

We did **not** create real OAuth apps or run a full sign-in. That needs provider accounts and, for Mercury, approval first. "Tested" below means a probe, not a completed flow.

The four apps cover different kinds of setup:

| App | Why it's in the sample | Guide difficulty |
|---|---|---|
| GitHub | Self-serve, no review, but new token rules start in Jan–Feb 2027 | 1 |
| Box | Self-serve, plus enterprise admin approval and a listing review | 2 |
| Slack | Easy to set up, strict and slow Marketplace review | 3 |
| Mercury | No self-serve console: a partner application and approval come first | 3 |

## Results

| App | Claims checked | Correct | Wrong | Incomplete or misleading | Couldn't verify |
|---|---|---|---|---|---|
| GitHub | 11 | 9 | 2 | 0 | 0 |
| Box | 12 | 9 | 0 | 2 | 1 |
| Slack | 12 | 5 | 5 | 1 | 1 |
| Mercury | 11 | 9 | 1 | 0 | 1 |
| **Total** | **46** | **32 (70%)** | **8** | **3** | **3** |

**In short:** where the guide was written from official pages (GitHub, Box, Mercury), almost every claim held. The errors cluster in Slack, whose main setup steps were written from a community blog post.

## GitHub (guide `8c8a59fc-bcbc-4d29-8a1b-1a2dd0ad4463`)

| Claim | Result | Evidence |
|---|---|---|
| Access tokens expire after 8 h; refresh tokens after 6 months unused | ✅ Correct | [authorizing-oauth-apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps): "The access token expires after eight hours, and the refresh token expires after six months without use." |
| New apps must support expiring tokens from Jan 5, 2027 | ✅ Correct | Same page, plus a [changelog post dated Dec 4, 2026](https://blog.github.com/changelog/2026-12-04-require-expiring-user-tokens-for-new-github-apps-and-oauth-apps-ga-ga/). Only new registrations are affected. |
| Callback URLs with `#` rejected from Feb 1, 2027 | ✅ Correct | Same page, plus a [changelog post dated Nov 30, 2026](https://blog.github.com/changelog/2026-11-30-deprecating-redirect-uri-fragments-for-oauth-and-github-apps/) |
| Up to 10 callback URLs | ✅ Correct | [creating-an-oauth-app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app): "You can enter up to 10 callback URLs." |
| PKCE supported, S256 only | ✅ Correct | "Must be `S256` - the `plain` code challenge method is not supported." |
| `offline_access` is a scope | ✅ Correct | [scopes page](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps). It switches on expiring tokens rather than granting a permission. |
| Device flow supported | ✅ Correct | It must first be switched on with "Enable Device Flow" |
| Marketplace: 200-user minimum for paid OAuth apps, verified publisher org | ✅ Correct | The docs say "should have a minimum of 200 users": a guideline, not a hard rule |
| Authorize URL `github.com/login/oauth/authorize` | ✅ Correct (probed) | A fake `client_id` redirects to GitHub sign-in with the request kept in `return_to` |
| Blocker: "Tenth token per user revokes an older token" | ❌ Wrong | The limit is 10 tokens per user/app/scope, so the **11th** token revokes one. The revoked token is the oldest never-used one, or else the least recently used. |
| Token URL check: `not_found` | ❌ Wrong (our checker) | The URL is correct. GitHub answers **any** request with a bad client with `404 {"error":"Not Found"}`, while a truly wrong path returns an HTML 404 page. `verify.py` treats every 404 as a wrong URL. |

## Box (guide `ab0b52b9-ebca-4128-8338-28547aebf7fc`)

| Claim | Result | Evidence |
|---|---|---|
| "New App" → "User" → "Create" | ✅ Correct | [oauth2-setup](https://developer.box.com/guides/authentication/oauth2/oauth2-setup) |
| App type is permanent | ✅ Correct | "Once you create an OAuth 2.0 app, you cannot change it to Server Authentication" |
| Redirect URIs: HTTPS, or HTTP only for localhost; several allowed; leaving out `redirect_uri` with several configured gives `redirect_uri_missing` | ✅ Correct | oauth2-setup and [without-sdk](https://developer.box.com/guides/authentication/oauth2/without-sdk) |
| Authorization code valid for 30 seconds | ✅ Correct | "valid for 30 seconds and must be exchanged … before expiration" |
| Access token lasts 3600 s | ✅ Correct | Shown as `expires_in: 3600` in the example response, not stated in prose |
| Authorize and token URLs | ✅ Correct (probed) | Authorize with a fake client shows Box's page with `invalid_client`. Token answers `400 invalid_client`. Both are real. |
| Unpublished apps may need admin enablement; "Enablement" tab emails the Primary Admin | ✅ Correct | [platform-app-approval](https://developer.box.com/guides/authorization/platform-app-approval). Applies only when the enterprise turned on "Disable unpublished apps by default". |
| Listing supports only OAuth 2.0 apps; no review time stated | ✅ Correct | [integrations](https://developer.box.com/guides/applications/integrations): "as soon as possible", with no number |
| All 6 scope names exist | ✅ Correct | [scopes](https://developer.box.com/guides/api-calls/permissions-and-errors/scopes) |
| Refresh tokens: "Yes" | ⚠️ Incomplete | Leaves out the rule developers hit: **valid 60 days, single use, replaced on every refresh**. If a user is idle for 60 days, they must reauthorize. |
| Scope `manage_app_users` listed for an OAuth User app | ⚠️ Misleading | The docs say it "only applies to server-side authenticated (JWT) applications" |
| PKCE: "contact provider" | ❓ Couldn't verify | No Box page we read mentions PKCE. The guide's "contact provider" is the right answer. |

## Slack (guide `3c9b6b7f-7b52-4c38-8335-da9faa6eff7e`)

| Claim | Result | Evidence |
|---|---|---|
| Marketplace needs 10+ active workspaces (active in past 28 days) | ✅ Correct | [review guide](https://docs.slack.dev/slack-marketplace/slack-marketplace-review-guide) |
| Preliminary review up to 10 business days; functional review up to 10 weeks | ✅ Correct | The 6-week figure applies only to *published* apps resubmitting changes |
| Demo video and test credentials required | ✅ Correct | Same page |
| Authorize URL and `oauth.v2.access` | ✅ Correct (probed) | Token endpoint answers `{"ok":false,"error":"invalid_code"}`, so it's real |
| Published config is locked; changes need resubmission | ✅ Correct | Endpoint changes need resubmission but no new video |
| Step 1 button: "Create an App" | ❌ Wrong | The current label is **"Create New App"**. The guide copied it from a [dev.to post](https://dev.to/steckdev/setting-up-nodejs-integration-to-slack-using-oauthslack-3b3d). |
| Scope `chat:write:bot` | ❌ Wrong | [chat.write](https://docs.slack.dev/reference/scopes/chat.write): "`chat:write` replaces both `chat:write:user` and `chat:write:bot`" |
| Scope `read` | ❌ Wrong, and harmful | The review guide lists `read` among legacy scopes a submission **must not** request. Following the guide would get the app rejected. |
| Token expiry / refresh: "contact provider" | ❌ Wrong | [Token rotation](https://docs.slack.dev/authentication/using-token-rotation) exists: 12-hour access tokens plus refresh tokens, and **it can't be turned off once on**. |
| PKCE: "contact provider" | ❌ Wrong | [`oauth.v2.access`](https://docs.slack.dev/reference/methods/oauth.v2.access) takes `code_verifier`. It's switched on per app with `pkce_enabled`, which can't be undone. |
| "Installable on any workspace before listing" | ⚠️ Incomplete | True, but only after **Manage Distribution → "Activate Public Distribution"**, which needs HTTPS URLs. The guide never includes this step, so a developer who follows it can install only on their own workspace. |
| Authorize URL probe | ❓ Inconclusive | Slack's page renders in JavaScript, so a plain request can't tell a bad client from a good one |

## Mercury (guide `cb9e070a-6723-4c41-b650-84a56b4ef9a2`)

| Claim | Result | Evidence |
|---|---|---|
| OAuth access requires prior approval, via mercury.com/partnerships#form | ✅ Correct | [integrations-with-oauth2](https://docs.mercury.com/docs/integrations-with-oauth2): "OAuth access to Mercury's API requires prior approval." |
| After approval: send redirect URIs, legal links, logo and a **GPG public key**; get client ID/secret plus a sandbox test client | ✅ Correct | Same page |
| Authorize URL `oauth2.mercury.com/oauth2/auth` | ✅ Correct (probed) | Fake client → `invalid_client: The requested OAuth 2.0 Client does not exist` |
| Token URL `oauth2.mercury.com/oauth2/token` | ✅ Correct (probed) | Fake code → `401 invalid_client`. Also in [obtainaccesstoken](https://docs.mercury.com/reference/obtainaccesstoken) and in the provider's `/.well-known/openid-configuration`. |
| Only scopes: `read`, `offline_access` | ✅ Correct | [start-oauth2-flow](https://docs.mercury.com/docs/start-oauth2-flow) |
| Access token 1 h; refresh token 720 h, single use, needs `offline_access` | ✅ Correct | [obtain-the-tokens](https://docs.mercury.com/docs/obtain-the-tokens) |
| PKCE S256 supported; `state` at least 8 characters | ✅ Correct | startoauth2flow reference |
| Conflict: `redirect_uri` vs `redirect_url` | ✅ Correct, a real conflict in Mercury's docs | The reference and the token endpoint use `redirect_uri`; the prose guide says `redirect_url`. The guide flagged the conflict and recommended `redirect_uri`, which is right. |
| "Approval timelines vary"; no fixed time | ✅ Correct | No timeline is published anywhere |
| Blocker and step 5 warning: "Mercury's docs do not publish the token endpoint URL" | ❌ Wrong | It's published on the reference page, and the guide states the same URL itself. The guide contradicts itself. |
| Token request authenticates with HTTP Basic | ❓ Missing from the guide | The reference says to authenticate "using your client_id as the username and client_secret as the password". The guide doesn't say; we did not test which methods Mercury accepts. |

## What we learned

1. **Where a claim came from predicts whether it's right.** Claims from official docs were correct almost every time. All 5 Slack errors trace back to a community post or to official pages the pipeline never read. Slack moved its docs from `api.slack.com` to `docs.slack.dev`, and the research searches apparently didn't find the new pages.
2. **A quote check proves a sentence exists, not that it's still true.** "Click 'Create an App'" really is in the dev.to post, so the code check passed it. The check works as designed, but it doesn't catch outdated sources.
3. **"Not documented" was our weakest kind of claim.** 3 of the 8 errors say something is missing or unknown (Mercury's token URL, Slack PKCE, Slack token expiry) when it's documented on a page the agent didn't read. "Contact provider" is meant to be the honest fallback, but here it hid answers that were available.
4. **A 404 doesn't always mean a wrong URL.** GitHub returns a JSON 404 for a bad client. A probe with a fake `client_id` is a better test: if the provider answers `invalid_client`, the endpoint is real (Box, Mercury).
5. **Finding a scope name in the docs doesn't make it valid.** `chat:write:bot` and `read` are on official Slack pages, as replaced or banned scopes, so the scope check passed them. `channels:read` is valid, but it failed the check because it wasn't on any page the pipeline read.
6. **The model is good at spotting conflicting sources.** It caught Mercury's `redirect_uri`/`redirect_url` inconsistency and GitHub's old-vs-new token-expiry claims, and its advice in both cases was right.

## What this changes

| Problem | Fix | Status |
|---|---|---|
| GitHub token URL marked `not_found` | Count a JSON error body (`invalid_client`, `{"error":…}`) as "endpoint exists"; probe with a fake `client_id` | Open |
| Outdated community steps beat official docs (Slack) | Include `docs.slack.dev`-style moved domains in the official-domain list; don't allow a console step to cite only a community source when an official page covers the same step | Open |
| Wrong "not documented" claims | Before writing "contact provider", run one follow-up search for that field (PKCE, token expiry, token URL) | Open |
| Replaced or banned scopes pass the check | Flag scopes whose source sentence contains "deprecated", "legacy", "replaces" or "must not" | Open |
| Missing "turn on public distribution" step | Add the rule: if `works_before_approval` says "any workspace", the steps must include how to allow other workspaces | Open |
| Labels in the UI | Rename `verified` to `official`: none of these guides were tested end to end | Open |

## What we could not verify

- **A full OAuth flow for any provider.** We had no test apps, and Mercury issues credentials only after approval.
- **Real review times.** We checked Slack's 10 weeks, Box's "as soon as possible" and Mercury's "varies" against the published docs only. One developer reported Slack taking 4 months ([source cited in the guide](https://www.getqevo.com/blog/slack-app-review)), and we couldn't confirm it.
- **Box PKCE support.** The docs we read don't mention it.
- **Console screens.** All UI labels were checked against docs text, not a logged-in console, so a console redesign could make them stale even where the docs agree.
