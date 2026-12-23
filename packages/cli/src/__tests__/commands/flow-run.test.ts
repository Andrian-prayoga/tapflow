import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listDevices: vi.fn<() => Promise<unknown[]>>(),
  joinSession: vi.fn(async () => ({ watchUrl: 'http://localhost:4000/automation/sessions/local-session' })),
  bootDevice: vi.fn(async () => ({})),
  leaveSession: vi.fn(),
  disconnect: vi.fn(),
  setStreamListener: vi.fn(),
  runMaestro: vi.fn<(_args: string[], _options: { timeoutMs: number; signal?: AbortSignal }) => Promise<{
    code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string; timedOut: boolean; cancelled: boolean
  }>>(),
}))

vi.mock('@tapflowio/agent-core/utils', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tapflowio/agent-core/utils')>(),
  getMachineId: () => undefined,
}))

vi.mock('@tapflowio/flow-runner', () => ({
  RelayClient: class {
    clientId = 'maestro-test-client'
    connect = vi.fn(async () => {})
    listDevices = mocks.listDevices
    joinSession = mocks.joinSession
    bootDevice = mocks.bootDevice
    leaveSession = mocks.leaveSession
    disconnect = mocks.disconnect
    setStreamListener = mocks.setStreamListener
    screenshot = vi.fn(async () => Buffer.from(''))
  },
<<<<<<< Updated upstream
  RelayDriver: class {
    /** What the run built it with: the fourth is where each sent touch goes (a flow's video). */
    readonly args: unknown[]
    constructor(...args: unknown[]) { this.args = args }
=======
  resolveToken: () => ({ token: undefined }),
  tokenRefusal: () => 'no token is configured',
  toJUnitXml: () => '<testsuites/>',
}))

vi.mock('../../lib/maestro.js', () => ({
  runMaestro: mocks.runMaestro,
  maestroFailureKind: (xml: string) => {
    if (!/<(?:testsuite|testsuites)\b/.test(xml) || !/<testcase\b/.test(xml)) return undefined
    if (/<failure(?:\s|\/?>)/.test(xml)) return 'product'
    if (/<error(?:\s|\/?>)/.test(xml)) return 'environment'
    return 'none'
>>>>>>> Stashed changes
  },
}))

import { cmdFlowRun } from '../../commands/flow-run.js'

const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapflow-maestro-command-'))
const flowFile = path.join(fixtureDir, 'smoke.yaml')

function localSession(device = {}) {
  return {
    agentKey: os.hostname(),
    agentName: os.hostname(),
    devices: [{
      id: 'simulator-001',
      name: 'iPhone 17',
      platform: 'ios',
      status: 'booted',
      busy: false,
      sessionId: 'local-session',
      ...device,
    }],
  }
}

function processResult(code: number | null, overrides: Partial<Awaited<ReturnType<typeof mocks.runMaestro>>> = {}) {
  return {
    code,
    signal: null,
    stdout: '',
    stderr: '',
    timedOut: false,
    cancelled: false,
    ...overrides,
  }
}

function successWithReport(args: string[]) {
  const output = args.find((arg) => arg.startsWith('--output='))
  if (output) fs.writeFileSync(output.slice('--output='.length), '<testsuite><testcase/></testsuite>')
  return Promise.resolve(processResult(0))
}

beforeEach(() => {
  fs.writeFileSync(flowFile, 'appId: com.example.app\n---\n- launchApp\n')
  mocks.listDevices.mockResolvedValue([localSession()])
  mocks.joinSession.mockResolvedValue({ watchUrl: 'http://localhost:4000/automation/sessions/local-session' })
  mocks.bootDevice.mockResolvedValue({})
  mocks.runMaestro.mockImplementation(async (args) => args.includes('--version') ? processResult(0) : successWithReport(args))
  vi.stubEnv('TAPFLOW_TOKEN', '')
  vi.stubEnv('TAPFLOW_TOKEN_FILE', path.join(fixtureDir, 'missing-credentials.json'))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  process.exitCode = undefined
})

<<<<<<< Updated upstream
/** The relay as the recorder sees it: every POST, and an answer chosen per path. */
function fakeRelay(answer: (url: string) => Response | Promise<Response> = defaultAnswer) {
  const calls: { url: string; body: unknown }[] = []
  const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url)
    const raw = init?.body
    calls.push({ url: u, body: typeof raw === 'string' ? JSON.parse(raw) : raw })
    return answer(u)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, fetchMock }
}

