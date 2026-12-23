import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  RelayClient,
  VideoTap,
  resolveToken,
  toJUnitXml,
  tokenRefusal,
  type AgentSession,
  type DeviceInfo,
  type FlowResult,
} from '@tapflowio/flow-runner'
import { getMachineId } from '@tapflowio/agent-core/utils'
import { ciContext } from '../lib/ci.js'
import { RunRecorder, type FlowReport } from '../lib/runRecorder.js'
import { VideoLane } from '../lib/videoLane.js'
import { maestroFailureKind, runMaestro } from '../lib/maestro.js'

export interface FlowRunOptions {
  relay?: string
  token?: string
  session?: string
  device?: string
  junit?: string
  artifacts?: string
  timeout?: number
  record?: boolean
  includeTags?: string
  excludeTags?: string
}

export type TagsArg = string | number | boolean | (string | number | boolean)[]

/** CAC may coerce a numeric-looking tag to a number; normalize it before passing it to Maestro. */
export function tagsArg(value: TagsArg | undefined): string | undefined {
  if (value === undefined) return undefined
  const one = (v: string | number | boolean) => (v === 0 || v === true ? '' : String(v))
  return Array.isArray(value) ? value.map(one).join(',') : one(value)
}

function httpBaseOf(relayUrl: string): string {
  return relayUrl.replace(/^wss?/, (p) => (p === 'wss' ? 'https' : 'http'))
}

function writeJUnit(file: string, xml: string): void {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
  fs.writeFileSync(file, xml)
}

class FlowRunEnvironmentError extends Error {}

function envFail(message: string): never {
  throw new FlowRunEnvironmentError(message)
}

interface LocalDevice {
  sessionId: string
  device: DeviceInfo
}

function localHostKey(): string {
  return getMachineId() ?? os.hostname()
}

function selectLocalDevice(sessions: AgentSession[], hostKey: string, opts: FlowRunOptions): LocalDevice {
  const localGroups = sessions.filter((session) => session.agentKey === hostKey)
  const devices = localGroups.flatMap((session) => session.devices.map((device) => ({ sessionId: device.sessionId, device })))
  if (devices.length === 0) envFail(`no tapflow agent for this machine is connected to the relay (host key ${hostKey}); run flow tests on the device host`)

  let candidates = devices
  if (opts.session) candidates = candidates.filter((candidate) => candidate.sessionId === opts.session)
  if (opts.device) candidates = candidates.filter(({ device }) => device.name === opts.device || device.id === opts.device)
  if ((opts.session || opts.device) && candidates.length === 0) {
    envFail(`no local device matches ${opts.device ? `--device ${JSON.stringify(opts.device)}` : `--session ${JSON.stringify(opts.session)}`}`)
  }
  if (!opts.session && !opts.device) candidates = candidates.filter(({ device }) => device.status === 'booted')
  if (candidates.length === 0) envFail('no booted local device; pass --device <name> to select a local simulator or emulator')
  if (candidates.length > 1) {
    envFail(`multiple local devices match; pick one with --device <name> or --session <id> (${candidates.map(({ device }) => device.name).join(', ')})`)
  }
  const selected = candidates[0]!
  if (selected.device.busy) envFail(`device "${selected.device.name}" is busy (another session is active)`)
  if (selected.device.platform !== 'ios' && selected.device.platform !== 'android') {
    envFail(`Maestro does not support tapflow platform ${JSON.stringify(selected.device.platform)}`)
  }
  return selected
}

<<<<<<< Updated upstream
/** The relay's limits on a run reset's app ids (protocol's boot schema). */
const MAX_RESET_APPS = 32
const MAX_RESET_APP_ID = 255

/**
 * What to reset before the run. The build it installs is uninstalled first, which takes its data, App Group containers,
 * notification settings and privacy grants with it; an app it runs but does not install has its files cleared. A build
 * the relay would not describe (no `builds:write`) is not known by its id, so its flows' `appId` are cleared instead.
 */
