import { Avatar as AvatarPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn.ts'

/** Avatar with an initial fallback (no external image needed). */
export function Avatar({
  src,
  name,
  className,
  ...props
}: ComponentProps<typeof AvatarPrimitive.Root> & { src?: string | null; name: string }) {
  const initial = name.trim().charAt(0).toUpperCase() || '?'
  return (
    <AvatarPrimitive.Root
      className={cn('relative inline-flex size-9 shrink-0 overflow-hidden rounded-full bg-accent', className)}
      {...props}
    >
      {src ? <AvatarPrimitive.Image src={src} alt="" className="size-full object-cover" /> : null}
      <AvatarPrimitive.Fallback className="grid size-full place-items-center text-sm font-semibold text-accent-foreground">
        {initial}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  )
}
