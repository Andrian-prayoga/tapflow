/**
 * Deterministic accessibility audit over tapflow's unified `UIElement[]` schema,
 * adapted from mobile-agent-testers `scripts/a11y.py`.
 *
 * Flags two issues a screen-reader user or motor-impaired user hits on mobile:
 * 1. Interactive controls with no accessible name (label/placeholder) for TalkBack/VoiceOver.
 * 2. Touch targets smaller than platform minimums (48 dp on Android, 44 pt on iOS).
 *
 * Elements clipped by the screen edge or a scrollable container along their small side,
 * disabled controls, and oversized containers (> 40% of screen area) are excluded to
 * minimize false positives. Zero LLM calls.
 */
import type { UIElement, UIElementRole } from '@tapflowio/agent-core'

export interface A11yViewport {
  /** Logical screen width in dp (Android) or pt (iOS). */
  width: number
  /** Logical screen height in dp (Android) or pt (iOS). */
  height: number
  platform: 'ios' | 'android'
}

export interface UnnamedControlIssue {
  kind: 'unnamed-control'
  role: UIElementRole
  identifier?: string
  /** Normalized center [0..1, 0..1]. */
  center: [number, number]
  frame: UIElement['frame']
}

export interface SmallTouchTargetIssue {
  kind: 'small-touch-target'
  role: UIElementRole
  name: string
  identifier?: string
  /** Logical size in dp (Android) or pt (iOS). */
  widthLogical: number
  heightLogical: number
  minimumLogical: number
  unit: 'dp' | 'pt'
  /** Normalized center [0..1, 0..1]. */
  center: [number, number]
  frame: UIElement['frame']
}

export interface A11yAuditReport {
  platform: 'ios' | 'android'
  unit: 'dp' | 'pt'
  minimumLogical: number
  unnamedControls: UnnamedControlIssue[]
  smallTouchTargets: SmallTouchTargetIssue[]
  /** Concise single-line summary, or null when the screen passes all checks. */
  summary: string | null
}

const INTERACTIVE_ROLES: ReadonlySet<UIElementRole> = new Set([
  'button',
  'input',
  'switch',
  'cell',
  'tab',
  'link',
])

const MAX_SUMMARY_ITEMS = 4
const EDGE_EPSILON = 0.002

function isClippedOnSmallSide(
  frame: UIElement['frame'],
  scrollFrames: readonly UIElement['frame'][],
  smallIsHeight: boolean,
): boolean {
  const x1 = frame.x
  const y1 = frame.y
  const x2 = frame.x + frame.width
  const y2 = frame.y + frame.height

  // Screen edges in normalized [0..1] space
  if (smallIsHeight && (y1 <= EDGE_EPSILON || y2 >= 1 - EDGE_EPSILON)) return true
  if (!smallIsHeight && (x1 <= EDGE_EPSILON || x2 >= 1 - EDGE_EPSILON)) return true

  for (const s of scrollFrames) {
    const sx1 = s.x
    const sy1 = s.y
    const sx2 = s.x + s.width
    const sy2 = s.y + s.height
    const overlaps = x1 < sx2 && x2 > sx1 && y1 < sy2 && y2 > sy1
    if (!overlaps) continue
    if (smallIsHeight && (y1 <= sy1 + EDGE_EPSILON || y2 >= sy2 - EDGE_EPSILON)) return true
    if (!smallIsHeight && (x1 <= sx1 + EDGE_EPSILON || x2 >= sx2 - EDGE_EPSILON)) return true
  }
  return false
}

function frameKey(frame: UIElement['frame']): string {
  return `${Math.round(frame.x * 1000)},${Math.round(frame.y * 1000)},${Math.round(frame.width * 1000)},${Math.round(frame.height * 1000)}`
}

/**
 * Audits a unified `UIElement[]` tree for unnamed interactive controls and undersized touch targets.
 */
