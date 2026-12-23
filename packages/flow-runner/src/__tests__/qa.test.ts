import { describe, it, expect, vi } from 'vitest'
import type { UIElement } from '@tapflowio/agent-core'
import {
  applyColorFilterRgb,
  auditAccessibility,
  buildMissionBrief,
  classifyIssueKind,
  colorFilterSvgMatrix,
  compareRuns,
  crawlApp,
  detectAndroidProblems,
  detectScreenCrashDialog,
  diffScreenMaps,
  exportScreenPathFlow,
  getPersonaPreset,
  hashUITreeState,
  isDangerousControl,
  listPersonaPresets,
  renderComparison,
  renderMapDiff,
  renderTriageSummary,
  resolveColorFilter,
  SessionProgressTracker,
  triageRun,
  valueForField,
  type PersonaRunReport,
} from '../qa/index.js'
import type { FlowDriver } from '../engine.js'

const el = (overrides: Partial<UIElement>): UIElement => ({
  role: 'button',
  frame: { x: 0.2, y: 0.2, width: 0.2, height: 0.08 },
  enabled: true,
  ...overrides,
})

describe('QA Toolkit — colorFilter', () => {
  it('resolves valid filters and rejects unknown ones', () => {
    expect(resolveColorFilter('DEUTERANOPIA')).toBe('deuteranopia')
    expect(resolveColorFilter('none')).toBeNull()
    expect(resolveColorFilter('')).toBeNull()
    expect(() => resolveColorFilter('invalid')).toThrow(/Unknown colorFilter/)
  })

  it('transforms RGB values and produces a 20-number SVG feColorMatrix', () => {
    const [r, g, b] = applyColorFilterRgb(255, 0, 0, 'protanopia')
    expect(r).toBeLessThan(100)
    expect(g).toBeLessThan(100)
    expect(b).toBe(0)
    const values = colorFilterSvgMatrix('deuteranopia').split(' ')
    expect(values).toHaveLength(20)
  })
})

describe('QA Toolkit — personas & briefs', () => {
  it('provides 20 mobile personas split across Android and iOS', () => {
    expect(listPersonaPresets()).toHaveLength(20)
    expect(listPersonaPresets('android')).toHaveLength(10)
    expect(listPersonaPresets('ios')).toHaveLength(10)
    expect(getPersonaPreset('sven')?.environment.reduceMotion).toBe(true)
    expect(getPersonaPreset('felipe')?.environment.colorFilter).toBe('deuteranopia')
  })

  it('builds tailored mission briefs for tapflow MCP tools', () => {
    const sven = getPersonaPreset('sven')!
    const brief = buildMissionBrief('explore', { persona: sven, appId: 'com.example.app' })
    expect(brief).toContain('Persona: sven (ios)')
    expect(brief).toContain('audit_accessibility')
    expect(brief).toContain('capture_flow')

    const repro = buildMissionBrief('reproduce', { bugReport: 'App crashes on checkout' })
    expect(repro).toContain('App crashes on checkout')
  })
})

describe('QA Toolkit — deterministic accessibility audit', () => {
  it('flags unnamed interactive controls and undersized touch targets while skipping clipped or oversized elements', () => {
    const elements: UIElement[] = [
      // Unnamed small button (0.05 * 400 = 20dp x 0.04 * 800 = 32dp)
      el({ role: 'button', label: '', frame: { x: 0.3, y: 0.3, width: 0.05, height: 0.04 } }),
      // Named valid button (0.3 * 400 = 120dp x 0.08 * 800 = 64dp)
      el({ role: 'button', label: 'Submit', frame: { x: 0.2, y: 0.5, width: 0.3, height: 0.08 } }),
      // Clipped at top screen edge -> should NOT be flagged as small touch target
      el({ role: 'button', label: 'TopEdge', frame: { x: 0.2, y: 0.0, width: 0.2, height: 0.02 } }),
      // Oversized container (> 40% area) with no label -> should NOT be flagged as unnamed
      el({ role: 'cell', label: '', frame: { x: 0.05, y: 0.1, width: 0.9, height: 0.6 } }),
    ]

    const report = auditAccessibility(elements, { platform: 'android', width: 400, height: 800 })
    expect(report.unnamedControls).toHaveLength(1)
    expect(report.smallTouchTargets).toHaveLength(1)
    expect(report.smallTouchTargets[0]?.widthLogical).toBe(20)
    expect(report.summary).toContain('1 control with no name')
    expect(report.summary).toContain('1 touch target under 48 dp')
  })
})

