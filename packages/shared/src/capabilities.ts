/** What a connected social account can do through official APIs (spec §9.1). */
export const CAPABILITIES = [
  'oauth',
  'list_posts',
  'comment_webhooks',
  'comment_polling',
  'public_comment_reply',
  'private_reply',
  'dm_in_window',
  'dm_outside_window_tagged',
  'dm_webhooks',
  'follow_status',
  'read_receipts',
  'delivery_receipts',
] as const

export type Capability = (typeof CAPABILITIES)[number]
