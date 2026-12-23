/**
 * Zero-LLM bug report triage, deduplication, classification, and objective evidence ranking,
 * ported from mobile-agent-testers `scripts/triage.py`.
 *
 * Pure, browser-safe TypeScript (no Node builtins, no LLM calls).
 */

export type IssueSeverity = 'blocker' | 'major' | 'minor' | 'cosmetic'

export type EvidenceStrength = 'crash' | 'stuck' | 'measured' | 'text found' | 'screenshot' | 'none'

export type IssueKind =
  | 'likely test artefact'
  | 'crash'
  | 'accessibility'
  | 'right to left'
  | 'system bars'
  | 'layout and text size'
  | 'tablet'
  | 'translation'
  | 'feedback and errors'
  | 'copy'
  | 'visual polish'
  | 'other'

export interface RawPersonaIssue {
  title: string
  severity: string
  screen?: string
  screens?: string[]
}

export interface ScreenProgressNote {
  nn: string
  state?: string | null
  texts?: string[]
  accessibility?: string | null
  problems?: Array<{ kind: 'crash' | 'not_responding'; id: string }>
}

export interface PersonaRunReport {
  persona: string
  platform?: 'ios' | 'android'
  device?: string
  score?: number | null
  actions?: number | null
  goalReached?: 'yes' | 'partial' | 'no' | ''
  issues: RawPersonaIssue[]
  improvements?: Array<{ title: string; area: string }>
  /** Optional objective screen progress log for evidence grading. */
  progress?: ScreenProgressNote[]
  /** Optional set of screenshot numbers that actually exist on disk. */
  availableScreenshots?: string[]
  /** Optional set of screenshot numbers verified by deterministic replay. */
  replayedScreenshots?: string[]
}

export interface TriagedIssueReport {
  persona: string
  title: string
  severity: IssueSeverity
  kind: IssueKind
  screen: string
  screens: string[]
  evidence: EvidenceStrength
  replayed: boolean
}

export interface TriagedGroup {
  id: number
  title: string
  severity: IssueSeverity
  kind: IssueKind
  evidence: EvidenceStrength
  replayed: boolean
  personas: string[]
  reports: TriagedIssueReport[]
  maybeRelatedGroupIds: number[]
}

export interface TriageSummary {
  totalRawIssues: number
  distinctGroups: number
  bySeverity: Record<IssueSeverity, number>
  byKind: Record<string, number>
  byEvidence: Record<EvidenceStrength, number>
  groups: TriagedGroup[]
}

const MERGE_THRESHOLD = 0.35
const MAYBE_THRESHOLD = 0.2
const STUCK_STREAK = 3
const MAX_QUADRATIC_REPORTS = 1500

const SEVERITY_ORDER: Readonly<Record<IssueSeverity, number>> = {
  blocker: 0,
  major: 1,
  minor: 2,
  cosmetic: 3,
}

const EVIDENCE_ORDER: Readonly<Record<EvidenceStrength, number>> = {
  crash: 0,
  stuck: 1,
  measured: 2,
  'text found': 3,
  screenshot: 4,
  none: 5,
}

const STOP_WORDS = new Set(
  (
    'a an the of to in on at by for from with and or is are was be not no only its it this that than when after before ' +
    'while until still very too as so if into over all any each per also but has have had does do did can may just show ' +
    'shows shown showing screen app user users'
  ).split(' '),
)

const FAMILIES: Readonly<Record<string, readonly string[]>> = {
  cut: 'cut clip truncat crop ellipsis overflow wrap broken break split'.split(' '),
  noname: 'label name unlabel unnam nameless accessib accessibility'.split(' '),
  target: 'target tap touch dp pt small'.split(' '),
  placeholder: 'placeholder skeleton'.split(' '),
  empty: 'empty blank nothing'.split(' '),
  untranslated: 'untranslat english localis localiz translat mistranslat latin'.split(' '),
  unexplained: 'unexplain explanation explain reason vague bare jargon unclear confus'.split(' '),
  contrast: 'contrast pale faint invisible nearly almost'.split(' '),
  cover: 'cover overlap hidden hide behind under'.split(' '),
  disabled: 'disabl greyed grayed'.split(' '),
  tablet: 'tablet ipad'.split(' '),
  navbar: 'nav navigation gesture'.split(' '),
}

