import { describe, it, expect, vi } from 'vitest'
import { DEFAULT_IDLE_SHUTDOWN_MS, parseIdleShutdownMs, RelayIdleShutdown } from '../lib/idleShutdown.js'

describe('parseIdleShutdownMs', () => {
  it('returns null when disabled or unset', () => {
    expect(parseIdleShutdownMs({})).toBeNull()
    expect(parseIdleShutdownMs({ TAPFLOW_RELAY_IDLE_SHUTDOWN_MINUTES: '0' })).toBeNull()
    expect(parseIdleShutdownMs({ TAPFLOW_RELAY_AUTO_SHUTDOWN: 'false' })).toBeNull()
  })

  it('defaults to 7 minutes when TAPFLOW_RELAY_AUTO_SHUTDOWN=1', () => {
    expect(parseIdleShutdownMs({ TAPFLOW_RELAY_AUTO_SHUTDOWN: '1' })).toBe(DEFAULT_IDLE_SHUTDOWN_MS)
    expect(DEFAULT_IDLE_SHUTDOWN_MS).toBe(420_000)
  })

  it('parses explicit minutes or milliseconds', () => {
    expect(parseIdleShutdownMs({ TAPFLOW_RELAY_IDLE_SHUTDOWN_MINUTES: '7' })).toBe(420_000)
    expect(parseIdleShutdownMs({ TAPFLOW_RELAY_IDLE_SHUTDOWN_MS: '5000' })).toBe(5000)
  })
})

describe('RelayIdleShutdown', () => {
  it('shuts down once idle exceeds 7 minutes and stays alive while sessions are busy', () => {
    let clock = 1_000_000
    let busy = true
    const onIdle = vi.fn()

    const ctrl = new RelayIdleShutdown({
      idleMs: DEFAULT_IDLE_SHUTDOWN_MS,
      isBusy: () => busy,
      onIdle,
      now: () => clock,
    })

    // Busy for 10 minutes -> must NOT shut down
    clock += 10 * 60 * 1000
    expect(ctrl.check()).toBe(false)
    expect(onIdle).not.toHaveBeenCalled()

    // Becomes idle -> 6 minutes later still alive
    busy = false
    clock += 6 * 60 * 1000
    expect(ctrl.check()).toBe(false)
    expect(onIdle).not.toHaveBeenCalled()

    // 1 more minute (total 7 minutes idle) -> triggers shutdown once
    clock += 1 * 60 * 1000
    expect(ctrl.check()).toBe(true)
    expect(onIdle).toHaveBeenCalledTimes(1)

    // Subsequent checks do not double-fire
    clock += 60_000
    expect(ctrl.check()).toBe(true)
    expect(onIdle).toHaveBeenCalledTimes(1)
  })
})
