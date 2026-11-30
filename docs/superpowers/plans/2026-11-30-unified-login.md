# Switch Instagram to Meta's Unified Login

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** AutoDM connects Instagram accounts through "Instagram API with Unified Login", Meta's recommended setup and the only one getting new features. Everything after connecting stays unchanged.

**Why now:** the owner chose this on 2026-11-30, before going live. Switching later would mean a second App Review (the permission names differ) and every account reconnecting.

**Source facts** (Meta docs read 2026-11-30; URLs in the commit and follow-ups):
- **Login:** Facebook Login for Business with a configuration.
  - URL: `https://www.facebook.com/<v>/dialog/oauth?client_id=<META_APP_ID>&config_id=<CONFIG_ID>&redirect_uri=…&response_type=code&state=…`. There is no `scope` parameter; the configuration decides the permissions.
  - Creators log in with Instagram or Facebook. No Facebook Page is needed; a business portfolio is (it can be created during login).
- **Token:** `GET https://graph.facebook.com/<v>/oauth/access_token?client_id&client_secret&code&redirect_uri` returns a business-integration system-user token. It never expires by default, so there is nothing to refresh.
- **Accounts:** `GET /me/assigned_instagram_accounts?fields=id,username` lists them. That `id` equals the old Instagram-login `user_id`, so stored ids stay valid.
- **Host:** `graph.facebook.com` for everything. Paths use `/{ig-user-id}/…` (`messages`, `media`, `subscribed_apps`); public replies use `/{comment-id}/replies`.
- **Bodies:** private reply and DM bodies are unchanged (`recipient.comment_id` / `recipient.id`, `message.text`, `quick_replies`).
- **Webhooks:** the app's Instagram object, signed with the Meta app secret. Comment payloads may carry `comment_id` instead of `id`.
- **Permissions:** `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`.
- **Known limitation:** an account not linked to a Facebook Page may not deliver `messages` webhooks. Workaround: the configuration also requests the linked Page plus `pages_show_list`.

## Task 1: Unified Login adapter (TDD)

**Files:**
- `packages/core/src/providers/instagram/{instagram.ts,normalize.ts}` + tests
- `env.ts`, `registry.ts`
- `apps/api/src/golive/params.ts`
- docs: `env.md`, `go-live-guide.md`, `meta-app-review.md`, `capability-matrix.md`, `deployment.md`
- `.env.production.example`

**Interfaces:**
- **New env:** `META_LOGIN_CONFIG_ID`. All four Meta values (app ID, secret, verify token, config ID) or none. `META_GRAPH_VERSION` defaults to `v27.0`. `META_APP_ID` / `META_APP_SECRET` are now the **Meta** app's values (Settings → Basic).
- **Adapter behaviour:**
  - `refreshAccessToken` returns the same token with no expiry and makes no network call.
  - `revoke` is a no-op: access is removed in the client's Business settings.
  - `exchangeCode` connects the first assigned account and refuses when none was shared.

- [ ] Tests:
  - authorization URL;
  - code exchange plus account discovery;
  - nothing shared → refused;
  - sends, media and subscribe on `graph.facebook.com/{ig-user-id}`;
  - refresh makes no network call;
  - `comment_id` payload;
  - env needs all four values;
  - the catalog needs the config ID;
  - golive params require `META_LOGIN_CONFIG_ID`.
- [ ] Commit `feat: connect Instagram through Meta's Unified Login`.
