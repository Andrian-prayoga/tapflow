import { execFile } from 'child_process'
import { promisify } from 'util'
import type { DeviceEnvironmentResult, DeviceEnvironmentSettings, IOSTextSize } from '@tapflowio/agent-core'

const execFileAsync = promisify(execFile)

export interface SimctlCommand {
  setting: string
  args: string[]
}

export type ExecRunner = (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }>

const VALID_TEXT_SIZES: ReadonlySet<IOSTextSize> = new Set([
  'extra-small',
  'small',
  'medium',
  'large',
  'extra-large',
  'extra-extra-large',
  'extra-extra-extra-large',
  'accessibility-medium',
  'accessibility-large',
  'accessibility-extra-large',
  'accessibility-extra-extra-large',
  'accessibility-extra-extra-extra-large',
])

const LOCALE_RE = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8}){0,2}$/

function isValidGeo(geo: readonly [number, number]): boolean {
  const [lat, lng] = geo
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  )
}

/**
 * Builds `xcrun simctl` argument arrays for the requested environment settings.
 * Every command uses argv arrays (no shell interpolation) and validates inputs upfront.
 */
export function buildIOSEnvironmentCommands(
  udid: string,
  settings: DeviceEnvironmentSettings,
): { commands: SimctlCommand[]; skipped: Array<{ setting: string; reason: string }> } {
  const commands: SimctlCommand[] = []
  const skipped: Array<{ setting: string; reason: string }> = []

  if (!udid.trim()) {
    skipped.push({ setting: 'udid', reason: 'Simulator UDID is empty' })
    return { commands, skipped }
  }

  if (settings.theme !== undefined) {
    if (settings.theme === 'light' || settings.theme === 'dark') {
      commands.push({ setting: 'theme', args: ['simctl', 'ui', udid, 'appearance', settings.theme] })
    } else {
      skipped.push({ setting: 'theme', reason: `Unsupported theme: ${String(settings.theme)}` })
    }
  }

  if (settings.textSize !== undefined) {
    if (VALID_TEXT_SIZES.has(settings.textSize)) {
      commands.push({ setting: 'textSize', args: ['simctl', 'ui', udid, 'content_size', settings.textSize] })
    } else {
      skipped.push({ setting: 'textSize', reason: `Unsupported iOS content_size: ${String(settings.textSize)}` })
    }
  } else if (settings.fontScale !== undefined) {
    // Map numeric Android-style fontScale onto the closest iOS Dynamic Type category
    const mapped = mapFontScaleToIOSTextSize(settings.fontScale)
    commands.push({ setting: 'textSize', args: ['simctl', 'ui', udid, 'content_size', mapped] })
  }

  if (settings.increaseContrast !== undefined) {
    commands.push({
      setting: 'increaseContrast',
      args: ['simctl', 'ui', udid, 'increase_contrast', settings.increaseContrast ? 'enabled' : 'disabled'],
    })
  }

  if (settings.reduceMotion !== undefined) {
    commands.push({
      setting: 'reduceMotion',
      args: [
        'simctl',
        'spawn',
        udid,
        'defaults',
        'write',
        'com.apple.Accessibility',
        'ReduceMotionEnabled',
        '-bool',
        settings.reduceMotion ? 'true' : 'false',
      ],
    })
  }

  if (settings.geo !== undefined) {
    if (isValidGeo(settings.geo)) {
      const [lat, lng] = settings.geo
      commands.push({ setting: 'geo', args: ['simctl', 'location', udid, 'set', `${lat},${lng}`] })
    } else {
      skipped.push({ setting: 'geo', reason: 'Invalid latitude/longitude range' })
    }
  }

  if (settings.locale !== undefined) {
    if (LOCALE_RE.test(settings.locale)) {
      const normalized = settings.locale.replace('-', '_')
      commands.push({
        setting: 'locale',
        args: ['simctl', 'spawn', udid, 'defaults', 'write', 'Apple Global Domain', 'AppleLocale', '-string', normalized],
      })
      commands.push({
        setting: 'languages',
        args: ['simctl', 'spawn', udid, 'defaults', 'write', 'Apple Global Domain', 'AppleLanguages', '-array', settings.locale],
      })
    } else {
      skipped.push({ setting: 'locale', reason: `Invalid locale tag: ${settings.locale}` })
    }
  }

  if (settings.colorFilter !== undefined && settings.colorFilter !== null) {
    skipped.push({
      setting: 'colorFilter',
      reason: 'Color blindness simulation is applied client-side to screenshots/stream (simctl has no daltonizer)',
    })
  }

  if (settings.networkProfile !== undefined && settings.networkProfile !== 'full') {
    skipped.push({
      setting: 'networkProfile',
      reason: 'iOS simulator supports offline toggle via NetworkControlCapability; bandwidth throttling is Android-only',
    })
  }

  return { commands, skipped }
}

export function mapFontScaleToIOSTextSize(scale: number): IOSTextSize {
  if (scale <= 0.85) return 'small'
  if (scale <= 1.05) return 'large'
  if (scale <= 1.2) return 'extra-large'
  if (scale <= 1.35) return 'extra-extra-extra-large'
  if (scale <= 1.6) return 'accessibility-medium'
  if (scale <= 1.85) return 'accessibility-extra-large'
  return 'accessibility-extra-extra-extra-large'
}

export async function applyIOSEnvironment(
  udid: string,
  settings: DeviceEnvironmentSettings,
  runner: ExecRunner = (file, args) => execFileAsync(file, args, { timeout: 15_000 }),
): Promise<DeviceEnvironmentResult> {
  const { commands, skipped } = buildIOSEnvironmentCommands(udid, settings)
  const applied: string[] = []

  for (const cmd of commands) {
    try {
      await runner('xcrun', cmd.args)
      applied.push(cmd.setting)
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      skipped.push({ setting: cmd.setting, reason })
    }
  }

  return { applied, skipped }
}
