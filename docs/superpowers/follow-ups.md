# Follow-ups and review rulings

The open backlog from each phase's final review: decisions made while the owner was away, and minor findings deferred to a later phase. Remove a line once it has been fixed.

## Phase 1 and 2 (deferred minors)

- Org metadata and logo are unbounded; membership lookups need projections.
- The OAuth callback without a session drops `next`.
- The Google button drops `next` and has no `errorCallbackURL`.
- The infra synth should refuse the mock provider on prod.
- Practice usernames share one namespace per stage.
- "Choose a plan" copy shows while Billing is still "Soon".
- AccountCard has a hardcoded 'Test Instagram' label.
- The 2FA backup step's close button does nothing.
- `aria-label` overrides visible text in menus.
- Settings validation messages are generic.
- A concurrent connect from the same workspace is reported as `account_in_use`.
- `auditQuery` is unused.
- Phase 5: `$vectorSearch` must be the first stage, so it needs a helper (`forOrg` prepends `$match`).
- Phase 7: account enumeration on sign-up; AES-GCM AAD; audit ip/userAgent.

## Phase 3 (events): final review, 2026-11-28

### Fixed (each with a test that failed first)

1. **Data deletion left data behind.** A Meta data-deletion request now deletes the account's comments, contacts, posts, practice messages and stored platform events.
2. **Settings guide could crash the API on AWS.** All three `META_*` values go in SSM, and they are the Instagram app ID and secret, not the Meta ones. Docs-only.
3. **Event sign-up failures were silent.**
   - `webhookSubscribed` and `lastError` are now stored on the account.
   - Temporary errors retry through the queue.
   - The daily cron retries permanent failures (`resubscribeMissingWebhooks`).
4. **Instagram's two account ids.**
   - `providerScopedId` (`/me` `id`) is stored next to `providerAccountId` (`user_id`).
   - Own replies are recognised by either id or by the username, so automations can't reply to themselves.
   - Deauthorize and deletion match either id.
   - Connect accepts both token-response shapes and any `account_type` casing, refuses a profile without `user_id`, and stores the permissions actually granted.
5. **Settings mistakes expired accounts.** Token refresh marks an account expired only when the platform refuses (non-retryable `ProviderError`); everything else is retried the next day.

### Rulings (declined review items)

Each line is the decision, the reason, and what it costs if wrong.

- **Facebook provider, rate limiter, outbox sweeper:** later phases (scope). Nothing is sent automatically yet, so there is nothing to rate-limit.
- **Spec §10.2 guards 3–4 (per-contact cooldown, global send caps):** Phase 4a, where sends start. If wrong: none until automations exist.
- **Narrowed `SocialProvider` interface:** kept. It has only the methods Phase 3 uses; later phases add methods with their features. If wrong: small interface churn.
- **DLQ behaviour under platform rate limits:** Phase 4a, which adds backoff on Instagram rate-limit errors. If wrong: a burst of rate-limited sends could land in the DLQ.
- **No `issued_at` freshness window on Meta `signed_request`:** Meta doesn't document one, and the HMAC check stops forgery. If wrong: a captured request could be replayed, but replaying only repeats a disconnect the user already asked for.
- **Live Instagram behaviour unverified:** covered by the deploy spike, which is blocked on owner accounts. If wrong: real connect fails until a fix after the spike.
- **Phase 2 code paths raised in the review:** already handled in Phase 2's own review.
- **Legal page sufficiency:** needs a lawyer's read before launch; copy is a starting point.
- **Instagram CDN thumbnail URLs expire:** posts re-sync on connect. Periodic re-sync comes with Phase 4a's post picker. If wrong: broken thumbnails on old posts.

### Deferred minors

- Contact `firstSeenAt`/`source` can be wrong with out-of-order events (use `$min`).
- Webhook dedupe key is not namespaced by account.
- `ProcessResult` lacks `isOwn` (Phase 4a needs it).
- Graph error status is passed through as an HTTP status (should map to 502).
- Webhook ingestion is sequential (no batch insert).
- Practice composer `postId` gets stuck if posts arrive late.
- Account page:
  - shows an infinite skeleton on a bad id;
  - doesn't show sync errors;
  - says "Test Instagram" hardcoded.
