import type { Graph, GraphEdge, GraphNode } from './graph.ts'
import type { SimpleAutomation } from './schema.ts'

/**
 * Simple mode → workflow graph (spec §10.5). Without a follower check:
 * trigger → [public reply] → [private reply with the message] → end.
 * With one: the private reply asks for a tap, the tap triggers a follow check, followers get the message,
 * non-followers get a nudge that loops back to the same wait, and "can't tell" follows the owner's choice.
 */
export function compileSimple(form: SimpleAutomation): Graph {
  const nodes: GraphNode[] = [{ id: 'trigger', type: 'trigger', config: {} }]
  const edges: GraphEdge[] = []
  let tail = 'trigger'
  const chain = (n: GraphNode) => {
    nodes.push(n)
    edges.push({ from: tail, to: n.id })
    tail = n.id
  }
  const link = form.dm.link ?? null

  if (form.publicReply.enabled) chain({ id: 'public_reply', type: 'public_reply', config: { variants: form.publicReply.variants } })

  if (form.dm.enabled && !form.followGate.enabled) {
    chain({ id: 'private_reply', type: 'private_reply', config: { text: form.dm.text, link } })
  }

  if (form.dm.enabled && form.followGate.enabled) {
    const button = { title: form.followGate.buttonLabel }
    const profileButton = { title: form.followGate.profileButtonLabel }
    chain({ id: 'private_reply', type: 'private_reply', config: { text: form.followGate.prompt, button, profileButton } })
    chain({ id: 'wait_tap', type: 'wait_for_tap', config: {} })
    nodes.push(
      { id: 'follow_check', type: 'follow_check', config: {} },
      { id: 'send_content', type: 'send_message', config: { text: form.dm.text, link } },
      { id: 'not_following', type: 'send_message', config: { text: form.followGate.notFollowingText, button, profileButton } },
      { id: 'end', type: 'end', config: {} },
    )
    edges.push(
      { from: 'wait_tap', to: 'follow_check', when: 'tapped' },
      { from: 'follow_check', to: 'send_content', when: 'following' },
      { from: 'follow_check', to: 'not_following', when: 'not_following' },
      { from: 'follow_check', to: form.followGate.unknownBehaviour === 'send' ? 'send_content' : 'end', when: 'unknown' },
      { from: 'not_following', to: 'wait_tap' },
      { from: 'send_content', to: 'end' },
    )
    return { nodes, edges }
  }

  chain({ id: 'end', type: 'end', config: {} })
  return { nodes, edges }
}
