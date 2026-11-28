import type { ReactNode } from 'react'
import { Wordmark } from './Wordmark.tsx'

export const CONTACT_EMAIL: string = import.meta.env.VITE_CONTACT_EMAIL ?? 'privacy@autodm.app'
export const LAST_UPDATED = '28 November 2026'

/** Shared frame for the legal pages (English legal text; prerendered, no JavaScript). */
export function LegalLayout({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex w-full max-w-3xl items-center px-6 py-6">
        <a href="/" aria-label="AutoDM home" className="rounded-md">
          <Wordmark label="AutoDM" />
        </a>
      </header>
      <main className="mx-auto w-full max-w-3xl px-6 pt-6 pb-24">
        <article className="max-w-prose">
          <h1 className="text-[2.25rem] leading-tight font-semibold tracking-[-0.03em]">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">Last updated {LAST_UPDATED}</p>
          <p className="mt-6 text-lg leading-relaxed text-muted-foreground">{intro}</p>
          <div className="mt-10 grid gap-8 leading-relaxed [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-tight [&_li]:mt-1.5 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:ps-5">
            {children}
          </div>
          <p className="mt-12 border-t pt-6 text-sm text-muted-foreground">
            Questions? Write to <a className="font-medium text-primary hover:underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          </p>
        </article>
      </main>
    </div>
  )
}
