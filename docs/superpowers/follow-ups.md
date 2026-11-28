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
