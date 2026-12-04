import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Button } from './button.tsx'

describe('Button loading', () => {
  it('shows a spinner, keeps its label and ignores clicks while loading', async () => {
    const onClick = vi.fn()
    render(
      <Button loading onClick={onClick}>
        Save changes
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Save changes' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button.querySelector('[data-slot="spinner"]')).not.toBeNull()
    await userEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('has no spinner and works normally when not loading', async () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Save changes</Button>)
    const button = screen.getByRole('button', { name: 'Save changes' })
    expect(button).toBeEnabled()
    expect(button).not.toHaveAttribute('aria-busy')
    expect(button.querySelector('[data-slot="spinner"]')).toBeNull()
    await userEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('stays disabled when disabled is set, even after loading ends', () => {
    render(
      <Button disabled loading={false}>
        Save changes
      </Button>,
    )
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })
})
