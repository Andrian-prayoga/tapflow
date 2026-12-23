/**
 * Live Screen Map recorder for tapflow Relay.
 *
 * Automatically captures screens, screenshots, UI controls, taps, and transitions
 * whenever an AI agent (MCP) or tester interacts with a session (`ui-tree`, `screenshot`,
 * `tap`, `swipe`, `button`, `type`). Persists to `<dataDir>/screen-map.json` so captured
 * maps survive relay restarts and idle auto-shutdowns.
 */
import fs from 'fs'
import path from 'path'
import type { UIElement } from '@tapflowio/agent-core'
import type { WatchActionKind } from '@tapflowio/protocol'

export interface LiveScreenCapture {
  visitor: string
  step: number
  timestamp: string
  screenshotDataUrl: string
}

export interface LiveScreenNode {
  id: string
  title: string
  signature: string[]
  controls: string[]
  fieldCount: number
  taps: Array<[number, number]>
  visitors: string[]
  depth: number
  screenshotDataUrl?: string
  imageHash?: string
  captures: LiveScreenCapture[]
  pathSteps: Array<{ type: 'tapOn'; selector: { text: string } }>
}

export interface LiveScreenEdge {
  from: string
  to: string
  label: string
  visitor: string
}

export interface LiveScreenMap {
  appId: string
  platform: 'ios' | 'android'
  createdAt: string
  updatedAt: string
  visitors: string[]
  screens: LiveScreenNode[]
  edges: LiveScreenEdge[]
  stats: {
    taps: number
    screensFound: number
    captures: number
  }
}

interface SessionTrack {
  visitor: string
  platform: 'ios' | 'android'
  lastScreenId: string | null
  lastTapLabel: string
  lastElements: readonly UIElement[]
  stepCount: number
  actedSinceLastCapture: boolean
  treeUpdatedSinceScreenshot: boolean
}

const SAME_SCREEN_THRESHOLD = 0.65
const MAX_SCREENS = 60
const MAX_CAPTURES_PER_SCREEN = 6
const STATUS_BAR_TIME_RE = /^\d{1,2}:\d{2}(?:\s?[AP]M)?$/i
const PURE_NUMBER_RE = /^[\d.,%+\-\s:]+$/

