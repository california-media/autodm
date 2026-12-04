# Deployment

Two pieces, one domain:

| Piece | Host | Address |
|---|---|---|
| Website (`apps/web/dist`) | Hostinger shared hosting (static files) | `https://app.<domain>` |
| API + worker (`infra`) | AWS: CloudFront → Lambda, SQS | `https://api.<domain>` |

The cron Lambda runs the daily maintenance and, every minute, the **comment check**. The comment check asks Instagram for new comments on accounts with an automation on, because Meta's comment notifications may not arrive before App Review. Comments already seen are skipped.

AutoDM's own deployment: website `https://autodm.voycell.com` (Hostinger subdomain of voycell.com, whose DNS is on Hostinger), API `https://api.autodm.voycell.com`, `COOKIE_DOMAIN=.autodm.voycell.com`, AWS region eu-north-1 (VOYCELL's account).

Both must sit under the **same registrable domain** so the login cookie (`Domain=.<domain>`) is first-party.

For the owner's step-by-step version, see [go-live-guide.md](go-live-guide.md). The helpers below shorten this runbook:

- `npm run golive:params -- --stage prod --file .env.production [--apply] [--replace-secrets]` checks the settings with the same rules the Lambdas use (template: `.env.production.example`), writes the SSM parameters, and prints the `cdk deploy` command and the next steps.
  - It refuses to replace production `TOKEN_ENCRYPTION_KEYS` or `BETTER_AUTH_SECRET` unless the old key is kept, or `--replace-secrets` is passed.
  - Values the stack doesn't pass, such as `SMTP_PORT` and `BILLING_ENABLED`, are checked but not deployed.
- `npm run golive:indexes -- --stage prod --file .env.production` creates the database indexes. Run it on every deploy: they stop duplicate replies and expire old data.
- `npm run golive:site -- --api https://api.<domain> --contact <email>` builds and zips the website for Hostinger, with your contact email on the legal pages.
- `npm run golive:check -- --api … --app … --file .env.production` runs the post-deploy checks. It reads the verify token from the file.

## One-time setup

1. **Atlas.** Create a free M0 cluster in the region closest to your users that offers M0. Use the **same AWS region** for the stack below.
   - Create a database user with a generated password.
   - Network access: Lambda runs outside a VPC and has no fixed IP, so allow `0.0.0.0/0` and rely on TLS plus the strong password. A VPC with NAT would give a fixed IP but costs ~$30+/month. IAM authentication (`MONGODB-AWS`) is the preferred later option; check whether your tier supports it.
