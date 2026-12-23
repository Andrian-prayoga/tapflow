import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ScreenMapPage } from '../pages/ScreenMap'
import { ColorFilterSelector, ColorFilterSvgDefs } from '@/components/device/AccessibilityOverlay'

describe('ScreenMapPage', () => {
  it('renders screen cards and exports a deterministic tapflow YAML flow', () => {
    render(<ScreenMapPage />)
    expect(screen.getByText('Screen Map & QA Triage')).toBeInTheDocument()
    expect(screen.getByText('About & Licenses')).toBeInTheDocument()
    expect(screen.getByText('No persona reached')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Settings'))
    fireEvent.click(screen.getByText('Export Tapflow YAML'))
    expect(screen.getByText(/appId: com\.example\.demo/)).toBeInTheDocument()
  })
})

describe('AccessibilityOverlay', () => {
  it('renders color filter selector and SVG feColorMatrix when active', () => {
    const { container } = render(
      <>
        <ColorFilterSvgDefs filter="deuteranopia" />
        <ColorFilterSelector value="deuteranopia" onChange={() => {}} />
      </>,
    )
    expect(container.querySelector('feColorMatrix')).not.toBeNull()
    expect(screen.getByLabelText('Color blindness simulation')).toHaveValue('deuteranopia')
  })
})
