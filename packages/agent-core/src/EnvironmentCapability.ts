import type { DeviceAgent } from './DeviceAgent.js'

export type ColorFilterName = 'protanopia' | 'deuteranopia' | 'tritanopia'

export type IOSTextSize =
  | 'extra-small'
  | 'small'
  | 'medium'
  | 'large'
  | 'extra-large'
  | 'extra-extra-large'
  | 'extra-extra-extra-large'
  | 'accessibility-medium'
  | 'accessibility-large'
  | 'accessibility-extra-large'
  | 'accessibility-extra-extra-large'
  | 'accessibility-extra-extra-extra-large'

export type NetworkProfile = 'full' | 'slow' | 'flaky' | 'offline'

export interface DeviceEnvironmentSettings {
  theme?: 'light' | 'dark'
  /** Android font_scale (typically 0.85 to 2.0). */
  fontScale?: number
  /** iOS Dynamic Type content_size category. */
  textSize?: IOSTextSize
  increaseContrast?: boolean
  reduceMotion?: boolean
  /** BCP-47 locale tag such as "en-GB", "ar-SA", "ja-JP", "sv-SE". */
  locale?: string
  /** Geographic coordinates as [latitude, longitude]. */
  geo?: readonly [number, number]
  /** Color-blindness simulation filter applied to screenshots / browser stream. */
  colorFilter?: ColorFilterName | null
  /** Network throttling profile (full, slow, flaky, offline). */
  networkProfile?: NetworkProfile
}

export interface DeviceEnvironmentResult {
  applied: string[]
  skipped: Array<{ setting: string; reason: string }>
}

/**
 * Optional device environment & accessibility configuration capability, kept OUT of the core
 * `DeviceAgent` interface (ISP) so platforms implement only what they can support.
 */
export interface EnvironmentCapability {
  applyEnvironment(settings: DeviceEnvironmentSettings): Promise<DeviceEnvironmentResult>
}

export function hasEnvironmentControl(
  agent: DeviceAgent,
): agent is DeviceAgent & EnvironmentCapability {
  const candidate = agent as Partial<EnvironmentCapability>
  return typeof candidate.applyEnvironment === 'function'
}