function fnv1a(input: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** Fast visual fingerprint over a PNG/JPEG buffer (length + 96 evenly-sampled bytes). */
export function imageFingerprint(buf: Buffer): string {
  let h1 = 0x811c9dc5 ^ buf.length
  let h2 = 0x01000193 ^ (buf.length >>> 3)
  const samples = Math.min(96, buf.length)
  if (samples > 0) {
    const stride = buf.length / samples
    for (let i = 0; i < samples; i++) {
      const b = buf[Math.floor(i * stride)] ?? 0
      h1 = Math.imul(h1 ^ b, 0x01000193)
      h2 = Math.imul(h2 ^ (b + i), 0x85ebca6b)
    }
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

function similarity(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 && b.length === 0) return 1
  if (a.length === 0 || b.length === 0) return 0
  const setA = new Set(a)
  let inter = 0
  for (const t of b) if (setA.has(t)) inter++
  const union = setA.size + b.length - inter
  return union > 0 ? inter / union : 0
}

function isNoiseLabel(label: string): boolean {
  if (!label || label.length < 2) return true
  if (STATUS_BAR_TIME_RE.test(label)) return true
  if (PURE_NUMBER_RE.test(label)) return true
  return false
}

function extractTreeInfo(elements: readonly UIElement[]): {
  title: string
  controls: string[]
  signature: string[]
  fieldCount: number
} {
  let headerTitle = ''
  let fallbackTitle = ''
  const controls: string[] = []
  const sig = new Set<string>()
  let fieldCount = 0

  for (const el of elements) {
    const label = (el.label ?? '').replace(/\s+/g, ' ').trim()
    const id = (el.identifier ?? '').trim()
    const placeholder = (el.placeholder ?? '').trim()

    // Prefer a non-noise label near the top header (y in [0.04..0.22]) as screen title
    if (!isNoiseLabel(label) && label.length <= 48) {
      if (!headerTitle && el.frame.y >= 0.04 && el.frame.y <= 0.22) {
        headerTitle = label
      } else if (!fallbackTitle && el.frame.y >= 0.04) {
        fallbackTitle = label
      }
    }

    if (el.role === 'input') {
      fieldCount++
      sig.add(`field:${fieldCount}`)
      if (id) sig.add(`id:${id}`)
      const fieldName = label || placeholder || id
      if (fieldName && controls.length < 30 && !controls.includes(fieldName)) {
        controls.push(fieldName)
      }
      continue
    }

    // Flutter & iOS often expose tappable widgets with role `other`, `text`, or `image`
    // alongside standard roles (`button`, `tab`, `cell`, `switch`, `checkbox`).
    const isInteractiveRole =
      el.role === 'button' ||
      el.role === 'tab' ||
      el.role === 'cell' ||
      el.role === 'switch' ||
      el.role === 'checkbox'
    const isLabeledNode =
      (el.role === 'other' || el.role === 'text' || el.role === 'image') &&
      el.frame.y >= 0.04 &&
      (label.length > 0 || id.length > 0)

    if (el.enabled !== false && (isInteractiveRole || isLabeledNode)) {
      const name = (label || id).slice(0, 60)
      if (name && !isNoiseLabel(name) && controls.length < 30 && !controls.includes(name)) {
        controls.push(name)
      }
      if (id) sig.add(`id:${id}`)
      if (label && label.length <= 48 && !isNoiseLabel(label)) {
        sig.add(`label:${label}`)
      }
    }
  }

  return {
    title: headerTitle || fallbackTitle || 'Screen',
    controls,
    signature: Array.from(sig).sort(),
    fieldCount,
  }
}

/** Finds the smallest (deepest) UI element covering normalized point (x, y). */
function hitTestElement(elements: readonly UIElement[], x: number, y: number): UIElement | undefined {
  let best: UIElement | undefined
  let bestArea = Infinity
  for (const el of elements) {
    const f = el.frame
    if (f.width <= 0 || f.height <= 0) continue
    if (x >= f.x && x <= f.x + f.width && y >= f.y && y <= f.y + f.height) {
      const area = f.width * f.height
      if (area < bestArea) {
        best = el
        bestArea = area
      }
    }
  }
  return best
}

export class ScreenMapStore {
  private appId = 'Live Session'
  private platform: 'ios' | 'android' = 'ios'
  private createdAt = new Date().toISOString()
  private updatedAt = this.createdAt
  private readonly screens: LiveScreenNode[] = []
  private readonly edges: LiveScreenEdge[] = []
  private readonly edgeKeys = new Set<string>()
  private readonly tracks = new Map<string, SessionTrack>()
  private totalTaps = 0
  private totalCaptures = 0
  private persistPath: string | null = null

  /** Configures a JSON file path to persist & reload screen maps across relay restarts. */
  attachStorage(filePath: string): void {
    this.persistPath = filePath
    try {
      if (!fs.existsSync(filePath)) return
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<LiveScreenMap>
      if (!raw || !Array.isArray(raw.screens)) return
      this.appId = raw.appId ?? this.appId
      this.platform = raw.platform === 'android' ? 'android' : 'ios'
      this.createdAt = raw.createdAt ?? this.createdAt
      this.updatedAt = raw.updatedAt ?? this.updatedAt
      this.screens.length = 0
      this.screens.push(...raw.screens)
      this.edges.length = 0
      this.edgeKeys.clear()
      for (const e of raw.edges ?? []) {
        this.edges.push(e)
        this.edgeKeys.add(`${e.from}->${e.to}:${e.visitor}`)
      }
      this.totalTaps = raw.stats?.taps ?? 0
      this.totalCaptures = raw.stats?.captures ?? 0
    } catch {
      // Ignore corrupt/unreadable cache file; fresh recording will overwrite it.
    }
  }

  private save(): void {
    if (!this.persistPath) return
    try {
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true })
      fs.writeFileSync(this.persistPath, JSON.stringify(this.snapshot()), 'utf-8')
    } catch {
      // Best-effort persistence; never fail a live UI tree or screenshot response.
    }
  }

  private getTrack(sessionId: string, visitorLabel: string, platform: string): SessionTrack {
    const existing = this.tracks.get(sessionId)
    if (existing) return existing
    const plat: 'ios' | 'android' = platform === 'android' ? 'android' : 'ios'
    const track: SessionTrack = {
      visitor: visitorLabel || `${plat}-${sessionId.slice(0, 6)}`,
      platform: plat,
      lastScreenId: null,
      lastTapLabel: '',
      lastElements: [],
      stepCount: 0,
      actedSinceLastCapture: false,
      treeUpdatedSinceScreenshot: false,
    }
    this.tracks.set(sessionId, track)
    this.platform = plat
    return track
  }

  private addEdge(from: string, to: string, label: string, visitor: string): void {
    if (from === to) return
    const key = `${from}->${to}:${visitor}`
    if (this.edgeKeys.has(key)) return
    this.edgeKeys.add(key)
    this.edges.push({ from, to, label, visitor })
  }

  /** Records user/agent actions (tap, swipe, button, type) for heatmaps and transition labels. */
  recordAction(sessionId: string, action: WatchActionKind): void {
    const track = this.tracks.get(sessionId)
    if (!track) return
    track.actedSinceLastCapture = true

    if (action.kind === 'tap') {
      this.recordTap(sessionId, action.x, action.y)
      const hit = hitTestElement(track.lastElements, action.x, action.y)
      const hitLabel = (hit?.label ?? hit?.identifier ?? '').replace(/\s+/g, ' ').trim()
      if (hitLabel && !isNoiseLabel(hitLabel)) {
        track.lastTapLabel = hitLabel.slice(0, 48)
      }
    } else if (action.kind === 'button') {
      track.lastTapLabel = action.button
    } else if (action.kind === 'swipe') {
      track.lastTapLabel = 'Swipe'
    } else if (action.kind === 'type') {
      track.lastTapLabel = 'Input'
    }
  }

  recordUITree(
    sessionId: string,
    meta: { visitorLabel: string; platform: string; appId?: string },
    elements: readonly UIElement[],
  ): void {
    if (elements.length === 0) return
    if (meta.appId) this.appId = meta.appId
    const track = this.getTrack(sessionId, meta.visitorLabel, meta.platform)
    track.lastElements = elements
    const info = extractTreeInfo(elements)

    let node = this.findMatchingScreen(info.signature, info.title)
    if (!node) {
      if (this.screens.length >= MAX_SCREENS) return
      const prevNode = track.lastScreenId
        ? this.screens.find((s) => s.id === track.lastScreenId)
        : undefined
      const depth = prevNode ? prevNode.depth + 1 : 0
      const stepLabel = track.lastTapLabel || info.title
      const pathSteps = prevNode
        ? [...prevNode.pathSteps, { type: 'tapOn' as const, selector: { text: stepLabel } }]
        : []
      node = {
        id: `scr-${fnv1a(info.signature.join('|') || info.title)}-${this.screens.length + 1}`,
        title: info.title,
        signature: info.signature,
        controls: info.controls,
        fieldCount: info.fieldCount,
        taps: [],
        visitors: [track.visitor],
        depth,
        captures: [],
        pathSteps,
      }
      this.screens.push(node)
    } else {
      if (!node.visitors.includes(track.visitor)) node.visitors.push(track.visitor)
      for (const c of info.controls) {
        if (!node.controls.includes(c) && node.controls.length < 30) node.controls.push(c)
      }
    }

    if (track.lastScreenId && track.lastScreenId !== node.id) {
      this.addEdge(track.lastScreenId, node.id, track.lastTapLabel || node.title, track.visitor)
    }

    track.lastScreenId = node.id
    track.lastTapLabel = ''
    track.treeUpdatedSinceScreenshot = true
    track.actedSinceLastCapture = false
    this.updatedAt = new Date().toISOString()
    this.save()
  }

  recordScreenshot(
    sessionId: string,
    meta: { visitorLabel: string; platform: string; appId?: string },
    buf: Buffer,
    format: 'png' | 'jpeg',
  ): void {
    if (meta.appId) this.appId = meta.appId
    const track = this.getTrack(sessionId, meta.visitorLabel, meta.platform)
    track.stepCount++
    const dataUrl = `data:image/${format === 'jpeg' ? 'jpeg' : 'png'};base64,${buf.toString('base64')}`
    const imgHash = imageFingerprint(buf)

    let node = track.lastScreenId
      ? this.screens.find((s) => s.id === track.lastScreenId)
      : undefined

    // If `query_ui_tree` did not run since the last screenshot and the visual frame changed
    // (for example, an MCP agent that taps and takes screenshots directly, or a screen with
    // sparse accessibility info), split into a distinct screen node or link back to an existing one.
    const visualChanged = Boolean(node && node.imageHash && node.imageHash !== imgHash)
    if (!node || (!track.treeUpdatedSinceScreenshot && visualChanged)) {
      const existingByHash = this.screens.find((s) => s.imageHash === imgHash)
      if (existingByHash) {
        if (node && node.id !== existingByHash.id) {
          this.addEdge(node.id, existingByHash.id, track.lastTapLabel || existingByHash.title, track.visitor)
        }
        node = existingByHash
        if (!node.visitors.includes(track.visitor)) node.visitors.push(track.visitor)
      } else if (this.screens.length < MAX_SCREENS) {
        const prevNode = node
        const depth = prevNode ? prevNode.depth + 1 : 0
        const title = track.lastTapLabel || `Screen ${this.screens.length + 1}`
        const pathSteps = prevNode
          ? [...prevNode.pathSteps, { type: 'tapOn' as const, selector: { text: title } }]
          : []
        const created: LiveScreenNode = {
          id: `scr-cap-${imgHash.slice(0, 8)}-${this.screens.length + 1}`,
          title,
          signature: [`img:${imgHash}`],
          controls: [],
          fieldCount: 0,
          taps: [],
          visitors: [track.visitor],
          depth,
          screenshotDataUrl: dataUrl,
          imageHash: imgHash,
          captures: [],
          pathSteps,
        }
        this.screens.push(created)
        if (prevNode) {
          this.addEdge(prevNode.id, created.id, track.lastTapLabel || title, track.visitor)
        }
        node = created
      }
    }

    if (node) {
      node.screenshotDataUrl = dataUrl
      node.imageHash = imgHash
      if (node.captures.length < MAX_CAPTURES_PER_SCREEN) {
        node.captures.push({
          visitor: track.visitor,
          step: track.stepCount,
          timestamp: new Date().toISOString(),
          screenshotDataUrl: dataUrl,
        })
      }
      track.lastScreenId = node.id
    }

    track.lastTapLabel = ''
    track.treeUpdatedSinceScreenshot = false
    track.actedSinceLastCapture = false
    this.totalCaptures++
    this.updatedAt = new Date().toISOString()
    this.save()
  }

  recordTap(sessionId: string, x: number, y: number): void {
    const track = this.tracks.get(sessionId)
    if (!track || !track.lastScreenId) return
    const node = this.screens.find((s) => s.id === track.lastScreenId)
    if (!node) return
    if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1) {
      node.taps.push([Number(x.toFixed(4)), Number(y.toFixed(4))])
      this.totalTaps++
      this.save()
    }
  }

  snapshot(): LiveScreenMap {
    const visitors = Array.from(new Set(this.screens.flatMap((s) => s.visitors))).sort()
    return {
      appId: this.appId,
      platform: this.platform,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      visitors,
      screens: this.screens,
      edges: this.edges,
      stats: {
        taps: this.totalTaps,
        screensFound: this.screens.length,
        captures: this.totalCaptures,
      },
    }
  }

  clear(): void {
    this.screens.length = 0
    this.edges.length = 0
    this.edgeKeys.clear()
    this.tracks.clear()
    this.totalTaps = 0
    this.totalCaptures = 0
    this.createdAt = new Date().toISOString()
    this.updatedAt = this.createdAt
    this.save()
  }

  private findMatchingScreen(signature: readonly string[], title: string): LiveScreenNode | undefined {
    let best: LiveScreenNode | undefined
    let bestScore = 0
    for (const s of this.screens) {
      const sim = similarity(s.signature, signature)
      if (sim >= SAME_SCREEN_THRESHOLD && sim > bestScore) {
        best = s
        bestScore = sim
      } else if (sim === 0 && s.signature.length === 0 && title && s.title === title) {
        best = s
        bestScore = 0.5
      }
    }
    return best
  }
}
