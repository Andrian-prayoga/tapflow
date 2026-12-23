/**
 * Zero-LLM deterministic DFS app crawler over tapflow's `FlowDriver`,
 * adapted from mobile-agent-testers `scripts/android/crawl.py`.
 *
 * Works across both iOS and Android via `UIElement[]` (DIP: touches only `FlowDriver`,
 * never `RelayClient`). Discovers screens, records transitions + tap heatmaps, detects
 * blocked forms, skips destructive controls, and can export paths as deterministic YAML flows.
 */
import type { UIElement } from '@tapflowio/agent-core'
import type { FlowDriver } from '../engine.js'
import type { Flow, Step } from '../schema.js'
import { flowToYaml } from '../capture/yaml.js'
import { fnv1aHex } from './guardrails.js'

export const SAME_SCREEN_THRESHOLD = 0.6

const DANGER_RE =
  /\b(delete|remove|supprimer|effacer|retirer|pay|payer|buy|acheter|purchase|checkout|order|commander|log ?out|sign ?out|d[ée]connexion|se d[ée]connecter|reset|erase|unsubscribe|close account|report|signaler|block|bloquer|uninstall|wipe)\b/i

const DANGER_EXACT = new Set(['x', '×', '✕', '✖', '🗑'])
const SKIP_FIELD_RE = /search|recherch|find|filter|filtr/i
const ERROR_TEXT_RE =
  /\b(error|invalid|wrong|required|failed|incorrect|erreur|invalide|obligatoire|[ée]chec)\b/i

export interface CrawlControl {
  label: string
  identifier: string
  role: UIElement['role']
  center: [number, number]
  which: number
}

export interface ScreenNode {
  id: string
  title: string
  /** Normalized signature tokens (control ids/labels + field count). */
  signature: string[]
  /** Control labels/ids present on this screen. */
  controls: string[]
  /** Number of input fields detected. */
  fieldCount: number
  /** Recorded tap points on this screen [x, y] in normalized 0..1 space. */
  taps: Array<[number, number]>
  /** Personas or crawler ids that visited this screen. */
  visitors: string[]
  /** Depth from launch screen (0 = launch). */
  depth: number
  /** Deterministic steps from launch that first reached this screen. */
  pathSteps: Step[]
}

export interface ScreenEdge {
  from: string
  to: string
  label: string
  visitor: string
  robotOnly?: boolean
}

export interface BlockedForm {
  screenId: string
  title: string
  fields: string[]
  reason: string
}

export interface ScreenMap {
  appId: string
  platform: 'ios' | 'android'
  createdAt: string
  screens: ScreenNode[]
  edges: ScreenEdge[]
  blockedForms: BlockedForm[]
  stats: {
    taps: number
    screensFound: number
    blockedForms: number
    restarts: number
    durationMs: number
  }
}

export interface CrawlOptions {
  appId: string
  platform: 'ios' | 'android'
  visitor?: string
  maxTaps?: number
  maxDepth?: number
  maxDurationMs?: number
  /** Optional delay after a tap/back before reading the UI tree (default 350ms). */
  settleMs?: number
  signal?: AbortSignal
}

/** Picks a synthetic test value for an input field based on its label/identifier/placeholder. */
export function valueForField(el: UIElement): string | null {
  const combined = `${el.label ?? ''} ${el.identifier ?? ''} ${el.placeholder ?? ''}`
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim()

  if (el.secure || /(?<![a-z])pass|mot de passe|(?<![a-z])pin\b|pincode/i.test(combined)) {
    return 'Map-test-123'
  }
  if (/mail/i.test(combined)) return 'map@example.com'
  if (SKIP_FIELD_RE.test(combined)) return null
  if (/phone|(?<![a-z])t[ée]l|mobile/i.test(combined)) return '0612345678'
  if (/zip|postal|postcode|barcode|(?<![a-z])code|(?<![a-z])age\b|number|num[ée]ro|amount|montant|qty|quantit|year|ann[ée]e/i.test(combined)) {
    return '42'
  }
  if (/name|nom|pr[ée]nom/i.test(combined)) return 'Map Tester'
  return 'Test'
}