function defaultAnswer(url: string): Response {
  return url.endsWith('/api/v1/runs')
    ? Response.json({ id: 'run-1' }, { status: 201 })
    : Response.json({ ok: true })
}

describe('cmdFlowRun records the run on the relay (A3)', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    vi.clearAllMocks()
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapflow-flow-record-'))
    file = path.join(dir, 'login.yaml')
    fs.writeFileSync(file, 'steps: []\n')
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    process.exitCode = undefined
    vi.stubEnv('TAPFLOW_TOKEN', '')
    for (const name of ['CI', 'JENKINS_URL', 'TF_BUILD', 'GITHUB_ACTIONS']) vi.stubEnv(name, '')
    mocks.listDevices.mockResolvedValue([
      { devices: [{ sessionId: 's1', name: 'dev', status: 'booted', busy: false, id: 'dev1', platform: 'ios' }] },
    ])
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    process.exitCode = undefined
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const errLines = () => vi.mocked(console.error).mock.calls.map(([l]) => String(l))

  // #1125: a touch the device could not judge went to the element's centre, so even a green flow says it has one.
  it('says under a passed flow which touches were not checked, and records why with the step', async () => {
    const relay = fakeRelay()
    mocks.runFlow.mockResolvedValue({
      ...resultOf('passed'),
      steps: [
        { index: 0, name: 'tapOn("Row 13")', status: 'passed', durationMs: 5, reach: 'unchecked', reachNote: 'this relay predates reach' },
        { index: 1, name: 'tapOn("Save")', status: 'passed', durationMs: 5, reach: 'verified', effect: 'confirmed' },
      ],
    })
    await cmdFlowRun([file], { token: 'tflw_pat_x' })
    expect(errLines()).toContain('  ! 1 touch not checked to land on its element (this relay predates reach) — touched at the centre')
    const report = relay.calls.find((c) => c.url.endsWith('/flows/0'))!.body as { steps: { reach?: string; reachNote?: string; effect?: string }[] }
    expect(report.steps.map((s) => [s.reach, s.reachNote, s.effect])).toEqual([['unchecked', 'this relay predates reach', undefined], ['verified', undefined, 'confirmed']])
  })

  // B2: a tapOn's suggestions go to the console under the failure, and with the step to the record.
  it('prints a failed tapOn\'s suggestions and records them with the step', async () => {
    const relay = fakeRelay()
    const suggestion = { yaml: 'tapOn: "Sign in"', element: { role: 'button', label: 'Sign in' } }
    mocks.runFlow.mockResolvedValue({
      ...resultOf('failed', 'product'),
      steps: [{ index: 0, name: 'tapOn("Sign inn")', status: 'failed', durationMs: 5, message: 'no element', suggestions: [suggestion] }],
    })
    await cmdFlowRun([file], { token: 'tflw_pat_x' })
    expect(errLines()).toContain('  try: tapOn: "Sign in"')
    const report = relay.calls.find((c) => c.url.endsWith('/flows/0'))!.body as { steps: { suggestions?: unknown[] }[] }
    expect(report.steps[0]!.suggestions).toEqual([suggestion])
  })

  // A run asks the device for JPEG, and an older agent answers PNG: the failure's file is named by what it holds, so
  // a viewer opens it, and the other extension's file from an earlier run goes, or it would pass as this failure's
  // evidence. And a screenshot the engine tried and missed is on the report, for the card to say so.
  // Mutations: name every file .png, keep the earlier file, or drop the report's field.
  it('names the failure screenshot by its bytes, and reports a missed one', async () => {
    fakeRelay()
    const artifacts = path.join(dir, 'artifacts')
    mocks.runFlow.mockResolvedValueOnce({ ...resultOf('failed', 'product'), failureScreenshot: Buffer.from([0xff, 0xd8, 0xff, 0xe0]) })
    await cmdFlowRun([file], { token: 'tflw_pat_x', artifacts })
    expect(fs.readdirSync(artifacts).map((f) => f.slice(f.lastIndexOf('-')))).toEqual(['-failure.jpg'])
    mocks.runFlow.mockResolvedValueOnce({ ...resultOf('failed', 'product'), failureScreenshot: Buffer.from([0x89, 0x50, 0x4e, 0x47]) })
    await cmdFlowRun([file], { token: 'tflw_pat_x', artifacts })
    expect(fs.readdirSync(artifacts).map((f) => f.slice(f.lastIndexOf('-')))).toEqual(['-failure.png'])

    const relay = fakeRelay()
    mocks.runFlow.mockResolvedValueOnce({ ...resultOf('passed'), screenshotMissed: true })
    await cmdFlowRun([file], { token: 'tflw_pat_x' })
    expect(relay.calls.find((c) => c.url.endsWith('/flows/0'))!.body).toMatchObject({ screenshotMissed: true })
  })

  it('creates the run with the runner id and the planned flows, reports each flow, and finishes it', async () => {
    const relay = fakeRelay()
    mocks.runFlow.mockResolvedValue({ ...resultOf('failed', 'product'), failureScreenshot: Buffer.from('png') })
    await cmdFlowRun([file], { token: 'tflw_pat_x', relay: 'wss://relay.example.test', build: 7 })

    expect(relay.calls.map((c) => c.url)).toEqual([
      // The lookup is awaited at once; the create waits its turn on the recorder's queue.
      'https://relay.example.test/api/v1/builds/7',
      'https://relay.example.test/api/v1/runs',
      // What the boot said about the device, before anything that can fail after it.
      'https://relay.example.test/api/v1/runs/run-1/device',
      // Which device the flow is on as it starts, so the page shows it running there rather than guessing.
      'https://relay.example.test/api/v1/runs/run-1/flows/0/start',
      'https://relay.example.test/api/v1/runs/run-1/flows/0',
      'https://relay.example.test/api/v1/runs/run-1/flows/0/screenshot',
      'https://relay.example.test/api/v1/runs/run-1/finish',
    ])
    expect(relay.calls[1]!.body).toEqual({ client: 'client-1', buildId: 7, flows: [{ name: file, file }], resetRequested: true })
    expect(relay.calls[2]!.body).toMatchObject({ sessionId: 's1', deviceId: 'dev1', deviceName: 'dev' })
    expect(relay.calls[3]!.body).toEqual({ sessionId: 's1', deviceId: 'dev1', deviceName: 'dev' })
    expect(relay.calls[4]!.body).toMatchObject({
      status: 'failed', failureKind: 'product', deviceId: 'dev1', deviceName: 'dev', platform: 'ios',
    })
    expect(relay.calls[6]!.body).toEqual({ status: 'failed', exitCode: 1, failureKind: 'product' })
    // Outside CI, with the page's link on the watch link's origin.
    expect(console.log).toHaveBeenCalledWith('recorded as run run-1: http://localhost:4000/automation/runs/run-1')
    expect(process.exitCode).toBe(1)
  })

  it('asks a recorded run for each passed flow\'s last screen and sends it as the flow\'s screenshot', async () => {
    const relay = fakeRelay()
    mocks.runFlow.mockResolvedValue({ ...resultOf('passed'), lastScreenshot: Buffer.from('home') })
    await cmdFlowRun([file], { token: 'tflw_pat_x' })
    expect(mocks.runFlow.mock.calls[0]![2]).toMatchObject({ captureLastScreen: true })
    expect(relay.calls.map((c) => c.url)).toContain('http://localhost:4000/api/v1/runs/run-1/flows/0/screenshot')
  })

  it('takes no last screens when nothing records the run', async () => {
    fakeRelay()
    mocks.runFlow.mockResolvedValue(resultOf('passed'))
    await cmdFlowRun([file], { token: 'tflw_pat_x', record: false })
    expect(mocks.runFlow.mock.calls[0]![2]).not.toHaveProperty('captureLastScreen')
  })

  it('finishes before it lets go of the relay, so the record is the runner\'s and not the relay\'s guess', async () => {
    const relay = fakeRelay()
    mocks.runFlow.mockResolvedValue(resultOf('passed'))
    await cmdFlowRun([file], { token: 'tflw_pat_x' })
    const finishAt = relay.fetchMock.mock.invocationCallOrder[relay.calls.findIndex((c) => c.url.endsWith('/finish'))]!
    expect(finishAt).toBeLessThan(mocks.disconnect.mock.invocationCallOrder[0]!)
  })

  it('records an environment failure before any flow, with the reason', async () => {
    const relay = fakeRelay()
    mocks.listDevices.mockResolvedValue([{ devices: [] }])
    await cmdFlowRun([file], { token: 'tflw_pat_x' })
    expect(relay.calls.at(-1)!.body).toEqual({
      status: 'failed', exitCode: 2, failureKind: 'environment',
      errorMessage: 'no devices registered on the relay — is an agent running?',
    })
    expect(process.exitCode).toBe(2)
  })

  it('sends the CI context in CI', async () => {
    const relay = fakeRelay()
    vi.stubEnv('CI', 'true')
    vi.stubEnv('GITHUB_ACTIONS', 'true')
    vi.stubEnv('GITHUB_SERVER_URL', 'https://github.com')
    vi.stubEnv('GITHUB_REPOSITORY', 'o/r')
    vi.stubEnv('GITHUB_RUN_ID', '42')
    vi.stubEnv('GITHUB_SHA', 'abc')
    vi.stubEnv('GITHUB_HEAD_REF', '')
    vi.stubEnv('GITHUB_REF_NAME', 'main')
    // Set by GitHub Actions itself, so this suite's own CI run would add `/attempts/1` to the link.
    vi.stubEnv('GITHUB_RUN_ATTEMPT', '')
    mocks.runFlow.mockResolvedValue(resultOf('passed'))
    await cmdFlowRun([file], { token: 'tflw_pat_x' })
    expect(relay.calls[0]!.body).toMatchObject({
      ci: { provider: 'github', branch: 'main', commit: 'abc', jobUrl: 'https://github.com/o/r/actions/runs/42' },
    })
    // The id only: the link would put the relay's address in the CI log.
    expect(console.log).toHaveBeenCalledWith('recorded as run run-1')
  })

  it('records nothing with --no-record, and says nothing about it', async () => {
    const relay = fakeRelay()
    mocks.runFlow.mockResolvedValue(resultOf('passed'))
    await cmdFlowRun([file], { token: 'tflw_pat_x', record: false })
    expect(relay.fetchMock).not.toHaveBeenCalled()
    expect(errLines().some((l) => l.includes('not recorded'))).toBe(false)
  })

  it('records with the token from the credentials file when no flag or env gives one (T1)', async () => {
    const credentials = path.join(dir, 'credentials.json')
    fs.writeFileSync(credentials, JSON.stringify({ version: 1, relays: { 'http://localhost:4000': { token: 'tflw_pat_file' } } }), { mode: 0o600 })
    vi.stubEnv('TAPFLOW_TOKEN_FILE', credentials)
    fakeRelay()
    mocks.runFlow.mockResolvedValue(resultOf('passed'))
    await cmdFlowRun([file], {})
    const auths = vi.mocked(globalThis.fetch).mock.calls.map(([, init]) => (init?.headers as Record<string, string>).Authorization)
    expect(auths.length).toBeGreaterThan(0)
    expect(new Set(auths)).toEqual(new Set(['Bearer tflw_pat_file']))
  })

  it('says a --relay that is not a URL is not one, and exits 2', async () => {
    await cmdFlowRun([file], { token: 'tflw_pat_x', relay: '4000' })
    expect(process.exitCode).toBe(2)
    expect(errLines().some((l) => l.includes('--relay is not a relay URL ("4000")'))).toBe(true)
    expect(mocks.connect).not.toHaveBeenCalled()
  })

  it('names the relay, the token\'s source and the fix when the relay refuses it', async () => {
    fakeRelay(() => Response.json({ error: 'Unauthorized' }, { status: 401 }))
    mocks.runFlow.mockResolvedValue(resultOf('passed'))
    await cmdFlowRun([file], { token: 'tflw_pat_wrong', relay: 'wss://relay.example.test' })
    expect(errLines().find((l) => l.startsWith('run not recorded'))).toMatch(
      /^run not recorded: the relay at https:\/\/relay\.example\.test did not accept the token from --token .* under "https:\/\/relay\.example\.test"/,
    )
  })

  it('says once that a run without a token is not recorded', async () => {
    const relay = fakeRelay()
    mocks.runFlow.mockResolvedValue(resultOf('passed'))
    await cmdFlowRun([file], {})
    expect(relay.fetchMock).not.toHaveBeenCalled()
    expect(errLines().filter((l) => l.startsWith('run not recorded: no token'))).toHaveLength(1)
    expect(process.exitCode).toBe(0)
  })

  it.each([
    ['a relay that cannot be reached', () => Promise.reject(new Error('ECONNREFUSED')), 'could not reach the relay (ECONNREFUSED)'],
    ['an older relay answering the dashboard page', () => new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } }), 'this relay does not record runs yet'],
    ['a token that may not record', () => Response.json({ error: 'Insufficient scope' }, { status: 403 }), 'needs builds:write'],
  ])('never changes the result for %s, and warns once', async (_name, answer, says) => {
    const relay = fakeRelay(answer)
    mocks.runFlow.mockResolvedValue(resultOf('passed'))
    await cmdFlowRun([file, file], { token: 'tflw_pat_x' })
    expect(process.exitCode).toBe(0)
    expect(relay.fetchMock).toHaveBeenCalledTimes(1)
    expect(errLines().filter((l) => l.startsWith('run not recorded'))).toHaveLength(1)
    expect(errLines().find((l) => l.startsWith('run not recorded'))).toContain(says)
  })

  it('says the record is incomplete beside its id when a later call failed', async () => {
    fakeRelay((u) => u.endsWith('/finish') ? Response.json({ error: 'boom' }, { status: 500 }) : defaultAnswer(u))
    mocks.runFlow.mockResolvedValue(resultOf('passed'))
    await cmdFlowRun([file], { token: 'tflw_pat_x' })
    expect(console.log).toHaveBeenCalledWith('recorded as run run-1 (incomplete): http://localhost:4000/automation/runs/run-1')
    expect(process.exitCode).toBe(0)
  })

  it('prints no flow failure for the step the cancel interrupted', async () => {
    fakeRelay()
    // Waited for below: the exit comes after the record drains, and arriving after this test's mocks are
    // restored it would be a real `process.exit`.
    let exited: () => void = () => {}
    const exit = new Promise<void>((resolve) => { exited = resolve })
    vi.spyOn(process, 'exit').mockImplementation((() => { exited() }) as never)
    const before = { SIGINT: process.listeners('SIGINT'), SIGTERM: process.listeners('SIGTERM') }
    // The signal path leaves the session, which fails the step in flight — as `RelayClient` does.
    let failStep: (e: Error) => void = () => {}
    mocks.leaveSession.mockImplementation(() => failStep(new Error('this client left session s1')))
    mocks.runFlow.mockImplementation(() => new Promise((_res, rej) => {
      failStep = rej
      process.emit('SIGINT', 'SIGINT')
    }))
    await cmdFlowRun([file, file], { token: 'tflw_pat_x' })
    await exit
    expect(errLines().some((l) => l.includes('left session'))).toBe(false)
    expect(mocks.runFlow).toHaveBeenCalledTimes(1)
    for (const sig of ['SIGINT', 'SIGTERM'] as const) {
      for (const l of process.listeners(sig)) if (!before[sig].includes(l)) process.off(sig, l)
    }
  })

  it('on SIGINT finishes the record as aborted, leaves the session and exits 130', async () => {
    const relay = fakeRelay()
    const before = { SIGINT: process.listeners('SIGINT'), SIGTERM: process.listeners('SIGTERM') }
    let exited: (code: number) => void = () => {}
    const exitCode = new Promise<number>((resolve) => { exited = resolve })
    vi.spyOn(process, 'exit').mockImplementation(((code: number) => { exited(code) }) as never)
    // The flow is mid-step when the signal arrives, and never finishes on its own.
    mocks.runFlow.mockImplementation(() => { process.emit('SIGINT', 'SIGINT'); return new Promise(() => {}) })
    void cmdFlowRun([file], { token: 'tflw_pat_x' })

    expect(await exitCode).toBe(130)
    expect(relay.calls.at(-1)).toEqual({
      url: 'http://localhost:4000/api/v1/runs/run-1/finish',
      body: { status: 'aborted', exitCode: 130, errorMessage: 'cancelled (SIGINT)' },
    })
    expect(mocks.leaveSession).toHaveBeenCalledWith('s1')
    // Left before the record drains, so the device stops being driven; disconnected only after it.
    const finishAt = relay.fetchMock.mock.invocationCallOrder.at(-1)!
    expect(mocks.leaveSession.mock.invocationCallOrder[0]!).toBeLessThan(finishAt)
    expect(mocks.disconnect.mock.invocationCallOrder[0]!).toBeGreaterThan(finishAt)
    // The run never reaches its `finally`, so its handlers are still installed; remove only those.
    for (const sig of ['SIGINT', 'SIGTERM'] as const) {
      for (const l of process.listeners(sig)) if (!before[sig].includes(l)) process.off(sig, l)
    }
  })
