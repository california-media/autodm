import { z } from 'zod'
import { linkSchema } from './schema.ts'

/** Spec §10.3: no run executes more than this many nodes, and no graph has more nodes than this. */
export const MAX_GRAPH_NODES = 25
export const MAX_RUN_STEPS = 25

const buttonSchema = z.object({ title: z.string().min(1).max(20) })
const positionSchema = z.object({ x: z.number(), y: z.number() }).optional()
const messageConfig = z.object({
  text: z.string().min(1).max(1000),
  link: linkSchema.nullable().optional(),
  /** The tap AutoDM waits for: sent as a postback button. */
  button: buttonSchema.optional(),
  /** A second button that opens the account's own Instagram profile (its address is known at send time). */
  profileButton: buttonSchema.optional(),
})

const node = <T extends string, C extends z.ZodType>(type: T, config: C) =>
  z.object({ id: z.string().min(1).max(40), type: z.literal(type), config, position: positionSchema })

/** Spec §10.5 node types available in Phase 4a. Later phases add AI, delays, tagging and more. */
export const graphNodeSchema = z.discriminatedUnion('type', [
  node('trigger', z.object({})),
  node('public_reply', z.object({ variants: z.array(z.string().min(1).max(300)).min(1).max(5) })),
  node('private_reply', messageConfig),
  node('wait_for_tap', z.object({})),
  node('follow_check', z.object({})),
  node('send_message', messageConfig),
  node('end', z.object({})),
])
export type GraphNode = z.infer<typeof graphNodeSchema>
export type GraphNodeType = GraphNode['type']

export const EDGE_CONDITIONS = ['following', 'not_following', 'unknown', 'tapped'] as const
export type EdgeCondition = (typeof EDGE_CONDITIONS)[number]

export const graphEdgeSchema = z.object({ from: z.string(), to: z.string(), when: z.enum(EDGE_CONDITIONS).optional() })
export type GraphEdge = z.infer<typeof graphEdgeSchema>

export const graphSchema = z.object({ nodes: z.array(graphNodeSchema), edges: z.array(graphEdgeSchema) })
export type Graph = z.infer<typeof graphSchema>

export type GraphValidation = { ok: true } | { ok: false; errors: string[] }

/** Graph rules (spec §10.3, §10.6): one trigger, real edge targets, ≤ 25 nodes, every loop waits for the person. */
export function validateGraph(input: Graph): GraphValidation {
  const parsed = graphSchema.safeParse(input)
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }
  const g = parsed.data
  const errors: string[] = []
  const ids = new Set(g.nodes.map((n) => n.id))
  if (ids.size !== g.nodes.length) errors.push('Node ids must be unique')
  if (g.nodes.length > MAX_GRAPH_NODES) errors.push(`Use at most ${MAX_GRAPH_NODES} steps`)
  if (g.nodes.filter((n) => n.type === 'trigger').length !== 1) errors.push('A workflow needs exactly one trigger')
  for (const e of g.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) errors.push(`Connection ${e.from} → ${e.to} points to a missing step`)
  }
  if (hasLoopWithoutWait(g)) errors.push('A loop must wait for the person before repeating')
  return errors.length ? { ok: false, errors } : { ok: true }
}

function hasLoopWithoutWait(g: Graph): boolean {
  const waits = new Set(g.nodes.filter((n) => n.type === 'wait_for_tap').map((n) => n.id))
  const out = new Map<string, string[]>()
  for (const e of g.edges) {
    if (waits.has(e.from) || waits.has(e.to)) continue // a loop through a wait is paced by the person
    out.set(e.from, [...(out.get(e.from) ?? []), e.to])
  }
  const state = new Map<string, 'visiting' | 'done'>()
  const visit = (id: string): boolean => {
    if (state.get(id) === 'visiting') return true
    if (state.get(id) === 'done') return false
    state.set(id, 'visiting')
    const cyclic = (out.get(id) ?? []).some(visit)
    state.set(id, 'done')
    return cyclic
  }
  return g.nodes.some((n) => visit(n.id))
}

/** The next node after `from` (optionally along a condition). */
export function nextNodeId(g: Graph, from: string, when?: EdgeCondition): string | null {
  return g.edges.find((e) => e.from === from && e.when === when)?.to ?? null
}

/** Follow-gate quick replies carry `autodm:<runId>:<nodeId>` so a tap resumes exactly that run. */
export const tapPayload = (runId: string, nodeId: string) => `autodm:${runId}:${nodeId}`
export function parseTapPayload(payload: string | undefined | null): { runId: string; nodeId: string } | null {
  const m = /^autodm:([0-9a-f]{24}):([\w-]{1,40})$/i.exec(payload ?? '')
  return m?.[1] && m[2] ? { runId: m[1], nodeId: m[2] } : null
}

/** How a message with an optional link reads in Instagram (the link goes in the text). */
export function messageWithLink(text: string, link: { label: string; url: string } | null | undefined): string {
  return link ? `${text}\n\n${link.label}: ${link.url}` : text
}