describe('QA Toolkit — guardrails (loop & crash/ANR detection)', () => {
  it('warns LOOP halfway and STOP at the repeated-state limit', () => {
    const tracker = new SessionProgressTracker(4)
    const screen = [el({ label: 'Stuck Screen' })]
    expect(hashUITreeState(screen)).toBeTruthy()
    expect(tracker.record('s1', screen).warning).toBeNull() // 1st sight (new)
    expect(tracker.record('s1', screen).warning).toBeNull() // 1 repeated
    expect(tracker.record('s1', screen).warning).toBe('LOOP') // 2 repeated (halfway of 4)
    expect(tracker.record('s1', screen).warning).toBeNull() // 3 repeated
    expect(tracker.record('s1', screen).warning).toBe('STOP') // 4 repeated
  })

  it('detects Android crashes/ANRs and on-screen crash dialogs', () => {
    const log = [
      'E AndroidRuntime: Process: com.demo.app, PID: 4210',
      'E ActivityManager: ANR in com.demo.app',
      'E AndroidRuntime: Process: com.other.app, PID: 9999',
    ].join('\n')
    const problems = detectAndroidProblems(log, 'com.demo.app')
    expect(problems).toHaveLength(2)
    expect(problems.map((p) => p.kind).sort()).toEqual(['crash', 'not_responding'])

    expect(detectScreenCrashDialog([el({ role: 'text', label: 'Demo keeps stopping' })])).toBe('Demo keeps stopping')
  })
})

describe('QA Toolkit — zero-LLM triage & run comparison', () => {
  const runA: PersonaRunReport[] = [
    {
      persona: 'anna',
      score: 6,
      actions: 20,
      goalReached: 'partial',
      issues: [
        { title: 'Submit button text is truncated on large font', severity: 'major', screens: ['02'] },
        { title: 'App crashes when opening profile', severity: 'blocker', screens: ['04'] },
      ],
      progress: [
        { nn: '02', state: 'st1', texts: ['Submit'] },
        { nn: '04', state: 'st2', problems: [{ kind: 'crash', id: 'crash-1' }] },
      ],
    },
    {
      persona: 'sven',
      score: 5,
      actions: 24,
      goalReached: 'no',
      issues: [
        { title: 'Submit button text is clipped on large font', severity: 'major', screens: ['03'] },
      ],
    },
  ]

  const runB: PersonaRunReport[] = [
    {
      persona: 'anna',
      score: 8,
      actions: 16,
      goalReached: 'yes',
      issues: [
        { title: 'Submit button text is truncated on large font', severity: 'major', screens: ['02'] },
      ],
    },
    {
      persona: 'sven',
      score: 8,
      actions: 18,
      goalReached: 'yes',
      issues: [
        { title: 'Dark mode contrast too faint on footer', severity: 'minor', screens: ['05'] },
      ],
    },
  ]

  it('merges word-family duplicates across personas and grades crash evidence', () => {
    expect(classifyIssueKind('Submit button text is clipped')).toBe('layout and text size')
    const summary = triageRun(runA)
    expect(summary.totalRawIssues).toBe(3)
    expect(summary.distinctGroups).toBe(2)
    const crashGroup = summary.groups.find((g) => g.severity === 'blocker')
    expect(crashGroup?.evidence).toBe('crash')
    const md = renderTriageSummary(summary)
    expect(md).toContain('# QA Triage Summary')
  })

  it('compares two builds side by side', () => {
    const cmp = compareRuns(runA, runB, ['v1.0', 'v1.1'])
    expect(cmp.overviewA.averageScore).toBe(5.5)
    expect(cmp.overviewB.averageScore).toBe(8)
    expect(cmp.onlyInA.map((i) => i.title)).toContain('App crashes when opening profile')
    expect(cmp.onlyInB.map((i) => i.title)).toContain('Dark mode contrast too faint on footer')
    expect(renderComparison(cmp)).toContain('# v1.0 vs v1.1')
  })
})

