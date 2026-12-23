import { describe, it, expect, vi } from 'vitest'
import {
  applyIOSEnvironment,
  buildIOSEnvironmentCommands,
  mapFontScaleToIOSTextSize,
} from '../EnvironmentController.js'

describe('iOS EnvironmentController', () => {
  it('builds safe xcrun simctl commands for persona settings', () => {
    const { commands, skipped } = buildIOSEnvironmentCommands('UDID-123', {
      theme: 'dark',
      textSize: 'accessibility-extra-extra-extra-large',
      increaseContrast: true,
      reduceMotion: true,
      geo: [59.3293, 18.0686],
      locale: 'sv-SE',
      colorFilter: 'deuteranopia',
    })

    expect(commands.map((c) => c.setting)).toEqual([
      'theme',
      'textSize',
      'increaseContrast',
      'reduceMotion',
      'geo',
      'locale',
      'languages',
    ])
    expect(commands[0]?.args).toEqual(['simctl', 'ui', 'UDID-123', 'appearance', 'dark'])
    expect(commands[4]?.args).toEqual(['simctl', 'location', 'UDID-123', 'set', '59.3293,18.0686'])
    expect(skipped.some((s) => s.setting === 'colorFilter')).toBe(true)
  })

  it('rejects invalid locale and geo coordinates', () => {
    const { commands, skipped } = buildIOSEnvironmentCommands('UDID-123', {
      locale: 'en-US; rm -rf /',
      geo: [200, 0],
    })
    expect(commands).toHaveLength(0)
    expect(skipped.map((s) => s.setting)).toEqual(['geo', 'locale'])
  })

  it('executes commands via runner and reports partial failures cleanly', async () => {
    const runner = vi.fn(async (_file: string, args: string[]) => {
      if (args.includes('increase_contrast')) throw new Error('unsupported on old Xcode')
      return { stdout: '', stderr: '' }
    })
    const res = await applyIOSEnvironment(
      'UDID-123',
      { theme: 'dark', increaseContrast: true, fontScale: 2.0 },
      runner,
    )
    expect(mapFontScaleToIOSTextSize(2.0)).toBe('accessibility-extra-extra-extra-large')
    expect(res.applied).toEqual(['theme', 'textSize'])
    expect(res.skipped).toEqual([{ setting: 'increaseContrast', reason: 'unsupported on old Xcode' }])
  })
})
