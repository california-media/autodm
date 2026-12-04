import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { renderWithI18n } from '../../test-utils.tsx'
import { FormField } from './form-field.tsx'
import { PasswordInput } from './password-input.tsx'

describe('PasswordInput', () => {
  it('hides the password until the eye button is pressed, then hides it again', async () => {
    renderWithI18n(
      <FormField label="Password" hint="At least 10 characters">
        <PasswordInput autoComplete="current-password" defaultValue="secret-pass-1" />
      </FormField>,
    )
    const input = screen.getByLabelText('Password')
    expect(input).toHaveAttribute('type', 'password')
    expect(input).toHaveAccessibleDescription('At least 10 characters')

    await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(input).toHaveAttribute('type', 'text')
    expect(input).toHaveValue('secret-pass-1')

    await userEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(input).toHaveAttribute('type', 'password')
  })

  it('does not submit the form when the eye button is pressed', async () => {
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault())
    renderWithI18n(
      <form onSubmit={onSubmit}>
        <FormField label="Password">
          <PasswordInput />
        </FormField>
      </form>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('marks the field invalid when the form field has an error', () => {
    renderWithI18n(
      <FormField label="Password" error="Use at least 10 characters">
        <PasswordInput />
      </FormField>,
    )
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Use at least 10 characters')
  })
})
