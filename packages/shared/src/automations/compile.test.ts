import { describe, expect, it } from 'vitest'
import { compileSimple } from './compile.ts'
import { validateGraph } from './graph.ts'
import type { Graph, GraphNode } from './graph.ts'
import { sampleForm } from './fixtures.ts'

const next = (g: Graph, from: string, when?: string) => g.edges.filter((e) => e.from === from && e.when === when).map((e) => e.to)
const typeOf = (g: Graph, id: string) => g.nodes.find((n) => n.id === id)?.type

describe('compileSimple', () => {
  it('builds a straight line without the follower check', () => {
    const g = compileSimple(sampleForm())
    expect(validateGraph(g)).toEqual({ ok: true })
    expect(g.nodes.map((n) => n.type)).toEqual(['trigger', 'public_reply', 'private_reply', 'end'])
    const pr = g.nodes.find((n) => n.type === 'private_reply')
    expect(pr?.config).toMatchObject({ text: 'Here is our price list', link: { label: 'Price list', url: 'https://example.com/prices' } })
  })

  it('skips disabled actions', () => {
    const g = compileSimple(sampleForm({ dm: { ...sampleForm().dm, enabled: false } }))
    expect(g.nodes.map((n) => n.type)).toEqual(['trigger', 'public_reply', 'end'])
  })

  it('asks for a tap, checks follow status and loops back for non-followers', () => {
    const form = sampleForm({ followGate: { ...sampleForm().followGate, enabled: true } })
    const g = compileSimple(form)
    expect(validateGraph(g)).toEqual({ ok: true })
    const pr = g.nodes.find((n) => n.type === 'private_reply')
    expect(pr?.config).toMatchObject({ text: 'Tap below to get the link', button: { title: "I'm following ✅" }, profileButton: { title: 'Visit profile' } })
    const [wait] = next(g, pr?.id ?? '')
    expect(typeOf(g, wait ?? '')).toBe('wait_for_tap')
    const [check] = next(g, wait ?? '', 'tapped')
    expect(typeOf(g, check ?? '')).toBe('follow_check')
    const [content] = next(g, check ?? '', 'following')
    expect(g.nodes.find((n) => n.id === content)?.config).toMatchObject({ text: 'Here is our price list' })
    const [nudge] = next(g, check ?? '', 'not_following')
    expect(g.nodes.find((n) => n.id === nudge)?.config).toMatchObject({
      text: 'Follow us first, then tap again',
      button: { title: "I'm following ✅" },
      profileButton: { title: 'Visit profile' },
    })
    expect(next(g, nudge ?? '')).toEqual([wait]) // same wait node: loops
    expect(next(g, check ?? '', 'unknown')).toEqual([content])
  })

  it('ends without content when Instagram cannot tell and the owner chose not to send', () => {
    const form = sampleForm({ followGate: { ...sampleForm().followGate, enabled: true, unknownBehaviour: 'skip' } })
    const g = compileSimple(form)
    const check = g.nodes.find((n) => n.type === 'follow_check')
    expect(typeOf(g, next(g, check?.id ?? '', 'unknown')[0] ?? '')).toBe('end')
  })
})

describe('validateGraph', () => {
  const t = { id: 't', type: 'trigger', config: {} } as const
  const e = { id: 'e', type: 'end', config: {} } as const

  it('needs exactly one trigger and existing edge targets', () => {
    expect(validateGraph({ nodes: [e], edges: [] })).toMatchObject({ ok: false })
    expect(validateGraph({ nodes: [t, { ...t, id: 't2' }, e], edges: [] })).toMatchObject({ ok: false })
    expect(validateGraph({ nodes: [t, e], edges: [{ from: 't', to: 'missing' }] })).toMatchObject({ ok: false })
  })

  it('rejects a loop that never waits for the person', () => {
    const a: GraphNode = { id: 'a', type: 'public_reply', config: { variants: ['x'] } }
    const loop = { nodes: [t, a, e], edges: [{ from: 't', to: 'a' }, { from: 'a', to: 'a' }] }
    expect(validateGraph(loop)).toMatchObject({ ok: false })
  })

  it('limits a graph to 25 nodes', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ id: `n${i}`, type: 'end', config: {} }) as const)
    expect(validateGraph({ nodes: [t, ...many], edges: [] })).toMatchObject({ ok: false })
  })
})
