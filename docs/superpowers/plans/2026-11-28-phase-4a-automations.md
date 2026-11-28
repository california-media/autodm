# Phase 4a — Comment Automations (engine, simple builder, follow-gate, run log)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A workspace owner creates an automation in plain language form fields. Example: "On any post, when a comment contains PRICE, reply publicly 'Sent you a DM 💌' and privately send the price list with a link, optionally only to followers." The owner activates it, and watches it run on the practice account: the replies appear in the practice outbox, and every run is listed with what happened and why.

**Architecture:**
- **Contracts.** `packages/shared` holds the automation contracts: a simple-mode form schema, a workflow graph schema (spec §10.5), the `compileSimple(form) → graph` compiler and the keyword matcher. Web and API share them.
- **Engine.** `packages/core/src/engine` does matching (spec §10.2), runs (unique per automation + comment), an executor over the graph, policy checks (spec §10.3: 7-day private-reply window, one private reply per comment, 24 h DM window, opt-out), idempotent sends (`run_steps` unique per run + node), a per-account rate limiter, and the follow-gate (spec §10.4).
- **Hooks.** `processEvent` hands comments to the matcher. Postbacks and DMs resume waiting runs. Sends go through `SocialProvider`; the practice account writes them to its outbox.

**Spec:** `docs/superpowers/specs/2026-11-28-autodm-design.md` — §10.2–10.6, §12 (simple mode, overview checklist), §8.2 (`automations`, `automation_versions`, `automation_runs`, `run_steps`).
**Builds on:** Phase 3 (providers, events, practice simulator).

## Scope rulings (owner away)

- **AI moves to Phase 4b:** AI replies, the natural-language builder, AI preview and AI settings. They need an OpenAI key the owner hasn't provided. 4a uses fixed texts with rotating variants, which the spec allows ("fixed with rotating variations").
- **The advanced React Flow builder stays in Phase 6** (spec §16). The graph model built here is the one it will edit.
- **Delays, follow-up sequences and business hours stay in Phase 5** (spec §16). The graph supports `wait_for_tap` only (follow-gate).
- **First matching automation wins.** There is no "also run" option yet. The UI warns when two active automations overlap on the same account and keywords.

## Global Constraints

- Every Phase 1–3 constraint applies (strict TS, i18n, logical CSS, DataAccess in `apps/`, lint + typecheck + tests before each commit).
- Branch: `phase-4a-automations` (from `phase-3-events` after its review fixes).
- **Keyword matching:**
  - Normalize text with NFKC, then case-fold and strip diacritics.
  - Modes: `contains` (substring), `equals` (the whole comment, trimmed and with trailing punctuation removed) and `starts_with`.
  - `include` keywords combine with `any` or `all`. Any `exclude` match blocks.
  - `anyComment: true` matches every comment, but excludes still apply.
- **Policy (refusals are recorded as `skipped_policy` with a plain reason, never deferred):**
  - private reply only if the comment is under **7 days** old and no private reply was already sent for that comment;
  - DM only if `contact.lastInboundAt` is within **24 h**;
  - never message a contact with `optedOut: true`;
  - only when the account `status` is `active` and the workspace trial or plan is active.
- **Loop safety:**
  - own comments and echoes never start runs (Phase 3);
  - at most **25** node executions per run;
  - the same automation runs at most once per contact per post.
- **Rate limits** use fixed hourly windows per account and action:
  - Instagram: `public_reply` 200/h, `private_reply` 750/h, `dm` 750/h;
  - practice account: unlimited.

  Over the limit, the step is re-queued with a delay (≤ 900 s) and never dropped.
- **Public reply variants:** 1–5, chosen by `hash(commentId) % n`.
- **Follow-gate quick reply** payload: `autodm:<runId>:<nodeId>`.

## Review Focus

1. **The same comment delivered twice, or two automations matching it.** Exactly one run, and at most one public and one private reply (Task 3 test).
2. **A comment older than 7 days, or a DM with no message in the last 24 h.** Skipped with a reason, never sent (Task 3 test).
3. **The follow-gate when Instagram can't confirm follow status.** The configured fallback runs (default: send anyway) and the run log says "Follow status unavailable" (Task 3 test).
4. **Pausing an automation while runs are waiting** for a button tap. A later tap still completes the in-flight run on its original version; new comments don't start runs (Task 3 test).
5. **Editing an active automation.** Edits go to a draft and the live version keeps running until "Activate changes" (Task 2 test).

