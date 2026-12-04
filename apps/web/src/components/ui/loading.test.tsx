import { act, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithI18n } from '../../test-utils.tsx'
import { PageLoading, ProgressBar } from './loading.tsx'

describe('PageLoading', () => {
  it('tells screen readers the page is loading', () => {
    renderWithI18n(<PageLoading />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
  })
})

describe('ProgressBar', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('appears only when loading lasts long enough to notice, and hides when done', () => {
    const { rerender } = renderWithI18n(<ProgressBar active={false} />)
    expect(screen.queryByTestId('route-progress')).toBeNull()

    rerender(<ProgressBar active />)
    act(() => vi.advanceTimersByTime(100))
    expect(screen.queryByTestId('route-progress')).toBeNull()

    act(() => vi.advanceTimersByTime(100))
    expect(screen.getByTestId('route-progress')).toBeInTheDocument()

    rerender(<ProgressBar active={false} />)
    expect(screen.queryByTestId('route-progress')).toBeNull()
  })

  it('never flashes for loads that finish quickly', () => {
    const { rerender } = renderWithI18n(<ProgressBar active />)
    act(() => vi.advanceTimersByTime(80))
    rerender(<ProgressBar active={false} />)
    act(() => vi.advanceTimersByTime(500))
    expect(screen.queryByTestId('route-progress')).toBeNull()
  })
})
