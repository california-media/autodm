# Meta App Review kit

Everything to paste into Meta's App Review for AutoDM, plus the screen recording script. Submit only after stage 1 of the [go-live guide](go-live-guide.md) works and Business Verification is approved. Request **Advanced Access** for each permission below.

Replace `yourdomain.com` and the reviewer login before submitting.

## App details

- **What the app does (short):** AutoDM lets Instagram creators and small businesses reply to comments on their own posts automatically. When someone comments a word the account owner chose (for example "PRICE"), AutoDM can reply under the comment and send that person one private reply with the information they asked for.
- **Platform:** Website, `https://app.yourdomain.com`
- **Privacy policy:** `https://app.yourdomain.com/privacy`
- **Data deletion:** callback `https://api.yourdomain.com/meta/data-deletion`; instructions page `https://app.yourdomain.com/data-deletion`

## Permission requests

### `instagram_business_basic`

> AutoDM uses instagram_business_basic to identify the Instagram professional account the user connects (username, profile picture, account type) and to list that account's recent posts and Reels. The user sees their posts in AutoDM and chooses which ones an automation applies to. We only read the connected account's own profile and media, and we store only what is shown in the app.

### `instagram_business_manage_comments`

> AutoDM uses instagram_business_manage_comments to receive comments on the connected account's own posts and Reels (comments webhook), and to post a public reply under a comment when it matches a rule the account owner set up (for example, someone comments "PRICE" and the account replies "Sent you a DM"). Replies are sent only for comments that match the owner's rules, at most once per comment. Every reply is shown in the owner's run log. We never post on other accounts' media.

### `instagram_business_manage_messages`

> AutoDM uses instagram_business_manage_messages to send one private reply to a person who commented on the connected account's post with a keyword the owner chose: the information that person asked for in their comment. If the owner turns on "only for followers", the private reply contains a button. When the person taps it, AutoDM checks whether they follow the account and then sends the content. That happens within the 24-hour window the person opened by tapping. AutoDM never messages people who haven't commented or messaged the account, never sends outside Instagram's messaging windows, and sends at most one private reply per comment.

If Meta asks about **Human Agent**: AutoDM doesn't send automated messages outside the 24-hour window. Every message is a private reply within 7 days of a comment, or a reply within 24 hours of the person's own message or tap.

## Screen recording script (about 3 minutes, with English captions or voice-over)

Record in a browser at a normal size, and show each step slowly.

1. **Sign in** to `https://app.yourdomain.com` with the reviewer account. Caption: "The account owner signs in to AutoDM."
2. **Connect Instagram.** Connected accounts → Add account → Instagram. Show Instagram's permission screen listing the three permissions and click Allow. Caption: "The owner connects their Instagram professional account and grants instagram_business_basic, instagram_business_manage_comments and instagram_business_manage_messages."
3. **Show posts** on the account page (`instagram_business_basic`). Caption: "AutoDM shows the account's own posts and Reels."
4. **Create an automation.** Automations → New automation: word PRICE, a public reply "Sent you a DM 💌", a private message with a link. Click Create and turn on. Caption: "The owner chooses which comments get an answer and what to send."
5. **Comment from another account.** On a phone or a second browser, logged in as the test commenter, comment `PRICE` on the Reel. Caption: "A follower comments PRICE."
6. **Show the public reply** under the comment (`instagram_business_manage_comments`). Caption: "AutoDM replies publicly under the comment."
7. **Show the private reply** in the commenter's Instagram inbox (`instagram_business_manage_messages`). Caption: "AutoDM sends one private reply with what they asked for."
8. **Show the run log** in AutoDM (Automations → the automation → Recent runs). Caption: "The owner sees every step AutoDM took."
9. **Show disconnecting:** Connected accounts → Disconnect. Mention the data deletion URL. Caption: "The owner can disconnect at any time; data deletion requests are honoured."

## Reviewer access

Meta's reviewers need to sign in and see the flow work. Plan it like this:

1. **Use a separate test Instagram account** for the review: a professional, public account that has never been connected to any AutoDM workspace. Add it to the Meta app as an **Instagram Tester**. (An Instagram account can be connected to only one workspace at a time, so don't use your main one here.)
2. **Create a reviewer login:** sign up at `https://app.yourdomain.com` with a reviewer email you control, verify it, create a workspace, connect the test Instagram account, and create and turn on a PRICE automation.
3. **Check it from a private browser window:** sign in as the reviewer, comment PRICE from another tester account, and confirm the reply and the DM arrive.

In the "Notes for reviewer" field, write:

> Sign in at https://app.yourdomain.com with reviewer@yourdomain.com / [password]. The Instagram account @[test account] is connected and has an automation for the word PRICE. The screen recording shows the complete flow: a comment, the public reply and the private reply. Until this review is approved, Instagram delivers our messages only to accounts added to the app as testers. If you'd like to try it yourself, tell us an Instagram username and we'll add it as a tester.

## Before submitting

- [ ] `/privacy` names Instagram and lists what is stored from it (profile, posts, comments, messages AutoDM sent), why, and for how long.
- [ ] The 12-month retention that `/privacy` promises is automated: a daily job deletes older comments and contacts. It is tracked in `docs/superpowers/follow-ups.md`.
- [ ] The reviewer login works from a private window.
- [ ] The legal pages show your own contact email (`golive:site --contact`); `golive:check` flags the placeholder.
- [ ] Business Verification is approved.

## Common reasons Meta rejects, and how this kit avoids them

| Rejection | Avoided by |
|---|---|
| The recording doesn't show the permission being used | Steps 2, 3, 6 and 7 each name the permission in the caption. |
| The reviewer can't sign in | Test the reviewer login from a private window before submitting. |
| The privacy policy doesn't cover Instagram data | **Not done yet:** `/privacy` talks about "social accounts" generally, and promises 12-month retention that isn't automated yet. Both are on the "Before submitting" list above. |
| The use case looks like unsolicited messaging | The text says messages go only to people who commented the chosen word, within Meta's windows. |
| Business Verification isn't finished | Submit App Review only after it's approved. |