export function isDangerousControl(label: string, identifier = ''): boolean {
  const trimmed = label.trim()
  if (DANGER_EXACT.has(trimmed.toLowerCase())) return true
  if (DANGER_RE.test(trimmed)) return true
  if (identifier && DANGER_RE.test(identifier)) return true
  return false
}

/** Extracts fields and tappable controls from a unified UIElement tree. */
export function extractScreenControls(elements: readonly UIElement[]): {
  fields: UIElement[]
  controls: CrawlControl[]
  title: string
  hasErrorText: boolean
} {
  const fields: UIElement[] = []
  const rawControls: Array<Omit<CrawlControl, 'which'>> = []
  let title = ''
  let hasErrorText = false

  for (const el of elements) {
    const label = (el.label ?? '').trim()
    if (!title && (el.role === 'text' || el.role === 'button') && label.length >= 2 && label.length <= 60) {
      title = label
    }
    if (label && ERROR_TEXT_RE.test(label)) {
      hasErrorText = true
    }
    if (!el.enabled) continue
    if (el.frame.width <= 0 || el.frame.height <= 0) continue

    if (el.role === 'input') {
      fields.push(el)
    } else if (
      el.role === 'button' ||
      el.role === 'tab' ||
      el.role === 'link' ||
      el.role === 'cell' ||
      el.role === 'switch'
    ) {
      const cx = Number((el.frame.x + el.frame.width / 2).toFixed(4))
      const cy = Number((el.frame.y + el.frame.height / 2).toFixed(4))
      rawControls.push({
        label: label.slice(0, 120),
        identifier: (el.identifier ?? '').trim(),
        role: el.role,
        center: [cx, cy],
      })
    }
  }

  rawControls.sort((a, b) => a.center[1] - b.center[1] || a.center[0] - b.center[0])
  const seen = new Map<string, number>()
  const controls: CrawlControl[] = rawControls.map((c) => {
    const name = c.label || c.identifier || `${c.role}@${c.center[0]},${c.center[1]}`
    const which = seen.get(name) ?? 0
    seen.set(name, which + 1)
    return { ...c, which }
  })

  return { fields, controls, title: title || 'Untitled screen', hasErrorText }
}

/** Builds a screen signature set (excluding field values, which change when typed). */
export function buildScreenSignature(fields: readonly UIElement[], controls: readonly CrawlControl[]): string[] {
  const sig = new Set<string>()
  fields.forEach((f, idx) => {
    sig.add(`field:${idx}`)
    if (f.identifier) sig.add(`id:${f.identifier}`)
  })
  for (const c of controls) {
    if (c.identifier) sig.add(`id:${c.identifier}`)
    if (c.label && c.label.length <= 40 && c.label.replace(/[0-9 :.,%]/g, '').length > 0) {
      sig.add(`label:${c.label}`)
    }
  }
  return Array.from(sig).sort()
}

/** Jaccard similarity between two screen signatures. */
export function screenSimilarity(sigA: readonly string[], sigB: readonly string[]): number {
  if (sigA.length === 0 && sigB.length === 0) return 1
  if (sigA.length === 0 || sigB.length === 0) return 0
  const setA = new Set(sigA)
  let inter = 0
  for (const token of sigB) {
    if (setA.has(token)) inter++
  }
  const union = setA.size + sigB.length - inter
  return union > 0 ? inter / union : 0
}

function findMatchingScreen(screens: readonly ScreenNode[], sig: readonly string[]): ScreenNode | undefined {
  let best: ScreenNode | undefined
  let bestScore = 0
  for (const s of screens) {
    const score = screenSimilarity(s.signature, sig)
    if (score >= SAME_SCREEN_THRESHOLD && score > bestScore) {
      best = s
      bestScore = score
    }
  }
  return best
}

