# Social platform capability matrix

What each platform's **official** API allows. The product shows unsupported features as unavailable and never fakes them. Source: spec §9.2, researched 2026-11-28.

Legend: ✅ official and available · ⚠️ restricted (approval, paid, regional or conditional) · ❌ not available via official API · 🔍 to verify at the start of that provider's phase.

| Capability | Instagram (Unified Login) | Facebook Page / Messenger | WhatsApp Cloud API | YouTube Data API | TikTok | LinkedIn | X |
|---|---|---|---|---|---|---|---|
| OAuth connect | ✅ | ✅ | ⚠️ Embedded Signup needs Tech Provider onboarding | ✅ Google OAuth | ⚠️ partner approval 🔍 | ⚠️ Community Management API approval | ⚠️ paid tier |
| List posts/videos | ✅ | ✅ | ❌ n/a | ✅ | ⚠️ 🔍 | ⚠️ organization pages only | ⚠️ |
| Real-time comment events | ✅ `comments`, `live_comments` webhooks | ✅ Page `feed` webhook | ❌ n/a | ❌ none, polling only | ⚠️ 🔍 | ⚠️ 🔍 | ⚠️ higher tiers |
| Public reply to a comment | ✅ | ✅ | ❌ | ✅ `comments.insert` (50 quota units) | ⚠️ 🔍 | ⚠️ | ⚠️ |
| Private reply to a commenter | ✅ one per comment, within 7 days (Live: during the broadcast only) | ✅ one per comment, within 7 days | ❌ | ❌ | ❌ 🔍 | ❌ | ❌ |
| Message inside the window | ✅ 24 h after the person's last message | ✅ 24 h | ✅ 24 h customer-service window | ❌ no DMs | ⚠️ regional/partner 🔍 | ❌ | ⚠️ paid |
| Message outside the window | ⚠️ `HUMAN_AGENT` tag, 7 days, human-sent only, needs approval | ⚠️ message tags, approval | ⚠️ approved templates only, paid per message | ❌ | ❌ | ❌ | ⚠️ |
| Incoming message events | ✅ | ✅ | ✅ | ❌ | ⚠️ 🔍 | ❌ | ⚠️ |
| Follow status | ⚠️ `is_user_follow_business`, **only after the person messages or taps a button (consent)** | ❌ | ❌ n/a | ❌ subscriber lists show public subscriptions only, so treated as unavailable | ❌ | ❌ | ⚠️ costly lookups |
| Delivery / read receipts | ⚠️ read (`messaging_seen`) 🔍 | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Ad comments | 🔍 | 🔍 | ❌ | ❌ | ❌ | ❌ | ❌ |

## Notes

- **Instagram rate limits.** Meta publishes per-account limits on its messaging rate-limit page. Secondary sources cite about 750 private replies per hour per account and about 100 text sends per second; "200 DMs per hour" is not an official Meta figure. Confirm the numbers in Phase 3 and record them below. The engine queues anything over the limit and never drops it.
- **YouTube quota.** The default is 10,000 units per day per Google Cloud project, shared by all customers. At 50 units per reply that is roughly 200 replies a day platform-wide until Google approves an increase.
- **Login (2026-11-30).** AutoDM uses **Instagram API with Unified Login**: Facebook Login for Business with a configuration, `graph.facebook.com`, and never-expiring business-integration tokens. Meta calls "Instagram API with Instagram Login" legacy, and new apps can't set it up. Sources: [migration guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide), [Unified Login authentication](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication), [private replies](https://developers.facebook.com/documentation/instagram-platform/private-replies).
- **Access stages (checked 2026-11-30).**
  - Before App Review (Standard Access), the Instagram API only works with Instagram accounts that have a role on the Meta app (testers).
  - Private replies and messages to ordinary commenters need **Advanced Access**, which requires App Review and Business Verification.
  - Meta sends comment webhooks only to apps in **Live** mode. Its docs also list Advanced Access for comment webhooks, so confirm during the live test whether testers' comments arrive before approval.
  - Sources: [webhooks](https://developers.facebook.com/docs/instagram-platform/webhooks), [comment moderation](https://developers.facebook.com/docs/instagram-platform/comment-moderation), [App Review](https://developers.facebook.com/docs/instagram-platform/app-review).
- **Order of work.** Instagram → Facebook → WhatsApp → YouTube. TikTok, LinkedIn and X stay "Coming soon", with the reason shown, until access is approved.

## Verification log

Fill in when each provider's phase starts: official doc links checked, the date, and any cell that changed.

| Provider | Checked on | Official docs | Changes |
|---|---|---|---|
| Instagram | 2026-11-30 (Unified Login switch) | [Unified Login authentication](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication), [Private replies](https://developers.facebook.com/documentation/instagram-platform/private-replies), [Webhook examples](https://developers.facebook.com/documentation/instagram-platform/webhooks/examples) | Implemented against the docs: `facebook.com/<v>/dialog/oauth` with `config_id` → `graph.facebook.com/<v>/oauth/access_token` (never-expiring business-integration token) → `/me/assigned_instagram_accounts`; `/{ig-user-id}/media`, `/{comment}/replies`, `/{ig-user-id}/messages` (`recipient.comment_id` / `recipient.id`, quick replies), `/{igsid}?fields=is_user_follow_business`, `/{ig-user-id}/subscribed_apps`. Every call carries `appsecret_proof`. Graph version `META_GRAPH_VERSION` (default `v27.0`). **Not yet verified live.** |
| Facebook | — | — | — |
| WhatsApp | — | — | — |
| YouTube | — | — | — |
| TikTok | — | — | — |
| LinkedIn | — | — | — |
| X | — | — | — |