- Account detail polling: no cursor, and posts are polled along with comments.
- Reconnect has no error or pending state.
- No rate limit on practice comments.
- Stale `lastError` on reconnect (partly fixed: a successful event sign-up clears it).
- Legal copy: the "someone else's AutoDM messaged you" section; 12-month retention is not implemented.
- No UI hint yet when `webhookSubscribed` is false.

## Phase 4a (automations): final review, 2026-11-30

### Fixed (each with a test that failed first)

- **I1:** a follower-check button message that couldn't be sent no longer leaves the run waiting. The run ends there, so later unrelated messages get nothing.
- **I2:** waiting runs now end properly:
  - a typed reply counts as a tap only within 24 h of the button;
  - a button tap works for up to 7 days;
  - the daily cron expires runs that waited longer;
  - deleting an automation cancels its waiting runs.
- **I3:** the 25-step budget resets on each tap, so a person who follows after several taps still gets the content.
- **I4:** on the queue's last attempt (or the local queue's only one), a run whose step keeps failing is marked failed (`gave_up`) instead of staying "Running".
- **I5:** reconnecting an account re-links its automations (`accountRef`). The editor shows "Choose an account" when the saved account is gone.
- **I6:** Pause/Resume no longer mark unsaved edits as saved. The Settings tab stays mounted, so switching tabs keeps edits.
- **M1 (re-graded):** the run log says why a run stopped.
- **M10 (re-graded):** the message plus its link must fit Instagram's 1000-character limit.
- **M4 (re-graded):** a run that sent nothing releases the "once per person per post" cooldown, so testers can try again. The old index is retired automatically.

### Rulings (declined review items)

Each line is the decision, the reason, and what it costs if wrong.

- **Verify during the live Instagram test:**
  - whether private replies accept quick-reply buttons;
  - whether a commenter's id equals their messaging id.

  If either fails, the follower check breaks on real Instagram. Typed replies still resume within 24 h. Fallback if needed: tell people to "reply YES" in the prompt.
- **"List replies" check before re-sending a public reply stuck in `sending`:** needs the real API (live test). If wrong: a rare duplicate public reply after a crash.
- **Human takeover via echoes, opt-out keywords, follow-up cancellations:** Phase 5, which is parked. If wrong: the bot can still answer while the creator replies by hand, but only within the 24 h typed-reply window or on a button tap.
- **Comments from other accounts connected to the same workspace:** deferred. If wrong: two connected accounts could trigger each other's automations.
- **No per-contact limit on taps:** the hourly DM rate limit bounds it. If wrong: someone tapping repeatedly gets repeated nudges.
- **Ordering by creation time instead of a priority field;** overview counts every run: kept.

### Deferred minors

- **Run log wording:** "Skipped: …" doesn't name the step; a typed reply is logged as "They tapped the button".
- **"Create and turn on":** if activation fails, the new draft's id is lost and a retry creates another draft.
- **Retried private reply after a crash:** calls Instagram again, and its "already replied" error fails the run. Treat that error on a `sending` step as sent.
- **Run lease:** isn't renewed per node and equals the worker timeout. Renew it if the timeout grows.
- **Keyword matching:** has no word boundaries ("hi" matches "this"; excluding "no" blocks "know"). Accents and other marks are always stripped. The owner's call.
- **List and overlaps:** both use the draft's form and account, not the live version.
- **Two simultaneous activations:** the second one returns a 500 (duplicate version number).
- **Editor accessibility:**
  - radio groups have no accessible names;
  - "Draft saved" and validation summaries aren't announced;
  - focus doesn't move to the first error.
- **Nits:**
  - `finish()` uses `new Date()` instead of `deps.now`;
  - a `missing_step` on resume skips `stats.failed`;
  - the `opts` ternary in `worker.ts` is dead code.
- **Web bundle:** the main chunk is 187 KB gzip against a 200 KB budget (existing framework code).

## Go live on Instagram: before Meta App Review

- `/privacy` must name Instagram and list the Instagram data stored (profile, posts, comments, messages sent), why, and for how long.
- Automate the 12-month retention `/privacy` promises: a daily job deleting older comments, contacts and outbox items.
- Live-test checks:
  - which error a non-tester's private reply really returns (`not_approved`, or "can't receive messages");
  - that data-deletion and deauthorize requests verify with the Meta app secret (Unified Login);
  - quick-reply buttons in private replies;
  - commenter id equal to messaging id;
  - which id the deauthorize callback carries;
  - the "already replied" error text;
  - whether comment webhooks arrive for testers on a Live app with Standard Access.

  Fallback if they don't arrive: comment polling.

