export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path
        d="M9 11.5A3.5 3.5 0 0 1 12.5 8h7A3.5 3.5 0 0 1 23 11.5v5a3.5 3.5 0 0 1-3.5 3.5H15l-4.2 3.4a.5.5 0 0 1-.8-.4V20a3.5 3.5 0 0 1-1-2.4z"
        className="fill-primary-foreground"
      />
      <circle cx="21.5" cy="9.5" r="3.5" className="fill-success stroke-primary" strokeWidth="1.5" />
    </svg>
  )
}

export function Wordmark({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-[1.0625rem] font-semibold tracking-[-0.02em]">
      <LogoMark className="size-7" />
      {label}
    </span>
  )
}
