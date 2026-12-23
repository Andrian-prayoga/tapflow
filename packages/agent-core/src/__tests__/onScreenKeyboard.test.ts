import { describe, expect, it, vi } from 'vitest'
import {
  normalizeKeyboardKeyLabel,
  qwertyKeypress,
  type OnScreenKeyboardDriver,
  type OnScreenKeyboardKey,
  type OnScreenKeyboardSnapshot,
  type QwertyKeyLayer,
  typeOnScreenKeyboard,
} from '../utils/onScreenKeyboard.js'

describe('qwertyKeypress', () => {
  it('maps letters, spaces, and digits to their US QWERTY keys', () => {
    expect(qwertyKeypress('a')).toEqual({ key: 'a', layer: 'letters', shift: false })
    expect(qwertyKeypress('Z')).toEqual({ key: 'z', layer: 'letters', shift: true })
    expect(qwertyKeypress(' ')).toEqual({ key: 'space', layer: 'letters', shift: false })
    expect(qwertyKeypress('7')).toEqual({ key: '7', layer: 'numbers', shift: false })
  })

  it('maps shifted symbols to the key that produces them on a US QWERTY layout', () => {
    expect(qwertyKeypress('!')).toEqual({ key: '1', layer: 'numbers', shift: true })
    expect(qwertyKeypress('?')).toEqual({ key: '/', layer: 'symbols', shift: true })
    expect(qwertyKeypress('{')).toEqual({ key: '[', layer: 'symbols', shift: true })
    expect(qwertyKeypress('<')).toEqual({ key: ',', layer: 'letters', shift: true })
  })

  it('does not claim non-printable or non-ASCII characters', () => {
    expect(qwertyKeypress('\n')).toBeUndefined()
    expect(qwertyKeypress('é')).toBeUndefined()
    expect(qwertyKeypress('')).toBeUndefined()
  })

  it('maps every printable ASCII character', () => {
    for (let code = 0x20; code <= 0x7e; code++) {
      expect(qwertyKeypress(String.fromCharCode(code))).toBeDefined()
    }
  })
})

describe('normalizeKeyboardKeyLabel', () => {
  it('normalizes keyboard labels and controls without changing printable key labels', () => {
    expect(normalizeKeyboardKeyLabel('Space Bar')).toBe('space')
    expect(normalizeKeyboardKeyLabel('English (US)')).toBe('space')
    expect(normalizeKeyboardKeyLabel('?123')).toBe('123')
    expect(normalizeKeyboardKeyLabel('ABC')).toBe('abc')
    expect(normalizeKeyboardKeyLabel('Shift Key')).toBe('shift')
    expect(normalizeKeyboardKeyLabel('A')).toBe('a')
  })
})

describe('typeOnScreenKeyboard', () => {
  function makeDriver(options: { shown?: boolean; language?: string; failOn?: string } = {}) {
    let layer: QwertyKeyLayer = 'letters'
    let shifted = false
    let output = ''
    const key = (label: string): OnScreenKeyboardKey => ({
      label,
      frame: { x: 0.1, y: 0.1, width: 0.05, height: 0.05 },
      ...(label === 'Shift' ? { selected: shifted } : {}),
    })
    const keysForLayer = (): OnScreenKeyboardKey[] => {
      const base = [key('Shift'), key('ABC'), key('123')]
      if (layer === 'letters') {
        return [...base, ...'abcdefghijklmnopqrstuvwxyz'.split('').map(key), key('Space'), key(','), key('.')]
      }
      if (layer === 'numbers') {
        return [...base, key('#+='), ...'0123456789'.split('').map(key), key('-'), key('=')]
      }
      return [...base, ...'[]\\;\'`/'.split('').map(key)]
    }
    const driver: OnScreenKeyboardDriver = {
      show: vi.fn(async () => {}),
      read: vi.fn(async (): Promise<OnScreenKeyboardSnapshot> => ({
        shown: options.shown ?? true,
        language: options.language ?? 'English (US) (QWERTY)',
        keys: keysForLayer(),
      })),
      tap: vi.fn(async (pressed) => {
        if (pressed.label === options.failOn) throw new Error('tap failed')
        if (pressed.label === '123') layer = 'numbers'
        else if (pressed.label === '#+=') layer = 'symbols'
        else if (pressed.label === 'ABC') layer = 'letters'
        else if (pressed.label === 'Shift') shifted = !shifted
        else if (pressed.label === 'Space') { output += ' '; shifted = false }
        else {
          const shiftedSymbol: Record<string, string> = { '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')' }
          output += shifted ? shiftedSymbol[pressed.label] ?? pressed.label.toUpperCase() : pressed.label.toLowerCase()
          shifted = false
        }
      }),
    }
    return { driver, output: () => output }
  }

  it('types letters, digits, and shifted symbols by tapping keys on each visible layout', async () => {
    const { driver, output } = makeDriver()
    await typeOnScreenKeyboard('Hi 3!', driver, 'English (US) (QWERTY)')
    expect(output()).toBe('Hi 3!')
    expect(driver.show).toHaveBeenCalledOnce()
  })

  it('fails before typing when the keyboard is hidden or the layout is not confirmed', async () => {
    const hidden = makeDriver({ shown: false })
    await expect(typeOnScreenKeyboard('hi', hidden.driver, 'English (US) (QWERTY)')).rejects.toThrow('not visible')
    expect(hidden.output()).toBe('')

    const unknownLayout = makeDriver({ language: 'French' })
    await expect(typeOnScreenKeyboard('hi', unknownLayout.driver, 'English (US) (QWERTY)')).rejects.toThrow('confirmed')
    expect(unknownLayout.output()).toBe('')
  })

  it('surfaces a rejected key tap without falling back to another input path', async () => {
    const { driver, output } = makeDriver({ failOn: 'h' })
    await expect(typeOnScreenKeyboard('hi', driver, 'English (US) (QWERTY)')).rejects.toThrow('tap failed')
    expect(output()).toBe('')
  })
})
