/**
 * AI Agent Guardrails: deterministic loop/stuck detection and crash/ANR detection,
 * adapted from mobile-agent-testers `scripts/progress.py` and `scripts/device_state.py`.
 *
 * Browser-safe (zero Node builtins, zero LLM calls).
 */
import type { UIElement } from '@tapflowio/agent-core'

export interface DetectedProblem {
  kind: 'crash' | 'not_responding'
  id: string
  process: string
}

export interface ProgressCheckResult {
  stateHash: string | null
  consecutiveRepeated: number
  longestRepeated: number
  warning: 'LOOP' | 'STOP' | null
  message: string | null
}

/** Deterministic 64-bit FNV-1a hex digest (browser-safe, no Node crypto dependency). */
export function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch + ((i + 1) & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0')
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0')
  return (part1 + part2).slice(0, 12)
}

/**
 * Computes a stable short hash representing the visible UI tree state (elements, roles,
 * identifiers, labels, and rounded coordinates). Returns null for an empty/unreadable tree.
 */
export function hashUITreeState(elements: readonly UIElement[]): string | null {
  if (elements.length === 0) return null
  const parts = elements.map((el) => {
    const rx = Math.round(el.frame.x * 100)
    const ry = Math.round(el.frame.y * 100)
    const rw = Math.round(el.frame.width * 100)
    const rh = Math.round(el.frame.height * 100)
    return `${el.role}|${el.identifier ?? ''}|${el.label ?? ''}|${rx},${ry},${rw},${rh}`
  })
  return fnv1aHex(parts.join('\n'))
}

/**
 * Returns `[sinceLastNew, longestStreak]` of consecutive screenshots/reads showing only
 * previously seen states. Null/unreadable states do not count toward either.
 */
export function longestWithoutNew(states: readonly (string | null | undefined)[]): [number, number] {
  const seen = new Set<string>()
  let now = 0
  let longest = 0
  for (const state of states) {
    if (!state) continue
    now = seen.has(state) ? now + 1 : 0
    seen.add(state)
    if (now > longest) longest = now
  }
  return [now, longest]
}

/**
 * Tracks per-session screen state hashes to warn or stop an LLM agent that goes round in circles.
 * Default limit is 12 consecutive repeated states (warning at 6); set `limit = 0` to disable.
 */
export class SessionProgressTracker {
  private readonly history = new Map<string, Array<string | null>>()
  private readonly defaultLimit: number

  constructor(defaultLimit = 12) {
    this.defaultLimit = Math.max(0, Math.floor(defaultLimit))
  }

  record(sessionId: string, elements: readonly UIElement[], limit = this.defaultLimit): ProgressCheckResult {
    const stateHash = hashUITreeState(elements)
    const states = this.history.get(sessionId) ?? []
    states.push(stateHash)
    this.history.set(sessionId, states)

    const [consecutiveRepeated, longestRepeated] = longestWithoutNew(states)

    if (limit <= 0 || !stateHash) {
      return { stateHash, consecutiveRepeated, longestRepeated, warning: null, message: null }
    }

    if (consecutiveRepeated >= limit) {
      return {
        stateHash,
        consecutiveRepeated,
        longestRepeated,
        warning: 'STOP',
        message: `STOP: the last ${consecutiveRepeated} reads showed nothing new. Summarize where you are stuck and stop repeating the same actions.`,
      }
    }

    const halfway = Math.floor((limit + 1) / 2)
    if (consecutiveRepeated === halfway) {
      return {
        stateHash,
        consecutiveRepeated,
        longestRepeated,
        warning: 'LOOP',
        message: `LOOP: the last ${consecutiveRepeated} reads showed nothing new. Try a different path or wrap up (STOP triggers at ${limit}).`,
      }
    }

    return { stateHash, consecutiveRepeated, longestRepeated, warning: null, message: null }
  }

  getStates(sessionId: string): readonly (string | null)[] {
    return this.history.get(sessionId) ?? []
  }

  reset(sessionId: string): void {
    this.history.delete(sessionId)
  }
}

const JAVA_CRASH_RE = /Process:\s*([\w.:]+),\s*PID:\s*(\d+)/g
const NATIVE_CRASH_RE = /pid:\s*(\d+),\s*tid:.*>>>\s*([\w.:]+)\s*<<</g
const ANR_RE = /ANR in\s+([\w.:]+)/g

/**
 * Parses Android `logcat` output for Java/Kotlin crashes, native crashes, and ANRs
 * belonging to `appId` (ignoring system or unrelated processes).
 */
export function detectAndroidProblems(logcat: string, appId: string): DetectedProblem[] {
  if (!logcat || !appId) return []
  const matchesApp = (proc: string) => proc.split(':')[0] === appId
  const found = new Map<string, DetectedProblem>()

  for (const m of logcat.matchAll(JAVA_CRASH_RE)) {
    const proc = m[1]
    const pid = m[2]
    if (proc && pid && matchesApp(proc)) {
      const id = `crash-${pid}`
      found.set(id, { kind: 'crash', id, process: proc })
    }
  }

  for (const m of logcat.matchAll(NATIVE_CRASH_RE)) {
    const pid = m[1]
    const proc = m[2]
    if (proc && pid && matchesApp(proc)) {
      const id = `crash-${pid}`
      found.set(id, { kind: 'crash', id, process: proc })
    }
  }

  for (const m of logcat.matchAll(ANR_RE)) {
    const proc = m[1]
    if (proc && matchesApp(proc)) {
      const id = `anr-${proc}`
      if (!found.has(id)) {
        found.set(id, { kind: 'not_responding', id, process: proc })
      }
    }
  }

  return Array.from(found.values())
}

const CRASH_DIALOG_RE = /\b(keeps stopping|has stopped|isn't responding|not responding|crashed unexpectedly)\b/i

/**
 * Heuristic check over a UI tree for OS-level crash/ANR dialogs visible on screen.
 */
export function detectScreenCrashDialog(elements: readonly UIElement[]): string | null {
  for (const el of elements) {
    const text = (el.label ?? '').trim()
    if (text && CRASH_DIALOG_RE.test(text)) {
      return text
    }
  }
  return null
}
