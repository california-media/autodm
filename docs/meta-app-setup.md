# Owner setup checklist

These are things only the business owner can do, because they need your identity, your company documents or your payment details. Several take days or weeks, so start them early. Nothing here blocks local development.

**Going live on Instagram now?** Follow **[go-live-guide.md](go-live-guide.md)**; it covers items 1–6 step by step. Items 7–9, 12 and 13 can wait: AI, billing, Google sign-in and other platforms are parked until Instagram works.

## Start now (longest wait first)

1. **Meta Business Verification.** In Meta Business Settings → Security Center, verify your business with your company documents. Meta needs this before AutoDM can work for anyone other than you. It can take days to weeks.
2. **Create the Meta developer app.** At developers.facebook.com, create an app of type "Business". Choose the use case **Manage messaging & content on Instagram** and set it up with **API setup with Unified login** (see [go-live-guide.md](go-live-guide.md), step 2). Add your own Instagram account as a tester so you can try everything before Meta's review.
3. **Switch your Instagram to a Business or Creator account** if it isn't already: Instagram app → Settings → Account type and tools. Personal accounts can't be automated.
4. **A domain you control,** with access to its DNS settings. You'll add two addresses: `app.yourdomain.com` (website) and `api.yourdomain.com` (backend).
5. **AWS account.** Sign up at aws.amazon.com. Then:
   - Turn on a **budget alert** (Billing → Budgets) at a small amount so you're emailed if costs ever start.
   - Ask AWS Support (Service Quotas → Lambda → Concurrent executions) to raise the Lambda limit. New accounts can start very low.
6. **MongoDB Atlas account.** Sign up at mongodb.com/atlas and create a free cluster. Pick the region closest to your customers that offers the free tier.
7. **OpenAI API key** (later: AI replies are parked). At platform.openai.com, create a key and set a **monthly spending limit**.
8. **Stripe account** for subscriptions (later: billing is parked). Confirm your country is supported and finish the business details.
9. **Google Cloud project** for "Sign in with Google" now, and YouTube later.

## Before specific stages

10. **Privacy policy and terms pages.** Stage 2 builds these pages. Meta's review needs their web addresses.
11. **Meta App Review** for these permissions:
    - Instagram (Unified Login): `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages` (plus `pages_show_list` if the login configuration includes Facebook Pages)
    - Facebook: `pages_show_list`, `pages_manage_metadata`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`, `pages_messaging`

    Meta asks for a screen recording of the feature working. The text and recording script are ready in [meta-app-review.md](meta-app-review.md). The Facebook permissions come later, with the Facebook adapter.
12. **Before WhatsApp:** apply to become a Meta **Tech Provider**. It's needed so customers can connect WhatsApp themselves.
13. **Before YouTube serves more than a few customers:** request a **YouTube API quota increase** from Google. The default allows only about 200 replies a day across all customers.

## What to send the developer (securely, never by plain email or chat)

- AWS access for deployment (an IAM user or role for the deploy pipeline, not your root login).
- The Atlas connection string. It goes straight into AWS Parameter Store and is never put in code.
- Hostinger SFTP or File Manager access for the `app` subdomain.
- The domain's DNS access, or someone who can add records.
