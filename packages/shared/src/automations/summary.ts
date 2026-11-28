import type { SimpleAutomation } from './schema.ts'

export interface TriggerSummary {
  anyComment: boolean
  keywords: string[]
  /** 'all' posts, or how many were picked. */
  posts: 'all' | number
}

/** What list views show: "Comments containing PRICE on any post". */
export function summarizeTrigger(form: Pick<SimpleAutomation, 'keywords' | 'posts'>): TriggerSummary {
  return {
    anyComment: form.keywords.anyComment,
    keywords: form.keywords.anyComment ? [] : [...form.keywords.include],
    posts: form.posts.kind === 'all' ? 'all' : form.posts.postIds.length,
  }
}
