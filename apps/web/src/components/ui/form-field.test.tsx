import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FormField } from './form-field.tsx'
import { Input } from './input.tsx'

describe('FormField', () => {
  it('labels the control and links its error for screen readers', () => {
    render(
      <FormField label="Email" error="Enter an email address">
        <Input type="email" />
      </FormField>,
    )
    const input = screen.getByRole('textbox', { name: 'Email' })
    expect(input).toHaveAccessibleDescription('Enter an email address')
    expect(input).toHaveAttribute('aria-invalid', 'true')
  })

  it('shows a hint when there is no error', () => {
    render(
      <FormField label="Password" hint="At least 10 characters">
        <Input type="password" />
      </FormField>,
    )
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('At least 10 characters')
    expect(screen.getByLabelText('Password')).not.toHaveAttribute('aria-invalid')
  })
})