---

### Task 1: Shared contracts — simple form, graph, compiler, keyword matcher

**Files:** `packages/shared/src/automations/{schema.ts,graph.ts,compile.ts,keywords.ts,index.ts}` (+ tests)

**Interfaces:**
- `keywordRulesSchema`: `{ anyComment: boolean; include: string[] (≤20, each 1–50 chars); exclude: string[] (≤20); combine: 'any'|'all'; match: 'contains'|'equals'|'starts_with' }`. Unless `anyComment` is true, `include` needs at least one entry.
- `simpleAutomationSchema`:
  - `name` (1–80)
  - `accountId`
  - `posts`: `{ kind: 'all' } | { kind: 'selected'; postIds: string[] (1–20) }`
  - `keywords`: `KeywordRules`
  - `publicReply`: `{ enabled: boolean; variants: string[] (1–5, each 1–300) }`
  - `dm`: `{ enabled: boolean; text: string (1–1000); link: { label: string (1–20); url: https URL } | null }`
  - `followGate`: `{ enabled: boolean; prompt: string (1–640); buttonLabel: string (1–20); notFollowingText: string (1–640); unknownBehaviour: 'send' | 'skip' }`
  - Refinements:
    - at least one of `publicReply` / `dm` must be enabled;
    - `followGate` requires `dm`.
- Graph:
  - node types: `trigger`, `public_reply { variants }`, `private_reply { text, button?: { title } }`, `wait_for_tap {}`, `follow_check {}`, `send_message { text, link? }`, `end`;
  - `graphSchema = { nodes: Node[]; edges: { from: string; to: string; when?: 'following'|'not_following'|'unknown'|'tapped' }[] }`;
  - `validateGraph(g)` checks for exactly one trigger, every edge target existing, no cycle without a `wait_for_tap`, and at most 25 nodes.
- `compileSimple(form): Graph`:
  - without a gate: `trigger → [public_reply] → [private_reply(dm.text + link)] → end`;
  - with a gate: `trigger → [public_reply] → private_reply(prompt, button) → wait_for_tap → follow_check`, then `following → send_message(dm)`, `not_following → send_message(notFollowingText, button again) → wait_for_tap` (loops on the same `wait_for_tap`), and `unknown → send_message(dm)` or `end` per `unknownBehaviour`.
- `matchesKeywords(text: string, rules: KeywordRules): boolean` and `normalizeForMatch(text): string`.
- `summarizeTrigger(form, t?)` → `{ keywords: string[]; posts: 'all' | number }` for list views.

- [ ] Tests:
  - matcher: "Price?" equals "price"; "PRICÉ list" contains "price"; "free price" excluded by "free"; `combine: 'all'`; `starts_with`; Arabic and emoji text normalizes without throwing;
  - schema refinements;
  - compile with and without the gate produces valid graphs (`validateGraph` ok); the not-following branch loops back to the same `wait_for_tap`.
- [ ] Commit `feat(shared): automation contracts, compiler and keyword matcher`.

### Task 2: Automations service and API (CRUD, versions, lifecycle)

**Files:** `packages/core/src/automations/{service.ts,index.ts}`, `apps/api/src/http/routes/automations.ts`, `db/indexes.ts`, shared `api/automations.ts` (+ tests)

**Interfaces:**
- Documents:
  - `automations`: `{ accountId, name, status: 'draft'|'active'|'paused'|'archived', form: SimpleAutomation (draft), activeVersion: number|null, draftVersion: number, trigger: { accountId, postScope, keywords } (copied from the active version for fast matching), createdBy, createdAt, updatedAt, stats: { runs, completed, skipped, failed } }`
  - `automation_versions`: `{ automationId, n, form, graph, createdBy, createdAt }`.
