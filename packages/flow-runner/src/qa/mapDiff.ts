/**
 * Zero-LLM Screen Map diff engine, adapted from mobile-agent-testers `scripts/map_diff.py`.
 * Compares two `ScreenMap` snapshots (baseline vs current build) to list new screens,
 * changed screens (added/removed controls), and screens no longer reached.
 */
import { SAME_SCREEN_THRESHOLD, screenSimilarity, type ScreenMap, type ScreenNode } from './crawler.js'

export interface ChangedScreenDiff {
  baselineId: string
  currentId: string
  title: string
  similarity: number
  addedControls: string[]
  removedControls: string[]
}

export interface ScreenMapDiff {
  appId: string
  newScreens: ScreenNode[]
  changedScreens: ChangedScreenDiff[]
  unreachedScreens: ScreenNode[]
  unchangedCount: number
}

function sameScreenMatch(a: ScreenNode, b: ScreenNode): number {
  const sim = screenSimilarity(a.signature, b.signature)
  if (sim >= SAME_SCREEN_THRESHOLD) return sim
  // Secondary match: same title + at least one shared control (mirrors map_diff.py)
  if (a.title && b.title && a.title.toLowerCase() === b.title.toLowerCase()) {
    const setA = new Set(a.controls)
    if (b.controls.some((c) => setA.has(c))) return Math.max(sim, 0.5)
  }
  return 0
}

export function diffScreenMaps(baseline: ScreenMap, current: ScreenMap): ScreenMapDiff {
  const matchedBaseline = new Set<string>()
  const newScreens: ScreenNode[] = []
  const changedScreens: ChangedScreenDiff[] = []
  let unchangedCount = 0

  for (const cur of current.screens) {
    let best: ScreenNode | undefined
    let bestScore = 0
    for (const base of baseline.screens) {
      if (matchedBaseline.has(base.id)) continue
      const score = sameScreenMatch(base, cur)
      if (score > bestScore) {
        best = base
        bestScore = score
      }
    }

    if (!best) {
      newScreens.push(cur)
      continue
    }

    matchedBaseline.add(best.id)
    const baseControls = new Set(best.controls)
    const curControls = new Set(cur.controls)
    const addedControls = cur.controls.filter((c) => !baseControls.has(c))
    const removedControls = best.controls.filter((c) => !curControls.has(c))

    if (addedControls.length === 0 && removedControls.length === 0) {
      unchangedCount++
    } else {
      changedScreens.push({
        baselineId: best.id,
        currentId: cur.id,
        title: cur.title,
        similarity: Number(bestScore.toFixed(2)),
        addedControls,
        removedControls,
      })
    }
  }

  const unreachedScreens = baseline.screens.filter((b) => !matchedBaseline.has(b.id))

  return {
    appId: current.appId || baseline.appId,
    newScreens,
    changedScreens,
    unreachedScreens,
    unchangedCount,
  }
}

export function renderMapDiff(diff: ScreenMapDiff): string {
  const lines: string[] = [
    `# Screen Map Diff (${diff.appId})`,
    '',
    `- **New screens:** ${diff.newScreens.length}`,
    `- **Changed screens:** ${diff.changedScreens.length}`,
    `- **Unreached (removed or gated):** ${diff.unreachedScreens.length}`,
    `- **Unchanged screens:** ${diff.unchangedCount}`,
  ]

  if (diff.newScreens.length > 0) {
    lines.push('', '## New Screens')
    for (const s of diff.newScreens) {
      lines.push(`- **${s.title}** (\`${s.id}\`) — ${s.controls.length} controls`)
    }
  }

  if (diff.changedScreens.length > 0) {
    lines.push('', '## Changed Screens')
    for (const c of diff.changedScreens) {
      const added = c.addedControls.length > 0 ? `+[${c.addedControls.join(', ')}]` : ''
      const removed = c.removedControls.length > 0 ? `-[${c.removedControls.join(', ')}]` : ''
      lines.push(`- **${c.title}** (similarity ${c.similarity}): ${[added, removed].filter(Boolean).join(' ')}`)
    }
  }

  if (diff.unreachedScreens.length > 0) {
    lines.push('', '## Unreached Screens')
    for (const s of diff.unreachedScreens) {
      lines.push(`- **${s.title}** (\`${s.id}\`)`)
    }
  }

  return lines.join('\n')
}
