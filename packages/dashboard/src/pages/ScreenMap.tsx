import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent, type WheelEvent } from 'react'
import { Map as MapIcon, Upload, Download, Flame, RefreshCw, Trash2, ArrowRight, Plus, Minus, Maximize2, CheckCircle2, ShieldAlert } from 'lucide-react'
import {
  exportScreenPathFlow,
  triageRun,
  type PersonaRunReport,
  type ScreenMap,
  type ScreenNode,
} from '@tapflowio/flow-runner/qa'

interface ScreenCapture {
  visitor: string
  step: number
  timestamp: string
  screenshotDataUrl: string
}

interface RichScreenNode extends ScreenNode {
  screenshotDataUrl?: string
  captures?: ScreenCapture[]
}

interface RichScreenMap extends Omit<ScreenMap, 'screens'> {
  screens: RichScreenNode[]
  visitors?: string[]
  updatedAt?: string
}

const VISITOR_COLORS = [
  '#3b82f6', // blue
  '#10b981', // emerald
  '#f59e0b', // amber
  '#a855f7', // purple
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#f97316', // orange
]

const CARD_W = 168
const CARD_H = 310
const COL_GAP = 64
const ROW_GAP = 42
const MAX_ROWS_PER_COL = 3

const SAMPLE_MAP: RichScreenMap = {
  appId: 'com.example.demo',
  platform: 'ios',
  createdAt: new Date().toISOString(),
  screens: [
    {
      id: 'scr-launch-1',
      title: 'Welcome',
      signature: ['id:btn_start', 'label:Get Started', 'label:Sign In'],
      controls: ['Get Started', 'Sign In'],
      fieldCount: 0,
      taps: [[0.5, 0.72], [0.52, 0.74]],
      visitors: ['robot', 'anna', 'malik'],
      depth: 0,
      pathSteps: [],
      captures: [],
    },
    {
      id: 'scr-home-2',
      title: 'Home Feed',
      signature: ['id:tab_home', 'id:tab_settings', 'label:New Item'],
      controls: ['New Item', 'Settings', 'Profile'],
      fieldCount: 0,
      taps: [[0.85, 0.88], [0.2, 0.94]],
      visitors: ['robot', 'anna', 'malik'],
      depth: 1,
      pathSteps: [{ type: 'tapOn', selector: { text: 'Get Started' } }],
      captures: [],
    },
    {
      id: 'scr-settings-3',
      title: 'Settings',
      signature: ['id:dark_mode_switch', 'label:Language', 'label:About'],
      controls: ['Dark Mode', 'Language', 'About'],
      fieldCount: 0,
      taps: [[0.5, 0.35]],
      visitors: ['robot', 'olga'],
      depth: 2,
      pathSteps: [
        { type: 'tapOn', selector: { text: 'Get Started' } },
        { type: 'tapOn', selector: { text: 'Settings' } },
      ],
      captures: [],
    },
    {
      id: 'scr-about-4',
      title: 'About & Licenses',
      signature: ['label:Open Source Licenses', 'label:Version'],
      controls: ['Open Source Licenses'],
      fieldCount: 0,
      taps: [],
      visitors: ['robot'],
      depth: 3,
      pathSteps: [
        { type: 'tapOn', selector: { text: 'Get Started' } },
        { type: 'tapOn', selector: { text: 'Settings' } },
        { type: 'tapOn', selector: { text: 'About' } },
      ],
      captures: [],
    },
  ],
  edges: [
    { from: 'scr-launch-1', to: 'scr-home-2', label: 'Get Started', visitor: 'anna' },
    { from: 'scr-home-2', to: 'scr-settings-3', label: 'Settings', visitor: 'olga' },
    { from: 'scr-settings-3', to: 'scr-about-4', label: 'About', visitor: 'robot', robotOnly: true },
  ],
  blockedForms: [],
  stats: { taps: 4, screensFound: 4, blockedForms: 0, restarts: 0, durationMs: 0 },
}

