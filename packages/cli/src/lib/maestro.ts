import { spawn, type ChildProcess } from 'node:child_process'

const MAX_OUTPUT_BYTES = 64 * 1024
const KILL_GRACE_MS = 5_000

export interface MaestroProcessResult {
  code: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  timedOut: boolean
  cancelled: boolean
}

export interface MaestroProcessOptions {
  timeoutMs: number
  signal?: AbortSignal
  spawnProcess?: typeof spawn
}

function appendTail(current: Buffer<ArrayBufferLike>, chunk: Buffer<ArrayBufferLike>): Buffer<ArrayBufferLike> {
  const joined = Buffer.concat([current, chunk])
  return joined.length > MAX_OUTPUT_BYTES ? joined.subarray(joined.length - MAX_OUTPUT_BYTES) : joined
}

function stopAndWait(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise((resolve) => {
    const force = setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS)
    force.unref()
    child.once('close', () => {
      clearTimeout(force)
      resolve()
    })
    child.kill('SIGTERM')
  })
}

/** Runs Maestro without a shell and bounds captured output and process lifetime. */
export async function runMaestro(args: string[], options: MaestroProcessOptions): Promise<MaestroProcessResult> {
  const spawnProcess = options.spawnProcess ?? spawn
  const child = spawnProcess('maestro', ['--no-ansi', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      MAESTRO_CLI_NO_ANALYTICS: 'true',
      MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
      MAESTRO_DISABLE_UPDATE_CHECK: 'true',
    },
  })

  let stdout: Buffer<ArrayBufferLike> = Buffer.alloc(0)
  let stderr: Buffer<ArrayBufferLike> = Buffer.alloc(0)
  child.stdout?.on('data', (chunk: Buffer) => { stdout = appendTail(stdout, chunk) })
  child.stderr?.on('data', (chunk: Buffer) => { stderr = appendTail(stderr, chunk) })

  let timedOut = false
  let cancelled = false
  let stopping: Promise<void> | undefined
  const timeout = setTimeout(() => {
    timedOut = true
    stopping ??= stopAndWait(child)
  }, options.timeoutMs)
  timeout.unref()
  const onAbort = () => {
    cancelled = true
    stopping ??= stopAndWait(child)
  }
  options.signal?.addEventListener('abort', onAbort, { once: true })
  if (options.signal?.aborted) onAbort()

  try {
    const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => resolve({ code, signal }))
    })
    await stopping
    return {
      ...result,
      stdout: stdout.toString('utf8'),
      stderr: stderr.toString('utf8'),
      timedOut,
      cancelled,
    }
  } finally {
    clearTimeout(timeout)
    options.signal?.removeEventListener('abort', onAbort)
  }
}

export type MaestroFailureKind = 'product' | 'environment' | 'none'

/** Uses only JUnit structure, never the report's user supplied message text. */
export function maestroFailureKind(xml: string): MaestroFailureKind | undefined {
  if (!/<(?:testsuite|testsuites)\b/.test(xml) || !/<testcase\b/.test(xml)) return undefined
  if (/<failure(?:\s|\/?>)/.test(xml)) return 'product'
  if (/<error(?:\s|\/?>)/.test(xml)) return 'environment'
  return 'none'
}
