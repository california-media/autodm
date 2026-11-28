import { createFileRoute, notFound } from '@tanstack/react-router'
import { Badge } from '../../components/ui/badge.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../../components/ui/card.tsx'
import { Separator } from '../../components/ui/separator.tsx'
import { Skeleton } from '../../components/ui/skeleton.tsx'
import { ThemeToggle } from '../../theme/ThemeToggle.tsx'

/** Developer style guide. Only exists in `vite dev`. */
export const Route = createFileRoute('/dev/design')({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound()
  },
  component: DesignPage,
})

const TOKENS = [
  'background',
  'foreground',
  'card',
  'muted',
  'muted-foreground',
  'border',
  'primary',
  'accent',
  'accent-foreground',
  'success',
  'warning',
  'destructive',
] as const

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-sm font-semibold text-muted-foreground">{title}</h2>
      {children}
    </section>
  )
}

function DesignPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-12 px-6 py-10">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Design system</h1>
        <ThemeToggle />
      </header>

      <Section title="Color tokens">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {TOKENS.map((token) => (
            <div key={token} className="overflow-hidden rounded-lg border">
              <div className="h-14" style={{ background: `var(--${token})` }} />
              <p className="px-3 py-2 font-medium text-xs">{token}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Type scale">
        <div className="space-y-3">
          <p className="text-[4.25rem] leading-[1.02] font-[680] tracking-[-0.038em]">Display</p>
          <p className="text-4xl font-semibold tracking-tight">Heading 1</p>
          <p className="text-2xl font-semibold tracking-tight">Heading 2</p>
          <p className="text-lg font-semibold">Heading 3</p>
          <p className="max-w-prose leading-relaxed">
            Body text sits at 16px with relaxed leading and a line length under 80 characters, so longer
            explanations stay easy to read.
          </p>
          <p className="text-sm text-muted-foreground">Secondary text for hints and metadata.</p>
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Activate automation</Button>
          <Button variant="secondary">Save draft</Button>
          <Button variant="outline">Preview</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="destructive">Disconnect</Button>
          <Button variant="link">Learn more</Button>
          <Button size="sm">Small</Button>
          <Button size="lg">Large</Button>
          <Button disabled>Disabled</Button>
        </div>
      </Section>

      <Section title="Badges">
        <div className="flex flex-wrap gap-2">
          <Badge>Draft</Badge>
          <Badge variant="success">Live</Badge>
          <Badge variant="warning">Needs attention</Badge>
          <Badge variant="destructive">Disconnected</Badge>
          <Badge variant="outline">Instagram</Badge>
        </div>
      </Section>

      <Section title="Card and loading state">
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>PRICE keyword on latest Reel</CardTitle>
              <CardDescription>Replies in public and sends the price list by DM.</CardDescription>
            </CardHeader>
            <CardContent>
              <Separator />
            </CardContent>
            <CardFooter>
              <Button size="sm">Edit</Button>
              <Button size="sm" variant="ghost">
                Pause
              </Button>
            </CardFooter>
          </Card>
          <Card>
            <CardHeader>
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-full" />
            </CardHeader>
            <CardContent className="space-y-2">
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-1/2" />
            </CardContent>
          </Card>
        </div>
      </Section>
    </main>
  )
}