export function ScreenMapPage() {
  const [map, setMap] = useState<RichScreenMap>(SAMPLE_MAP)
  const [isLive, setIsLive] = useState(false)
  const [loading, setLoading] = useState(false)
  const [viewMode, setViewMode] = useState<'map' | 'reports'>('map')
  const [triageReports, setTriageReports] = useState<PersonaRunReport[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(SAMPLE_MAP.screens[0]?.id ?? null)
  const [selectedCaptureIdx, setSelectedCaptureIdx] = useState(0)
  const [visitorFilter, setVisitorFilter] = useState<string>('all')
  const [showHeatmap, setShowHeatmap] = useState(false)
  const [checkSelector, setCheckSelector] = useState('')
  const [checkKind, setCheckKind] = useState<'visible' | 'notVisible'>('visible')
  const [exportedYaml, setExportedYaml] = useState<string | null>(null)
  const [importError, setImportError] = useState<string | null>(null)

  // Pan & zoom state
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 32, y: 28 })
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null)

  const fetchLiveMap = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/v1/screen-map', { credentials: 'include' })
      if (!res.ok) return
      const data = (await res.json()) as RichScreenMap
      if (data && Array.isArray(data.screens) && data.screens.length > 0) {
        setMap(data)
        setIsLive(true)
        setSelectedId((prev) => (prev && data.screens.some((s) => s.id === prev) ? prev : data.screens[0]?.id ?? null))
      }
    } catch {
      // Keep current/sample map when relay endpoint is unreachable (e.g., offline tests)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchLiveMap()
  }, [fetchLiveMap])

  const visitors = useMemo(() => {
    const set = new Set<string>(map.visitors ?? [])
    for (const s of map.screens) for (const v of s.visitors) set.add(v)
    return Array.from(set).sort()
  }, [map])

  const visitorColor = useMemo(() => {
    const m = new Map<string, string>()
    visitors.forEach((v, i) => m.set(v, VISITOR_COLORS[i % VISITOR_COLORS.length]!))
    return m
  }, [visitors])

  // Position cards left-to-right by depth, max 3 cards high per column (mirrors mobile-agent-testers App Map)
  const layout = useMemo(() => {
    const positions = new Map<string, { x: number; y: number }>()
    const byDepth = new Map<number, RichScreenNode[]>()
    for (const s of map.screens) {
      const list = byDepth.get(s.depth) ?? []
      list.push(s)
      byDepth.set(s.depth, list)
    }
    const sortedDepths = Array.from(byDepth.keys()).sort((a, b) => a - b)
    let col = 0
    for (const depth of sortedDepths) {
      const nodes = byDepth.get(depth)!
      for (let i = 0; i < nodes.length; i++) {
        const subCol = col + Math.floor(i / MAX_ROWS_PER_COL)
        const row = i % MAX_ROWS_PER_COL
        positions.set(nodes[i]!.id, {
          x: subCol * (CARD_W + COL_GAP),
          y: row * (CARD_H + ROW_GAP),
        })
      }
      col += Math.max(1, Math.ceil(nodes.length / MAX_ROWS_PER_COL))
    }
    const width = Math.max(800, col * (CARD_W + COL_GAP) + 120)
    const height = Math.max(620, MAX_ROWS_PER_COL * (CARD_H + ROW_GAP) + 120)
    return { positions, width, height }
  }, [map])

  const selectedScreen = useMemo(
    () => map.screens.find((s) => s.id === selectedId) ?? null,
    [map, selectedId],
  )

  const outgoingEdges = useMemo(
    () => (selectedScreen ? map.edges.filter((e) => e.from === selectedScreen.id) : []),
    [map.edges, selectedScreen],
  )

  const triageSummary = useMemo(
    () => (triageReports.length > 0 ? triageRun(triageReports) : null),
    [triageReports],
  )

  const activeCaptures = selectedScreen?.captures ?? []
  const activeScreenshot =
    activeCaptures[selectedCaptureIdx]?.screenshotDataUrl ?? selectedScreen?.screenshotDataUrl

  function handleFit() {
    setZoom(0.92)
    setPan({ x: 32, y: 24 })
  }

  function handleWheel(e: WheelEvent<HTMLDivElement>) {
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
      const delta = e.deltaY < 0 ? 0.08 : -0.08
      setZoom((z) => Math.max(0.4, Math.min(2, Number((z + delta).toFixed(2)))))
    }
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button')) return
    dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return
    setPan({
      x: dragRef.current.px + (e.clientX - dragRef.current.x),
      y: dragRef.current.py + (e.clientY - dragRef.current.y),
    })
  }

  function handlePointerUp() {
    dragRef.current = null
  }

  async function handleClearLive() {
    try {
      await fetch('/api/v1/screen-map', { method: 'DELETE', credentials: 'include' })
    } catch {
      // ignore
    }
    setMap(SAMPLE_MAP)
    setIsLive(false)
    setSelectedId(SAMPLE_MAP.screens[0]?.id ?? null)
  }

  function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setImportError(null)
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed: unknown = JSON.parse(String(reader.result ?? ''))
        if (Array.isArray(parsed)) {
          setTriageReports(parsed as PersonaRunReport[])
          setViewMode('reports')
        } else if (parsed && typeof parsed === 'object' && 'screens' in parsed) {
          const next = parsed as RichScreenMap
          setMap(next)
          setIsLive(true)
          setSelectedId(next.screens[0]?.id ?? null)
          setSelectedCaptureIdx(0)
          setExportedYaml(null)
        } else {
          setImportError('Expected a ScreenMap JSON object or PersonaRunReport[] JSON array.')
        }
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Failed to parse JSON file')
      }
    }
    reader.readAsText(file)
  }

  function handleExportFlow() {
    if (!selectedScreen) return
    const check = checkSelector.trim() ? { kind: checkKind, selector: checkSelector.trim() } : undefined
    setExportedYaml(exportScreenPathFlow(map as ScreenMap, selectedScreen.id, check))
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
        <div>
          <h1 className="flex items-center gap-2 text-base font-semibold">
            <MapIcon className="h-4 w-4 text-primary" />
            Screen Map &amp; QA Triage
            {isLive ? (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                LIVE
              </span>
            ) : (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                SAMPLE
              </span>
            )}
          </h1>
          <p className="text-xs text-muted-foreground">
            {map.appId} · {visitors.length} {visitors.length === 1 ? 'session' : 'sessions/personas'} · {map.screens.length} screens · {map.edges.length} transitions
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`rounded px-2.5 py-1 font-medium transition ${
                viewMode === 'map' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              App Map
            </button>
            <button
              type="button"
              onClick={() => setViewMode('reports')}
              className={`rounded px-2.5 py-1 font-medium transition ${
                viewMode === 'reports' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Persona Reports
            </button>
          </div>

          <button
            type="button"
            onClick={() => void fetchLiveMap()}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs hover:bg-muted"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {isLive && (
            <button
              type="button"
              onClick={() => void handleClearLive()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          )}

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 text-xs hover:bg-muted">
            <Upload className="h-3.5 w-3.5" />
            Import JSON
            <input type="file" accept="application/json" onChange={handleImportFile} className="hidden" />
          </label>
        </div>
      </div>

      {/* Colored Persona Chips + Zoom Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/20 px-5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setVisitorFilter('all')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
              visitorFilter === 'all'
                ? 'border-primary bg-primary/15 text-primary'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            }`}
          >
            All ({visitors.length})
          </button>
          {visitors.map((v) => {
            const color = visitorColor.get(v) ?? '#3b82f6'
            const active = visitorFilter === v
            return (
              <button
                key={v}
                type="button"
                onClick={() => setVisitorFilter(active ? 'all' : v)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
                  active
                    ? 'border-primary bg-primary/15 text-foreground font-medium'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                {v}
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowHeatmap((v) => !v)}
            className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-xs ${
              showHeatmap ? 'border-orange-500 bg-orange-500/15 text-orange-500' : 'border-border text-muted-foreground'
            }`}
          >
            <Flame className="h-3 w-3" />
            Tap Heatmap
          </button>
          <button type="button" onClick={handleFit} className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-xs hover:bg-muted">
            <Maximize2 className="h-3 w-3" />
            Fit
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-border hover:bg-muted"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-border hover:bg-muted"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {importError && (
        <div className="mx-5 mt-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {importError}
        </div>
      )}

      {viewMode === 'reports' ? (
        <div className="flex-1 overflow-auto p-6 space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {visitors.map((v) => {
              const visited = map.screens.filter((s) => s.visitors.includes(v))
              const color = visitorColor.get(v) ?? '#3b82f6'
              return (
                <div key={v} className="rounded-lg border border-border bg-card p-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
                    <span className="font-medium text-sm">{v}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Visited {visited.length} of {map.screens.length} screens
                  </p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {visited.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setSelectedId(s.id)
                          setSelectedCaptureIdx(0)
                          setViewMode('map')
                        }}
                        className="rounded bg-muted px-2 py-0.5 text-[11px] hover:bg-muted/70"
                      >
                        {s.title}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>

          {triageSummary && (
            <div className="space-y-3">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                <ShieldAlert className="h-4 w-4 text-destructive" />
                Triaged Findings ({triageSummary.distinctGroups} distinct / {triageSummary.totalRawIssues} raw)
              </h2>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {triageSummary.groups.map((g) => (
                  <div key={g.id} className="rounded-lg border border-border bg-card p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold uppercase text-destructive">{g.severity}</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{g.evidence}</span>
                    </div>
                    <div className="font-medium text-foreground">{g.title}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {g.kind} · {g.personas.join(', ')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[1fr_360px]">
          {/* Interactive Pan/Zoom Graph Canvas */}
          <div
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="relative overflow-hidden bg-muted/15 cursor-grab active:cursor-grabbing select-none"
            style={{
              backgroundImage: 'radial-gradient(circle, hsl(var(--border)) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            <div
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: '0 0',
                width: layout.width,
                height: layout.height,
              }}
              className="relative"
            >
              {/* Curved SVG Transition Lines */}
              <svg
                width={layout.width}
                height={layout.height}
                className="pointer-events-none absolute inset-0 overflow-visible"
              >
                {map.edges.map((edge, idx) => {
                  const fromPos = layout.positions.get(edge.from)
                  const toPos = layout.positions.get(edge.to)
                  if (!fromPos || !toPos) return null
                  const laneOffset = ((idx % 5) - 2) * 8
                  const x1 = fromPos.x + CARD_W
                  const y1 = fromPos.y + CARD_H / 2 + laneOffset
                  const x2 = toPos.x
                  const y2 = toPos.y + CARD_H / 2 + laneOffset
                  const dx = Math.max(48, Math.abs(x2 - x1) * 0.45)
                  const pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
                  const color = visitorColor.get(edge.visitor) ?? '#3b82f6'
                  const dimmed = visitorFilter !== 'all' && edge.visitor !== visitorFilter
                  return (
                    <path
                      key={`${edge.from}-${edge.to}-${edge.visitor}-${idx}`}
                      d={pathD}
                      fill="none"
                      stroke={color}
                      strokeWidth={dimmed ? 1.5 : 2.5}
                      strokeDasharray={edge.robotOnly ? '6 5' : undefined}
                      opacity={dimmed ? 0.15 : 0.85}
                    />
                  )
                })}
              </svg>

              {/* Phone-Aspect Screen Cards */}
              {map.screens.map((node) => {
                const pos = layout.positions.get(node.id)
                if (!pos) return null
                const isSelected = selectedId === node.id
                const isRobotOnly = node.visitors.length === 1 && node.visitors[0] === 'robot'
                const matchesFilter = visitorFilter === 'all' || node.visitors.includes(visitorFilter)
                const thumb = node.screenshotDataUrl ?? node.captures?.[0]?.screenshotDataUrl

                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(node.id)
                      setSelectedCaptureIdx(0)
                      setExportedYaml(null)
                    }}
                    style={{ left: pos.x, top: pos.y, width: CARD_W, height: CARD_H }}
                    className={`absolute flex flex-col overflow-hidden rounded-xl border bg-card p-2 text-left shadow-sm transition ${
                      isSelected
                        ? 'border-primary ring-2 ring-primary/60'
                        : isRobotOnly
                          ? 'border-dashed border-border hover:border-foreground/50'
                          : 'border-border hover:border-foreground/50'
                    } ${matchesFilter ? 'opacity-100' : 'opacity-25'}`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-semibold text-foreground">{node.title}</span>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        {node.visitors.length}/{Math.max(1, visitors.length)}
                      </span>
                    </div>

                    {/* Screenshot / Preview */}
                    <div className="relative flex-1 w-full overflow-hidden rounded-lg border border-border/60 bg-muted/40">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={node.title}
                          className="h-full w-full object-cover object-top"
                          draggable={false}
                        />
                      ) : (
                        <div className="flex h-full flex-col justify-between p-2 text-[10px] text-muted-foreground">
                          <span className="opacity-70">{node.controls.slice(0, 4).join(' · ') || 'No controls'}</span>
                          {isRobotOnly && (
                            <span className="self-start rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-medium text-amber-500">
                              No persona reached
                            </span>
                          )}
                        </div>
                      )}
                      {showHeatmap &&
                        node.taps.map(([tx, ty], i) => (
                          <span
                            key={i}
                            style={{ left: `${tx * 100}%`, top: `${ty * 100}%` }}
                            className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-orange-500/50 ring-2 ring-orange-500/80"
                          />
                        ))}
                    </div>

                    {/* Colored Visitor Dots */}
                    <div className="mt-2 flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        {node.visitors.map((v) => (
                          <span
                            key={v}
                            title={v}
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: visitorColor.get(v) ?? '#3b82f6' }}
                          />
                        ))}
                      </div>
                      <span className="text-[10px] text-muted-foreground">{node.taps.length} taps</span>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="pointer-events-none absolute bottom-3 left-3 rounded-md border border-border bg-background/85 px-2.5 py-1 text-[11px] text-muted-foreground backdrop-blur">
              Drag to pan · Scroll to zoom · Click a screen card to inspect
            </div>
          </div>

          {/* Right Inspector Panel (matching App Map reference) */}
          <div className="flex min-h-0 flex-col gap-4 overflow-auto border-l border-border bg-card p-4">
            {selectedScreen ? (
              <>
                <div>
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">
                    {selectedScreen.title}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Seen in {selectedScreen.visitors.length}/{Math.max(1, visitors.length)} sessions · {activeCaptures.length} captures
                  </p>
                </div>

                {/* Clickable Capture Step Pills */}
                {activeCaptures.length > 0 && (
                  <div className="flex flex-col gap-1">
                    {activeCaptures.map((cap, idx) => (
                      <button
                        key={`${cap.visitor}-${cap.step}-${idx}`}
                        type="button"
                        onClick={() => setSelectedCaptureIdx(idx)}
                        className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition ${
                          selectedCaptureIdx === idx
                            ? 'border-primary bg-primary/10 text-foreground font-medium'
                            : 'border-border text-muted-foreground hover:bg-muted'
                        }`}
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: visitorColor.get(cap.visitor) ?? '#3b82f6' }}
                        />
                        <span className="truncate">
                          {cap.visitor} (step_{String(cap.step).padStart(2, '0')})
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Large Screenshot Preview */}
                {activeScreenshot && (
                  <div className="relative mx-auto w-full max-w-[260px] overflow-hidden rounded-xl border border-border bg-black/5">
                    <img
                      src={activeScreenshot}
                      alt={selectedScreen.title}
                      className="w-full h-auto block"
                    />
                    {showHeatmap &&
                      selectedScreen.taps.map(([tx, ty], i) => (
                        <span
                          key={i}
                          style={{ left: `${tx * 100}%`, top: `${ty * 100}%` }}
                          className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-orange-500/50 ring-2 ring-orange-500"
                        />
                      ))}
                  </div>
                )}

                {/* LEADS TO */}
                {outgoingEdges.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Leads to
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {outgoingEdges.map((edge, idx) => {
                        const dest = map.screens.find((s) => s.id === edge.to)
                        return (
                          <button
                            key={`${edge.to}-${idx}`}
                            type="button"
                            onClick={() => {
                              setSelectedId(edge.to)
                              setSelectedCaptureIdx(0)
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-1 text-xs hover:bg-muted"
                          >
                            <ArrowRight className="h-3 w-3 text-muted-foreground" />
                            {dest?.title ?? edge.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* Controls */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Controls ({selectedScreen.controls.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {selectedScreen.controls.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCheckSelector(c)}
                        className="rounded border border-border px-1.5 py-0.5 text-[11px] hover:bg-muted"
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Export Deterministic Flow */}
                <div className="space-y-2 border-t border-border pt-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Make it a Deterministic Flow
                  </div>
                  <div className="flex gap-1.5">
                    <select
                      aria-label="Assertion type"
                      value={checkKind}
                      onChange={(e) => setCheckKind(e.target.value as 'visible' | 'notVisible')}
                      className="h-7 rounded border border-border bg-background px-1.5 text-xs"
                    >
                      <option value="visible">assertVisible</option>
                      <option value="notVisible">assertNotVisible</option>
                    </select>
                    <input
                      type="text"
                      value={checkSelector}
                      onChange={(e) => setCheckSelector(e.target.value)}
                      placeholder="Optional selector..."
                      className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleExportFlow}
                    className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Tapflow YAML
                  </button>
                  {exportedYaml && (
                    <pre className="max-h-48 overflow-auto rounded border border-border bg-muted/40 p-2 font-mono text-[11px]">
                      {exportedYaml}
                    </pre>
                  )}
                </div>
              </>
            ) : (
              <div className="text-xs text-muted-foreground">Select a screen card to inspect details.</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
