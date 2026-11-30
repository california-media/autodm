import { z } from 'zod'

/** Instagram's limit for one message's text. */
export const INSTAGRAM_TEXT_LIMIT = 1000

export const KEYWORD_MATCH_MODES = ['contains', 'equals', 'starts_with'] as const
export type KeywordMatchMode = (typeof KEYWORD_MATCH_MODES)[number]

const keyword = z.string().trim().min(1, 'Enter a word').max(50, 'Keep each word under 50 characters')

/** When a comment starts an automation (spec §10.2). Excluded words always block, even for "any comment". */
export const keywordRulesSchema = z
  .object({
    anyComment: z.boolean(),
    include: z.array(keyword).max(20, 'Use up to 20 words'),
    exclude: z.array(keyword).max(20, 'Use up to 20 words'),
    combine: z.enum(['any', 'all']),
    match: z.enum(KEYWORD_MATCH_MODES),
  })
  .refine((r) => r.anyComment || r.include.length > 0, { message: 'Add at least one word, or choose "Any comment"', path: ['include'] })

export type KeywordRules = z.infer<typeof keywordRulesSchema>

export const httpsUrlSchema = z.url({ protocol: /^https$/, message: 'Use a full link that starts with https://' }).max(2000)
export const linkSchema = z.object({
  label: z.string().trim().min(1, 'Enter a button label').max(20, 'Keep the label under 20 characters'),
  url: httpsUrlSchema,
})
export type MessageLink = z.infer<typeof linkSchema>

const replyText = z.string().trim().min(1, 'Write a reply').max(300, 'Keep replies under 300 characters')
const messageText = (max: number) => z.string().trim().min(1, 'Write a message').max(max, `Keep it under ${max} characters`)
const buttonLabel = z.string().trim().min(1, 'Enter a button label').max(20, 'Keep the label under 20 characters')

/** Content checks that apply only while a section is switched on (so turning one off never blocks saving). */
const enabledContent = {
  variants: z.array(replyText).min(1, 'Write a reply').max(5, 'Use up to 5 replies'),
  dmText: messageText(1000),
  prompt: messageText(640),
  buttonLabel,
  notFollowingText: messageText(640),
}

/** Spec §10.5 simple mode: the guided form a creator fills in. Compiled to a graph by `compileSimple`. */
export const simpleAutomationSchema = z
  .object({
    name: z.string().trim().min(1, 'Give it a name').max(80, 'Keep the name under 80 characters'),
    accountId: z.string().regex(/^[0-9a-f]{24}$/i, 'Choose an account'),
    posts: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('all') }),
      z.object({ kind: z.literal('selected'), postIds: z.array(z.string().min(1).max(100)).min(1, 'Pick at least one post').max(20, 'Pick up to 20 posts') }),
    ]),
    keywords: keywordRulesSchema,
    publicReply: z.object({ enabled: z.boolean(), variants: z.array(z.string().max(300)).max(5, 'Use up to 5 replies') }),
    dm: z.object({
      enabled: z.boolean(),
      text: z.string().max(1000),
      link: z.object({ label: z.string().max(20), url: z.string().max(2000) }).nullable(),
    }),
    followGate: z.object({
      enabled: z.boolean(),
      prompt: z.string().max(640),
      /** The tap AutoDM waits for (a postback button), e.g. "I'm following ✅". */
      buttonLabel: z.string().max(20),
      /** The second button, which opens the account's Instagram profile. Older forms didn't have it. */
      profileButtonLabel: z.string().max(20).default('Visit profile'),
      notFollowingText: z.string().max(640),
      unknownBehaviour: z.enum(['send', 'skip']),
    }),
  })
  .superRefine((form, ctx) => {
    const check = (schema: z.ZodType, value: unknown, path: (string | number)[]) => {
      const r = schema.safeParse(value)
      if (!r.success) for (const issue of r.error.issues) ctx.addIssue({ code: 'custom', message: issue.message, path: [...path, ...issue.path] })
    }
    if (!form.publicReply.enabled && !form.dm.enabled) {
      ctx.addIssue({ code: 'custom', message: 'Turn on a public reply or a private message', path: ['publicReply'] })
    }
    if (form.publicReply.enabled) check(enabledContent.variants, form.publicReply.variants, ['publicReply', 'variants'])
    if (form.dm.enabled) {
      check(enabledContent.dmText, form.dm.text, ['dm', 'text'])
      if (form.dm.link) check(linkSchema, form.dm.link, ['dm', 'link'])
      // Instagram rejects message text over 1000 characters; the link is sent inside the text.
      const link = form.dm.link ? `\n\n${form.dm.link.label}: ${form.dm.link.url}`.length : 0
      if (form.dm.text.trim().length + link > INSTAGRAM_TEXT_LIMIT) {
        ctx.addIssue({ code: 'custom', message: `With the link, this message is over Instagram's ${INSTAGRAM_TEXT_LIMIT}-character limit`, path: ['dm', 'text'] })
      }
    }
    if (form.followGate.enabled) {
      if (!form.dm.enabled) {
        ctx.addIssue({ code: 'custom', message: 'The follower check needs a private message to send', path: ['followGate', 'enabled'] })
      }
      check(enabledContent.prompt, form.followGate.prompt, ['followGate', 'prompt'])
      check(enabledContent.buttonLabel, form.followGate.buttonLabel, ['followGate', 'buttonLabel'])
      check(enabledContent.buttonLabel, form.followGate.profileButtonLabel, ['followGate', 'profileButtonLabel'])
      check(enabledContent.notFollowingText, form.followGate.notFollowingText, ['followGate', 'notFollowingText'])
    }
  })

export type SimpleAutomation = z.infer<typeof simpleAutomationSchema>