const KIND_PATTERNS: ReadonlyArray<readonly [IssueKind, RegExp]> = [
  ['likely test artefact', /\b(emulator|simulator|test artefact|test artifact|tool artefact)\b/i],
  ['crash', /\b(crash\w*|force.?clos\w*|stops? working|not responding|freez\w*|frozen)\b/i],
  ['accessibility', /accessib|\b(unnamed|nameless|unlabell?ed|talkback|voiceover|touch targets?|\d+ ?(dp|pt))\b|(no|without|empty) (\w+ ){0,2}(names?|labels?)\b|have no \w* ?labels?/i],
  ['right to left', /\b(rtl|bidi|right.to.left)\b/i],
  ['system bars', /\b(nav(igation)?|system|status|gesture|home) (nav )?bar\b/i],
  ['layout and text size', /overflow|truncat|\b(clip\w*|crop\w*|cut|wraps?|wrapped|mid.?word|ellipsis|overlaps?|overlapp\w+|off.?screen|off.?cent\w+|misalign\w*)\b|keyboard (covers?|hides?)|(hidden|covered) (behind|by|under)/i],
  ['tablet', /\b(tablets?|ipad)\b/i],
  ['translation', /translat|locali[sz]|\b(english|latin|wording|grammar|plural|iso date)\b/i],
  ['feedback and errors', /\b(errors?|feedback|empty.state|placeholders?|skeletons?|spinner|progress|reason|disabled|silent\w*)\b/i],
  ['copy', /\b(jargon|unexplained|explanation|unclear|confusing|vague|hint)\b/i],
  ['visual polish', /\b(contrast|colou?r|icons?|padding|spacing|cramped|tight|arrow)\b/i],
]

const QUOTED_RE = /'([^']{2,60}?)'|"([^"]{2,60})"|[“«‘]\s?([^”»’]{2,60}?)\s?[”»’]/g

export function normalizeSeverity(raw: string): IssueSeverity {
  const s = (raw || '').trim().toLowerCase()
  if (s === 'blocker' || s === 'critical') return 'blocker'
  if (s === 'major' || s === 'high') return 'major'
  if (s === 'cosmetic' || s === 'low') return 'cosmetic'
  return 'minor'
}

export function classifyIssueKind(title: string): IssueKind {
  for (const [kind, pattern] of KIND_PATTERNS) {
    if (pattern.test(title)) return kind
  }
  return 'other'
}

function stemToken(word: string): string {
  const lower = word.toLowerCase()
  for (const [family, stems] of Object.entries(FAMILIES)) {
    for (const prefix of stems) {
      if (lower.startsWith(prefix)) return `fam:${family}`
    }
  }
  if (lower.length > 5 && lower.endsWith('ing')) return lower.slice(0, -3)
  if (lower.length > 4 && lower.endsWith('ed')) return lower.slice(0, -2)
  if (lower.length > 4 && lower.endsWith('es')) return lower.slice(0, -2)
  if (lower.length > 3 && lower.endsWith('s') && !lower.endsWith('ss')) return lower.slice(0, -1)
  return lower
}

function extractQuotedStrings(title: string): string[] {
  const out: string[] = []
  for (const m of title.matchAll(QUOTED_RE)) {
    const val = (m[1] ?? m[2] ?? m[3] ?? '').trim()
    if (val) out.push(val)
  }
  return out
}

function titleTokens(title: string): Set<string> {
  // Strip quoted app copy so translated duplicates across languages still match
  const unquoted = title.replace(QUOTED_RE, ' ')
  const raw = unquoted.toLowerCase().match(/[a-z0-9]+/g) ?? []
  const tokens = new Set<string>()
  for (const word of raw) {
    if (word.length <= 1 || STOP_WORDS.has(word)) continue
    tokens.add(stemToken(word))
  }
  return tokens
}

