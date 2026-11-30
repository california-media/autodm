import { describe, expect, it } from 'vitest'
import { classifyGraphError } from './errors.ts'

describe('Instagram refusals in plain codes (go-live)', () => {
  it.each([
    [{ code: 190, message: 'Error validating access token' }, 400, 'token_invalid', false],
    [{ code: 4, message: 'Application request limit reached' }, 400, 'rate_limited', true],
    [{ code: 613, message: 'Calls exceeded' }, 400, 'rate_limited', true],
    [{ code: 10, error_subcode: 2534022, message: 'This message is sent outside of allowed window.' }, 400, 'outside_window', false],
    [{ code: 10, message: 'Application does not have permission for this action' }, 403, 'not_approved', false],
    [{ code: 3, message: 'Application does not have the capability to make this API call.' }, 400, 'not_approved', false],
    [{ code: 200, message: 'Permissions error' }, 403, 'not_approved', false],
    [{ code: 551, message: "This person isn't available right now." }, 400, 'user_unavailable', false],
    [{ code: 100, error_subcode: 2534014, message: 'No matching user found' }, 400, 'user_unavailable', false],
    [{ code: 368, message: 'The action attempted has been deemed abusive' }, 400, 'policy_block', false],
    [{ code: 100, message: 'A private reply has already been sent for this comment' }, 400, 'already_replied', false],
    [{ code: 2, message: 'Service temporarily unavailable' }, 503, 'temporary', true],
    [{ code: 80002, message: 'There have been too many calls to this Instagram account' }, 400, 'rate_limited', true],
    [{ code: 80006, message: 'There have been too many messaging requests' }, 400, 'rate_limited', true],
    [{ code: 1200, message: 'Temporary send message failure. Please try again later' }, 400, 'temporary', true],
    [{ code: 368, message: 'Already sent too many replies; temporarily blocked' }, 400, 'policy_block', false],
    [{ code: 100, message: 'Invalid parameter' }, 400, 'graph_100', false],
    [{ code: 200, message: 'The account owner has disabled access to Instagram Direct Messaging Outside of Instagram App.' }, 400, 'messages_access_off', false],
  ])('%o (HTTP %i) → %s', (error, status, providerCode, retryable) => {
    expect(classifyGraphError(error, status)).toEqual({ providerCode, retryable })
  })
})
