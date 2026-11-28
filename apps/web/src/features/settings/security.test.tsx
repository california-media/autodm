import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithRouter } from '../../test-utils.tsx'
import { TwoFactorSettings } from './SecuritySettings.tsx'

const client = vi.hoisted(() => ({
  twoFactor: { enable: vi.fn(), verifyTotp: vi.fn(), disable: vi.fn() },
  changePassword: vi.fn(),
}))
vi.mock('../../lib/auth-client.ts', () => ({ authClient: client }))
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,QR') } }))

beforeEach(() => vi.clearAllMocks())

describe('TwoFactorSettings', () => {
  it('turns on two-step sign-in: password → QR → code → backup codes', async () => {
    client.twoFactor.enable.mockResolvedValue({
      data: { totpURI: 'otpauth://totp/AutoDM:ana?secret=ABCDEF123&issuer=AutoDM', backupCodes: ['aaa-111', 'bbb-222'] },
      error: null,
    })
    client.twoFactor.verifyTotp.mockResolvedValue({ data: {}, error: null })
    const onChanged = vi.fn()
    const user = userEvent.setup()
    await renderWithRouter(<TwoFactorSettings enabled={false} onChanged={onChanged} />)
    expect(screen.getByText(en.settings.security.twoFactor.off)).toBeVisible()

    await user.click(screen.getByRole('button', { name: en.settings.security.twoFactor.enable }))
    await user.type(await screen.findByLabelText(en.settings.security.twoFactor.password), 'correct-horse-1')
    await user.click(screen.getByRole('button', { name: en.settings.security.twoFactor.continue }))

    expect(await screen.findByRole('img', { name: en.settings.security.twoFactor.scan })).toHaveAttribute('src', 'data:image/png;base64,QR')
    expect(screen.getByText('ABCDEF123')).toBeVisible()
    expect(client.twoFactor.enable).toHaveBeenCalledWith({ password: 'correct-horse-1' })

    await user.type(screen.getByLabelText(en.auth.fields.code), '123456')
    await user.click(screen.getByRole('button', { name: en.settings.security.twoFactor.verify }))
    expect(await screen.findByText('aaa-111')).toBeVisible()
    expect(client.twoFactor.verifyTotp).toHaveBeenCalledWith({ code: '123456' })

    await user.click(screen.getByRole('button', { name: en.settings.security.twoFactor.done }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('needs the password to turn it off', async () => {
    client.twoFactor.disable.mockResolvedValue({ data: {}, error: null })
    const onChanged = vi.fn()
    const user = userEvent.setup()
    await renderWithRouter(<TwoFactorSettings enabled onChanged={onChanged} />)
    await user.click(screen.getByRole('button', { name: en.settings.security.twoFactor.disable }))
    await user.type(await screen.findByLabelText(en.settings.security.twoFactor.password), 'correct-horse-1')
    await user.click(screen.getByRole('button', { name: en.settings.security.twoFactor.continue }))
    await waitFor(() => expect(client.twoFactor.disable).toHaveBeenCalledWith({ password: 'correct-horse-1' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })
})
