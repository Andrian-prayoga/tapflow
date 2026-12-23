/**
 * Side-by-side comparison of two persona QA runs on two versions/builds of an app,
 * ported from mobile-agent-testers `scripts/compare.py`.
 *
 * Zero LLM calls; browser-safe TypeScript.
 */
import { normalizeSeverity, type IssueSeverity, type PersonaRunReport } from './triage.js'

export interface VersionOverview {
  personasCount: number
  goals: { yes: number; partial: number; no: number }
  medianActions: number | null
  averageScore: number | null
  severities: Record<IssueSeverity, number>
}

export interface ExclusiveIssue {
  title: string
  severity: IssueSeverity
  personas: string[]
}

export interface PersonaDiffRow {
  persona: string
  scoreA: number | null
  scoreB: number | null
  goalA: string
  goalB: string
  issuesA: number
  issuesB: number
}

export interface RunComparison {
  nameA: string
  nameB: string
  sharedPersonas: string[]
  onlyInOne: string[]
  overviewA: VersionOverview
  overviewB: VersionOverview
  rows: PersonaDiffRow[]
  onlyInA: ExclusiveIssue[]
  onlyInB: ExclusiveIssue[]
}

const SEVERITY_ORDER: Readonly<Record<IssueSeverity, number>> = {
  blocker: 0,
  major: 1,
  minor: 2,
  cosmetic: 3,
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

function computeOverview(reports: readonly PersonaRunReport[]): VersionOverview {
  const goals = { yes: 0, partial: 0, no: 0 }
  const actions: number[] = []
  const scores: number[] = []
  const severities: Record<IssueSeverity, number> = { blocker: 0, major: 0, minor: 0, cosmetic: 0 }

  for (const r of reports) {
    if (r.goalReached === 'yes') goals.yes++
    else if (r.goalReached === 'partial') goals.partial++
    else if (r.goalReached === 'no') goals.no++

    if (typeof r.actions === 'number' && Number.isFinite(r.actions)) actions.push(r.actions)
    if (typeof r.score === 'number' && Number.isFinite(r.score)) scores.push(r.score)

    for (const issue of r.issues) {
      severities[normalizeSeverity(issue.severity)]++
    }
  }

  return {
    personasCount: reports.length,
    goals,
    medianActions: median(actions),
    averageScore: scores.length > 0 ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)) : null,
    severities,
  }
}

function exclusiveIssues(
  primary: readonly PersonaRunReport[],
  other: readonly PersonaRunReport[],
): ExclusiveIssue[] {
  const seenInOther = new Set<string>()
  for (const r of other) {
    for (const issue of r.issues) {
      seenInOther.add(issue.title.trim().toLowerCase())
    }
  }

  const found = new Map<string, { title: string; severity: IssueSeverity; personas: Set<string> }>()
  for (const r of primary) {
    for (const issue of r.issues) {
      const key = issue.title.trim().toLowerCase()
      if (!key || seenInOther.has(key)) continue
      const sev = normalizeSeverity(issue.severity)
      const existing = found.get(key)
      if (existing) {
        existing.personas.add(r.persona)
        if (SEVERITY_ORDER[sev] < SEVERITY_ORDER[existing.severity]) {
          existing.severity = sev
        }
      } else {
        found.set(key, { title: issue.title.trim(), severity: sev, personas: new Set([r.persona]) })
      }
    }
  }

  return Array.from(found.values())
    .map((entry) => ({
      title: entry.title,
      severity: entry.severity,
      personas: Array.from(entry.personas).sort(),
    }))
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        b.personas.length - a.personas.length ||
        a.title.localeCompare(b.title),
    )
}

export function compareRuns(
  runA: readonly PersonaRunReport[],
  runB: readonly PersonaRunReport[],
  names: readonly [string, string] = ['Build A', 'Build B'],
): RunComparison {
  const mapA = new Map(runA.map((r) => [r.persona, r]))
  const mapB = new Map(runB.map((r) => [r.persona, r]))
  const sharedPersonas = Array.from(mapA.keys())
    .filter((p) => mapB.has(p))
    .sort()
  const onlyInOne = [
    ...Array.from(mapA.keys()).filter((p) => !mapB.has(p)),
    ...Array.from(mapB.keys()).filter((p) => !mapA.has(p)),
  ].sort()

  const rows: PersonaDiffRow[] = sharedPersonas.map((persona) => {
    const a = mapA.get(persona)!
    const b = mapB.get(persona)!
    return {
      persona,
      scoreA: a.score ?? null,
      scoreB: b.score ?? null,
      goalA: a.goalReached ?? '',
      goalB: b.goalReached ?? '',
      issuesA: a.issues.length,
      issuesB: b.issues.length,
    }
  })

  return {
    nameA: names[0],
    nameB: names[1],
    sharedPersonas,
    onlyInOne,
    overviewA: computeOverview(runA),
    overviewB: computeOverview(runB),
    rows,
    onlyInA: exclusiveIssues(runA, runB),
    onlyInB: exclusiveIssues(runB, runA),
  }
}

export function renderComparison(cmp: RunComparison): string {
  const fmt = (v: number | null, suffix = '') => (v === null ? '—' : `${v}${suffix}`)
  const fmtSev = (s: Record<IssueSeverity, number>) =>
    `${s.blocker} / ${s.major} / ${s.minor} / ${s.cosmetic}`
  const fmtGoals = (g: { yes: number; partial: number; no: number }) =>
    `${g.yes} / ${g.partial} / ${g.no}`

  const lines: string[] = [
    `# ${cmp.nameA} vs ${cmp.nameB}`,
    '',
    `${cmp.sharedPersonas.length} personas ran on both builds.`,
    '',
    `| Metric | ${cmp.nameA} | ${cmp.nameB} |`,
    '|---|---|---|',
    `| Personas | ${cmp.overviewA.personasCount} | ${cmp.overviewB.personasCount} |`,
    `| Goals (yes / partial / no) | ${fmtGoals(cmp.overviewA.goals)} | ${fmtGoals(cmp.overviewB.goals)} |`,
    `| Median actions | ${fmt(cmp.overviewA.medianActions)} | ${fmt(cmp.overviewB.medianActions)} |`,
    `| Average score | ${fmt(cmp.overviewA.averageScore, '/10')} | ${fmt(cmp.overviewB.averageScore, '/10')} |`,
    `| Issues (blocker/major/minor/cosmetic) | ${fmtSev(cmp.overviewA.severities)} | ${fmtSev(cmp.overviewB.severities)} |`,
    '',
    `## Only in ${cmp.nameB} (${cmp.onlyInB.length} — potential regressions)`,
    ...(cmp.onlyInB.length === 0
      ? ['_None_']
      : cmp.onlyInB.map((i) => `- **[${i.severity}]** ${i.title} (${i.personas.join(', ')})`)),
    '',
    `## Only in ${cmp.nameA} (${cmp.onlyInA.length} — potentially fixed)`,
    ...(cmp.onlyInA.length === 0
      ? ['_None_']
      : cmp.onlyInA.map((i) => `- **[${i.severity}]** ${i.title} (${i.personas.join(', ')})`)),
  ]

  return lines.join('\n')
}