## Go live on Instagram: final review, 2026-11-30

### Fixed (each with a test that failed first)

- **I1:** with billing off, connecting an account isn't limited to one trial per account.
- **I3:** after deploying, the steps now include `golive:indexes` and the api CNAME record.
- **I4:**
  - `--stage` accepts only `dev` or `prod`;
  - `--apply` refuses to replace production encryption keys (unless the old key is kept) or the sign-in secret, unless `--replace-secrets` is passed;
  - nothing is written if any check refuses.
- **I5:**
  - `golive:site` requires `--contact`;
  - `golive:check` fails on the placeholder contact email;
  - `golive:check` reads the verify token from the settings file (it no longer goes into shell history).
- **M1 (re-graded):** Instagram's busy-traffic codes 80002, 80006 and 1200 are retried, not failed.
- **M2 (re-graded):** documented codes are checked before the "already replied" text match, and "already replied" counts as done only for private replies. A private reply refused for its window says "the comment is older than 7 days".
- **M4 (re-graded):** accounts whose comment sign-up never ran get a "Try again" button and are picked up by the daily retry. The card also asks "is your account public?".

### Doc fixes

- **I2:** the reviewer instructions now use a separate tester Instagram account and say honestly that only testers receive DMs before approval.
- **I6:** the App Review text no longer claims a "stop" opt-out.
- **M9:**
  - the guide no longer says to create `api` as a Hostinger subdomain;
  - AWS access goes through an IAM user, never root;
  - the Lambda concurrency request is included;
  - the guide states the open question about comment webhooks.
- **M11:** wording fixed.
- **M3:** the runbook no longer claims "exactly as the Lambdas will".

### Rulings

Each line is the decision, the reason, and what it costs if wrong.

- **Manual `cdk deploy` with an IAM user instead of the spec's GitHub Actions OIDC:** the owner has no repository host yet. Revisit when the code moves to GitHub. If wrong: long-lived deploy keys exist until then.
- **"Stop" opt-out handling for DMs:** Phase 5 (parked). The App Review text no longer claims it.

### Deferred minors

- **Health card:**
  - a comment more than 30 days old shows "No comments received yet";
  - the "access lasts until" line also shows for expired accounts;
  - a failed retry gives no feedback;
  - the `not_approved` copy says "messaging" even for public replies.
- **Errors:** `resubscribeAccount` doesn't log non-provider errors.
- **Performance:** the account page sorts comments by `receivedAt`, which has no index.
- **Tests:**
  - no "member gets 403" test for resubscribe;
  - the error fixtures are made up, not recorded from Meta.
- **Legal copy:** the landing page and Terms still describe trial expiry while billing is off.
- **Already-replied stop:** a gated private reply that hits "already replied" stops the run, so the commenter's tap is ignored (rare: needs a crash between send and record).
- **Params checker gaps:**
  - it doesn't require `MAIL_FROM`;
  - it accepts a certificate outside us-east-1;
  - inline `# comments` stay inside values;
  - `META_GRAPH_VERSION` on the deploy line isn't read by the stack.

## Meta "Unified login" (seen in the VOYCELL dashboard, 2026-11-30)

Meta's dashboard says "API setup with Unified login" is the recommended setup and the only one that gets new features. "API setup with Instagram login", which AutoDM uses, "still works, but it's now legacy". No shutdown date is announced.

Unified login is built on Facebook Login for Business. It uses a configuration with Instagram assets, never-expiring system-user tokens and Facebook-login permission names (`instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`).

- **Superseded 2026-11-30:** the owner chose to switch before going live. AutoDM now uses Unified Login (branch `unified-login`).
- **Verify during the live test:**
  - the comment webhook's id field (`id` or `comment_id`; both are handled);
  - `messages` webhooks for accounts whose Facebook Page wasn't shared;
  - `quick_replies` on `graph.facebook.com`;
  - `is_user_follow_business` with a business-integration token;
  - what the deauthorize and data-deletion callbacks carry under Facebook Login for Business (not documented). AutoDM matches by Instagram account id; the client can also remove AutoDM under Business settings → Integrations.

