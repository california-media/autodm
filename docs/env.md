# Environment variables

The API validates its environment at startup (`packages/core/src/env.ts`). Anything missing or malformed stops the process with a message naming the variable and the reason. Values are never printed.

A test (`packages/core/src/env.docs.test.ts`) fails if a variable the code validates is missing from this page.

## API and worker (`apps/api`)

| Variable | Required | Default | Example | Where it is set |
|---|---|---|---|---|
| `NODE_ENV` | no | `development` | `production` | `.env.local`; Lambda env (CDK sets `production`) |
| `STAGE` | no | `local` | `dev`, `prod` | `.env.local`; Lambda env (CDK) |
| `APP_VERSION` | no | `0.0.0-dev` | `2026.11.28-7d2e005` | Lambda env (CI, later) |
| `APP_ORIGIN` | yes | — | `https://app.example.com` | `.env.local`; Lambda env (CDK) |
| `API_ORIGIN` | yes | — | `https://api.example.com` | `.env.local`; Lambda env (CDK) |
| `COOKIE_DOMAIN` | no; set it on deployed stages | unset (host-only cookies) | `.example.com` (leading dot required) | Lambda env (CDK) |
| `MONGODB_URI` | yes | — | `mongodb+srv://user:pass@cluster/...` | `.env.local`; **SSM** `/autodm/<stage>/MONGODB_URI` |
| `MONGODB_DB` | no | `autodm` | `autodm_dev` | `.env.local`; SSM `/autodm/<stage>/MONGODB_DB` |
| `LOG_LEVEL` | no | `info` | `debug` | `.env.local`; Lambda env |
| `QUEUE_DRIVER` | no | `inline` | `sqs` | `.env.local`; Lambda env (CDK sets `sqs`) |
| `COMMENT_POLL_SECONDS` | no | `0` (off) | `30` | Local server only: check connected accounts for new comments every N seconds, for while Meta isn't sending comment notifications yet (before App Review). Deduplicated with webhooks. | `.env.local` |
| `SQS_QUEUE_URL` | when `QUEUE_DRIVER=sqs` | — | `https://sqs.eu-central-1.amazonaws.com/123/AutoDm-dev-Api-Jobs` | Lambda env (CDK) |
| `ORIGIN_VERIFY_SECRET` | when `STAGE` is `dev` or `prod` | — | 32+ random characters | Lambda env (CDK, from the deploy-time variable below) |
| `ENABLE_SPIKE_ROUTES` | no | `false` | `true` | `.env.local`; Lambda env (CDK) |
| `BETTER_AUTH_SECRET` | yes | — | 32+ random characters (`openssl rand -base64 32`) | `.env.local`; **SSM** `/autodm/<stage>/BETTER_AUTH_SECRET` |
| `TOKEN_ENCRYPTION_KEYS` | yes | — | `k1:<base64 of 32 random bytes>` (first entry is the active key; keep old keys listed after it to decrypt older tokens) | `.env.local`; **SSM** |
| `MAIL_DRIVER` | no | `dev` | `smtp` | `dev` stores emails in the local test inbox and is refused unless `STAGE=local`; deployed stages use `smtp` |
| `MAIL_FROM` | no | `AutoDM <no-reply@localhost>` | `AutoDM <no-reply@example.com>` | Lambda env (CDK) |
| `SMTP_HOST` | when `MAIL_DRIVER=smtp` | — | `smtp.hostinger.com` | Lambda env (CDK) |
| `SMTP_PORT` | no | `465` | `587` | Lambda env (CDK) |
| `SMTP_USER` | when `MAIL_DRIVER=smtp` | — | `no-reply@example.com` | Lambda env (CDK) |
| `SMTP_PASS` | when `MAIL_DRIVER=smtp` | — | mailbox password | **SSM** |
| `GOOGLE_CLIENT_ID` | no (set both or neither) | — | from Google Cloud Console | **SSM** |
| `GOOGLE_CLIENT_SECRET` | no (set both or neither) | — | from Google Cloud Console | **SSM** |
| `ENABLE_MOCK_PROVIDER` | no | `false` | `true` | Shows the practice Instagram account for testing; refused when `STAGE=prod` |
| `BILLING_ENABLED` | no | `false` | `false` | Turns on pricing rules. While off, the 14-day trial is recorded but never stops replies, connecting isn't limited to one trial per account, and no countdown shows. Turn it on when billing is built. | Lambda env (not passed by the CDK stack yet, so it stays `false` when deployed) |
| `META_APP_ID` | no (all four Meta values or none) | — | the **Meta app ID** (Meta dashboard → App settings → Basic). Unified Login uses the Meta app, not the legacy "Instagram app ID" | **SSM** |
| `META_APP_SECRET` | with `META_APP_ID` | — | the **Meta app secret** from the same page. It also signs webhooks | **SSM** |
| `META_WEBHOOK_VERIFY_TOKEN` | with `META_APP_ID` | — | any long random string; paste the same value in the Meta webhook settings | **SSM** |
| `META_LOGIN_CONFIG_ID` | with `META_APP_ID` | — | the **configuration ID** from Instagram use case → API setup with Unified login → Configure your app | **SSM** |
| `INSTAGRAM_APP_SECRET` | no | — | the **Instagram app secret** (Instagram use case → API setup with Instagram login). Needed for Instagram Login; also accepted on webhook signatures | **SSM** |
| `INSTAGRAM_APP_ID` | for Instagram Login | — | the **Instagram app ID** from the same tab | Lambda env |
| `INSTAGRAM_LOGIN` | no | `unified` | which login **Connect Instagram** uses for new connections: `unified` (Facebook Login for Business) or `instagram` (Instagram Login, no Facebook Page). Accounts already connected keep working either way | Lambda env |
| `META_GRAPH_VERSION` | no | `v27.0` | `v27.0` | Lambda env |

