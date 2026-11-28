import type { Post } from '@autodm/shared'
import { Clapperboard, Image, Video } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '../../lib/format.ts'

const ICON = { reel: Clapperboard, video: Video, post: Image, story: Image } as const

export function PostTile({ post }: { post: Post }) {
  const { t } = useTranslation()
  const Icon = ICON[post.kind]
  return (
    <li className="overflow-hidden rounded-lg border bg-card">
      <div className="relative grid aspect-[4/5] place-items-center bg-gradient-to-br from-accent to-muted">
        {post.thumbnailUrl ? (
          <img src={post.thumbnailUrl} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" />
        ) : (
          <Icon className="size-8 text-primary/60" aria-hidden />
        )}
        <span className="absolute start-2 top-2 rounded-full bg-card/90 px-2 py-0.5 text-[0.6875rem] font-medium">
          {t(`accountDetail.posts.${post.kind}`)}
        </span>
      </div>
      <div className="p-3">
        <p className="line-clamp-2 text-sm leading-snug">{post.caption ?? '—'}</p>
        <p className="mt-1 text-xs text-muted-foreground">{formatDate(post.postedAt)}</p>
      </div>
    </li>
  )
}
