import { messageWithLink } from '@autodm/shared'
import type { SimpleAutomation } from '@autodm/shared'
import { useTranslation } from 'react-i18next'
import { Avatar } from '../../components/ui/avatar.tsx'

function Bubble({ from, children, tone }: { from: 'them' | 'you'; children: React.ReactNode; tone?: 'muted' }) {
  return (
    <div className={from === 'you' ? 'flex justify-end' : 'flex'}>
      <div
        className={
          from === 'you'
            ? 'max-w-[85%] rounded-2xl rounded-ee-md bg-primary px-3.5 py-2 text-[0.875rem] leading-snug whitespace-pre-line text-primary-foreground'
            : `max-w-[85%] rounded-2xl rounded-es-md px-3.5 py-2 text-[0.875rem] leading-snug whitespace-pre-line ${tone === 'muted' ? 'bg-muted text-muted-foreground' : 'bg-muted'}`
        }
      >
        {children}
      </div>
    </div>
  )
}

/** Instagram's button card: the message, then each button as its own row underneath. */
function ButtonCard({ text, buttons }: { text: string; buttons: string[] }) {
  return (
    <div className="flex justify-end">
      <div className="w-64 max-w-[85%] overflow-hidden rounded-2xl rounded-ee-md border bg-card text-[0.875rem]">
        <p className="px-3.5 py-2.5 leading-snug whitespace-pre-line break-words">{text}</p>
        {buttons.map((b, i) => (
          // Labels can repeat while typing; position is their identity.
          <p key={`${b}-${i}`} className="border-t px-3.5 py-2 text-center font-semibold break-words text-primary">
            {b}
          </p>
        ))}
      </div>
    </div>
  )
}

/** What the commenter sees, step by step: the comment, the public reply, and the private messages. */
export function AutomationPreview({ form, username }: { form: SimpleAutomation; username: string }) {
  const { t } = useTranslation()
  const keyword = form.keywords.anyComment ? '😍' : (form.keywords.include[0] ?? '…')
  const reply = form.publicReply.variants.find((v) => v.trim()) ?? ''
  const link = form.dm.link?.url ? form.dm.link : null
  return (
    <section aria-labelledby="preview-title" className="grid gap-4 rounded-xl border bg-card p-5">
      <h2 id="preview-title" className="text-sm font-semibold">
        {t('automations.preview.title')}
      </h2>
      <div className="grid gap-2.5">
        <p className="text-xs font-medium text-muted-foreground">{t('automations.preview.comments')}</p>
        <div className="flex gap-2.5">
          <Avatar name="fan" className="size-7 text-xs" />
          <p className="text-[0.875rem]">
            <span className="font-semibold">{t('automations.preview.fan')}</span> {keyword}
          </p>
        </div>
        {form.publicReply.enabled && reply ? (
          <div className="ms-9 flex gap-2.5">
            <Avatar name={username} className="size-6 text-[0.625rem]" />
            <p className="text-[0.875rem]">
              <span className="font-semibold">{username}</span> {reply}
            </p>
          </div>
        ) : null}
      </div>
      {form.dm.enabled ? (
        <div className="grid gap-2 border-t pt-4">
          <p className="text-xs font-medium text-muted-foreground">{t('automations.preview.inbox')}</p>
          {form.followGate.enabled ? (
            <>
              <ButtonCard text={form.followGate.prompt} buttons={[form.followGate.profileButtonLabel, form.followGate.buttonLabel].filter((b) => b.trim())} />
              <Bubble from="them" tone="muted">
                {form.followGate.buttonLabel.trim() || t('automations.preview.tapped')}
              </Bubble>
            </>
          ) : null}
          <Bubble from="you">{messageWithLink(form.dm.text, link)}</Bubble>
        </div>
      ) : null}
    </section>
  )
}