export function auditAccessibility(
  elements: readonly UIElement[],
  viewport: A11yViewport,
): A11yAuditReport {
  const unit: 'dp' | 'pt' = viewport.platform === 'android' ? 'dp' : 'pt'
  const minimumLogical = viewport.platform === 'android' ? 48 : 44
  const validViewport =
    Number.isFinite(viewport.width) &&
    viewport.width > 0 &&
    Number.isFinite(viewport.height) &&
    viewport.height > 0

  const scrollFrames = elements
    .filter((el) => el.role === 'list' && el.frame.width > 0 && el.frame.height > 0)
    .map((el) => el.frame)

  const unnamedControls: UnnamedControlIssue[] = []
  const smallTouchTargets: SmallTouchTargetIssue[] = []
  const seen = new Set<string>()

  for (const el of elements) {
    if (!el.enabled) continue
    if (!INTERACTIVE_ROLES.has(el.role)) continue
    const { x, y, width, height } = el.frame
    if (width <= 0 || height <= 0) continue

    const key = frameKey(el.frame)
    if (seen.has(key)) continue
    seen.add(key)

    const cx = Number((x + width / 2).toFixed(4))
    const cy = Number((y + height / 2).toFixed(4))
    const name = (el.label ?? '').trim() || (el.placeholder ?? '').trim()
    const isLargeContainer = width * height > 0.4

    if (!name && !isLargeContainer) {
      unnamedControls.push({
        kind: 'unnamed-control',
        role: el.role,
        ...(el.identifier ? { identifier: el.identifier } : {}),
        center: [cx, cy],
        frame: el.frame,
      })
    }

    if (validViewport) {
      const widthLogical = Math.round(width * viewport.width)
      const heightLogical = Math.round(height * viewport.height)
      if (Math.min(widthLogical, heightLogical) < minimumLogical) {
        const smallIsHeight = heightLogical <= widthLogical
        if (!isClippedOnSmallSide(el.frame, scrollFrames, smallIsHeight)) {
          smallTouchTargets.push({
            kind: 'small-touch-target',
            role: el.role,
            name: name.slice(0, 30),
            ...(el.identifier ? { identifier: el.identifier } : {}),
            widthLogical,
            heightLogical,
            minimumLogical,
            unit,
            center: [cx, cy],
            frame: el.frame,
          })
        }
      }
    }
  }

  return {
    platform: viewport.platform,
    unit,
    minimumLogical,
    unnamedControls,
    smallTouchTargets,
    summary: formatA11ySummary(unnamedControls, smallTouchTargets, unit, minimumLogical),
  }
}

function formatA11ySummary(
  unnamed: readonly UnnamedControlIssue[],
  small: readonly SmallTouchTargetIssue[],
  unit: 'dp' | 'pt',
  minimum: number,
): string | null {
  const parts: string[] = []
  if (unnamed.length > 0) {
    const coords = unnamed
      .slice(0, MAX_SUMMARY_ITEMS)
      .map((u) => `(${Math.round(u.center[0] * 100)}%,${Math.round(u.center[1] * 100)}%)`)
      .join(' ')
    const more = unnamed.length > MAX_SUMMARY_ITEMS ? ` and ${unnamed.length - MAX_SUMMARY_ITEMS} more` : ''
    parts.push(`${unnamed.length} control${unnamed.length > 1 ? 's' : ''} with no name at ${coords}${more}`)
  }
  if (small.length > 0) {
    const items = small
      .slice(0, MAX_SUMMARY_ITEMS)
      .map((s) => {
        const quoted = s.name ? `"${s.name}" ` : ''
        return `${quoted}${s.widthLogical}x${s.heightLogical} ${unit} at (${Math.round(s.center[0] * 100)}%,${Math.round(s.center[1] * 100)}%)`
      })
      .join(', ')
    const more = small.length > MAX_SUMMARY_ITEMS ? ` and ${small.length - MAX_SUMMARY_ITEMS} more` : ''
    parts.push(`${small.length} touch target${small.length > 1 ? 's' : ''} under ${minimum} ${unit}: ${items}${more}`)
  }
  if (parts.length === 0) return null
  return `accessibility check (confirm on screenshot): ${parts.join('; ')}`
}
