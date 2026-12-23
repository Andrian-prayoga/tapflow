import { readFileSync, writeFileSync } from 'fs'
import {
  buildMissionBrief,
  compareRuns,
  diffScreenMaps,
  getPersonaPreset,
  isMissionBriefKind,
  listPersonaPresets,
  renderComparison,
  renderMapDiff,
  renderTriageSummary,
  triageRun,
  type PersonaRunReport,
  type ScreenMap,
} from '@tapflowio/flow-runner'

export function cmdQaPersonas(opts: { platform?: string; json?: boolean }): void {
  const platform = opts.platform === 'ios' || opts.platform === 'android' ? opts.platform : undefined
  const personas = listPersonaPresets(platform)
  if (opts.json) {
    console.log(JSON.stringify(personas, null, 2))
    return
  }
  for (const p of personas) {
    const envBits = [
      p.environment.locale,
      p.environment.theme,
      p.environment.fontScale ? `font ${p.environment.fontScale}x` : p.environment.textSize,
      p.environment.colorFilter ? `filter:${p.environment.colorFilter}` : null,
      p.environment.networkProfile ? `net:${p.environment.networkProfile}` : null,
    ].filter(Boolean)
    console.log(`${p.id.padEnd(8)} [${p.platform.padEnd(7)}] ${envBits.join(' · ')} — ${p.profile}`)
  }
}

export function cmdQaBrief(opts: {
  kind?: string
  persona?: string
  appId?: string
  bug?: string
}): void {
  const kind = opts.kind && isMissionBriefKind(opts.kind) ? opts.kind : 'explore'
  const persona = opts.persona ? getPersonaPreset(opts.persona) : undefined
  if (opts.persona && !persona) {
    console.error(`Unknown persona: ${opts.persona}`)
    process.exit(1)
  }
  console.log(buildMissionBrief(kind, { persona, appId: opts.appId, bugReport: opts.bug }))
}

export function cmdQaTriage(inputPath: string, opts: { out?: string; json?: boolean }): void {
  const raw = JSON.parse(readFileSync(inputPath, 'utf-8')) as PersonaRunReport[]
  const summary = triageRun(raw)
  const output = opts.json ? JSON.stringify(summary, null, 2) : renderTriageSummary(summary)
  if (opts.out) {
    writeFileSync(opts.out, output, 'utf-8')
    console.log(`Wrote triage report to ${opts.out}`)
  } else {
    console.log(output)
  }
}

export function cmdQaCompare(
  runAPath: string,
  runBPath: string,
  opts: { nameA?: string; nameB?: string; out?: string; json?: boolean },
): void {
  const runA = JSON.parse(readFileSync(runAPath, 'utf-8')) as PersonaRunReport[]
  const runB = JSON.parse(readFileSync(runBPath, 'utf-8')) as PersonaRunReport[]
  const cmp = compareRuns(runA, runB, [opts.nameA ?? 'Build A', opts.nameB ?? 'Build B'])
  const output = opts.json ? JSON.stringify(cmp, null, 2) : renderComparison(cmp)
  if (opts.out) {
    writeFileSync(opts.out, output, 'utf-8')
    console.log(`Wrote comparison report to ${opts.out}`)
  } else {
    console.log(output)
  }
}

export function cmdQaMapDiff(
  baselinePath: string,
  currentPath: string,
  opts: { out?: string; json?: boolean },
): void {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf-8')) as ScreenMap
  const current = JSON.parse(readFileSync(currentPath, 'utf-8')) as ScreenMap
  const diff = diffScreenMaps(baseline, current)
  const output = opts.json ? JSON.stringify(diff, null, 2) : renderMapDiff(diff)
  if (opts.out) {
    writeFileSync(opts.out, output, 'utf-8')
    console.log(`Wrote screen map diff to ${opts.out}`)
  } else {
    console.log(output)
  }
}