describe('QA Toolkit — zero-LLM crawler & map diff', () => {
  it('picks safe field values and skips destructive buttons', () => {
    expect(valueForField(el({ role: 'input', label: 'Email address' }))).toBe('map@example.com')
    expect(valueForField(el({ role: 'input', label: 'Search items' }))).toBeNull()
    expect(isDangerousControl('Delete Account')).toBe(true)
    expect(isDangerousControl('Continue')).toBe(false)
  })

  it('crawls a multi-screen fake driver, exports YAML flow, and diffs two maps', async () => {
    let screen: 'home' | 'settings' = 'home'
    const homeTree: UIElement[] = [
      el({ role: 'text', label: 'Home' }),
      el({ role: 'button', label: 'Settings', identifier: 'btn_settings', frame: { x: 0.1, y: 0.5, width: 0.3, height: 0.08 } }),
      el({ role: 'button', label: 'Delete All', identifier: 'btn_delete', frame: { x: 0.5, y: 0.5, width: 0.3, height: 0.08 } }),
    ]
    const settingsTree: UIElement[] = [
      el({ role: 'text', label: 'Settings' }),
      el({ role: 'switch', label: 'Dark Mode', identifier: 'sw_dark', frame: { x: 0.1, y: 0.3, width: 0.3, height: 0.08 } }),
    ]

    const driver: FlowDriver = {
      queryUITree: vi.fn(async () => (screen === 'home' ? homeTree : settingsTree)),
      tap: vi.fn(async (x, y) => {
        if (screen === 'home' && x < 0.45 && y > 0.45) screen = 'settings'
      }),
      swipe: vi.fn(async () => {}),
      inputText: vi.fn(async () => {}),
      pressButton: vi.fn(async () => {
        screen = 'home'
      }),
    }

    const map1 = await crawlApp(driver, { appId: 'com.demo.app', platform: 'android', settleMs: 0, maxTaps: 20 })
    expect(map1.screens).toHaveLength(2)
    expect(map1.edges).toHaveLength(1)
    expect(map1.edges[0]?.label).toBe('Settings')

    const settingsScreen = map1.screens.find((s) => s.title === 'Settings')!
    const yaml = exportScreenPathFlow(map1, settingsScreen.id, { kind: 'visible', selector: 'Dark Mode' })
    expect(yaml).toContain('appId: com.demo.app')
    expect(yaml).toContain('assertVisible: Dark Mode')

    // Diff against a modified map with an extra control and an extra screen
    const map2 = structuredClone(map1)
    map2.screens[1]!.controls.push('Notifications')
    map2.screens.push({
      id: 'scr-new-3',
      title: 'Profile',
      signature: ['id:profile_name', 'label:Edit Profile'],
      controls: ['Edit Profile'],
      fieldCount: 0,
      taps: [],
      visitors: ['robot'],
      depth: 1,
      pathSteps: [],
    })
    const diff = diffScreenMaps(map1, map2)
    expect(diff.newScreens).toHaveLength(1)
    expect(diff.changedScreens).toHaveLength(1)
    expect(diff.changedScreens[0]?.addedControls).toEqual(['Notifications'])
    expect(renderMapDiff(diff)).toContain('Profile')
  })
})
