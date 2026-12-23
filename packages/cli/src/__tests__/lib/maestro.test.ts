import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcess } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { maestroFailureKind, runMaestro } from '../../lib/maestro.js'

function fakeChild(): ChildProcess {
  const child = new EventEmitter() as ChildProcess
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  Object.assign(child, {
    stdout,
    stderr,
    kill: vi.fn((signal?: NodeJS.Signals) => {
      const state = child as unknown as { exitCode: number | null; signalCode: NodeJS.Signals | null }
      state.exitCode = null
      state.signalCode = signal ?? 'SIGTERM'
      child.emit('close', null, state.signalCode)
      return true
    }),
  })
  Object.defineProperty(child, 'exitCode', { value: null, writable: true })
  Object.defineProperty(child, 'signalCode', { value: null, writable: true })
  return child
}

afterEach(() => vi.useRealTimers())

describe('runMaestro', () => {
  it('invokes Maestro without a shell, disables its external telemetry checks, and bounds output', async () => {
    const child = fakeChild()
    const spawnFn = vi.fn(() => child)
    const spawnProcess = spawnFn as unknown as typeof import('node:child_process').spawn
    const done = runMaestro(['test', 'flow.yaml'], { timeoutMs: 5_000, spawnProcess })
    const [command, args, options] = spawnFn.mock.calls[0] as unknown as [string, string[], { env: NodeJS.ProcessEnv }]
    expect(command).toBe('maestro')
    expect(args).toEqual(['--no-ansi', 'test', 'flow.yaml'])
    expect(options.env).toMatchObject({
      MAESTRO_CLI_NO_ANALYTICS: 'true',
      MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
      MAESTRO_DISABLE_UPDATE_CHECK: 'true',
    })
    ;(child.stdout as PassThrough).write('x'.repeat(70_000))
    child.emit('close', 0, null)
    const result = await done
    expect(result.code).toBe(0)
    expect(result.stdout).toHaveLength(64 * 1024)
  })

  it('terminates the child at the timeout and waits for its close event', async () => {
    vi.useFakeTimers()
    const child = fakeChild()
    const done = runMaestro(['test', 'flow.yaml'], { timeoutMs: 10, spawnProcess: (() => child) as never })
    await vi.advanceTimersByTimeAsync(10)
    const result = await done
    expect(result.timedOut).toBe(true)
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
    expect(result.signal).toBe('SIGTERM')
  })

  it('terminates the child when the caller cancels', async () => {
    const child = fakeChild()
    const controller = new AbortController()
    const done = runMaestro(['test', 'flow.yaml'], { timeoutMs: 5_000, signal: controller.signal, spawnProcess: (() => child) as never })
    controller.abort()
    const result = await done
    expect(result.cancelled).toBe(true)
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
  })

  it('rejects when Maestro cannot be spawned', async () => {
    const spawnProcess = (() => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }) }) as never
    await expect(runMaestro(['--version'], { timeoutMs: 5_000, spawnProcess })).rejects.toThrow('missing')
  })
})

describe('maestroFailureKind', () => {
  it('classifies JUnit testcase failures as product failures and errors as environment failures', () => {
    expect(maestroFailureKind('<testsuite><testcase><failure/></testcase></testsuite>')).toBe('product')
    expect(maestroFailureKind('<testsuite><testcase><error/></testcase></testsuite>')).toBe('environment')
    expect(maestroFailureKind('<testsuite><testcase/></testsuite>')).toBe('none')
  })

  it('does not treat malformed or absent reports as passing evidence', () => {
    expect(maestroFailureKind('')).toBeUndefined()
    expect(maestroFailureKind('<testsuite><failure></testsuite>')).toBeUndefined()
  })
})