function gradeEvidence(
  issue: RawPersonaIssue,
  kind: IssueKind,
  run: PersonaRunReport,
): { evidence: EvidenceStrength; replayed: boolean } {
  const screens = (issue.screens ?? []).map((s) => String(s).padStart(2, '0'))
  const replayedSet = new Set((run.replayedScreenshots ?? []).map((s) => String(s).padStart(2, '0')))
  const replayed = screens.some((s) => replayedSet.has(s))

  const progress = run.progress ?? []
  const byNn = new Map<string, { note: ScreenProgressNote; index: number }>()
  progress.forEach((note, index) => byNn.set(String(note.nn).padStart(2, '0'), { note, index }))

  const citedNotes = screens
    .map((nn) => byNn.get(nn))
    .filter((entry): entry is { note: ScreenProgressNote; index: number } => entry !== undefined)

  // 1. Crash / ANR logged at a cited screenshot
  if (citedNotes.some((c) => (c.note.problems?.length ?? 0) > 0)) {
    return { evidence: 'crash', replayed }
  }

  // 2. Stuck: 3+ consecutive actions with unchanged state around a cited screenshot
  for (const cited of citedNotes) {
    const targetState = cited.note.state
    if (!targetState) continue
    let streak = 1
    for (let i = cited.index - 1; i >= 0 && progress[i]?.state === targetState; i--) streak++
    for (let i = cited.index + 1; i < progress.length && progress[i]?.state === targetState; i++) streak++
    if (streak >= STUCK_STREAK) {
      return { evidence: 'stuck', replayed }
    }
  }

  // 3. Measured accessibility finding at a cited screenshot
  if (kind === 'accessibility' && citedNotes.some((c) => Boolean(c.note.accessibility))) {
    return { evidence: 'measured', replayed }
  }

  // 4. Quoted text from title actually found on a cited screenshot
  const quoted = extractQuotedStrings(issue.title).map((q) => q.toLowerCase())
  if (quoted.length > 0) {
    for (const cited of citedNotes) {
      const texts = (cited.note.texts ?? []).map((t) => t.toLowerCase())
      if (quoted.some((q) => texts.some((t) => t.includes(q)))) {
        return { evidence: 'text found', replayed }
      }
    }
  }

  // 5. Screenshot exists
  if (screens.length > 0) {
    if (!run.availableScreenshots || run.availableScreenshots.length === 0) {
      return { evidence: 'screenshot', replayed }
    }
    const avail = new Set(run.availableScreenshots.map((s) => String(s).padStart(2, '0')))
    if (screens.some((s) => avail.has(s))) {
      return { evidence: 'screenshot', replayed }
    }
  }

  return { evidence: 'none', replayed }
}

/**
 * Triages and deduplicates issues across multiple persona runs with zero LLM calls.
 */
