import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithI18n } from '../../test-utils.tsx'
import { ForgotForm } from './ForgotForm.tsx'
import { GoogleButton } from './GoogleButton.tsx'
import { SignInForm } from './SignInForm.tsx'
import { SignUpForm } from './SignUpForm.tsx'

const client = vi.hoisted(() => ({
  signUp: { email: vi.fn() },
  signIn: { email: vi.fn(), social: vi.fn() },
  sendVerificationEmail: vi.fn(),
  requestPasswordReset: vi.fn(),
}))
vi.mock('../../lib/auth-client.ts', () => ({ authClient: client }))

beforeEach(() => vi.clearAllMocks())

describe('SignUpForm', () => {
  it('explains a too-short password before calling the server', async () => {
    const user = userEvent.setup()
    renderWithI18n(<SignUpForm onSignedUp={vi.fn()} />)
    await user.type(screen.getByLabelText(en.auth.fields.name), 'Ana')
    await user.type(screen.getByLabelText(en.auth.fields.email), 'ana@x.test')
    await user.type(screen.getByLabelText(en.auth.fields.password), 'short')
    await user.click(screen.getByRole('button', { name: en.auth.signUp.submit }))
    expect(await screen.findByText(en.auth.errors.passwordTooShort)).toBeVisible()
    expect(client.signUp.email).not.toHaveBeenCalled()
  })

  it('creates the account with a return link to onboarding', async () => {
    client.signUp.email.mockResolvedValue({ data: {}, error: null })
    const onSignedUp = vi.fn()
    const user = userEvent.setup()
    renderWithI18n(<SignUpForm onSignedUp={onSignedUp} />)
    await user.type(screen.getByLabelText(en.auth.fields.name), 'Ana')
    await user.type(screen.getByLabelText(en.auth.fields.email), 'ana@x.test')
    await user.type(screen.getByLabelText(en.auth.fields.password), 'correct-horse-1')
    await user.click(screen.getByRole('button', { name: en.auth.signUp.submit }))
    await waitFor(() => expect(onSignedUp).toHaveBeenCalledWith('ana@x.test'))
    expect(client.signUp.email).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Ana', email: 'ana@x.test', callbackURL: expect.stringMatching(/\/welcome$/) }),
    )
  })

  it('says when the email is already registered', async () => {
    client.signUp.email.mockResolvedValue({ data: null, error: { status: 422, code: 'USER_ALREADY_EXISTS' } })
    const user = userEvent.setup()
    renderWithI18n(<SignUpForm onSignedUp={vi.fn()} />)
    await user.type(screen.getByLabelText(en.auth.fields.name), 'Ana')
    await user.type(screen.getByLabelText(en.auth.fields.email), 'ana@x.test')
    await user.type(screen.getByLabelText(en.auth.fields.password), 'correct-horse-1')
    await user.click(screen.getByRole('button', { name: en.auth.signUp.submit }))
    expect(await screen.findByText(en.auth.errors.emailTaken)).toBeVisible()
  })
})

describe('SignInForm', () => {
  async function submit(onSignedIn = vi.fn(), onTwoFactor = vi.fn()) {
    const user = userEvent.setup()
    renderWithI18n(<SignInForm onSignedIn={onSignedIn} onTwoFactor={onTwoFactor} />)
    await user.type(screen.getByLabelText(en.auth.fields.email), 'ana@x.test')
    await user.type(screen.getByLabelText(en.auth.fields.password), 'correct-horse-1')
    await user.click(screen.getByRole('button', { name: en.auth.signIn.submit }))
    return { user, onSignedIn, onTwoFactor }
  }

  it('continues to two-step sign-in when required', async () => {
    client.signIn.email.mockResolvedValue({ data: { twoFactorRedirect: true }, error: null })
    const { onTwoFactor, onSignedIn } = await submit()
    await waitFor(() => expect(onTwoFactor).toHaveBeenCalled())
    expect(onSignedIn).not.toHaveBeenCalled()
  })

  it('signs in', async () => {
    client.signIn.email.mockResolvedValue({ data: { user: {} }, error: null })
    const { onSignedIn } = await submit()
    await waitFor(() => expect(onSignedIn).toHaveBeenCalled())
  })

  it('offers to resend the confirmation email when the email is not verified', async () => {
    client.signIn.email.mockResolvedValue({ data: null, error: { status: 403, code: 'EMAIL_NOT_VERIFIED' } })
    client.sendVerificationEmail.mockResolvedValue({ data: {}, error: null })
    const { user } = await submit()
    expect(await screen.findByText(en.auth.errors.notVerified)).toBeVisible()
    await user.click(screen.getByRole('button', { name: en.auth.verify.resend }))
    expect(client.sendVerificationEmail).toHaveBeenCalledWith(expect.objectContaining({ email: 'ana@x.test' }))
  })

  it('shows a plain message for wrong credentials', async () => {
    client.signIn.email.mockResolvedValue({ data: null, error: { status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' } })
    await submit()
    expect(await screen.findByText(en.auth.errors.invalidCredentials)).toBeVisible()
  })
})

describe('ForgotForm', () => {
  it.each([
    [{ data: { status: true }, error: null }],
    [{ data: null, error: { status: 404, code: 'USER_NOT_FOUND' } }],
  ])('shows the same confirmation whether or not the account exists', async (result) => {
    client.requestPasswordReset.mockResolvedValue(result)
    const user = userEvent.setup()
    renderWithI18n(<ForgotForm />)
    await user.type(screen.getByLabelText(en.auth.fields.email), 'who@x.test')
    await user.click(screen.getByRole('button', { name: en.auth.forgot.submit }))
    expect(await screen.findByText(en.auth.forgot.sent)).toBeVisible()
  })
})

describe('GoogleButton', () => {
  it('renders nothing unless Google sign-in is configured', () => {
    const { container } = renderWithI18n(<GoogleButton enabled={false} />)
    expect(container).toBeEmptyDOMElement()
    renderWithI18n(<GoogleButton enabled />)
    expect(screen.getByRole('button', { name: en.auth.google })).toBeVisible()
  })
})
