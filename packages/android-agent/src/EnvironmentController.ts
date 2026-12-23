import { execFile } from 'child_process'
import { promisify } from 'util'
import type { DeviceEnvironmentResult, DeviceEnvironmentSettings, IOSTextSize } from '@tapflowio/agent-core'

const execFileAsync = promisify(execFile)

export interface AdbCommand {
  setting: string
  args: string[]
}

export type ExecRunner = (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }>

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

export function mapIOSTextSizeToFontScale(size: IOSTextSize): number {
  switch (size) {
    case 'extra-small':
      return 0.8
    case 'small':
      return 0.85
    case 'medium':
      return 0.95
    case 'large':
      return 1.0
    case 'extra-large':
      return 1.15
    case 'extra-extra-large':
      return 1.25
    case 'extra-extra-extra-large':
      return 1.35
    case 'accessibility-medium':
      return 1.5
    case 'accessibility-large':
      return 1.65
    case 'accessibility-extra-large':
      return 1.8
    case 'accessibility-extra-extra-large':
      return 1.9
    case 'accessibility-extra-extra-extra-large':
      return 2.0
  }
}

/**
 * Builds `adb -s <serial>` argument arrays for the requested environment settings.
 * Every command uses argv arrays with strict validation (no shell interpolation).
 */
export function buildAndroidEnvironmentCommands(
  serial: string,
  settings: DeviceEnvironmentSettings,
): { commands: AdbCommand[]; skipped: Array<{ setting: string; reason: string }> } {
  const commands: AdbCommand[] = []
  const skipped: Array<{ setting: string; reason: string }> = []

  if (!serial.trim()) {
    skipped.push({ setting: 'serial', reason: 'Emulator serial is empty' })
    return { commands, skipped }
  }

  const prefix = ['-s', serial]

  if (settings.theme !== undefined) {
    if (settings.theme === 'dark' || settings.theme === 'light') {
      commands.push({
        setting: 'theme',
        args: [...prefix, 'shell', 'cmd', 'uimode', 'night', settings.theme === 'dark' ? 'yes' : 'no'],
      })
    } else {
      skipped.push({ setting: 'theme', reason: `Unsupported theme: ${String(settings.theme)}` })
    }
  }

  const scale = settings.fontScale ?? (settings.textSize ? mapIOSTextSizeToFontScale(settings.textSize) : undefined)
  if (scale !== undefined) {
    if (Number.isFinite(scale) && scale >= 0.5 && scale <= 3.0) {
      commands.push({
        setting: 'fontScale',
        args: [...prefix, 'shell', 'settings', 'put', 'system', 'font_scale', String(scale)],
      })
    } else {
      skipped.push({ setting: 'fontScale', reason: `fontScale must be between 0.5 and 3.0 (got ${String(scale)})` })
    }
  }

  if (settings.increaseContrast !== undefined) {
    commands.push({
      setting: 'increaseContrast',
      args: [
        ...prefix,
        'shell',
        'settings',
        'put',
        'secure',
        'high_text_contrast_enabled',
        settings.increaseContrast ? '1' : '0',
      ],
    })
  }

  if (settings.reduceMotion !== undefined) {
    const animScale = settings.reduceMotion ? '0' : '1'
    commands.push({
      setting: 'reduceMotion',
      args: [...prefix, 'shell', 'settings', 'put', 'global', 'animator_duration_scale', animScale],
    })
  }

  if (settings.geo !== undefined) {
    if (isValidGeo(settings.geo)) {
      const [lat, lng] = settings.geo
      // `adb emu geo fix` takes longitude first, then latitude.
      commands.push({
        setting: 'geo',
        args: [...prefix, 'emu', 'geo', 'fix', String(lng), String(lat)],
      })
    } else {
      skipped.push({ setting: 'geo', reason: 'Invalid latitude/longitude range' })
    }
  }

  if (settings.networkProfile !== undefined) {
    switch (settings.networkProfile) {
      case 'full':
        commands.push({ setting: 'networkSpeed', args: [...prefix, 'emu', 'network', 'speed', 'full'] })
        commands.push({ setting: 'networkDelay', args: [...prefix, 'emu', 'network', 'delay', 'none'] })
        break
      case 'slow':
        commands.push({ setting: 'networkSpeed', args: [...prefix, 'emu', 'network', 'speed', 'edge'] })
        commands.push({ setting: 'networkDelay', args: [...prefix, 'emu', 'network', 'delay', 'edge'] })
        break
      case 'flaky':
        // Edge bandwidth with 500ms-3000ms latency jitter (mirrors mobile-agent-testers)
        commands.push({ setting: 'networkSpeed', args: [...prefix, 'emu', 'network', 'speed', 'edge'] })
        commands.push({ setting: 'networkDelay', args: [...prefix, 'emu', 'network', 'delay', '500:3000'] })
        break
      case 'offline':
        skipped.push({
          setting: 'networkProfile',
          reason: 'Use NetworkControlCapability.setNetworkOffline(true) for full offline mode',
        })
        break
    }
  }

  if (settings.locale !== undefined) {
    if (LOCALE_RE.test(settings.locale)) {
      commands.push({
        setting: 'locale',
        args: [...prefix, 'shell', 'setprop', 'persist.sys.locale', settings.locale],
      })
    } else {
      skipped.push({ setting: 'locale', reason: `Invalid locale tag: ${settings.locale}` })
    }
  }

  if (settings.colorFilter !== undefined && settings.colorFilter !== null) {
    skipped.push({
      setting: 'colorFilter',
      reason: 'Color blindness simulation is applied client-side to screenshots/stream (SurfaceFlinger daltonizer does not affect screencap)',
    })
  }

  return { commands, skipped }
}

export async function applyAndroidEnvironment(
  serial: string,
  settings: DeviceEnvironmentSettings,
  runner: ExecRunner = (file, args) => execFileAsync(file, args, { timeout: 15_000 }),
): Promise<DeviceEnvironmentResult> {
  const { commands, skipped } = buildAndroidEnvironmentCommands(serial, settings)
  const applied: string[] = []

  for (const cmd of commands) {
    try {
      await runner('adb', cmd.args)
      applied.push(cmd.setting)
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      skipped.push({ setting: cmd.setting, reason })
    }
  }

  return { applied, skipped }
}
