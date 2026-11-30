import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithI18n } from '../../test-utils.tsx'
import { DeletionStatusMessage } from './status.tsx'

describe('data deletion status (unified review I2)', () => {
  it('claims deletion only when AutoDM held data', () => {
    renderWithI18n(<DeletionStatusMessage status="completed" />)
    expect(screen.getByText('Your data has been deleted from AutoDM.')).toBeVisible()
  })

  it('says plainly when there was nothing to delete', () => {
    renderWithI18n(<DeletionStatusMessage status="not_found" />)
    expect(screen.getByText(/no data linked to this request/)).toBeVisible()
  })
})
