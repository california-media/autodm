# Going live on Instagram: step-by-step for the owner

This guide gets AutoDM answering comments on your real Instagram. It is written for you, the owner, not a developer.

**Secrets** are passwords, app secrets and connection strings. The safest way to hand them over is to type them yourself into the settings file `.env.production` on your developer's computer, or into AWS Parameter Store, or to share them through a password manager. Avoid pasting them into chat or email.

Meta changes its menus from time to time. If a button name below doesn't match exactly, look for the closest one, or send a screenshot.

There are two stages:

| Stage | Who gets the automatic reply and DM | Meta approval needed? |
|---|---|---|
| **1. Testing** | Only Instagram accounts you add to your Meta app as **testers** (your own, plus a second account of yours or a friend's) | No |
| **2. Everyone** | Anyone who comments | Yes: **Business Verification** and **App Review** (Meta's timeline, usually days to weeks) |

Start Business Verification (stage 2, step 1) on day one. It runs in the background while you do stage 1.

> **One open question.** Meta's documents don't say clearly whether an app that Meta hasn't approved yet receives comment notifications, even from testers. Step 6 answers it within minutes. If comments don't arrive, your developer can add a backup that looks for new comments every minute, or you go straight to stage 2.

---

## Stage 1: testing with your own accounts

### 1. Make your Instagram a Professional account (5 minutes)

Instagram app → your profile → ☰ menu → **Settings and privacy** → **Account type and tools** → **Switch to professional account** → choose **Creator** or **Business**.

The account must be **public**: Meta only sends comments from public accounts.

You'll also need a **second Instagram account** to comment from while testing. A second account of yours or a friend's account both work.

### 2. Set up the Meta app (20 minutes)

AutoDM uses Meta's recommended **"API setup with Unified login"**. You can use an existing app (AutoDM runs in **VOYCELL**) or create a new one: **My Apps** → **Create app** → **Manage messaging & content on Instagram**.

1. **App ID and secret:** in the left menu, **App settings** → **Basic**. Copy the **App ID** and **App secret** (click Show). With Unified login these are the right ones, not the legacy "Instagram app ID".
   - ⚠️ **Never press "Reset" on the App secret of a shared app like VOYCELL.** It would break VOYCELL's WhatsApp and lead ads until VOYCELL is updated too.
2. **Login configuration:** in the Instagram use case, choose **API setup with Unified login** → **1. Configure your app** → **Create new configuration**:
   - Login variation: **General**.
   - Access token expiration: **Never**.
   - Assets: **Instagram account** only. Don't add Facebook Pages; the first live test tells us whether DMs and button taps arrive without them.
   - Permissions: `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`.
   - Save it and copy its **Configuration ID**.
3. **Put the values in yourself.** Add these four lines to the settings file (`.env.local` for the test on this computer, `.env.production` for the live site). Your developer shows you where. Don't paste the secret into chat or email.
   ```
   META_APP_ID=the App ID
   META_APP_SECRET=the App secret
   META_LOGIN_CONFIG_ID=the Configuration ID
   META_WEBHOOK_VERIFY_TOKEN=any long random text you make up
   ```
   All four are needed together, or AutoDM won't start.

People who connect log in **with Instagram or Facebook**. They need a professional Instagram account and a Meta **business portfolio**; the login screen can create one. A Facebook Page isn't needed.

### 3. Add your testers (10 minutes)

1. In the Meta app: **App roles** → **Roles** → **Add people** → **Instagram Tester**. Add your own Instagram username and the second account's username.
2. Each tester accepts the invite **in Instagram**: open Instagram on the web (instagram.com) → **Settings** → **Apps and websites** → **Tester invites** → **Accept**.

Until Meta approves the app (stage 2), only these accounts can get AutoDM's messages.

### 4. Accounts for hosting (30–45 minutes)

Create these and send your developer what's listed:

| Create | Where | Send to your developer |
|---|---|---|
| **AWS account** | aws.amazon.com. Turn on a **budget alert** (Billing → Budgets, for example $10). Ask AWS to raise the **Lambda concurrency** limit (Service Quotas → Lambda → Concurrent executions), because new accounts start very low. | Access for deployment through a separate **IAM user** with only the permissions your developer lists. Never share your main (root) login or its keys. |
| **MongoDB Atlas**, free cluster | mongodb.com/atlas. Choose the region your developer suggests. | The connection string (`mongodb+srv://…`) |
| **One subdomain** on your Hostinger domain | hPanel → Domains → Subdomains: `app.yourdomain.com` only. Don't create `api` as a Hostinger subdomain: it becomes a DNS record pointing to AWS, which your developer gives you after deploying. | Hostinger File Manager or SFTP access, and DNS access |
| **A mailbox** for sign-up emails | hPanel → Emails: for example `no-reply@yourdomain.com` | The mailbox password |

Your developer then:
1. fills in the settings file;
2. checks it with `npm run golive:params`;
3. puts the secrets in AWS (`--apply`), which refuses to overwrite production keys by accident;
4. deploys;
5. adds the `api` DNS record;
6. creates the database indexes (`npm run golive:indexes`);
7. uploads the website with your contact email (`npm run golive:site`);
8. runs `npm run golive:check`, which must be all ✓ before you go on.

### 5. Connect Meta to AutoDM (10 minutes, together with your developer)

In the Instagram use case:

**Golden rule for a shared app like VOYCELL:** only **add**. If a field you're told to fill already has a value, don't change it. Stop and tell your developer; changing it can break VOYCELL.

- **API setup with Unified login** → **Register a new redirect URL**: `https://api.yourdomain.com/v1/oauth/instagram/callback`. Add it next to any existing ones; don't remove those.
- **Webhooks** (left menu, the **Instagram** object). VOYCELL doesn't use Instagram today, so this should be empty. If a Callback URL is already there, **stop and ask**:
  - Callback URL: `https://api.yourdomain.com/webhooks/instagram`
  - Verify token: the value your developer gives you
  - Click **Verify and save**, then switch on the fields **comments**, **messages** and **messaging_postbacks**

**App settings** → **Basic**. Same golden rule: fill only fields that are empty, and tell your developer about any that already have a value. VOYCELL's privacy and terms links stay as they are, and VOYCELL's privacy policy must also describe AutoDM before App Review.

- Privacy policy URL: `https://app.yourdomain.com/privacy`
- Terms of service URL: `https://app.yourdomain.com/terms`
- Data deletion: choose "Data deletion callback URL" → `https://api.yourdomain.com/meta/data-deletion`
- Deauthorize callback URL (if your dashboard shows one): `https://api.yourdomain.com/meta/deauthorize`
- App icon (1024×1024) and category ("Business and pages" or similar)

Then make sure the app is **Live** (a toggle at the top of the dashboard, or a **Publish** button in newer dashboards). Meta only sends comment notifications to Live apps. **VOYCELL is probably already Live** because customers use it; if so, leave it. Going Live doesn't need App Review (see the open question at the top).

### 6. Try it (10 minutes)

1. Open `https://app.yourdomain.com`, create your account and workspace, then **Connected accounts** → **Add account** → **Instagram**. Log in with Instagram (or Facebook), choose your business portfolio and your Instagram account, and allow access. If asked, switch on **Allow access to messages**.
2. Open the account. The card at the top says "No comments received yet".
3. **Automations** → **New automation**. Keep PRICE as the word, write your reply and message, then **Create and turn on**.
4. From your **second account** (a tester), comment `PRICE` on one of your Reels.
5. Within seconds you should see:
   - the public reply under the comment;
   - the private message in the second account's Instagram inbox;
   - on the account page, "Comments are arriving";
   - in the automation's **Recent runs**, each step listed.

### If something doesn't work

The account page and the run log say what went wrong in plain words. The common ones:

| AutoDM says | What to do |
|---|---|
| "No comments received yet" (after a tester commented) | Check that the app is **Live**; the webhook fields **comments** and **messages** are switched on; the commenter is an accepted **tester**; your account is **public**. If all are fine, click **Try again** if it's shown, then tell your developer (see the open question at the top). |
| "Meta hasn't approved messaging for everyone yet…" | Expected in stage 1 for people who aren't testers. Fixed by stage 2. |
| "Instagram no longer accepts AutoDM's access" | Connected accounts → **Reconnect**. |
| "Instagram didn't accept AutoDM's request to receive comments" | Click **Try again** on the account page. If it repeats, send your developer the code shown. |
| A run says "Skipped: the comment is older than 7 days" | Instagram only allows private replies within 7 days of a comment. Comment again. |

---

## Stage 2: everyone

### 1. Business Verification (start on day one)

Meta Business Suite → **Settings** → **Business info** (or Security Center) → **Start verification**. You'll need:
- your legal business name and address, exactly as they appear on your documents;
- a business document, for example a trade licence or certificate of incorporation, plus a utility bill or bank statement with the same name and address;
- a business phone number or email Meta can contact, and a website on your domain.

Meta usually answers in a few days. It sometimes asks for more documents.

### 2. App Review

Once stage 1 works and Business Verification is approved, submit App Review in the Meta app (**App Review** → **Permissions and features**) for:
- `instagram_basic`
- `instagram_manage_comments`
- `instagram_manage_messages`

Ask for **Advanced Access** for each. Everything Meta asks for (the text for each permission, the screen recording script and the test login) is prepared in **[meta-app-review.md](meta-app-review.md)**: copy, paste and record.

When Meta approves, AutoDM answers everyone who comments. Nothing changes in AutoDM itself.

---

## Instagram Login (no Facebook Page)

This is a second way for people to connect: they log in **with Instagram only**, with no Facebook Page or business portfolio. It works next to the login above. Every account keeps using the login it was connected with, so trying it or switching to it never breaks accounts that are already connected.

### 1. Set it up in the Meta app (15 minutes)

In the **VOYCELL** app: **Use cases** → **Instagram** → the tab **API setup with Instagram login**. The golden rule still applies: only **add**; if a field already has a different value, stop and ask your developer.

1. Copy the **Instagram app ID** at the top of the tab. Next to it is the **Instagram app secret** (click Show): type it into `.env.production` yourself, don't paste it into chat. ⚠️ Never press **Reset** on it.
2. **Set up Instagram business login** → **Business login settings**, fill in these three and save:
   - **OAuth redirect URIs**: add `https://api.autodm.voycell.com/v1/oauth/instagram/callback`
   - **Deauthorize callback URL**: `https://api.autodm.voycell.com/meta/deauthorize`
   - **Data deletion request URL**: `https://api.autodm.voycell.com/meta/data-deletion`
3. **Configure webhooks**:
   - Callback URL: `https://api.autodm.voycell.com/webhooks/instagram`
   - Verify token: the same one you used before (your developer has it)
   - Click **Verify and save**, then switch on **comments**, **messages** and **messaging_postbacks**
4. **Testers:** **App roles** → **Roles** → **Add people** → **Instagram Tester**, then accept the invite in Instagram (instagram.com → **Settings** → **Apps and websites** → **Tester invites** → **Accept**). Testers you already added in stage 1 count; you don't need to add them again.

Your developer then adds the app ID and secret to the settings, puts both in AWS (Parameter Store, like the Meta app ID) and redeploys. Nothing changes for anyone yet.

### 2. Try it before switching

1. Open `https://autodm.voycell.com/w/<workspace>/accounts?via=instagram`. Replace `<workspace>` with what comes after `/w/` in your address bar when you're in AutoDM.
2. Click **Connect** (or **Reconnect** on an account) and log in with Instagram. Only this connection uses the new login; everyone else still sees the old one.
3. Test it like stage 1, step 6: comment `PRICE` from your second account and check that the reply and the DM arrive.

### 3. Switch everyone

When the test works, ask your developer to check that the Instagram app ID and secret are in AWS, then set `INSTAGRAM_LOGIN=instagram` and redeploy. From then on, every **Connect** button uses Instagram Login. Accounts already connected keep working; nobody has to reconnect.

To switch back, your developer sets `INSTAGRAM_LOGIN=unified` and redeploys. Accounts connected with Instagram Login in the meantime keep working too.