export function triageRun(runs: readonly PersonaRunReport[]): TriageSummary {
  const flat: Array<{ report: TriagedIssueReport; tokens: Set<string> }> = []

  for (const run of runs) {
    for (const raw of run.issues) {
      const title = (raw.title ?? '').trim()
      if (!title) continue
      const severity = normalizeSeverity(raw.severity)
      const kind = classifyIssueKind(title)
      const screens = (raw.screens ?? []).map((s) => String(s))
      const { evidence, replayed } = gradeEvidence(raw, kind, run)
      flat.push({
        report: {
          persona: run.persona,
          title,
          severity,
          kind,
          screen: (raw.screen ?? '').trim(),
          screens,
          evidence,
          replayed,
        },
        tokens: titleTokens(title),
      })
    }
  }

  // Compute IDF weights for rare-word similarity
  const docFreq = new Map<string, number>()
  for (const item of flat) {
    for (const tok of item.tokens) {
      docFreq.set(tok, (docFreq.get(tok) ?? 0) + 1)
    }
  }
  const nDocs = Math.max(1, flat.length)
  const idf = (tok: string) => Math.log(1 + nDocs / (docFreq.get(tok) ?? 1))

  const similarity = (a: Set<string>, b: Set<string>): number => {
    if (a.size === 0 || b.size === 0) return 0
    let inter = 0
    let union = 0
    const all = new Set([...a, ...b])
    for (const tok of all) {
      const w = idf(tok)
      union += w
      if (a.has(tok) && b.has(tok)) inter += w
    }
    return union > 0 ? inter / union : 0
  }

  // Union-find clustering (never merge two reports from the same persona)
  const parent = flat.map((_, i) => i)
  const groupPersonas = flat.map((item) => new Set([item.report.persona]))
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!
      x = parent[x]!
    }
    return x
  }

  const maybePairs: Array<[number, number]> = []

  if (flat.length <= MAX_QUADRATIC_REPORTS) {
    for (let i = 0; i < flat.length; i++) {
      for (let j = i + 1; j < flat.length; j++) {
        const ri = find(i)
        const rj = find(j)
        if (ri === rj) continue
        // Never merge two reports from the same persona
        let overlapPersona = false
        for (const p of groupPersonas[ri]!) {
          if (groupPersonas[rj]!.has(p)) {
            overlapPersona = true
            break
          }
        }
        if (overlapPersona) continue

        const sim = similarity(flat[i]!.tokens, flat[j]!.tokens)
        if (sim >= MERGE_THRESHOLD) {
          parent[rj] = ri
          for (const p of groupPersonas[rj]!) groupPersonas[ri]!.add(p)
        } else if (sim >= MAYBE_THRESHOLD) {
          maybePairs.push([i, j])
        }
      }
    }
  } else {
    // Fallback for huge runs: exact normalized title grouping
    const byTitle = new Map<string, number>()
    for (let i = 0; i < flat.length; i++) {
      const key = flat[i]!.report.title.toLowerCase()
      const existing = byTitle.get(key)
      if (existing !== undefined) {
        const ri = find(existing)
        if (!groupPersonas[ri]!.has(flat[i]!.report.persona)) {
          parent[i] = ri
          groupPersonas[ri]!.add(flat[i]!.report.persona)
        }
      } else {
        byTitle.set(key, i)
      }
    }
  }

  const buckets = new Map<number, number[]>()
  for (let i = 0; i < flat.length; i++) {
    const root = find(i)
    const list = buckets.get(root) ?? []
    list.push(i)
    buckets.set(root, list)
  }

  const rootToGroupId = new Map<number, number>()
  const rawGroups = Array.from(buckets.entries()).map(([root, indices]) => {
    const reports = indices.map((idx) => flat[idx]!.report)
    const bestSeverity = reports.reduce<IssueSeverity>(
      (best, r) => (SEVERITY_ORDER[r.severity] < SEVERITY_ORDER[best] ? r.severity : best),
      'cosmetic',
    )
    const bestEvidence = reports.reduce<EvidenceStrength>(
      (best, r) => (EVIDENCE_ORDER[r.evidence] < EVIDENCE_ORDER[best] ? r.evidence : best),
      'none',
    )
    const personas = Array.from(new Set(reports.map((r) => r.persona))).sort()
    const replayed = reports.some((r) => r.replayed)
    return {
      root,
      title: reports[0]!.title,
      severity: bestSeverity,
      kind: reports[0]!.kind,
      evidence: bestEvidence,
      replayed,
      personas,
      reports,
    }
  })

  rawGroups.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      EVIDENCE_ORDER[a.evidence] - EVIDENCE_ORDER[b.evidence] ||
      b.personas.length - a.personas.length ||
      a.title.localeCompare(b.title),
  )

  const groups: TriagedGroup[] = rawGroups.map((g, idx) => {
    const id = idx + 1
    rootToGroupId.set(g.root, id)
    return {
      id,
      title: g.title,
      severity: g.severity,
      kind: g.kind,
      evidence: g.evidence,
      replayed: g.replayed,
      personas: g.personas,
      reports: g.reports,
      maybeRelatedGroupIds: [],
    }
  })

  for (const [i, j] of maybePairs) {
    const g1 = rootToGroupId.get(find(i))
    const g2 = rootToGroupId.get(find(j))
    if (g1 && g2 && g1 !== g2) {
      const target1 = groups[g1 - 1]!
      const target2 = groups[g2 - 1]!
      if (!target1.maybeRelatedGroupIds.includes(g2)) target1.maybeRelatedGroupIds.push(g2)
      if (!target2.maybeRelatedGroupIds.includes(g1)) target2.maybeRelatedGroupIds.push(g1)
    }
  }

  const bySeverity: Record<IssueSeverity, number> = { blocker: 0, major: 0, minor: 0, cosmetic: 0 }
  const byKind: Record<string, number> = {}
  const byEvidence: Record<EvidenceStrength, number> = {
    crash: 0,
    stuck: 0,
    measured: 0,
    'text found': 0,
    screenshot: 0,
    none: 0,
  }

  for (const g of groups) {
    bySeverity[g.severity]++
    byKind[g.kind] = (byKind[g.kind] ?? 0) + 1
    byEvidence[g.evidence]++
  }

  return {
    totalRawIssues: flat.length,
    distinctGroups: groups.length,
    bySeverity,
    byKind,
    byEvidence,
    groups,
  }
}

export function renderTriageSummary(summary: TriageSummary): string {
  const lines: string[] = [
    '# QA Triage Summary',
    '',
    `- **Distinct issues:** ${summary.distinctGroups} (from ${summary.totalRawIssues} raw reports)`,
    `- **Severity:** ${summary.bySeverity.blocker} blocker · ${summary.bySeverity.major} major · ${summary.bySeverity.minor} minor · ${summary.bySeverity.cosmetic} cosmetic`,
    `- **Evidence:** ${summary.byEvidence.crash} crash · ${summary.byEvidence.stuck} stuck · ${summary.byEvidence.measured} measured · ${summary.byEvidence['text found']} text found · ${summary.byEvidence.screenshot} screenshot · ${summary.byEvidence.none} none`,
    '',
    '| # | Severity | Kind | Evidence | Personas | Title |',
    '|---|---|---|---|---|---|',
  ]

  for (const g of summary.groups) {
    const ev = g.replayed ? `${g.evidence} + replayed` : g.evidence
    const maybe = g.maybeRelatedGroupIds.length > 0 ? ` *(maybe #${g.maybeRelatedGroupIds.join(', #')})*` : ''
    lines.push(
      `| ${g.id} | ${g.severity} | ${g.kind} | ${ev} | ${g.personas.join(', ')} | ${g.title.replace(/\|/g, '\\|')}${maybe} |`,
    )
  }

  return lines.join('\n')
}