function runResetFor(opts: FlowRunOptions, target: EligibilityTarget, flows: Flow[]): { uninstall: string[]; clear: string[] } {
  const bundleId = target.build?.bundleId ?? undefined
  const installs = opts.build !== undefined && opts.install !== false
  const uninstall = installs && bundleId ? [bundleId] : []
  const used = [...(bundleId && !installs ? [bundleId] : []), ...flows.flatMap((f) => (f.appId ? [f.appId] : []))]
  const clear = [...new Set(used)].filter((id) => !uninstall.includes(id))
  // Checked here against the rules the relay and agent apply, so a request they would drop whole is named instead of
  // turning into "the agent predates run resets".
  const bad = clear.filter((id) => !RESETTABLE_APP_ID.test(id) || id.length > MAX_RESET_APP_ID)
  if (bad.length > 0) console.error(`not reset, not an app id: ${bad.map((id) => JSON.stringify(id)).join(', ')}`)
  const ok = clear.filter((id) => !bad.includes(id))
  if (ok.length > MAX_RESET_APPS) console.error(`not reset: ${ok.length - MAX_RESET_APPS} apps past the first ${MAX_RESET_APPS} the flows name`)
  return { uninstall, clear: ok.slice(0, MAX_RESET_APPS) }
}

/** What a failed flow left: its message, the lines to try instead (B2), and its screenshot written to the artifacts. */
function printFailure(result: FlowResult, flow: Flow, flowIndex: number, opts: FlowRunOptions, prefix = ''): void {
  console.error(`${prefix}  ${result.failureMessage}`)
  // Lines that tap an element on the screen it failed on (B2): a misspelled or ambiguous tapOn's likely fix.
  for (const s of result.steps.find((st) => st.status === 'failed')?.suggestions ?? []) console.error(`${prefix}  try: ${s.yaml}`)
  if (result.failureScreenshot) {
    // Runtime data belongs in the gitignored .tapflow/artifacts/, and the
    // index prefix keeps same-named flows from different directories
    // from overwriting each other's evidence.
    const dir = opts.artifacts ?? path.join('.tapflow', 'artifacts')
    fs.mkdirSync(dir, { recursive: true })
    // Named by what the bytes are: a run asks the device for JPEG, and an older agent answers PNG.
    const ext = result.failureScreenshot[0] === 0xff && result.failureScreenshot[1] === 0xd8 ? 'jpg' : 'png'
    const base = path.join(dir, `${String(flowIndex + 1).padStart(2, '0')}-${flow.name.replace(/[^\w.-]+/g, '_')}-failure`)
    const shot = `${base}.${ext}`
    // The other extension's file is an earlier run's: left there, a CI step collecting the directory would carry it as
    // this failure's evidence (CodeRabbit on #1208). The same name was always overwritten; two names are not.
    fs.rmSync(`${base}.${ext === 'jpg' ? 'png' : 'jpg'}`, { force: true })
    fs.writeFileSync(shot, result.failureScreenshot)
    console.error(`${prefix}  screenshot: ${shot}`)
=======
function flowResult(name: string, durationMs: number, kind: 'product' | 'environment' | 'none'): FlowResult {
  const status = kind === 'none' ? 'passed' : 'failed'
  return {
    name,
    status,
    durationMs,
    steps: kind === 'none' ? [] : [{
      index: 1,
      name: 'Maestro CLI',
      status: 'failed',
      durationMs,
      message: kind === 'product' ? 'Maestro reported a failed test' : 'Maestro could not complete the test run',
    }],
    ...(kind !== 'none' ? {
      failureKind: kind,
      failureMessage: kind === 'product' ? 'Maestro reported a failed test' : 'Maestro could not complete the test run',
    } : {}),
>>>>>>> Stashed changes
  }
}

function flowReport(result: FlowResult, device: DeviceInfo): FlowReport {
  return {
    status: result.status,
    durationMs: result.durationMs,
    ...(result.failureKind ? { failureKind: result.failureKind } : {}),
    ...(result.failureMessage ? { failureMessage: result.failureMessage } : {}),
    steps: result.steps.map((step) => ({
      index: step.index,
      name: step.name,
      status: step.status,
      durationMs: step.durationMs,
      ...(step.message ? { message: step.message } : {}),
    })),
<<<<<<< Updated upstream
    // A flow refused before a device was chosen ran on none.
    ...(device ? { device: { id: device.id, name: device.name, platform: device.platform } } : {}),
    ...(result.screenshotMissed ? { screenshotMissed: true as const } : {}),
  }
}

/** A device a `--parallel` run holds: its own socket, under the run's client id, and its own cut of the stream. */
interface Worker {
  client: RelayClient
  tap?: VideoTap
  /** Set while it holds a device, so a cancel can let the device go. */
  sessionId?: string
}

interface ParallelRun {
  relayUrl: string
  tokens: ReturnType<typeof resolveToken>
  /** The main connection's: every worker holds its device as the same client, so the relay sees one run. */
  clientId: string
  opts: FlowRunOptions
  flows: Flow[]
  eligible: number[]
  serviceTier?: ServiceTier
  runReset?: { uninstall: string[]; clear: string[] }
  secrets?: Record<string, string>
  admissionTimeoutMs: number
  recorder?: RunRecorder
  lane?: VideoLane
  workers: Worker[]
  cancelled: () => boolean
  onLease: (lease: Lease) => void
}

/** What the workers did: each flow that ran with its device, and why any worker stopped short. */
interface ParallelOutcome {
  /** `label`: the device's name, numbered when two leased devices share one, as the output and the JUnit suites say it. */
  ran: { idx: number; result: FlowResult; device: DeviceInfo; sessionId: string; label: string }[]
  problems: string[]
}

/** Thrown into `retryAdmission` once there is nothing left to lease a device for; not a refusal, so it ends the wait. */
class NothingLeft extends Error {}

/**
 * Share the eligible flows across `--parallel` devices. Each worker leases a device (the relay chooses it and boots it
 * with the run's reset), installs the build and takes flows off one queue until it is empty — a slow flow holds up only
 * its own device. A worker that cannot boot or install, or loses its device mid-flow, leaves; its flow is not run again
 * (a second replay would be a different execution, and its video and record are keyed by flow), and the others go on.
 * The devices a worker left are excluded from every later lease of the run, so a broken one is not handed out twice.
 */
async function runParallel(run: ParallelRun, workerCount: number): Promise<ParallelOutcome> {
  const { opts, flows, recorder, lane } = run
  const queue = [...run.eligible]
  const leftBehind = new Set<string>()
  /** How many leased devices carried each name, so two Macs' "iPhone 16" are told apart in every line. */
  const named = new Map<string, number>()
  const outcome: ParallelOutcome = { ran: [], problems: [] }
  // Resolved when the queue empties, so a worker waiting out a busy Mac stops waiting rather than sleeping its backoff.
  let emptied!: () => void
  const drained = new Promise<void>((resolve) => { emptied = resolve })
  const take = (): number | undefined => {
    const idx = run.cancelled() ? undefined : queue.shift()
    if (queue.length === 0) emptied()
    return idx
  }

  const work = async (n: number): Promise<void> => {
    const client = new RelayClient(run.relayUrl, run.tokens, { clientId: run.clientId })
    const worker: Worker = { client, ...(lane ? { tap: new VideoTap() } : {}) }
    run.workers.push(worker)
    let label = `device ${n + 1}`
    try {
      await client.connect()
    } catch (e) {
      outcome.problems.push(`${label}: cannot connect to the relay (${(e as Error).message})`)
      return
    }
    if (worker.tap) client.setStreamListener(worker.tap)
    let lease: Lease
    try {
      lease = (await retryAdmission(() => {
        if (queue.length === 0 || run.cancelled()) throw new NothingLeft()
        return client.lease({
          ...(opts.build !== undefined ? { buildId: opts.build } : { platform: opts.platform as 'ios' | 'android' }),
          acceptH264: worker.tap !== undefined,
          ...(run.serviceTier ? { serviceTier: run.serviceTier } : {}),
          ...(run.runReset ? { runReset: run.runReset } : {}),
          exclude: [...leftBehind],
        })
      }, {
        timeoutMs: run.admissionTimeoutMs,
        onWait: (reason, ms) => console.log(`[${label}] waiting ${Math.round(ms / 1000)}s: ${ADMISSION_WAITS[reason]}`),
        sleep: (ms) => Promise.race([new Promise<void>((r) => setTimeout(r, ms).unref()), drained]),
      })).value
    } catch (e) {
      if (e instanceof NothingLeft || run.cancelled()) return
      // A device chosen for this lease that then failed to join or boot: kept out of the run's later leases, as one that
      // failed to install is. A boot the gate held back (a busy Mac, not a broken device) never gets here marked:
      // `retryAdmission` retries it, and the refusal it throws when time runs out is a new error.
      const failedOn = leasedSessionOf(e)
      if (failedOn !== undefined) leftBehind.add(failedOn)
      // A lease that can never be served (no device of the platform) or a wait that ran out: the flows this worker would
      // have run are left to the others, and counted as not run if nobody gets to them.
      outcome.problems.push(`${label}: ${(e as Error).message}`)
      console.error(`✗ [${label}] ${(e as Error).message}`)
      return
    }
    worker.sessionId = lease.sessionId
    const seen = (named.get(lease.deviceName) ?? 0) + 1
    named.set(lease.deviceName, seen)
    label = seen > 1 ? `${lease.deviceName} #${seen}` : lease.deviceName
    const device: DeviceInfo = { id: lease.deviceId, name: lease.deviceName, platform: lease.platform, sessionId: lease.sessionId, status: 'booted', busy: true }
    const ref = { sessionId: lease.sessionId, id: lease.deviceId, name: lease.deviceName }
    const prefix = `[${label}] `
    run.onLease(lease)
    console.log(`${prefix}${lease.source === 'pool' && lease.boot.cold !== true ? 'using a device an earlier run left up' : 'booted'}`)
    recorder?.reportDevice(ref, lease.boot)
    if (run.runReset) printReset(lease.boot.runReset, lease.deviceName, prefix)
    try {
      // Booted after the other devices emptied the queue: an install here would only hold the run's end.
      if (queue.length === 0 || run.cancelled()) return
      if (opts.build !== undefined && opts.install !== false) {
        console.log(`${prefix}installing build ${opts.build}...`)
        await client.installApp(lease.sessionId, opts.build)
      }
      const driver = new RelayDriver(client, lease.sessionId, opts.build, (t) => worker.tap?.touch(t))
      const engineOpts = {
        ...(opts.timeout !== undefined ? { defaultTimeoutMs: Math.round(opts.timeout * 1000) } : {}),
        ...(recorder ? { captureLastScreen: true } : {}),
        ...(run.secrets ? { secrets: run.secrets } : {}),
        platform: lease.platform,
        onStep: ({ label: step, ...mark }: Parameters<NonNullable<EngineOptions['onStep']>>[0]) => {
          if (mark.phase === 'start' && step) client.activity(lease.sessionId, `step ${mark.index + 1}: ${step}`)
          worker.tap?.step(mark)
        },
      }
      for (let idx = take(); idx !== undefined; idx = take()) {
        const flow = flows[idx]
        console.log(`${prefix}▶ ${flow.name}`)
        recorder?.reportFlowStart(idx, ref)
        const sink = lane?.video(idx)
        if (sink) worker.tap?.begin(sink, lease.platform)
        const result = await runFlow(flow, driver, engineOpts)
        if (run.cancelled()) return
        if (sink) {
          sink.failed = result.status === 'failed'
          worker.tap?.end()
        }
        outcome.ran.push({ idx, result, device, sessionId: lease.sessionId, label })
        recorder?.reportFlow(idx, flowReport(result, device), result.failureScreenshot ?? result.lastScreenshot)
        console.log(`${prefix}${result.status === 'passed' ? '✓' : '✗'} ${flow.name} (${(result.durationMs / 1000).toFixed(1)}s)`)
        if (result.status === 'failed') printFailure(result, flow, idx, opts, prefix)
        printUnchecked(result, prefix)
        // The device, not the app: whatever went wrong may still be wrong for the next flow, so this worker stops.
        // Unless nothing reached the device — a flow pressing a button this device lacks says nothing about the device,
        // and leaving over it would cost the run a healthy one per such flow. A pinch refused as unsupported does leave:
        // that is Android's adb fallback, which an emulator reaches only when its pointer channel is down — the device.
        // And not over a step the device cannot do (`deviceLacks`, a posture on a device that does not fold): the
        // device is fine for every other flow.
        if (result.status === 'failed' && result.failureKind === 'environment' && !result.failedBeforeRun && !result.deviceLacks) {
          leftBehind.add(lease.sessionId)
          console.error(`${prefix}leaving this device: the flow failed for a reason outside the app`)
          return
        }
      }
    } catch (e) {
      leftBehind.add(lease.sessionId)
      outcome.problems.push(`${label}: ${(e as Error).message}`)
      console.error(`✗ ${prefix}${(e as Error).message}`)
    } finally {
      if (!run.cancelled() && worker.sessionId !== undefined) {
        try { client.leaveSession(worker.sessionId) } catch { /* the socket is gone, and the relay let the device go with it */ }
        worker.sessionId = undefined
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, (_, n) => work(n)))
  return outcome
}

/** A suite per device, under the label its output lines carry, in the order of the first flow each ran. */
function suitesOf(ran: ParallelOutcome['ran']): JUnitSuite[] {
  const bySession = new Map<string, JUnitSuite>()
  for (const r of [...ran].sort((a, b) => a.idx - b.idx)) {
    let suite = bySession.get(r.sessionId)
    if (!suite) {
      suite = { name: `tapflow-flows (${r.label})`, results: [] }
      bySession.set(r.sessionId, suite)
    }
    suite.results.push(r.result)
  }
  return [...bySession.values()]
}
=======
    device: { id: device.id, name: device.name, platform: device.platform },
  }
}

const DEFAULT_TIMEOUT_SECONDS = 900
const MAX_TIMEOUT_SECONDS = 86_400
const RECORD_DRAIN_MS = 10_000
const RECORD_DRAIN_ON_SIGNAL_MS = 5_000
>>>>>>> Stashed changes

/** Executes Maestro on a device local to this CLI host while holding the matching tapflow session. */
export async function cmdFlowRun(files: string[], opts: FlowRunOptions): Promise<void> {
  let exitCode = 0
  let errorMessage: string | undefined
  let failureKind: 'environment' | 'product' | undefined
  let client: RelayClient | undefined
  let joinedSessionId: string | undefined
  let recorder: RunRecorder | undefined
  let video: { tap: VideoTap; lane: VideoLane } | undefined
  let results: FlowResult[] = []
  const cancellation = new AbortController()
  let cancelledWith: 'SIGINT' | 'SIGTERM' | undefined
  const onSignal = (signal: 'SIGINT' | 'SIGTERM') => {
    if (cancelledWith) {
      console.error('\nMaestro is still stopping; waiting for the device process to exit before releasing the session')
      return
    }
    cancelledWith = signal
    cancellation.abort()
    console.error(`\n✗ stopping Maestro (${signal})`)
  }

  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)

  try {
    if (files.length === 0) envFail('no flow files given — usage: tapflow flow run <maestro-flow.yaml>')
    const flowPaths = files.map((file) => path.resolve(file))
    for (const file of flowPaths) {
      let stat: fs.Stats
      try { stat = fs.statSync(file) } catch (e) { envFail(`cannot read ${file}: ${(e as Error).message}`) }
      if (!stat!.isFile() && !stat!.isDirectory()) envFail(`flow path is not a file or directory: ${file}`)
    }

    const timeoutSeconds = opts.timeout ?? DEFAULT_TIMEOUT_SECONDS
    if (!(Number.isInteger(timeoutSeconds) && timeoutSeconds >= 1 && timeoutSeconds <= MAX_TIMEOUT_SECONDS)) {
      envFail(`--timeout must be a whole number of seconds from 1 to ${MAX_TIMEOUT_SECONDS}`)
    }

    let maestroVersion
    try { maestroVersion = await runMaestro(['--version'], { timeoutMs: 30_000, signal: cancellation.signal }) } catch {
      envFail('Maestro CLI could not start; install Maestro CLI and check its prerequisites')
    }
    if (maestroVersion!.code !== 0 || maestroVersion!.timedOut) {
      envFail('Maestro CLI could not initialize; install Maestro CLI and check its prerequisites')
    }

    const relayUrl = opts.relay ?? 'ws://localhost:4000'
    const tokens = resolveToken({ relayUrl, ...(opts.token !== undefined ? { explicit: opts.token } : {}), warn: (line) => console.error(line) })
    client = new RelayClient(relayUrl, tokens)
    try { await client.connect() } catch (e) { envFail(`cannot connect to relay at ${relayUrl}: ${(e as Error).message}`) }

    if (opts.record !== false && tokens.token) {
      recorder = new RunRecorder(httpBaseOf(relayUrl), tokens, {
        fetch: globalThis.fetch,
        warn: (line) => console.error(line),
      })
      recorder.create({
        client: client.clientId,
        flows: flowPaths.map((file) => ({ name: path.basename(file), file })),
        ci: ciContext(),
        resetRequested: false,
      })
      const lane = new VideoLane(httpBaseOf(relayUrl), tokens, recorder.created, {
        fetch: globalThis.fetch,
        warn: (line) => console.error(line),
      })
      video = { tap: new VideoTap(), lane }
      client.setStreamListener(video.tap)
    } else if (opts.record !== false) {
      console.error(`run not recorded: ${tokenRefusal(tokens)}, or pass --token`)
    }

    let sessions: AgentSession[]
    try { sessions = await client.listDevices() } catch (e) { envFail(`cannot list relay devices: ${(e as Error).message}`) }
    const target = selectLocalDevice(sessions!, localHostKey(), opts)
    const { device, sessionId } = target
    joinedSessionId = sessionId
    const { watchUrl } = await client.joinSession(sessionId)
    await client.bootDevice(sessionId, device.id, { acceptH264: video !== undefined })
    console.log(`Maestro target: ${device.name} (${device.platform})`)
    if (!process.env['CI']) console.log(`watch: ${watchUrl}`)

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapflow-maestro-'))
    const artifactDir = path.resolve(opts.artifacts ?? path.join('.tapflow', 'artifacts'))
    fs.mkdirSync(artifactDir, { recursive: true })
    try {
      for (const [index, file] of flowPaths.entries()) {
        if (cancellation.signal.aborted) break
        const reportPath = path.join(tempDir, `${index}.xml`)
        const debugPath = path.join(artifactDir, `${String(index + 1).padStart(2, '0')}-${path.basename(file, path.extname(file))}`)
        const args = [
          `--device=${device.id}`,
          `--platform=${device.platform}`,
          'test',
          '--format=JUNIT',
          `--output=${reportPath}`,
          `--test-output-dir=${artifactDir}`,
          `--debug-output=${debugPath}`,
          ...(opts.includeTags ? [`--include-tags=${opts.includeTags}`] : []),
          ...(opts.excludeTags ? [`--exclude-tags=${opts.excludeTags}`] : []),
          file,
        ]
        const sink = video?.lane.video(index)
        if (sink) video?.tap.begin(sink, device.platform)
        console.log(`Running ${path.basename(file)} with Maestro...`)
        const startedAt = Date.now()
        let processResult
        try {
          processResult = await runMaestro(args, { timeoutMs: timeoutSeconds * 1000, signal: cancellation.signal })
        } catch (e) {
          const result = flowResult(path.basename(file), Date.now() - startedAt, 'environment')
          results.push(result)
          errorMessage = (e as Error).message
          failureKind = 'environment'
          console.error(`✗ ${path.basename(file)}: Maestro CLI could not start; install Maestro CLI and check its prerequisites`)
          recorder?.reportFlow(index, flowReport(result, device))
          if (sink) sink.failed = true
          video?.tap.end()
          exitCode = 2
          break
        }
        let xml = ''
        try { xml = fs.readFileSync(reportPath, 'utf8') } catch { /* absence is not evidence of a passing test */ }
        const reportKind = maestroFailureKind(xml)
        const kind = processResult.cancelled
          ? 'environment'
          : processResult.timedOut
            ? 'environment'
            : reportKind === 'product'
              ? 'product'
              : reportKind === 'environment'
                ? 'environment'
                : processResult.code === 0 && (reportKind === undefined || reportKind === 'none')
                  ? 'none'
                  : 'environment'
        const result = flowResult(path.basename(file), Date.now() - startedAt, kind)
        results.push(result)
        if (sink) sink.failed = result.status === 'failed'
        video?.tap.end(processResult.cancelled ? 'cancelled' : 'done')

        let screenshot: Buffer | undefined
        if (result.status === 'failed') {
          try { screenshot = await client.screenshot(sessionId) } catch { /* failure details remain in the Maestro artifacts */ }
          console.error(`✗ ${path.basename(file)}: ${result.failureMessage}`)
          if (kind === 'product') failureKind = 'product'
          else failureKind ??= 'environment'
        } else {
          console.log(`✓ ${path.basename(file)} (${(result.durationMs / 1000).toFixed(1)}s)`)
        }
        recorder?.reportFlow(index, flowReport(result, device), screenshot)
        if (kind === 'product') exitCode = 1
        else if (kind === 'environment' && exitCode === 0) exitCode = 2
        if (processResult.cancelled) break
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }

<<<<<<< Updated upstream
    const driver = new RelayDriver(client, sessionId, opts.build, (t) => video?.tap.touch(t))
    const relay = client
    const engineOpts = {
      ...(opts.timeout !== undefined ? { defaultTimeoutMs: Math.round(opts.timeout * 1000) } : {}),
      // A passed flow's last screen is evidence for the record; with nothing recording, it would be a screenshot per
      // flow taken for nobody.
      ...(recorder ? { captureLastScreen: true } : {}),
      ...(secrets ? { secrets } : {}),
      platform: device.platform,
      onStep: ({ label, ...mark }: Parameters<NonNullable<EngineOptions['onStep']>>[0]) => {
        // Whoever watches the run sees each step as it starts (A2), named without anything it types.
        if (mark.phase === 'start' && label) relay.activity(sessionId, `step ${mark.index + 1}: ${label}`)
        video?.tap.step(mark)
      },
=======
    if (cancelledWith) {
      exitCode = cancelledWith === 'SIGINT' ? 130 : 143
      errorMessage = `cancelled (${cancelledWith})`
>>>>>>> Stashed changes
    }
    if (opts.junit) {
      writeJUnit(opts.junit, toJUnitXml(results, []))
      console.log(`JUnit report: ${opts.junit}`)
    }
    const passed = results.filter((result) => result.status === 'passed').length
    console.log(`\n${passed}/${results.length} flows passed`)
  } catch (e) {
    errorMessage = (e as Error).message
    console.error(`✗ ${errorMessage}`)
    if (exitCode === 0) exitCode = 2
    failureKind = 'environment'
  } finally {
    if (video) video.tap.end(cancelledWith ? 'cancelled' : 'done')
    if (recorder) {
      recorder.finish({
        status: cancelledWith ? 'aborted' : exitCode === 0 ? 'passed' : 'failed',
        exitCode,
        ...(failureKind ? { failureKind } : {}),
        ...(errorMessage ? { errorMessage } : {}),
      })
      await recorder.drain(cancelledWith ? RECORD_DRAIN_ON_SIGNAL_MS : RECORD_DRAIN_MS)
    }
    if (client && joinedSessionId) {
      try { client.leaveSession(joinedSessionId) } catch { /* best effort after Maestro has exited */ }
    }
    client?.setStreamListener(null)
    client?.disconnect()
    await video?.lane.drain(cancelledWith ? RECORD_DRAIN_ON_SIGNAL_MS : RECORD_DRAIN_MS)
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    process.exitCode = exitCode
  }
}