2. **SSM parameters** (SecureString, in the stack's region):

   ```bash
   aws ssm put-parameter --type SecureString --name /autodm/dev/MONGODB_URI --value 'mongodb+srv://…'
   aws ssm put-parameter --type String       --name /autodm/dev/MONGODB_DB  --value 'autodm_dev'
   aws ssm put-parameter --type SecureString --name /autodm/dev/BETTER_AUTH_SECRET    --value "$(openssl rand -base64 32)"
   aws ssm put-parameter --type SecureString --name /autodm/dev/TOKEN_ENCRYPTION_KEYS --value "k1:$(openssl rand -base64 32)"
   aws ssm put-parameter --type SecureString --name /autodm/dev/SMTP_PASS             --value '<mailbox password>'
   # optional: GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
   ```

   Never reuse the local values from `.env.example`. To rotate `TOKEN_ENCRYPTION_KEYS`, put the new key first and keep the old one after it (`k2:…,k1:…`).
3. **Certificate.** In ACM **us-east-1**, request a certificate for `api.<domain>` and validate it via DNS.
4. **CDK bootstrap**, once per account and region: `npx cdk bootstrap` (run in `infra/`).
5. **Origin secret.** Generate one with `openssl rand -hex 24` and keep it in your password manager or CI secrets. It must not change casually: CloudFront and the Lambdas are deployed with the same value.

## Deploy the API

```bash
cd infra
STAGE=dev \
APP_ORIGIN=https://app.<domain> \
API_ORIGIN=https://api.<domain> \
COOKIE_DOMAIN=.<domain> \
ORIGIN_VERIFY_SECRET=<secret> \
API_DOMAIN_NAME=api.<domain> \
API_CERTIFICATE_ARN=arn:aws:acm:us-east-1:<account>:certificate/<id> \
ENABLE_SPIKE_ROUTES=true \
MAIL_FROM='AutoDM <no-reply@<domain>>' SMTP_HOST=smtp.hostinger.com SMTP_USER=no-reply@<domain> \
ENABLE_MOCK_PROVIDER=true \
npx cdk deploy
```

Outputs: `ApiDistributionDomain` (point DNS here), `ApiFunctionUrl` (direct URL, should return 403), `JobsQueueUrl`, `JobsDlqUrl`.

Then:

- **DNS.** Add a `CNAME` from `api` to the `ApiDistributionDomain` value.
- **Indexes.** Run `MONGODB_URI=… MONGODB_DB=autodm_dev APP_ORIGIN=… API_ORIGIN=… npm run db:indexes -w @autodm/core`.

## Meta developer dashboard settings

AutoDM uses **Instagram API with Unified Login** (Facebook Login for Business with a configuration). In a shared Meta app (VOYCELL), **only add**: never overwrite an existing webhook callback, data-deletion URL, privacy URL, or the app secret. Put **all four** of `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` and `META_LOGIN_CONFIG_ID` in SSM under the stage prefix: the API refuses to start with only some of them, and the CDK stack does not set any of them.

`META_APP_ID` and `META_APP_SECRET` are the **Meta app** ID and secret (App settings → Basic), not the legacy "Instagram app ID".

| Setting | Value |
|---|---|
| Instagram use case → API setup with Unified login → Configure your app → **Create new configuration** | Token expiration **Never**. Assets: the Instagram account only (no Pages, until the live test shows whether DMs arrive without them). Permissions: `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`. The configuration ID goes in `META_LOGIN_CONFIG_ID`. |
| Same page → Register a new redirect URL | `https://api.<domain>/v1/oauth/instagram/callback` |
| Webhooks (Instagram object) → Callback URL | `https://api.<domain>/webhooks/instagram` |
| Webhooks → Verify token | the value of `META_WEBHOOK_VERIFY_TOKEN` |
| Webhooks → Fields to subscribe | `comments`, `messages`, `messaging_postbacks` |
| Deauthorize callback URL | `https://api.<domain>/meta/deauthorize` |
| Data deletion request URL | `https://api.<domain>/meta/data-deletion` |
| Privacy policy URL | `https://app.<domain>/privacy` |
| Terms of service URL | `https://app.<domain>/terms` |

During the first live test, also confirm:
- a real comment arrives and the account page says "Comments are arriving";
- a DM or button tap arrives. Meta notes that accounts whose linked Facebook Page wasn't shared may not deliver `messages` webhooks.
- which id the deauthorize and data-deletion requests carry. With Facebook Login for Business this isn't documented, and AutoDM matches by Instagram account id.

## Instagram Login (no Facebook Page)

AutoDM can also connect accounts with **Instagram API with Instagram Login** (`graph.instagram.com`): people log in with Instagram only, with no Facebook Page. It runs next to Unified Login. Each account keeps using the login it was connected with, so `INSTAGRAM_LOGIN` only decides how **new** connections log in.

### 1. Meta dashboard (VOYCELL app, only add)

Use cases → Instagram → **API setup with Instagram login** tab:

| Setting | Value |
|---|---|
| Instagram app ID (top of the tab) | goes in `INSTAGRAM_APP_ID` |
| Instagram app secret (same place, click Show) | goes in `INSTAGRAM_APP_SECRET`. Never press Reset |
| Set up Instagram business login → Business login settings → **OAuth redirect URIs** | add `https://api.autodm.voycell.com/v1/oauth/instagram/callback` |
| Business login settings → **Deauthorize callback URL** | `https://api.autodm.voycell.com/meta/deauthorize` |
| Business login settings → **Data deletion request URL** | `https://api.autodm.voycell.com/meta/data-deletion` |
| Configure webhooks → Callback URL | `https://api.autodm.voycell.com/webhooks/instagram` |
| Configure webhooks → Verify token | the same value as `META_WEBHOOK_VERIFY_TOKEN` |
| Webhook fields to subscribe | `comments`, `messages`, `messaging_postbacks` |

Test accounts: App roles → Roles → Add people → **Instagram Tester**. Each tester accepts the invite in Instagram (instagram.com → Settings → Apps and websites → Tester invites → Accept).

### 2. Settings and deploy

Add to `.env.production` (leave `INSTAGRAM_LOGIN` out while testing; it defaults to `unified`):

```
INSTAGRAM_APP_ID=<Instagram app ID>
INSTAGRAM_APP_SECRET=<Instagram app secret>
```

Then, in this order:

1. `npm run golive:params -- --stage prod --file .env.production --apply` writes `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET` to SSM, like `META_APP_ID`. (Or just those two: `aws ssm put-parameter --type SecureString --name /autodm/prod/INSTAGRAM_APP_ID --value '…'`, and the same for `INSTAGRAM_APP_SECRET`.)
2. Run the `cdk deploy` command it prints. It carries `INSTAGRAM_LOGIN` when set; the stack sets `INSTAGRAM_LOGIN=unified` when it isn't. The app ID and secret are not in it: the Lambdas read them from SSM at cold start, so a later deploy can't drop them.

Put both values in SSM together: the API refuses to start with `INSTAGRAM_APP_ID` but no secret. The deploy can't check SSM, so it won't catch this.

### 3. Test before switching

Open `https://autodm.voycell.com/w/<workspace>/accounts?via=instagram` and click **Connect** (or **Reconnect**). Only that connection uses Instagram Login; every other Connect button still uses Unified Login. Then comment from a tester account and check that the reply and the DM arrive.

### 4. Switch everyone

First check that `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET` are in SSM (`aws ssm get-parameters-by-path --path /autodm/prod/ --query 'Parameters[].Name'`). The API refuses to start with `INSTAGRAM_LOGIN=instagram` and no `INSTAGRAM_APP_ID`, and the deploy can't check SSM for you.

Then set `INSTAGRAM_LOGIN=instagram` in `.env.production`, run `npm run golive:params -- --stage prod --file .env.production`, and run the `cdk deploy` command it prints. From then on, Connect uses Instagram Login. Accounts connected with Unified Login keep working and don't need to reconnect. A connection already started when the deploy lands finishes with the login it started with.

To switch back, set `INSTAGRAM_LOGIN=unified` (or remove the line) and deploy again. Keep `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET` in SSM while any account is connected with Instagram Login, or those accounts stop working.

## Deploy the website (Hostinger)

1. hPanel → Domains → create the subdomain `app.<domain>` and note its document root (e.g. `public_html/app`).
2. Build:

   ```bash
   VITE_API_URL=https://api.<domain> npm run build -w @autodm/web          # production
   VITE_API_URL=https://api.<domain> VITE_ENABLE_SPIKE=true npm run build -w @autodm/web   # spike build
   ```
3. Upload the **contents** of `apps/web/dist/` (including the hidden `.htaccess`) to the subdomain's document root with the hPanel File Manager or SFTP.
4. Enable SSL for the subdomain in hPanel.

`.htaccess` serves real files as-is, sends every other path to `app.html`, sets long-lived caching for `/assets/*`, and adds security headers and a CSP. The CSP allows the API origin and the inline theme script hash.

## Deploy spike runbook (Phase 1 exit check)

Prerequisites: everything above, with `ENABLE_SPIKE_ROUTES=true` on the stack and a spike build of the website.

1. Open `https://app.<domain>/spike` and click, in order: **API health**, **Set cookie**, **Read cookie**, **Queue ping**. Run Queue ping 10 times.
2. Run `curl -i <ApiFunctionUrl>v1/health`. Expect `403`.
3. Hard-refresh `https://app.<domain>/w/x/y`. Expect the app's "This page doesn't exist" page, not a Hostinger 404.
4. Cold start: wait 15+ minutes, click **API health**, and read `Init Duration` in the CloudWatch log for `AutoDm-dev-Api-ApiFunction…`.
5. **Login rate limiting per visitor.** Better Auth rate-limits by client IP. Behind CloudFront → Function URL, confirm which header carries the real visitor IP: send a request and check the Lambda log for Better Auth's warning "Rate limiting could not determine a client IP". If it appears, set `advanced.ipAddress.ipAddressHeaders` in `packages/core/src/auth/auth.ts` to a header the API sets itself from the verified CloudFront request (and strips from client input) before real users sign up. Otherwise every visitor shares one limit.
6. Record the results below, then redeploy with `ENABLE_SPIKE_ROUTES=false` and a production build.

### Results

| Check | Expected | Result | Date |
|---|---|---|---|
| Health via CloudFront | ✅ ok | | |
| Cookie present across subdomains | ✅ present | | |
| Direct Function URL | 403 | | |
| Deep link served by the SPA | app 404 page | | |
| Queue latency p50 over 10 pings | < 1500 ms | | |
| Queue latency max | — | | |
| API cold start (Init Duration) | — | | |
| Sign-in rate limit is per visitor (no "could not determine a client IP" warning) | ✅ | | |