=======
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  process.exitCode = undefined
>>>>>>> Stashed changes
})

describe('tapflow flow run with Maestro', () => {
  it('runs each Maestro flow on the matching local relay device and keeps the relay session until the process exits', async () => {
    mocks.listDevices.mockResolvedValue([
      { agentKey: 'remote-machine', devices: [{ ...localSession().devices[0], id: 'remote-id', sessionId: 'remote-session' }] },
      localSession(),
    ])
    let releaseTest!: (result: ReturnType<typeof processResult>) => void
    let started!: () => void
    const testStarted = new Promise<void>((resolve) => { started = resolve })
    mocks.runMaestro.mockImplementation(async (args) => {
      if (args.includes('--version')) return processResult(0)
      started()
      return new Promise((resolve) => { releaseTest = resolve })
    })

    const running = cmdFlowRun([flowFile], { record: false })
    await testStarted
    expect(mocks.leaveSession).not.toHaveBeenCalled()
    releaseTest(processResult(0))
    await running

    const runCall = mocks.runMaestro.mock.calls.find(([args]) => args.includes('test'))
    expect(runCall?.[0]).toContain('--device=simulator-001')
    expect(runCall?.[0]).toContain('--platform=ios')
    expect(runCall?.[0]).toContain(path.resolve(flowFile))
    expect(mocks.joinSession).toHaveBeenCalledWith('local-session')
    expect(mocks.bootDevice).toHaveBeenCalledWith('local-session', 'simulator-001', { acceptH264: false })
    expect(mocks.leaveSession).toHaveBeenCalledWith('local-session')
    expect(process.exitCode).toBe(0)
  })

  it('refuses a relay device that is not on the CLI host', async () => {
    mocks.listDevices.mockResolvedValue([
      { agentKey: 'other-machine', devices: [{ ...localSession().devices[0], id: 'remote-id', sessionId: 'remote-session' }] },
    ])
    await cmdFlowRun([flowFile], { device: 'remote-id', record: false })
    const testCalls = mocks.runMaestro.mock.calls.filter(([args]) => args.includes('test'))
    expect(testCalls).toHaveLength(0)
    expect(mocks.bootDevice).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(2)
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('no tapflow agent for this machine'))
  })

  it('classifies a Maestro JUnit failure as a product failure', async () => {
    mocks.runMaestro.mockImplementation(async (args) => {
      if (args.includes('--version')) return processResult(0)
      const output = args.find((arg) => arg.startsWith('--output='))
      if (output) fs.writeFileSync(output.slice('--output='.length), '<testsuite><testcase><failure/></testcase></testsuite>')
      return processResult(1)
    })
<<<<<<< Updated upstream
    await cmdFlowRun([flowFile('other.yaml', { appId: 'com.a' }), flowFile('mine.yaml')], { token: 'tflw_pat_x', build: 7 })
    expect(relay.calls.map((c) => c.url.replace(/^.*\/api\/v1/, ''))).toEqual(['/builds/7', '/runs', '/runs/run-1/flows/0', '/runs/run-1/device', '/runs/run-1/flows/1/start', '/runs/run-1/flows/1', '/runs/run-1/finish'])
    expect(errLines().filter((l) => l.startsWith('skipped flows not recorded'))).toHaveLength(1)
    expect(logLines().some((l) => l.startsWith('recorded as run run-1') && !l.includes('incomplete'))).toBe(true)
  })

  describe('the run reset (S4)', () => {
    const bootOpts = () => (mocks.bootDevice.mock.calls[0] as unknown[])[2] as Record<string, unknown>
    const REPORT = { done: ['app-uninstall', 'keychain'], failed: ['location'] }

    it('uninstalls the build it is about to install, and clears the apps it only runs', async () => {
      relayWith()
      await cmdFlowRun([flowFile('mine.yaml', { appId: 'com.b' }), flowFile('helper.yaml')], { token: 'tflw_pat_x', build: 7 })
      expect(bootOpts()['runReset']).toEqual({ uninstall: ['com.b'], clear: [] })
    })

    it('clears rather than uninstalls a build it will not install', async () => {
      relayWith()
      await cmdFlowRun([flowFile('mine.yaml', { appId: 'com.b' })], { token: 'tflw_pat_x', build: 7, install: false })
      expect(bootOpts()['runReset']).toEqual({ uninstall: [], clear: ['com.b'] })
    })

    // Without builds:write the build has no bundle id here; its flows' appId is all there is to clear.
    it('clears the flows\' apps when the relay will not say what the build is', async () => {
      relayWith(() => Response.json({}, { status: 403 }))
      await cmdFlowRun([flowFile('mine.yaml', { appId: 'com.b' })], { token: 'tflw_pat_x', build: 7 })
      expect(bootOpts()['runReset']).toEqual({ uninstall: [], clear: ['com.b'] })
    })

    it('names an appId the relay would drop the whole reset for, and resets the rest', async () => {
      relayWith()
      await cmdFlowRun([flowFile('mine.yaml', { appId: 'com.b' }), flowFile('odd.yaml', { appId: 'x;reboot' })], { token: 'tflw_pat_x' })
      expect(bootOpts()['runReset']).toEqual({ uninstall: [], clear: ['com.b'] })
      expect(errLines()).toContain('not reset, not an app id: "x;reboot"')
    })

    it('asks for no reset with --no-reset, and records that it did not', async () => {
      const relay = relayWith()
      await cmdFlowRun([flowFile('mine.yaml', { appId: 'com.b' })], { token: 'tflw_pat_x', build: 7, reset: false })
      expect(bootOpts()).not.toHaveProperty('runReset')
      expect(relay.calls.find((c) => c.url.endsWith('/api/v1/runs'))!.body).toMatchObject({ resetRequested: false })
      expect(errLines().some((l) => l.startsWith('device not reset'))).toBe(false)
    })

    it('records the request and what the boot answered, and says what was reset', async () => {
      const relay = relayWith()
      mocks.bootDevice.mockResolvedValueOnce({ cold: false, runReset: REPORT })
      await cmdFlowRun([flowFile('mine.yaml', { appId: 'com.b' })], { token: 'tflw_pat_x', build: 7 })
      expect(relay.calls.find((c) => c.url.endsWith('/api/v1/runs'))!.body).toMatchObject({ resetRequested: true })
      expect(relay.calls.find((c) => c.url.endsWith('/run-1/device'))!.body).toEqual({ sessionId: 's1', deviceId: 'dev1', deviceName: 'dev', cold: false, runReset: REPORT })
      expect(logLines()).toContain('reset on dev: app-uninstall, keychain')
      expect(errLines().some((l) => l.startsWith('reset failed: location'))).toBe(true)
      // Before the install: a run that fails to install still has its device recorded.
      const deviceAt = relay.calls.findIndex((c) => c.url.endsWith('/run-1/device'))
      expect(deviceAt).toBeGreaterThan(-1)
      expect(mocks.installApp.mock.invocationCallOrder[0]!).toBeGreaterThan(mocks.bootDevice.mock.invocationCallOrder[0]!)
    })

    it('warns when nothing says the device was reset, and runs anyway', async () => {
      relayWith()
      await cmdFlowRun([flowFile('mine.yaml', { appId: 'com.b' })], { token: 'tflw_pat_x', build: 7 })
      expect(errLines().some((l) => l.startsWith('device not reset: the agent or the relay predates run resets'))).toBe(true)
      expect(mocks.runFlow).toHaveBeenCalledTimes(1)
      expect(process.exitCode).toBe(0)
    })
  })
})

