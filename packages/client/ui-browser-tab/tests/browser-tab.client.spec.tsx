// @vitest-environment jsdom
/** BrowserTab link interception: chat http(s) links open in the attached CDP
 * tab; every other click keeps its native behavior. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '../src/client/index.ts' // brings the `browser` locale namespace augmentation
import { BrowserTab } from '../src/client/BrowserTab.tsx'
import type { BrowserTabHandle } from '@deepseek-ai/dsh-browser'

type FullProps = React.ComponentProps<typeof BrowserTab>

const COPY = {
  tab: 'Tab', connect: 'Connect', detach: 'Detach',
  hint: 'Paste CDP URL', connecting: 'Connecting...',
} as const

const t = ((key: keyof typeof COPY) => COPY[key]) as FullProps['t']

function handle(over: { tab?: BrowserTabHandle | null; cdpUrl?: string | null } = {}): FullProps {
  return {
    t,
    tab: over.tab === undefined ? { targetId: 't1', url: 'https://a.example', title: 'A' } : over.tab,
    cdpUrl: over.cdpUrl === undefined ? 'http://localhost:9222' : over.cdpUrl,
    onAttach: vi.fn(async () => ({ targetId: 't1', url: '', title: '' })),
    onDetach: vi.fn(),
    onOpenLink: vi.fn(async () => {}),
  }
}

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

describe('BrowserTab chat link interception', () => {
  it('opens an absolute http(s) chat link in the attached tab', () => {
    const h = handle()
    render(<BrowserTab {...h} t={t} />)
    const link = document.createElement('a')
    link.href = 'https://competitor.example/pricing'
    link.textContent = 'pricing'
    document.body.appendChild(link)
    const prevent = vi.spyOn(Event.prototype, 'preventDefault')
    fireEvent.click(link, { button: 0 })
    expect(h.onOpenLink).toHaveBeenCalledExactlyOnceWith('https://competitor.example/pricing')
    expect(prevent).toHaveBeenCalled()
    prevent.mockRestore()
  })

  it('leaves links alone when no CDP tab is attached', () => {
    const h = handle({ cdpUrl: null })
    render(<BrowserTab {...h} t={t} />)
    const link = document.createElement('a')
    link.href = 'https://competitor.example/pricing'
    document.body.appendChild(link)
    fireEvent.click(link, { button: 0 })
    expect(h.onOpenLink).not.toHaveBeenCalled()
  })

  it('does not claim modified clicks or non-http links', () => {
    const h = handle()
    render(<BrowserTab {...h} t={t} />)
    const mail = document.createElement('a')
    mail.href = 'mailto:someone@example.com'
    document.body.appendChild(mail)
    fireEvent.click(mail, { button: 0 })
    expect(h.onOpenLink).not.toHaveBeenCalled()
    const link = document.createElement('a')
    link.href = 'https://competitor.example'
    document.body.appendChild(link)
    fireEvent.click(link, { button: 0, ctrlKey: true })
    expect(h.onOpenLink).not.toHaveBeenCalled()
  })

  it('still renders the attach form', () => {
    const h = handle({ cdpUrl: null, tab: null })
    render(<BrowserTab {...h} t={t} />)
    expect(screen.getByText('Site Explorer (Browser CDP)')).toBeDefined()
  })
})
