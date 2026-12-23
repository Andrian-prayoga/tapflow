/**
 * Auto-shutdown controller for the tapflow relay server when no sessions or clients
 * are active for a configured idle window (default: 7 minutes when enabled).
 *
 * Keeps port 4000 free between sessions so the next `tapflow start` / `relay start`
 * does not hit EADDRINUSE.
 */

export const DEFAULT_IDLE_SHUTDOWN_MS = 7 * 60 * 1000 // 7 minutes

export interface RelayIdleShutdownOptions {
  /** Idle duration in milliseconds before triggering `onIdle`. */
  idleMs: number
  /** Polling interval in milliseconds (default: 15_000). */
  checkIntervalMs?: number
  /** Returns true while any browser/MCP client, watcher, or active device session is in use. */
  isBusy: () => boolean
  /** Called once when the relay has remained idle for `idleMs`. */
  onIdle: () => void
  /** Injectable clock for deterministic unit tests. */
  now?: () => number
}

/**
 * Resolves the relay idle auto-shutdown duration from environment variables:
 * - `TAPFLOW_RELAY_IDLE_SHUTDOWN_MS`: explicit milliseconds (`0` disables)
 * - `TAPFLOW_RELAY_IDLE_SHUTDOWN_MINUTES`: explicit minutes (`0` disables)
 * - `TAPFLOW_RELAY_AUTO_SHUTDOWN`: `'1' | 'true' | 'yes'` enables the 7-minute default
 *
 * Returns `null` when auto-shutdown is disabled.
 */
export function parseIdleShutdownMs(env: Record<string, string | undefined>): number | null {
  const rawMs = env['TAPFLOW_RELAY_IDLE_SHUTDOWN_MS']?.trim()
  if (rawMs !== undefined && rawMs !== '') {
    const parsed = Number(rawMs)
    if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed)
    return null
  }

  const rawMin = env['TAPFLOW_RELAY_IDLE_SHUTDOWN_MINUTES']?.trim()
  if (rawMin !== undefined && rawMin !== '') {
    const parsed = Number(rawMin)
    if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed * 60 * 1000)
    return null
  }

  const flag = env['TAPFLOW_RELAY_AUTO_SHUTDOWN']?.trim().toLowerCase()
  if (flag === '1' || flag === 'true' || flag === 'yes') {
    return DEFAULT_IDLE_SHUTDOWN_MS
  }

  return null
}

export class RelayIdleShutdown {
  private lastActiveAt: number
  private timer: ReturnType<typeof setInterval> | null = null
  private triggered = false
  private readonly now: () => number
  private readonly idleMs: number
  private readonly checkIntervalMs: number
  private readonly isBusy: () => boolean
  private readonly onIdle: () => void

  constructor(opts: RelayIdleShutdownOptions) {
    this.now = opts.now ?? (() => Date.now())
    this.idleMs = opts.idleMs
    this.checkIntervalMs = opts.checkIntervalMs ?? Math.min(15_000, Math.max(500, Math.floor(opts.idleMs / 4)))
    this.isBusy = opts.isBusy
    this.onIdle = opts.onIdle
    this.lastActiveAt = this.now()
  }

  /** Marks activity now, resetting the idle countdown. */
  touch(): void {
    this.lastActiveAt = this.now()
  }

  /** Starts periodic idle checks. */
  start(): void {
    if (this.timer || this.triggered) return
    this.lastActiveAt = this.now()
    this.timer = setInterval(() => this.check(), this.checkIntervalMs)
    this.timer.unref?.()
  }

  /** Evaluates whether the relay is idle past `idleMs`. Exported for direct testing. */
  check(): boolean {
    if (this.triggered) return true
    const current = this.now()
    if (this.isBusy()) {
      this.lastActiveAt = current
      return false
    }
    if (current - this.lastActiveAt >= this.idleMs) {
      this.triggered = true
      this.stop()
      this.onIdle()
      return true
    }
    return false
  }

  /** Stops the periodic timer cleanly. */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}
