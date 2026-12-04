import type { Post } from '@autodm/shared'
import { useMutation } from '@tanstack/react-query'
import { CheckCircle2, FlaskConical } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Button } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { NativeSelect } from '../../components/ui/native-select.tsx'
import { Textarea } from '../../components/ui/textarea.tsx'
import { ApiError, apiFetch } from '../../lib/api.ts'

/** Pretend to be a follower: the comment goes through the same pipeline as a real Instagram comment. */
export function PracticeComposer({ slug, accountId, posts, onSent }: { slug: string; accountId: string; posts: Post[]; onSent: () => void }) {
  const { t } = useTranslation()
  const [username, setUsername] = useState('happy.customer')
  const [postId, setPostId] = useState(posts[0]?.providerPostId ?? '')
  const [text, setText] = useState('PRICE please')
  const [sent, setSent] = useState(false)

  const send = useMutation({
    mutationFn: () =>
      apiFetch(`/v1/w/${slug}/practice/comments`, z.object({ accepted: z.number() }), {
        method: 'POST',
        body: JSON.stringify({ accountId, postId, username, text }),
      }),
    onSuccess: () => {
      setSent(true)
      onSent()
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSent(false)
    send.mutate()
  }

  return (
    <section aria-labelledby="practice-title" className="rounded-xl border border-primary/25 bg-accent/40 p-5">
      <div className="flex items-center gap-2">
        <FlaskConical className="size-4 text-primary" aria-hidden />
        <h2 id="practice-title" className="font-semibold tracking-tight">
          {t('accountDetail.practice.title')}
        </h2>
      </div>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t('accountDetail.practice.body')}</p>
      <form onSubmit={submit} className="mt-4 grid gap-4">
        <FormField label={t('accountDetail.practice.username')}>
          <Input value={username} onChange={(e) => setUsername(e.target.value.trim().toLowerCase())} autoCapitalize="none" spellCheck={false} />
        </FormField>
        <FormField label={t('accountDetail.practice.post')}>
          <NativeSelect value={postId} onChange={(e) => setPostId(e.target.value)}>
            {posts.map((p) => (
              <option key={p.providerPostId} value={p.providerPostId}>
                {p.caption ?? p.providerPostId}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField
          label={t('accountDetail.practice.text')}
          error={send.error instanceof ApiError ? send.error.message : send.isError ? t('common.errorGeneric') : undefined}
        >
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={2200} />
        </FormField>
        <Button type="submit" loading={send.isPending} disabled={!postId || !text.trim()}>
          {t('accountDetail.practice.send')}
        </Button>
        {sent ? (
          <p role="status" className="flex items-center gap-1.5 text-sm text-success">
            <CheckCircle2 className="size-4" aria-hidden />
            {t('accountDetail.practice.sent')}
          </p>
        ) : null}
      </form>
    </section>
  )
}