- Service functions:
  - `createAutomation(scope, userId, form)` → `{ id }`, status `draft`;
  - `updateDraft(scope, id, form)`;
  - `activate(deps, scope, id, userId)`: validates the account (`active`, in workspace, capabilities include `public_comment_reply` / `private_reply` as used), writes a new version, sets `activeVersion` and status `active`;
  - `pause` / `resume` / `duplicate` (copy as draft "Copy of …") / `archive`;
  - `listAutomations(scope)`;
  - `getAutomation(scope, id)` → `{ automation, hasUnpublishedChanges, overlaps: string[] }` (names of other active automations on the same account whose keywords intersect).
- Routes:
  - `GET /v1/w/:ws/automations`
  - `POST /v1/w/:ws/automations` (manage)
  - `GET /v1/w/:ws/automations/:id`
  - `PUT /v1/w/:ws/automations/:id` (manage, draft)
  - `POST /v1/w/:ws/automations/:id/{activate,pause,resume,duplicate}` (manage)
  - `DELETE /v1/w/:ws/automations/:id` (manage → archive)
- Audit actions: `automation.created`, `automation.activated`, `automation.paused`, `automation.archived` (extend `AUDIT_ACTIONS` + activity sentences).
- Overview checklist becomes real:
  - `automationCreated` = any non-archived automation;
  - `automationTested` = any completed run on a practice account or any run at all;
  - `automationActive` = any `active` automation.

- [ ] Tests: create → draft; activate → version 1, trigger index copied; edit an active automation → draft changes, `hasUnpublishedChanges` true, live trigger unchanged until re-activate (Review Focus 5); pause/resume; duplicate; archive hides it from the list; overlaps reported; agent can't create (403); other workspace → 404; checklist flags flip.
- [ ] Commit `feat: automations with versions and lifecycle`.

### Task 3: Engine — matching, runs, policy, idempotent sends, follow-gate, rate limits

**Files:** `packages/core/src/engine/{match.ts,runs.ts,executor.ts,policy.ts,ratelimit.ts,index.ts}`; modify `events/process.ts` (hook) and `apps/api/src/jobs.ts` (`run.step`) (+ tests)

**Interfaces:**
- `startRunsForComment(deps, ctx: { orgId; accountId; comment: CommentDoc; contactId })`:
  - finds active automations for the account (matching `postScope` + keywords, oldest first; the first wins);
  - skips when a run exists for (automation, contact, post);
  - inserts `automation_runs { automationId, version, accountId, contactId, commentId: providerCommentId, postId, status: 'running', cursor: triggerNodeId, log: [], createdAt }` (unique `{orgId, automationId, commentId}`);
  - enqueues `run.step { orgId, runId }`.
- `resumeRunsForInbound(deps, ctx: { orgId; accountId; contactId; event })`:
  - for a postback with payload `autodm:<runId>:<nodeId>`, that run, if `waiting` at that node;
  - for a DM while a run waits for a tap, the newest such run (a typed reply counts as "tapped");
  - sets status `running`, advances the cursor along the `tapped` edge, and enqueues `run.step`.
- `executeRun(deps, orgId, runId)` walks from the cursor:
  - `public_reply` → `send('public_reply', comment)`;
  - `private_reply` → `send('private_reply', comment)` with quick reply `{ title, payload: autodm:<runId>:<nextWaitNode> }`;
  - `wait_for_tap` → status `waiting` and stop;
  - `follow_check` → `provider.checkFollowStatus` → edge by result;
  - `send_message` → `send('dm', contact)`;
  - `end` → `completed`.

  Each step appends `log { nodeId, kind, status: 'sent'|'skipped_policy'|'failed', reason?, at }`. More than 25 executions → `failed('too_many_steps')`.
- `send` is idempotent: it upserts `run_steps { runId, nodeId, attempt }` (unique `{orgId, runId, nodeId, attempt}`, where `attempt` counts tap-loop visits). A step already `sent` is skipped. Policy (`policy.ts`) runs first, then the rate limiter (`ratelimit.ts takeSlot(data, key, limit, windowSec, now)` → `{ ok, retryAfterSec }`), then the provider call. A private reply sets `comments.privateReplySentAt` atomically: if it is already set, the step is `skipped_policy('already_replied_privately')`.
- `ProviderError` retryable → rethrow (the queue retries with backoff). Non-retryable → step `failed` with the reason, and the run `failed`.
- Run stats are incremented on terminal states.

