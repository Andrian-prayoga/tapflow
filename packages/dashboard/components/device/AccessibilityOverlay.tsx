import { Eye } from 'lucide-react'
import {
  COLOR_FILTER_NAMES,
  colorFilterSvgMatrix,
  type ColorFilterName,
} from '@tapflowio/flow-runner/qa'

export const COLOR_FILTER_SVG_ID = 'tapflow-color-blind-filter'

/**
 * Hidden SVG filter definitions for GPU-accelerated color-blindness simulation
 * over the live device stream in the browser dashboard.
 */
export function ColorFilterSvgDefs({ filter }: { filter: ColorFilterName | null }) {
  if (!filter) return null
  return (
    <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
      <defs>
        <filter id={COLOR_FILTER_SVG_ID}>
          <feColorMatrix type="matrix" values={colorFilterSvgMatrix(filter)} />
        </filter>
      </defs>
    </svg>
  )
}

export function colorFilterStyle(filter: ColorFilterName | null): React.CSSProperties | undefined {
  return filter ? { filter: `url(#${COLOR_FILTER_SVG_ID})` } : undefined
}

interface ColorFilterSelectorProps {
  value: ColorFilterName | null
  onChange: (next: ColorFilterName | null) => void
}

export function ColorFilterSelector({ value, onChange }: ColorFilterSelectorProps) {
  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
      <select
        aria-label="Color blindness simulation"
        value={value ?? ''}
        onChange={(e) => {
          const v = e.target.value
          onChange(v === '' ? null : (v as ColorFilterName))
        }}
        className="h-7 rounded border border-border bg-background px-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
      >
        <option value="">Normal vision</option>
        {COLOR_FILTER_NAMES.map((name) => (
          <option key={name} value={name}>
            {name.charAt(0).toUpperCase() + name.slice(1)}
          </option>
        ))}
      </select>
    </label>
  )
}
