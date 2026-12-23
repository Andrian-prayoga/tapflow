/**
 * Color-blindness simulation (Machado, Oliveira & Fernandes 2009 full-severity dichromacy
 * 3x4 RGB transform matrices), adapted from mobile-agent-testers `scripts/color_filter.py`.
 *
 * SurfaceFlinger's display daltonizer does not affect `adb screencap` and `xcrun simctl ui`
 * has no color filter setting, so applying the matrix client-side (SVG `<feColorMatrix>` on
 * the live browser stream or RGB transform on screenshots) ensures identical perception on
 * iOS and Android.
 */
import type { ColorFilterName } from '@tapflowio/agent-core'

export type { ColorFilterName }

export type RgbMatrix12 = readonly [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
]

export const COLOR_FILTER_MATRICES: Readonly<Record<ColorFilterName, RgbMatrix12>> = {
  protanopia: [
    0.152286, 1.052583, -0.204868, 0.0,
    0.114503, 0.786281, 0.099216, 0.0,
    -0.003882, -0.048116, 1.051998, 0.0,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968, 0.0,
    0.280085, 0.672501, 0.047413, 0.0,
    -0.011820, 0.042940, 0.968881, 0.0,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779, 0.0,
    -0.078411, 0.930809, 0.147602, 0.0,
    0.004733, 0.691367, 0.303900, 0.0,
  ],
}

export const COLOR_FILTER_NAMES: readonly ColorFilterName[] = ['protanopia', 'deuteranopia', 'tritanopia']

export function isColorFilterName(value: string): value is ColorFilterName {
  return value === 'protanopia' || value === 'deuteranopia' || value === 'tritanopia'
}

export function resolveColorFilter(name?: string | null): ColorFilterName | null {
  const normalized = (name ?? '').trim().toLowerCase()
  if (!normalized || normalized === 'none') return null
  if (!isColorFilterName(normalized)) {
    throw new Error(`Unknown colorFilter: ${JSON.stringify(name)}. Use one of: ${COLOR_FILTER_NAMES.join(', ')}.`)
  }
  return normalized
}

/** Transforms a single 8-bit RGB triple using the Machado (2009) matrix. */
export function applyColorFilterRgb(
  r: number,
  g: number,
  b: number,
  filter: ColorFilterName,
): [number, number, number] {
  const m = COLOR_FILTER_MATRICES[filter]
  const nr = m[0] * r + m[1] * g + m[2] * b + m[3]
  const ng = m[4] * r + m[5] * g + m[6] * b + m[7]
  const nb = m[8] * r + m[9] * g + m[10] * b + m[11]
  return [
    Math.max(0, Math.min(255, Math.round(nr))),
    Math.max(0, Math.min(255, Math.round(ng))),
    Math.max(0, Math.min(255, Math.round(nb))),
  ]
}

/**
 * Returns the 20-float space-separated `values` string for an SVG `<feColorMatrix type="matrix">`,
 * allowing zero-copy GPU color-blindness simulation over live video/canvas in the browser dashboard.
 */
export function colorFilterSvgMatrix(filter: ColorFilterName): string {
  const m = COLOR_FILTER_MATRICES[filter]
  const rows = [
    m[0], m[1], m[2], 0, m[3],
    m[4], m[5], m[6], 0, m[7],
    m[8], m[9], m[10], 0, m[11],
    0, 0, 0, 1, 0,
  ]
  return rows.map((v) => Number(v.toFixed(6))).join(' ')
}

export function colorFilterNotice(filter: ColorFilterName): string {
  return `color filter ${filter} (your screenshots show the colors as a person with ${filter} sees them: report what can only be told apart by color, not the changed colors themselves)`
}