- [ ] Tests (memory Mongo, practice provider):
  - "PRICE" comment → public + private reply in the outbox, run `completed`;
  - non-matching comment → no run;
  - the same event processed twice and two matching automations → one run, one of each send (Review Focus 1);
  - comment 8 days old → private reply `skipped_policy('comment_too_old')` (Review Focus 2);
  - DM node with stale `lastInboundAt` → `skipped_policy('outside_messaging_window')`;
  - follow-gate:
    - tap from `jane_follower` → content sent;
    - `jane_nonfollower` → prompt again, a second tap after "following" sends the content;
    - plain username → `unknown` → fallback send, with log reason `follow_status_unavailable` (Review Focus 3);
  - pause while waiting → the tap still completes the run; a new comment starts nothing (Review Focus 4);
  - rate limit exhausted → re-queued with `delaySec`;
  - own comment → no run.
- [ ] Commit `feat(core): automation engine with policy, idempotent sends and follow-gate`.

### Task 4: Web — Automations list, simple editor, run log, practice taps

**Files:**
- `apps/web/src/routes/w/$workspace/automations/{index.tsx,new.tsx,$automationId.tsx}`
- `apps/web/src/features/automations/{AutomationList,AutomationEditor,KeywordInput,ReplyVariants,FollowGateFields,RunLog,StatusBadge}.tsx`
- `nav.ts` (Automations live)
- `apps/api/src/http/routes/{automation-runs.ts,practice.ts}` (runs list; practice tap/reply)
- `AccountDetail` (outbox items with buttons get "Tap as the follower")
- `en.json`

**Interfaces:**
- `GET /v1/w/:ws/automations/:id/runs` → newest 50 `{ id, status, contact: { username }, comment: { text }, createdAt, log: [{ kind, status, reason?, text? }] }`.
- `POST /v1/w/:ws/practice/messages` (member, practice only) → `{ accountId, username, payload?: string, text?: string }`. It builds a signed DM or postback webhook and ingests it.
- The editor is one page of plain-language sections, mirroring spec §12 simple mode:
  1. **Which account and posts:** account select plus "Any post" or picked posts as tiles.
  2. **When someone comments:** "Any comment", or words with chips, plus "match whole comment / contains / starts with" and "Ignore comments with…".
  3. **Reply publicly:** a toggle and up to 5 variants, with the hint "We rotate them so Instagram doesn't see repeats".
  4. **Send a private message:** a toggle, text and an optional link button.
  5. **Only for followers:** a toggle with prompt, button label, not-following text and "if Instagram can't tell" (Send anyway / Don't send).
  6. **Footer:** Save draft · Activate (or "Activate changes"), with validation errors inline.
- The list shows name, status badge, account, trigger summary ("Comments containing PRICE on any post"), runs count, and actions (Pause/Resume/Duplicate/Delete with confirm).
- The detail page shows the editor plus a "Recent runs" log with a plain sentence per step ("Replied publicly: …", "Skipped: comment older than 7 days").
- Polling: 4 s.

- [ ] Tests:
  - editor validation (no action enabled → error; gate without DM → error);
  - list actions call the right endpoints;
  - run log sentences;
  - sidebar Automations is now a link;
  - practice "Tap as the follower" posts a postback.
- [ ] Commit `feat(web): automations list, simple editor and run log`.

### Task 5: E2E, docs, browser check

- [ ] E2E journey extension:
  1. Automations → New, keyword PRICE, a public reply and a private message with a link;
  2. Activate;
  3. open the practice account, send the comment "PRICE please";
  4. the outbox shows a "Public reply" and a "Private reply", and the run log shows "Completed".

  Follow-gate scenario (separate test):
  1. a username ending in `_nonfollower`;
  2. tap → "Follow us…";
  3. tap with an `_follower` username → content.
- [ ] Docs: `api.md` (automation and run endpoints, practice messages), `data-model.md` (`automations`, `automation_versions`, `automation_runs`, `run_steps`, `rate_limits`), `architecture.md` (engine flow).
- [ ] Full checks → commit `docs: phase 4a`.