## Unified Login switch: final review, 2026-11-30

### Fixed (each with a test that failed first)

- **I1:** every Instagram account shared on Meta's screen is connected. One that belongs to another workspace doesn't block the rest.
- **I2:**
  - the login's system-user id is stored (`providerTokenOwnerId`) and matched by deauthorize and data deletion;
  - a deletion request that matches nothing is recorded as `not_found`, and the status page says so instead of "deleted".
- **I3:**
  - disconnect unsubscribes the account (`DELETE /{ig-user-id}/subscribed_apps`; verify live);
  - the data-deletion page and the disconnect dialog say where to remove AutoDM (Business settings → Integrations → Connected apps).
- **I4:** the guide's "golden rule" for VOYCELL: only add, and stop and ask if a field already has a value. The Instagram webhook is expected to be empty. Don't reset the shared app secret, and leave VOYCELL Live.
- **I5:** decided: the login configuration takes no Facebook Pages and no `pages_show_list` for now. The live test checks whether DMs and taps arrive without them.
- **M2:** "No Instagram account was chosen" gets its own connect result.
- **M3:** a renewal attempt on a Unified token is retried (never falsely "refreshed").
- **M4:** the catalog test checks that Instagram is unavailable without the configuration id.
- **M1, M5, M7:** fixed stale docs and the template.
- **Recommendation adopted:** `appsecret_proof` on every Graph call. Profile name and picture are fetched separately, with a fallback, and `assigned_instagram_accounts` asks only for `id,username`.

### Deferred

- **M6:** stored scopes are the requested ones, not the granted ones (nothing reads them yet).

## VOYCELL login configuration (2026-11-30)

The owner created the Unified Login configuration from Meta's fixed template, "Instagram API (Unified Login)". It can't be edited.
- It asks for **Instagram accounts and Ad accounts**.
- Its permissions include `ads_management`, `ads_read` and `instagram_content_publish`, which AutoDM doesn't use.

That's fine for testing (Standard Access), but before App Review or real customers:
- create a custom Facebook Login for Business configuration with only the Instagram account asset and `instagram_basic`, `instagram_manage_comments` and `instagram_manage_messages`;
- check that the Unified Login page accepts it as "compatible";
- switch `META_LOGIN_CONFIG_ID` to it.

Reason: creators without an ad account may be blocked, and every extra permission must be justified in App Review.

## Live test 2026-11-30 (unified-login)

- **Done:** a DM refused with `messages_access_off` sets `messagesBlockedAt` on the account. The account page shows how to switch messages on, how many people are waiting, and a "Check again" button (read-only `GET /{ig}/conversations`). When messages work (that check, or the next message that goes through), the warning clears and the missed messages are sent again (runs failed with `messages_access_off`, comments up to 7 days old).
- **Done:** "Send again" on failed runs in Recent runs (managers; up to 7 days; not for broken runs such as `too_many_steps`). Steps already sent aren't repeated. The once-per-person-per-post mark stays, so the person isn't answered twice.
- **Open:** Meta kept answering `(#200) … disabled access to Instagram Direct Messaging` for californiamediallc although the owner says "Allow access to messages" is on. Next: toggle off/on on that account, reconnect, then "Check again".

## Live site check 2026-12-04 (autodm.voycell.com)

- **Taps depend on the Instagram account, not the hosting.**
  - @californiamedia received comments, DMs and button taps on the cloudflare test.
  - @californiamediallc has only ever received comments, both on cloudflare and live.
  - For @californiamediallc, Meta confirms the subscription (comments, messages, messaging_postbacks) but never sends messages or postbacks, and `GET /{ig}/conversations` returns an empty list.
  - This matches Meta's Unified-login note: an Instagram account shared without its linked Facebook Page "might not receive messages or other webhook notifications that require instagram_manage_messages."
  - **Open:** Meta's documented workaround is a second login configuration that shares the Page (with `pages_show_list`, and Advanced Access for customers without a role on the app). The alternative is Instagram Login (branch `instagram-login`).
- **Fixed:** the live server was missing `INSTAGRAM_APP_SECRET`, which the cloudflare test had. It is now in SSM, and a signed test notification is accepted with either secret.
