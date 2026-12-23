import { describe, it, expect, vi } from 'vitest'
import {
  applyAndroidEnvironment,
  buildAndroidEnvironmentCommands,
  mapIOSTextSizeToFontScale,
} from '../EnvironmentController.js'

describe('Android EnvironmentController', () => {
  it('builds safe adb commands including flaky network and geo (lng, lat order)', () => {
    const { commands, skipped } = buildAndroidEnvironmentCommands('emulator-5554', {
      theme: 'dark',
      fontScale: 2.0,
      increaseContrast: true,
      reduceMotion: true,
      geo: [35.6762, 139.6503],
      networkProfile: 'flaky',
      locale: 'ja-JP',
    })

    expect(commands.map((c) => c.setting)).toEqual([
      'theme',
      'fontScale',
      'increaseContrast',
      'reduceMotion',
      'geo',
      'networkSpeed',
      'networkDelay',
      'locale',
    ])
    expect(commands[4]?.args).toEqual(['-s', 'emulator-5554', 'emu', 'geo', 'fix', '139.6503', '35.6762'])
    expect(commands[6]?.args).toEqual(['-s', 'emulator-5554', 'emu', 'network', 'delay', '500:3000'])
    expect(skipped).toHaveLength(0)
  })

  it('rejects out-of-range fontScale and invalid locale', () => {
    const { commands, skipped } = buildAndroidEnvironmentCommands('emulator-5554', {
      fontScale: 99,
      locale: 'bad locale!',
    })
    expect(commands).toHaveLength(0)
    expect(skipped.map((s) => s.setting)).toEqual(['fontScale', 'locale'])
  })

  it('maps iOS textSize and executes via runner', async () => {
    const runner = vi.fn(async () => ({ stdout: '', stderr: '' }))
    expect(mapIOSTextSizeToFontScale('accessibility-extra-extra-extra-large')).toBe(2.0)
    const res = await applyAndroidEnvironment('emulator-5554', { textSize: 'accessibility-medium' }, runner)
    expect(res.applied).toEqual(['fontScale'])
    expect(runner).toHaveBeenCalledTimes(1)
  })
})
