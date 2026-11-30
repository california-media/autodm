import {
  activateAutomation,
  archiveAutomation,
  createAutomation,
  duplicateAutomation,
  getAutomation,
  listAutomations,
  pauseAutomation,
  resumeAutomation,
  updateDraft,
} from '@autodm/core/automations'
import { listAutomationRuns, retryAutomationRun } from '@autodm/core/engine'
import { parseKeyring } from '@autodm/core/security'
import { runRetriedSchema, simpleAutomationSchema } from '@autodm/shared'
import type { AutomationDetail, AutomationList, AutomationRunList } from '@autodm/shared'
import { Hono } from 'hono'
import { requireUser } from '../middleware/session.ts'
import { requireMember } from '../middleware/tenant.ts'
import type { AppDeps, AppEnv } from '../types.ts'
import { parseBody } from '../validate.ts'

/** Spec §10.6 lifecycle: draft → activate (new version) → pause/resume → duplicate → delete (archive). */
export function automationRoutes(deps: AppDeps) {
  const user = requireUser(deps.auth)
  const member = requireMember(deps)
  const manager = requireMember(deps, { manage: true })
  const keyring = parseKeyring(deps.env.TOKEN_ENCRYPTION_KEYS)

  return new Hono<AppEnv>()
    .get('/w/:workspace/automations', user, member, async (c) => {
      const body: AutomationList = { automations: await listAutomations(c.get('tenant').scope) }
      return c.json(body)
    })
    .post('/w/:workspace/automations', user, manager, async (c) => {
      const form = await parseBody(c, simpleAutomationSchema)
      return c.json(await createAutomation(c.get('tenant').scope, c.get('user').id, form), 201)
    })
    .get('/w/:workspace/automations/:id', user, member, async (c) => {
      const { automation: a, hasUnpublishedChanges, overlaps } = await getAutomation(c.get('tenant').scope, c.req.param('id'))
      const body: AutomationDetail = {
        automation: {
          id: a._id.toHexString(),
          name: a.name,
          status: a.status,
          form: a.form,
          activeVersion: a.activeVersion,
          stats: a.stats,
          createdAt: a.createdAt.toISOString(),
          updatedAt: a.updatedAt.toISOString(),
        },
        hasUnpublishedChanges,
        overlaps,
      }
      return c.json(body)
    })
    .get('/w/:workspace/automations/:id/runs', user, member, async (c) => {
      const body: AutomationRunList = { runs: await listAutomationRuns(c.get('tenant').scope, c.req.param('id')) }
      return c.json(body)
    })
    .post('/w/:workspace/automations/:id/runs/:runId/retry', user, manager, async (c) => {
      const tenant = c.get('tenant')
      const retried = await retryAutomationRun(
        { data: deps.data, env: deps.env, keyring, logger: c.get('logger'), queue: deps.queue },
        tenant.orgId,
        c.req.param('id'),
        c.req.param('runId'),
      )
      return c.json(runRetriedSchema.parse({ retried }))
    })
    .put('/w/:workspace/automations/:id', user, manager, async (c) => {
      const form = await parseBody(c, simpleAutomationSchema)
      await updateDraft(c.get('tenant').scope, c.req.param('id'), form)
      return c.body(null, 204)
    })
    .post('/w/:workspace/automations/:id/activate', user, manager, async (c) => {
      return c.json(await activateAutomation(c.get('tenant').scope, c.req.param('id'), c.get('user').id))
    })
    .post('/w/:workspace/automations/:id/pause', user, manager, async (c) => {
      await pauseAutomation(c.get('tenant').scope, c.req.param('id'), c.get('user').id)
      return c.body(null, 204)
    })
    .post('/w/:workspace/automations/:id/resume', user, manager, async (c) => {
      await resumeAutomation(c.get('tenant').scope, c.req.param('id'), c.get('user').id)
      return c.body(null, 204)
    })
    .post('/w/:workspace/automations/:id/duplicate', user, manager, async (c) => {
      return c.json(await duplicateAutomation(c.get('tenant').scope, c.req.param('id'), c.get('user').id), 201)
    })
    .delete('/w/:workspace/automations/:id', user, manager, async (c) => {
      await archiveAutomation(c.get('tenant').scope, c.req.param('id'), c.get('user').id)
      return c.body(null, 204)
    })
}