### Lambda-only

| Variable | Purpose |
|---|---|
| `SSM_PARAMETER_PREFIX` | Set by CDK to `/autodm/<stage>/`. At cold start every SSM parameter under that path is loaded (decrypted) and overrides the plain env, one parameter per variable name. |

### Local-only

| Variable | Purpose |
|---|---|
| `DEV_MONGO_PORT` | Port for `npm run dev:mongo` (default `27018`, so it never clashes with a MongoDB already on 27017). |
| `TEST_MONGODB_URI` | Set automatically by the test setup; don't set it by hand. |

## Website (`apps/web`, baked in at build time)

| Variable | Required | Example | Purpose |
|---|---|---|---|
| `VITE_API_URL` | yes for `npm run build` | `https://api.example.com` | API base URL for the app, and the `connect-src` of the Content-Security-Policy in the generated `.htaccess`. |
| `VITE_CONTACT_EMAIL` | no (default `privacy@autodm.app`) | `privacy@example.com` | Contact address on the privacy, terms and data-deletion pages. |
| `VITE_ENABLE_SPIKE` | no | `true` | Makes the `/spike` deploy-check page reachable (the code is bundled either way; without the flag the route shows not-found). Leave unset in production. |

## Deploy time (`infra`, read by `cdk synth` / `cdk deploy`)

| Variable | Required | Example | Purpose |
|---|---|---|---|
| `STAGE` | yes | `dev` | Stack name `AutoDm-<stage>-Api` and SSM path. |
| `APP_ORIGIN` / `API_ORIGIN` | yes | see above | Passed to the Lambdas. |
| `COOKIE_DOMAIN` | no | `.example.com` | Passed to the Lambdas only when set. |
| `ORIGIN_VERIFY_SECRET` | yes, ≥ 32 chars | `openssl rand -hex 24` | CloudFront adds it as the `x-origin-verify` header; the API rejects requests without it. Keep it in your CI secret store. |
| `API_DOMAIN_NAME` | no | `api.example.com` | Custom domain on CloudFront (needs the certificate below). |
| `API_CERTIFICATE_ARN` | with `API_DOMAIN_NAME` | `arn:aws:acm:us-east-1:...` | ACM certificate **in us-east-1** (CloudFront requirement). |
| `ENABLE_SPIKE_ROUTES` | no | `true` | Turns on the `/v1/spike/*` endpoints. |
| `MAIL_FROM` | yes | `AutoDM <no-reply@example.com>` | Sender for verification and password emails. |
| `SMTP_HOST` / `SMTP_USER` | yes | `smtp.hostinger.com` / `no-reply@example.com` | Outgoing mail server (the password goes in SSM as `SMTP_PASS`). |
| `SMTP_PORT` | no | `465` | |
| `ENABLE_MOCK_PROVIDER` | no | `true` on `dev` only | Practice Instagram account; refused on `prod`. |
| `INSTAGRAM_APP_ID` | for Instagram Login | Instagram app ID | Passed to the Lambdas only when set. Put `INSTAGRAM_APP_SECRET` in SSM first. |
| `INSTAGRAM_LOGIN` | no | `instagram` | Passed to the Lambdas; `unified` when unset. `instagram` needs `INSTAGRAM_APP_ID`, or the deploy stops. |
| `CDK_DEFAULT_ACCOUNT` / `CDK_DEFAULT_REGION` | set by the AWS CLI profile | `eu-central-1` | Target account and region. |