describe('cmdFlowRun keeps each flow\'s video beside the record (A4)', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    vi.clearAllMocks()
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapflow-flow-video-'))
    file = path.join(dir, 'login.yaml')
    fs.writeFileSync(file, 'steps: []\n')
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    process.exitCode = undefined
    vi.stubEnv('TAPFLOW_TOKEN', '')
    for (const name of ['CI', 'JENKINS_URL', 'TF_BUILD', 'GITHUB_ACTIONS']) vi.stubEnv(name, '')
    mocks.listDevices.mockResolvedValue([
      { devices: [{ sessionId: 's1', name: 'dev', status: 'booted', busy: false, id: 'dev1', platform: 'ios' }] },
    ])
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    process.exitCode = undefined
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const videoCalls = (calls: { url: string; body: unknown }[]) =>
    calls.filter((c) => c.url.includes('/video')).map((c) => c.url.replace('http://localhost:4000/api/v1/runs/run-1/flows/', ''))

  it('asks for H.264 and reads the stream only when the run is recorded', async () => {
    fakeRelay()
    mocks.runFlow.mockResolvedValue(resultOf('passed'))
    await cmdFlowRun([file], { token: 'tflw_pat_x' })
    expect(mocks.bootDevice).toHaveBeenLastCalledWith('s1', 'dev1', expect.objectContaining({ acceptH264: true }))
    expect(mocks.setStreamListener.mock.calls.map(([l]) => l === null)).toEqual([false, true])
    // Before the join: a join with no listener asks the relay for no stream, and the video would be empty.
    expect(mocks.setStreamListener.mock.invocationCallOrder[0]!).toBeLessThan(mocks.joinSession.mock.invocationCallOrder[0]!)

    vi.clearAllMocks()
    await cmdFlowRun([file], { token: 'tflw_pat_x', record: false })
    expect(mocks.bootDevice).toHaveBeenLastCalledWith('s1', 'dev1', expect.objectContaining({ acceptH264: false }))
    expect(mocks.setStreamListener.mock.calls.filter(([l]) => l !== null)).toEqual([])
  })

  it('sends each flow\'s frames as its video, with the step marks, and ends it', async () => {
    const relay = fakeRelay()
    mocks.runFlow.mockImplementation(async (_flow: unknown, driver: { args: unknown[] }, opts: { onStep?: (m: unknown) => void }) => {
      const tap = streamListener()
      tap.frame(IDR)
      opts.onStep?.({ index: 0, name: 'tap', phase: 'start' })
      ;(driver.args[3] as (t: unknown) => void)({ kind: 'tap', point: [0.1, 0.2] })
      tap.frame(PFRAME)
      return { ...resultOf('failed', 'product'), failureScreenshot: Buffer.from('png') }
    })
    await cmdFlowRun([file, file], { token: 'tflw_pat_x' })

    // The second flow's video starts with the frames since the first one's last keyframe, so its own keyframe
    // opens a second chunk.
    expect(videoCalls(relay.calls)).toEqual([
      '0/video/open', '0/video/chunks/0', '0/video/end',
      '1/video/open', '1/video/chunks/0', '1/video/chunks/1', '1/video/end',
    ])
    const open = relay.calls.find((c) => c.url.endsWith('/0/video/open'))!.body as Record<string, unknown>
    expect(open).toMatchObject({ formatVersion: 1, codec: 'h264', platform: 'ios' })
    const chunk = relay.calls.find((c) => c.url.endsWith('/0/video/chunks/0'))!.body as Uint8Array
    expect(Buffer.from(chunk).includes(Buffer.from('"type":"step"'))).toBe(true)
    // Each touch the driver sends is in the video too, for the player to draw. Mutation: build the driver without it.
    expect(Buffer.from(chunk).includes(Buffer.from('"type":"touch","kind":"tap","point":[0.1,0.2]'))).toBe(true)
    expect(relay.calls.find((c) => c.url.endsWith('/0/video/end'))!.body).toEqual({ lastSeq: 0, reason: 'done' })
    // The record is unchanged by its video.
    expect(relay.calls.filter((c) => !c.url.includes('/video')).map((c) => c.url.replace('http://localhost:4000', ''))).toEqual([
      '/api/v1/runs', '/api/v1/runs/run-1/device',
      '/api/v1/runs/run-1/flows/0/start', '/api/v1/runs/run-1/flows/0', '/api/v1/runs/run-1/flows/0/screenshot',
      '/api/v1/runs/run-1/flows/1/start', '/api/v1/runs/run-1/flows/1', '/api/v1/runs/run-1/flows/1/screenshot',
      '/api/v1/runs/run-1/finish',
    ])
=======
    await cmdFlowRun([flowFile], { record: false })
>>>>>>> Stashed changes
    expect(process.exitCode).toBe(1)
  })

  it('does not treat a nonzero process without a valid JUnit report as a passing flow', async () => {
    mocks.runMaestro.mockImplementation(async (args) => args.includes('--version') ? processResult(0) : processResult(1))
    await cmdFlowRun([flowFile], { record: false })
    expect(process.exitCode).toBe(2)
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('could not complete the test run'))
  })

  it('validates the timeout before connecting to the relay', async () => {
    await cmdFlowRun([flowFile], { timeout: 0, record: false })
    expect(mocks.runMaestro).not.toHaveBeenCalled()
    expect(mocks.listDevices).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(2)
  })
})
