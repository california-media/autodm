import { simpleAutomationSchema } from '@autodm/shared'
import type { AutomationDetail, ConnectedAccount, Post, SimpleAutomation } from '@autodm/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CheckCircle2, CircleAlert, Link2, Pause, Play, Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { z } from 'zod'
import { Alert, AlertDescription } from '../../components/ui/alert.tsx'
import { Button, buttonVariants } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { NativeSelect } from '../../components/ui/native-select.tsx'
import { Skeleton } from '../../components/ui/skeleton.tsx'
import { Switch } from '../../components/ui/switch.tsx'
import { Textarea } from '../../components/ui/textarea.tsx'
import { ApiError, apiFetch } from '../../lib/api.ts'
import { cn } from '../../lib/cn.ts'
import { accountsQuery } from '../../lib/workspace.ts'
import { accountDetailQuery } from '../accounts/AccountDetail.tsx'
import { FollowGateFields } from './FollowGateFields.tsx'
import { KeywordInput } from './KeywordInput.tsx'
import { AutomationPreview } from './Preview.tsx'
import { automationQuery, automationsKey } from './queries.ts'
import { ReplyVariants } from './ReplyVariants.tsx'

type Errors = Record<string, string>

export function defaultForm(t: TFunction, accounts: ConnectedAccount[]): SimpleAutomation {
  const account = accounts.find((a) => a.status === 'active') ?? accounts[0]
  return {
    name: t('automations.editor.defaultName'),
    accountId: account?.id ?? '',
    posts: { kind: 'all' },
    keywords: { anyComment: false, include: [t('automations.editor.defaults.keyword')], exclude: [], combine: 'any', match: 'contains' },
    publicReply: { enabled: true, variants: [t('automations.editor.defaults.publicReply')] },
    dm: { enabled: true, text: t('automations.editor.defaults.dm'), link: null },
    followGate: {
      enabled: false,
      prompt: t('automations.editor.gate.defaults.prompt'),
      buttonLabel: t('automations.editor.gate.defaults.button'),
      profileButtonLabel: t('automations.editor.gate.defaults.profileButton'),
      notFollowingText: t('automations.editor.gate.defaults.notFollowing'),
      unknownBehaviour: 'send',
    },
  }
}

function errorsOf(form: SimpleAutomation): Errors {
  const parsed = simpleAutomationSchema.safeParse(form)
  if (parsed.success) return {}
  const errors: Errors = {}
  for (const issue of parsed.error.issues) {
    const path = issue.path.join('.')
    errors[path] ??= issue.message
  }
  return errors
}

/** First error at `path` or any path under it (e.g. keywords.include.2). */
const errorUnder = (errors: Errors, path: string) => errors[path] ?? Object.entries(errors).find(([k]) => k.startsWith(`${path}.`))?.[1]

function Step({ n, title, toggle, children }: { n: number; title: string; toggle?: ReactNode; children?: ReactNode }) {
  return (
    <section className="grid gap-5 rounded-xl border bg-card p-5 sm:p-6">
      <div className="flex items-start gap-3.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-[0.8125rem] font-semibold text-accent-foreground tabular-nums">{n}</span>
        <div className="grid min-w-0 flex-1 gap-3">
          <h2 className="pt-0.5 font-semibold tracking-tight">{title}</h2>
          {toggle}
        </div>
      </div>
      {children ? <div className="grid gap-5 sm:ps-10.5">{children}</div> : null}
    </section>
  )
}

function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="flex items-center gap-3">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      <label htmlFor={id} className="text-[0.9375rem]">
        {label}
      </label>
    </div>
  )
}