function controlStep(c: CrawlControl): Step {
  if (c.identifier) return { type: 'tapOn', selector: { id: c.identifier } }
  if (c.label) return { type: 'tapOn', selector: { text: c.label } }
  return { type: 'tapPoint', at: [c.center[0], c.center[1]] }
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}

/**
 * Runs a bounded, zero-LLM depth-first crawl of the app via `FlowDriver`,
 * building a `ScreenMap` of all discovered screens, transitions, and blocked forms.
 */
export async function crawlApp(driver: FlowDriver, opts: CrawlOptions): Promise<ScreenMap> {
  const startedAt = Date.now()
  const visitor = opts.visitor ?? 'robot'
  const maxTaps = opts.maxTaps ?? 60
  const maxDepth = opts.maxDepth ?? 6
  const maxDurationMs = opts.maxDurationMs ?? 5 * 60 * 1000
  const settleMs = opts.settleMs ?? 350

  const screens: ScreenNode[] = []
  const edges: ScreenEdge[] = []
  const blockedForms: BlockedForm[] = []
  const triedControls = new Map<string, Set<string>>()
  const filledScreens = new Set<string>()
  const edgeKeys = new Set<string>()

  let taps = 0
  let restarts = 0

  const budgetLeft = () =>
    !opts.signal?.aborted && taps < maxTaps && Date.now() - startedAt < maxDurationMs

  const recordEdge = (from: string, to: string, label: string) => {
    const key = `${from}->${to}:${label}`
    if (edgeKeys.has(key)) return
    edgeKeys.add(key)
    edges.push({ from, to, label, visitor, robotOnly: visitor === 'robot' })
  }

  const readCurrentScreen = async (depth: number, pathSteps: Step[]) => {
    const elements = await driver.queryUITree(opts.signal)
    const extracted = extractScreenControls(elements)
    const sig = buildScreenSignature(extracted.fields, extracted.controls)
    let node = findMatchingScreen(screens, sig)
    const isNew = !node
    if (!node) {
      const id = `scr-${fnv1aHex(sig.join('|') || extracted.title).slice(0, 8)}-${screens.length + 1}`
      node = {
        id,
        title: extracted.title,
        signature: sig,
        controls: extracted.controls.map((c) => c.label || c.identifier).filter(Boolean),
        fieldCount: extracted.fields.length,
        taps: [],
        visitors: [visitor],
        depth,
        pathSteps: [...pathSteps],
      }
      screens.push(node)
    } else if (!node.visitors.includes(visitor)) {
      node.visitors.push(visitor)
    }
    return { node, isNew, ...extracted }
  }

  const navigateBackOrRestart = async (target: ScreenNode): Promise<boolean> => {
    if (driver.pressButton) {
      try {
        await driver.pressButton('back')
        await sleep(settleMs)
        const afterBack = await readCurrentScreen(target.depth, target.pathSteps)
        if (afterBack.node.id === target.id) return true
      } catch {
        // Fall through to clean restart
      }
    }
    if (!driver.clearState || !driver.launchApp) return false
    restarts++
    await driver.clearState(opts.appId)
    await driver.launchApp(opts.appId)
    await sleep(settleMs)
    for (const step of target.pathSteps) {
      if (!budgetLeft()) return false
      if (step.type === 'tapPoint') {
        await driver.tap(step.at[0], step.at[1])
      } else if (step.type === 'tapOn') {
        const tree = await driver.queryUITree(opts.signal)
        const sel = step.selector
        const targetEl = tree.find((el) => {
          if (sel.id !== undefined) return el.identifier === sel.id
          if (sel.label !== undefined) return el.label === sel.label
          if (sel.text !== undefined) return el.label === sel.text || el.identifier === sel.text
          return false
        })
        if (!targetEl) return false
        await driver.tap(targetEl.frame.x + targetEl.frame.width / 2, targetEl.frame.y + targetEl.frame.height / 2)
      }
      taps++
      await sleep(settleMs)
    }
    return true
  }

  const explore = async (depth: number, pathSteps: Step[]): Promise<void> => {
    if (!budgetLeft() || depth > maxDepth) return
    const current = await readCurrentScreen(depth, pathSteps)
    const tried = triedControls.get(current.node.id) ?? new Set<string>()
    triedControls.set(current.node.id, tried)

    // Fill empty form fields once per screen
    let filledAny = false
    if (current.fields.length > 0 && !filledScreens.has(current.node.id)) {
      filledScreens.add(current.node.id)
      for (const field of current.fields) {
        if (!budgetLeft()) break
        const val = valueForField(field)
        if (!val) continue
        const cx = field.frame.x + field.frame.width / 2
        const cy = field.frame.y + field.frame.height / 2
        await driver.tap(cx, cy)
        await driver.inputText(val)
        filledAny = true
        taps++
      }
      await sleep(settleMs)
    }

    let movedToNewScreen = false
    let sawError = false

    for (const ctrl of current.controls) {
      if (!budgetLeft()) break
      const ctrlKey = `${ctrl.label}|${ctrl.identifier}|${ctrl.which}`
      if (tried.has(ctrlKey)) continue
      if (isDangerousControl(ctrl.label, ctrl.identifier)) {
        tried.add(ctrlKey)
        continue
      }
      tried.add(ctrlKey)

      current.node.taps.push(ctrl.center)
      await driver.tap(ctrl.center[0], ctrl.center[1])
      taps++
      await sleep(settleMs)

      const nextSteps = [...pathSteps, controlStep(ctrl)]
      const next = await readCurrentScreen(depth + 1, nextSteps)
      if (next.hasErrorText) sawError = true

      if (next.node.id !== current.node.id) {
        movedToNewScreen = true
        recordEdge(current.node.id, next.node.id, ctrl.label || ctrl.identifier || ctrl.role)
        if (next.isNew && depth + 1 <= maxDepth) {
          await explore(depth + 1, nextSteps)
        }
        if (budgetLeft()) {
          await navigateBackOrRestart(current.node)
        }
      }
    }

    if (filledAny && !movedToNewScreen) {
      blockedForms.push({
        screenId: current.node.id,
        title: current.node.title,
        fields: current.fields.map((f) => f.label || f.placeholder || f.identifier || 'field'),
        reason: sawError
          ? 'Form validation error after synthetic test values'
          : 'No control navigated away after filling form fields',
      })
    }
  }

  await explore(0, [])

  return {
    appId: opts.appId,
    platform: opts.platform,
    createdAt: new Date().toISOString(),
    screens,
    edges,
    blockedForms,
    stats: {
      taps,
      screensFound: screens.length,
      blockedForms: blockedForms.length,
      restarts,
      durationMs: Date.now() - startedAt,
    },
  }
}

/**
 * Exports the deterministic path to a specific screen in a `ScreenMap` as a tapflow YAML flow,
 * optionally appending a visibility check (`assertVisible` or `assertNotVisible`).
 */
export function exportScreenPathFlow(
  map: ScreenMap,
  screenId: string,
  check?: { kind: 'visible' | 'notVisible'; selector: string },
): string {
  const node = map.screens.find((s) => s.id === screenId)
  if (!node) throw new Error(`Screen not found in map: ${screenId}`)

  const steps: Step[] = [
    { type: 'clearState' },
    { type: 'launchApp' },
    ...node.pathSteps,
  ]
  if (check) {
    steps.push(
      check.kind === 'visible'
        ? { type: 'assertVisible', selector: { text: check.selector } }
        : { type: 'assertNotVisible', selector: { text: check.selector } },
    )
  }

  const flow: Flow = {
    name: `${map.appId} — ${node.title}`,
    appId: map.appId,
    steps,
  }
  return flowToYaml(flow)
}