function Choice<T extends string>({
  name,
  value,
  options,
  onChange,
  disabled,
}: {
  name: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  disabled?: boolean
}) {
  return (
    <div role="radiogroup" className="flex flex-wrap gap-2">
      {options.map((o) => (
        <label
          key={o.value}
          className={cn(
            'inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-sm transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/25',
            value === o.value ? 'border-primary bg-accent/60 font-medium' : 'hover:bg-muted',
            disabled && 'pointer-events-none opacity-60',
          )}
        >
          <input type="radio" name={name} className="sr-only" checked={value === o.value} disabled={disabled} onChange={() => onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  )
}

function PostPicker({ posts, selected, onChange, disabled }: { posts: Post[]; selected: string[]; onChange: (ids: string[]) => void; disabled?: boolean }) {
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id].slice(0, 20))
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {posts.map((p) => {
        const on = selected.includes(p.providerPostId)
        return (
          <li key={p.id}>
            <button
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => toggle(p.providerPostId)}
              className={cn(
                'flex h-full w-full items-start gap-2 rounded-lg border p-2.5 text-start text-[0.8125rem] leading-snug transition-colors',
                on ? 'border-primary bg-accent/60' : 'hover:bg-muted',
              )}
            >
              {p.thumbnailUrl ? <img src={p.thumbnailUrl} alt="" className="size-10 shrink-0 rounded object-cover" /> : <span className="size-10 shrink-0 rounded bg-muted" aria-hidden />}
              <span className="line-clamp-3">{p.caption ?? p.providerPostId}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

const json = z.object({ id: z.string() })

function EditorForm({
  slug,
  canManage,
  accounts,
  initial,
  detail,
  onCreated,
}: {
  slug: string
  canManage: boolean
  accounts: ConnectedAccount[]
  initial: SimpleAutomation
  detail: AutomationDetail | undefined
  onCreated: ((id: string) => void) | undefined
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [form, setForm] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [errors, setErrors] = useState<Errors>({})
  const [notice, setNotice] = useState<string | null>(null)
  const posts = useQuery({ ...accountDetailQuery(slug, form.accountId), enabled: Boolean(form.accountId) })
  const account = accounts.find((a) => a.id === form.accountId)
  const id = detail?.automation.id
  const status = detail?.automation.status
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)
  const readOnly = !canManage
  const err = (path: string) => (Object.keys(errors).length ? errorUnder(errors, path) : undefined)
  const set = (patch: Partial<SimpleAutomation>) => {
    setNotice(null)
    setForm((f) => ({ ...f, ...patch }))
  }

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: automationsKey(slug) })
    void queryClient.invalidateQueries({ queryKey: ['workspace', slug, 'overview'] })
  }
  const run = useMutation({
    mutationFn: async (action: 'create' | 'createAndActivate' | 'save' | 'activate' | 'pause' | 'resume') => {
      const body = JSON.stringify(form)
      if (action === 'create' || action === 'createAndActivate') {
        const created = await apiFetch(`/v1/w/${slug}/automations`, json, { method: 'POST', body })
        if (action === 'createAndActivate') await apiFetch(`/v1/w/${slug}/automations/${created.id}/activate`, z.unknown(), { method: 'POST' })
        return { action, id: created.id }
      }
      if (!id) throw new Error('missing id')
      if (action === 'save' || action === 'activate') await apiFetch(`/v1/w/${slug}/automations/${id}`, z.undefined(), { method: 'PUT', body })
      if (action !== 'save') await apiFetch(`/v1/w/${slug}/automations/${id}/${action}`, z.unknown(), { method: 'POST' })
      return { action, id }
    },
    onSuccess: ({ action, id: savedId }) => {
      // Pause and resume don't send the form, so they must not mark edits as saved.
      if (action !== 'pause' && action !== 'resume') setSaved(form)
      refresh()
      if (action === 'create' || action === 'createAndActivate') onCreated?.(savedId)
      else setNotice(action === 'save' ? t('automations.editor.saved') : action === 'activate' ? t('automations.editor.activated') : null)
    },
  })

  const accountKnown = accounts.some((a) => a.id === form.accountId)
  // Which button's action is running, so only that button spins.
  const doing = run.isPending ? run.variables : null
  const submit = (action: Parameters<typeof run.mutate>[0]) => {
    if (action !== 'pause' && action !== 'resume') {
      const found = errorsOf(form)
      if (!accountKnown) found.accountId = t('automations.editor.where.chooseAccount')
      setErrors(found)
      if (Object.keys(found).length) return
    }
    run.mutate(action)
  }

  const isNew = !detail
  const changesPending = dirty || Boolean(detail?.hasUnpublishedChanges)
  const serverError = run.error instanceof ApiError ? run.error.message : run.error ? t('common.errorGeneric') : null
  const nothingToSend = errors.publicReply

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <form
        className="grid gap-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          submit(isNew ? 'create' : 'save')
        }}
      >
        {readOnly ? (
          <Alert>
            <AlertDescription>{t('automations.editor.readOnly')}</AlertDescription>
          </Alert>
        ) : null}
        {status === 'active' ? (
          <Alert>
            <AlertDescription>{t('automations.editor.liveNote')}</AlertDescription>
          </Alert>
        ) : null}
        {detail?.overlaps.length ? (
          <Alert variant="info">
            <CircleAlert aria-hidden />
            <AlertDescription className="text-foreground">
              {t('automations.editor.overlap', { names: detail.overlaps.map((n) => `“${n}”`).join(', '), interpolation: { escapeValue: false } })}
            </AlertDescription>
          </Alert>
        ) : null}

        <FormField label={t('automations.editor.name')} hint={t('automations.editor.nameHint')} error={err('name')} className="max-w-md">
          <Input value={form.name} disabled={readOnly} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
        </FormField>

        <Step n={1} title={t('automations.editor.where.title')}>
          <FormField label={t('automations.editor.where.account')} error={err('accountId')} className="max-w-sm">
            <NativeSelect
              value={accountKnown ? form.accountId : ''}
              disabled={readOnly}
              onChange={(e) => set({ accountId: e.target.value, posts: { kind: 'all' } })}
            >
              {accountKnown ? null : (
                <option value="" disabled>
                  {t('automations.editor.where.chooseAccount')}
                </option>
              )}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  @{a.username}
                  {a.provider === 'mock' ? ` (${t('automations.editor.where.practice')})` : ''}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <Choice
            name="posts"
            value={form.posts.kind}
            disabled={readOnly}
            onChange={(kind) => set({ posts: kind === 'all' ? { kind: 'all' } : { kind: 'selected', postIds: [] } })}
            options={[
              { value: 'all', label: t('automations.editor.where.anyPost') },
              { value: 'selected', label: t('automations.editor.where.pickPosts') },
            ]}
          />
          {form.posts.kind === 'selected' ? (
            <div className="grid gap-2">
              {posts.data?.posts.length ? (
                <PostPicker
                  posts={posts.data.posts}
                  selected={form.posts.postIds}
                  disabled={readOnly}
                  onChange={(postIds) => set({ posts: { kind: 'selected', postIds } })}
                />
              ) : posts.isLoading ? (
                <Skeleton className="h-24 rounded-lg" />
              ) : (
                <p className="text-sm text-muted-foreground">{t('automations.editor.where.noPosts')}</p>
              )}
              <p className={cn('text-[0.8125rem]', err('posts') ? 'text-destructive' : 'text-muted-foreground')}>
                {err('posts') ?? t('automations.editor.where.pickHint')}
              </p>
            </div>
          ) : null}
        </Step>

        <Step n={2} title={t('automations.editor.when.title')}>
          <Choice
            name="trigger"
            value={form.keywords.anyComment ? 'any' : 'words'}
            disabled={readOnly}
            onChange={(v) => set({ keywords: { ...form.keywords, anyComment: v === 'any' } })}
            options={[
              { value: 'words', label: t('automations.editor.when.someWords') },
              { value: 'any', label: t('automations.editor.when.anyComment') },
            ]}
          />
          {form.keywords.anyComment ? null : (
            <>
              <KeywordInput
                label={t('automations.editor.when.words')}
                hint={t('automations.editor.when.wordsHint')}
                error={err('keywords.include')}
                words={form.keywords.include}
                disabled={readOnly}
                onChange={(include) => set({ keywords: { ...form.keywords, include } })}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label={t('automations.editor.when.match')}>
                  <NativeSelect
                    value={form.keywords.match}
                    disabled={readOnly}
                    onChange={(e) => set({ keywords: { ...form.keywords, match: e.target.value as SimpleAutomation['keywords']['match'] } })}
                  >
                    <option value="contains">{t('automations.editor.when.contains')}</option>
                    <option value="starts_with">{t('automations.editor.when.starts_with')}</option>
                    <option value="equals">{t('automations.editor.when.equals')}</option>
                  </NativeSelect>
                </FormField>
                {form.keywords.include.length > 1 ? (
                  <FormField label={t('automations.editor.when.combine')}>
                    <NativeSelect
                      value={form.keywords.combine}
                      disabled={readOnly}
                      onChange={(e) => set({ keywords: { ...form.keywords, combine: e.target.value === 'all' ? 'all' : 'any' } })}
                    >
                      <option value="any">{t('automations.editor.when.any')}</option>
                      <option value="all">{t('automations.editor.when.all')}</option>
                    </NativeSelect>
                  </FormField>
                ) : null}
              </div>
            </>
          )}
          <KeywordInput
            label={t('automations.editor.when.exclude')}
            hint={t('automations.editor.when.excludeHint')}
            error={err('keywords.exclude')}
            words={form.keywords.exclude}
            disabled={readOnly}
            onChange={(exclude) => set({ keywords: { ...form.keywords, exclude } })}
          />
        </Step>

        <Step
          n={3}
          title={t('automations.editor.public.title')}
          toggle={
            <Toggle
              label={t('automations.editor.public.toggle')}
              checked={form.publicReply.enabled}
              disabled={readOnly}
              onChange={(enabled) => set({ publicReply: { ...form.publicReply, enabled, variants: form.publicReply.variants.length ? form.publicReply.variants : [''] } })}
            />
          }
        >
          {form.publicReply.enabled ? (
            <>
              <ReplyVariants
                variants={form.publicReply.variants}
                disabled={readOnly}
                onChange={(variants) => set({ publicReply: { ...form.publicReply, variants } })}
                errorAt={(i) => errors[`publicReply.variants.${i}`] ?? (i === 0 ? errors['publicReply.variants'] : undefined)}
              />
              <p className="text-[0.8125rem] text-muted-foreground">{t('automations.editor.public.hint')}</p>
            </>
          ) : null}
        </Step>

        <Step
          n={4}
          title={t('automations.editor.dm.title')}
          toggle={
            <Toggle label={t('automations.editor.dm.toggle')} checked={form.dm.enabled} disabled={readOnly} onChange={(enabled) => set({ dm: { ...form.dm, enabled } })} />
          }
        >
          {form.dm.enabled ? (
            <>
              <FormField label={t('automations.editor.dm.text')} hint={t('automations.editor.dm.textHint')} error={err('dm.text')}>
                <Textarea rows={3} value={form.dm.text} disabled={readOnly} maxLength={1000} onChange={(e) => set({ dm: { ...form.dm, text: e.target.value } })} />
              </FormField>
              {form.dm.link ? (
                <div className="grid items-start gap-4 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
                  <FormField label={t('automations.editor.dm.linkLabel')} error={err('dm.link.label')}>
                    <Input
                      value={form.dm.link.label}
                      disabled={readOnly}
                      maxLength={20}
                      onChange={(e) => set({ dm: { ...form.dm, link: { label: e.target.value, url: form.dm.link?.url ?? '' } } })}
                    />
                  </FormField>
                  <FormField label={t('automations.editor.dm.linkUrl')} error={err('dm.link.url')}>
                    <Input
                      type="url"
                      inputMode="url"
                      placeholder="https://"
                      value={form.dm.link.url}
                      disabled={readOnly}
                      onChange={(e) => set({ dm: { ...form.dm, link: { label: form.dm.link?.label ?? '', url: e.target.value } } })}
                    />
                  </FormField>
                  {readOnly ? null : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="sm:mt-7"
                      aria-label={t('automations.editor.dm.removeLink')}
                      onClick={() => set({ dm: { ...form.dm, link: null } })}
                    >
                      <X aria-hidden />
                    </Button>
                  )}
                </div>
              ) : readOnly ? null : (
                <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => set({ dm: { ...form.dm, link: { label: '', url: '' } } })}>
                  <Link2 aria-hidden />
                  {t('automations.editor.dm.addLink')}
                </Button>
              )}
            </>
          ) : null}
        </Step>

        <Step
          n={5}
          title={t('automations.editor.gate.title')}
          toggle={
            <>
              <Toggle
                label={t('automations.editor.gate.toggle')}
                checked={form.followGate.enabled}
                disabled={readOnly}
                onChange={(enabled) => set({ followGate: { ...form.followGate, enabled } })}
              />
              {errors['followGate.enabled'] ? <p className="text-[0.8125rem] text-destructive">{errors['followGate.enabled']}</p> : null}
            </>
          }
        >
          {form.followGate.enabled ? (
            <FollowGateFields
              gate={form.followGate}
              disabled={readOnly}
              onChange={(followGate) => set({ followGate })}
              errorAt={(field) => errors[`followGate.${field}`]}
            />
          ) : null}
        </Step>

        {readOnly ? null : (
          <div className="sticky bottom-0 z-10 -mx-1 grid gap-3 border-t bg-background/95 px-1 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/80">
            {nothingToSend ? <p className="text-sm text-destructive">{nothingToSend}</p> : null}
            {Object.keys(errors).length && !nothingToSend ? <p className="text-sm text-destructive">{t('automations.editor.fixErrors')}</p> : null}
            {serverError ? <p className="text-sm text-destructive">{serverError}</p> : null}
            {notice ? (
              <p className="flex items-center gap-1.5 text-sm text-success">
                <CheckCircle2 className="size-4" aria-hidden />
                {notice}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              {isNew ? (
                <>
                  <Button type="button" loading={doing === 'createAndActivate'} disabled={run.isPending} onClick={() => submit('createAndActivate')}>
                    {t('automations.editor.createAndActivate')}
                  </Button>
                  <Button type="submit" variant="outline" loading={doing === 'create'} disabled={run.isPending}>
                    {t('automations.editor.create')}
                  </Button>
                </>
              ) : (
                <>
                  {status === 'draft' || changesPending ? (
                    <Button type="button" loading={doing === 'activate'} disabled={run.isPending} onClick={() => submit('activate')}>
                      {status === 'draft' ? t('automations.editor.activate') : t('automations.editor.activateChanges')}
                    </Button>
                  ) : null}
                  <Button type="submit" variant="outline" loading={doing === 'save'} disabled={run.isPending || !dirty}>
                    {t('automations.editor.save')}
                  </Button>
                  {status === 'active' ? (
                    <Button type="button" variant="ghost" loading={doing === 'pause'} disabled={run.isPending} onClick={() => submit('pause')}>
                      <Pause aria-hidden />
                      {t('automations.editor.pause')}
                    </Button>
                  ) : status === 'paused' ? (
                    <Button type="button" variant="ghost" loading={doing === 'resume'} disabled={run.isPending} onClick={() => submit('resume')}>
                      <Play aria-hidden />
                      {t('automations.editor.resume')}
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          </div>
        )}
      </form>
      <aside className="grid gap-4 lg:sticky lg:top-6">
        <AutomationPreview form={form} username={account?.username ?? 'you'} />
      </aside>
    </div>
  )
}

/** Spec §12 simple mode: one page of plain-language sections, with a live preview beside it. */
export function AutomationEditor({
  slug,
  canManage,
  automationId,
  onCreated,
}: {
  slug: string
  canManage: boolean
  automationId?: string
  onCreated?: (id: string) => void
}) {
  const { t } = useTranslation()
  const accounts = useQuery(accountsQuery(slug))
  const detail = useQuery({ ...automationQuery(slug, automationId ?? ''), enabled: Boolean(automationId) })

  if (!accounts.data || (automationId && !detail.data)) return <Skeleton className="h-[32rem] rounded-xl" />
  if (!automationId && accounts.data.accounts.length === 0) {
    return (
      <div className="grid justify-items-start gap-4 rounded-xl border border-dashed p-8">
        <p className="max-w-md text-[0.9375rem] text-muted-foreground">{t('automations.editor.noAccounts')}</p>
        <Link to="/w/$workspace/accounts" params={{ workspace: slug }} className={buttonVariants()}>
          <Plus aria-hidden />
          {t('automations.editor.connect')}
        </Link>
      </div>
    )
  }
  return (
    <EditorForm
      key={automationId ?? 'new'}
      slug={slug}
      canManage={canManage}
      accounts={accounts.data.accounts}
      initial={detail.data?.automation.form ?? defaultForm(t, accounts.data.accounts)}
      detail={detail.data}
      onCreated={onCreated}
    />
  )
}
